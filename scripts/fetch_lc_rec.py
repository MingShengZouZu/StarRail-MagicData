#!/usr/bin/env python3
"""从米游社官方星穹铁道 WIKI 拉取各角色「光锥推荐」清单，写入 data/raw/lc_recommend.json。

用法:
    python scripts/fetch_lc_rec.py
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
import re
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(ROOT, "data", "raw")
OUT_PATH = os.path.join(RAW_DIR, "lc_recommend.json")
WIKI_API = "https://api-static.mihoyo.com/common/blackboard/sr_wiki/v1/content/info?app_sn=sr_wiki&content_id={cid}"

# 开拓者 5 形态（官方 avatars.json 未单列，使用社区公认推荐光锥名兜底）
TRAILBLAZER_FALLBACK = {
    "8001": ["记一位星神的陨落", "无可取代的东西", "鼹鼠党欢迎你", "在蓝天下"],
    "8003": ["制胜的瞬间", "宇宙市场趋势", "朗道的选择", "余生的第一天"],
    "8005": ["镜中故我", "舞！舞！舞！", "记忆中的模样", "轮契"],
    "8007": ["记忆永不落幕", "胜利只在朝夕间", "多流汗，少流泪", "天才们的问候"],
    "8009": ["今日好手气", "菇菇嘎嘎历险记"],
}


def fetch_wiki_content(content_id: str, retries: int = 3) -> dict | None:
    url = WIKI_API.format(cid=content_id)
    for _ in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=12) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            if data.get("retcode") == 0:
                return (data.get("data") or {}).get("content") or {}
        except Exception:  # noqa: BLE001
            time.sleep(0.3)
    return None


def extract_lc_ids(content: dict, path_cones: list[dict]) -> list[str]:
    """从 WIKI 页面的「光锥推荐」模块按出现顺序提取同命途光锥 ID。"""
    if not content:
        return []
    rpg = content.get("rpg_new_tmp_content")
    if isinstance(rpg, str):
        try:
            rpg = json.loads(rpg)
        except Exception:  # noqa: BLE001
            rpg = {}
    mods = (rpg.get("modules") or []) if isinstance(rpg, dict) else []
    target_blobs = []
    for m in mods:
        name = m.get("name") or ""
        if "光锥" in name and ("推荐" in name or "配装" in name or "搭配" in name):
            target_blobs.append(json.dumps(m, ensure_ascii=False))
    if not target_blobs:
        for m in mods:
            name = m.get("name") or ""
            if "配装" in name or "攻略" in name:
                target_blobs.append(json.dumps(m, ensure_ascii=False))
    if not target_blobs:
        return []

    blob = "\n".join(target_blobs)
    hits = []
    # 按光锥名长度降序匹配，记录首次出现位置
    for lc in sorted(path_cones, key=lambda x: -len(x["name"])):
        nm = lc["name"]
        if not nm:
            continue
        m = re.search(re.escape(nm), blob)
        if m:
            hits.append((m.start(), lc["id"]))
    hits.sort(key=lambda x: x[0])
    seen = set()
    out = []
    for _, lid in hits:
        if lid not in seen:
            seen.add(lid)
            out.append(lid)
    return out[:6]


def main():
    with open(os.path.join(RAW_DIR, "characters.json"), encoding="utf-8") as f:
        chars = json.load(f)
    with open(os.path.join(RAW_DIR, "light_cones.json"), encoding="utf-8") as f:
        cones = json.load(f)
    with open(os.path.join(RAW_DIR, "official", "avatars.json"), encoding="utf-8") as f:
        official = json.load(f).get("avatars", [])

    cones_by_path = {}
    cone_by_name = {}
    for lid, lc in cones.items():
        cones_by_path.setdefault(lc.get("path", ""), []).append(lc)
        cone_by_name[lc.get("name", "")] = lid

    tasks = []
    for av in official:
        cid = str(av.get("item_id", ""))
        wurl = av.get("wiki_url") or ""
        m = re.search(r"/content/(\d+)/", wurl)
        if cid in chars and m:
            tasks.append((cid, m.group(1), chars[cid].get("path", "")))

    print(f"拉取米游社 WIKI 光锥推荐（{len(tasks)} 名角色）...")
    recs = {}
    done = 0
    with ThreadPoolExecutor(max_workers=10) as pool:
        futs = {pool.submit(fetch_wiki_content, wid): (cid, path) for cid, wid, path in tasks}
        for fut in as_completed(futs):
            cid, path = futs[fut]
            content = fut.result()
            lids = extract_lc_ids(content, cones_by_path.get(path, []))
            if lids:
                recs[cid] = lids
            done += 1
            if done % 20 == 0 or done == len(tasks):
                print(f"  进度 {done}/{len(tasks)}（已命中 {len(recs)}）...", flush=True)

    # 开拓者兜底
    for cid, names in TRAILBLAZER_FALLBACK.items():
        if cid in chars and cid not in recs:
            lids = [cone_by_name[n] for n in names if n in cone_by_name]
            if lids:
                recs[cid] = lids

    payload = {
        "source": "米游社官方 WIKI 光锥推荐",
        "fetchedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "count": len(recs),
        "characters": dict(sorted(recs.items())),
    }
    os.makedirs(RAW_DIR, exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    print(f"写出 {OUT_PATH}（共 {len(recs)} 名角色有推荐光锥）")


if __name__ == "__main__":
    main()
