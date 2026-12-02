# -*- coding: utf-8 -*-
"""StarRailHub 生态共享数据目录与轻 Core 定位器。

遵循 StarRailCore/docs/CONTRACT.md（StarRailHub 生态契约）规范：
1. 环境变量 STARRAIL_HUB_HOME（最高优先级，用于开发/测试隔离）
2. C 盘门牌号指针 %LOCALAPPDATA%\\StarRailHub\\bootstrap.json（~100 B）
3. 未配置时返回 None，由桌面端触发首次引导选目录，或由无头模式回退程序目录。
"""
import json
import os
import shutil
import time

BOOTSTRAP_SCHEMA = "starrail-hub-bootstrap-v1"


def bootstrap_dir() -> str:
    """返回仅存放门牌号指针 bootstrap.json 的固定本机目录。"""
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        return os.path.join(base, "StarRailHub")
    xdg = os.environ.get("XDG_DATA_HOME") or os.path.join(os.path.expanduser("~"), ".local", "share")
    return os.path.join(xdg, "StarRailHub")


def bootstrap_path() -> str:
    return os.path.join(bootstrap_dir(), "bootstrap.json")


def get_data_root() -> str:
    """解析当前生效的生态共享数据根目录；若尚未初始化则返回空字符串。"""
    env = (os.environ.get("STARRAIL_HUB_HOME") or "").strip()
    if env:
        return os.path.abspath(os.path.expanduser(env))
    bp = bootstrap_path()
    if os.path.isfile(bp):
        try:
            with open(bp, encoding="utf-8") as f:
                cfg = json.load(f)
            dr = (cfg.get("dataRoot") or "").strip() if isinstance(cfg, dict) else ""
            if dr:
                return os.path.abspath(os.path.expanduser(dr))
        except Exception:
            pass
    return ""


def needs_bootstrap() -> bool:
    return not bool(get_data_root())


def default_suggested_root(app_root: str = "") -> str:
    """为首次引导挑选默认推荐目录（优先当前程序所在非 C 盘，不占系统盘）。"""
    if os.name == "nt":
        if app_root:
            drive, _ = os.path.splitdrive(os.path.abspath(app_root))
            if drive and drive.upper() != "C:":
                return drive + os.sep + "StarRailHubData"
        docs = os.path.join(os.path.expanduser("~"), "Documents", "StarRailHubData")
        return os.path.abspath(docs)
    return os.path.abspath(os.path.join(os.path.expanduser("~"), "StarRailHubData"))


def data_dir(root: str) -> str:
    return os.path.join(root, "data")


def get_core_data_dir() -> str:
    """解析 StarRailCore 共享数据目录（<dataRoot>/data）。

    优先级：
    1. 环境变量 STARRAIL_DATA_DIR（直接指定数据目录）
    2. 环境变量 STARRAIL_HUB_HOME / bootstrap.json → <dataRoot>/data
    3. 均未配置时返回空字符串
    """
    env_data = (os.environ.get("STARRAIL_DATA_DIR") or "").strip()
    if env_data:
        return os.path.abspath(os.path.expanduser(env_data))
    dr = get_data_root()
    return data_dir(dr) if dr else ""


def _dir_has_files(path: str) -> bool:
    if not os.path.isdir(path):
        return False
    try:
        for _base, _dirs, files in os.walk(path):
            if files:
                return True
    except OSError:
        return False
    return False


def inspect_core_packs(core_dir: str = "") -> dict:
    """检测 <dataRoot>/data 下 StarRailCore 三层数据包与 manifest.json 状态。"""
    dd = os.path.abspath(os.path.expanduser(core_dir)) if core_dir else get_core_data_dir()
    manifest = None
    if dd:
        mp = os.path.join(dd, "manifest.json")
        if os.path.isfile(mp):
            try:
                with open(mp, encoding="utf-8") as f:
                    loaded = json.load(f)
                if isinstance(loaded, dict):
                    manifest = loaded
            except Exception:
                manifest = None
    core_meta = bool(
        dd
        and os.path.isfile(os.path.join(dd, "data.json"))
        and os.path.isfile(os.path.join(dd, "data.js"))
    )
    icons_common = bool(
        dd
        and (
            _dir_has_files(os.path.join(dd, "assets", "icon", "character"))
            or _dir_has_files(os.path.join(dd, "assets", "icon", "item"))
        )
    )
    art_hd = bool(
        dd
        and (
            _dir_has_files(os.path.join(dd, "assets", "image", "character_portrait"))
            or _dir_has_files(os.path.join(dd, "assets", "image", "character_preview"))
        )
    )
    return {
        "dataDir": dd,
        "manifest": {
            "schema": manifest.get("schema", ""),
            "version": manifest.get("version", ""),
            "gameVersion": manifest.get("gameVersion", ""),
            "updatedAt": manifest.get("updatedAt", ""),
        } if manifest else None,
        "packs": {
            "core-meta": core_meta,
            "icons-common": icons_common,
            "art-hd": art_hd,
        },
        "ready": core_meta,
    }


