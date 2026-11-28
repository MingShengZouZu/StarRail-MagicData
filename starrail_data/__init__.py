# -*- coding: utf-8 -*-
"""starrail_data —— 崩铁养成材料数据库的 Python 接口。

数据来自同仓库的 ``web/data.json``（构建产物），本包只做查询与计算，
不抓网络、不写文件，可安全嵌入其他项目。

快速使用::

    import starrail_data as srd

    srd.find_character("黄泉").id          # "1308"
    srd.materials("character", "黄泉", 1, 80)["ascCredits"]   # 308000
    srd.calc(character="黄泉", light_cone="锋镝")["totalCredits"]  # 1616850
    srd.routes("黄泉")                     # 秘境清单

数据路径优先级：环境变量 ``SRD_DATA`` → 仓库 ``web/data.json``
→ 打包内 ``starrail_data/data/data.json``。也可显式 ``load(path)``。
"""
import copy
import json
import math
import os
import re

__version__ = "1.3.0"
__all__ = [
    "load", "meta", "accuracy", "characters", "light_cones", "items", "curves", "relics",
    "character", "light_cone", "find_character", "find_light_cone", "search",
    "level_curve", "exp_between", "book_combo", "materials", "calc", "plan",
    "routes", "enemy_drops", "relic_rec",
]

_DATA = None


def _candidates():
    env = os.environ.get("SRD_DATA")
    if env:
        yield env
    here = os.path.dirname(os.path.abspath(__file__))
    root = os.path.dirname(here)
    # 仓库开发态优先用构建产物（总是最新）；pip 安装后没有 web/，退回包内副本
    yield os.path.join(root, "web", "data.json")
    yield os.path.join(here, "data", "data.json")


def load(path=None):
    """读取并缓存数据；``path`` 省略时按优先级自动查找。"""
    global _DATA
    if path is None and _DATA is not None:
        return _DATA
    if path is None:
        for cand in _candidates():
            if os.path.isfile(cand):
                path = cand
                break
        else:
            raise FileNotFoundError(
                "找不到 data.json：请设置环境变量 SRD_DATA，或把 data.json 放到 "
                "starrail_data/data/ 下（pip 安装包内已自带）。")
    with open(path, encoding="utf-8") as f:
        _DATA = json.load(f)
    return _DATA


def _d():
    return load()


def meta():
    return _d().get("meta", {})


def accuracy():
    return meta().get("accuracy", {})


def characters():
    return _d().get("characters", [])


def light_cones():
    return _d().get("lightCones", [])


def items():
    return _d().get("items", {})


def relics():
    return _d().get("relics", [])


def relic_rec(cid):
    """角色的推荐配装（StarRailScore 评分模型）；没有则 None。"""
    c = character(str(cid))
    return (c or {}).get("relicRec")


def curves():
    return _d().get("curves", {})


def _pick(lst, q):
    if q is None or q == "":
        return None
    s = str(q).strip()
    if not s:
        return None
    for x in lst:
        if str(x.get("id")) == s or x.get("name") == s:
            return x
    low = s.lower()
    for x in lst:
        if x.get("name", "").lower().startswith(low):
            return x
    for x in lst:
        if low in x.get("name", "").lower():
            return x
    return None


def find_character(q):
    return _pick(characters(), q)


def find_light_cone(q):
    return _pick(light_cones(), q)


def character(cid):
    cid = str(cid)
    return next((c for c in characters() if str(c.get("id")) == cid), None)


def light_cone(cid):
    cid = str(cid)
    return next((c for c in light_cones() if str(c.get("id")) == cid), None)


def search(q, limit=20):
    s = str(q or "").strip().lower()
    if not s:
        return {"characters": [], "lightCones": []}
    hit = lambda x: s in x.get("name", "").lower() or str(x.get("id")) == s
    return {
        "characters": [x for x in characters() if hit(x)][:limit],
        "lightCones": [x for x in light_cones() if hit(x)][:limit],
    }


def _curve_key(kind, rarity=None):
    if kind == "lightcone":
        if rarity == 4 and "lightcone4" in curves():
            return "lightcone4"
        if rarity == 3 and "lightcone3" in curves():
            return "lightcone3"
    return kind


def level_curve(kind, rarity=None):
    c = curves().get(_curve_key(kind, rarity))
    if not c:
        raise KeyError("未知曲线类型: %s（可用 character / lightcone）" % kind)
    return c["cum"]


def exp_between(kind, frm, to, rarity=None):
    cum = level_curve(kind, rarity)
    return cum[int(to)] - cum[int(frm)]


