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
    check("已剥离历史遗留 Python 计算 SDK 与冗余数据副本",
          not hasattr(srd, "calc") and not hasattr(srd, "plan") and not hasattr(srd, "materials")
          and not os.path.exists(os.path.join(ROOT, "starrail_data", "__main__.py"))
          and not os.path.exists(os.path.join(ROOT, "starrail_data", "data", "data.json")))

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

    # 批处理健壮性：CRLF、相对路径、不依赖外部命令
    for name in ("scripts/serve.bat", "scripts/_py.bat"):
        with open(os.path.join(ROOT, name), "rb") as f:
            raw = f.read()
        check("批处理 CRLF: " + name, b"\r\n" in raw and b"\n" not in raw.replace(b"\r\n", b""))
    with open(os.path.join(ROOT, "scripts", "serve.bat"), encoding="utf-8") as f:
        sb = f.read()
    check("批处理用 %~dp0 定位", 'cd /d "%~dp0.."' in sb)
    check("批处理 pause 可跳过", "if not defined SR_NO_PAUSE pause" in sb)
    check("批处理不依赖外部命令", "find.exe" not in sb and "where py" not in sb)
    check("批处理回传退出码", "exit /b %RC%" in sb)

    # 彻底解耦断言：数据构建脚本、原始快照与内置数据/素材均已迁出至 StarRailCore
    sys.path.insert(0, os.path.join(ROOT, "scripts"))
    import package as pkg_mod  # noqa: E402
    migrated = [
        "scripts/build.py", "scripts/update.py", "scripts/validate.py",
        "scripts/fetch_official.py", "scripts/fetch_relics.py", "scripts/fetch_lc_rec.py",
        "scripts/update.bat", "data/raw", "data/trace-layout.json",
        "web/data.json", "web/data.js", "web/trace-data.js", "web/srdata.js",
        "web/assets/icon", "web/assets/image",
    ]
    leftover = [p for p in migrated if os.path.exists(os.path.join(ROOT, p.replace("/", os.sep)))]
    check("已彻底剥离迁入 StarRailCore 的脚本、快照与内置素材", not leftover, str(leftover[:5]))
    check("release 包清单含 scripts/_py.bat 且跳过内置素材",
          "scripts/_py.bat" in pkg_mod.RELEASE["files"]
          and "web/assets/icon" in pkg_mod.RELEASE["skip"]
          and "web/assets/image" in pkg_mod.RELEASE["skip"])
    check("src 包清单含 starfield 与 app.ico 且不含 raw 快照",
          "web/assets/bg/starfield.png" in pkg_mod.SRC["files"]
          and "web/assets/app.ico" in pkg_mod.SRC["files"]
          and "data/raw" not in pkg_mod.SRC["dirs"])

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

            # StarRailCore 数据目录优先级（STARRAIL_DATA_DIR > STARRAIL_HUB_HOME > bootstrap.json）与三层包检测
            orig_data_env = os.environ.get("STARRAIL_DATA_DIR")
            try:
                ext_core = os.path.join(td, "ExtStarRailCore")
                os.makedirs(os.path.join(ext_core, "assets", "icon", "character"), exist_ok=True)
                with open(os.path.join(ext_core, "data.json"), "w", encoding="utf-8") as f:
                    f.write('{"meta":{"counts":{"characters":1}}}')
                with open(os.path.join(ext_core, "data.js"), "w", encoding="utf-8") as f:
                    f.write("window.SR_DATA={};")
                with open(os.path.join(ext_core, "assets", "icon", "character", "1001.png"), "wb") as f:
                    f.write(b"png")
                with open(os.path.join(ext_core, "manifest.json"), "w", encoding="utf-8") as f:
                    json.dump({"schema": "starrail-core-v1", "version": "1.4.1", "gameVersion": "3.2", "packs": {}}, f)

                os.environ["STARRAIL_DATA_DIR"] = ext_core
                check("STARRAIL_DATA_DIR 优先级最高", hub_mod.get_core_data_dir() == os.path.abspath(ext_core))
                insp = hub_mod.inspect_core_packs()
                check("inspect_core_packs 正确识别三层包与 manifest",
                      insp["ready"] and insp["packs"]["core-meta"] and insp["packs"]["icons-common"]
                      and not insp["packs"]["art-hd"] and insp["manifest"]["version"] == "1.4.1")
                check("serve._resolve_core_file 优先命中外部核心文件并拦截路径穿越",
                      srv_mod._resolve_core_file("data.js") == os.path.abspath(os.path.join(ext_core, "data.js"))
                      and srv_mod._resolve_core_file("assets/icon/character/1001.png").endswith("1001.png")
                      and srv_mod._resolve_core_file("../secret.txt") == ""
                      and srv_mod._resolve_core_file("index.html") == "")
            finally:
                if orig_data_env is None:
                    os.environ.pop("STARRAIL_DATA_DIR", None)
                else:
                    os.environ["STARRAIL_DATA_DIR"] = orig_data_env
    finally:
        hub_mod.bootstrap_path = orig_bp
        if orig_env is None:
            os.environ.pop("STARRAIL_HUB_HOME", None)
        else:
            os.environ["STARRAIL_HUB_HOME"] = orig_env

    # 9) module.json 12 必填键与版本号三处一致 + 自更新取消机制（CONTRACT §6.1 / §5.4）
    import starrail_data as _sd_pkg
    with open(os.path.join(ROOT, "module.json"), encoding="utf-8") as f:
        mod_meta = json.load(f)
    req_mod_keys = {
        "id", "name", "version", "type", "description", "repo",
        "port", "exe", "icon", "requires", "optional", "supportsEmbed",
    }
    missing_keys = sorted(req_mod_keys - set(mod_meta.keys()))
    ver_file = open(os.path.join(ROOT, "VERSION"), encoding="utf-8").read().strip()
    check(
        "module.json 含全部 12 必填键且 version 与 VERSION/pyproject 一致",
        not missing_keys and mod_meta["version"] == ver_file == _sd_pkg.__version__,
        f"missing={missing_keys}, mod={mod_meta.get('version')}, ver={ver_file}",
    )
    import threading as _thr
    _su_mod = srv_mod._load_self_update()
    ev = _thr.Event()
    ev.set()
    cancelled_ok = False
    try:
        _su_mod.download_release_zip("https://example.invalid/test.zip", mirrors=[""], cancel_event=ev)
    except _su_mod.DownloadCancelledError:
        cancelled_ok = True
    check(
        "self_update 支持 cancel_event 立即中断与镜像名称解析",
        cancelled_ok and _su_mod._mirror_label("https://ghproxy.net/") == "ghproxy.net"
        and "直连" in _su_mod._mirror_label(""),
    )

    # 10) core_sync 增量合并 manifest.json（CONTRACT §3.3 / §5.4）
    _cs_mod = srv_mod._load_core_sync()
    with tempfile.TemporaryDirectory() as td_cs:
        with open(os.path.join(td_cs, "manifest.json"), "w", encoding="utf-8") as f:
            json.dump({"schema": "starrail-core-v1", "version": "1.4.0", "packs": {"other-pack": {"sha256": "keepme"}}}, f)
        merged = _cs_mod.merge_and_save_manifest(
            td_cs,
            {"schema": "starrail-core-v1", "version": "1.4.1", "packs": {"core-meta": {"sha256": "abc"}, "art-hd": {"sha256": "xyz"}}},
            ["core-meta"],
        )
        check(
            "core_sync.merge_and_save_manifest 增量合并且不覆盖未同步分包",
            merged["version"] == "1.4.1"
            and merged["packs"].get("other-pack", {}).get("sha256") == "keepme"
            and merged["packs"].get("core-meta", {}).get("sha256") == "abc"
            and "art-hd" not in merged["packs"],
        )

    print("\n".join(results))
    failed = sum(1 for r in results if r.startswith("FAIL"))
    print("\n%s (%d checks)" % ("ALL PASS" if failed == 0 else "%d FAILED" % failed, len(results)))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
