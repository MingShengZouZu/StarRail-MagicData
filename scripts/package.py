# -*- coding: utf-8 -*-
"""把项目打包成两个可迁移版本：发行版（成品）与源码版（开发）。

    python scripts/package.py                 # 两个都打
    python scripts/package.py --target release
    python scripts/package.py --target src
    python scripts/package.py --no-zip        # 只生成 build/<target>/ 目录

产物：
    dist/StarRailData-<version>-release.zip   解压即用：站点 + 数据 + 图标 + Python 包
    dist/StarRailData-<version>-src.zip       源码：构建脚本 + 原始快照 + 测试 + 文档

两个包都不含 node_modules / __pycache__ / .backup / 预览图。
"""
import argparse
import hashlib
import json
import os
import shutil
import sys
import time
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
DIST = os.path.join(ROOT, "dist")
SKIP_DIRS = {"__pycache__", "node_modules", ".backup", ".git"}
SKIP_EXT = {".pyc", ".map"}

# 发行版：成品只读，不带构建脚本与原始快照
RELEASE = {
    "kind": "release",
    "dirs": ["web", "starrail_data", "config", "_internal"],
    "files": ["LICENSE", "VERSION", "pyproject.toml",
              "StarRail MagicData.exe", "StarRail MagicData.exe.config",
              "scripts/_py.bat", "scripts/serve.bat", "scripts/serve.py",
              "scripts/desktop.py", "scripts/self_update.py"],
    "skip": set(),
}
# 源码版：能重跑构建、能跑测试，不含构建产物
SRC = {
    "kind": "src",
    "dirs": ["scripts", "tests", "data/raw", "starrail_data", "config"],
    "files": ["LICENSE", "README.md", "VERSION", "pyproject.toml",
              "data/trace-layout.json", "web/assets/bg/starfield.png", "web/assets/app.ico",
              "web/index.html", "web/app.js", "web/trace.js", "web/detail.js", "web/style.css", "web/srdata.js"],
    "skip": {"starrail_data/data"},
}
# 轻量本体补丁包（仅程序代码 ~200 KB，供 GitHub Release 软件内秒级更新）
APP_PATCH = {
    "kind": "app-patch",
    "dirs": ["scripts", "starrail_data"],
    "files": ["LICENSE", "README.md", "VERSION", "pyproject.toml",
              "data/trace-layout.json",
              "web/index.html", "web/app.js", "web/trace.js", "web/detail.js", "web/style.css", "web/srdata.js"],
    "skip": {"starrail_data/data"},
}
SPECS = {"release": RELEASE, "src": SRC, "app-patch": APP_PATCH}


def read_version():
    with open(os.path.join(ROOT, "VERSION"), encoding="utf-8") as f:
        return f.read().strip()


def collect(spec):
    """返回 [(相对路径, 绝对路径)]。"""
    out, skip = [], spec["skip"]

    def walk(absdir, rel):
        for name in sorted(os.listdir(absdir)):
            if name in SKIP_DIRS:
                continue
            ap = os.path.join(absdir, name)
            rp = rel + "/" + name
            if rp in skip:
                continue
            if os.path.isdir(ap):
                walk(ap, rp)
            else:
                if os.path.splitext(name)[1].lower() in SKIP_EXT:
                    continue
                out.append((rp, ap))

    for d in spec["dirs"]:
        ap = os.path.join(ROOT, d)
        if not os.path.isdir(ap):
            continue
        walk(ap, d)
    for f in spec["files"]:
        ap = os.path.join(ROOT, f)
        if os.path.isfile(ap):
            out.append((f, ap))
    return out


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sync_package_data():
    """把 web/data.json 同步进 Python 包，pip 安装后即可独立使用。"""
    dst_dir = os.path.join(ROOT, "starrail_data", "data")
    os.makedirs(dst_dir, exist_ok=True)
    dst = os.path.join(dst_dir, "data.json")
    shutil.copyfile(os.path.join(WEB, "data.json"), dst)
    return dst