def book_combo(kind, exp):
    spec = curves().get(kind, {}).get("books", [])
    left = exp
    out = []
    for pair in spec:
        bid, val = str(pair[0]), int(pair[1])
        n = left // val if val > 0 else 0
        if n > 0:
            it = items().get(bid, {})
            out.append({"id": bid, "name": it.get("name", bid), "count": n, "exp": val})
            left -= n * val
    return {"books": out, "rest": left}


def _material(mid, count):
    it = items().get(str(mid), {})
    return {
        "id": str(mid),
        "name": it.get("name", str(mid)),
        "rarity": it.get("rarity", 1),
        "icon": it.get("icon", ""),
        "kind": it.get("kind", "other"),
        "sources": it.get("sources", []),
        "count": count,
    }


def _clamp(n, mx):
    try:
        n = int(round(float(n)))
    except (TypeError, ValueError):
        return 1
    return max(1, min(mx, n))


def _asc_stages(target, frm, to, ascended=False):
    stages = (target.get("asc") or {}).get("stages") or []
    out = []
    for s in stages:
        lv = s.get("level", 0)
        if (frm < lv if ascended else frm <= lv) and lv < to:
            out.append({
                "level": s["level"],
                "credits": s.get("credits", 0),
                "mats": [_material(k, v) for k, v in (s.get("mats") or {}).items()],
            })
    return out


def _total_mats(stages):
    agg = {}
    order = []
    for s in stages:
        for m in s["mats"]:
            if m["id"] not in agg:
                agg[m["id"]] = 0
                order.append(m["id"])
            agg[m["id"]] += m["count"]
    return [_material(k, agg[k]) for k in order]


def materials(kind, target, frm=1, to=80, ascended=False):
    """单个角色/光锥从 frm 升到 to 的材料与信用点。"""
    t = target if isinstance(target, dict) else (
        find_character(target) if kind == "character" else find_light_cone(target))
    if not t:
        raise LookupError("找不到%s: %s" % ("角色" if kind == "character" else "光锥", target))
    mx = int(meta().get("maxLevel", 80))
    x, y = _clamp(frm, mx), _clamp(to, mx)
    if y <= x:
        return {"id": t["id"], "name": t["name"], "from": x, "to": y, "exp": 0,
                "levelCredits": 0, "ascCredits": 0, "totalCredits": 0,
                "books": [], "rest": 0, "stages": [], "mats": []}
    rarity = t.get("rarity")
    exp = exp_between(kind, x, y, rarity)
    ckey = _curve_key(kind, rarity)
    rate = (curves().get(ckey) or curves().get(kind) or {}).get("creditsRate", 0.1)
    level_credits = int(exp * rate + 0.5)
    stages = _asc_stages(t, x, y, ascended=ascended)
    asc_credits = sum(s["credits"] for s in stages)
    combo = book_combo(kind, exp)
    return {
        "id": t["id"], "name": t["name"], "from": x, "to": y,
        "exp": exp, "levelCredits": level_credits, "ascCredits": asc_credits,
        "totalCredits": level_credits + asc_credits,
        "books": combo["books"], "rest": combo["rest"],
        "stages": stages, "mats": _total_mats(stages),
    }


def calc(character=None, light_cone=None, frm=1, to=80):
    """角色 + 可选光锥的合计养成计算。"""
    mx = int(meta().get("maxLevel", 80))
    x, y = _clamp(frm, mx), _clamp(to, mx)
    ch = materials("character", character, x, y) if character else None
    lc = materials("lightcone", light_cone, x, y) if light_cone else None
    return {
        "from": x, "to": y,
        "character": ch, "lightCone": lc,
        "totalCredits": (ch["totalCredits"] if ch else 0) + (lc["totalCredits"] if lc else 0),
    }


_DEFAULT_RATES = {
    "stamina": {"calyx": 10, "stagnant": 30, "echo": 30},
    "calyx": {"trace": {"purple": 0.155, "blue": 1.0, "green": 1.25},
              "exp": {"character": 45000, "lightcone": 11250}, "credits": 24000},
    "stagnant": {"perRun": 5},
    "echo": {"perRun": 3.5, "weeklyCap": 3},
}


def _deep_merge(dst, src):
    for k, v in (src or {}).items():
        if isinstance(v, dict) and isinstance(dst.get(k), dict):
            _deep_merge(dst[k], v)
        elif v is not None:
            dst[k] = v
    return dst


def _merge_rates(over=None):
    base = copy.deepcopy(_d().get("rates") or _DEFAULT_RATES)
    if not over:
        return base
    return _deep_merge(base, over)


def _up(lack, rate):
    if not lack or lack <= 0 or not rate or rate <= 0:
        return 0
    return int(math.ceil(lack / rate - 1e-9))


def _tier_weight(rarity):
    return 1.0 if (rarity or 0) >= 4 else (1 / 3 if rarity == 3 else 1 / 9)


