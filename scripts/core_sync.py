#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""StarRailCore 零重依赖按需底库同步器（CONTRACT.md §3.3 / §5.4）。

特性：
  1. 纯 Python 标准库（urllib + zipfile + hashlib + os.replace）；
  2. 严格按 module.json.requires 最小拉取缺失或 sha256 变更的分包；
  3. 公共镜像回退链 + 直连兜底，支持实时速率/镜像回报与 cancel_event 即时中断；
  4. 严格执行 §3.3 增量合并原子写入 <dataRoot>/data/manifest.json，绝不覆盖其他模块分包记录。
"""
import hashlib
import json
import os
import sys
import tempfile
import time
import urllib.parse
import urllib.request
import zipfile

CORE_REPO = "MingShengZouZu/StarRailCore"
DEFAULT_MIRRORS = ["https://ghfast.top/", "https://ghproxy.net/", ""]
PACK_DETECT = {
    "core-meta": ("data.json", "data.js"),
    "icons-common": ("assets/icon/character",),
    "art-hd": ("assets/image/character_preview",),
}


class SyncCancelledError(RuntimeError):
    """用户主动取消底库同步时抛出。"""


def _mirror_label(prefix: str) -> str:
    m = (prefix or "").strip()
    if not m:
        return "github.com (直连)"
    try:
        host = urllib.parse.urlparse(m).netloc
        if host:
            return host
    except Exception:  # noqa: BLE001
        pass
    return m.rstrip("/")


def _rotate_mirrors(mirrors: list[str] | None, offset: int = 0) -> list[str]:
    lst = list(mirrors) if mirrors else list(DEFAULT_MIRRORS)
    if "" not in lst:
        lst.append("")
    if offset and len(lst) > 1:
        off = int(offset) % len(lst)
        lst = lst[off:] + lst[:off]
    return lst


def _pack_present(data_dir: str, pack_id: str) -> bool:
    checks = PACK_DETECT.get(pack_id, ())
    if not checks:
        return False
    for rel in checks:
        p = os.path.join(data_dir, rel.replace("/", os.sep))
        if os.path.isfile(p):
            continue
        if os.path.isdir(p) and any(os.scandir(p)):
            continue
        return False
    return True


def _load_local_manifest(data_dir: str) -> dict:
    p = os.path.join(data_dir, "manifest.json")
    if not os.path.isfile(p):
        return {}
    try:
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def merge_and_save_manifest(data_dir: str, remote_manifest: dict, synced_pack_ids: list[str]) -> dict:
    """§3.3 增量合并写入 <dataRoot>/data/manifest.json（原子替换，绝不覆盖其他已安装分包）。"""
    local = _load_local_manifest(data_dir)
    merged_packs = dict(local.get("packs") or {})
    remote_packs = remote_manifest.get("packs") or {}
    for pid in synced_pack_ids:
        if pid in remote_packs:
            merged_packs[pid] = remote_packs[pid]
    out = dict(local)
    for k in ("schema", "version", "gameVersion", "generatedAt", "counts"):
        if k in remote_manifest:
            out[k] = remote_manifest[k]
    out.setdefault("schema", "starrail-core-v1")
    out["packs"] = merged_packs

    os.makedirs(data_dir, exist_ok=True)
    target = os.path.join(data_dir, "manifest.json")
    fd, tmp_path = tempfile.mkstemp(prefix=".manifest_", suffix=".tmp", dir=data_dir)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, target)
    except Exception:
        try:
            os.remove(tmp_path)
        except OSError:
            pass
        raise
    return out


def _fetch_remote_manifest(mirrors: list[str], ua: str, cancel_event=None, on_event=None) -> tuple[dict, str, str]:
    """拉取 StarRailCore 最新 Release 的 manifest.json，返回 (manifest_dict, tag, mirror_label)。"""
    raw_url = f"https://github.com/{CORE_REPO}/releases/latest/download/manifest.json"
    last_err = None
    for m in mirrors:
        if cancel_event is not None and cancel_event.is_set():
            raise SyncCancelledError("已取消底库同步")
        label = _mirror_label(m)
        if on_event:
            on_event(stage="connecting", stage_label=f"正在连接 {label} 获取底库清单…", mirror=label, percent=None)
        cand = (m.rstrip("/") + "/" + raw_url) if m else raw_url
        try:
            req = urllib.request.Request(cand, headers={"User-Agent": ua})
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            if isinstance(data, dict) and isinstance(data.get("packs"), dict):
                tag = data.get("tag") or ("v" + str(data.get("version") or "latest").lstrip("v"))
                return data, tag, label
            raise ValueError("manifest.json 格式不合法")
        except SyncCancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            last_err = e
    raise RuntimeError(f"无法获取 StarRailCore 清单：{last_err}")


def _download_pack_zip(
    pack_id: str,
    asset_name: str,
    expected_sha: str,
    mirrors: list[str],
    ua: str,
    idx: int,
    total_packs: int,
    cancel_event=None,
    on_event=None,
) -> tuple[str, str]:
    raw_url = f"https://github.com/{CORE_REPO}/releases/latest/download/{asset_name}"
    last_err = None
    for m in mirrors:
        if cancel_event is not None and cancel_event.is_set():
            raise SyncCancelledError("已取消底库同步")
        label = _mirror_label(m)
        cand = (m.rstrip("/") + "/" + raw_url) if m else raw_url
        if on_event:
            on_event(
                stage="connecting",
                stage_label=f"正在连接 {label}（{asset_name} {idx}/{total_packs}）…",
                mirror=label,
                percent=None,
            )
        fd, tmp_path = tempfile.mkstemp(prefix=f"sr_core_{pack_id}_", suffix=".zip")
        os.close(fd)
        try:
            req = urllib.request.Request(cand, headers={"User-Agent": ua})
            with urllib.request.urlopen(req, timeout=30) as resp:
                total = int(resp.headers.get("Content-Length") or 0)
                done = 0
                t0 = time.monotonic()
                h = hashlib.sha256()
                with open(tmp_path, "wb") as out:
                    while True:
                        if cancel_event is not None and cancel_event.is_set():
                            raise SyncCancelledError("已取消底库同步")
                        chunk = resp.read(65536)
                        if not chunk:
                            break
                        out.write(chunk)
                        h.update(chunk)
                        done += len(chunk)
                        elapsed = max(0.05, time.monotonic() - t0)
                        speed = done / elapsed
                        pct = round((done / total) * 100.0, 1) if total > 0 else None
                        if on_event:
                            on_event(
                                stage="downloading",
                                stage_label=f"正在下载 {asset_name} ({idx}/{total_packs})",
                                mirror=label,
                                percent=pct,
                                downloaded=done,
                                total=total,
                                speed_bps=speed,
                            )
            if on_event:
                on_event(
                    stage="verifying",
                    stage_label=f"正在校验 {asset_name} SHA256 ({idx}/{total_packs})…",
                    mirror=label,
                    percent=100.0,
                    downloaded=done,
                    total=total or done,
                    speed_bps=0.0,
                )
            got_sha = h.hexdigest().lower()
            if expected_sha and got_sha != expected_sha.lower():
                raise ValueError(f"{asset_name} SHA256 校验不匹配")
            if not zipfile.is_zipfile(tmp_path):
                raise ValueError(f"{asset_name} 不是有效的 zip 文件")
            return tmp_path, label
        except SyncCancelledError:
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
    raise RuntimeError(f"下载 {asset_name} 失败：{last_err}")


def _extract_zip_safe(zip_path: str, data_dir: str, cancel_event=None) -> int:
    data_abs = os.path.abspath(data_dir)
    count = 0
    with zipfile.ZipFile(zip_path, "r") as zf:
        for info in zf.infolist():
            if cancel_event is not None and cancel_event.is_set():
                raise SyncCancelledError("已取消底库同步")
            if info.is_dir():
                continue
            rel = info.filename.replace("\\", "/").lstrip("/")
            if not rel or ".." in rel.split("/"):
                continue
            dst = os.path.abspath(os.path.join(data_abs, rel))
            if os.path.commonpath([data_abs, dst]) != data_abs:
                continue
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with zf.open(info, "r") as src, open(dst, "wb") as out:
                while True:
                    buf = src.read(65536)
                    if not buf:
                        break
                    out.write(buf)
            count += 1
    return count


def sync_core_packs(
    data_dir: str,
    requires: list[str],
    app_version: str = "1.5.1",
    mirrors: list[str] | None = None,
    mirror_offset: int = 0,
    cancel_event=None,
    on_event=None,
) -> dict:
    """按 requires 最小拉取缺失或 sha256 变更的 StarRailCore 分包并增量合并 manifest.json。"""
    if not data_dir:
        raise RuntimeError("尚未配置共享数据目录 <dataRoot>，请先选择目录")
    os.makedirs(data_dir, exist_ok=True)
    ua = f"StarRailHub/magicdata/{app_version}"
    rot_mirrors = _rotate_mirrors(mirrors, mirror_offset)

    remote_mf, _tag, mf_mirror = _fetch_remote_manifest(rot_mirrors, ua, cancel_event=cancel_event, on_event=on_event)
    local_mf = _load_local_manifest(data_dir)
    local_packs = local_mf.get("packs") or {}
    remote_packs = remote_mf.get("packs") or {}

    todo = []
    for pid in requires:
        rp = remote_packs.get(pid)
        if not isinstance(rp, dict):
            continue
        lp = local_packs.get(pid) if isinstance(local_packs.get(pid), dict) else {}
        same_sha = bool(rp.get("sha256") and lp.get("sha256") == rp.get("sha256"))
        if same_sha and _pack_present(data_dir, pid):
            continue
        todo.append((pid, rp))

    if not todo:
        return {
            "ok": True,
            "version": remote_mf.get("version") or "",
            "syncedPacks": [],
            "mirror": mf_mirror,
        }

    synced = []
    last_mirror = mf_mirror
    for idx, (pid, rp) in enumerate(todo, 1):
        asset_name = rp.get("file") or rp.get("asset") or f"{pid}.zip"
        expected_sha = str(rp.get("sha256") or "")
        tmp_zip = None
        try:
            tmp_zip, last_mirror = _download_pack_zip(
                pid, asset_name, expected_sha, rot_mirrors, ua, idx, len(todo),
                cancel_event=cancel_event, on_event=on_event,
            )
            if on_event:
                on_event(
                    stage="extracting",
                    stage_label=f"正在解压落盘 {asset_name} ({idx}/{len(todo)})…",
                    mirror=last_mirror,
                    percent=100.0,
                )
            _extract_zip_safe(tmp_zip, data_dir, cancel_event=cancel_event)
            synced.append(pid)
            merge_and_save_manifest(data_dir, remote_mf, [pid])
        finally:
            if tmp_zip and os.path.isfile(tmp_zip):
                try:
                    os.remove(tmp_zip)
                except OSError:
                    pass

    return {
        "ok": True,
        "version": remote_mf.get("version") or "",
        "syncedPacks": synced,
        "mirror": last_mirror,
    }