VERIFY_PY = r'''# -*- coding: utf-8 -*-
"""发行包自检：校验 manifest 里的每个文件、数量与关键数值。

    python scripts/verify.py            # 在解压目录里运行
    python scripts/verify.py --root .   # 指定根目录
    python scripts/verify.py --ignore-generated   # 重建过数据后跳过生成物哈希
"""
import hashlib
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


GEN = ("web/data.js", "web/data.json", "web/trace-data.js", "web/api/", "web/update-log.js", "data/update-log.json")


def main(argv):
    root = ROOT
    if "--root" in argv:
        root = os.path.abspath(argv[argv.index("--root") + 1])
    ignore_gen = "--ignore-generated" in argv
    with open(os.path.join(root, "manifest.json"), encoding="utf-8") as f:
        man = json.load(f)

    fails, extra = [], []
    listed = {e["path"] for e in man["files"]}
    for e in man["files"]:
        p = os.path.join(root, e["path"].replace("/", os.sep))
        if not os.path.isfile(p):
            fails.append("缺少 " + e["path"])
            continue
        if ignore_gen and e["path"].startswith(GEN):
            continue
        if os.path.getsize(p) != e["size"]:
            fails.append("大小不符 " + e["path"])
        elif sha256(p) != e["sha256"]:
            fails.append("哈希不符 " + e["path"])
    for base, _dirs, files in os.walk(root):
        for name in files:
            rel = os.path.relpath(os.path.join(base, name), root).replace(os.sep, "/")
            if rel not in listed and rel not in ("manifest.json", "scripts/verify.py"):
                extra.append(rel)

    with open(os.path.join(root, "web", "data.json"), encoding="utf-8") as f:
        data = json.load(f)
    meta = data.get("meta", {})
    counts = man.get("counts") or {}
    got = {"characters": len(data.get("characters", [])),
           "lightCones": len(data.get("lightCones", [])),
           "items": len(data.get("items", {})),
           "relics": len(data.get("relics") or [])}
    for k, v in got.items():
        if counts.get(k) != v:
            fails.append("数量不符 %s：manifest=%s 实际=%s" % (k, counts.get(k), v))
    if (meta.get("schemaVersion") != man.get("schemaVersion")):
        fails.append("schemaVersion 不符")
    if "-schema" not in argv and data.get("characters"):
        c = next((x for x in data["characters"] if x["id"] == "1308"), None)
        if not c or c["asc"]["credits"] != 308000 or c["trace"]["credits"] != 3000000:
            fails.append("关键数值不符（黄泉 1308）")

    if ignore_gen:
        print("（已跳过 web/data.* 与 api、日志的哈希：这些是重建产物）")
    print("OK  %s v%s ｜ %d 个文件 ｜ 角色 %d / 光锥 %d / 材料 %d / 遗器 %d ｜ schema %s" % (
        man.get("name"), man.get("version"), len(man["files"]),
        got["characters"], got["lightCones"], got["items"], got["relics"], man.get("schemaVersion")))
    if extra:
        print("提示：清单外的文件 %d 个（不影响使用）：%s" % (len(extra), ", ".join(sorted(extra)[:5])))
    if fails:
        print("\nFAIL %d 项：" % len(fails))
        for f in fails[:30]:
            print("  -", f)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
'''