def plan(character=None, light_cone=None, frm=1, to=80, owned=None, rates=None,
         include_traces=True):
    """已拥有材料 → 缺口 → 刷取次数 / 开拓力。

    owned: {item_id: 数量}，可来自官方养成计算器的 user_owns_materials。
    """
    owned = {str(k): float(v) for k, v in (owned or {}).items()}
    R = _merge_rates(rates)
    mx = int(meta().get("maxLevel", 80))
    x, y = _clamp(frm, mx), _clamp(to, mx)

    def own(mid):
        return owned.get(str(mid), 0.0)

    parts = []
    trace = None
    if character:
        t = character if isinstance(character, dict) else find_character(character)
        parts.append({"kind": "character", "m": materials("character", t, x, y)})
        if include_traces and t.get("trace"):
            trace = t["trace"]
    if light_cone:
        t = light_cone if isinstance(light_cone, dict) else find_light_cone(light_cone)
        parts.append({"kind": "lightcone", "m": materials("lightcone", t, x, y)})

    all_items = items()
    trace_mats = [_material(i, n) for i, n in (trace or {}).get("mats", {}).items()]

    def by_kind(kind):
        out = [m for p in parts for m in p["m"]["mats"] if m["kind"] == kind]
        out += [m for m in trace_mats if m["kind"] == kind]
        return out

    rows = []
    for p in parts:
        rate = (R["calyx"]["exp"] or {}).get(p["kind"], 0) or 0
        have = 0.0
        for bid, bexp in ((curves().get(p["kind"]) or {}).get("books") or []):
            have += own(bid) * float(bexp)
        need = p["m"]["exp"]
        lack = max(0.0, need - have)
        runs = _up(lack, rate)
        rows.append({"key": "exp:" + p["kind"], "kind": "calyx-exp",
                     "label": "角色经验（回忆之蕾）" if p["kind"] == "character" else "光锥经验（以太之蕾）",
                     "unit": "经验", "need": need, "owned": min(have, need), "lack": lack,
                     "perRun": rate, "perRunUnit": "经验/次", "runs": runs,
                     "stamina": runs * R["stamina"]["calyx"]})

    credit_need = sum(p["m"]["totalCredits"] for p in parts) + (trace or {}).get("credits", 0)
    if credit_need:
        lack = max(0.0, credit_need - own("2"))
        runs = _up(lack, R["calyx"]["credits"])
        rows.append({"key": "credits", "kind": "calyx-credits", "label": "信用点（藏珍之蕾）",
                     "unit": "信用点", "need": credit_need, "owned": min(own("2"), credit_need),
                     "lack": lack, "perRun": R["calyx"]["credits"], "perRunUnit": "信用点/次",
                     "runs": runs, "stamina": runs * R["stamina"]["calyx"]})

    series = {}
    for m in by_kind("calyx"):
        series.setdefault(str(m["id"])[:-1], []).append(m)
    tr = R["calyx"]["trace"]
    trace_per = (tr.get("purple") or 0) + (tr.get("blue") or 0) / 3 + (tr.get("green") or 0) / 9
    for key, lst in series.items():
        need_eq = sum(m["count"] * _tier_weight(m["rarity"]) for m in lst)
        have_eq = sum(own(i) * _tier_weight(it.get("rarity"))
                      for i, it in all_items.items() if str(i)[:-1] == key)
        lack = max(0.0, need_eq - have_eq)
        runs = _up(lack, trace_per)
        top = max(lst, key=lambda m: m["rarity"])
        base_name = re.sub(r"之[^之]*$", "", top["name"])
        rows.append({"key": "calyx:" + key, "kind": "calyx-trace",
                     "label": base_name + "系列（拟造花萼）", "unit": "最高阶等效",
                     "need": need_eq, "owned": min(have_eq, need_eq), "lack": lack,
                     "perRun": trace_per, "perRunUnit": "最高阶等效/次", "runs": runs,
                     "stamina": runs * R["stamina"]["calyx"],
                     "detail": ["%s ×%d" % (m["name"], m["count"]) for m in lst]})

    for m in by_kind("stagnant"):
        lack = max(0.0, m["count"] - own(m["id"]))
        runs = _up(lack, R["stagnant"]["perRun"])
        rows.append({"key": "stagnant:" + str(m["id"]), "kind": "stagnant", "label": m["name"],
                     "unit": "件", "need": m["count"], "owned": min(own(m["id"]), m["count"]),
                     "lack": lack, "perRun": R["stagnant"]["perRun"], "perRunUnit": "件/次",
                     "runs": runs, "stamina": runs * R["stamina"]["stagnant"],
                     "source": (m["sources"][0]["text"] if m.get("sources") else "")})

    weekly = by_kind("weekly")
    if weekly:
        w_need = sum(m["count"] for m in weekly)
        w_lack = sum(max(0.0, m["count"] - own(m["id"])) for m in weekly)
        runs = _up(w_lack, R["echo"]["perRun"])
        rows.append({"key": "echo", "kind": "echo", "label": "历战余响（周本）", "unit": "件",
                     "need": w_need, "owned": w_need - w_lack, "lack": w_lack,
                     "perRun": R["echo"]["perRun"], "perRunUnit": "周本材料/次", "runs": runs,
                     "stamina": runs * R["stamina"]["echo"],
                     "detail": ["%s ×%d（缺 %d）" % (m["name"], m["count"], max(0, m["count"] - own(m["id"])))
                                for m in weekly]})

    fate = by_kind("trace_stone")
    if fate:
        f_need = sum(m["count"] for m in fate)
        f_lack = sum(max(0.0, m["count"] - own(m["id"])) for m in fate)
        rows.append({"key": "fate", "kind": "fate", "label": "命运的足迹（模拟/差分宇宙 · 活动 · 商店）",
                     "unit": "个", "need": f_need, "owned": f_need - f_lack, "lack": f_lack,
                     "perRun": None, "perRunUnit": "", "runs": None, "stamina": 0,
                     "detail": ["%s ×%d（缺 %d）" % (m["name"], m["count"], max(0, m["count"] - own(m["id"])))
                                for m in fate]})

    enemies = by_kind("enemy")
    if enemies:
        rows.append({"key": "enemy", "kind": "enemy", "label": "敌人掉落（野外 / 模拟宇宙）",
                     "unit": "件", "need": sum(m["count"] for m in enemies),
                     "owned": sum(min(own(m["id"]), m["count"]) for m in enemies),
                     "lack": sum(max(0.0, m["count"] - own(m["id"])) for m in enemies),
                     "perRun": None, "perRunUnit": "", "runs": None, "stamina": 0,
                     "detail": ["%s ×%d（缺 %d）" % (m["name"], m["count"], max(0, m["count"] - own(m["id"])))
                                for m in enemies]})

    calyx_runs = sum(r["runs"] for r in rows if r["kind"].startswith("calyx"))
    stagn_runs = sum(r["runs"] for r in rows if r["kind"] == "stagnant")
    echo_runs = sum(r["runs"] for r in rows if r["kind"] == "echo")
    cap = R["echo"].get("weeklyCap", 3)
    return {
        "from": x, "to": y, "rows": rows,
        "totals": {"calyxRuns": calyx_runs, "stagnantRuns": stagn_runs, "echoRuns": echo_runs,
                   "runs": calyx_runs + stagn_runs + echo_runs,
                   "stamina": calyx_runs * R["stamina"]["calyx"] + stagn_runs * R["stamina"]["stagnant"]
                              + echo_runs * R["stamina"]["echo"],
                   "weeklyWeeks": _up(echo_runs, cap)},
        "rates": R,
    }


