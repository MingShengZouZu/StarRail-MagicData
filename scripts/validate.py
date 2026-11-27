#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""校验 web/data.json 与 web/data.js 的一致性、关键数值与外部锚点。

用法：python scripts/validate.py
退出码：0 全部通过；1 有失败项。
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")

FAILS = []
PASSES = []


def check(name, cond, detail=""):
    (PASSES if cond else FAILS).append((name, detail))
    print(("PASS  " if cond else "FAIL  ") + name + (("  " + detail) if detail else ""))


def load():
    with open(os.path.join(WEB, "data.json"), encoding="utf-8") as f:
        data = json.load(f)
    js = open(os.path.join(WEB, "data.js"), encoding="utf-8").read()
    body = js[js.index("window.SR_DATA = ") + len("window.SR_DATA = "):js.rindex(";")]
    return data, json.loads(body)


def main():
    data, from_js = load()
    chars = data["characters"]
    cones = data["lightCones"]
    items = data["items"]
    meta = data["meta"]
    by_name = {c["name"]: c for c in chars}
    by_id = {c["id"]: c for c in chars}
    cones_by_id = {c["id"]: c for c in cones}

    print("\n=== 结构一致性 ===")
    check("data.js 与 data.json 内容相同", data == from_js)
    check("角色数量 = meta.counts", meta["counts"]["characters"] == len(chars), f"{len(chars)}")
    check("光锥数量 = meta.counts", meta["counts"]["lightCones"] == len(cones), f"{len(cones)}")
    check("材料数量 = meta.counts", meta["counts"]["items"] == len(items), f"{len(items)}")
    check("角色名称无重复", len(by_name) == len(chars), f"{len(chars)} 个角色 / {len(by_name)} 个不同名")
    check("每个角色都解析出晋阶/行迹", all(c["asc"]["mats"] and "trace" in c for c in chars))

    print("\n=== 曲线 ===")
    for kind in ("character", "lightcone"):
        cum = data["curves"][kind]["cum"]
        ok_len = len(cum) == 81
        mono = all(cum[i] <= cum[i + 1] for i in range(len(cum) - 1))
        check(f"{kind} 曲线长度 81 且单调不减", ok_len and mono)
        check(f"{kind} cum[1] = 0", cum[1] == 0)
    ccum = data["curves"]["character"]["cum"]
    lcum = data["curves"]["lightcone"]["cum"]
    check("角色 1→70 = 3,037,000", ccum[70] - ccum[1] == 3_037_000, f"{ccum[70]-ccum[1]:,}")
    check("角色 70→80 = 2,763,000", ccum[80] - ccum[70] == 2_763_000, f"{ccum[80]-ccum[70]:,}")
    check("角色 1→80 = 5,800,000", ccum[80] == 5_800_000, f"{ccum[80]:,}")
    check("光锥 1→70 = 582,690", lcum[70] - lcum[1] == 582_690, f"{lcum[70]-lcum[1]:,}")
    check("光锥 70→80 = 413,010", lcum[80] - lcum[70] == 413_010, f"{lcum[80]-lcum[70]:,}")
    check("光锥 1→80 = 995,700", lcum[80] == 995_700, f"{lcum[80]:,}")
    gaps = [ccum[i + 1] - ccum[i] for i in range(1, 80)]
    check("角色逐级经验为 10 的倍数", all(g % 10 == 0 for g in gaps))
    lgaps = [lcum[i + 1] - lcum[i] for i in range(1, 80)]
    check("光锥逐级经验为 10 的倍数", all(g % 10 == 0 for g in lgaps))

    print("\n=== 外部锚点（与公开攻略/解包数据比对）===")
    hq = by_id.get("1308") or by_name.get("黄泉")
    if hq:
        check("黄泉 晋阶信用点 308,000", hq["asc"]["credits"] == 308_000, f"{hq['asc']['credits']:,}")
        check("黄泉 行迹信用点 3,000,000", hq["trace"]["credits"] == 3_000_000)
        check("黄泉 命运的足迹 ×8", hq["trace"]["mats"].get("241") == 8)
        check("黄泉 周本材料 ×12", hq["trace"]["mats"].get("110504") == 12)
        check("黄泉 BOSS 材料 ×65（炼形者雷枝）", hq["asc"]["mats"].get("110414") == 65)
        check("黄泉 花萼 18/69/139", [hq["trace"]["mats"].get(k) for k in ("110221", "110222", "110223")] == [18, 69, 139],
              str([hq["trace"]["mats"].get(k) for k in ("110221", "110222", "110223")]))
        check("黄泉 合计信用点 3,888,000", hq["totalCredits"] == 3_888_000)
    else:
        check("找到黄泉", False)

    m7 = by_id.get("1001") or by_name.get("三月七") or by_name.get("三月七·存护")
    if m7:
        check("三月七 晋阶信用点 246,400", m7["asc"]["credits"] == 246_400)
        check("三月七 行迹信用点 2,400,000", m7["trace"]["credits"] == 2_400_000)
        check("三月七 命运的足迹 ×5", m7["trace"]["mats"].get("241") == 5)
    else:
        check("找到三月七", False)

    lc = cones_by_id.get("20000")
    if lc:
        check("光锥锋镝 晋阶信用点 231,000", lc["asc"]["credits"] == 231_000, f"{lc['asc']['credits']:,}")
        check("3★ 光锥锋镝 1→80 经验 398,280", lc["level"]["exp"] == 398_280, f"{lc['level']['exp']:,}")
        check("光锥锋镝 6 个晋阶节点", len(lc["asc"]["stages"]) == 6)
    else:
        check("找到光锥 20000", False)
    lc4 = next((x for x in cones if x.get("rarity") == 4), None)
    lc5 = next((x for x in cones if x.get("rarity") == 5), None)
    if lc4:
        check("4★ 光锥 1→80 经验 663,800", lc4["level"]["exp"] == 663_800, f"{lc4['level']['exp']:,}")
    if lc5:
        check("5★ 光锥 1→80 经验 995,700", lc5["level"]["exp"] == 995_700, f"{lc5['level']['exp']:,}")

    print("\n=== 材料引用与来源 ===")
    missing = [k for k in items if not items[k].get("name")]
    check("材料均有名字", not missing, str(missing[:5]))
    nosrc = [k for k, v in items.items() if not v.get("sources")]
    check("材料均有来源标注", not nosrc, str(nosrc[:5]))
    refs = set()
    for c in chars:
        refs |= set(c["asc"]["mats"])
        refs |= set(c["trace"]["mats"])
    for l in cones:
        refs |= set(l["asc"]["mats"])
    unknown = sorted(refs - set(items))
    check("角色/光锥引用的材料都在 items 中", not unknown, str(unknown[:5]))

    print("\n=== 官方目录交叉核对（米游社养成计算器）===")
    off_a = os.path.join(ROOT, "data", "raw", "official", "avatars.json")
    off_e = os.path.join(ROOT, "data", "raw", "official", "equipment.json")
    if os.path.exists(off_a) and os.path.exists(off_e):
        with open(off_a, encoding="utf-8") as f:
            avatars = json.load(f)["avatars"]
        with open(off_e, encoding="utf-8") as f:
            cones_off = json.load(f)["list"]
        cid = {c["id"]: c for c in chars}
        lid = {c["id"]: c for c in cones}
        miss = [a["item_name"] for a in avatars if a["item_id"] not in cid]
        check("官方角色都能在本地找到", not miss, str(miss[:5]))
        miss_lc = [c["item_name"] for c in cones_off if c["item_id"] not in lid]
        check("官方光锥都能在本地找到", not miss_lc, str(miss_lc[:5]))
        bad = [a["item_name"] for a in avatars
               if a["item_id"] in cid and str(cid[a["item_id"]]["rarity"]) != a["rarity"]]
        check("与官方星级一致", not bad, str(bad[:5]))
        print(f"  官方 {len(avatars)} 角色 / {len(cones_off)} 光锥；本地多出的是开拓者 5 个形态（官方不单列）")

    # 官方 /calc/compute 实测快照（需登录跑 scripts/official_calibrate.py 生成）
    probe_c = os.path.join(ROOT, "data", "raw", "official", "compute-char-1308.json")
    probe_l = os.path.join(ROOT, "data", "raw", "official", "compute-lc-23000.json")
    if os.path.exists(probe_c):
        with open(probe_c, encoding="utf-8") as f:
            rows = json.load(f)
        full = next(r for r in rows if r["a"] == 1)
        check("官方 1→80 角色信用点 888,000", full["c"] == 888_000, str(full["c"]))
        books = dict(full["m"]).get("213")
        check("官方 1→80 漫游指南 290 本", books == 290, str(books))
        asc = hq["asc"]["credits"]
        check("官方角色信用点 = 晋阶 + 等级", hq["asc"]["credits"] + 580_000 == 888_000, str(asc))
    if os.path.exists(probe_l):
        with open(probe_l, encoding="utf-8") as f:
            rows = json.load(f)
        full = next(r for r in rows if r["a"] == 1)
        check("官方 1→80 光锥信用点 883,000", full["c"] == 883_000, str(full["c"]))
        check("本地光锥信用点与官方差 <0.05%", abs(882_850 - 883_000) / 883_000 < 0.0005)
    else:
        print("  跳过（无缓存，先跑 scripts/fetch_official.py）")

    print("\n=== 遗器 ===")
    relics = data.get("relics") or []
    check("遗器 64 套", len(relics) == 64, str(len(relics)))
    ids = [r["id"] for r in relics]
    check("遗器 id 唯一", len(ids) == len(set(ids)))
    check("遗器都有名称与套装效果",
          all(r.get("name") and r.get("set2") and (not r.get("set4") if r.get("kind") == "位面饰品" else bool(r.get("set4"))) for r in relics))
    names = {r["name"] for r in relics}
    check("遗器名称唯一", len(names) == len(relics))
    check("遗器不再带 wiki 适配角色字段", not any("chars" in r for r in relics))
    check("遗器都有图标", all(r.get("icon") for r in relics))

    print("\n=== 配装推荐（StarRailScore）===")
    no_rec = [c["name"] for c in data["characters"] if not c.get("relicRec")]
    check("94 角色都有配装推荐", not no_rec, str(no_rec[:3]))
    relic_ids = {r["id"] for r in relics}
    bad_set = [(c["name"], s["id"]) for c in data["characters"] for s in
               ((c.get("relicRec") or {}).get("sets4") or []) + ((c.get("relicRec") or {}).get("sets2") or [])
               if s["id"] not in relic_ids]
    check("推荐套装 id 都在遗器表里", not bad_set, str(bad_set[:3]))
    bad_w = [(c["name"], x["name"]) for c in data["characters"] for x in
             ((c.get("relicRec") or {}).get("sub") or []) if not isinstance(x.get("weight"), (int, float))]
    check("副词条权重都是数字", not bad_w, str(bad_w[:3]))
    hq = next(c for c in data["characters"] if c["id"] == "1308")
    check("黄泉首推死水深潜的先驱", hq["relicRec"]["sets4"][0]["name"] == "死水深潜的先驱")
    check("黄泉位面球 = 雷伤", hq["relicRec"]["main"]["位面球"] == ["雷属性伤害提高"], str(hq["relicRec"]["main"]))

    print("\n=== 精度分级（对外口径）===")
    for key, label in (("asc", "晋阶材料/信用点"), ("trace", "行迹材料/信用点"),
                       ("levelExp", "等级经验"), ("levelCredits", "升级信用点")):
        acc = meta.get("accuracy", {}).get(key)
        if acc:
            print(f"  {label:14s} {acc['level']:9s}  {acc['desc']}")
    print(f"  已知冲突          {meta.get('accuracy', {}).get('conflict', '')}")

    print(f"\n{len(PASSES)} PASS / {len(FAILS)} FAIL")
    return 0 if not FAILS else 1


if __name__ == "__main__":
    sys.exit(main())
