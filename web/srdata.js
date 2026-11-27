/*!
 * srdata.js — 崩铁培养材料查询 数据 SDK（UMD，无依赖）
 * 浏览器：先引入 data.js（定义 window.SR_DATA），再引入本文件 → window.SRData
 * Node  ：const SR = require('./web/srdata.js')       // 自动读取同目录 data.json
 *
 * 数据精度见 meta.accuracy：晋阶/行迹精确；等级经验两端锚定、段内插值 ±2%。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    let data = null;
    try {
      data = require("./data.json");
    } catch (e) {
      // 允许调用方随后 SRData.setData(require('./web/data.json'))
    }
    const target = data ? factory(data) : {};
    target.setData = function (d) {
      const api = factory(d);
      Object.assign(target, api);
      return target;
    };
    module.exports = target;
  } else {
    root.SRData = factory(root.SR_DATA);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function make(D) {
  if (!D) {
    throw new Error("srdata.js: 缺少数据。浏览器请先加载 data.js；Node 请确保 web/data.json 存在。");
  }

  const characters = D.characters || [];
  const lightCones = D.lightCones || [];
  const items = D.items || {};
  const curves = D.curves || {};
  const META = D.meta || {};

  const byId = (list) => {
    const m = new Map();
    for (const x of list) m.set(String(x.id), x);
    return m;
  };
  const CHAR_BY_ID = byId(characters);
  const LC_BY_ID = byId(lightCones);

  function pick(list, q) {
    if (q === null || q === undefined || q === "") return null;
    const s = String(q).trim();
    if (!s) return null;
    const exact = list.find((x) => String(x.id) === s || x.name === s);
    if (exact) return exact;
    const low = s.toLowerCase();
    const pre = list.find((x) => x.name.toLowerCase().startsWith(low));
    if (pre) return pre;
    return list.find((x) => x.name.toLowerCase().includes(low)) || null;
  }

  const findCharacter = (q) => pick(characters, q);
  const findLightCone = (q) => pick(lightCones, q);

  function search(q, limit = 20) {
    const s = String(q || "").trim().toLowerCase();
    if (!s) return { characters: [], lightCones: [] };
    const hit = (x) => x.name.toLowerCase().includes(s) || String(x.id) === s;
    return {
      characters: characters.filter(hit).slice(0, limit),
      lightCones: lightCones.filter(hit).slice(0, limit),
    };
  }

  function clampLevel(n, max) {
    n = Math.round(Number(n));
    if (!Number.isFinite(n)) return 1;
    return Math.min(max, Math.max(1, n));
  }

  function curveKey(kind, rarity) {
    if (kind === "lightcone") {
      if (Number(rarity) === 4 && curves.lightcone4) return "lightcone4";
      if (Number(rarity) === 3 && curves.lightcone3) return "lightcone3";
    }
    return kind;
  }

  function levelCurve(kind, rarity) {
    const c = curves[curveKey(kind, rarity)];
    if (!c) throw new Error("未知曲线类型: " + kind + "（可用 character / lightcone）");
    return c.cum;
  }

  function expBetween(kind, from, to, rarity) {
    const cum = levelCurve(kind, rarity);
    return cum[to] - cum[from];
  }

  function bookCombo(kind, exp) {
    const spec = (curves[kind] && curves[kind].books) || [];
    let left = exp;
    const list = [];
    for (const pair of spec) {
      const id = String(pair[0]);
      const val = Number(pair[1]);
      const n = val > 0 ? Math.floor(left / val) : 0;
      if (n > 0) {
        list.push({ id, name: (items[id] && items[id].name) || id, count: n, exp: val });
        left -= n * val;
      }
    }
    return { books: list, rest: left };
  }

  function material(id, count) {
    const it = items[id] || {};
    return {
      id: String(id),
      name: it.name || String(id),
      rarity: it.rarity || 1,
      icon: it.icon || "",
      kind: it.kind || "other",
      sources: it.sources || [],
      count,
    };
  }

  function ascStages(target, from, to, ascended) {
    return ((target && target.asc && target.asc.stages) || [])
      .filter((s) => (ascended ? from < s.level : from <= s.level) && s.level < to)
      .map((s) => ({
        level: s.level,
        credits: s.credits,
        mats: Object.keys(s.mats || {}).map((k) => material(k, s.mats[k])),
      }));
  }

  function totalMats(stages) {
    const agg = new Map();
    for (const s of stages) {
      for (const m of s.mats) agg.set(m.id, (agg.get(m.id) || 0) + m.count);
    }
    return [...agg.entries()].map(([id, n]) => material(id, n));
  }

  /**
   * 单个实体的升段材料。
   * @param {"character"|"lightcone"} kind
   * @param {string|object} target 名称/id/实体
   * @param {number} from 起始等级
   * @param {number} to 目标等级
   */
  function materials(kind, target, from, to, opts) {
    const t = typeof target === "object" && target ? target : kind === "character" ? findCharacter(target) : findLightCone(target);
    if (!t) throw new Error("找不到" + (kind === "character" ? "角色" : "光锥") + ": " + target);
    const max = META.maxLevel || 80;
    const x = clampLevel(from, max);
    const y = clampLevel(to, max);
    if (y <= x) {
      return { id: t.id, name: t.name, from: x, to: y, exp: 0, levelCredits: 0,
               ascCredits: 0, totalCredits: 0, books: [], rest: 0, stages: [], mats: [] };
    }
    const ascended = !!(opts && opts.ascended);
    const exp = expBetween(kind, x, y, t.rarity);
    const cKey = curveKey(kind, t.rarity);
    const rate = (curves[cKey] && curves[cKey].creditsRate) || (curves[kind] && curves[kind].creditsRate) || 0.1;
    const levelCredits = Math.round(exp * rate);
    const stages = ascStages(t, x, y, ascended);
    const ascCredits = stages.reduce((a, s) => a + s.credits, 0);
    const combo = bookCombo(kind, exp);
    return {
      id: t.id,
      name: t.name,
      from: x,
      to: y,
      exp,
      levelCredits,
      ascCredits,
      totalCredits: levelCredits + ascCredits,
      books: combo.books,
      rest: combo.rest,
      stages,
      mats: totalMats(stages),
    };
  }

  /**
   * 角色 + 可选光锥 的养成计算。
   * @param {{character?: string|object, lightCone?: string|object, from?: number, to?: number}} opts
   */
  function calc(opts) {
    opts = opts || {};
    const max = META.maxLevel || 80;
    const from = clampLevel(opts.from === undefined ? 1 : opts.from, max);
    const to = clampLevel(opts.to === undefined ? max : opts.to, max);
    const character = opts.character ? materials("character", opts.character, from, to) : null;
    const lightCone = opts.lightCone ? materials("lightcone", opts.lightCone, from, to) : null;
    return {
      from,
      to,
      character,
      lightCone,
      totalCredits: (character ? character.totalCredits : 0) + (lightCone ? lightCone.totalCredits : 0),
    };
  }

  /** 秘境清单：[{kind:"stagnant"|"calyx"|"echo", place, items:[{id,name,count,sources}]}] */
  // ---- 刷取计划：已拥有材料 → 还差多少 → 要刷几次 ----
  const DEFAULT_RATES = {
    stamina: { calyx: 10, stagnant: 30, echo: 30 },
    calyx: { trace: { purple: 0.155, blue: 1, green: 1.25 },
             exp: { character: 45000, lightcone: 11250 }, credits: 24000 },
    stagnant: { perRun: 5 },
    echo: { perRun: 3.5, weeklyCap: 3 },
  };

  function mergeRates(over) {
    const base = JSON.parse(JSON.stringify((D && D.rates) || DEFAULT_RATES));
    if (!over) return base;
    const deep = (a, b) => {
      for (const k of Object.keys(b || {})) {
        if (b[k] && typeof b[k] === "object" && !Array.isArray(b[k])) deep(a[k] = a[k] || {}, b[k]);
        else if (b[k] !== undefined && b[k] !== null && b[k] !== "") a[k] = Number(b[k]);
      }
      return a;
    };
    return deep(base, over);
  }

  const UP = (n) => (n > 0 ? Math.ceil(n - 1e-9) : 0);
  const tierWeight = (rarity) => (rarity >= 4 ? 1 : rarity === 3 ? 1 / 3 : 1 / 9);
  const RELIC_5_STEP = [0, 1000, 1250, 1650, 2100, 2600, 3150, 3800, 4500, 5250, 6100, 7000, 7950, 8950, 9950, 10750];

  function relicExp(from, to, count) {
    const f = Math.max(0, Math.min(15, Math.floor(Number(from) || 0)));
    const t = Math.max(0, Math.min(15, Math.floor(Number(to) || 0)));
    const cnt = Math.max(0, Math.min(6, Math.floor(Number(count) || 0)));
    let expPerPiece = 0;
    for (let lv = f + 1; lv <= t; lv++) expPerPiece += RELIC_5_STEP[lv] || 0;
    const exp = expPerPiece * cnt;
    const crystals = Math.floor(exp / 1000);
    const rem1 = exp % 1000;
    const fragments = Math.floor(rem1 / 500);
    const rest = rem1 % 500;
    return { from: f, to: t, count: cnt, expPerPiece, exp, credits: exp, crystals, fragments, rest };
  }

  function plan(opts) {
    opts = opts || {};
    const max = META.maxLevel || 80;
    const from = clampLevel(opts.from === undefined ? 1 : opts.from, max);
    const to = clampLevel(opts.to === undefined ? max : opts.to, max);
    const cFrom = clampLevel(opts.charFrom === undefined ? from : opts.charFrom, max);
    const cTo = clampLevel(opts.charTo === undefined ? to : opts.charTo, max);
    const lFrom = clampLevel(opts.lcFrom === undefined ? from : opts.lcFrom, max);
    const lTo = clampLevel(opts.lcTo === undefined ? to : opts.lcTo, max);
    const R = mergeRates(opts.rates);
    const owned = opts.owned || {};
    const own = (id) => Number(owned[String(id)] || owned[id] || 0);

    const parts = [];
    let trace = null;
    if (opts.character) {
      parts.push({ kind: "character", m: materials("character", opts.character, cFrom, cTo, { ascended: !!opts.charAscended }) });
      const ent = typeof opts.character === "object" ? opts.character : findCharacter(opts.character);
      if (opts.includeTraces !== false) {
        if (opts.traceOverride && typeof opts.traceOverride === "object") {
          trace = { credits: Number(opts.traceOverride.credits) || 0, mats: opts.traceOverride.mats || {} };
        } else if (ent && ent.trace) {
          trace = ent.trace;
        }
      }
    }
    if (opts.lightCone) parts.push({ kind: "lightcone", m: materials("lightcone", opts.lightCone, lFrom, lTo, { ascended: !!opts.lcAscended }) });
    const traceMats = trace ? Object.keys(trace.mats || {}).filter((id) => trace.mats[id] > 0).map((id) => material(id, trace.mats[id])) : [];

    const rows = [];
    const byKind = (k) => {
      const merged = new Map();
      const push = (m) => {
        if (m.kind !== k) return;
        const prev = merged.get(m.id);
        if (prev) prev.count += m.count;
        else merged.set(m.id, Object.assign({}, m));
      };
      for (const p of parts) for (const m of p.m.mats) push(m);
      for (const m of traceMats) push(m);
      return [...merged.values()];
    };
    const sum = (list) => list.reduce((a, m) => a + m.count, 0);
    const sumLack = (list) => list.reduce((a, m) => a + Math.max(0, m.count - own(m.id)), 0);

    // 1) 经验（按书折算已拥有）
    for (const p of parts) {
      const rate = R.calyx.exp[p.kind] || 0;
      const ids = ((curves[p.kind] && curves[p.kind].books) || []).map((b) => String(b[0]));
      let haveExp = 0;
      for (const id of ids) {
        const exp = curves[p.kind].books.find((b) => String(b[0]) === id)[1];
        haveExp += own(id) * Number(exp);
      }
      const need = p.m.exp;
      const lack = Math.max(0, need - haveExp);
      const topBookId = ids[0];
      rows.push({
        key: "exp:" + p.kind, kind: "calyx-exp",
        label: p.kind === "character" ? "角色经验（回忆之蕾）" : "光锥经验（以太之蕾）",
        icon: (topBookId && items[topBookId] && items[topBookId].icon) || "",
        unit: "经验", need, owned: Math.min(haveExp, need), lack,
        perRun: rate, perRunUnit: "经验/次",
        runs: rate ? UP(lack / rate) : 0,
        stamina: rate ? UP(lack / rate) * R.stamina.calyx : 0,
      });
    }

    // 2) 信用点（升级 + 晋阶 + 行迹 + 遗器强化）
    const extraCredits = Number(opts.extraCredits) || 0;
    const creditNeed = parts.reduce((a, p) => a + p.m.totalCredits, 0) + (trace ? trace.credits : 0) + extraCredits;
    if (creditNeed > 0) {
      const lack = Math.max(0, creditNeed - own("2"));
      const runs = R.calyx.credits > 0 ? UP(lack / R.calyx.credits) : 0;
      rows.push({ key: "credits", kind: "calyx-credits", label: "信用点（藏珍之蕾）",
        icon: (items["2"] && items["2"].icon) || "",
        unit: "信用点", need: creditNeed, owned: Math.min(own("2"), creditNeed), lack,
        perRun: R.calyx.credits, perRunUnit: "信用点/次", runs,
        stamina: runs * R.stamina.calyx });
    }

    // 3) 拟造花萼材料（行迹/晋阶）：按系列折成最高阶
    const series = new Map();
    for (const m of byKind("calyx")) {
      const key = String(m.id).slice(0, -1);
      if (!series.has(key)) series.set(key, []);
      series.get(key).push(m);
    }
    const tracePer = (R.calyx.trace.purple || 0) + (R.calyx.trace.blue || 0) / 3 + (R.calyx.trace.green || 0) / 9;
    for (const [key, list] of series) {
      const needEq = list.reduce((a, m) => a + m.count * tierWeight(m.rarity), 0);
      let haveEq = 0;
      for (const it of Object.keys(items)) {
        if (String(it).slice(0, -1) === key) haveEq += own(it) * tierWeight(items[it].rarity);
      }
      const lackEq = Math.max(0, needEq - haveEq);
      const runs = tracePer > 0 ? UP(lackEq / tracePer) : 0;
      const top = list.reduce((a, m) => (m.rarity > a.rarity ? m : a), list[0]);
      rows.push({ key: "calyx:" + key, kind: "calyx-trace", label: top.name.replace(/之[^之]*$/, "") + "系列（拟造花萼）",
        icon: top.icon || "",
        source: (top.sources && top.sources[0] && top.sources[0].text) || "",
        unit: "最高阶等效", need: needEq, owned: Math.min(haveEq, needEq), lack: lackEq,
        perRun: tracePer, perRunUnit: "最高阶等效/次", runs, stamina: runs * R.stamina.calyx,
        detail: list.map((m) => m.name + " ×" + m.count),
        detailItems: list.map((m) => ({ id: m.id, name: m.name, icon: m.icon || "", rarity: m.rarity || 1, count: m.count })) });
    }

    // 4) 凝滞虚影（每个 BOSS 单独算）
    for (const m of byKind("stagnant")) {
      const lack = Math.max(0, m.count - own(m.id));
      const runs = R.stagnant.perRun > 0 ? UP(lack / R.stagnant.perRun) : 0;
      rows.push({ key: "stagnant:" + m.id, kind: "stagnant", label: m.name,
        icon: m.icon || "",
        unit: "件", need: m.count, owned: Math.min(own(m.id), m.count), lack,
        perRun: R.stagnant.perRun, perRunUnit: "件/次", runs, stamina: runs * R.stamina.stagnant,
        source: (m.sources && m.sources[0] && m.sources[0].text) || "" });
    }

    // 5) 历战余响（仅周本掉落材料；命运的足迹独立列出，不计入周本次数）
    const weekly = byKind("weekly");
    if (weekly.length) {
      const wNeed = sum(weekly);
      const wLack = sumLack(weekly);
      const runs = R.echo.perRun > 0 ? UP(wLack / R.echo.perRun) : 0;
      const wTop = weekly[0];
      rows.push({ key: "echo", kind: "echo", label: "历战余响（周本）",
        icon: (wTop && wTop.icon) || "",
        source: (wTop && wTop.sources && wTop.sources[0] && wTop.sources[0].text) || "",
        unit: "件", need: wNeed, owned: wNeed - wLack, lack: wLack,
        perRun: R.echo.perRun, perRunUnit: "周本材料/次",
        runs, stamina: runs * R.stamina.echo,
        detail: weekly.map((m) => m.name + " ×" + m.count + "（缺 " + Math.max(0, m.count - own(m.id)) + "）"),
        detailItems: weekly.map((m) => ({
          id: m.id, name: m.name, icon: m.icon || "", rarity: m.rarity || 1,
          count: m.count, lack: Math.max(0, m.count - own(m.id)),
        })) });
    }

    // 5b) 命运的足迹：不消耗开拓力（模拟/差分宇宙积分、无名勋礼、活动、商店兑换）
    const fate = byKind("trace_stone");
    if (fate.length) {
      const fNeed = sum(fate), fLack = sumLack(fate);
      const fTop = fate[0];
      rows.push({ key: "fate", kind: "fate", label: "命运的足迹（模拟/差分宇宙 · 活动 · 商店）",
        icon: (fTop && fTop.icon) || "",
        unit: "个", need: fNeed, owned: fNeed - fLack, lack: fLack,
        perRun: null, perRunUnit: "", runs: null, stamina: 0,
        detail: fate.map((m) => m.name + " ×" + m.count + "（缺 " + Math.max(0, m.count - own(m.id)) + "）"),
        detailItems: fate.map((m) => ({
          id: m.id, name: m.name, icon: m.icon || "", rarity: m.rarity || 1,
          count: m.count, lack: Math.max(0, m.count - own(m.id)),
        })) });
    }

    // 6) 敌人掉落：不消耗体力，给清单
    const enemies = byKind("enemy");
    if (enemies.length) {
      rows.push({ key: "enemy", kind: "enemy", label: "敌人掉落（野外 / 模拟宇宙）",
        unit: "件", need: sum(enemies), owned: sum(enemies) - sumLack(enemies), lack: sumLack(enemies),
        perRun: null, perRunUnit: "", runs: null, stamina: 0,
        detail: enemies.map((m) => m.name + " ×" + m.count + "（缺 " + Math.max(0, m.count - own(m.id)) + "）"),
        detailItems: enemies.map((m) => ({
          id: m.id, name: m.name, icon: m.icon || "", rarity: m.rarity || 1,
          count: m.count, lack: Math.max(0, m.count - own(m.id)),
        })) });
    }

    const calyxRuns = rows.filter((r) => r.kind.startsWith("calyx")).reduce((a, r) => a + r.runs, 0);
    const stagnantRuns = rows.filter((r) => r.kind === "stagnant").reduce((a, r) => a + r.runs, 0);
    const echoRuns = rows.filter((r) => r.kind === "echo").reduce((a, r) => a + r.runs, 0);
    const weeklyCap = R.echo.weeklyCap || 3;
    return {
      from, to,
      rows,
      totals: {
        calyxRuns, stagnantRuns, echoRuns,
        runs: calyxRuns + stagnantRuns + echoRuns,
        stamina: calyxRuns * R.stamina.calyx + stagnantRuns * R.stamina.stagnant + echoRuns * R.stamina.echo,
        weeklyWeeks: echoRuns ? Math.ceil(echoRuns / weeklyCap) : 0,
      },
      rates: R,
    };
  }


  function routes(target) {
    const c = typeof target === "object" && target ? target : findCharacter(target);
    if (!c) return [];
    const bag = new Map();
    for (const src of [c.asc, c.trace]) {
      if (!src) continue;
      for (const [id, n] of Object.entries(src.mats || {})) {
        const it = items[id] || {};
        for (const s of it.sources || []) {
          if (!["stagnant", "calyx", "echo"].includes(s.kind) || !s.place) continue;
          const key = s.kind + "|" + s.place;
          if (!bag.has(key)) bag.set(key, { kind: s.kind, place: s.place, items: new Map() });
          const b = bag.get(key);
          b.items.set(id, (b.items.get(id) || 0) + n);
        }
      }
    }
    const order = { stagnant: 0, calyx: 1, echo: 2 };
    return [...bag.values()]
      .sort((a, b) => order[a.kind] - order[b.kind] || a.place.localeCompare(b.place))
      .map((b) => ({
        kind: b.kind,
        place: b.place,
        items: [...b.items.entries()].map(([id, n]) => material(id, n)),
      }));
  }

  /** 敌人/阵营掉落：[{faction, items:[{id,name,count,sources}]}] */
  function relicRec(target) {
    const c = typeof target === "object" && target ? target : findCharacter(target);
    return (c && c.relicRec) || null;
  }

  function enemyDrops(target) {
    const c = typeof target === "object" && target ? target : findCharacter(target);
    if (!c) return [];
    const bag = new Map();
    for (const src of [c.asc, c.trace]) {
      if (!src) continue;
      for (const [id, n] of Object.entries(src.mats || {})) {
        const it = items[id] || {};
        const hit = (it.sources || []).find((s) => s.kind === "enemy" && s.place);
        if (!hit) continue;
        if (!bag.has(hit.place)) bag.set(hit.place, new Map());
        const g = bag.get(hit.place);
        g.set(id, (g.get(id) || 0) + n);
      }
    }
    return [...bag.entries()].map(([faction, m]) => ({
      faction,
      items: [...m.entries()].map(([id, n]) => material(id, n)),
    }));
  }

  return {
    data: D,
    meta: META,
    accuracy: META.accuracy,
    characters,
    lightCones,
    items,
    curves,
    character: (id) => CHAR_BY_ID.get(String(id)) || null,
    lightCone: (id) => LC_BY_ID.get(String(id)) || null,
    findCharacter,
    findLightCone,
    search,
    levelCurve,
    expBetween,
    bookCombo,
    materials,
    relicExp,
    plan,
    rates: (D && D.rates) || DEFAULT_RATES,
    calc,
    routes,
    enemyDrops,
    relicRec,
  };
});