def _target(obj_or_name):
    if isinstance(obj_or_name, dict):
        return obj_or_name
    return find_character(obj_or_name)


def routes(target):
    """秘境清单：[{kind, place, items}]，kind 为 stagnant / calyx / echo。"""
    c = _target(target)
    if not c:
        return []
    bag = {}
    order = []
    for src in (c.get("asc") or {}, c.get("trace") or {}):
        for mid, n in (src.get("mats") or {}).items():
            it = items().get(str(mid), {})
            for s in it.get("sources", []):
                if s.get("kind") not in ("stagnant", "calyx", "echo") or not s.get("place"):
                    continue
                key = (s["kind"], s["place"])
                if key not in bag:
                    bag[key] = {}
                    order.append(key)
                bag[key][str(mid)] = bag[key].get(str(mid), 0) + n
    rank = {"stagnant": 0, "calyx": 1, "echo": 2}
    order.sort(key=lambda k: (rank[k[0]], k[1]))
    return [{
        "kind": k[0], "place": k[1],
        "items": [_material(mid, n) for mid, n in bag[k].items()],
    } for k in order]


def enemy_drops(target):
    """按阵营归组的敌人掉落：[{faction, items}]。"""
    c = _target(target)
    if not c:
        return []
    bag = {}
    for src in (c.get("asc") or {}, c.get("trace") or {}):
        for mid, n in (src.get("mats") or {}).items():
            it = items().get(str(mid), {})
            hit = next((s for s in it.get("sources", []) if s.get("kind") == "enemy" and s.get("place")), None)
            if not hit:
                continue
            g = bag.setdefault(hit["place"], {})
            g[str(mid)] = g.get(str(mid), 0) + n
    return [{"faction": f, "items": [_material(mid, n) for mid, n in m.items()]}
            for f, m in bag.items()]
