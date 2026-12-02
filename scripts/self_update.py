#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""StarRailMagicData 应用本体更新模块（基于 GitHub Releases）。

核心特性：
  1. 零 Git 依赖：普通解压版用户也可一键检查、查看 Release Notes 并升级本体；
  2. 轻量增量通道：优先匹配 Release 中的 *-patch.zip，否则自动拉取 GitHub 自带 Source code (zip)；
  3. 严格白名单隔离：只覆盖程序代码本体，绝不触碰 web/assets/ 立绘素材、data/raw/ 与本地数据文件；
  4. 原子备份与回滚：升级前自动备份到 .backup/app-<旧版本>/，出错自动回滚，也支持手动一键回滚。
"""
import json
import os
import re
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile


class DownloadCancelledError(RuntimeError):
    """用户主动取消下载时抛出。"""

ROOT = (os.path.dirname(os.path.abspath(sys.executable))
        if getattr(sys, "frozen", False)
        else os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CONFIG_PATH = os.path.join(ROOT, "config", "app.json")
VERSION_PATH = os.path.join(ROOT, "VERSION")
BACKUP_ROOT = os.path.join(ROOT, ".backup")
BACKUP_LATEST = os.path.join(BACKUP_ROOT, "app-latest.json")

# 严格程序本体白名单（任何不在此范围内的文件一律跳过，绝不覆盖用户素材/数据/配置）
ALLOWED_EXACT = {
    "VERSION",
    "module.json",
    "pyproject.toml",
    "README.md",
    "scripts/serve.bat",
    "scripts/_py.bat",
    "web/index.html",
    "web/style.css",
    "web/app.js",
    "web/detail.js",
    "web/trace.js",
    "web/assets/app.svg",
}


def is_allowed_app_file(rel: str) -> bool:
    """判断相对路径是否属于允许本体更新覆盖的程序文件。"""
    norm = (rel or "").replace("\\", "/").lstrip("/")
    if not norm or ".." in norm.split("/"):
        return False
    if norm in ALLOWED_EXACT:
        return True
    parts = norm.split("/")
    if len(parts) == 2 and parts[0] == "scripts" and parts[1].endswith(".py"):
        return True
    if len(parts) == 2 and parts[0] == "starrail_data" and parts[1].endswith(".py"):
        return True
    return False


def read_config(root: str = ROOT) -> dict:
    cfg = {"name": "StarRailMagicData", "repo": "", "mirrors": ["https://ghproxy.net/", ""]}
    p = os.path.join(root, "config", "app.json")
    if os.path.isfile(p):
        try:
            with open(p, encoding="utf-8") as f:
                raw = json.load(f)
            if isinstance(raw, dict):
                cfg.update(raw)
        except Exception:  # noqa: BLE001
            pass
    env_repo = (os.environ.get("SR_APP_REPO") or "").strip()
    if env_repo:
        cfg["repo"] = env_repo
    cfg["repo"] = (cfg.get("repo") or "").strip().strip("/")
    return cfg


def read_version(root: str = ROOT) -> str:
    p = os.path.join(root, "VERSION")
    if os.path.isfile(p):
        with open(p, encoding="utf-8") as f:
            return f.read().strip()
    return "0.0.0"


def parse_ver(v: str) -> tuple:
    """语义化版本号解析，如 'v1.2.3' -> (1, 2, 3, 0)。"""
    s = (v or "").strip().lstrip("vV")
    m = re.match(r"^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[.-]?(.*))?$", s)
    if not m:
        return (0, 0, 0, 0)
    major = int(m.group(1) or 0)
    minor = int(m.group(2) or 0)
    patch = int(m.group(3) or 0)
    # 正式版 > 预发布版
    pre = 0 if m.group(4) else 1
    return (major, minor, patch, pre)


def is_newer(latest: str, current: str) -> bool:
    return parse_ver(latest) > parse_ver(current)


def _pick_release_download(rel: dict) -> tuple:
    """按优先级选择最轻量的下载源：patch zip > GitHub zipball > 首个 release zip。"""
    assets = rel.get("assets") or []
    for a in assets:
        nm = (a.get("name") or "").lower()
        if nm.endswith(".zip") and ("patch" in nm or "app" in nm):
            return (
                a.get("browser_download_url") or "",
                "patch",
                a.get("name") or "patch.zip",
                int(a.get("size") or 0),
            )
    zipball = rel.get("zipball_url") or ""
    if zipball:
        tag = rel.get("tag_name") or "latest"
        return (zipball, "source", f"source-{tag}.zip", 0)
    for a in assets:
        nm = (a.get("name") or "").lower()
        if nm.endswith(".zip"):
            return (
                a.get("browser_download_url") or "",
                "release",
                a.get("name") or "release.zip",
                int(a.get("size") or 0),
            )
    return ("", "", "", 0)


def check_update(repo: str | None = None, root: str = ROOT, timeout: int = 12) -> dict:
    """查询 GitHub Releases，返回最新版本对比、更新日志与历史版本。"""
    cfg = read_config(root)
    target_repo = (repo if repo is not None else cfg.get("repo", "")).strip().strip("/")
    current = read_version(root)
    if not target_repo or "/" not in target_repo or target_repo.startswith("<"):
        return {
            "ok": True,
            "configured": False,
            "current": current,
            "repo": "",
            "hasUpdate": False,
            "message": "尚未绑定 GitHub 仓库（上传后在 config/app.json 中填写 repo 即可启用本体更新）",
            "history": [],
        }

    api_url = f"https://api.github.com/repos/{target_repo}/releases?per_page=5"
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "StarRailMagicData-Updater/1.0",
    }
    try:
        req = urllib.request.Request(api_url, headers=headers)
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            releases = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            msg = f"未找到仓库或尚无 Release：{target_repo}"
        elif e.code == 403:
            msg = "GitHub API 访问频率受限，请稍后再试"
        else:
            msg = f"GitHub API 返回 HTTP {e.code}"
        return {"ok": False, "configured": True, "current": current, "repo": target_repo, "error": msg}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "configured": True, "current": current, "repo": target_repo, "error": f"连接 GitHub 失败：{e}"}

    if not isinstance(releases, list):
        return {"ok": False, "configured": True, "current": current, "repo": target_repo, "error": "返回数据格式异常"}

    valid = [r for r in releases if isinstance(r, dict) and not r.get("draft")]
    if not valid:
        return {
            "ok": True,
            "configured": True,
            "current": current,
            "latest": current,
            "repo": target_repo,
            "hasUpdate": False,
            "message": "仓库已连接，但尚未发布任何 Release",
            "history": [],
        }

    top = valid[0]
    latest_tag = (top.get("tag_name") or "").strip()
    latest_ver = latest_tag.lstrip("vV") or current
    dl_url, dl_kind, asset_name, asset_size = _pick_release_download(top)

    history = []
    for r in valid[:5]:
        tag = (r.get("tag_name") or "").strip()
        history.append({
            "version": tag.lstrip("vV"),
            "tag": tag,
            "name": (r.get("name") or tag).strip(),
            "publishedAt": (r.get("published_at") or "")[:10],
            "htmlUrl": r.get("html_url") or "",
            "notes": (r.get("body") or "").strip(),
            "prerelease": bool(r.get("prerelease")),
        })

    return {
        "ok": True,
        "configured": True,
        "repo": target_repo,
        "current": current,
        "latest": latest_ver,
        "tag": latest_tag,
        "hasUpdate": is_newer(latest_ver, current),
        "name": (top.get("name") or latest_tag).strip(),
        "publishedAt": (top.get("published_at") or "")[:10],
        "htmlUrl": top.get("html_url") or f"https://github.com/{target_repo}/releases",
        "notes": (top.get("body") or "").strip(),
        "downloadUrl": dl_url,
        "downloadKind": dl_kind,
        "assetName": asset_name,
        "assetSize": asset_size,
        "history": history,
    }


def _strip_common_prefix(names: list[str]) -> str:
    """若 zip 内所有文件都位于同一个顶层目录下（如 GitHub zipball），返回该前缀。"""
    files = [n.replace("\\", "/") for n in names if n and not n.endswith("/")]
    if not files:
        return ""
    first_seg = files[0].split("/")[0]
    if all("/" in f and f.split("/")[0] == first_seg for f in files):
        # 仅当去掉该顶层目录后能命中 VERSION 或 web/index.html 等程序文件时才剥离
        stripped = [f[len(first_seg) + 1:] for f in files]
        if any(is_allowed_app_file(s) for s in stripped):
            return first_seg + "/"
    return ""


def _mirror_label(mirror_prefix: str) -> str:
    """将镜像前缀格式化为面向用户的简短名称（如 ghproxy.net 或 github.com (直连)）。"""
    m = (mirror_prefix or "").strip()
    if not m:
        return "github.com (直连)"
    try:
        host = urllib.parse.urlparse(m).netloc
        if host:
            return host
    except Exception:  # noqa: BLE001
        pass
    return m.rstrip("/")


def download_release_zip(
    url: str,
    mirrors: list[str] | None = None,
    on_progress=None,
    timeout: int = 30,
    cancel_event=None,
    on_event=None,
    mirror_offset: int = 0,
) -> str:
    """下载更新包到临时文件，自动按镜像顺序回退，支持取消与实时速率/镜像回报，返回本地 zip 路径。"""
    mirror_list = list(mirrors) if mirrors is not None else ["https://ghfast.top/", "https://ghproxy.net/", ""]
    if not mirror_list:
        mirror_list = [""]
    if mirror_offset and len(mirror_list) > 1:
        off = int(mirror_offset) % len(mirror_list)
        mirror_list = mirror_list[off:] + mirror_list[:off]

    candidates = []
    for m in mirror_list:
        label = _mirror_label(m)
        if m:
            candidates.append((m.rstrip("/") + "/" + url.lstrip("/"), label))
        else:
            candidates.append((url, label))

    last_err = None
    ver = read_version()
    ua = f"StarRailHub/magicdata/{ver}"
    for cand, label in candidates:
        if cancel_event is not None and cancel_event.is_set():
            raise DownloadCancelledError("已取消下载")
        if on_event:
            on_event(stage="connecting", mirror=label, downloaded=0, total=0, speed_bps=0.0)
        tmp_fd, tmp_path = tempfile.mkstemp(prefix="sr_app_upd_", suffix=".zip")
        os.close(tmp_fd)
        try:
            req = urllib.request.Request(cand, headers={"User-Agent": ua})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                total = int(resp.headers.get("Content-Length") or 0)
                done = 0
                t0 = time.monotonic()
                if on_event:
                    on_event(stage="downloading", mirror=label, downloaded=0, total=total, speed_bps=0.0)
                with open(tmp_path, "wb") as out:
                    while True:
                        if cancel_event is not None and cancel_event.is_set():
                            raise DownloadCancelledError("已取消下载")
                        chunk = resp.read(65536)
                        if not chunk:
                            break
                        out.write(chunk)
                        done += len(chunk)
                        elapsed = max(0.05, time.monotonic() - t0)
                        speed_bps = done / elapsed
                        if on_progress:
                            on_progress(done, total)
                        if on_event:
                            on_event(stage="downloading", mirror=label, downloaded=done, total=total, speed_bps=speed_bps)
            if cancel_event is not None and cancel_event.is_set():
                raise DownloadCancelledError("已取消下载")
            if on_event:
                on_event(stage="verifying", mirror=label, downloaded=done, total=total or done, speed_bps=0.0)
            if zipfile.is_zipfile(tmp_path):
                with zipfile.ZipFile(tmp_path, "r") as zf:
                    bad = zf.testzip()
                    if bad is not None:
                        raise ValueError(f"压缩包校验失败（文件损坏：{bad}）")
                return tmp_path
            raise ValueError("下载的文件不是有效的 zip 压缩包")
        except DownloadCancelledError:
            try:
                os.remove(tmp_path)
            except OSError:
                pass
            raise
        except Exception as e:  # noqa: BLE001
            last_err = e
            try:
                os.remove(tmp_path)
            except OSError:
                pass
    raise RuntimeError(f"下载更新包失败：{last_err}")


def apply_zip(zip_path: str, root: str = ROOT, on_progress=None) -> dict:
    """按白名单将 zip 中的程序本体文件原子覆盖到 root，覆盖前自动备份，失败自动回滚。"""
    from_ver = read_version(root)
    backup_root = os.path.join(root, ".backup")
    backup_latest = os.path.join(backup_root, "app-latest.json")
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup_dir = os.path.join(backup_root, f"app-{from_ver}-{stamp}")

    with zipfile.ZipFile(zip_path, "r") as zf:
        all_names = zf.namelist()
        prefix = _strip_common_prefix(all_names)
        entries = []
        for raw_name in all_names:
            norm = raw_name.replace("\\", "/")
            if norm.endswith("/"):
                continue
            rel = norm[len(prefix):] if prefix and norm.startswith(prefix) else norm
            if is_allowed_app_file(rel):
                entries.append((raw_name, rel))

        if not entries:
            raise ValueError("更新包中未找到可更新的程序本体文件")

        os.makedirs(backup_dir, exist_ok=True)
        backed_up = []
        added_files = []
        updated_files = []
        serve_changed = False

        try:
            # 1) 备份将被覆盖的现有文件
            for _, rel in entries:
                dst = os.path.join(root, rel.replace("/", os.sep))
                if os.path.isfile(dst):
                    bpath = os.path.join(backup_dir, rel.replace("/", os.sep))
                    os.makedirs(os.path.dirname(bpath), exist_ok=True)
                    shutil.copy2(dst, bpath)
                    backed_up.append(rel)
                else:
                    added_files.append(rel)

            # 2) 逐个原子写入新文件
            total = len(entries)
            for idx, (raw_name, rel) in enumerate(entries, 1):
                data = zf.read(raw_name)
                dst = os.path.join(root, rel.replace("/", os.sep))
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                if rel == "scripts/serve.py":
                    old_bytes = b""
                    if os.path.isfile(dst):
                        with open(dst, "rb") as f:
                            old_bytes = f.read()
                    if old_bytes != data:
                        serve_changed = True
                tmp_dst = dst + ".upd.tmp"
                with open(tmp_dst, "wb") as f:
                    f.write(data)
                os.replace(tmp_dst, dst)
                updated_files.append(rel)
                if on_progress:
                    on_progress(idx, total, rel)
        except Exception as e:
            # 失败立即自动回滚
            for rel in backed_up:
                bpath = os.path.join(backup_dir, rel.replace("/", os.sep))
                dst = os.path.join(root, rel.replace("/", os.sep))
                if os.path.isfile(bpath):
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    shutil.copy2(bpath, dst)
            for rel in added_files:
                dst = os.path.join(root, rel.replace("/", os.sep))
                if os.path.isfile(dst):
                    try:
                        os.remove(dst)
                    except OSError:
                        pass
            raise RuntimeError(f"应用更新失败，已自动回滚到 v{from_ver}：{e}") from e

    to_ver = read_version(root)
    manifest = {
        "fromVersion": from_ver,
        "toVersion": to_ver,
        "backedUpAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "backupDir": os.path.relpath(backup_dir, root).replace("\\", "/"),
        "files": backed_up,
        "addedFiles": added_files,
        "updatedCount": len(updated_files),
    }
    os.makedirs(backup_root, exist_ok=True)
    with open(backup_latest, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    return {
        "ok": True,
        "fromVersion": from_ver,
        "toVersion": to_ver,
        "updatedFiles": updated_files,
        "updatedCount": len(updated_files),
        "needRestart": serve_changed,
        "backup": get_backup_info(root),
    }


def get_backup_info(root: str = ROOT) -> dict:
    p = os.path.join(root, ".backup", "app-latest.json")
    if not os.path.isfile(p):
        return {"available": False}
    try:
        with open(p, encoding="utf-8") as f:
            m = json.load(f)
        bdir = os.path.join(root, (m.get("backupDir") or "").replace("/", os.sep))
        if not os.path.isdir(bdir):
            return {"available": False}
        return {
            "available": True,
            "fromVersion": m.get("fromVersion", ""),
            "toVersion": m.get("toVersion", ""),
            "backedUpAt": m.get("backedUpAt", ""),
            "fileCount": len(m.get("files") or []),
        }
    except Exception:  # noqa: BLE001
        return {"available": False}


def rollback_app(root: str = ROOT) -> dict:
    """从最近一次本体升级备份一键回滚。"""
    p = os.path.join(root, ".backup", "app-latest.json")
    if not os.path.isfile(p):
        return {"ok": False, "error": "没有可用的上一版本备份"}
    with open(p, encoding="utf-8") as f:
        m = json.load(f)
    bdir = os.path.join(root, (m.get("backupDir") or "").replace("/", os.sep))
    if not os.path.isdir(bdir):
        return {"ok": False, "error": "备份目录已不存在"}

    cur_ver = read_version(root)
    restored = 0
    serve_changed = False
    for rel in m.get("files") or []:
        if not is_allowed_app_file(rel):
            continue
        src = os.path.join(bdir, rel.replace("/", os.sep))
        dst = os.path.join(root, rel.replace("/", os.sep))
        if os.path.isfile(src):
            if rel == "scripts/serve.py":
                serve_changed = True
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(src, dst)
            restored += 1
    for rel in m.get("addedFiles") or []:
        if not is_allowed_app_file(rel):
            continue
        dst = os.path.join(root, rel.replace("/", os.sep))
        if os.path.isfile(dst):
            try:
                os.remove(dst)
            except OSError:
                pass
    new_ver = read_version(root)
    return {
        "ok": True,
        "fromVersion": cur_ver,
        "toVersion": new_ver,
        "restoredCount": restored,
        "needRestart": serve_changed,
    }


def main():
    info = check_update()
    print(json.dumps(info, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
