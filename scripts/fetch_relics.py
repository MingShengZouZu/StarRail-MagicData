#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从 biligame 星穹铁道 wiki 抓遗器套装（含已弃用的「相关角色」字段），生成 data/raw/relic_wiki.json。

套装定义（图标、两/四件套属性）也在 Mar-7th/StarRailRes 的 relic_sets.json 里，
本脚本只负责 wiki 侧的套装效果与可读文本（「相关角色」仍抓但不参与构建），两边在 build.py 里按名称合并。

用法:
  python scripts/fetch_relics.py           # 联网抓取
  python scripts/fetch_relics.py --offline # 只读已有缓存
"""
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
OUT = os.path.join(RAW, "relic_wiki.json")
API = "https://wiki.biligame.com/sr/api.php"
UA = {"User-Agent": "StarRailData/1.0 (personal cultivation-material tool)"}


def get(url, tries=3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1 + i)
    raise last


def q(params):
    return API + "?" + urllib.parse.urlencode(params)


def category_members(cat="遗器"):
    d = get(q({
        "action": "query", "list": "categorymembers", "cmtitle": "Category:" + cat,
        "cmlimit": "500", "format": "json", "formatversion": "2",
    }))
    return [x["title"] for x in d["query"]["categorymembers"]]


def clean_links(s):
    s = re.sub(r"\[\[([^\]|]+)\|([^\]]+)\]\]", r"\2", s)
    s = re.sub(r"\[\[([^\]]+)\]\]", r"\1", s)
    s = re.sub(r"\{\{颜色\|[^|}]+\|([^}]+)\}\}", r"\1", s)
    s = re.sub(r"\{\{[^}]*\}\}", "", s)
    s = s.replace("'''", "").replace("<br>", " ").replace("<br/>", " ")
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    return re.sub(r"\s+", " ", s).strip()


def field(text, name):
    m = re.search(r"\|\s*" + name + r"\s*=\s*(.*?)(?=\n\||\n\}\}|$)", text, re.S)
    return clean_links(m.group(1)) if m else ""


def parse_page(title):
    d = get(q({
        "action": "parse", "page": title, "prop": "wikitext",
        "format": "json", "formatversion": "2",
    }))
    t = d.get("parse", {}).get("wikitext", "")
    if not t:
        return None
    name = field(t, "名称") or title
    return {
        "title": title,
        "name": name,
        "kind": field(t, "类别"),        # 隧洞遗器 / 位面饰品
        "set2": field(t, "两件套效果"),
        "set4": field(t, "四件套效果"),
        "source": field(t, "获取途径") or field(t, "获取方式"),
        "version": field(t, "实装版本"),
        "chars": [c.strip() for c in re.split(r"[、,，;；/]", field(t, "相关角色")) if c.strip()],
    }


def main():
    offline = "--offline" in sys.argv
    if offline:
        if not os.path.exists(OUT):
            sys.exit("没有缓存 data/raw/relic_wiki.json，先联网跑一次")
        d = json.load(open(OUT, encoding="utf-8"))
        print(f"离线缓存 {len(d['sets'])} 套，生成于 {d.get('fetchedAt')}")
        return

    os.makedirs(RAW, exist_ok=True)
    titles = category_members()
    print(f"分类「遗器」共 {len(titles)} 套")
    sets = []
    for i, title in enumerate(titles, 1):
        try:
            p = parse_page(title)
        except Exception as e:  # noqa: BLE001
            print(f"  [{i}/{len(titles)}] {title} 失败: {e}")
            continue
        if p:
            sets.append(p)
            if i % 10 == 0:
                print(f"  [{i}/{len(titles)}] …")
        time.sleep(0.15)

    covered = sum(1 for s in sets if s["chars"])
    print(f"抓到 {len(sets)} 套，其中 {covered} 套标了「角色标注（已弃用，不再参与构建）」")
    data = {
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "source": "https://wiki.biligame.com/sr/（遗器页面「角色标注（已弃用，不再参与构建）」字段）",
        "sets": sets,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(f"写出 {OUT} ({os.path.getsize(OUT)/1024:.0f} KB)")


if __name__ == "__main__":
    main()