def user_dir(root: str) -> str:
    return os.path.join(root, "user")


def cache_dir(app_id: str, root: str) -> str:
    return os.path.join(root, "cache", app_id)


def logs_dir(root: str) -> str:
    return os.path.join(root, "logs")


def services_path(root: str) -> str:
    return os.path.join(root, "services.json")


def inventory_path(root: str) -> str:
    return os.path.join(user_dir(root), "inventory.json")


def ensure_layout(root: str) -> str:
    """创建 <dataRoot> 下的标准目录树。"""
    norm = os.path.abspath(os.path.expanduser(root))
    for d in (norm, data_dir(norm), user_dir(norm), os.path.join(norm, "cache"), logs_dir(norm)):
        os.makedirs(d, exist_ok=True)
    return norm


def _atomic_write_json(path: str, payload: dict) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = f"{path}.{os.getpid()}.{int(time.time() * 1000)}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def save_bootstrap(root: str) -> str:
    """初始化目录树并将 <dataRoot> 原子写入 bootstrap.json。"""
    norm = ensure_layout(root)
    _atomic_write_json(bootstrap_path(), {
        "schema": BOOTSTRAP_SCHEMA,
        "dataRoot": norm,
    })
    return norm


def migrate_legacy_inventory(legacy_path: str, root: str) -> bool:
    """若目标共享区尚无 inventory.json 而旧程序目录存在，则无损复制迁移。"""
    if not root or not legacy_path or not os.path.isfile(legacy_path):
        return False
    dst = inventory_path(root)
    if os.path.abspath(legacy_path) == os.path.abspath(dst) or os.path.isfile(dst):
        return False
    try:
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(legacy_path, dst)
        return True
    except OSError:
        return False


def sync_shared_data(src_data_json: str, root: str) -> bool:
    """将最新构建的 data.json 原子同步至共享区 <dataRoot>/data/data.json。"""
    if not root or not src_data_json or not os.path.isfile(src_data_json):
        return False
    dst = os.path.join(data_dir(root), "data.json")
    if os.path.abspath(src_data_json) == os.path.abspath(dst):
        return False
    try:
        s_st = os.stat(src_data_json)
        if os.path.isfile(dst):
            d_st = os.stat(dst)
            if d_st.st_size == s_st.st_size and int(d_st.st_mtime) >= int(s_st.st_mtime):
                return False
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        tmp = f"{dst}.{os.getpid()}.tmp"
        shutil.copy2(src_data_json, tmp)
        os.replace(tmp, dst)
        return True
    except OSError:
        return False


def register_service(app_id: str, url: str, version: str = "", root: str = "", pid: int = None) -> bool:
    """将当前运行中的模块服务注册至 <dataRoot>/services.json。"""
    dr = root or get_data_root()
    if not dr:
        return False
    sp = services_path(dr)
    try:
        data = {}
        if os.path.isfile(sp):
            with open(sp, encoding="utf-8") as f:
                loaded = json.load(f)
            if isinstance(loaded, dict):
                data = loaded
        data[app_id] = {
            "url": url,
            "pid": os.getpid() if pid is None else int(pid),
            "version": str(version or ""),
            "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        _atomic_write_json(sp, data)
        return True
    except Exception:
        return False


def unregister_service(app_id: str, root: str = "", pid: int = None) -> bool:
    """退出时从 <dataRoot>/services.json 注销本进程记录。"""
    dr = root or get_data_root()
    if not dr:
        return False
    sp = services_path(dr)
    if not os.path.isfile(sp):
        return False
    try:
        with open(sp, encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict) or app_id not in data:
            return False
        want_pid = os.getpid() if pid is None else int(pid)
        cur = data.get(app_id)
        if isinstance(cur, dict) and cur.get("pid") not in (None, want_pid):
            return False
        data.pop(app_id, None)
        _atomic_write_json(sp, data)
        return True
    except Exception:
        return False
