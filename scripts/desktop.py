#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""StarRail MagicData 独立桌面窗口入口（基于 pywebview + Edge WebView2）。

特性：
  1. 不依赖外部浏览器，以独立原生窗口运行，关闭窗口自动停止后台本地服务；
  2. 内嵌 scripts/serve.py 本地 HTTP 服务，页面内双轨更新中心 100% 可用；
  3. 持久化 WebView2 配置目录（data/webview_profile/），界面偏好与筛选状态跨重启保留；
  4. 单实例保护：重复启动时自动前置已有窗口，不重复占用端口；
  5. 若本机未安装 pywebview，自动回退到默认浏览器模式。

用法:
    python scripts/desktop.py               # 启动桌面窗口
    python scripts/desktop.py --debug       # 开启开发者工具
    python scripts/desktop.py --port 8731   # 指定起始端口
    python scripts/desktop.py --smoke-test  # 启动后自动校验并退出（供自检用）
"""
import argparse
import ctypes
import glob
import os
import signal
import subprocess
import sys
import threading
import time
import urllib.request

ROOT = (os.path.dirname(os.path.abspath(sys.executable))
        if getattr(sys, "frozen", False)
        else os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SCRIPTS_DIR = os.path.join(ROOT, "scripts")
if os.path.isdir(SCRIPTS_DIR) and SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

import serve  # noqa: E402
import self_update as _self_update_mod  # noqa: E402, F401 (ensure PyInstaller bundles it)
import core_sync as _core_sync_mod  # noqa: E402, F401 (ensure PyInstaller bundles it)
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
from starrail_data import hub as _hub_mod  # noqa: E402, F401 (ensure PyInstaller bundles it)

WINDOW_TITLE = "StarRailMagicData · 崩铁奇妙数据库"
DEFAULT_WIDTH = 1320
DEFAULT_HEIGHT = 860
MIN_SIZE = (960, 640)
BG_COLOR = "#080b14"
PROFILE_DIR = os.path.join(ROOT, "data", "webview_profile")


def _get_work_area():
    """获取屏幕可用工作区 (left, top, right, bottom)，用于窗口精确居中。"""
    if os.name == "nt":
        try:
            class RECT(ctypes.Structure):
                _fields_ = [("left", ctypes.c_long), ("top", ctypes.c_long),
                            ("right", ctypes.c_long), ("bottom", ctypes.c_long)]
            rect = RECT()
            SPI_GETWORKAREA = 0x0030
            if ctypes.windll.user32.SystemParametersInfoW(SPI_GETWORKAREA, 0, ctypes.byref(rect), 0):
                return rect.left, rect.top, rect.right, rect.bottom
        except Exception:
            pass
    return 0, 0, 1920, 1040


def _center_pos(width: int, height: int, offset_x: int = 0, offset_y: int = 0):
    left, top, right, bottom = _get_work_area()
    avail_w = max(width, right - left)
    avail_h = max(height, bottom - top)
    x = left + (avail_w - width) // 2 + offset_x
    y = top + (avail_h - height) // 2 + offset_y
    x = max(left, min(x, right - width))
    y = max(top, min(y, bottom - height))
    return int(x), int(y)


def _focus_existing_window(title: str = WINDOW_TITLE) -> bool:
    """Windows 下查找并前置已有桌面窗口；找到返回 True。"""
    if os.name != "nt":
        return False
    try:
        user32 = ctypes.windll.user32
        hwnd = user32.FindWindowW(None, title)
        if not hwnd:
            return False
        SW_RESTORE = 9
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, SW_RESTORE)
        user32.SetForegroundWindow(hwnd)
        return True
    except Exception:
        return False


def _notify_error(title: str, message: str):
    """无控制台启动时弹窗提示错误，有控制台时同时输出到 stderr。"""
    try:
        if sys.stderr is not None:
            print(f"[{title}] {message}", file=sys.stderr, flush=True)
    except Exception:
        pass
    try:
        import tkinter as tk
        from tkinter import messagebox
        root = tk.Tk()
        root.withdraw()
        messagebox.showerror(title, message)
        root.destroy()
    except Exception:
        pass


def _find_window_icon():
    """可选窗口图标（若项目内存在 .ico 则返回路径）。"""
    for rel in ("web/assets/app.ico", "web/favicon.ico"):
        p = os.path.join(ROOT, rel.replace("/", os.sep))
        if os.path.isfile(p):
            return p
    return None


def _find_python_with_webview():
    """多版本 Python 共存时，自动寻找已安装 pywebview 的 pythonw/python 解释器。"""
    cur = os.path.normcase(os.path.abspath(sys.executable))
    candidates = []
    seen = set()

    def _add(p):
        if not p:
            return
        ap = os.path.normcase(os.path.abspath(p))
        if ap in seen or ap == cur or not os.path.isfile(p):
            return
        seen.add(ap)
        candidates.append(p)

    # 1. 优先查 PATH 中的 pythonw.exe / python.exe
    for d in os.environ.get("PATH", "").split(os.pathsep):
        if not d:
            continue
        for exe in ("pythonw.exe", "python.exe") if os.name == "nt" else ("python3", "python"):
            _add(os.path.join(d, exe))

    # 2. Windows 常见安装路径兜底（如 %LOCALAPPDATA%\Programs\Python\Python3*\pythonw.exe）
    if os.name == "nt":
        local_app = os.environ.get("LOCALAPPDATA") or ""
        if local_app:
            for pat in ("Python3*\\pythonw.exe", "Python3*\\python.exe"):
                for hit in sorted(glob.glob(os.path.join(local_app, "Programs", "Python", pat)), reverse=True):
                    _add(hit)

    # 按目录去重检测：优先返回同目录的 pythonw.exe（无黑框）
    checked_dirs = set()
    for cand in candidates:
        cdir = os.path.normcase(os.path.dirname(cand))
        if cdir in checked_dirs:
            continue
        checked_dirs.add(cdir)
        probe = os.path.join(os.path.dirname(cand), "python.exe") if os.name == "nt" else cand
        if not os.path.isfile(probe):
            probe = cand
        try:
            kwargs = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "timeout": 5}
            if os.name == "nt":
                kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            rc = subprocess.run([probe, "-c", "import webview"], **kwargs).returncode
            if rc == 0:
                if os.name == "nt":
                    pyw = os.path.join(os.path.dirname(cand), "pythonw.exe")
                    return pyw if os.path.isfile(pyw) else probe
                return probe
        except Exception:
            continue
    return None


def _ensure_pythonnet_ascii_path():
    """修复 Windows 下 pythonnet/clr_loader 在中文路径加载 Python.Runtime.dll 失败的问题。"""
    if os.name != "nt":
        return
    try:
        import shutil as _shutil
        import pythonnet as _pn
        src_rt = os.path.join(os.path.dirname(os.path.abspath(_pn.__file__)), "runtime")
        src_dll = os.path.join(src_rt, "Python.Runtime.dll")
        if not os.path.isfile(src_dll) or src_dll.isascii():
            return
        # 挑选一个全 ASCII 的本机缓存目录（优先 LOCALAPPDATA，若用户名含中文则回退 ProgramData）
        candidates = [
            os.path.join(os.environ.get("LOCALAPPDATA") or "", "StarRailHub", "pythonnet_rt"),
            os.path.join(os.environ.get("PROGRAMDATA") or r"C:\ProgramData", "StarRailHub", "pythonnet_rt"),
        ]
        ascii_base = ""
        for c in candidates:
            if c and c.isascii():
                try:
                    os.makedirs(os.path.join(c, "runtime"), exist_ok=True)
                    ascii_base = c
                    break
                except OSError:
                    continue
        if not ascii_base:
            return
        dst_rt = os.path.join(ascii_base, "runtime")
        for fn in os.listdir(src_rt):
            sp = os.path.join(src_rt, fn)
            dp = os.path.join(dst_rt, fn)
            if os.path.isfile(sp):
                if (not os.path.isfile(dp)) or os.path.getsize(sp) != os.path.getsize(dp):
                    _shutil.copy2(sp, dp)
        _pn.__file__ = os.path.join(ascii_base, "__init__.py")
    except Exception:
        pass


def _ensure_dotnet_remote_sources_config():
    """在打包版 (--onedir) 首次初始化 CLR 前确保同级存在 .exe.config 启用 loadFromRemoteSources，
    避免低完整性目录或浏览器下载解压后的 Zone.Identifier 触发 .NET 0x80131515 异常。"""
    if os.name != "nt" or not getattr(sys, "frozen", False):
        return
    try:
        cfg_path = sys.executable + ".config"
        if os.path.isfile(cfg_path):
            return
        with open(cfg_path, "w", encoding="utf-8") as f:
            f.write(
                '<?xml version="1.0" encoding="utf-8"?>\n'
                "<configuration>\n"
                "  <runtime>\n"
                '    <loadFromRemoteSources enabled="true"/>\n'
                "  </runtime>\n"
                "</configuration>\n"
            )
    except Exception:
        pass


def _prompt_first_run_data_root(hub_mod) -> str:
    """首次启动时弹出原生引导窗，让用户选择 StarRailHub 全生态共享数据与缓存目录。
    返回用户确认的目录路径；若用户取消关闭窗口则返回空字符串。"""
    suggested = hub_mod.default_suggested_root(ROOT)
    if os.name != "nt":
        return hub_mod.save_bootstrap(suggested)
    try:
        import clr  # noqa: PLC0415
        clr.AddReference("System.Windows.Forms")
        clr.AddReference("System.Drawing")
        import System.Windows.Forms as WinForms  # noqa: PLC0415
        import System.Drawing as Drawing  # noqa: PLC0415
        from System.Threading import Thread as NetThread, ThreadStart, ApartmentState  # noqa: PLC0415

        chosen = [""]
        err_box = [None]

        def _run_sta_dialog():
            try:
                WinForms.Application.EnableVisualStyles()
                form = WinForms.Form()
                form.Text = "StarRailHub 首次启动引导 · 选择共享数据目录"
                form.Size = Drawing.Size(560, 275)
                form.StartPosition = WinForms.FormStartPosition.CenterScreen
                form.FormBorderStyle = WinForms.FormBorderStyle.FixedDialog
                form.MaximizeBox = False
                form.MinimizeBox = False
                form.BackColor = Drawing.Color.FromArgb(18, 22, 34)
                form.ForeColor = Drawing.Color.FromArgb(236, 240, 250)

                lbl_title = WinForms.Label()
                lbl_title.Text = "✦ 选择 StarRailHub 共享数据与缓存目录"
                lbl_title.Font = Drawing.Font("Microsoft YaHei UI", 12.0, Drawing.FontStyle.Bold)
                lbl_title.ForeColor = Drawing.Color.FromArgb(240, 198, 116)
                lbl_title.Location = Drawing.Point(24, 20)
                lbl_title.Size = Drawing.Size(500, 28)
                form.Controls.Add(lbl_title)

                lbl_desc = WinForms.Label()
                lbl_desc.Text = (
                    "用于集中存放游戏数据、用户背包存档与界面缓存（建议选择非 C 盘目录）。\n"
                    "之后安装的养成计算器、总工具箱等其他崩铁工具会自动读取此目录，无需重复设置。"
                )
                lbl_desc.Font = Drawing.Font("Microsoft YaHei UI", 9.0)
                lbl_desc.ForeColor = Drawing.Color.FromArgb(165, 176, 198)
                lbl_desc.Location = Drawing.Point(24, 54)
                lbl_desc.Size = Drawing.Size(500, 44)
                form.Controls.Add(lbl_desc)

                txt = WinForms.TextBox()
                txt.Text = suggested
                txt.Font = Drawing.Font("Microsoft YaHei UI", 9.5)
                txt.Location = Drawing.Point(24, 114)
                txt.Size = Drawing.Size(404, 28)
                txt.BackColor = Drawing.Color.FromArgb(28, 34, 50)
                txt.ForeColor = Drawing.Color.FromArgb(240, 244, 255)
                txt.BorderStyle = WinForms.BorderStyle.FixedSingle
                form.Controls.Add(txt)

                btn_browse = WinForms.Button()
                btn_browse.Text = "浏览…"
                btn_browse.Font = Drawing.Font("Microsoft YaHei UI", 9.0)
                btn_browse.Location = Drawing.Point(436, 113)
                btn_browse.Size = Drawing.Size(88, 28)
                btn_browse.FlatStyle = WinForms.FlatStyle.Flat
                btn_browse.BackColor = Drawing.Color.FromArgb(40, 48, 70)
                btn_browse.ForeColor = Drawing.Color.FromArgb(230, 236, 248)

                def _on_browse(sender, args):
                    dlg = WinForms.FolderBrowserDialog()
                    dlg.Description = "选择 StarRailHub 共享数据与缓存目录"
                    dlg.ShowNewFolderButton = True
                    cur_dir = txt.Text.strip()
                    if cur_dir and os.path.isdir(cur_dir):
                        dlg.SelectedPath = cur_dir
                    if dlg.ShowDialog(form) == WinForms.DialogResult.OK and dlg.SelectedPath:
                        txt.Text = dlg.SelectedPath

                btn_browse.Click += _on_browse
                form.Controls.Add(btn_browse)

                lbl_note = WinForms.Label()
                lbl_note.Text = "仅在 C 盘保留约 100 字节的门牌号配置 (bootstrap.json)，后续可在「更新」页随时更改。"
                lbl_note.Font = Drawing.Font("Microsoft YaHei UI", 8.5)
                lbl_note.ForeColor = Drawing.Color.FromArgb(130, 142, 166)
                lbl_note.Location = Drawing.Point(24, 152)
                lbl_note.Size = Drawing.Size(500, 24)
                form.Controls.Add(lbl_note)

                btn_ok = WinForms.Button()
                btn_ok.Text = "确认并启动"
                btn_ok.Font = Drawing.Font("Microsoft YaHei UI", 9.5, Drawing.FontStyle.Bold)
                btn_ok.Location = Drawing.Point(392, 188)
                btn_ok.Size = Drawing.Size(132, 34)
                btn_ok.FlatStyle = WinForms.FlatStyle.Flat
                btn_ok.BackColor = Drawing.Color.FromArgb(215, 168, 78)
                btn_ok.ForeColor = Drawing.Color.FromArgb(20, 24, 34)

                def _on_ok(sender, args):
                    val = txt.Text.strip()
                    if not val:
                        WinForms.MessageBox.Show(form, "请先选择一个有效目录。", "提示")
                        return
                    try:
                        chosen[0] = hub_mod.save_bootstrap(val)
                        form.DialogResult = WinForms.DialogResult.OK
                        form.Close()
                    except Exception as exc:
                        WinForms.MessageBox.Show(form, f"无法创建目录：{exc}", "目录不可用")

                btn_ok.Click += _on_ok
                form.Controls.Add(btn_ok)
                form.AcceptButton = btn_ok

                form.ShowDialog()
            except Exception as exc:
                err_box[0] = exc

        sta_thread = NetThread(ThreadStart(_run_sta_dialog))
        sta_thread.SetApartmentState(ApartmentState.STA)
        sta_thread.Start()
        sta_thread.Join()
        if err_box[0] is not None:
            raise err_box[0]
        return chosen[0]
    except Exception:
        return hub_mod.save_bootstrap(suggested)


def main(argv=None) -> int:
    serve._safe_stdout()
    ap = argparse.ArgumentParser(description="StarRail MagicData 独立桌面窗口")
    ap.add_argument("--port", type=int, default=8731, help="起始监听端口（默认 8731）")
    ap.add_argument("--debug", action="store_true", help="启用 WebView 开发者工具")
    ap.add_argument("--no-gui", action="store_true", help="仅启动本地 HTTP 服务，不打开桌面窗口（供工具箱内嵌使用）")
    ap.add_argument("--smoke-test", action="store_true", help="启动验证后自动关闭窗口")
    args = ap.parse_args(argv)

    if args.no_gui:
        hub_mod = serve._load_hub()
        httpd, port, already_running = serve.start_server(args.port)
        if not already_running and httpd is None:
            return 1
        stop_ev = threading.Event()

        def _on_term(_signum, _frame):
            stop_ev.set()

        for _sig in (getattr(signal, "SIGTERM", None), getattr(signal, "SIGINT", None)):
            if _sig is not None:
                try:
                    signal.signal(_sig, _on_term)
                except Exception:
                    pass

        if httpd is not None:
            server_thread = threading.Thread(target=httpd.serve_forever, name="sr-http", daemon=True)
            server_thread.start()
        try:
            while not stop_ev.is_set():
                stop_ev.wait(0.5)
            return 0
        except KeyboardInterrupt:
            return 0
        finally:
            try:
                hub_mod.unregister_service("magicdata")
            except Exception:
                pass
            if httpd is not None:
                try:
                    httpd.shutdown()
                    httpd.server_close()
                except Exception:
                    pass

    # 单实例前置（非 smoke-test 模式）
    if not args.smoke_test and _focus_existing_window(WINDOW_TITLE):
        return 0

    _ensure_dotnet_remote_sources_config()
    _ensure_pythonnet_ascii_path()
    try:
        import webview
    except ImportError:
        if os.environ.get("SR_DESKTOP_REEXEC") != "1":
            alt_py = _find_python_with_webview()
            if alt_py:
                env = os.environ.copy()
                env["SR_DESKTOP_REEXEC"] = "1"
                cmd = [alt_py, os.path.abspath(__file__)] + (list(argv) if argv is not None else sys.argv[1:])
                if args.smoke_test:
                    return subprocess.run(cmd, cwd=ROOT, env=env).returncode
                kwargs = {"cwd": ROOT, "env": env}
                if os.name == "nt":
                    kwargs["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
                subprocess.Popen(cmd, **kwargs)
                return 0
        _notify_error(
            "未安装 pywebview",
            "未检测到 pywebview，将回退到默认浏览器模式。\n"
            "如需独立桌面窗口，请执行：pip install pywebview",
        )
        return serve.main()

    # 首次启动引导：若尚未配置 StarRailHub 共享数据目录，先让用户选择（烟雾测试跳过）
    hub_mod = serve._load_hub()
    if not args.smoke_test and hub_mod.needs_bootstrap():
        picked_root = _prompt_first_run_data_root(hub_mod)
        if not picked_root:
            return 0

    httpd, port, already_running = serve.start_server(args.port)
    if not already_running and httpd is None:
        _notify_error(
            "端口被占用",
            f"本机端口 {args.port}-{args.port + 9} 均被占用，请关闭占用程序或使用 --port 指定其他端口。",
        )
        return 1

    server_thread = None
    if httpd is not None:
        server_thread = threading.Thread(target=httpd.serve_forever, name="sr-http", daemon=True)
        server_thread.start()

    url = f"http://127.0.0.1:{port}/?desktop=1"
    hub_root = hub_mod.get_data_root()
    profile_dir = hub_mod.cache_dir("magicdata", hub_root) if hub_root else PROFILE_DIR
    os.makedirs(profile_dir, exist_ok=True)

    window_ref = [None]

    class DesktopAPI:
        def __init__(self):
            self._maximized = False

        def minimize(self):
            win = window_ref[0]
            if win is not None:
                win.minimize()

        def toggle_maximize(self):
            win = window_ref[0]
            if win is None:
                return False
            if self._maximized:
                win.restore()
                self._maximized = False
            else:
                win.maximize()
                self._maximized = True
            return self._maximized

        def is_maximized(self):
            return self._maximized

        def close(self):
            win = window_ref[0]
            if win is not None:
                win.destroy()

        def pick_data_root(self):
            win = window_ref[0]
            if win is None:
                return ""
            try:
                dlg_type = getattr(getattr(webview, "FileDialog", None), "FOLDER", None)
                if dlg_type is None:
                    dlg_type = getattr(webview, "FOLDER_DIALOG", 20)
                res = win.create_file_dialog(dlg_type)
                if res and len(res) > 0:
                    return str(res[0])
            except Exception:
                pass
            return ""

    def _restart_desktop(cur_port: int):
        """应用本体自更新后的桌面端重启钩子。"""
        if getattr(sys, "frozen", False):
            cmd = [sys.executable]
        else:
            launcher = os.path.join(ROOT, "StarRail MagicData.pyw")
            py_exe = sys.executable
            if os.name == "nt" and py_exe.lower().endswith("python.exe"):
                pyw = py_exe[:-10] + "pythonw.exe"
                if os.path.isfile(pyw):
                    py_exe = pyw
            cmd = [py_exe, launcher] if os.path.isfile(launcher) else [py_exe, os.path.abspath(__file__), "--port", str(cur_port)]
        try:
            kwargs = {"cwd": ROOT}
            if os.name == "nt":
                kwargs["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
            subprocess.Popen(cmd, **kwargs)
        except Exception:
            pass
        win = window_ref[0]
        if win is not None:
            try:
                win.destroy()
            except Exception:
                pass
        if httpd is not None:
            try:
                httpd.shutdown()
            except Exception:
                pass

    serve.RESTART_HOOK[0] = _restart_desktop

    api = DesktopAPI()
    wx, wy = _center_pos(DEFAULT_WIDTH, DEFAULT_HEIGHT)
    window = webview.create_window(
        WINDOW_TITLE,
        url=url,
        js_api=api,
        x=wx,
        y=wy,
        width=DEFAULT_WIDTH,
        height=DEFAULT_HEIGHT,
        min_size=MIN_SIZE,
        resizable=True,
        frameless=True,
        easy_drag=False,
        shadow=True,
        background_color=BG_COLOR,
        text_select=True,
        zoomable=True,
    )
    window_ref[0] = window

    smoke_ok = [True]

    def _smoke_worker(win):
        try:
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with opener.open(f"http://127.0.0.1:{port}/api/status", timeout=5) as r:
                if r.status != 200:
                    smoke_ok[0] = False
            time.sleep(1.5)
        except Exception as e:
            print(f"[smoke-test] failed: {e}", file=sys.stderr, flush=True)
            smoke_ok[0] = False
        finally:
            try:
                win.destroy()
            except Exception:
                pass

    gui = "edgechromium" if os.name == "nt" else None
    icon = _find_window_icon()
    start_kwargs = {
        "gui": gui,
        "debug": args.debug,
        "private_mode": False,
        "storage_path": profile_dir,
    }
    if icon:
        start_kwargs["icon"] = icon

    try:
        if args.smoke_test:
            webview.start(_smoke_worker, window, **start_kwargs)
        else:
            webview.start(**start_kwargs)
    finally:
        try:
            hub_mod.unregister_service("magicdata")
        except Exception:
            pass
        if httpd is not None:
            try:
                httpd.shutdown()
                httpd.server_close()
            except Exception:
                pass
        if server_thread is not None:
            server_thread.join(timeout=2.0)

    return 0 if smoke_ok[0] else 1


if __name__ == "__main__":
    sys.exit(main())
