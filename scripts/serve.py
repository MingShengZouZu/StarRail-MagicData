#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""本机预览 + 更新服务。

做两件事：
  1. 把 web/ 当静态站点提供（默认 http://127.0.0.1:8731）
  2. 暴露 /api/status、/api/update：更新按钮走它
     （按钮 → 本服务 → scripts/update.py，真正执行命令行脚本的就是它）

安全约束：
  - 只监听 127.0.0.1，不对外网开放
  - POST 必须带 X-SR-Request: 1，且 Origin 必须是本机来源，防止其他网页 CSRF

用法:
    python scripts/serve.py            # 默认 8731
    python scripts/serve.py 9000       # 指定端口
"""
import errno
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

def _safe_stdout():
    """Windows 旧控制台/重定向时避免中文 print 抛 UnicodeEncodeError。"""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


ROOT = (os.path.dirname(os.path.abspath(sys.executable))
        if getattr(sys, "frozen", False)
        else os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WEB = os.path.join(ROOT, "web")
UPDATE = os.path.join(ROOT, "scripts", "update.py")
MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
        ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
        ".ico": "image/x-icon", ".webp": "image/webp"}

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
PORT = int(ARGS[0]) if ARGS else 8731
NO_BROWSER = "--no-browser" in sys.argv or os.environ.get("SR_NO_BROWSER") == "1"
READONLY = "--readonly" in sys.argv or os.environ.get("SR_READONLY") == "1"
CAN_UPDATE = (not READONLY) and os.path.isfile(UPDATE)
def _allowed_origins():
    return {
        "http://127.0.0.1:%d" % SERVER_PORT,
        "http://localhost:%d" % SERVER_PORT,
        "http://127.0.0.1:8730",
        "http://localhost:8730",
    }


def _allowed_hosts():
    return {
        "127.0.0.1:%d" % SERVER_PORT,
        "localhost:%d" % SERVER_PORT,
        "127.0.0.1",
        "localhost",
    }


_NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _get_listening_tcp_ports():
    """Windows 下通过 iphlpapi.GetTcpTable 毫秒级获取本机 LISTEN 端口集合（CONTRACT §4.3）。"""
    if os.name != "nt":
        return None
    try:
        import ctypes
        import struct
        iphlpapi = ctypes.windll.iphlpapi
        size = ctypes.c_ulong(0)
        ERROR_INSUFFICIENT_BUFFER = 122
        rc = iphlpapi.GetTcpTable(None, ctypes.byref(size), False)
        if rc not in (0, ERROR_INSUFFICIENT_BUFFER) or size.value <= 0:
            return None
        buf = ctypes.create_string_buffer(size.value)
        rc = iphlpapi.GetTcpTable(buf, ctypes.byref(size), False)
        if rc != 0:
            return None
        raw = buf.raw
        num = struct.unpack_from("<I", raw, 0)[0]
        ports = set()
        MIB_TCP_STATE_LISTEN = 2
        offset = 4
        for _ in range(num):
            if offset + 20 > len(raw):
                break
            state, _local_addr, local_port_net = struct.unpack_from("<III", raw, offset)
            if state == MIB_TCP_STATE_LISTEN:
                port_host = socket.ntohs(local_port_net & 0xFFFF)
                ports.add(port_host)
            offset += 20
        return ports
    except Exception:
        return None


SERVER_PORT = PORT
SERVER_HTTPD = [None]
RESTART_HOOK = [None]
UPDATE_LOCK = threading.Lock()   # 同一时间只允许一次更新
STATE_LOCK = threading.Lock()
APP_LOCK = threading.Lock()
APP_STATE_LOCK = threading.Lock()
APP_CANCEL_EVENT = threading.Event()
CORE_LOCK = threading.Lock()
CORE_STATE_LOCK = threading.Lock()
CORE_CANCEL_EVENT = threading.Event()
INVENTORY_LOCK = threading.Lock()
INVENTORY_PATH = os.path.join(ROOT, "data", "inventory.json")
INVENTORY_REV = [0]
CORE_STATE = {
    "running": False,
    "stage": "",
    "stageLabel": "",
    "percent": 0.0,
    "downloadedBytes": 0,
    "totalBytes": 0,
    "speedBps": 0.0,
    "mirror": "",
    "done": False,
    "cancelled": False,
    "result": None,
    "error": None,
}
APP_STATE = {
    "running": False,
    "stage": "",
    "stageLabel": "",
    "percent": 0.0,
    "downloadedBytes": 0,
    "totalBytes": 0,
    "speedBps": 0.0,
    "mirror": "",
    "done": False,
    "cancelled": False,
    "mirrorOffset": 0,
    "dlDone": 0,
    "dlTotal": 0,
    "filesDone": 0,
    "filesTotal": 0,
    "result": None,
    "error": None,
}


def _load_self_update():
    scripts_dir = os.path.join(ROOT, "scripts")
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    import self_update  # noqa: PLC0415
    return self_update


def _load_core_sync():
    scripts_dir = os.path.join(ROOT, "scripts")
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    import core_sync  # noqa: PLC0415
    return core_sync


def _set_core_state(**kw):
    with CORE_STATE_LOCK:
        CORE_STATE.update(kw)


def _run_core_sync_worker(mirror_offset=0):
    cs = _load_core_sync()
    hub = _load_hub()
    su = _load_self_update()
    CORE_CANCEL_EVENT.clear()
    try:
        _set_core_state(
            running=True, stage="connecting", stageLabel="正在连接 StarRailCore 镜像…",
            percent=None, downloadedBytes=0, totalBytes=0, speedBps=0.0,
            mirror="", done=False, cancelled=False, result=None, error=None,
        )
        dr = hub.get_data_root()
        if not dr:
            raise RuntimeError("尚未配置共享数据目录 <dataRoot>，请先点击「切换目录…」选择目录")
        hub.ensure_layout(dr)
        data_dir = hub.get_core_data_dir(dr) or os.path.join(dr, "data")
        requires = ["core-meta", "icons-common", "art-hd"]
        mod_path = os.path.join(ROOT, "module.json")
        if os.path.isfile(mod_path):
            try:
                with open(mod_path, encoding="utf-8") as f:
                    req = json.load(f).get("requires")
                if isinstance(req, list) and req:
                    requires = [str(x) for x in req]
            except Exception:
                pass
        cfg = su.read_config()

        def _on_ev(stage, stage_label="", mirror="", percent=None, downloaded=0, total=0, speed_bps=0.0):
            _set_core_state(
                stage=stage,
                stageLabel=stage_label,
                mirror=mirror,
                percent=percent,
                downloadedBytes=int(downloaded or 0),
                totalBytes=int(total or 0),
                speedBps=round(float(speed_bps or 0.0), 1),
            )

        res = cs.sync_core_packs(
            data_dir=data_dir,
            requires=requires,
            app_version=su.read_version(),
            mirrors=cfg.get("mirrors"),
            mirror_offset=int(mirror_offset or 0),
            cancel_event=CORE_CANCEL_EVENT,
            on_event=_on_ev,
        )
        _set_core_state(
            running=False, stage="done", stageLabel="StarRailCore 底库同步完成",
            percent=100.0, speedBps=0.0, mirror=res.get("mirror", ""),
            done=True, cancelled=False, error=None, result=res,
        )
    except cs.SyncCancelledError as e:
        _set_core_state(
            running=False, stage="error", stageLabel="已取消底库同步",
            speedBps=0.0, done=True, cancelled=True, error=str(e),
            result={"ok": False, "cancelled": True, "error": str(e)},
        )
    except Exception as e:  # noqa: BLE001
        _set_core_state(
            running=False, stage="error", stageLabel="底库同步失败",
            speedBps=0.0, done=True, cancelled=False, error=str(e),
            result={"ok": False, "error": str(e)},
        )
    finally:
        CORE_CANCEL_EVENT.clear()
        CORE_LOCK.release()


def _load_hub():
    if ROOT not in sys.path:
        sys.path.insert(0, ROOT)
    from starrail_data import hub  # noqa: PLC0415
    return hub


CORE_DATA_FILES = frozenset({"data.json", "data.js", "trace-data.js", "srdata.js", "manifest.json"})
CORE_DATA_PREFIXES = ("assets/icon/", "assets/image/", "assets/bg/")


def _is_core_rel(rel: str) -> bool:
    norm = rel.replace("\\", "/").lstrip("/")
    return norm in CORE_DATA_FILES or norm.startswith(CORE_DATA_PREFIXES)


def _resolve_core_file(rel: str) -> str:
    """在 StarRailCore 数据目录（<dataRoot>/data）中安全查找目标文件，未命中返回空串。"""
    if not _is_core_rel(rel):
        return ""
    try:
        core_dir = _load_hub().get_core_data_dir()
    except Exception:
        return ""
    if not core_dir:
        return ""
    core_abs = os.path.abspath(core_dir)
    cand = os.path.abspath(os.path.join(core_abs, rel))
    try:
        if os.path.commonpath([core_abs, cand]) != core_abs:
            return ""
    except ValueError:
        return ""
    return cand if os.path.isfile(cand) else ""


def _resolve_data_json_path() -> str:
    ext = _resolve_core_file("data.json")
    if ext:
        return ext
    local = os.path.join(WEB, "data.json")
    return local if os.path.isfile(local) else ""


def _apply_hub_paths():
    """根据 StarRailHub bootstrap.json 同步共享库存路径与共享 data.json。"""
    global INVENTORY_PATH
    try:
        hub = _load_hub()
        dr = hub.get_data_root()
        if not dr:
            return ""
        hub.ensure_layout(dr)
        legacy_inv = os.path.join(ROOT, "data", "inventory.json")
        hub.migrate_legacy_inventory(legacy_inv, dr)
        INVENTORY_PATH = hub.inventory_path(dr)
        return dr
    except Exception:
        return ""


def _set_app_state(**kw):
    with APP_STATE_LOCK:
        APP_STATE.update(kw)


def _run_app_update_worker(repo=None, mirror_offset=0):
    su = _load_self_update()
    tmp_zip = None
    APP_CANCEL_EVENT.clear()
    try:
        _set_app_state(
            running=True, stage="connecting", stageLabel="正在检查最新版本…",
            percent=0.0, downloadedBytes=0, totalBytes=0, speedBps=0.0,
            mirror="", done=False, cancelled=False, mirrorOffset=int(mirror_offset or 0),
            dlDone=0, dlTotal=0, filesDone=0, filesTotal=0, result=None, error=None,
        )
        info = su.check_update(repo=repo)
        if APP_CANCEL_EVENT.is_set():
            raise su.DownloadCancelledError("用户已取消升级")
        if not info.get("ok"):
            raise RuntimeError(info.get("error") or "检查版本失败")
        if not info.get("configured"):
            raise RuntimeError(info.get("message") or "尚未绑定 GitHub 仓库")
        if not info.get("hasUpdate"):
            _set_app_state(
                running=False, stage="done", stageLabel="当前已是最新版本",
                percent=100.0, speedBps=0.0, done=True, error=None,
                result={"ok": True, "alreadyLatest": True, "current": info.get("current")},
            )
            return
        dl_url = info.get("downloadUrl")
        if not dl_url:
            raise RuntimeError("该 Release 没有可用的下载包")
        cfg = su.read_config()
        asset_name = info.get("assetName") or info.get("tag") or "app-patch.zip"

        def _on_dl_event(stage, mirror, downloaded, total, speed_bps):
            if stage == "connecting":
                _set_app_state(
                    stage="connecting",
                    stageLabel=f"正在连接镜像 {mirror}…",
                    percent=None,
                    downloadedBytes=0,
                    totalBytes=0,
                    speedBps=0.0,
                    mirror=mirror,
                    dlDone=0,
                    dlTotal=0,
                )
            elif stage == "downloading":
                pct = round((downloaded / total) * 100.0, 1) if total > 0 else None
                _set_app_state(
                    stage="downloading",
                    stageLabel=f"正在下载 {asset_name}",
                    percent=pct,
                    downloadedBytes=downloaded,
                    totalBytes=total,
                    speedBps=round(speed_bps, 1),
                    mirror=mirror,
                    dlDone=downloaded,
                    dlTotal=total,
                )
            elif stage == "verifying":
                _set_app_state(
                    stage="verifying",
                    stageLabel=f"正在校验 {asset_name} 完整性…",
                    percent=100.0,
                    downloadedBytes=downloaded,
                    totalBytes=total,
                    speedBps=0.0,
                    mirror=mirror,
                    dlDone=downloaded,
                    dlTotal=total,
                )

        tmp_zip = su.download_release_zip(
            dl_url,
            mirrors=cfg.get("mirrors"),
            cancel_event=APP_CANCEL_EVENT,
            on_event=_on_dl_event,
            mirror_offset=int(mirror_offset or 0),
        )
        _set_app_state(stage="extracting", stageLabel="正在备份旧版本并解压写入…", percent=0.0, speedBps=0.0)
        res = su.apply_zip(
            tmp_zip,
            on_progress=lambda done, total, rel: _set_app_state(
                stage="extracting",
                filesDone=done,
                filesTotal=total,
                percent=round((done / total) * 100.0, 1) if total > 0 else 50.0,
                stageLabel=f"正在解压落盘 ({done}/{total}) · {rel}",
            ),
        )
        _set_app_state(
            running=False, stage="done", stageLabel="本体升级完成",
            percent=100.0, speedBps=0.0, done=True, error=None, result=res,
        )
    except su.DownloadCancelledError as e:
        _set_app_state(
            running=False, stage="error", stageLabel="已取消升级",
            speedBps=0.0, done=True, cancelled=True, error=str(e),
            result={"ok": False, "cancelled": True, "error": str(e)},
        )
    except Exception as e:  # noqa: BLE001
        _set_app_state(
            running=False, stage="error", stageLabel="升级失败",
            speedBps=0.0, done=True, cancelled=False, error=str(e),
            result={"ok": False, "error": str(e)},
        )
    finally:
        APP_CANCEL_EVENT.clear()
        if tmp_zip and os.path.isfile(tmp_zip):
            try:
                os.remove(tmp_zip)
            except OSError:
                pass
        APP_LOCK.release()


def _schedule_restart():
    def _do():
        time.sleep(0.35)
        hook = RESTART_HOOK[0]
        if callable(hook):
            try:
                hook(SERVER_PORT)
                return
            except Exception:
                pass
        cmd = [sys.executable, os.path.abspath(__file__), str(SERVER_PORT), "--no-browser"]
        if READONLY:
            cmd.append("--readonly")
        try:
            kwargs = {"cwd": ROOT}
            if os.name == "nt":
                kwargs["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
            subprocess.Popen(cmd, **kwargs)
        except Exception:
            pass
        srv = SERVER_HTTPD[0]
        if srv is not None:
            try:
                srv.shutdown()
            except Exception:
                pass
    threading.Thread(target=_do, daemon=True).start()
ACTIVE_PROC = [None]
CANCELLED = [False]
UPDATE_STATE = {
    "running": False,
    "mode": "",
    "stage": 0,
    "totalStages": 3,
    "stageLabel": "",
    "startedAt": 0.0,
    "subDone": 0,
    "subTotal": 0,
    "subLabel": "",
    "cancelled": False,
    "lines": [],
}


def _set_progress(**kw):
    with STATE_LOCK:
        UPDATE_STATE.update(kw)


def _kill_proc_tree(p):
    if not p:
        return
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(p.pid)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
        else:
            p.terminate()
    except Exception:
        try:
            p.kill()
        except Exception:
            pass


def _append_line(line):
    with STATE_LOCK:
        if "== 1/3" in line:
            UPDATE_STATE["stage"] = 1
            UPDATE_STATE["stageLabel"] = "1/3 重建数据"
            UPDATE_STATE["subDone"] = 0
            UPDATE_STATE["subTotal"] = 0
            UPDATE_STATE["subLabel"] = ""
        elif "== 2/3" in line:
            UPDATE_STATE["stage"] = 2
            UPDATE_STATE["stageLabel"] = "2/3 数据自检"
            UPDATE_STATE["subDone"] = 0
            UPDATE_STATE["subTotal"] = 0
            UPDATE_STATE["subLabel"] = ""
        elif "== 3/3" in line:
            UPDATE_STATE["stage"] = 3
            UPDATE_STATE["stageLabel"] = "3/3 写入日志"
            UPDATE_STATE["subDone"] = 0
            UPDATE_STATE["subTotal"] = 0
            UPDATE_STATE["subLabel"] = ""
        elif "== 1/1" in line:
            UPDATE_STATE["stage"] = 1
            UPDATE_STATE["stageLabel"] = "1/1 重建行迹图"
        elif "== 只读检查" in line:
            UPDATE_STATE["stage"] = 1
            UPDATE_STATE["stageLabel"] = "核对官方目录"
        elif "同步维基遗器" in line:
            UPDATE_STATE["stageLabel"] = "1/3 同步遗器维基"
        m_todo = re.search(r"待下\s+(\d+)", line)
        if m_todo:
            tot = int(m_todo.group(1))
            if tot > 0:
                UPDATE_STATE["subDone"] = 0
                UPDATE_STATE["subTotal"] = tot
                UPDATE_STATE["subLabel"] = "下载素材"
        m_ico = re.search(r"图标\s+(\d+)/(\d+)", line)
        if m_ico:
            UPDATE_STATE["subDone"] = int(m_ico.group(1))
            UPDATE_STATE["subTotal"] = int(m_ico.group(2))
            UPDATE_STATE["subLabel"] = "下载素材"
        UPDATE_STATE["lines"].append(line)
        if len(UPDATE_STATE["lines"]) > 120:
            UPDATE_STATE["lines"] = UPDATE_STATE["lines"][-120:]


def _get_progress():
    with STATE_LOCK:
        st = dict(UPDATE_STATE)
        st["lines"] = list(UPDATE_STATE["lines"][-80:])
    if st["running"] and st["startedAt"]:
        st["elapsed"] = round(time.time() - st["startedAt"], 1)
    else:
        st["elapsed"] = 0.0
    return st


class Srv(ThreadingHTTPServer):
    """单实例 + 端口独占：占用时直接失败，不抢别人的端口。"""
    daemon_threads = True
    allow_reuse_address = False

    def server_bind(self):
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def _is_our_server(port=None):
    target = PORT if port is None else port
    listening = _get_listening_tcp_ports()
    if listening is not None and target not in listening:
        return False
    try:
        with _NO_PROXY_OPENER.open("http://127.0.0.1:%d/api/status" % target, timeout=1.5) as r:
            return json.loads(r.read().decode("utf-8")).get("server") == "serve.py"
    except Exception:
        return False


def _open_browser(port=None):
    if NO_BROWSER:
        return
    target = SERVER_PORT if port is None else port
    try:
        webbrowser.open("http://127.0.0.1:%d/" % target)
    except Exception:
        pass


def run_update(extra, timeout, mode="full"):
    py_exe = sys.executable
    if getattr(sys, "frozen", False):
        py_exe = shutil.which("python") or shutil.which("python3") or "python"
    cmd = [py_exe, "-u", UPDATE] + extra + ["--json"]
    t0 = time.time()
    total = 1 if mode in ("check", "trace") else 3
    init_label = {"check": "核对官方目录", "trace": "1/1 重建行迹图"}.get(mode, "1/3 重建数据")
    CANCELLED[0] = False
    _set_progress(running=True, mode=mode, stage=1, totalStages=total,
                  stageLabel=init_label, startedAt=t0,
                  subDone=0, subTotal=0, subLabel="", cancelled=False, lines=[])
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
    popen_kw = dict(cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                    text=True, env=env, encoding="utf-8", errors="replace", bufsize=1)
    if os.name == "nt" and getattr(sys, "frozen", False):
        popen_kw["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    p = subprocess.Popen(cmd, **popen_kw)
    with STATE_LOCK:
        ACTIVE_PROC[0] = p
    timed_out = [False]

    def _kill():
        timed_out[0] = True
        _kill_proc_tree(p)

    timer = threading.Timer(timeout, _kill)
    timer.start()
    raw_lines = []
    data = None
    try:
        for raw in p.stdout:
            line = raw.rstrip("\r\n")
            if line.startswith("__JSON__"):
                try:
                    data = json.loads(line[len("__JSON__"):])
                except Exception:
                    data = None
            else:
                raw_lines.append(line)
                _append_line(line)
        p.wait()
    finally:
        timer.cancel()
        with STATE_LOCK:
            ACTIVE_PROC[0] = None
        _set_progress(running=False, subDone=0, subTotal=0, subLabel="", cancelled=CANCELLED[0])
    if CANCELLED[0]:
        return {"code": -1, "cancelled": True, "seconds": round(time.time() - t0, 1),
                "result": {"ok": False, "cancelled": True},
                "output": "\n".join(raw_lines[-60:] + ["\n[已中止] 已由用户手动终止更新进程。"])[-8000:]}
    if timed_out[0]:
        raise subprocess.TimeoutExpired(cmd, timeout)
    tail = "\n".join(raw_lines[-80:])
    return {"code": p.returncode, "seconds": round(time.time() - t0, 1),
            "result": data, "output": tail[-8000:]}


def _num(v, default=0):
    try:
        n = float(v)
        if n < 0 or n != n:
            return default
        return int(n) if n.is_integer() else round(n, 4)
    except Exception:
        return default


def _load_inventory_unlocked():
    if not os.path.isfile(INVENTORY_PATH):
        return {
            "ok": True,
            "exists": False,
            "schema": "starrail-magicdata-inventory-v1",
            "source": "",
            "updatedAt": "",
            "receivedAt": "",
            "count": 0,
            "items": {},
            "stamina": None,
            "rev": INVENTORY_REV[0],
        }
    try:
        with open(INVENTORY_PATH, encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            raise ValueError("invalid inventory json")
        rev = max(INVENTORY_REV[0], int(data.get("rev") or 1))
        INVENTORY_REV[0] = rev
        items_map = data.get("items") if isinstance(data.get("items"), dict) else {}
        return {
            "ok": True,
            "exists": True,
            "schema": data.get("schema") or "starrail-magicdata-inventory-v1",
            "source": data.get("source") or "",
            "updatedAt": data.get("updatedAt") or "",
            "receivedAt": data.get("receivedAt") or "",
            "count": len(items_map),
            "items": items_map,
            "stamina": data.get("stamina") if isinstance(data.get("stamina"), dict) else None,
            "rev": rev,
        }
    except Exception:
        return {
            "ok": True,
            "exists": False,
            "schema": "starrail-magicdata-inventory-v1",
            "source": "",
            "updatedAt": "",
            "receivedAt": "",
            "count": 0,
            "items": {},
            "stamina": None,
            "rev": INVENTORY_REV[0],
        }


def _save_inventory(body):
    if not isinstance(body, dict):
        return None, "invalid json object"
    raw_items = body.get("items")
    raw_stamina = body.get("stamina")
    if raw_items is not None and not isinstance(raw_items, dict):
        return None, "items must be an object"
    if raw_stamina is not None and not isinstance(raw_stamina, dict):
        return None, "stamina must be an object"
    if raw_items is None and raw_stamina is None:
        return None, "missing items or stamina"

    with INVENTORY_LOCK:
        # 前向无损合并：读取旧 JSON 全部未知顶层字段与子字段（CONTRACT §4.1）
        raw_existing = {}
        if os.path.isfile(INVENTORY_PATH):
            try:
                with open(INVENTORY_PATH, encoding="utf-8") as f:
                    loaded = json.load(f)
                if isinstance(loaded, dict):
                    raw_existing = loaded
            except Exception:
                raw_existing = {}
        prev = _load_inventory_unlocked()
        if raw_items is not None:
            clean_items = {}
            for k, v in raw_items.items():
                ks = str(k).strip()
                if not ks:
                    continue
                clean_items[ks] = _num(v, 0)
        else:
            clean_items = dict(prev.get("items") or {})

        if raw_stamina is not None:
            prev_stamina = raw_existing.get("stamina") if isinstance(raw_existing.get("stamina"), dict) else {}
            stamina_obj = dict(prev_stamina)
            stamina_obj.update(raw_stamina)
            power_raw = raw_stamina.get("power") if "power" in raw_stamina else raw_stamina.get("current", stamina_obj.get("power", 0))
            max_raw = raw_stamina.get("powerMax") if "powerMax" in raw_stamina else raw_stamina.get("max", stamina_obj.get("powerMax", 300))
            res_raw = raw_stamina.get("reservedPower") if "reservedPower" in raw_stamina else raw_stamina.get("reserve", stamina_obj.get("reservedPower", 0))
            power = _num(power_raw, 0)
            power_max = _num(max_raw, 300) or 300
            reserved = _num(res_raw, 0)
            fuel = _num(raw_stamina.get("fuel", stamina_obj.get("fuel", 0)), 0)
            fuel_val = _num(raw_stamina.get("fuelPowerValue", stamina_obj.get("fuelPowerValue", 60)), 60) or 60
            total_avail = _num(raw_stamina.get("totalAvailablePower"), power + reserved + fuel * fuel_val)
            stamina_obj.update({
                "power": power,
                "powerMax": power_max,
                "reservedPower": reserved,
                "fuel": fuel,
                "fuelPowerValue": fuel_val,
                "totalAvailablePower": total_avail,
                "stellarJade": _num(raw_stamina.get("stellarJade", stamina_obj.get("stellarJade", 0)), 0),
            })
        else:
            stamina_obj = raw_existing.get("stamina") if isinstance(raw_existing.get("stamina"), dict) else prev.get("stamina")

        rev = max(INVENTORY_REV[0], int(prev.get("rev") or 0)) + 1
        INVENTORY_REV[0] = rev
        now_iso = time.strftime("%Y-%m-%dT%H:%M:%S")
        record = dict(raw_existing)
        record.update({
            "schema": str(body.get("schema") or raw_existing.get("schema") or "starrail-inventory-v1"),
            "source": str(body.get("source") or prev.get("source") or ""),
            "updatedAt": str(body.get("updatedAt") or now_iso),
            "receivedAt": now_iso,
            "count": len(clean_items),
            "items": clean_items,
            "stamina": stamina_obj,
            "rev": rev,
        })
        os.makedirs(os.path.dirname(INVENTORY_PATH), exist_ok=True)
        tmp_path = INVENTORY_PATH + ".tmp"
        with open(tmp_path, "w", encoding="utf-8", newline="\n") as f:
            json.dump(record, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, INVENTORY_PATH)
        return {
            "ok": True,
            "exists": True,
            "count": record["count"],
            "updatedAt": record["updatedAt"],
            "receivedAt": record["receivedAt"],
            "hasStamina": record["stamina"] is not None,
            "rev": rev,
        }, None


def _clear_inventory():
    with INVENTORY_LOCK:
        prev = _load_inventory_unlocked()
        if os.path.isfile(INVENTORY_PATH):
            try:
                os.remove(INVENTORY_PATH)
            except OSError:
                pass
        rev = max(INVENTORY_REV[0], int(prev.get("rev") or 0)) + 1
        INVENTORY_REV[0] = rev
        return {"ok": True, "cleared": True, "rev": rev}


class Handler(BaseHTTPRequestHandler):
    server_version = "StarRailData/1.2"
    protocol_version = "HTTP/1.1"

    def _send(self, code, body, ctype="application/json; charset=utf-8", cors=None, cache_control=None, etag=None):
        raw = body if isinstance(body, bytes) else body.encode("utf-8")
        no_store = getattr(self, "_no_store", False)
        self._no_store = False
        self.send_response(code)
        if code != 304:
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(raw)))
        if cache_control is not None:
            self.send_header("Cache-Control", cache_control)
        else:
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0" if no_store else "no-store")
            if no_store:
                self.send_header("Pragma", "no-cache")
        if etag:
            self.send_header("ETag", etag)
        if cors:
            self.send_header("Access-Control-Allow-Origin", cors)
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-SR-Request")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
            self.send_header("Vary", "Origin")
        self.end_headers()
        if code != 304 and raw:
            self.wfile.write(raw)

    def _send_file(self, full):
        ext = os.path.splitext(full)[1].lower()
        st = os.stat(full)
        etag = f'W/"{st.st_mtime_ns:x}-{st.st_size:x}"'
        is_media = ext in (".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico")
        cc = "public, max-age=604800" if is_media else "no-cache"
        inm = (self.headers.get("If-None-Match") or "").strip()
        if inm and (inm == etag or etag in [t.strip() for t in inm.split(",")]):
            return self._send(304, b"", MIME.get(ext, "application/octet-stream"), cache_control=cc, etag=etag)
        with open(full, "rb") as f:
            body = f.read()
        return self._send(200, body, MIME.get(ext, "application/octet-stream"), cache_control=cc, etag=etag)

    def _json(self, code, obj, cors=None):
        self._send(code, json.dumps(obj, ensure_ascii=False), cors=cors)

    def do_OPTIONS(self):
        origin = self.headers.get("Origin", "")
        if origin and origin in _allowed_origins():
            return self._send(204, b"", "text/plain; charset=utf-8", cors=origin)
        return self._send(403, "forbidden", "text/plain; charset=utf-8")

    def do_DELETE(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/api/inventory":
            if not self._guard():
                return
            return self._json(200, _clear_inventory())
        return self._json(404, {"ok": False, "error": "unknown api"})

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/api/inventory":
            with INVENTORY_LOCK:
                return self._json(200, _load_inventory_unlocked())
        if path == "/api/update/progress":
            return self._json(200, {"ok": True, **_get_progress()})
        if path == "/api/app/status":
            try:
                su = _load_self_update()
                cfg = su.read_config()
                repo = cfg.get("repo", "")
                with APP_STATE_LOCK:
                    prog = dict(APP_STATE)
                return self._json(200, {
                    "ok": True,
                    "current": su.read_version(),
                    "repo": repo,
                    "configured": bool(repo and "/" in repo and not repo.startswith("<")),
                    "backup": su.get_backup_info(),
                    "progress": prog,
                })
            except Exception as e:
                return self._json(500, {"ok": False, "error": str(e)})
        if path == "/api/app/progress":
            with APP_STATE_LOCK:
                prog = dict(APP_STATE)
            return self._json(200, {"ok": True, **prog})
        if path == "/api/core/progress":
            with CORE_STATE_LOCK:
                prog = dict(CORE_STATE)
            return self._json(200, {"ok": True, **prog})
        if path == "/api/hub/status":
            try:
                hub = _load_hub()
                dr = hub.get_data_root()
                core_info = hub.inspect_core_packs()
                return self._json(200, {
                    "ok": True,
                    "configured": bool(dr or core_info.get("dataDir")),
                    "bootstrapPath": hub.bootstrap_path(),
                    "dataRoot": dr,
                    "coreDataDir": core_info.get("dataDir", ""),
                    "corePacks": core_info,
                    "inventoryPath": INVENTORY_PATH,
                    "cacheDir": hub.cache_dir("magicdata", dr) if dr else os.path.join(ROOT, "data", "webview_profile"),
                    "defaultSuggested": hub.default_suggested_root(ROOT),
                })
            except Exception as e:
                return self._json(500, {"ok": False, "error": str(e)})
        if path == "/api/status":
            try:
                data_path = _resolve_data_json_path()
                meta = {}
                if data_path:
                    with open(data_path, encoding="utf-8") as f:
                        d = json.load(f)
                    meta = d.get("meta", {})
                try:
                    with open(os.path.join(ROOT, "data", "update-log.json"), encoding="utf-8") as f:
                        log = json.load(f)[:10]
                except Exception:
                    log = []
                with INVENTORY_LOCK:
                    inv = _load_inventory_unlocked()
                try:
                    hub = _load_hub()
                    dr = hub.get_data_root()
                    core_info = hub.inspect_core_packs()
                except Exception:
                    dr = ""
                    core_info = None
                try:
                    app_ver = _load_self_update().read_version()
                except Exception:
                    app_ver = ""
                return self._json(200, {"ok": True, "version": app_ver,
                                        "generatedAt": meta.get("generatedAt"),
                                        "counts": meta.get("counts"), "log": log,
                                        "busy": UPDATE_LOCK.locked(),
                                        "canUpdate": CAN_UPDATE,
                                        "dataRoot": dr,
                                        "coreDataDir": (core_info or {}).get("dataDir", ""),
                                        "corePacks": core_info,
                                        "coreMissing": not bool(data_path),
                                        "inventoryRev": inv.get("rev", 0),
                                        "inventoryUpdatedAt": inv.get("updatedAt", ""),
                                        "inventoryCount": inv.get("count", 0),
                                        "server": "serve.py"})
            except Exception as e:
                return self._json(500, {"ok": False, "error": str(e)})
        if path == "/favicon.ico":
            return self._send(204, "", "image/x-icon")
        # 其余 /api/* 是静态数据文件（web/api/*.json），按静态资源返回
        return self._static(path)

    def _static(self, path):
        rel = urllib.parse.unquote(path.lstrip("/")) or "index.html"
        # StarRailCore 数据与素材优先从外部 <dataRoot>/data/ 映射，未命中时回落到本地 web/
        ext = _resolve_core_file(rel)
        if ext:
            return self._send_file(ext)
        web_abs = os.path.abspath(WEB)
        full = os.path.abspath(os.path.join(web_abs, rel))
        try:
            in_web = os.path.commonpath([web_abs, full]) == web_abs
        except ValueError:
            in_web = False
        if not in_web:
            return self._send(403, "forbidden", "text/plain; charset=utf-8")
        if not os.path.isfile(full):
            return self._send(404, "not found", "text/plain; charset=utf-8")
        return self._send_file(full)

    def _guard(self):
        host = (self.headers.get("Host") or "").strip().lower()
        if host and host not in _allowed_hosts():
            self._json(403, {"ok": False, "error": "host not allowed"})
            return False
        origin = self.headers.get("Origin", "")
        if origin and origin not in _allowed_origins():
            self._json(403, {"ok": False, "error": "origin not allowed"})
            return False
        if self.headers.get("X-SR-Request") != "1":
            self._json(403, {"ok": False, "error": "missing X-SR-Request"})
            return False
        return True

    def _read_json_body(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None, (400, "invalid Content-Length")
        if length < 0 or length > 1048576:
            return None, (413, "payload too large")
        if length > 0:
            ctype = (self.headers.get("Content-Type") or "").lower()
            if "application/json" not in ctype:
                return None, (415, "Content-Type must be application/json")
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
        except Exception:
            body = {}
        return body, None

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/api/inventory":
            if not self._guard():
                return
            body, err = self._read_json_body()
            if err:
                return self._json(err[0], {"ok": False, "error": err[1]})
            res, serr = _save_inventory(body)
            if serr:
                return self._json(400, {"ok": False, "error": serr})
            print("[%s] /api/inventory updated: count=%s hasStamina=%s rev=%s"
                  % (time.strftime("%H:%M:%S"), res["count"], res["hasStamina"], res["rev"]), flush=True)
            return self._json(200, res)
        if path == "/api/inventory/clear":
            if not self._guard():
                return
            return self._json(200, _clear_inventory())
        if path == "/api/hub/pick-data-root":
            if not self._guard():
                return
            picked = ""
            try:
                import tkinter as tk
                from tkinter import filedialog
                root_tk = tk.Tk()
                root_tk.withdraw()
                try:
                    root_tk.attributes("-topmost", True)
                except Exception:
                    pass
                picked = filedialog.askdirectory(title="选择 StarRailHub 共享数据目录（<dataRoot>）") or ""
                root_tk.destroy()
            except Exception:
                picked = ""
            return self._json(200, {"ok": True, "path": picked})
        if path == "/api/hub/data-root":
            if not self._guard():
                return
            body, err = self._read_json_body()
            if err:
                return self._json(err[0], {"ok": False, "error": err[1]})
            raw_root = (body.get("dataRoot") or "").strip() if isinstance(body, dict) else ""
            if not raw_root:
                return self._json(400, {"ok": False, "error": "dataRoot 不能为空"})
            try:
                global INVENTORY_PATH
                hub = _load_hub()
                old_inv = INVENTORY_PATH
                norm = hub.save_bootstrap(raw_root)
                hub.migrate_legacy_inventory(old_inv, norm)
                INVENTORY_PATH = hub.inventory_path(norm)
                try:
                    ver = _load_self_update().read_version()
                except Exception:
                    ver = ""
                hub.register_service("magicdata", f"http://127.0.0.1:{SERVER_PORT}", version=ver, root=norm)
                return self._json(200, {
                    "ok": True,
                    "dataRoot": norm,
                    "bootstrapPath": hub.bootstrap_path(),
                    "inventoryPath": INVENTORY_PATH,
                    "cacheDir": hub.cache_dir("magicdata", norm),
                    "restartRequired": True,
                })
            except Exception as e:
                return self._json(400, {"ok": False, "error": str(e)})
        if path == "/api/app/check":
            if not self._guard():
                return
            body, err = self._read_json_body()
            if err:
                return self._json(err[0], {"ok": False, "error": err[1]})
            try:
                su = _load_self_update()
                repo = body.get("repo") if isinstance(body, dict) else None
                return self._json(200, su.check_update(repo=repo))
            except Exception as e:
                return self._json(500, {"ok": False, "error": str(e)})
        if path == "/api/app/update":
            if not self._guard():
                return
            body, err = self._read_json_body()
            if err:
                return self._json(err[0], {"ok": False, "error": err[1]})
            if not APP_LOCK.acquire(blocking=False):
                return self._json(409, {"ok": False, "busy": True, "error": "应用本体更新正在进行中"})
            repo = body.get("repo") if isinstance(body, dict) else None
            mirror_offset = int(body.get("mirrorOffset") or 0) if isinstance(body, dict) else 0
            threading.Thread(target=_run_app_update_worker, args=(repo, mirror_offset), daemon=True).start()
            return self._json(202, {"ok": True, "started": True, "mirrorOffset": mirror_offset})
        if path == "/api/app/cancel":
            if not self._guard():
                return
            with APP_STATE_LOCK:
                running = bool(APP_STATE.get("running"))
            if not running:
                return self._json(200, {"ok": True, "cancelled": False, "message": "当前没有运行中的本体更新"})
            APP_CANCEL_EVENT.set()
            return self._json(200, {"ok": True, "cancelled": True})
        if path == "/api/core/sync":
            if not self._guard():
                return
            body, err = self._read_json_body()
            if err:
                return self._json(err[0], {"ok": False, "error": err[1]})
            if not CORE_LOCK.acquire(blocking=False):
                return self._json(409, {"ok": False, "busy": True, "error": "StarRailCore 底库同步正在进行中"})
            mirror_offset = int(body.get("mirrorOffset") or 0) if isinstance(body, dict) else 0
            threading.Thread(target=_run_core_sync_worker, args=(mirror_offset,), daemon=True).start()
            return self._json(202, {"ok": True, "started": True, "mirrorOffset": mirror_offset})
        if path == "/api/core/cancel":
            if not self._guard():
                return
            with CORE_STATE_LOCK:
                running = bool(CORE_STATE.get("running"))
            if not running:
                return self._json(200, {"ok": True, "cancelled": False, "message": "当前没有运行中的底库同步"})
            CORE_CANCEL_EVENT.set()
            return self._json(200, {"ok": True, "cancelled": True})
        if path == "/api/open-url":
            if not self._guard():
                return
            body, err = self._read_json_body()
            if err:
                return self._json(err[0], {"ok": False, "error": err[1]})
            url = str((body or {}).get("url") or "").strip() if isinstance(body, dict) else ""
            parsed = urllib.parse.urlparse(url)
            if parsed.scheme not in ("https", "http") or not parsed.netloc:
                return self._json(400, {"ok": False, "error": "仅允许打开合法的 http/https 链接"})
            try:
                webbrowser.open(url)
                return self._json(200, {"ok": True, "url": url})
            except Exception as e:
                return self._json(500, {"ok": False, "error": str(e)})
        if path == "/api/app/rollback":
            if not self._guard():
                return
            if not APP_LOCK.acquire(blocking=False):
                return self._json(409, {"ok": False, "busy": True, "error": "更新进行中，无法回滚"})
            try:
                su = _load_self_update()
                res = su.rollback_app()
                return self._json(200 if res.get("ok") else 400, res)
            finally:
                APP_LOCK.release()
        if path == "/api/app/restart":
            if not self._guard():
                return
            _schedule_restart()
            return self._json(200, {"ok": True, "restarting": True})
        if path == "/api/update/cancel":
            if not self._guard():
                return
            with STATE_LOCK:
                proc = ACTIVE_PROC[0]
            if not proc:
                return self._json(200, {"ok": True, "cancelled": False, "message": "当前没有运行中的更新"})
            CANCELLED[0] = True
            _kill_proc_tree(proc)
            print("[%s] /api/update/cancel triggered" % time.strftime("%H:%M:%S"), flush=True)
            return self._json(200, {"ok": True, "cancelled": True})
        if path != "/api/update":
            return self._json(404, {"ok": False, "error": "unknown api"})
        if not self._guard():
            return
        if not CAN_UPDATE:
            return self._json(501, {"ok": False, "canUpdate": False,
                                    "error": "发行版不含构建脚本（scripts/update.py）",
                                    "output": "当前是发行版：只读浏览。\n需要重建数据请用源码版，或运行源码版里的 update.bat。"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return self._json(400, {"ok": False, "error": "invalid Content-Length"})
        if length < 0 or length > 1048576:
            return self._json(413, {"ok": False, "error": "payload too large"})
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
        except Exception:
            body = {}
        mode = body.get("mode") or "check"
        no_icons = bool(body.get("noIcons"))
        with_relics = bool(body.get("withRelics"))
        if not UPDATE_LOCK.acquire(blocking=False):
            print("[%s] /api/update busy, mode=%s" % (time.strftime("%H:%M:%S"), mode), flush=True)
            return self._json(409, {"ok": False, "busy": True,
                                    "error": "已有更新在运行，请等它结束",
                                    "output": "已有更新在运行（另一个窗口或请求），请等它结束后再试。"})
        print("[%s] /api/update mode=%s noIcons=%s withRelics=%s" % (time.strftime("%H:%M:%S"), mode, no_icons, with_relics), flush=True)
        try:
            if mode == "check":
                res = run_update(["--check"], 90, mode="check")
            elif mode == "trace":
                res = run_update(["--only-trace"], 120, mode="trace")
            elif mode == "offline":
                extra = ["--offline"] + (["--no-icons"] if no_icons else [])
                res = run_update(extra, 900, mode="offline")
            else:
                extra = (["--no-icons"] if no_icons else []) + (["--with-relics"] if with_relics else [])
                res = run_update(extra, 900, mode="full")
        except subprocess.TimeoutExpired:
            res = {"code": 1, "seconds": None, "result": None,
                   "output": "更新超时，已中止；可重试或改用 --offline。"}
        finally:
            UPDATE_LOCK.release()
        res["ok"] = bool((res.get("result") or {}).get("ok"))
        if res["ok"]:
            try:
                hub = _load_hub()
                dr = hub.get_data_root()
                if dr:
                    hub.sync_shared_data(os.path.join(WEB, "data.json"), dr)
            except Exception:
                pass
        return self._json(200, res)

    def handle_one_request(self):
        try:
            super().handle_one_request()
        except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
            pass

    def log_message(self, fmt, *args):
        pass


def start_server(base_port=None):
    """绑定本机 HTTP 服务；返回 (httpd_or_None, port, already_running)。"""
    global SERVER_PORT
    dr = _apply_hub_paths()
    start_p = PORT if base_port is None else int(base_port)
    for cand in range(start_p, start_p + 10):
        if _is_our_server(cand):
            SERVER_PORT = cand
            return None, cand, True
        try:
            httpd = Srv(("127.0.0.1", cand), Handler)
            SERVER_PORT = cand
            SERVER_HTTPD[0] = httpd
            if dr:
                try:
                    ver = _load_self_update().read_version()
                except Exception:
                    ver = ""
                try:
                    _load_hub().register_service("magicdata", f"http://127.0.0.1:{cand}", version=ver, root=dr)
                except Exception:
                    pass
            return httpd, cand, False
        except OSError as e:
            busy = getattr(e, "errno", None) in (errno.EADDRINUSE, 10048) or "10048" in str(e)
            if not busy:
                raise
    return None, start_p, False


def main():
    _safe_stdout()
    can_update = CAN_UPDATE
    if not can_update:
        print("注意：未找到 scripts/update.py —— 当前按发行版模式运行（只读浏览，页面更新按钮会提示不可用）")
    httpd, port, already = start_server(PORT)
    if already:
        print("已在运行：http://127.0.0.1:%d/ ，直接打开浏览器（本实例退出）" % port)
        _open_browser(port)
        return 0
    if httpd is None:
        print("端口 %d-%d 都被占用；换端口：python scripts/serve.py 9000" % (PORT, PORT + 9))
        return 1
    print("StarRailData 已启动：http://127.0.0.1:%d/" % port, flush=True)
    print("更新页按钮会调用 scripts/update.py；Ctrl+C 停止" if can_update
          else "只读模式：需要重建数据请用源码版（含 scripts/update.py）", flush=True)
    threading.Timer(0.6, _open_browser).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n停止")
    finally:
        try:
            _load_hub().unregister_service("magicdata")
        except Exception:
            pass
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
