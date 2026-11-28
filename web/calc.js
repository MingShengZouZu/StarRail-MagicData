(() => {
  /* =====================================================================
   * 养成计算器模块（角色 + 光锥 + 遗器 + 内嵌行迹图 + 刷取计划）
   * ===================================================================== */
  function create(ctx) {
    const { D, chars, cones, items, relics, CURVES, MAXLV, $, fmt, esc, star, iconUrl, matChip } = ctx;

    const calcView = $('#calc');
    const calcChar = $('#calc-char');
    const calcCone = $('#calc-cone');
    const calcFrom = $('#calc-from');
    const calcTo = $('#calc-to');
    const calcFromR = $('#calc-from-range');
    const calcToR = $('#calc-to-range');
    const calcWarn = $('#calc-warn');
    const calcOut = $('#calc-out');
    const calcSlots = $('#calc-slots');
    const calcTraceBox = $('#calc-trace-box');
    const calcPicker = $('#calc-picker');

    const P_PLAN = 'sr.planOwned';
    const P_RATES = 'sr.rates';
    const P_CALC = 'sr.calcState';
    const P_OCR = 'sr.ocrInventory';
    const P_STAM_OPTS = 'sr.staminaOpts';

    const state = {
      lcFrom: 1,
      lcTo: MAXLV,
      lcSync: true,
      charAscended: false,
      lcAscended: false,
      relicOuter1: '',
      relicOuter2: '',
      relicOuterMode: '4', // '4' | '2+2'
      relicInner: '',
      relicCount: 0,
      relicFrom: 0,
      relicTo: 15,
      activeTab: 'plan', // 'plan' | 'mats' | 'routes'
      traceOpen: true,
      traceMountedCid: null,
      traceSummary: null, // { cid, credits, mats, preset, activeCount, totalCount }
      lastRecCharId: null,
      picker: null, // { kind, slot, q, rarity, element, path, samePathOnly }
      ocr: null, // { exists, source, updatedAt, count, items, stamina, rev }
      staminaOpts: { usePower: true, useReserved: false, useFuel: false },
      ocrPolling: false,
      ocrSyncedOnce: false,
    };

    const ELEM_MAP = {
      Physical: '物理', Fire: '火', Ice: '冰', Thunder: '雷',
      Wind: '风', Quantum: '量子', Imaginary: '虚数',
    };

    function readJSON(key, dflt) {
      try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(dflt)); }
      catch (e) { return dflt; }
    }
    function writeJSON(key, v) {
      try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* 隐私模式忽略 */ }
    }
    function saveCalcPrefs() { /* 刷新恢复默认，不跨刷新持久化 */ }
    // 页面加载/刷新时全部恢复默认（防止浏览器表单恢复或残留已填数量）
    if (calcChar) calcChar.value = '';
    if (calcCone) calcCone.value = '';
    if (calcFrom) calcFrom.value = '1';
    if (calcTo) calcTo.value = String(MAXLV);
    if (calcFromR) calcFromR.value = '1';
    if (calcToR) calcToR.value = String(MAXLV);
    try {
      localStorage.removeItem(P_CALC);
      localStorage.removeItem(P_PLAN);
    } catch (e) { /* ignore */ }

    /* ---------- StarRailOCR 背包库存与体力同步 ---------- */
    function emptyOcr() {
      return { exists: false, source: '', updatedAt: '', count: 0, items: {}, stamina: null, rev: 0 };
    }
    function normalizeOcrPayload(raw, prev) {
      if (!raw || typeof raw !== 'object') return emptyOcr();
      const base = prev && prev.exists ? prev : emptyOcr();
      // 支持整包 inventory+stamina，也兼容单独导入 stamina.json
      const isStaminaOnly = raw.schema === 'starrail-magicdata-stamina-v1' && !raw.items && ('power' in raw || 'fuel' in raw);
      const rawItems = isStaminaOnly ? base.items : (raw.items && typeof raw.items === 'object' ? raw.items : base.items);
      const cleanItems = {};
      for (const [k, v] of Object.entries(rawItems || {})) {
        const n = Number(v);
        if (k && Number.isFinite(n) && n >= 0) cleanItems[String(k)] = n;
      }
      const rawStam = isStaminaOnly ? raw : (raw.stamina && typeof raw.stamina === 'object' ? raw.stamina : (raw.stamina === null ? null : base.stamina));
      let stamina = null;
      if (rawStam && typeof rawStam === 'object') {
        const power = Math.max(0, Number(rawStam.power) || 0);
        const powerMax = Math.max(1, Number(rawStam.powerMax) || 300);
        const reservedPower = Math.max(0, Number(rawStam.reservedPower) || 0);
        const fuel = Math.max(0, Number(rawStam.fuel) || 0);
        const fuelPowerValue = Math.max(1, Number(rawStam.fuelPowerValue) || 60);
        const totalAvailablePower = Number.isFinite(Number(rawStam.totalAvailablePower))
          ? Math.max(0, Number(rawStam.totalAvailablePower))
          : (power + reservedPower + fuel * fuelPowerValue);
        stamina = {
          schema: rawStam.schema || 'starrail-magicdata-stamina-v1',
          source: rawStam.source || raw.source || base.source || 'StarRailOCR',
          updatedAt: rawStam.updatedAt || raw.updatedAt || '',
          power, powerMax, reservedPower, fuel, fuelPowerValue, totalAvailablePower,
          stellarJade: Math.max(0, Number(rawStam.stellarJade) || 0),
        };
      }
      const count = Object.keys(cleanItems).length;
      const exists = raw.exists === false ? false : (count > 0 || !!stamina);
      return {
        exists,
        source: raw.source || (stamina && stamina.source) || base.source || 'StarRailOCR',
        updatedAt: raw.updatedAt || (stamina && stamina.updatedAt) || base.updatedAt || '',
        count,
        items: cleanItems,
        stamina,
        rev: Number(raw.rev) || (base.rev || 0),
      };
    }
    state.ocr = normalizeOcrPayload(readJSON(P_OCR, null));
    {
      const savedOpts = readJSON(P_STAM_OPTS, null);
      if (savedOpts && typeof savedOpts === 'object') {
        state.staminaOpts = {
          usePower: savedOpts.usePower !== false,
          useReserved: !!savedOpts.useReserved,
          useFuel: !!savedOpts.useFuel,
        };
      }
    }

    function applyInventory(payload, opts = {}) {
      const next = normalizeOcrPayload(payload, opts.merge ? state.ocr : null);
      state.ocr = next;
      if (next.exists) writeJSON(P_OCR, next);
      else { try { localStorage.removeItem(P_OCR); } catch (e) { /* ignore */ } }
      if (opts.resetManual !== false) {
        try { localStorage.removeItem(P_PLAN); } catch (e) { /* ignore */ }
      }
      if (opts.rerender !== false && !calcView.hidden) renderResultsOnly();
      return next;
    }

    async function fetchServerInventory(silent) {
      if (typeof fetch !== 'function' || !/^https?:$/i.test(location.protocol || '')) return false;
      try {
        const r = await fetch('/api/inventory', { cache: 'no-store' });
        if (!r.ok) return false;
        const data = await r.json();
        if (!data || !data.ok) return false;
        if (data.exists) {
          const changed = data.rev !== state.ocr.rev || !state.ocr.exists;
          applyInventory(data, { resetManual: changed, rerender: changed || !silent });
        } else if (state.ocr.exists && data.rev > state.ocr.rev) {
          applyInventory(emptyOcr(), { resetManual: true, rerender: true });
        }
        return true;
      } catch (e) {
        return false;
      }
    }

    async function clearServerInventory() {
      applyInventory(emptyOcr(), { resetManual: true, rerender: true });
      if (typeof fetch === 'function' && /^https?:$/i.test(location.protocol || '')) {
        try {
          await fetch('/api/inventory', { method: 'DELETE', headers: { 'X-SR-Request': '1' } });
        } catch (e) { /* ignore */ }
      }
    }

    function staminaCreditInfo(needStamina) {
      const st = state.ocr && state.ocr.stamina;
      const need = Math.max(0, Number(needStamina) || 0);
      const baseDays = need > 0 ? Math.round((need / 240) * 10) / 10 : 0;
      if (!st) {
        return { hasStamina: false, deduct: 0, netStamina: need, netDays: baseDays, power: 0, reserved: 0, fuel: 0, fuelPower: 0, totalAvail: 0 };
      }
      const power = Math.max(0, Number(st.power) || 0);
      const reserved = Math.max(0, Number(st.reservedPower) || 0);
      const fuel = Math.max(0, Number(st.fuel) || 0);
      const fuelVal = Math.max(1, Number(st.fuelPowerValue) || 60);
      const fuelPower = fuel * fuelVal;
      const o = state.staminaOpts || { usePower: true, useReserved: false, useFuel: false };
      const deduct = (o.usePower ? power : 0) + (o.useReserved ? reserved : 0) + (o.useFuel ? fuelPower : 0);
      const netStamina = Math.max(0, need - deduct);
      const netDays = netStamina > 0 ? Math.round((netStamina / 240) * 10) / 10 : 0;
      return { hasStamina: true, deduct, netStamina, netDays, power, reserved, fuel, fuelPower, totalAvail: st.totalAvailablePower || (power + reserved + fuelPower) };
    }

    function fmtSyncTime(iso) {
      if (!iso) return '';
      const m = String(iso).match(/(\d{2}-\d{2})[T ](\d{2}:\d{2})/);
      return m ? `${m[1]} ${m[2]}` : String(iso).slice(0, 16);
    }

    function renderOcrBar() {
      const ocr = state.ocr || emptyOcr();
      const st = ocr.stamina;
      const o = state.staminaOpts || { usePower: true, useReserved: false, useFuel: false };
      const statusHtml = ocr.exists
        ? `<span class="ocr-badge on">✦ ${esc(ocr.source || 'StarRailOCR')} 已同步</span>
           <span class="ocr-meta">${ocr.count ? `${ocr.count} 种材料` : ''}${ocr.updatedAt ? ` · ${esc(fmtSyncTime(ocr.updatedAt))}` : ''}</span>`
        : `<span class="ocr-badge">背包未同步</span>
           <span class="ocr-meta">支持 StarRailOCR 实时推送（POST /api/inventory）或本地导入 JSON</span>`;
      const staminaHtml = st ? `
        <div class="ocr-stam-row">
          <span class="ocr-stam-lbl">体力抵扣：</span>
          <label class="ocr-chk"><input type="checkbox" data-stam-opt="usePower" ${o.usePower ? 'checked' : ''}> 开拓力 <b>${fmt(st.power)}/${fmt(st.powerMax)}</b></label>
          <label class="ocr-chk"><input type="checkbox" data-stam-opt="useReserved" ${o.useReserved ? 'checked' : ''}> 后备 <b>${fmt(st.reservedPower)}</b></label>
          <label class="ocr-chk"><input type="checkbox" data-stam-opt="useFuel" ${o.useFuel ? 'checked' : ''}> 燃料 <b>${fmt(st.fuel)}</b><span class="hint">（=${fmt(st.fuel * (st.fuelPowerValue || 60))}）</span></label>
          <span class="ocr-pill">总可用 <b>${fmt(st.totalAvailablePower)}</b></span>
          ${st.stellarJade ? `<span class="ocr-pill jade">星琼 <b>${fmt(st.stellarJade)}</b></span>` : ''}
        </div>` : '';
      return `
        <div class="ocr-bar" id="ocr-bar">
          <div class="ocr-top">
            <div class="ocr-info">${statusHtml}</div>
            <div class="ocr-acts">
              <button type="button" class="chip sm" id="ocr-sync-btn" title="从本机服务拉取最新 StarRailOCR 数据">刷新同步</button>
              <button type="button" class="chip sm" id="ocr-import-btn" title="手动选择 inventory.json 或 stamina.json">导入 JSON</button>
              <input type="file" id="ocr-file-input" accept=".json,application/json" hidden>
              ${ocr.exists ? '<button type="button" class="chip sm" id="ocr-restore-btn" title="清除手动微调并恢复为 OCR 数值">恢复 OCR</button>' : ''}
              ${ocr.exists ? '<button type="button" class="chip sm" id="ocr-clear-btn" title="清空已同步的背包与体力数据">清空库存</button>' : ''}
            </div>
          </div>
          ${staminaHtml}
        </div>`;
    }

    function startOcrPolling() {
      if (state.ocrPolling || typeof fetch !== 'function' || !/^https?:$/i.test(location.protocol || '')) return;
      state.ocrPolling = true;
      const checkRev = async () => {
        if (calcView.hidden) return;
        try {
          const r = await fetch('/api/status', { cache: 'no-store' });
          if (!r.ok) return;
          const s = await r.json();
          if (s && typeof s.inventoryRev === 'number' && s.inventoryRev !== state.ocr.rev) {
            await fetchServerInventory(true);
          }
        } catch (e) { /* ignore */ }
      };
      setInterval(checkRev, 3500);
      window.addEventListener('focus', checkRev);
    }

    function specialIconUrl(kind) {
      if (kind === 'credit') {
        if (items['2'] && items['2'].icon) return iconUrl(items['2'].icon);
        return (window.SRIcons && window.SRIcons.credit) || '';
      }
      if (kind === 'relicCrystal') return (window.SRIcons && window.SRIcons.relicCrystal) || '';
      if (kind === 'relicFragment') return (window.SRIcons && window.SRIcons.relicFragment) || '';
      return '';
    }
    function specialIconImg(kind, cls = 'inline-mat-ico') {
      const u = specialIconUrl(kind);
      return u ? `<img class="${cls}" src="${u}" alt="" onerror="this.style.display='none'">` : '';
    }

    function num(v) {
      if (v === null || v === undefined || !Number.isFinite(v)) return '—';
      return Number.isInteger(v) ? fmt(v) : (Math.round(v * 10) / 10).toLocaleString('en-US');
    }

    function pickByName(list, raw) {
      const s = (raw || '').trim().toLowerCase();
      if (!s) return null;
      return list.find(x => x.name.toLowerCase() === s)
        || list.find(x => x.name.toLowerCase().includes(s))
        || null;
    }

    function findRelic(idOrName) {
      if (!idOrName) return null;
      return relics.find(r => r.id === idOrName || r.name === idOrName) || null;
    }

    function isInnerRelic(r) {
      return !!(r && (r.kind === '位面饰品' || r.kind === 'ornament'));
    }

    function paintRanges(scope) {
      (scope || document).querySelectorAll('input[type="range"]').forEach(el => {
        const min = Number(el.min) || 0, max = Number(el.max) || 0, v = Number(el.value) || 0;
        const p = max > min ? ((v - min) / (max - min)) * 100 : 0;
        el.style.setProperty('--p', p + '%');
      });
    }

    function syncRangeFromNum() {
      if (calcFromR) calcFromR.value = calcFrom.value;
      if (calcToR) calcToR.value = calcTo.value;
      if (state.lcSync) {
        state.lcFrom = clampLv(calcFrom.value, 1);
        state.lcTo = clampLv(calcTo.value, MAXLV);
      }
    }

    function syncNumFromRange(which) {
      const src = which === 'from' ? calcFromR : calcToR;
      const dst = which === 'from' ? calcFrom : calcTo;
      if (src && dst) dst.value = src.value;
      if (state.lcSync) {
        state.lcFrom = clampLv(calcFrom.value, 1);
        state.lcTo = clampLv(calcTo.value, MAXLV);
      }
    }

    function clampLv(v, fallback) {
      let n = parseInt(v, 10);
      if (!Number.isFinite(n)) n = fallback;
      return Math.min(Math.max(n, 1), MAXLV);
    }

    function readPlanOwned() { return readJSON(P_PLAN, {}); }

    function currentTraceOverride(c) {
      if (!c) return null;
      if (state.traceSummary && state.traceSummary.cid === c.id) {
        return { credits: state.traceSummary.credits, mats: state.traceSummary.mats };
      }
      return null;
    }

    function relicSummary() {
      if (typeof SRData === 'undefined' || !SRData.relicExp) {
        return { from: 0, to: 15, count: 0, expPerPiece: 0, exp: 0, credits: 0, crystals: 0, fragments: 0, rest: 0 };
      }
      return SRData.relicExp(state.relicFrom, state.relicTo, state.relicCount);
    }

    /* ---------- 槽位卡片渲染（角色 / 光锥 / 遗器） ---------- */
    function renderSlots(c, lc, cx, cy, lx, ly) {
      if (!calcSlots) return;
      const rel = relicSummary();
      const outer1 = findRelic(state.relicOuter1);
      const outer2 = state.relicOuterMode === '2+2' ? findRelic(state.relicOuter2) : null;
      const inner = findRelic(state.relicInner);
      const hasRec = !!(c && c.relicRec && ((c.relicRec.sets4 && c.relicRec.sets4.length) || (c.relicRec.sets2 && c.relicRec.sets2.length)));

      const promoLvs = (D.meta && D.meta.promoLevels) || [20, 30, 40, 50, 60, 70];
      const showCharAsc = promoLvs.includes(cx) && cx < cy;
      const showLcAsc = promoLvs.includes(lx) && lx < ly;
      const charCard = `
        <div class="panel calc-slot calc-slot-char">
          <div class="slot-head">
            <span class="slot-tag">角色</span>
            <div class="slot-head-acts">
              <button type="button" class="chip sm" data-pick="char">${c ? '更换' : '选择角色'}</button>
              ${c ? '<button type="button" class="chip sm ghost-chip" data-clear="char">清空</button>' : ''}
            </div>
          </div>
          ${c ? `
            <div class="slot-entity" data-pick="char" title="点击更换角色">
              <div class="slot-art char-art r${c.rarity}">
                <img src="${iconUrl(c.preview || c.icon)}" alt="${esc(c.name)}" onerror="this.src='${iconUrl(c.icon)}'">
              </div>
              <div class="slot-info">
                <div class="slot-name">${esc(c.name)}</div>
                <div class="slot-meta"><span class="stars r${c.rarity}">${star(c.rarity)}</span> · ${esc(c.element)} · ${esc(c.path)}</div>
                <a class="slot-link" href="#/c/${c.id}" onclick="event.stopPropagation()">查看角色详情 →</a>
              </div>
            </div>
          ` : `
            <button type="button" class="slot-empty" data-pick="char">
              <span class="slot-plus">+</span>
              <span>点击选择要培养的角色</span>
              <span class="hint">支持按星级 / 属性 / 命途筛选</span>
            </button>
          `}
          <div class="slot-lv">
            <div class="slot-lv-row">
              <span class="slot-lv-lbl">等级区间</span>
              <span class="slot-lv-inputs">
                <input type="number" class="lv-num" data-lv="cFrom" min="1" max="${MAXLV}" value="${cx}" aria-label="角色起始等级">
                <span class="lv-arrow">→</span>
                <input type="number" class="lv-num" data-lv="cTo" min="1" max="${MAXLV}" value="${cy}" aria-label="角色目标等级">
              </span>
            </div>
            <div class="slot-sliders">
              <input type="range" class="lv-rng" data-lv="cFrom" min="1" max="${MAXLV}" value="${cx}" aria-label="角色起始等级滑块">
              <input type="range" class="lv-rng" data-lv="cTo" min="1" max="${MAXLV}" value="${cy}" aria-label="角色目标等级滑块">
            </div>
            <div class="slot-quick">
              <button type="button" class="chip sm" data-qchar="1,80">1→80</button>
              <button type="button" class="chip sm" data-qchar="1,70">1→70</button>
              <button type="button" class="chip sm" data-qchar="70,80">70→80</button>
              <button type="button" class="chip sm" data-qchar="80,80">满级</button>
              ${showCharAsc ? `<label class="asc-toggle" title="当前 ${cx} 级已完成突破（${cx}/${cx + 10}），跳过本次晋阶消耗"><input type="checkbox" id="calc-char-asc" ${state.charAscended ? 'checked' : ''}> 已突破(${cx}/${cx + 10})</label>` : ''}
            </div>
          </div>
        </div>`;

      const lcCard = `
        <div class="panel calc-slot calc-slot-lc">
          <div class="slot-head">
            <span class="slot-tag">光锥 <em class="opt">可选</em></span>
            <div class="slot-head-acts">
              <button type="button" class="chip sm" data-pick="lc">${lc ? '更换' : '选择光锥'}</button>
              ${lc ? '<button type="button" class="chip sm ghost-chip" data-clear="lc">清空</button>' : ''}
            </div>
          </div>
          ${lc ? `
            <div class="slot-entity" data-pick="lc" title="点击更换光锥">
              <div class="slot-art lc-art r${lc.rarity}">
                <img src="${iconUrl(lc.preview || lc.icon)}" alt="${esc(lc.name)}" onerror="this.src='${iconUrl(lc.icon)}'">
              </div>
              <div class="slot-info">
                <div class="slot-name">${esc(lc.name)}</div>
                <div class="slot-meta"><span class="stars r${lc.rarity}">${star(lc.rarity)}</span>${lc.path ? ' · ' + esc(lc.path) : ''}</div>
                ${c && lc.path && lc.path !== c.path ? `<div class="slot-warn-mini">命途与 ${esc(c.name)}（${esc(c.path)}）不同</div>` : ''}
              </div>
            </div>
          ` : `
            <button type="button" class="slot-empty" data-pick="lc">
              <span class="slot-plus">+</span>
              <span>点击选择搭配光锥</span>
              <span class="hint">${c ? `已选 ${esc(c.name)}，弹窗默认优先展示「${esc(c.path)}」光锥` : '可独立于角色单独计算光锥材料'}</span>
            </button>
          `}
          <div class="slot-lv">
            <div class="slot-lv-row">
              <span class="slot-lv-lbl">等级区间</span>
              <label class="sync-toggle" title="跟随角色等级区间自动变化">
                <input type="checkbox" id="calc-lc-sync" ${state.lcSync ? 'checked' : ''}> 同步角色
              </label>
              <span class="slot-lv-inputs">
                <input type="number" class="lv-num" data-lv="lFrom" min="1" max="${MAXLV}" value="${lx}" aria-label="光锥起始等级">
                <span class="lv-arrow">→</span>
                <input type="number" class="lv-num" data-lv="lTo" min="1" max="${MAXLV}" value="${ly}" aria-label="光锥目标等级">
              </span>
            </div>
            <div class="slot-sliders">
              <input type="range" class="lv-rng" data-lv="lFrom" min="1" max="${MAXLV}" value="${lx}" aria-label="光锥起始等级滑块">
              <input type="range" class="lv-rng" data-lv="lTo" min="1" max="${MAXLV}" value="${ly}" aria-label="光锥目标等级滑块">
            </div>
            <div class="slot-quick">
              <button type="button" class="chip sm" data-qlc="1,80">1→80</button>
              <button type="button" class="chip sm" data-qlc="1,70">1→70</button>
              <button type="button" class="chip sm" data-qlc="70,80">70→80</button>
              <button type="button" class="chip sm" data-qlc="80,80">满级</button>
              ${showLcAsc ? `<label class="asc-toggle" title="当前 ${lx} 级已完成突破（${lx}/${lx + 10}），跳过本次晋阶消耗"><input type="checkbox" id="calc-lc-asc" ${state.lcAscended ? 'checked' : ''}> 已突破(${lx}/${lx + 10})</label>` : ''}
            </div>
          </div>
        </div>`;

      const relicItemBtn = (slotKey, label, r) => `
        <button type="button" class="relic-pick-row" data-pick="relic" data-slot="${slotKey}">
          ${r
            ? `<img src="${iconUrl(r.icon)}" alt="" onerror="this.style.visibility='hidden'">
               <span class="rp-body">
                 <span class="rp-name">${esc(r.name)}</span>
                 <span class="rp-src">${esc(r.source || r.kind || '')}</span>
               </span>`
            : `<span class="rp-placeholder">+</span>
               <span class="rp-body">
                 <span class="rp-name muted">选择${label}</span>
                 <span class="rp-src">点击打开遗器列表</span>
               </span>`}
        </button>`;

      const relicCard = `
        <div class="panel calc-slot calc-slot-relic">
          <div class="slot-head">
            <span class="slot-tag">遗器 <em class="opt">配装 & 强化</em></span>
            <div class="slot-head-acts">
              ${hasRec ? '<button type="button" class="chip sm accent-chip" id="calc-apply-rec">套用推荐</button>' : ''}
              <button type="button" class="chip sm" id="calc-relic-mode">${state.relicOuterMode === '4' ? '切 2+2' : '切 4件套'}</button>
              ${(outer1 || outer2 || inner || state.relicCount > 0) ? '<button type="button" class="chip sm ghost-chip" data-clear="relic">清空</button>' : ''}
            </div>
          </div>
          <div class="relic-slot-list">
            ${relicItemBtn('outer1', state.relicOuterMode === '4' ? '外圈 4件套' : '外圈 2件套 A', outer1)}
            ${state.relicOuterMode === '2+2' ? relicItemBtn('outer2', '外圈 2件套 B', outer2) : ''}
            ${relicItemBtn('inner', '内圈 2件套（位面饰品）', inner)}
          </div>
          <div class="relic-enh">
            <div class="slot-lv-row">
              <span class="slot-lv-lbl">5★ 强化估算</span>
              <span class="slot-lv-inputs">
                <select id="calc-rel-cnt" aria-label="强化件数">
                  ${[0, 1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${state.relicCount === n ? 'selected' : ''}>${n} 件</option>`).join('')}
                </select>
                <span class="lv-arrow">·</span>
                <input type="number" class="lv-num sm-num" id="calc-rel-from" min="0" max="15" value="${state.relicFrom}" aria-label="遗器起始等级">
                <span class="lv-arrow">→</span>
                <input type="number" class="lv-num sm-num" id="calc-rel-to" min="0" max="15" value="${state.relicTo}" aria-label="遗器目标等级">
              </span>
            </div>
            <div class="slot-quick">
              <button type="button" class="chip sm ${state.relicCount === 6 && state.relicFrom === 0 && state.relicTo === 15 ? 'on' : ''}" data-qrel="6,0,15">6件 +0→+15</button>
              <button type="button" class="chip sm ${state.relicCount === 4 && state.relicFrom === 0 && state.relicTo === 15 ? 'on' : ''}" data-qrel="4,0,15">4件 +0→+15</button>
              <button type="button" class="chip sm ${state.relicCount === 0 ? 'on' : ''}" data-qrel="0,0,15">不计强化</button>
            </div>
            <div class="relic-enh-sum">
              ${rel.exp > 0
                ? `<span>经验 <b>${fmt(rel.exp)}</b></span><span>${specialIconImg('relicCrystal')}遗失晶块 <b>×${fmt(rel.crystals)}</b>${rel.fragments ? ` + ${specialIconImg('relicFragment')}碎金×${rel.fragments}` : ''}</span><span>${specialIconImg('credit')}信用点 <b class="gold">${fmt(rel.credits)}</b></span>`
                : '<span class="hint">仅统计强化经验与信用点，不计入刷取体力</span>'}
            </div>
          </div>
        </div>`;

      const A = window.SRAnim;
      if (A && A.smoothSize) {
        A.smoothSize(calcSlots, () => { calcSlots.innerHTML = charCard + lcCard + relicCard; });
      } else {
        calcSlots.innerHTML = charCard + lcCard + relicCard;
      }
      paintRanges(calcSlots);
      bindSlotEvents(c);
    }

    function applyCharRelicRec(c, enableEnhanceIfZero) {
      if (!c || !c.relicRec) return false;
      const s4 = (c.relicRec.sets4 || [])[0];
      const s2 = (c.relicRec.sets2 || [])[0];
      if (!s4 && !s2) return false;
      state.relicOuterMode = '4';
      state.relicOuter1 = s4 ? s4.name : '';
      state.relicOuter2 = '';
      state.relicInner = s2 ? s2.name : '';
      if (enableEnhanceIfZero && state.relicCount === 0) {
        state.relicCount = 6;
        state.relicFrom = 0;
        state.relicTo = 15;
      }
      saveCalcPrefs();
      return true;
    }

    function resetRelicSlot() {
      state.relicOuterMode = '4';
      state.relicOuter1 = '';
      state.relicOuter2 = '';
      state.relicInner = '';
      state.relicCount = 0;
      state.relicFrom = 0;
      state.relicTo = 15;
      saveCalcPrefs();
    }

    function bindSlotEvents(c) {
      calcSlots.querySelectorAll('[data-pick]').forEach(el => {
        el.addEventListener('click', () => openPicker(el.dataset.pick, el.dataset.slot || ''));
      });
      calcSlots.querySelectorAll('[data-clear]').forEach(el => {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          const k = el.dataset.clear;
          if (k === 'char') {
            calcChar.value = '';
            state.traceMountedCid = null;
            state.traceSummary = null;
            state.lastRecCharId = null;
            resetRelicSlot();
          } else if (k === 'lc') {
            calcCone.value = '';
          } else if (k === 'relic') {
            resetRelicSlot();
          }
          render();
        });
      });

      const applyRec = calcSlots.querySelector('#calc-apply-rec');
      if (applyRec && c && c.relicRec) {
        applyRec.addEventListener('click', () => {
          applyCharRelicRec(c, true);
          render();
        });
      }

      const modeBtn = calcSlots.querySelector('#calc-relic-mode');
      if (modeBtn) {
        modeBtn.addEventListener('click', () => {
          state.relicOuterMode = state.relicOuterMode === '4' ? '2+2' : '4';
          if (state.relicOuterMode === '4') state.relicOuter2 = '';
          saveCalcPrefs();
          render();
        });
      }

      const syncCb = calcSlots.querySelector('#calc-lc-sync');
      if (syncCb) {
        syncCb.addEventListener('change', () => {
          state.lcSync = syncCb.checked;
          if (state.lcSync) {
            state.lcFrom = clampLv(calcFrom.value, 1);
            state.lcTo = clampLv(calcTo.value, MAXLV);
            state.lcAscended = state.charAscended;
          }
          saveCalcPrefs();
          render();
        });
      }

      const charAscCb = calcSlots.querySelector('#calc-char-asc');
      if (charAscCb) {
        charAscCb.addEventListener('change', () => {
          state.charAscended = charAscCb.checked;
          if (state.lcSync) state.lcAscended = state.charAscended;
          render();
        });
      }
      const lcAscCb = calcSlots.querySelector('#calc-lc-asc');
      if (lcAscCb) {
        lcAscCb.addEventListener('change', () => {
          state.lcAscended = lcAscCb.checked;
          render();
        });
      }

      calcSlots.querySelectorAll('[data-lv]').forEach(inp => {
        const key = inp.dataset.lv;
        const onVal = () => {
          const v = clampLv(inp.value, key.endsWith('From') ? 1 : MAXLV);
          if (key === 'cFrom') {
            calcFrom.value = String(v);
            if (calcFromR) calcFromR.value = String(v);
            if (state.lcSync) state.lcFrom = v;
          } else if (key === 'cTo') {
            calcTo.value = String(v);
            if (calcToR) calcToR.value = String(v);
            if (state.lcSync) state.lcTo = v;
          } else if (key === 'lFrom') {
            state.lcSync = false;
            state.lcFrom = v;
          } else if (key === 'lTo') {
            state.lcSync = false;
            state.lcTo = v;
          }
          saveCalcPrefs();
          // 仅同步同槽位的配对控件，避免拖动滑块时丢失焦点
          calcSlots.querySelectorAll(`[data-lv="${key}"]`).forEach(other => {
            if (other !== inp) other.value = String(v);
          });
          if (state.lcSync && (key === 'cFrom' || key === 'cTo')) {
            const lk = key === 'cFrom' ? 'lFrom' : 'lTo';
            calcSlots.querySelectorAll(`[data-lv="${lk}"]`).forEach(other => { other.value = String(v); });
          }
          if (!state.lcSync && syncCb) syncCb.checked = false;
          paintRanges(calcSlots);
          renderResultsOnly();
        };
        inp.addEventListener('input', onVal);
        inp.addEventListener('change', onVal);
      });

      calcSlots.querySelectorAll('[data-qchar]').forEach(b => {
        b.addEventListener('click', () => {
          const [f, t] = b.dataset.qchar.split(',');
          calcFrom.value = f;
          calcTo.value = t;
          syncRangeFromNum();
          saveCalcPrefs();
          render();
        });
      });

      calcSlots.querySelectorAll('[data-qlc]').forEach(b => {
        b.addEventListener('click', () => {
          const [f, t] = b.dataset.qlc.split(',').map(Number);
          state.lcSync = false;
          state.lcFrom = f;
          state.lcTo = t;
          saveCalcPrefs();
          render();
        });
      });

      const relCnt = calcSlots.querySelector('#calc-rel-cnt');
      const relFrom = calcSlots.querySelector('#calc-rel-from');
      const relTo = calcSlots.querySelector('#calc-rel-to');
      if (relCnt) relCnt.addEventListener('change', () => {
        state.relicCount = Number(relCnt.value) || 0;
        saveCalcPrefs();
        render();
      });
      [relFrom, relTo].forEach(el => {
        if (!el) return;
        el.addEventListener('change', () => {
          state.relicFrom = Math.max(0, Math.min(15, parseInt(relFrom.value, 10) || 0));
          state.relicTo = Math.max(0, Math.min(15, parseInt(relTo.value, 10) || 0));
          if (state.relicTo < state.relicFrom) state.relicTo = state.relicFrom;
          saveCalcPrefs();
          render();
        });
      });
      calcSlots.querySelectorAll('[data-qrel]').forEach(b => {
        b.addEventListener('click', () => {
          const [cnt, f, t] = b.dataset.qrel.split(',').map(Number);
          state.relicCount = cnt;
          state.relicFrom = f;
          state.relicTo = t;
          saveCalcPrefs();
          render();
        });
      });
    }

    /* ---------- 嵌入行迹图面板 ---------- */
    function syncEmbeddedTrace(c) {
      if (!calcTraceBox) return;
      if (!c) {
        calcTraceBox.hidden = true;
        calcTraceBox.innerHTML = '';
        state.traceMountedCid = null;
        state.traceSummary = null;
        return;
      }
      calcTraceBox.hidden = false;
      if (state.traceMountedCid === c.id && calcTraceBox.querySelector('.tr-svg')) {
        updateTracePanelBadge();
        return;
      }
      state.traceMountedCid = c.id;
      const withTraces = localStorage.getItem('sr.traces') !== '0';
      calcTraceBox.innerHTML = `
        <div class="panel calc-trace-panel">
          <div class="calc-trace-head">
            <div class="calc-trace-title">
              <h3>${esc(c.name)} · 行迹图规划</h3>
              <span class="badge" id="calc-trace-badge">加载行迹图…</span>
            </div>
            <button type="button" class="chip sm" id="calc-trace-toggle">${state.traceOpen ? '收起行迹图' : '展开行迹图'}</button>
          </div>
          <div class="calc-trace-stage" ${state.traceOpen ? '' : 'hidden'}></div>
        </div>`;

      const stage = calcTraceBox.querySelector('.calc-trace-stage');
      const tog = calcTraceBox.querySelector('#calc-trace-toggle');
      if (tog) {
        tog.addEventListener('click', () => {
          const panel = calcTraceBox.querySelector('.calc-trace-panel');
          const apply = () => {
            state.traceOpen = !state.traceOpen;
            stage.hidden = !state.traceOpen;
            tog.textContent = state.traceOpen ? '收起行迹图' : '展开行迹图';
          };
          if (window.SRAnim && window.SRAnim.smoothSize && panel) window.SRAnim.smoothSize(panel, apply);
          else apply();
        });
      }

      if (typeof window.SRTraceView !== 'undefined' && window.SRTraceView.render) {
        window.SRTraceView.render(c.id, {
          D, chars, items, fmt, esc, iconUrl,
          embed: true,
          uid: 'calc-tr',
          container: stage,
          defaultPreset: withTraces ? 'full' : 'none',
          onChange: (summary) => {
            if (state.traceMountedCid !== summary.cid) return;
            const prev = state.traceSummary;
            state.traceSummary = summary;
            if (prev && prev.cid === summary.cid && summary.credits > 0 && localStorage.getItem('sr.traces') === '0') {
              try { localStorage.setItem('sr.traces', '1'); } catch (e) { /* ignore */ }
            }
            updateTracePanelBadge();
            renderResultsOnly();
          },
        });
      } else {
        stage.innerHTML = '<p class="hint">行迹图模块未加载</p>';
      }
    }

    function updateTracePanelBadge() {
      const badge = calcTraceBox && calcTraceBox.querySelector('#calc-trace-badge');
      if (!badge) return;
      const s = state.traceSummary;
      if (!s) { badge.textContent = '使用默认满行迹'; return; }
      const pMap = { none: '不计行迹', starter: '开荒 1/6/6/6', common: '常用 1/8/8/8', advanced: '进阶 1/10/10/10', full: '全满', custom: '自定义' };
      badge.textContent = `${pMap[s.preset] || '自定义'} · 信用点 ${fmt(s.credits)}`;
    }

    /* ---------- 计算明细模块 ---------- */
    function calcPart(kind, target, x, y, ascended) {
      if (!target) return '';
      const r = SRData.materials(kind, target, x, y, { ascended: !!ascended });
      const exp = r.exp, credits = r.levelCredits, ascCredits = r.ascCredits;
      const books = { list: r.books, rest: r.rest };
      const stages = r.stages;
      const label = kind === 'character' ? '角色' : '光锥';
      const pathInfo = kind === 'character' ? ` · ${esc(target.path)}·${esc(target.element)}` : (target.path ? ` · ${esc(target.path)}` : '');

      const booksHtml = books.list.map(b => {
        const it = items[b.id] || { name: b.id, rarity: 4, sources: [] };
        const src = (it.sources || [])[0];
        return `<li class="mat r${it.rarity}" title="${esc(it.name)} ×${fmt(b.count)}${src ? '\n' + esc(src.text) : ''}">
          <img src="${iconUrl(it.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
          <div class="mline"><span class="nm">${esc(it.name)}</span><span class="num">×${fmt(b.count)}</span></div>
          <div class="src"><span class="key">${esc(src ? src.text : '拟造花萼（金）· 各处')}</span><span>${esc(label)}经验材料</span></div>
        </li>`;
      }).join('') || '<li class="hint">经验为 0</li>';

      const stageHtml = stages.length ? stages.map(s => `
        <div class="stage">
          <span class="stage-lv">${s.level} 级突破</span>
          <div class="mchipset">${(Array.isArray(s.mats) ? s.mats.map(m => matChip(m.id, m.count)) : Object.entries(s.mats).map(([id, n]) => matChip(id, n))).join('')}
            <span class="mchip credit">${specialIconImg('credit', '')}<span>信用点</span> <b>${fmt(s.credits)}</b></span></div>
        </div>`).join('') : '<p class="hint">这一段不跨晋阶节点，无需晋阶材料。</p>';

      return `
        <div class="panel calc-part">
          <h3>${label}：${esc(target.name)}${pathInfo} <span class="badge">${x} → ${y} 级</span></h3>
          <div class="summary">
            <div><div class="k">所需经验</div><div class="v">${fmt(exp)}</div></div>
            <div><div class="k">升级信用点</div><div class="v">${fmt(credits)}</div></div>
            <div><div class="k">晋阶信用点</div><div class="v">${fmt(ascCredits)}</div></div>
            <div><div class="k">信用点合计</div><div class="v">${fmt(credits + ascCredits)}</div></div>
          </div>
          <div class="credits">经验书折算 ${books.rest ? `（余 ${fmt(books.rest)} 经验，可按低级书微调）` : '（刚好）'}</div>
          <ul class="mats">${booksHtml}</ul>
          <h4 class="subhead">晋阶材料</h4>
          ${stageHtml}
        </div>`;
    }

    function renderTraceMatsPart(c, withTraces) {
      if (!c) return '';
      const ov = currentTraceOverride(c);
      const tr = !withTraces ? { credits: 0, mats: {} } : (ov || c.trace || { credits: 0, mats: {} });
      const entries = Object.entries(tr.mats || {}).filter(([, n]) => n > 0);
      return `
        <div class="panel calc-part">
          <h3>行迹材料：${esc(c.name)} <span class="badge">${withTraces ? `信用点 ${fmt(tr.credits || 0)}` : '已关闭计入'}</span></h3>
          ${entries.length
            ? `<div class="mchipset">${entries.map(([id, n]) => matChip(id, n)).join('')}<span class="mchip credit">${specialIconImg('credit', '')}<span>信用点</span> <b>${fmt(tr.credits || 0)}</b></span></div>`
            : '<p class="hint">当前行迹配置无需消耗材料。</p>'}
        </div>`;
    }

    function renderRelicMatsPart() {
      const outer1 = findRelic(state.relicOuter1);
      const outer2 = state.relicOuterMode === '2+2' ? findRelic(state.relicOuter2) : null;
      const inner = findRelic(state.relicInner);
      const rel = relicSummary();
      if (!outer1 && !outer2 && !inner && rel.exp === 0) return '';
      const setsHtml = [
        outer1 && { tag: state.relicOuterMode === '4' ? '外圈 4件套' : '外圈 2件套 A', r: outer1 },
        outer2 && { tag: '外圈 2件套 B', r: outer2 },
        inner && { tag: '内圈 2件套', r: inner },
      ].filter(Boolean).map(({ tag, r }) => `
        <div class="calc-rel-detail">
          <img src="${iconUrl(r.icon)}" alt="" onerror="this.style.visibility='hidden'">
          <div>
            <div class="crd-head"><span class="badge">${tag}</span> <b>${esc(r.name)}</b> <span class="hint">${esc(r.source || '')}</span></div>
            ${r.set2 ? `<div class="crd-fx"><b>2件：</b>${esc(r.set2)}</div>` : ''}
            ${state.relicOuterMode === '4' && r.set4 ? `<div class="crd-fx"><b>4件：</b>${esc(r.set4)}</div>` : ''}
          </div>
        </div>`).join('');

      return `
        <div class="panel calc-part">
          <h3>遗器配置与强化 <span class="badge">${rel.count > 0 ? `${rel.count} 件 · +${rel.from} → +${rel.to}` : '仅配装参考'}</span></h3>
          ${setsHtml}
          ${rel.exp > 0 ? `
            <div class="summary" style="margin-top:12px">
              <div><div class="k">遗器经验</div><div class="v">${fmt(rel.exp)}</div></div>
              <div><div class="k">${specialIconImg('relicCrystal')}遗失晶块 (1000)</div><div class="v">×${fmt(rel.crystals)}</div></div>
              <div><div class="k">${specialIconImg('relicFragment')}遗失碎金 (500)</div><div class="v">×${fmt(rel.fragments)}${rel.rest ? ` (+${rel.rest})` : ''}</div></div>
              <div><div class="k">${specialIconImg('credit')}强化信用点</div><div class="v">${fmt(rel.credits)}</div></div>
            </div>` : ''}
        </div>`;
    }

    function renderRoutesTab(c, lc, cRes, lcRes, withTraces) {
      if (!c && !lc) return '<div class="panel"><p class="hint">先选择角色或光锥。</p></div>';
      const bag = new Map();
      const pushMat = (id, n) => {
        if (!n || n <= 0) return;
        const it = items[id] || {};
        for (const s of it.sources || []) {
          if (!['stagnant', 'calyx', 'echo'].includes(s.kind) || !s.place) continue;
          const key = s.kind + '|' + s.place;
          if (!bag.has(key)) bag.set(key, { kind: s.kind, place: s.place, items: new Map() });
          const b = bag.get(key);
          b.items.set(id, (b.items.get(id) || 0) + n);
        }
      };
      if (cRes && cRes.mats) for (const m of cRes.mats) pushMat(m.id, m.count);
      if (lcRes && lcRes.mats) for (const m of lcRes.mats) pushMat(m.id, m.count);
      if (c && withTraces) {
        const ov = currentTraceOverride(c);
        const tr = ov || c.trace || {};
        for (const [id, n] of Object.entries(tr.mats || {})) pushMat(id, n);
      }
      const order = { stagnant: 0, calyx: 1, echo: 2 };
      const list = [...bag.values()]
        .sort((a, b) => order[a.kind] - order[b.kind] || a.place.localeCompare(b.place))
        .map(b => ({
          kind: b.kind,
          place: b.place,
          items: [...b.items.entries()].map(([id, count]) => ({ id, count })),
        }));
      const outer1 = findRelic(state.relicOuter1);
      const outer2 = state.relicOuterMode === '2+2' ? findRelic(state.relicOuter2) : null;
      const inner = findRelic(state.relicInner);
      const kindLbl = { stagnant: '凝滞虚影', calyx: '拟造花萼', echo: '历战余响' };
      const rowsHtml = list.map(g => `
        <div class="route-row">
          <div class="route-head"><span class="badge">${kindLbl[g.kind] || g.kind}</span><b>${esc(g.place)}</b></div>
          <div class="mchipset">${g.items.map(m => matChip(m.id, m.count)).join('')}</div>
        </div>`).join('');
      const relicPlaces = [outer1, outer2, inner].filter(Boolean).map(r => `
        <div class="route-row">
          <div class="route-head"><span class="badge">${isInnerRelic(r) ? '差分宇宙' : '侵蚀隧洞'}</span><b>${esc(r.source || r.name)}</b></div>
          <div class="mchipset"><span class="mchip route-relic-chip"><img src="${iconUrl(r.icon)}" alt="" loading="lazy" onerror="this.style.display='none'"><span>${esc(r.name)}</span></span></div>
        </div>`).join('');
      return `
        <div class="panel">
          <h3>材料与遗器刷取出处 <span class="hint">已按当前等级区间、光锥与行迹勾选实时汇总</span></h3>
          ${rowsHtml || '<p class="hint">当前等级区间与行迹配置暂无需要刷取的秘境材料。</p>'}
          ${relicPlaces}
        </div>`;
    }

    /* ---------- 刷取计划 ---------- */
    function rateInputs(R) {
      const rows = [
        ['calyx.trace.purple', '行迹花萼「紫」/次', R.calyx.trace.purple],
        ['calyx.trace.blue', '行迹花萼「蓝」/次', R.calyx.trace.blue],
        ['calyx.trace.green', '行迹花萼「绿」/次', R.calyx.trace.green],
        ['calyx.exp.character', '角色经验/次', R.calyx.exp.character],
        ['calyx.exp.lightcone', '光锥经验/次', R.calyx.exp.lightcone],
        ['calyx.credits', '信用点/次', R.calyx.credits],
        ['stagnant.perRun', '凝滞虚影材料/次', R.stagnant.perRun],
        ['echo.perRun', '周本材料/次', R.echo.perRun],
        ['echo.weeklyCap', '周本每周上限', R.echo.weeklyCap],
      ];
      return rows.map(([k, label, v]) => `
        <label class="rate"><span>${label}</span>
          <input type="number" step="any" min="0" data-rate="${k}" value="${v}">
        </label>`).join('');
    }

    function planBase(c, lc, cx, cy, lx, ly, extraCredits) {
      const over = readJSON(P_RATES, {});
      const withTraces = localStorage.getItem('sr.traces') !== '0';
      const ocrOwned = (state.ocr && state.ocr.exists) ? state.ocr.items : undefined;
      const p = SRData.plan({
        character: c || undefined,
        lightCone: lc || undefined,
        charFrom: cx, charTo: cy,
        lcFrom: lx, lcTo: ly,
        charAscended: state.charAscended,
        lcAscended: state.lcAscended,
        rates: over,
        owned: ocrOwned,
        includeTraces: withTraces,
        traceOverride: withTraces ? currentTraceOverride(c) : null,
        extraCredits: extraCredits || 0,
      });
      return {
        rates: p.rates,
        weeklyCap: (p.rates.echo && p.rates.echo.weeklyCap) || 3,
        rows: p.rows.map(r => ({
          key: r.key, kind: r.kind, label: r.label, icon: r.icon || '', detail: r.detail, detailItems: r.detailItems || null, need: r.need,
          ocrOwned: r.owned || 0,
          perRun: r.perRun, perRunUnit: r.perRunUnit, source: r.source || '', unit: r.unit,
        })),
      };
    }

    function rowCalc(r, owned, rates) {
      const need = r.need || 0;
      const hasManual = owned && Object.prototype.hasOwnProperty.call(owned, r.key);
      const rawOwn = Math.max(0, Number(hasManual ? owned[r.key] : (r.ocrOwned || 0)));
      const own = rawOwn >= need - 1e-4 ? need : rawOwn;
      const lack = Math.max(0, need - own);
      const up = (n) => (n > 1e-9 ? Math.ceil(n - 1e-9) : 0);
      const runs = r.perRun > 0 ? up(lack / r.perRun) : ((r.kind === 'enemy' || r.kind === 'fate') ? null : 0);
      const st = (rates && rates.stamina) || { calyx: 10, stagnant: 30, echo: 30 };
      const perRunStamina = { 'calyx-exp': st.calyx, 'calyx-credits': st.calyx, 'calyx-trace': st.calyx, stagnant: st.stagnant, echo: st.echo }[r.kind] || 0;
      return { own, lack, runs, stamina: runs ? runs * perRunStamina : 0 };
    }

    function planTotals(base, owned) {
      let runs = 0, stamina = 0, echoRuns = 0, calyxRuns = 0, stagnantRuns = 0;
      for (const r of base.rows) {
        const d = rowCalc(r, owned, base.rates);
        runs += d.runs || 0;
        stamina += d.stamina || 0;
        if (r.kind === 'echo') echoRuns += d.runs || 0;
        else if (r.kind === 'stagnant') stagnantRuns += d.runs || 0;
        else if (r.kind && r.kind.startsWith('calyx')) calyxRuns += d.runs || 0;
      }
      const sc = staminaCreditInfo(stamina);
      return {
        runs, stamina, echoRuns, calyxRuns, stagnantRuns,
        days: stamina > 0 ? Math.round((stamina / 240) * 10) / 10 : 0,
        deductStamina: sc.deduct,
        netStamina: sc.netStamina,
        netDays: sc.netDays,
        hasStaminaCredit: sc.hasStamina,
        weeks: base.weeklyCap ? Math.ceil(echoRuns / base.weeklyCap) : 0,
      };
    }

    function staminaSubText(t) {
      if (!t || !t.stamina) return '无需额外开拓力';
      if (t.hasStaminaCredit && t.deductStamina > 0) {
        if (t.netStamina <= 0) return `扣现有 ${fmt(t.deductStamina)} 后已足够（当天可刷齐）`;
        return `扣现有 ${fmt(t.deductStamina)} 后还需 ${fmt(t.netStamina)}（约 ${t.netDays} 天）`;
      }
      return `约 ${t.days} 天（按 240/天）`;
    }

    function totalsHtml(t) {
      const stamExtra = t.stamina
        ? (t.hasStaminaCredit && t.deductStamina > 0
          ? (t.netStamina <= 0 ? `（现有 ${fmt(t.deductStamina)} 已够）` : `（扣现有后还需 ${fmt(t.netStamina)}，约 ${t.netDays} 天）`)
          : `（约 ${t.days} 天）`)
        : '';
      return `<span>合计 <b>${fmt(t.runs)}</b> 次</span>
        <span>开拓力 <b>${fmt(t.stamina)}</b>${stamExtra}</span>
        <span>其中历战余响 <b>${fmt(t.echoRuns)}</b> 次${t.weeks > 1 ? `（约 ${t.weeks} 周）` : ''}</span>`;
    }

    let planBaseCache = null;

    function renderPlan(base) {
      if (typeof SRData === 'undefined' || !SRData.plan) {
        return '<div class="panel plan"><h3>刷取计划</h3><p class="hint">srdata.js 未加载</p></div>';
      }
      if (!base) {
        return '<div class="panel plan"><h3>刷取计划</h3><p class="hint">先选角色或光锥。</p></div>';
      }
      const owned = readPlanOwned();
      const withTraces = localStorage.getItem('sr.traces') !== '0';
      const rows = base.rows.filter(r => r.kind !== 'enemy' && r.kind !== 'fate');
      const noStamRows = base.rows.filter(r => r.kind === 'fate' || r.kind === 'enemy');
      const detailChips = (list, withLack, rowLack) => list.map(m => {
        const ico = m.icon || (items[m.id] && items[m.id].icon) || '';
        const img = ico ? `<img class="pdetail-ico" src="${iconUrl(ico)}" alt="" loading="lazy" onerror="this.style.display='none'">` : '';
        const effLack = (withLack && list.length === 1 && rowLack != null) ? rowLack : m.lack;
        const lackTxt = withLack && effLack != null ? `（缺 <span class="dlack">${fmt(Math.round(effLack))}</span>）` : '';
        return `<span class="pdetail-chip">${img}<span>${esc(m.name)}</span> <b>×${fmt(m.count)}</b>${lackTxt}</span>`;
      }).join('');

      const body = rows.map(r => {
        const d = rowCalc(r, owned, base.rates);
        const done = d.lack <= 1e-4 && r.need > 0;
        const isFloat = !Number.isInteger(r.need);
        const stepAttr = isFloat ? '0.1' : '1';
        const ownDisplay = isFloat ? Math.round(d.own * 100) / 100 : Math.round(d.own);
        const rowIconSrc = r.icon
          ? iconUrl(r.icon)
          : (r.kind === 'calyx-credits' ? specialIconUrl('credit') : '');
        const detailHtml = r.detailItems && r.detailItems.length
          ? `<div class="pdetail">${detailChips(r.detailItems, r.kind === 'echo', d.lack)}</div>`
          : (r.detail ? `<div class="pdetail">${r.detail.map(esc).join(' · ')}</div>` : '');
        return `<tr data-key="${esc(r.key)}" data-kind="${esc(r.kind)}" data-float="${isFloat ? '1' : '0'}" class="${done ? 'is-done' : ''}">
          <td>
            <div class="plan-item-cell">
              ${rowIconSrc ? `<img class="plan-ico" src="${rowIconSrc}" alt="" loading="lazy" onerror="this.style.display='none'">` : ''}
              <div>
                <b>${esc(r.label)}</b>
                ${r.source ? `<span class="psrc">${esc(r.source)}</span>` : ''}
                ${detailHtml}
              </div>
            </div>
          </td>
          <td class="r need" data-label="需要">${num(r.need)}</td>
          <td class="owncell" data-label="已有">
            <div class="own-wrap">
              <input type="range" class="orng" min="0" max="${r.need}" step="${stepAttr}" value="${ownDisplay}" aria-label="${esc(r.label)} 已拥有">
              <input type="number" class="onum" min="0" max="${r.need}" step="${stepAttr}" value="${ownDisplay}" aria-label="${esc(r.label)} 已拥有数量">
              <button type="button" class="plan-fill" title="${done ? '清零' : '标记已齐'}">${done ? '↺' : '✓'}</button>
            </div>
          </td>
          <td class="r lack" data-label="缺少">${done ? '<span class="done-tag">已齐</span>' : num(d.lack)}</td>
          <td class="r per" data-label="每次">${r.perRun ? num(r.perRun) : '—'}</td>
          <td class="r runs" data-label="次数">${d.runs ? fmt(d.runs) : '—'}</td>
          <td class="r stam" data-label="体力">${d.stamina ? fmt(d.stamina) : '—'}</td>
        </tr>`;
      }).join('');
      const enemyNote = noStamRows.map(r => {
        const showLack = !!(state.ocr && state.ocr.exists);
        const bodyChips = r.detailItems && r.detailItems.length
          ? `<span class="enemy-chips">${detailChips(r.detailItems, showLack)}</span>`
          : r.detail.map(esc).join('，');
        const tailHint = r.kind === 'fate'
          ? '（不耗开拓力，通过模拟/差分宇宙积分、无名勋礼、活动或商店兑换获取）'
          : '（不耗开拓力，按地图/模拟宇宙刷取）';
        return `<div class="enemy-note"><b>${esc(r.label)}</b>：${bodyChips}<span class="hint">${tailHint}</span></div>`;
      }).join('');
      const t = planTotals(base, owned);
      return `<div class="panel plan">
        <h3>刷取计划 <span class="hint">拖动每行「已有」，缺口与次数实时重算</span>
          <label class="trace-toggle"><input type="checkbox" id="plan-traces" ${withTraces ? 'checked' : ''}> 含行迹</label></h3>
        <div class="plan-table-wrap">
          <table class="plan-table">
            <thead><tr><th>项目</th><th class="r">需要</th><th>已有</th><th class="r">缺少</th><th class="r">每次</th><th class="r">次数</th><th class="r">体力</th></tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>
        ${enemyNote}
        <div class="plan-foot">
          <div class="plan-total">${totalsHtml(t)}</div>
          <button class="chip" id="plan-clear">清空已填</button>
        </div>
        <details class="plan-rates">
          <summary>掉落参数（每次期望，可改；默认取维基均衡5 档）</summary>
          <div class="rates-grid">${rateInputs(base.rates)}</div>
          <p class="hint">花萼按「最高阶等效」折算（低阶 3:1 合成），行迹花萼一次产 0.155 紫 + 1 蓝 + 1.25 绿 ⇒ 约 0.63 紫/次；
          凝滞虚影 30 体力、周本 30 体力。数字来自 biligame 维基，会随版本变化。</p>
        </details>
      </div>`;
    }

    function updateDashboard(t, totalCredits, breakdownText) {
      const dash = calcOut.querySelector('.calc-dash');
      if (!dash) return;
      const bump = (el, next) => {
        if (!el || el.textContent === next) return;
        el.textContent = next;
        if (window.SRAnim && window.SRAnim.bump) window.SRAnim.bump(el);
      };
      const elC = dash.querySelector('[data-dash="credits"]');
      const elS = dash.querySelector('[data-dash="stamina"]');
      const elR = dash.querySelector('[data-dash="runs"]');
      const elE = dash.querySelector('[data-dash="echo"]');
      if (elC && totalCredits != null) {
        bump(elC.querySelector('.dv'), fmt(totalCredits));
        if (breakdownText != null) elC.querySelector('.ds').textContent = breakdownText;
      }
      if (elS && t) {
        bump(elS.querySelector('.dv'), fmt(t.stamina));
        elS.querySelector('.ds').textContent = staminaSubText(t);
      }
      if (elR && t) {
        bump(elR.querySelector('.dv'), fmt(t.runs) + ' 次');
        elR.querySelector('.ds').textContent = `花萼 ${t.calyxRuns} · 虚影 ${t.stagnantRuns} · 周本 ${t.echoRuns}`;
      }
      if (elE && t) {
        bump(elE.querySelector('.dv'), fmt(t.echoRuns) + ' 次');
        elE.querySelector('.ds').textContent = t.weeks ? `约需 ${t.weeks} 周（每周 3 次）` : '无需刷周本';
      }
    }

    function refreshPlan() {
      const base = planBaseCache;
      if (!base) return;
      const owned = readPlanOwned();
      calcOut.querySelectorAll('.plan-table tbody tr').forEach(tr => {
        const r = base.rows.find(x => x.key === tr.dataset.key);
        if (!r) return;
        const d = rowCalc(r, owned, base.rates);
        const done = d.lack <= 1e-4 && r.need > 0;
        tr.classList.toggle('is-done', done);
        tr.querySelector('.lack').innerHTML = done ? '<span class="done-tag">已齐</span>' : num(d.lack);
        tr.querySelector('.runs').textContent = d.runs ? fmt(d.runs) : '—';
        tr.querySelector('.stam').textContent = d.stamina ? fmt(d.stamina) : '—';
        if (r.kind === 'echo') {
          const dl = tr.querySelector('.dlack');
          if (dl) dl.textContent = fmt(Math.round(d.lack));
        }
        const fb = tr.querySelector('.plan-fill');
        if (fb) { fb.textContent = done ? '↺' : '✓'; fb.title = done ? '清零' : '标记已齐'; }
      });
      const t = planTotals(base, owned);
      const box = calcOut.querySelector('.plan-total');
      if (box) box.innerHTML = totalsHtml(t);
      updateDashboard(t, null, null);
    }

    function bindPlan() {
      const syncBtn = $('#ocr-sync-btn');
      if (syncBtn) syncBtn.onclick = async () => {
        syncBtn.disabled = true;
        const ok = await fetchServerInventory(false);
        syncBtn.disabled = false;
        syncBtn.textContent = ok ? '已同步' : '无本机服务';
        setTimeout(() => { if (syncBtn) syncBtn.textContent = '刷新同步'; }, 1400);
      };
      const impBtn = $('#ocr-import-btn');
      const fileInp = $('#ocr-file-input');
      if (impBtn && fileInp) {
        impBtn.onclick = () => fileInp.click();
        fileInp.onchange = () => {
          const f = fileInp.files && fileInp.files[0];
          if (!f) return;
          const reader = new FileReader();
          reader.onload = () => {
            try {
              const obj = JSON.parse(String(reader.result || '{}'));
              applyInventory(obj, { merge: true, resetManual: true, rerender: true });
            } catch (e) {
              alert('JSON 格式无法解析：' + e.message);
            }
          };
          reader.readAsText(f, 'utf-8');
          fileInp.value = '';
        };
      }
      const restoreBtn = $('#ocr-restore-btn');
      if (restoreBtn) restoreBtn.onclick = () => {
        try { localStorage.removeItem(P_PLAN); } catch (e) { /* ignore */ }
        renderResultsOnly();
      };
      const ocrClrBtn = $('#ocr-clear-btn');
      if (ocrClrBtn) ocrClrBtn.onclick = () => { clearServerInventory(); };
      calcOut.querySelectorAll('[data-stam-opt]').forEach(chk => {
        chk.onchange = () => {
          state.staminaOpts[chk.dataset.stamOpt] = !!chk.checked;
          writeJSON(P_STAM_OPTS, state.staminaOpts);
          if (planBaseCache) refreshPlan();
          else renderResultsOnly();
        };
      });

      calcOut.querySelectorAll('.calc-tab-btn').forEach(b => {
        b.addEventListener('click', () => {
          state.activeTab = b.dataset.tab;
          const apply = () => {
            calcOut.querySelectorAll('.calc-tab-btn').forEach(x => x.classList.toggle('on', x === b));
            calcOut.querySelectorAll('[data-tab-panel]').forEach(p => { p.hidden = p.dataset.tabPanel !== state.activeTab; });
          };
          if (window.SRAnim && window.SRAnim.smoothSize) window.SRAnim.smoothSize(calcOut, apply);
          else apply();
        });
      });

      if (!calcOut.querySelector('.plan')) return;
      const trs = calcOut.querySelectorAll('.plan-table tbody tr');
      trs.forEach(tr => {
        const key = tr.dataset.key;
        const rng = tr.querySelector('.orng'), numEl = tr.querySelector('.onum'), fillBtn = tr.querySelector('.plan-fill');
        if (!rng || !numEl) return;
        const max = Number(rng.max) || 0;
        const isFloat = tr.dataset.float === '1';
        const setVal = (v, from) => {
          const raw = Number(v);
          let val = Number.isFinite(raw) ? raw : 0;
          if (!isFloat) val = Math.round(val);
          else if (max - val < 1e-4) val = max;
          else val = Math.round(val * 100) / 100;
          val = Math.max(0, Math.min(val, max));
          const disp = isFloat ? String(Math.round(val * 100) / 100) : String(val);
          if (from !== rng) rng.value = disp;
          if (from !== numEl) numEl.value = disp;
          const owned = readPlanOwned(); owned[key] = val; writeJSON(P_PLAN, owned);
          paintRanges(tr);
          refreshPlan();
        };
        rng.addEventListener('input', () => setVal(rng.value, rng));
        numEl.addEventListener('input', () => setVal(numEl.value, numEl));
        numEl.addEventListener('change', () => setVal(numEl.value, numEl));
        if (fillBtn) {
          fillBtn.addEventListener('click', () => {
            const cur = Number(readPlanOwned()[key] || numEl.value || 0);
            setVal(cur >= max - 1e-4 ? 0 : max, null);
          });
        }
      });
      paintRanges(calcOut);
      const tt = $('#plan-traces');
      if (tt) tt.onchange = () => {
        try { localStorage.setItem('sr.traces', tt.checked ? '1' : '0'); } catch (e) { /* ignore */ }
        renderResultsOnly();
      };
      const clr = $('#plan-clear');
      if (clr) clr.onclick = () => {
        try { localStorage.removeItem(P_PLAN); } catch (e) { /* ignore */ }
        renderResultsOnly();
      };
      calcOut.querySelectorAll('[data-rate]').forEach(inp => {
        inp.onchange = () => {
          const path = inp.dataset.rate.split('.');
          const over = readJSON(P_RATES, {});
          let node = over;
          for (let i = 0; i < path.length - 1; i++) node = node[path[i]] = (node[path[i]] && typeof node[path[i]] === 'object') ? node[path[i]] : {};
          const v = Number(inp.value);
          if (Number.isFinite(v) && v >= 0) node[path[path.length - 1]] = v;
          writeJSON(P_RATES, over);
          renderResultsOnly();
        };
      });
    }

    /* ---------- 结果区渲染 ---------- */
    function readInputs() {
      const cx = clampLv(calcFrom.value, 1);
      const cy = clampLv(calcTo.value, MAXLV);
      const lx = state.lcSync ? cx : clampLv(state.lcFrom, 1);
      const ly = state.lcSync ? cy : clampLv(state.lcTo, MAXLV);
      const c = pickByName(chars, calcChar.value);
      const lc = pickByName(cones, calcCone.value);
      return { cx, cy, lx, ly, c, lc };
    }

    function renderResultsOnly() {
      if (calcView.hidden) return;
      const { cx, cy, lx, ly, c, lc } = readInputs();
      const rel = relicSummary();

      let warn = '';
      if (cy < cx) warn = '目标等级需高于起始等级';
      else if (ly < lx && lc) warn = '光锥目标等级需高于起始等级';
      else if (cy === cx && (!lc || ly === lx)) warn = '起始=目标：已在该等级，不再消耗经验/晋阶材料（行迹仍按下方勾选计算）';
      if (calcChar.value.trim() && !c) warn = '没找到这个角色';
      else if (calcCone.value.trim() && !lc) warn = '没找到这个光锥';
      calcWarn.textContent = warn;

      if (cy < cx || (lc && ly < lx)) {
        calcOut.innerHTML = '<p class="hint">把目标等级设成比起始等级大即可开始计算。</p>';
        return;
      }

      const withTraces = localStorage.getItem('sr.traces') !== '0';
      const cRes = c ? SRData.materials('character', c, cx, cy, { ascended: state.charAscended }) : null;
      const lcRes = lc ? SRData.materials('lightcone', lc, lx, ly, { ascended: state.lcAscended }) : null;
      const traceOv = currentTraceOverride(c);
      const traceCredits = (c && withTraces)
        ? (traceOv ? traceOv.credits : ((c.trace && c.trace.credits) || 0))
        : 0;
      const ascAndExpCredits = (cRes ? cRes.totalCredits : 0) + (lcRes ? lcRes.totalCredits : 0);
      const grandCredits = ascAndExpCredits + traceCredits + rel.credits;

      const hasEntity = !!(c || lc);
      const base = hasEntity ? planBase(c, lc, cx, cy, lx, ly, rel.credits) : null;
      planBaseCache = base;
      const owned = readPlanOwned();
      const t = base ? planTotals(base, owned) : { runs: 0, stamina: 0, echoRuns: 0, calyxRuns: 0, stagnantRuns: 0, days: 0, weeks: 0 };

      const creditParts = [];
      if (cRes) creditParts.push(`角色 ${fmt(cRes.totalCredits)}`);
      if (lcRes) creditParts.push(`光锥 ${fmt(lcRes.totalCredits)}`);
      if (traceCredits) creditParts.push(`行迹 ${fmt(traceCredits)}`);
      if (rel.credits) creditParts.push(`遗器 ${fmt(rel.credits)}`);

      const outHtml = `
        ${renderOcrBar()}
        <div class="calc-dash">
          <div class="dash-card" data-dash="credits">
            <div class="dk">本次养成总信用点</div>
            <div class="dv gold">${fmt(grandCredits)}</div>
            <div class="ds">${creditParts.length ? creditParts.join(' · ') : '选择角色 / 光锥 / 遗器后显示明细'}</div>
          </div>
          <div class="dash-card" data-dash="stamina">
            <div class="dk">预计总开拓力</div>
            <div class="dv">${fmt(t.stamina)}</div>
            <div class="ds">${staminaSubText(t)}</div>
          </div>
          <div class="dash-card" data-dash="runs">
            <div class="dk">刷取总次数</div>
            <div class="dv">${fmt(t.runs)} 次</div>
            <div class="ds">花萼 ${t.calyxRuns} · 虚影 ${t.stagnantRuns} · 周本 ${t.echoRuns}</div>
          </div>
          <div class="dash-card" data-dash="echo">
            <div class="dk">历战余响（周本）</div>
            <div class="dv">${fmt(t.echoRuns)} 次</div>
            <div class="ds">${t.weeks ? `约需 ${t.weeks} 周（每周 3 次）` : '无需刷周本'}</div>
          </div>
        </div>

        ${hasEntity && (cRes && lcRes) ? `<div class="calc-total"><span>角色+光锥升级晋阶总信用点</span><b>${fmt(ascAndExpCredits)}</b><span class="hint">（不含行迹与遗器强化）</span></div>` : ''}

        <div class="calc-tabs" role="tablist">
          <button type="button" class="calc-tab-btn ${state.activeTab === 'plan' ? 'on' : ''}" data-tab="plan">刷取计划</button>
          <button type="button" class="calc-tab-btn ${state.activeTab === 'mats' ? 'on' : ''}" data-tab="mats">材料明细</button>
          <button type="button" class="calc-tab-btn ${state.activeTab === 'routes' ? 'on' : ''}" data-tab="routes">刷取路线</button>
        </div>

        <div data-tab-panel="plan" ${state.activeTab === 'plan' ? '' : 'hidden'}>
          ${renderPlan(base)}
        </div>
        <div data-tab-panel="mats" ${state.activeTab === 'mats' ? '' : 'hidden'}>
          ${calcPart('character', c, cx, cy, state.charAscended)}
          ${calcPart('lightcone', lc, lx, ly, state.lcAscended)}
          ${renderTraceMatsPart(c, withTraces)}
          ${renderRelicMatsPart()}
          ${!hasEntity && rel.exp === 0 ? '<div class="panel"><p class="hint">选择角色、光锥或遗器后即可查看材料明细。</p></div>' : ''}
        </div>
        <div data-tab-panel="routes" ${state.activeTab === 'routes' ? '' : 'hidden'}>
          ${renderRoutesTab(c, lc, cRes, lcRes, withTraces)}
        </div>

        <p class="hint calc-note">
          经验曲线：角色 1→80 = 5,800,000（290 本漫游指南），光锥按星级分别校准（5★ 995,700 / 4★ 663,800 / 3★ 398,280），段内为平滑插值 ±2%；
          升级信用点 = 经验 × ${CURVES.character.creditsRate}（角色）/ × ${CURVES.lightcone.creditsRate}（光锥），晋阶与行迹按游戏数据表精确累加；
          5★ 遗器 +0→+15 每件需 76,000 经验与 76,000 信用点（不估算遗器刷取体力）；命运的足迹不计入周本次数。
        </p>`;
      if (window.SRAnim && window.SRAnim.smoothSize) {
        window.SRAnim.smoothSize(calcOut, () => { calcOut.innerHTML = outHtml; });
      } else {
        calcOut.innerHTML = outHtml;
      }
      bindPlan();
    }

    function render() {
      if (calcView.hidden) return;
      if (!state.ocrSyncedOnce) {
        state.ocrSyncedOnce = true;
        fetchServerInventory(true);
        startOcrPolling();
      }
      const { cx, cy, lx, ly, c, lc } = readInputs();
      if (c && c.id !== state.lastRecCharId) {
        state.lastRecCharId = c.id;
        applyCharRelicRec(c, false);
      } else if (!c && state.lastRecCharId) {
        state.lastRecCharId = null;
        resetRelicSlot();
      }
      renderSlots(c, lc, cx, cy, lx, ly);
      syncEmbeddedTrace(c);
      renderResultsOnly();
    }

    /* ---------- 可视化选择器弹窗 ---------- */
    function openPicker(kind, slot) {
      if (!calcPicker) return;
      const c = pickByName(chars, calcChar.value);
      state.picker = {
        kind,
        slot: slot || '',
        q: '',
        rarity: 0,
        element: '',
        path: '',
        samePathOnly: kind === 'lc' && !!c,
      };
      calcPicker.hidden = false;
      document.body.style.overflow = 'hidden';
      renderPicker();
      const inp = calcPicker.querySelector('.picker-q');
      if (inp) setTimeout(() => inp.focus(), 10);
    }

    function closePicker() {
      if (!calcPicker || calcPicker.hidden) return;
      calcPicker.hidden = true;
      state.picker = null;
      document.body.style.overflow = '';
    }

    function renderPicker() {
      const p = state.picker;
      if (!p || !calcPicker) return;
      const c = pickByName(chars, calcChar.value);
      const qv = p.q.trim().toLowerCase();

      let title = '选择角色';
      let filtersHtml = '';
      let gridHtml = '';

      if (p.kind === 'char') {
        title = '选择要培养的角色';
        const elems = [...new Set(chars.map(x => x.element).filter(Boolean))];
        const paths = [...new Set(chars.map(x => x.path).filter(Boolean))];
        filtersHtml = `
          <div class="picker-chips">
            ${[0, 5, 4].map(r => `<button type="button" class="chip sm ${p.rarity === r ? 'on' : ''}" data-pf="rarity" data-pv="${r}">${r ? r + '★' : '全星级'}</button>`).join('')}
            ${['', ...elems].map(e => `<button type="button" class="chip sm ${p.element === e ? 'on' : ''}" data-pf="element" data-pv="${esc(e)}">${e || '全属性'}</button>`).join('')}
          </div>
          <div class="picker-chips">
            ${['', ...paths].map(pt => `<button type="button" class="chip sm ${p.path === pt ? 'on' : ''}" data-pf="path" data-pv="${esc(pt)}">${pt || '全命途'}</button>`).join('')}
          </div>`;
        const list = chars.filter(x =>
          (!p.rarity || x.rarity === p.rarity)
          && (!p.element || x.element === p.element)
          && (!p.path || x.path === p.path)
          && (!qv || x.name.toLowerCase().includes(qv) || (x.element || '').toLowerCase().includes(qv) || (x.path || '').toLowerCase().includes(qv))
        );
        gridHtml = list.length ? `<div class="picker-grid char-pgrid">${list.map(x => `
          <button type="button" class="pcard r${x.rarity} ${c && c.id === x.id ? 'picked' : ''}" data-choose="${esc(x.name)}">
            <img src="${iconUrl(x.preview || x.icon)}" alt="${esc(x.name)}" loading="lazy" onerror="this.src='${iconUrl(x.icon)}'">
            <div class="pcard-foot">
              <div class="pcard-nm">${esc(x.name)}</div>
              <div class="pcard-sub">${star(x.rarity)} · ${esc(x.element)}</div>
            </div>
          </button>`).join('')}</div>` : '<p class="empty">没有匹配的角色</p>';
      } else if (p.kind === 'lc') {
        title = '选择搭配光锥';
        const paths = [...new Set(cones.map(x => x.path).filter(Boolean))];
        filtersHtml = `
          <div class="picker-chips">
            ${c ? `<button type="button" class="chip sm ${p.samePathOnly ? 'on' : ''}" data-pf="samePath" data-pv="1">仅看「${esc(c.path)}」命途</button>` : ''}
            ${[0, 5, 4, 3].map(r => `<button type="button" class="chip sm ${p.rarity === r ? 'on' : ''}" data-pf="rarity" data-pv="${r}">${r ? r + '★' : '全星级'}</button>`).join('')}
            ${['', ...paths].map(pt => `<button type="button" class="chip sm ${!p.samePathOnly && p.path === pt ? 'on' : ''}" data-pf="path" data-pv="${esc(pt)}">${pt || '全命途'}</button>`).join('')}
          </div>`;
        const curLc = pickByName(cones, calcCone.value);
        const coneById = new Map(cones.map(x => [x.id, x]));
        const recList = (c && c.lcRec ? c.lcRec.map(r => coneById.get(r.id)).filter(Boolean) : []).filter(x => {
          if (p.rarity && x.rarity !== p.rarity) return false;
          if (qv && !(x.name.toLowerCase().includes(qv) || (x.path || '').toLowerCase().includes(qv) || ((x.skill && x.skill.name) || '').toLowerCase().includes(qv))) return false;
          return true;
        });
        let list = cones.filter(x => {
          if (p.rarity && x.rarity !== p.rarity) return false;
          if (p.samePathOnly && c && x.path !== c.path) return false;
          if (!p.samePathOnly && p.path && x.path !== p.path) return false;
          if (qv && !(x.name.toLowerCase().includes(qv) || (x.path || '').toLowerCase().includes(qv) || ((x.skill && x.skill.name) || '').toLowerCase().includes(qv))) return false;
          return true;
        });
        if (c && !p.samePathOnly) {
          list = [...list].sort((a, b) => (b.path === c.path ? 1 : 0) - (a.path === c.path ? 1 : 0) || b.rarity - a.rarity);
        }
        const recHtml = recList.length ? `
          <div class="picker-rec-sec">
            <div class="picker-sec-head"><b>推荐光锥</b><span class="badge">${esc(c.name)} · 社区推荐</span></div>
            <div class="dlc-grid picker-rec-grid">${recList.map((x, i) => {
              const skName = (x.skill && x.skill.name) || '';
              return `
              <button type="button" class="dlc-card r${x.rarity}${i === 0 ? ' is-top' : ''}${curLc && curLc.id === x.id ? ' picked' : ''}" data-choose="${esc(x.name)}">
                <div class="dlc-art">
                  <img src="${iconUrl(x.preview || x.icon)}" alt="${esc(x.name)}" loading="lazy" onerror="this.src='${iconUrl(x.icon)}'">
                </div>
                <div class="dlc-info">
                  <div class="dlc-nm"><span>${esc(x.name)}</span><span class="dlc-rec-tag${i === 0 ? ' top' : ''}">${i === 0 ? '首选' : '推荐'}</span></div>
                  <div class="dlc-sub"><span class="stars r${x.rarity}">${star(x.rarity)}</span>${skName ? ` · ${esc(skName)}` : ''}</div>
                </div>
              </button>`;
            }).join('')}</div>
          </div>` : '';
        const allHead = recList.length && list.length
          ? `<div class="picker-sec-head all"><b>${p.samePathOnly && c ? `全部「${esc(c.path)}」光锥` : '全部光锥'}</b><span class="badge">共 ${list.length} 张</span></div>`
          : '';
        gridHtml = recHtml + allHead + (list.length ? `<div class="picker-grid lc-pgrid">${list.map(x => `
          <button type="button" class="pcard lc-pcard r${x.rarity} ${curLc && curLc.id === x.id ? 'picked' : ''}" data-choose="${esc(x.name)}">
            <img src="${iconUrl(x.preview || x.icon)}" alt="${esc(x.name)}" loading="lazy" onerror="this.src='${iconUrl(x.icon)}'">
            <div class="pcard-foot">
              <div class="pcard-nm">${esc(x.name)}</div>
              <div class="pcard-sub">${star(x.rarity)}${x.path ? ' · ' + esc(x.path) : ''}</div>
            </div>
          </button>`).join('')}</div>` : '<p class="empty">没有匹配的光锥</p>');
      } else if (p.kind === 'relic') {
        const isInner = p.slot === 'inner';
        title = isInner ? '选择内圈 2件套（位面饰品）' : '选择外圈隧洞遗器';
        const list = relics.filter(r =>
          (isInner ? isInnerRelic(r) : !isInnerRelic(r))
          && (!qv || r.name.toLowerCase().includes(qv) || (r.set2 || '').toLowerCase().includes(qv) || (r.set4 || '').toLowerCase().includes(qv) || (r.source || '').toLowerCase().includes(qv))
        );
        gridHtml = list.length ? `<div class="picker-relic-list">${list.map(r => `
          <button type="button" class="prelic" data-choose="${esc(r.name)}">
            <img src="${iconUrl(r.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
            <div class="prelic-body">
              <div class="prelic-head"><b>${esc(r.name)}</b><span class="hint">${esc(r.source || '')}</span></div>
              ${r.set2 ? `<div class="prelic-fx"><b>2件：</b>${esc(r.set2)}</div>` : ''}
              ${r.set4 ? `<div class="prelic-fx"><b>4件：</b>${esc(r.set4)}</div>` : ''}
            </div>
          </button>`).join('')}</div>` : '<p class="empty">没有匹配的遗器套装</p>';
      }

      calcPicker.innerHTML = `
        <div class="picker-dialog" role="document">
          <div class="picker-head">
            <h3>${title}</h3>
            <button type="button" class="lc-close" aria-label="关闭">×</button>
          </div>
          <div class="picker-search">
            <input type="search" class="picker-q" placeholder="输入关键词搜索…" value="${esc(p.q)}" autocomplete="off">
          </div>
          ${filtersHtml}
          <div class="picker-body">${gridHtml}</div>
        </div>`;

      calcPicker.querySelector('.lc-close').addEventListener('click', closePicker);
      const qInp = calcPicker.querySelector('.picker-q');
      qInp.addEventListener('input', () => {
        p.q = qInp.value;
        const pos = qInp.selectionStart;
        renderPicker();
        const nextInp = calcPicker.querySelector('.picker-q');
        if (nextInp) { nextInp.focus(); try { nextInp.setSelectionRange(pos, pos); } catch (e) {} }
      });
      calcPicker.querySelectorAll('[data-pf]').forEach(b => {
        b.addEventListener('click', () => {
          const f = b.dataset.pf, v = b.dataset.pv;
          if (f === 'rarity') p.rarity = Number(v);
          else if (f === 'element') p.element = v;
          else if (f === 'path') { p.path = v; p.samePathOnly = false; }
          else if (f === 'samePath') { p.samePathOnly = !p.samePathOnly; if (p.samePathOnly) p.path = ''; }
          renderPicker();
        });
      });
      calcPicker.querySelectorAll('[data-choose]').forEach(b => {
        b.addEventListener('click', () => {
          const name = b.dataset.choose;
          if (p.kind === 'char') {
            calcChar.value = name;
          } else if (p.kind === 'lc') {
            calcCone.value = name;
          } else if (p.kind === 'relic') {
            if (p.slot === 'outer1') state.relicOuter1 = name;
            else if (p.slot === 'outer2') state.relicOuter2 = name;
            else state.relicInner = name;
            if (state.relicCount === 0) state.relicCount = 6;
            saveCalcPrefs();
          }
          closePicker();
          render();
        });
      });
    }

    if (calcPicker) {
      calcPicker.addEventListener('click', (e) => { if (e.target === calcPicker) closePicker(); });
    }
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && calcPicker && !calcPicker.hidden) closePicker();
    });

    /* ---------- 兼容旧控件事件 ---------- */
    [calcChar, calcCone, calcFrom, calcTo].forEach(el => {
      if (!el) return;
      el.addEventListener('input', () => { syncRangeFromNum(); render(); });
      el.addEventListener('change', () => { syncRangeFromNum(); render(); });
    });
    [[calcFromR, 'from'], [calcToR, 'to']].forEach(([el, which]) => {
      if (!el) return;
      el.addEventListener('input', () => { syncNumFromRange(which); render(); });
    });

    /* ---------- 外部快捷预填接口 ---------- */
    function prefillChar(cid) {
      const c = chars.find(x => x.id === cid);
      if (c) calcChar.value = c.name;
    }
    function prefillLightCone(lid) {
      const lc = cones.find(x => x.id === lid || x.name === lid);
      if (lc) calcCone.value = lc.name;
    }
    function prefillRelic(ridOrName) {
      const r = findRelic(ridOrName);
      if (!r) return;
      if (isInnerRelic(r)) {
        state.relicInner = r.name;
      } else {
        state.relicOuter1 = r.name;
      }
      if (state.relicCount === 0) state.relicCount = 6;
      saveCalcPrefs();
    }

    return {
      render,
      prefillChar,
      prefillLightCone,
      prefillRelic,
      applyInventory,
      ELEM_MAP,
    };
  }

  window.SRCalcView = { create };
})();