RELEASE_README = '''# StarRailData 发行版 {version}

崩坏：星穹铁道角色养成材料数据库 —— **成品包，解压即用**。
本包含站点、数据、本地图标与 Python 包；不含构建脚本和原始快照（需要重建数据请用源码版）。

## 快速开始

1. 解压到任意目录（路径含中文也行）。
2. 装 Python 3.9+（仅为了本机服务与 Python 包；只想看页面可跳过）。
3. `python scripts/verify.py` → 看到 `OK StarRailData v{version} …` 即完整。
4. 直接双击 `StarRail MagicData.exe` 打开无边框独立桌面窗口（免 Python 环境）；或运行 `scripts/serve.bat` 在浏览器打开，或直接双击 `web/index.html`。

> 发行版是只读的：页面「更新」按钮会提示“发行版不含构建脚本”，联网重建请用源码版。

## 里面有什么

| 路径 | 说明 |
| --- | --- |
| `StarRail MagicData.exe` | 无边框独立桌面应用（免 Python、内置本机服务） |
| `web/` | 静态站点：角色检索、详情、养成计算器，图标已本地化 |
| `web/data.json` | 全量数据（{characters} 角色 / {cones} 光锥 / {items} 材料 / {relics} 套遗器） |
| `web/srdata.js` | JS SDK（UMD）：浏览器 `window.SRData`、Node `require` |
| `starrail_data/` | Python 包（自带 data.json） |
| `scripts/serve.bat`、`scripts/serve.py` | 本机静态服务（循环访问、单实例保护） |
| `scripts/verify.py`、`manifest.json` | 完整性校验与文件清单 |

## 作为模块

```python
import starrail_data as srd
srd.calc(character="黄泉", light_cone="锋镝")["totalCredits"]   # 1616850
srd.routes("黄泉")                                              # 秘境清单
```

```bash
python -m starrail_data calc 黄泉 --lc 锋镝 --json
pip install . && srdata calc 黄泉 --from 70 --to 80
```

```js
const SR = require("./web/srdata.js");
SR.calc({ character: "黄泉", lightCone: "锋镝" }).totalCredits;
```

## 精度

- 晋阶 / 行迹材料与来源：游戏解包数据，**逐项精确**
- 等级经验：官方养成计算器端点锁定（角色 1→80 = 5,800,000；光锥 = 995,700），段内平滑插值 ±2%
- 升级信用点：经验 × 0.1（角色）/ × 0.5（光锥），晋阶信用点按数据表累加
- 数据版本：{generated}

开发与重建说明见源码版 `README.md`。
'''

INSTALL_MD_RELEASE = '''# 安装（发行版）

1. 解压到任意目录。
2. 直接双击 `StarRail MagicData.exe` 即可打开无边框独立桌面窗口（无需安装 Python）。
3. 可选：`python verify.py` 校验完整性，或直接双击 `web/index.html` 在浏览器中离线浏览。

无网络也可用；数据与立绘已本地化。更新数据请改用源码版。
'''

INSTALL_MD_SRC = '''# 安装（源码版）

1. 解压到任意目录，需要 Python 3.9+（独立桌面窗口需 `pip install pywebview`）。
2. 直接离线构建（用 `data/raw/` 快照，图标走本地缓存/联网补齐）：

       python scripts/build.py --offline

3. 启动：`python scripts/desktop.py`（无边框桌面窗口），或运行 `scripts/serve.bat` → <http://127.0.0.1:8731/>。
4. 联网重建：`python scripts/update.py`（失败自动回滚）。
5. 测试：`python scripts/validate.py`、`python tests/test_module.py`、
   `cd tests && npm i && node ui.test.js`。
6. 打回发行版：`python scripts/package.py --target release`。

`build.py` 首次构建若缺图标会联网下载（约 13 MB）；纯离线且无缓存时页面会缺图，数据不受影响。
'''


