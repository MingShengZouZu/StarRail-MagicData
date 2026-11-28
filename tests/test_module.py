# -*- coding: utf-8 -*-
"""Python 包 / CLI / 可迁移性回归测试（无需 pytest）。

用法：cd StarRailData && python tests/test_module.py
"""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

import starrail_data as srd  # noqa: E402

results = []


def check(name, cond, extra=""):
    results.append(("%s  %s%s" % ("PASS" if cond else "FAIL", name,
                                  "  " + str(extra) if extra else "")))



def main():
    with open(os.path.join(ROOT, "VERSION"), encoding="utf-8") as f:
        expected_ver = f.read().strip()
    with open(os.path.join(ROOT, "pyproject.toml"), encoding="utf-8") as f:
        pyproj = f.read()
    check("包可导入且版本与 VERSION/pyproject 一致",
          srd.__version__ == expected_ver and ('version = "%s"' % expected_ver) in pyproj,
          srd.__version__)
    check("角色数 94", len(srd.characters()) == 94, len(srd.characters()))
    check("光锥数 172", len(srd.light_cones()) == 172, len(srd.light_cones()))
    check("材料数 139", len(srd.items()) == 139, len(srd.items()))
    check("遗器数 64", len(srd.relics()) == 64, len(srd.relics()))
    check("遗器不再带 wiki 适配角色", all("chars" not in r for r in srd.relics()))
    rec = srd.relic_rec("1308")
    check("黄泉配装推荐", bool(rec) and rec["sets4"][0]["name"] == "死水深潜的先驱")
    check("配装主词条", rec["main"]["位面球"] == ["雷属性伤害提高"], str(rec["main"]))
    check("配装副词条有权重", rec["sub"] and all(isinstance(x["weight"], (int, float)) for x in rec["sub"]))
    no_rec = [c["id"] for c in srd.characters() if not c.get("relicRec")]
    check("所有角色都有配装推荐", not no_rec, str(no_rec[:3]))

    c = srd.find_character("黄泉")
    check("按名找角色", c and c["id"] == "1308")
    check("按 id 找光锥", srd.light_cone("20000")["name"] == "锋镝")
    check("搜索", len(srd.search("黄")["characters"]) > 0)

    r = srd.materials("character", "黄泉", 1, 80)
    check("角色经验 5,800,000", r["exp"] == 5800000, r["exp"])
    check("升级信用点 580,000", r["levelCredits"] == 580000, r["levelCredits"])
    check("晋阶信用点 308,000", r["ascCredits"] == 308000, r["ascCredits"])
    check("漫游指南 290", r["books"][0]["count"] == 290)
    check("六个晋阶节点", len(r["stages"]) == 6, len(r["stages"]))

    lc = srd.materials("lightcone", "锋镝", 1, 80)
    check("3★ 光锥经验 398,280", lc["exp"] == 398280, lc["exp"])
    check("光锥晋阶信用点 231,000", lc["ascCredits"] == 231000, lc["ascCredits"])
    lc4 = srd.materials("lightcone", "一场术后对话", 1, 80)
    check("4★ 光锥经验 663,800", lc4["exp"] == 663800, lc4["exp"])
    lc5 = srd.materials("lightcone", "银河铁道之夜", 1, 80)
    check("5★ 光锥经验 995,700", lc5["exp"] == 995700, lc5["exp"])

    total = srd.calc(character="黄泉", light_cone="锋镝")
    check("合计 1,318,140", total["totalCredits"] == 1318140, total["totalCredits"])
    check("19→21 单阶", len(srd.materials("character", "黄泉", 19, 21)["stages"]) == 1)
    check("70→80 未突破含 70 阶", len(srd.materials("character", "黄泉", 70, 80)["stages"]) == 1)
    check("70→80 已突破无晋阶", srd.materials("character", "黄泉", 70, 80, ascended=True)["stages"] == [])
    check("71→80 无晋阶", srd.materials("character", "黄泉", 71, 80)["stages"] == [])

    routes = srd.routes("黄泉")
    check("秘境清单 3 类", len(routes) == 3, [x["place"] for x in routes])
    check("秘境条目带材料", all(x["items"] for x in routes))
    check("敌人掉落分组", len(srd.enemy_drops("黄泉")) >= 1)

    bad = [m for m in srd.items().values() if not m.get("sources")]
    check("材料均有来源", not bad, [m["name"] for m in bad[:3]])

    # CLI
    cmd = [sys.executable, "-m", "starrail_data", "calc", "黄泉", "--lc", "锋镝", "--json"]
    p = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    ok = p.returncode == 0
    data = json.loads(p.stdout) if ok and p.stdout.strip().startswith("{") else {}
    check("CLI --json 可用", ok and data.get("totalCredits") == 1318140,
          (p.stderr or "")[:120])

    # 可迁移性：源码不含本机绝对路径
    hits = []
    for rel in ["scripts", "web", "starrail_data"]:
        for base, dirs, files in os.walk(os.path.join(ROOT, rel)):
            dirs[:] = [d for d in dirs if d not in ("__pycache__", "node_modules", "assets")]
            for name in files:
                if not name.endswith((".py", ".js", ".html", ".css", ".json", ".bat", ".md")):
                    continue
                path = os.path.join(base, name)
                try:
                    txt = open(path, encoding="utf-8").read()
                except Exception:
                    continue
                if ("E:\\\\" in txt) or ("C:\\\\Users" in txt):
                    hits.append(os.path.relpath(path, ROOT))
    check("源码无本机绝对路径", not hits, hits[:3])

    # 批处理健壮性：CRLF、相对路径、绝对 find.exe
    for name in ("scripts/serve.bat", "scripts/update.bat", "scripts/_py.bat"):
        with open(os.path.join(ROOT, name), "rb") as f:
            raw = f.read()
        check("批处理 CRLF: " + name, b"\r\n" in raw and b"\n" not in raw.replace(b"\r\n", b""))
    with open(os.path.join(ROOT, "scripts", "serve.bat"), encoding="utf-8") as f:
        sb = f.read()
    with open(os.path.join(ROOT, "scripts", "update.bat"), encoding="utf-8") as f:
        ub = f.read()
    check("批处理用 %~dp0 定位", 'cd /d "%~dp0.."' in sb and 'cd /d "%~dp0.."' in ub)
    check("批处理 pause 可跳过", "if not defined SR_NO_PAUSE pause" in sb and "if not defined SR_NO_PAUSE pause" in ub)
    check("批处理不依赖外部命令", "find.exe" not in sb and "find.exe" not in ub and "where py" not in sb)
    check("批处理回传退出码", "exit /b %RC%" in sb and "exit /b %RC%" in ub)

    # 刷取计划（已拥有 → 次数/体力）
    pl = srd.plan(character="黄泉", light_cone="行于流逝的岸", frm=1, to=80)
    check("plan 合计 727 次", pl["totals"]["runs"] == 727, str(pl["totals"]))
    check("plan 开拓力 7,610", pl["totals"]["stamina"] == 7610, str(pl["totals"]["stamina"]))
    check("plan 周本 2 周", pl["totals"]["weeklyWeeks"] == 2, str(pl["totals"]["weeklyWeeks"]))
    check("plan 敌人不掉次数", all(r["runs"] is None for r in pl["rows"] if r["kind"] == "enemy"))
    pl2 = srd.plan(character="黄泉", light_cone="行于流逝的岸", frm=1, to=80,
                   owned={"2": 1651615, "213": 203, "110414": 10})
    check("plan 已拥有后次数下降", pl2["totals"]["runs"] < pl["totals"]["runs"],
          "%d < %d" % (pl2["totals"]["runs"], pl["totals"]["runs"]))
    pl3 = srd.plan(character="黄泉", frm=1, to=80, include_traces=False)
    check("plan 可关闭行迹", pl3["totals"]["runs"] < srd.plan(character="黄泉", frm=1, to=80)["totals"]["runs"])
    check("plan 行覆盖六类来源", len({r["kind"] for r in pl["rows"]}) >= 5,
          str(sorted({r["kind"] for r in pl["rows"]})))
    pl_deep = srd.plan(character="黄泉", frm=1, to=80, rates={"calyx": {"trace": {"purple": 0.2}}})
    check("plan 嵌套 rates 深合并保留 blue/green",
          pl_deep["rates"]["calyx"]["trace"]["purple"] == 0.2
          and pl_deep["rates"]["calyx"]["trace"]["blue"] == 1.0)
    pl_zero = srd.plan(character="黄泉", frm=1, to=80, rates={"calyx": {"credits": 0}, "stagnant": {"perRun": 0}})
    check("plan 0 掉落率不崩溃", isinstance(pl_zero["totals"]["runs"], int))
    clamped = srd.calc(character="黄泉", frm=0, to=99)
    check("calc 顶层等级区间已 clamp", clamped["from"] == 1 and clamped["to"] == 80,
          "%s→%s" % (clamped["from"], clamped["to"]))

    # 构建与打包清单完整性
    sys.path.insert(0, os.path.join(ROOT, "scripts"))
    import build as build_mod  # noqa: E402
    import package as pkg_mod  # noqa: E402
    check("build FILES 含 character_skills.json", "character_skills.json" in build_mod.FILES)
    check("release 包清单含 scripts/_py.bat", "scripts/_py.bat" in pkg_mod.RELEASE["files"])
    check("src 包清单含 trace-layout 与 starfield",
          "data/trace-layout.json" in pkg_mod.SRC["files"]
          and "web/assets/bg/starfield.png" in pkg_mod.SRC["files"])
    check("已清理废弃 web/trace-layout.json",
          not os.path.exists(os.path.join(ROOT, "web", "trace-layout.json")))

    # 静态站数据与包数据同源
    with open(os.path.join(ROOT, "web", "data.json"), encoding="utf-8") as f:
        web = json.load(f)
    check("包与站点数量一致",
          len(web["characters"]) == len(srd.characters()) and
          len(web["lightCones"]) == len(srd.light_cones()))

    # 应用本体更新引擎（self_update.py）白名单、版本对比、原子升级与回滚
    import tempfile, zipfile  # noqa: E402
    import self_update as su  # noqa: E402
    check("版本号比较 v1.2.0 > 1.1.0", su.is_newer("v1.2.0", "1.1.0") and not su.is_newer("1.1.0", "1.1.0"))
    check("白名单放行程序本体文件", su.is_allowed_app_file("web/app.js") and su.is_allowed_app_file("VERSION") and su.is_allowed_app_file("scripts/serve.py"))
    check("白名单拦截素材与数据文件",
          not su.is_allowed_app_file("web/assets/icon/item/2.png")
          and not su.is_allowed_app_file("web/data.js")
          and not su.is_allowed_app_file("data/raw/characters.json")
          and not su.is_allowed_app_file("config/app.json")
          and not su.is_allowed_app_file("../escape.py"))
    with tempfile.TemporaryDirectory() as td:
        os.makedirs(os.path.join(td, "web", "assets"), exist_ok=True)
        with open(os.path.join(td, "VERSION"), "w", encoding="utf-8") as f:
            f.write("1.1.0\n")
        with open(os.path.join(td, "web", "app.js"), "w", encoding="utf-8") as f:
            f.write("old-app")
        with open(os.path.join(td, "web", "data.js"), "w", encoding="utf-8") as f:
            f.write("user-data-keep")
        with open(os.path.join(td, "web", "assets", "keep.png"), "wb") as f:
            f.write(b"PNGDATA")
        zpath = os.path.join(td, "release.zip")
        with zipfile.ZipFile(zpath, "w") as zf:
            zf.writestr("owner-StarRailMagicData-abc123/VERSION", "1.2.0\n")
            zf.writestr("owner-StarRailMagicData-abc123/web/app.js", "new-app-v2")
            zf.writestr("owner-StarRailMagicData-abc123/web/data.js", "SHOULD-NOT-OVERWRITE")
            zf.writestr("owner-StarRailMagicData-abc123/web/assets/keep.png", b"BAD")
        res = su.apply_zip(zpath, root=td)
        check("zipball 剥离前缀并升级到 1.2.0",
              res["ok"] and res["fromVersion"] == "1.1.0" and res["toVersion"] == "1.2.0"
              and open(os.path.join(td, "web", "app.js"), encoding="utf-8").read() == "new-app-v2")
        check("本体升级绝不覆盖本地 data.js 与立绘素材",
              open(os.path.join(td, "web", "data.js"), encoding="utf-8").read() == "user-data-keep"
              and open(os.path.join(td, "web", "assets", "keep.png"), "rb").read() == b"PNGDATA")
        rb = su.rollback_app(root=td)
        check("本体升级支持一键回滚到 1.1.0",
              rb["ok"] and rb["toVersion"] == "1.1.0"
              and open(os.path.join(td, "web", "app.js"), encoding="utf-8").read() == "old-app")

    # StarRailOCR 背包与体力接口测试（隔离临时路径，不污染本地 data/inventory.json）
    import serve as srv_mod
    orig_inv_path = srv_mod.INVENTORY_PATH
    orig_inv_rev = srv_mod.INVENTORY_REV[0]
    try:
        with tempfile.TemporaryDirectory() as td:
            srv_mod.INVENTORY_PATH = os.path.join(td, "inventory.json")
            srv_mod.INVENTORY_REV[0] = 0
            empty = srv_mod._load_inventory_unlocked()
            check("inventory 初始为空", empty["ok"] and not empty["exists"] and empty["items"] == {})
            sample_body = {
                "schema": "starrail-magicdata-inventory-v1",
                "source": "StarRailOCR",
                "updatedAt": "2026-11-27T23:34:26+08:00",
                "count": 2,
                "items": {"2": 164584, "213": 120, "bad": -5},
                "stamina": {
                    "schema": "starrail-magicdata-stamina-v1",
                    "power": 300, "powerMax": 300,
                    "reservedPower": 653, "fuel": 41, "fuelPowerValue": 60,
                    "totalAvailablePower": 3413, "stellarJade": 154,
                },
            }
            saved, err = srv_mod._save_inventory(sample_body)
            check("inventory 写入成功且 rev 递增", err is None and saved["ok"] and saved["count"] == 3 and saved["hasStamina"] and saved["rev"] == 1)
            loaded = srv_mod._load_inventory_unlocked()
            check("inventory 读取保留材料与体力并清洗负数",
                  loaded["exists"] and loaded["items"]["2"] == 164584 and loaded["items"]["bad"] == 0
                  and loaded["stamina"]["power"] == 300 and loaded["stamina"]["fuel"] == 41 and loaded["stamina"]["totalAvailablePower"] == 3413)
            _, bad_err = srv_mod._save_inventory({"schema": "empty"})
            check("inventory 拒绝无 items/stamina 的非法请求", bad_err is not None)
            cleared = srv_mod._clear_inventory()
            check("inventory 清空后恢复不存在且 rev 递增",
                  cleared["ok"] and cleared["rev"] == 2 and not srv_mod._load_inventory_unlocked()["exists"])
    finally:
        srv_mod.INVENTORY_PATH = orig_inv_path
        srv_mod.INVENTORY_REV[0] = orig_inv_rev

    # 确认已完成模块管理彻底解耦（无 modules_mgr / config/modules.json 残留）
    check("已彻底移除 modules_mgr.py 与 config/modules.json",
          not os.path.exists(os.path.join(ROOT, "scripts", "modules_mgr.py"))
          and not os.path.exists(os.path.join(ROOT, "config", "modules.json")))

    # StarRailHub 轻 Core 共享目录协议测试（bootstrap.json / 数据同步 / 库存迁移 / services.json）
    from starrail_data import hub as hub_mod
    orig_env = os.environ.get("STARRAIL_HUB_HOME")
    orig_bp = hub_mod.bootstrap_path
    try:
        with tempfile.TemporaryDirectory() as td:
            fake_bp = os.path.join(td, "localapp", "bootstrap.json")
            hub_mod.bootstrap_path = lambda: fake_bp
            os.environ.pop("STARRAIL_HUB_HOME", None)
            check("未配置 bootstrap.json 时 needs_bootstrap=True", hub_mod.needs_bootstrap() and hub_mod.get_data_root() == "")

            chosen = os.path.join(td, "StarRailHubData")
            saved = hub_mod.save_bootstrap(chosen)
            check("save_bootstrap 创建标准目录树并写入门牌号",
                  os.path.isfile(fake_bp) and hub_mod.get_data_root() == saved
                  and os.path.isdir(hub_mod.data_dir(saved))
                  and os.path.isdir(hub_mod.user_dir(saved))
                  and os.path.isdir(hub_mod.logs_dir(saved)))

            # STARRAIL_HUB_HOME 环境变量优先覆盖 bootstrap.json
            env_root = os.path.join(td, "EnvOverride")
            os.environ["STARRAIL_HUB_HOME"] = env_root
            check("STARRAIL_HUB_HOME 优先于 bootstrap.json", hub_mod.get_data_root() == os.path.abspath(env_root))
            os.environ.pop("STARRAIL_HUB_HOME", None)

            # 旧 inventory.json 无损迁移 & 共享 data.json 同步
            legacy_inv = os.path.join(td, "legacy_inventory.json")
            with open(legacy_inv, "w", encoding="utf-8") as f:
                json.dump({"schema": "test", "items": {"110111": 9}}, f)
            check("旧 inventory.json 无损迁移至共享 user 目录",
                  hub_mod.migrate_legacy_inventory(legacy_inv, saved)
                  and os.path.isfile(hub_mod.inventory_path(saved))
                  and not hub_mod.migrate_legacy_inventory(legacy_inv, saved))

            src_dj = os.path.join(td, "web_data.json")
            with open(src_dj, "w", encoding="utf-8") as f:
                f.write('{"meta":{"test":1}}')
            check("共享 data.json 同步且幂等",
                  hub_mod.sync_shared_data(src_dj, saved)
                  and os.path.isfile(os.path.join(hub_mod.data_dir(saved), "data.json"))
                  and not hub_mod.sync_shared_data(src_dj, saved))

            # services.json 注册与注销
            check("services.json 注册并记录 url/pid/version",
                  hub_mod.register_service("magicdata", "http://127.0.0.1:8731", "1.4.0", root=saved)
                  and json.load(open(hub_mod.services_path(saved), encoding="utf-8"))["magicdata"]["url"] == "http://127.0.0.1:8731")
            check("services.json 退出时正确注销本进程记录",
                  hub_mod.unregister_service("magicdata", root=saved)
                  and "magicdata" not in json.load(open(hub_mod.services_path(saved), encoding="utf-8")))
    finally:
        hub_mod.bootstrap_path = orig_bp
        if orig_env is None:
            os.environ.pop("STARRAIL_HUB_HOME", None)
        else:
            os.environ["STARRAIL_HUB_HOME"] = orig_env

    print("\n".join(results))
    failed = sum(1 for r in results if r.startswith("FAIL"))
    print("\n%s (%d checks)" % ("ALL PASS" if failed == 0 else "%d FAILED" % failed, len(results)))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
