#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""抓取米游社官方「养成计算器」的开放目录数据，并与本地数据集交叉核对。

官方页面： https://act.mihoyo.com/sr/event/cultivation-tool/index.html#/tools/calculation
接口基址： https://act-api-takumi.mihoyo.com/event/rpgcultivate

实测结论（2026-11）：
  * GET /avatar/list     —— 无需登录，返回 89 个角色（官方不含开拓者 5 个形态）
  * GET /equipment/list  —— 无需登录，返回 172 个光锥
  * /calc/compute、/calc/avatar/detail、/calc/equipment/detail —— 需登录，匿名返回
    {"retcode":-100,"message":"请先登录（-100）"}；材料/经验计算在服务端，无法匿名取得。

用法：
  python scripts/fetch_official.py            # 联网抓取并缓存到 data/raw/official/
  python scripts/fetch_official.py --offline  # 只用缓存
"""
import argparse
import json
import os
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "official")
WEB = os.path.join(ROOT, "web")

API = "https://act-api-takumi.mihoyo.com/event/rpgcultivate"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/130.0 Safari/537.36",
    "x-rpc-lang": "zh-cn",
    "Referer": "https://act.mihoyo.com/",
    "Origin": "https://act.mihoyo.com",
    "Accept": "application/json, text/plain, */*",
}


def fetch(path):
    params = {"t": int(time.time() * 1000), "game": "hkrpg_cn"}
    url = API + path + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=40) as r:
        data = json.loads(r.read().decode("utf-8"))
    if data.get("retcode") != 0:
        raise RuntimeError(f"{path} retcode={data.get('retcode')} {data.get('message')}")
    return data["data"]


def load_or_fetch(name, path, offline):
    dst = os.path.join(RAW, name + ".json")
    if not offline:
        data = fetch(path)
        os.makedirs(RAW, exist_ok=True)
        with open(dst, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        print(f"  抓取 {path} → {os.path.relpath(dst, ROOT)}")
        return data
    if not os.path.exists(dst):
        sys.exit(f"缺少缓存 {dst}，去掉 --offline 先抓一次")
    with open(dst, encoding="utf-8") as f:
        return json.load(f)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true", help="只用 data/raw/official/ 缓存")
    args = ap.parse_args()

    avatars = load_or_fetch("avatars", "/avatar/list", args.offline)["avatars"]
    cones = load_or_fetch("equipment", "/equipment/list", args.offline)["list"]
    print(f"官方目录：角色 {len(avatars)} / 光锥 {len(cones)}")

    local_path = os.path.join(WEB, "data.json")
    if not os.path.exists(local_path):
        print("（本地 web/data.json 不存在，跳过交叉核对）")
        return 0
    with open(local_path, encoding="utf-8") as f:
        local = json.load(f)
    chars = {c["id"]: c for c in local["characters"]}
    lcs = {c["id"]: c for c in local["lightCones"]}
    off_ids = {a["item_id"]: a for a in avatars}
    off_lc = {c["item_id"]: c for c in cones}

    print("\n=== 角色 ===")
    missing = [a["item_name"] for i, a in off_ids.items() if i not in chars]
    extra = [(chars[i]["name"], i) for i in chars if i not in off_ids]
    print(f"官方有 / 本地无: {missing or '无'}")
    print(f"本地有 / 官方无: {extra or '无'}")
    bad = [(chars[i]["name"], chars[i]["rarity"], a["rarity"])
           for i, a in off_ids.items()
           if i in chars and str(chars[i]["rarity"]) != a["rarity"]]
    print(f"星级不一致: {bad or '无'}")

    print("\n=== 光锥 ===")
    missing_lc = [c["item_name"] for i, c in off_lc.items() if i not in lcs]
    extra_lc = [(lcs[i]["name"], i) for i in lcs if i not in off_lc]
    print(f"官方有 / 本地无: {missing_lc or '无'}")
    print(f"本地有 / 官方无: {extra_lc or '无'}")
    bad_lc = [(lcs[i]["name"], lcs[i]["rarity"], c["rarity"])
              for i, c in off_lc.items()
              if i in lcs and str(lcs[i]["rarity"]) != c["rarity"]]
    print(f"星级不一致: {bad_lc or '无'}")

    print("\n说明：官方 /calc/compute 等计算接口需登录（-100），材料与经验公式在服务端，")
    print("      本项目继续用解包材料数据 + 社区实测经验锚点。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