def build(target, version, no_zip=False):
    spec = SPECS[target]
    files = collect(spec)
    stage = os.path.join(ROOT, "build", target)
    if os.path.isdir(stage):
        shutil.rmtree(stage)
    os.makedirs(stage, exist_ok=True)

    entries = []
    for rel, ap in files:
        dst = os.path.join(stage, rel.replace("/", os.sep))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(ap, dst)
        entries.append({"path": rel, "size": os.path.getsize(dst), "sha256": sha256(dst)})

    counts, data_gen = None, None
    if target == "release":
        with open(os.path.join(stage, "web", "data.json"), encoding="utf-8") as f:
            data = json.load(f)
        counts = {"characters": len(data["characters"]),
                  "lightCones": len(data["lightCones"]),
                  "items": len(data["items"]),
                  "relics": len(data.get("relics") or [])}
        data_gen = data["meta"].get("generatedAt")
        readme = (RELEASE_README
                  .replace("{characters}", str(counts["characters"]))
                  .replace("{cones}", str(counts["lightCones"]))
                  .replace("{items}", str(counts["items"]))
                  .replace("{relics}", str(counts["relics"]))
                  .replace("{version}", version)
                  .replace("{generated}", str(data_gen)))
        with open(os.path.join(stage, "README.md"), "w", encoding="utf-8", newline="\n") as f:
            f.write(readme)
        entries.append({"path": "README.md", "size": os.path.getsize(os.path.join(stage, "README.md")),
                        "sha256": sha256(os.path.join(stage, "README.md"))})
        verify_dst = os.path.join(stage, "scripts", "verify.py")
        os.makedirs(os.path.dirname(verify_dst), exist_ok=True)
        with open(verify_dst, "w", encoding="utf-8", newline="\n") as f:
            f.write(VERIFY_PY)
        entries.append({"path": "scripts/verify.py", "size": os.path.getsize(verify_dst),
                        "sha256": sha256(verify_dst)})
        install = INSTALL_MD_RELEASE
    else:
        install = INSTALL_MD_SRC

    with open(os.path.join(stage, "INSTALL.md"), "w", encoding="utf-8", newline="\n") as f:
        f.write(install)
    entries.append({"path": "INSTALL.md", "size": os.path.getsize(os.path.join(stage, "INSTALL.md")),
                    "sha256": sha256(os.path.join(stage, "INSTALL.md"))})

    manifest = {
        "name": "StarRailData",
        "kind": target,
        "version": version,
        "schemaVersion": (1 if target == "release" else None),
        "builtAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "counts": counts,
        "dataGeneratedAt": data_gen,
        "entrypoints": (
            {"desktop": "StarRail MagicData.exe", "web": "web/index.html",
             "server": "scripts/serve.bat", "python": "import starrail_data",
             "cli": "python -m starrail_data", "data": "web/data.json", "verify": "python scripts/verify.py"}
            if target == "release" else
            {"desktop": "python scripts/desktop.py", "build": "python scripts/build.py --offline",
             "update": "python scripts/update.py", "validate": "python scripts/validate.py",
             "serve": "scripts/serve.bat", "package": "python scripts/package.py"}
        ),
        "files": sorted(entries, key=lambda e: e["path"]),
    }
    with open(os.path.join(stage, "manifest.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)

    print("[%s] build/%s：%d 个文件" % (target, target, len(entries) + 1))
    if no_zip:
        return 0

    os.makedirs(DIST, exist_ok=True)
    zpath = os.path.join(DIST, "StarRailData-%s-%s.zip" % (version, target))
    root_name = "StarRailData-%s-%s" % (version, target)
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for base, _dirs, names in os.walk(stage):
            for name in sorted(names):
                ap = os.path.join(base, name)
                rel = os.path.relpath(ap, stage).replace(os.sep, "/")
                z.write(ap, root_name + "/" + rel)
    print("  已打包 %s（%.1f MB）" % (zpath, os.path.getsize(zpath) / 1048576.0))
    return 0


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("--target", choices=["release", "src", "app-patch", "both", "all"], default="both")
    ap.add_argument("--no-zip", action="store_true")
    args = ap.parse_args(argv)

    version = read_version()
    sync_package_data()          # 源码版也要检查一次数据同步（src 不收集 data/）
    if args.target == "both":
        targets = ["release", "src"]
    elif args.target == "all":
        targets = ["release", "src", "app-patch"]
    else:
        targets = [args.target]
    rc = 0
    for t in targets:
        rc |= build(t, version, args.no_zip)
    return rc


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
