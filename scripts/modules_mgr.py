#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""StarRail MagicData 扩展模块管理器（检测、静态资源解析、GitHub/本地 ZIP 安装、卸载）。

模块搜索优先级（兼容便携模式与未来 StarRailHub 共享底库生态）：
  1. 环境变量 STARRAIL_MODULES_DIR（若设置）
  2. <ROOT>/modules/<id>/module.json（默认本地安装目录）
  3. %LOCALAPPDATA%/StarRailHub/modules/<id>/module.json（共享模块目录，仅读取）
"""
import fnmatch
import json
import os
import re
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile

ROOT = (os.path.dirname(os.path.abspath(sys.executable))
        if getattr(sys, "frozen", False)
        else os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

MOD_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,31}$")
MAX_ZIP_BYTES = 15 * 1024 * 1024  # 15 MB


def is_valid_id(mod_id: str) -> bool:
    return bool(isinstance(mod_id, str) and MOD_ID_RE.match(mod_id))


def read_registry(root: str = ROOT) -> list:
    p = os.path.join(root, "config", "modules.json")
    if not os.path.isfile(p):
        return []
    try:
        with open(p, encoding="utf-8") as f:
            data = json.load(f)
        mods = data.get("modules") if isinstance(data, dict) else None
        return [m for m in (mods or []) if isinstance(m, dict) and is_valid_id(m.get("id", ""))]
    except Exception:
        return []


def _module_dir_name(mod_id: str, root: str = ROOT) -> str:
    """获取模块的平级目录名（优先取 registry.dirName，其次取 repo 仓库名，兜底 mod_id）。"""
    for item in read_registry(root):
        if item.get("id") == mod_id:
            dn = str(item.get("dirName") or "").strip()
            if dn and "/" not in dn and "\\" not in dn and dn not in (".", ".."):
                return dn
            repo = str(item.get("repo") or "").strip()
            if "/" in repo:
                tail = repo.rsplit("/", 1)[-1].strip()
                if tail and tail not in (".", ".."):
                    return tail
    return mod_id


def _module_search_roots(root: str = ROOT) -> list:
    out = []
    env_dir = (os.environ.get("STARRAIL_MODULES_DIR") or "").strip()
    if env_dir:
        out.append(("env", os.path.abspath(env_dir)))
    parent = os.path.dirname(os.path.abspath(root))
    if parent and parent != os.path.abspath(root):
        out.append(("sibling", parent))
    out.append(("local", os.path.abspath(os.path.join(root, "modules"))))
    local_app = os.environ.get("LOCALAPPDATA") or ""
    if local_app:
        shared = os.path.abspath(os.path.join(local_app, "StarRailHub", "modules"))
        if shared not in [d for _, d in out]:
            out.append(("shared", shared))
    return out


def install_target_dir(mod_id: str, root: str = ROOT) -> str:
    """默认安装到与主程序平级的目录（如 ../StarRail-Calc/），便于未来统一工具箱平级管理。"""
    dir_name = _module_dir_name(mod_id, root)
    env_dir = (os.environ.get("STARRAIL_MODULES_DIR") or "").strip()
    if env_dir:
        return os.path.join(os.path.abspath(env_dir), dir_name)
    parent = os.path.dirname(os.path.abspath(root))
    if parent and parent != os.path.abspath(root):
        return os.path.join(parent, dir_name)
    return os.path.join(os.path.abspath(root), "modules", mod_id)


def _read_manifest(mod_dir: str):
    mf = os.path.join(mod_dir, "module.json")
    if not os.path.isfile(mf):
        return None
    try:
        with open(mf, encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            return None
        return data
    except Exception:
        return None


def _core_data_ready(root: str = ROOT) -> bool:
    return os.path.isfile(os.path.join(root, "web", "data.json"))


def _locate_installed(mod_id: str, root: str = ROOT):
    if not is_valid_id(mod_id):
        return None, None, ""
    dir_name = _module_dir_name(mod_id, root)
    names = [dir_name] if dir_name == mod_id else [dir_name, mod_id]
    for src_kind, base in _module_search_roots(root):
        for name in names:
            d = os.path.join(base, name)
            mf = _read_manifest(d)
            if mf is not None:
                mf_id = str(mf.get("id") or "").strip()
                if not mf_id or mf_id == mod_id:
                    return d, mf, src_kind
    return None, None, ""


def list_modules(root: str = ROOT) -> list:
    reg = read_registry(root)
    by_id = {}
    order = []
    core_ok = _core_data_ready(root)

    for item in reg:
        mid = item["id"]
        by_id[mid] = dict(item)
        order.append(mid)

    # 也发现未在 registry 中声明的本地/平级/共享模块（按 manifest.id 去重）
    for _src_kind, base in _module_search_roots(root):
        if not os.path.isdir(base):
            continue
        try:
            for name in sorted(os.listdir(base)):
                cand_dir = os.path.join(base, name)
                if os.path.normcase(os.path.abspath(cand_dir)) == os.path.normcase(os.path.abspath(root)):
                    continue
                mf = _read_manifest(cand_dir)
                if not mf:
                    continue
                mid = str(mf.get("id") or name).strip()
                if not is_valid_id(mid) or mid in by_id:
                    continue
                by_id[mid] = {
                    "id": mid,
                    "dirName": name,
                    "name": mf.get("name") or mid,
                    "repo": mf.get("repo") or "",
                    "description": mf.get("description") or "",
                    "type": mf.get("type") or "standalone-app",
                    "requires": mf.get("requires") or [],
                    "optional": mf.get("optional") or [],
                }
                order.append(mid)
        except OSError:
            pass

    result = []
    for mid in order:
        meta = by_id[mid]
        mod_dir, mf, src_kind = _locate_installed(mid, root)
        installed = mf is not None
        reqs = list(mf.get("requires") if installed and isinstance(mf.get("requires"), list) else (meta.get("requires") or []))
        deps = [{"id": r, "ready": (core_ok if r == "core-data" else True)} for r in reqs]
        entry = None
        if installed and isinstance(mf.get("entry"), dict):
            e = mf["entry"]
            entry = {
                "css": [str(x) for x in (e.get("css") or []) if isinstance(x, str)],
                "js": [str(x) for x in (e.get("js") or []) if isinstance(x, str)],
                "mount": str(e.get("mount") or ""),
            }
        result.append({
            "id": mid,
            "name": (mf.get("name") if installed and mf.get("name") else meta.get("name") or mid),
            "description": (mf.get("description") if installed and mf.get("description") else meta.get("description") or ""),
            "repo": (mf.get("repo") if installed and mf.get("repo") else meta.get("repo") or ""),
            "type": (mf.get("type") if installed and mf.get("type") else meta.get("type") or "web-module"),
            "requires": reqs,
            "optional": list(mf.get("optional") if installed and isinstance(mf.get("optional"), list) else (meta.get("optional") or [])),
            "dependencies": deps,
            "dependenciesReady": all(d["ready"] for d in deps),
            "installed": installed,
            "version": (str(mf.get("version") or "0.0.0") if installed else ""),
            "source": src_kind if installed else "",
            "dirName": _module_dir_name(mid, root),
            "entry": entry,
        })
    return result


def get_module(mod_id: str, root: str = ROOT):
    for m in list_modules(root):
        if m["id"] == mod_id:
            return m
    return None


def resolve_module_asset(mod_id: str, rel_path: str, root: str = ROOT):
    """安全解析已安装模块内的静态文件路径，防路径穿越。"""
    if not is_valid_id(mod_id):
        return None
    mod_dir, mf, _ = _locate_installed(mod_id, root)
    if not mod_dir or mf is None:
        return None
    rel = (rel_path or "").replace("\\", "/").lstrip("/")
    if not rel or ".." in rel.split("/"):
        return None
    base_abs = os.path.abspath(mod_dir)
    full = os.path.abspath(os.path.join(base_abs, rel))
    try:
        in_mod = os.path.commonpath([base_abs, full]) == base_abs
    except ValueError:
        in_mod = False
    if not in_mod or not os.path.isfile(full):
        return None
    return full


def _find_manifest_prefix(zf: zipfile.ZipFile):
    """在 zip 内查找 module.json，返回所在前缀目录（'' 或 'topdir/'）与解析后的 dict。"""
    candidates = []
    for info in zf.infolist():
        if info.is_dir():
            continue
        norm = info.filename.replace("\\", "/").lstrip("/")
        parts = [p for p in norm.split("/") if p]
        if not parts or ".." in parts:
            continue
        if parts[-1] == "module.json" and len(parts) <= 2:
            candidates.append((len(parts), "" if len(parts) == 1 else parts[0] + "/", info))
    if not candidates:
        return None, None
    candidates.sort(key=lambda x: x[0])
    _, prefix, info = candidates[0]
    try:
        mf = json.loads(zf.read(info).decode("utf-8"))
    except Exception:
        return None, None
    if not isinstance(mf, dict):
        return None, None
    return prefix, mf


def install_from_zip(mod_id: str, zip_path: str, root: str = ROOT) -> dict:
    """校验并解压模块 ZIP 到本地 modules/<mod_id>/（原子替换）。"""
    if not is_valid_id(mod_id):
        raise ValueError(f"非法模块 ID: {mod_id}")
    if not os.path.isfile(zip_path):
        raise FileNotFoundError("安装包不存在")
    if os.path.getsize(zip_path) > MAX_ZIP_BYTES:
        raise ValueError("模块安装包过大（上限 15 MB）")

    with zipfile.ZipFile(zip_path, "r") as zf:
        prefix, mf = _find_manifest_prefix(zf)
        if mf is None:
            raise ValueError("安装包缺少有效的 module.json")
        mf_id = str(mf.get("id") or "").strip()
        if mf_id and mf_id != mod_id:
            raise ValueError(f"模块 ID 不匹配：期望 {mod_id}，包内为 {mf_id}")
        entry = mf.get("entry")
        if not isinstance(entry, dict) or not (entry.get("js") or entry.get("css")):
            raise ValueError("module.json 缺少有效的 entry 定义")

        target = install_target_dir(mod_id, root)
        if os.path.isdir(os.path.join(target, ".git")):
            raise RuntimeError(f"检测到本地开发源码仓库（含 .git）：{target}，已阻止覆盖以防丢失代码，请改用 git pull 更新")
        os.makedirs(os.path.dirname(target), exist_ok=True)
        staging = target + f".staging-{int(time.time() * 1000)}"
        if os.path.exists(staging):
            shutil.rmtree(staging, ignore_errors=True)
        os.makedirs(staging, exist_ok=True)
        extracted = 0
        try:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                norm = info.filename.replace("\\", "/").lstrip("/")
                if prefix:
                    if not norm.startswith(prefix):
                        continue
                    rel = norm[len(prefix):]
                else:
                    rel = norm
                rel = rel.lstrip("/")
                parts = [p for p in rel.split("/") if p]
                if not parts or ".." in parts:
                    continue
                # 跳过 .git 等隐藏目录
                if any(p.startswith(".") for p in parts):
                    continue
                dest = os.path.abspath(os.path.join(staging, *parts))
                if os.path.commonpath([os.path.abspath(staging), dest]) != os.path.abspath(staging):
                    continue
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with zf.open(info, "r") as src, open(dest, "wb") as dst:
                    shutil.copyfileobj(src, dst)
                extracted += 1

            # 校验声明的入口文件均存在
            for k in ("js", "css"):
                for frel in (entry.get(k) or []):
                    if not os.path.isfile(os.path.join(staging, frel)):
                        raise ValueError(f"安装包缺少入口文件：{frel}")

            backup = target + ".bak"
            if os.path.exists(backup):
                shutil.rmtree(backup, ignore_errors=True)
            if os.path.exists(target):
                os.replace(target, backup)
            try:
                os.replace(staging, target)
            except Exception:
                if os.path.exists(backup) and not os.path.exists(target):
                    os.replace(backup, target)
                raise
            finally:
                if os.path.exists(backup):
                    shutil.rmtree(backup, ignore_errors=True)
        except Exception:
            if os.path.exists(staging):
                shutil.rmtree(staging, ignore_errors=True)
            raise

    return {
        "ok": True,
        "id": mod_id,
        "version": str(mf.get("version") or "0.0.0"),
        "name": str(mf.get("name") or mod_id),
        "files": extracted,
        "installedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
    }


def _pick_release_zip(rel: dict, pattern: str = ""):
    assets = rel.get("assets") or []
    if pattern:
        for a in assets:
            nm = a.get("name") or ""
            if fnmatch.fnmatch(nm.lower(), pattern.lower()):
                return a.get("browser_download_url") or "", nm, int(a.get("size") or 0)
    for a in assets:
        nm = a.get("name") or ""
        if nm.lower().endswith(".zip"):
            return a.get("browser_download_url") or "", nm, int(a.get("size") or 0)
    zipball = rel.get("zipball_url") or ""
    if zipball:
        tag = rel.get("tag_name") or "latest"
        return zipball, f"source-{tag}.zip", 0
    return "", "", 0


def install_from_github(mod_id: str, root: str = ROOT, progress_cb=None, timeout: int = 20) -> dict:
    """从 GitHub Release 下载模块包并安装（支持多源镜像回退）。"""
    def emit(**kw):
        if progress_cb:
            try:
                progress_cb(**kw)
            except Exception:
                pass

    reg_item = next((m for m in read_registry(root) if m["id"] == mod_id), None)
    if not reg_item:
        raise ValueError(f"未在注册表中找到模块：{mod_id}")
    repo = (reg_item.get("repo") or "").strip().strip("/")
    if not repo or "/" not in repo:
        raise ValueError(f"模块 {mod_id} 未配置 GitHub 仓库")

    emit(stage="check", stageLabel=f"查询 {repo} 最新版本…", dlDone=0, dlTotal=0)
    api_url = f"https://api.github.com/repos/{repo}/releases?per_page=3"
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "StarRailMagicData-Modules/1.0"}
    req = urllib.request.Request(api_url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            releases = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            raise RuntimeError(f"仓库 {repo} 尚未发布 Release 或不存在（HTTP 404）")
        raise RuntimeError(f"GitHub API 请求失败（HTTP {e.code}）")
    except Exception as e:
        raise RuntimeError(f"无法连接 GitHub 查询模块版本：{e}")

    releases = [r for r in (releases or []) if not r.get("draft")]
    if not releases:
        raise RuntimeError(f"仓库 {repo} 暂无可用的正式 Release")

    rel = releases[0]
    raw_url, asset_name, expected_size = _pick_release_zip(rel, reg_item.get("assetPattern") or "")
    if not raw_url:
        raise RuntimeError("Release 中未找到可用的 .zip 模块包")

    mirrors = reg_item.get("mirrors") or ["https://ghfast.top/", "https://ghproxy.net/", ""]
    urls = []
    for m in mirrors:
        if m and raw_url.startswith("https://github.com/"):
            urls.append(m.rstrip("/") + "/" + raw_url)
        elif not m:
            urls.append(raw_url)
    if raw_url not in urls:
        urls.append(raw_url)

    fd, tmp_zip = tempfile.mkstemp(prefix=f"sr-mod-{mod_id}-", suffix=".zip")
    os.close(fd)
    last_err = None
    try:
        downloaded = False
        for u in urls:
            emit(stage="download", stageLabel=f"正在下载 {asset_name}…", dlDone=0, dlTotal=expected_size)
            try:
                dreq = urllib.request.Request(u, headers={"User-Agent": "StarRailMagicData-Modules/1.0"})
                with urllib.request.urlopen(dreq, timeout=max(timeout, 30)) as resp, open(tmp_zip, "wb") as out:
                    total = int(resp.headers.get("Content-Length") or expected_size or 0)
                    done = 0
                    while True:
                        chunk = resp.read(65536)
                        if not chunk:
                            break
                        out.write(chunk)
                        done += len(chunk)
                        if done > MAX_ZIP_BYTES:
                            raise ValueError("下载体积超出限制")
                        emit(stage="download", stageLabel=f"正在下载 {asset_name}…", dlDone=done, dlTotal=total)
                downloaded = True
                break
            except Exception as e:
                last_err = e
                continue
        if not downloaded:
            raise RuntimeError(f"所有下载源均失败：{last_err}")

        emit(stage="extract", stageLabel="校验并安装模块…")
        res = install_from_zip(mod_id, tmp_zip, root=root)
        res["asset"] = asset_name
        res["tag"] = rel.get("tag_name") or ""
        emit(stage="done", stageLabel="安装完成", result=res)
        return res
    finally:
        try:
            if os.path.exists(tmp_zip):
                os.remove(tmp_zip)
        except OSError:
            pass


def uninstall_module(mod_id: str, root: str = ROOT) -> dict:
    if not is_valid_id(mod_id):
        raise ValueError(f"非法模块 ID: {mod_id}")
    target = install_target_dir(mod_id, root)
    if os.path.isdir(os.path.join(target, ".git")):
        raise RuntimeError(f"检测到开发源码仓库（含 .git）：{target}，已阻止卸载以防误删")
    removed = False
    if os.path.isdir(target):
        shutil.rmtree(target)
        removed = True
    # 兼容清理旧版 <ROOT>/modules/<mod_id>
    legacy = os.path.join(os.path.abspath(root), "modules", mod_id)
    if os.path.normcase(os.path.abspath(legacy)) != os.path.normcase(os.path.abspath(target)) and os.path.isdir(legacy):
        try:
            shutil.rmtree(legacy)
            removed = True
        except OSError:
            pass
    return {"ok": True, "id": mod_id, "removed": removed}


def _find_pythonw():
    if os.name == "nt":
        for name in ("pythonw", "python"):
            p = shutil.which(name)
            if p:
                return p
        local_app = os.environ.get("LOCALAPPDATA") or ""
        if local_app:
            import glob
            for pat in ("Python3*\\pythonw.exe", "Python3*\\python.exe"):
                hits = sorted(glob.glob(os.path.join(local_app, "Programs", "Python", pat)), reverse=True)
                if hits:
                    return hits[0]
    return shutil.which("python3") or shutil.which("python") or sys.executable


def launch_module(mod_id: str, payload: dict | None = None, root: str = ROOT) -> dict:
    """启动独立模块程序；若已在运行则直接通过 /api/push 传送数据并前置窗口。"""
    import subprocess
    if not is_valid_id(mod_id):
        raise ValueError(f"非法模块 ID: {mod_id}")
    mod_dir, mf, _ = _locate_installed(mod_id, root)
    if not mod_dir or mf is None:
        raise FileNotFoundError(f"模块 {mod_id} 尚未安装")

    data = {k: str(v) for k, v in (payload or {}).items() if k in ("char", "lc", "relic") and v}
    base_port = int(mf.get("port") or 8732)
    expected_server = str(mf.get("launcher") or "calc_app.py")
    # 1. 先探测独立进程是否已在线
    for p in range(base_port, base_port + 5):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{p}/api/status", timeout=0.6) as r:
                info = json.loads(r.read().decode("utf-8"))
            if info.get("server") != expected_server:
                continue
            req = urllib.request.Request(
                f"http://127.0.0.1:{p}/api/push",
                data=json.dumps(data, ensure_ascii=False).encode("utf-8"),
                method="POST",
                headers={
                    "Content-Type": "application/json",
                    "Origin": f"http://127.0.0.1:{p}",
                    "X-SR-Request": "1",
                },
            )
            with urllib.request.urlopen(req, timeout=1.5) as pr:
                if pr.status == 200:
                    return {"ok": True, "id": mod_id, "mode": "pushed", "port": p}
        except Exception:
            continue

    # 2. 启动独立程序（优先 EXE，其次 launcher Python 脚本）
    exe_name = str(mf.get("exe") or "")
    launcher_name = str(mf.get("launcher") or "")
    exe_cands = []
    if exe_name:
        exe_cands.append(os.path.join(mod_dir, exe_name))
        exe_cands.append(os.path.join(root, exe_name))
    cmd = None
    for cand in exe_cands:
        if os.path.isfile(cand):
            cmd = [cand]
            break
    if cmd is None and launcher_name:
        script_path = os.path.join(mod_dir, launcher_name)
        if os.path.isfile(script_path):
            py = sys.executable if (not getattr(sys, "frozen", False)) else _find_pythonw()
            if os.name == "nt" and py.lower().endswith("python.exe"):
                pyw = py[:-10] + "pythonw.exe"
                if os.path.isfile(pyw):
                    py = pyw
            cmd = [py, script_path]
    if not cmd:
        raise FileNotFoundError(f"模块 {mod_id} 缺少独立启动入口（请更新到最新版）")

    web_dir = os.path.join(root, "web")
    if os.path.isdir(web_dir):
        cmd.extend(["--data-dir", web_dir])
    for k, v in data.items():
        cmd.extend([f"--{k}", v])

    kw = {"cwd": mod_dir}
    if os.name == "nt":
        kw["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    subprocess.Popen(cmd, **kw)
    return {"ok": True, "id": mod_id, "mode": "launched"}
