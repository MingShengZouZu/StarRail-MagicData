# -*- coding: utf-8 -*-
"""命令行入口：python -m starrail_data <命令>，或安装后 `srdata <命令>`。

命令：
    info                              数据概览与精度
    find <名字>                       模糊查找角色 / 光锥
    routes <角色>                     秘境清单
    enemies <角色>                    敌人掉落
    calc <角色> [--lc 光锥] [--from N] [--to N] [--json]
"""
import argparse
import json
import sys

import starrail_data as srd


def _fmt(n):
    return "{:,}".format(int(n))


def _print_overview():
    m = srd.meta()
    acc = srd.accuracy()
    print("starrail_data %s ｜ schema %s ｜ 数据 %s" % (
        srd.__version__, m.get("schemaVersion"), m.get("generatedAt")))
    print("角色 %d ／ 光锥 %d ／ 材料 %d" % (
        len(srd.characters()), len(srd.light_cones()), len(srd.items())))
    print("精度：晋阶=%s 行迹=%s 等级经验=%s 升级信用点=%s" % (
        acc.get("asc"), acc.get("trace"), acc.get("levelExp"), acc.get("levelCredits")))
    if acc.get("conflict"):
        print("已知冲突：" + acc["conflict"])


def _print_materials(kind, r):
    label = "角色" if kind == "character" else "光锥"
    print("%s：%s  %d → %d 级" % (label, r["name"], r["from"], r["to"]))
    print("  经验 %s ／ 升级信用点 %s ／ 晋阶信用点 %s ／ 合计 %s" % (
        _fmt(r["exp"]), _fmt(r["levelCredits"]), _fmt(r["ascCredits"]), _fmt(r["totalCredits"])))
    if r["books"]:
        print("  经验书：" + "、".join("%s ×%d" % (b["name"], b["count"]) for b in r["books"])
              + ("（余 %d 经验）" % r["rest"] if r["rest"] else ""))
    for s in r["stages"]:
        mats = "、".join("%s ×%d" % (m["name"], m["count"]) for m in s["mats"])
        print("  晋阶 %d → %d：%s%s信用点 %s" % (
            s["level"], s["level"] + 1,
            mats + "，" if mats else "", "", _fmt(s["credits"])))


def main(argv=None):
    ap = argparse.ArgumentParser(prog="starrail_data", description="崩铁养成材料数据库")
    sub = ap.add_subparsers(dest="cmd")
    sub.add_parser("info", help="数据概览")
    p = sub.add_parser("find", help="模糊查找")
    p.add_argument("q")
    for name, help_text in (("routes", "秘境清单"), ("enemies", "敌人掉落")):
        p = sub.add_parser(name, help=help_text)
        p.add_argument("name")
    p = sub.add_parser("calc", help="养成计算")
    p.add_argument("character")
    p.add_argument("--lc", "--lightcone", dest="lc", default=None)
    p.add_argument("--from", dest="frm", type=int, default=1)
    p.add_argument("--to", dest="to", type=int, default=80)
    p.add_argument("--json", action="store_true")
    args = ap.parse_args(argv)

    if args.cmd in (None, "info"):
        _print_overview()
        return 0

    if args.cmd == "find":
        r = srd.search(args.q)
        for c in r["characters"]:
            print("角色 %s  %s  %s" % (c["id"], c["name"], c.get("path")))
        for c in r["lightCones"]:
            print("光锥 %s  %s" % (c["id"], c["name"]))
        if not r["characters"] and not r["lightCones"]:
            print("没有匹配：%s" % args.q)
            return 1
        return 0

    if args.cmd == "routes":
        rs = srd.routes(args.name)
        if not rs:
            print("找不到角色：%s" % args.name)
            return 1
        for r in rs:
            print("%s【%s】" % ({"stagnant": "凝滞虚影", "calyx": "拟造花萼", "echo": "历战余响"}[r["kind"]],
                              r["place"]))
            for m in r["items"]:
                print("  %s ×%d" % (m["name"], m["count"]))
        return 0

    if args.cmd == "enemies":
        es = srd.enemy_drops(args.name)
        if not es:
            print("该角色无需敌人掉落，或找不到角色：%s" % args.name)
            return 0
        for e in es:
            print(e["faction"] + "：")
            for m in e["items"]:
                print("  %s ×%d" % (m["name"], m["count"]))
        return 0

    if args.cmd == "calc":
        try:
            r = srd.calc(character=args.character, light_cone=args.lc,
                         frm=args.frm, to=args.to)
        except LookupError as e:
            print(str(e))
            return 1
        if args.json:
            print(json.dumps(r, ensure_ascii=False, indent=2))
            return 0
        if r["character"]:
            _print_materials("character", r["character"])
        if r["lightCone"]:
            print()
            _print_materials("lightcone", r["lightCone"])
        print("\n合计信用点：%s" % _fmt(r["totalCredits"]))
        return 0

    ap.print_help()
    return 2


if __name__ == "__main__":
    sys.exit(main())
