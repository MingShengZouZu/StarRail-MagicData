#!/usr/bin/env python3
"""StarRailData 数据构建脚本

从 Mar-7th/StarRailRes 拉取游戏数据，聚合成
「角色/光锥 -> 培养材料 -> 获取秘境」的前端数据文件，并下载图标做本地化打包。

用法:
    python scripts/build.py                  # 在线拉取 + 下载缺失图标
    python scripts/build.py --offline        # 使用 data/raw 下已有快照
    python scripts/build.py --no-icons       # 跳过图标下载
    python scripts/build.py --only trace     # 仅局部重建 web/trace-data.js（跳过 data.js 与图标）

输出:
    web/data.js                     window.SR_DATA = {...}
    web/trace-data.js               window.SR_TRACE / window.SR_TRACE_LAYOUT
    web/assets/icon/...             本地图标
"""
import argparse
from collections import Counter
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(ROOT, "data", "raw")
OUT_DIR = os.path.join(ROOT, "web")
BASE = "https://raw.githubusercontent.com/Mar-7th/StarRailRes/master/index_min/cn/"
ICON_BASE = "https://raw.githubusercontent.com/Mar-7th/StarRailRes/master/"
# GitHub raw 直连在国内常被掐，按顺序回退到镜像（都是同一份内容）
ICON_MIRRORS = [
    "https://ghproxy.net/https://raw.githubusercontent.com/Mar-7th/StarRailRes/master/",
    "https://cdn.jsdelivr.net/gh/Mar-7th/StarRailRes@master/",
    ICON_BASE,
]
RES_MIRRORS = [
    BASE,
    "https://ghproxy.net/https://raw.githubusercontent.com/Mar-7th/StarRailRes/master/index_min/cn/",
    "https://cdn.jsdelivr.net/gh/Mar-7th/StarRailRes@master/index_min/cn/",
]
FILES = ["characters.json", "character_promotions.json", "character_skills.json",
         "character_skill_trees.json", "items.json", "paths.json", "elements.json",
         "light_cones.json", "light_cone_promotions.json", "light_cone_ranks.json",
         "relic_sets.json", "properties.json"]

# 配装推荐（社区评分模型 Mar-7th/StarRailScore）：套装优先级 + 主副词条 + 权重
# 没有它也能构建，只是角色详情不显示「推荐配装」
SCORE_BASE = "https://raw.githubusercontent.com/Mar-7th/StarRailScore/master/config/"
SCORE_MIRRORS = [
    SCORE_BASE,
    "https://ghproxy.net/https://raw.githubusercontent.com/Mar-7th/StarRailScore/master/config/",
    "https://cdn.jsdelivr.net/gh/Mar-7th/StarRailScore@master/config/",
]
SCORE_FILES = {
    "score_relic_recommend.json": "AvatarRelicRecommend.json",
    "score_main_weight.json": "RelicMainAffixAvatarValue.json",
    "score_sub_weight.json": "RelicSubAffixAvatarValue.json",
}
RELIC_SLOTS = {"BODY": "躯干", "FOOT": "脚部", "NECK": "位面球", "OBJECT": "连结绳"}
# properties.json 里没有这三个权重键（只出现在 Score 配置里）
PROP_FALLBACK = {"HP": "生命值", "BreakDamage": "击破特攻", "DamageAddedRatio": "属性伤害提高"}

# ---------------------------------------------------------------- 等级经验
# 客户端解包数据里没有角色/光锥逐级经验表（属服务端配置），
# 这里用官方养成计算器（/calc/compute，登录后实测）锁定的两个端点锚定曲线，
# 段内按几何增长插值：
#   角色 1→80 = 5,800,000 EXP（1→70 = 3,037,000，正好 290 本漫游指南）
#   光锥 1→80 =   995,700 EXP（1→70 =   582,690，166 本提纯以太）
# 升级信用点与经验严格成比例：角色 ×0.1，光锥 ×0.5（晋阶信用点另计）
MAX_LEVEL = 80
SPLIT_LEVEL = 70                 # 分段点：1..69 与 70..79 各拟合一段
CHAR_EXP_TOTAL = 5_800_000
CHAR_EXP_HEAD = 3_037_000
LC_EXP_TOTAL = 995_700           # 5★ 光锥
LC_EXP_HEAD = 582_690
LC4_EXP_TOTAL = 663_800          # 4★ 光锥（5★ 的 2/3）
LC4_EXP_HEAD = 388_460
LC3_EXP_TOTAL = 398_280          # 3★ 光锥（5★ 的 2/5）
LC3_EXP_HEAD = 233_076
CHAR_CREDIT_RATE = 0.1
LC_CREDIT_RATE = 0.5

BOOKS = {
    "character": [("213", 20000), ("212", 5000), ("211", 1000)],   # 漫游指南 / 冒险记录 / 旅情见闻
    "lightcone": [("223", 6000), ("222", 2000), ("221", 500)],    # 提纯以太 / 凝缩以太 / 稀薄以太
}
PROMO_LEVELS = [20, 30, 40, 50, 60, 70]

CALYX_RE = re.compile(r"拟造花萼【(.+?)】")
CALYX_GOLD_RE = re.compile(r"拟造花萼（金）")
CALYX_RED_RE = re.compile(r"拟造花萼（赤）")
STAG_RE = re.compile(r"凝滞虚影【(.+?)】")
ECHO_RE = re.compile(r"历战余响【(.+?)】")
BALANCE_RE = re.compile(r"^突破至均衡等级\d+后，")
ENEMY_RE = re.compile(r"^(.+?)掉落$")


def fetch_file(dest: str, urls, remote: str = "", optional=False, force=False) -> None:
    """按镜像顺序下载到 data/raw/dest；force=True 时在线覆盖旧快照；optional 失败只提示不退出。"""
    path = os.path.join(RAW_DIR, dest)
    if not force and os.path.exists(path):
        return
    remote = remote or dest
    for base in urls:
        for attempt in range(2):
            try:
                with urllib.request.urlopen(base + remote, timeout=45) as r:
                    data = r.read()
                tmp = path + ".part"
                with open(tmp, "wb") as f:
                    f.write(data)
                os.replace(tmp, path)
                print(f"  OK {dest} ({len(data)/1024:.0f} KB)")
                return
            except Exception:  # noqa: BLE001
                time.sleep(0.4 * (attempt + 1))
    if optional:
        print(f"  [skip] {dest} 拉取失败" + ("（沿用已有快照）" if os.path.exists(path) else "（配装推荐将不显示）"))
        return
    sys.exit(f"[fetch] {dest} 失败")


def fetch_score(offline: bool) -> None:
    for local, remote in SCORE_FILES.items():
        path = os.path.join(RAW_DIR, local)
        if offline:
            if not os.path.exists(path):
                print(f"  [skip] 无 {local} 快照（配装推荐将不显示）")
            continue
        fetch_file(local, SCORE_MIRRORS, remote=remote, optional=True, force=True)


def fetch(offline: bool) -> None:
    os.makedirs(RAW_DIR, exist_ok=True)
    for name in FILES:
        path = os.path.join(RAW_DIR, name)
        if offline:
            if not os.path.exists(path):
                sys.exit(f"[offline] 缺少快照 {path}")
            continue
        fetch_file(name, RES_MIRRORS, force=True)
    fetch_score(offline)


def load(name):
    with open(os.path.join(RAW_DIR, name), encoding="utf-8") as f:
        return json.load(f)


# ---------------------------------------------------------------- 等级曲线
def _tail_ratio(r: float) -> float:
    """几何曲线里 split..80 段占总量的比例（单调递增，便于二分）。"""
    steps = MAX_LEVEL - 1                     # 1→80 共 79 级步
    num = r ** (SPLIT_LEVEL - 1) * (r ** (steps - SPLIT_LEVEL + 1) - 1)
    den = r ** steps - 1
    return num / den


def _quantize(weights, target: int):
    """按权重分配目标经验，取 10 的倍数并对末项回补残差，保证单调不减。"""
    s = sum(weights)
    vals = [int(round(target * w / s / 10.0)) * 10 for w in weights]
    vals[-1] += target - sum(vals)
    for i in range(1, len(vals)):
        if vals[i] < vals[i - 1]:
            vals[i] = vals[i - 1]
    vals[-1] += target - sum(vals)
    return vals


def skill_index(skills):
    """行迹技能节点本身没有名字或描述，用 character_skills.json 按图标匹配补上。
    同一图标可能被 MazeNormal（战斗普攻）复用，按类型优先级挑选。"""
    rank = {
        "Normal": 0, "BPSkill": 1, "Ultra": 2, "Talent": 3, "Maze": 4,
        "ElationDamage": 5, "MemospriteSkill": 5, "MemospriteTalent": 6, "MazeNormal": 9,
    }
    by_icon = {}
    for sid, sk in (skills or {}).items():
        ic = sk.get("icon")
        if not ic:
            continue
        old = by_icon.get(ic)
        if old is None or rank.get(sk.get("type"), 8) < rank.get(old.get("type"), 8):
            by_icon[ic] = sk
    return by_icon


def skill_name_index(skills):
    """按技能名称建索引，作为忆灵技等跨图标节点的回退匹配。"""
    by_name = {}
    for sid, sk in (skills or {}).items():
        nm = sk.get("name")
        if nm and sk.get("desc") and nm not in by_name:
            by_name[nm] = sk
    return by_name


def format_props_desc(props_list, props_map):
    """把小属性节点的 properties 列表格式化为具体效果描述（如「暴击伤害提高 5.3%」）。"""
    parts = []
    for pr in props_list or []:
        ptype = pr.get("t") or pr.get("type") or ""
        val = pr.get("v") if "v" in pr else pr.get("value")
        if not ptype or val is None:
            continue
        meta = (props_map or {}).get(ptype, {})
        pname = meta.get("name") or ptype
        if meta.get("percent"):
            num = f"{round(float(val) * 100, 1):g}%"
            parts.append(f"{pname} {num}" if pname.endswith("提高") else f"{pname}提高 {num}")
        else:
            num = f"{round(float(val), 1):g}"
            unit = "点" if pname == "速度" else ""
            parts.append(f"{pname}提高 {num}{unit}")
    return "，".join(parts)


def trace_nodes(tree_ids, trees, by_icon=None, by_name=None, props_map=None):
    """把行迹节点整理成前端画图用的结构（含逐级材料、完整效果描述与节点类型）。"""
    out = []
    for tid in sorted(tree_ids):
        node = trees.get(tid)
        if not node:
            continue
        levels = []
        for lv in node.get("levels", []):
            raw_mats = sum_mats(lv.get("materials")) or {}
            mats = {k: v for k, v in raw_mats.items() if k != "2"}
            levels.append({
                "p": lv.get("promotion", 0),
                "l": lv.get("level", 0),
                "c": raw_mats.get("2", 0),
                "m": mats,
                "props": [{"t": pr.get("type"), "v": pr.get("value")} for pr in (lv.get("properties") or [])],
            })
        icon = node.get("icon", "")
        anchor = node.get("anchor", "")
        raw_name = node.get("name", "")
        raw_desc = node.get("desc", "")
        lv0_props = (levels[0].get("props") if levels else []) or []

        sk = None
        if not raw_desc and not lv0_props:
            sk = (by_icon or {}).get(icon) or (by_name or {}).get(raw_name)

        # 欢愉技节点在 skill_trees 里只写占位名「欢愉技」，用 character_skills 里的正式技能名替换
        if sk and (not raw_name or raw_name == "欢愉技"):
            name = sk.get("name", "") or raw_name
        else:
            name = raw_name or (sk or {}).get("name", "") or ""

        desc = raw_desc or (sk or {}).get("desc", "") or ""
        if not desc and lv0_props:
            desc = format_props_desc(lv0_props, props_map)

        ntype = (sk or {}).get("type_text", "")
        if not ntype:
            if lv0_props:
                ntype = "属性加成"
            elif anchor in ("Point06", "Point07", "Point08"):
                ntype = "额外能力"
            elif anchor in ("Point21", "Point23"):
                ntype = "固有行迹"

        out.append({
            "id": tid,
            "anchor": anchor,
            "name": name,
            "type": ntype,
            "desc": desc,
            "params": node.get("params", []) or (sk or {}).get("params", []) or [],
            "max": node.get("max_level", 1),
            "icon": icon,
            "pre": node.get("pre_points", []) or [],
            "levels": levels,
        })
    return out


def sum_mats(mats):
    acc = {}
    for m in (mats or []):
        acc[m["id"]] = acc.get(m["id"], 0) + m.get("num", 0)
    return acc


def level_curve(total: int, head: int):
    """返回 cum[0..80]：cum[L] = 从 1 级升到 L 级所需经验。"""
    frac = (total - head) / total
    lo, hi = 1.0001, 1.5
    for _ in range(200):
        mid = (lo + hi) / 2
        if _tail_ratio(mid) < frac:
            lo = mid
        else:
            hi = mid
    r = (lo + hi) / 2
    w = [r ** (L - 1) for L in range(1, MAX_LEVEL)]      # 79 个级步
    head_w, tail_w = w[:SPLIT_LEVEL - 1], w[SPLIT_LEVEL - 1:]
    per_level = _quantize(head_w, head) + _quantize(tail_w, total - head)
    cum = [0] * (MAX_LEVEL + 1)          # cum[L] = 从 1 级升到 L 级所需经验
    for L in range(2, MAX_LEVEL + 1):
        cum[L] = cum[L - 1] + per_level[L - 2]
    return cum, per_level


def book_combo(exp: int, books):
    """按大→小贪心折算经验书，返回 (组合, 余数)。"""
    out, left = [], exp
    for iid, val in books:
        n = left // val
        if n:
            out.append({"id": iid, "count": n})
            left -= n * val
    return out, left


def level_payload(cum, per_level, rate, books):
    exp = cum[-1]
    combo, left = book_combo(exp, books)
    return {"exp": exp, "credits": int(round(exp * rate)),
            "books": combo, "rest": left, "cum": cum}


# ---------------------------------------------------------------- 材料解析
def parse_sources(come_from):
    """把 mihoyo 的 come_from 文本解析成结构化来源列表。"""
    out = []
    seen = set()
    for raw in come_from or []:
        s = BALANCE_RE.sub("", raw.strip())     # 去掉「突破至均衡等级N后，」前缀
        if not s:
            continue
        entry = None
        m = CALYX_RE.search(s)
        if m:
            entry = {"kind": "calyx", "place": m.group(1),
                     "text": f"拟造花萼 · {m.group(1)}"}
        elif CALYX_GOLD_RE.search(s):
            entry = {"kind": "calyx_gold", "place": "",
                     "text": "拟造花萼（金）· 各处信用点/经验花萼"}
        elif CALYX_RED_RE.search(s):
            entry = {"kind": "calyx", "place": "",
                     "text": "拟造花萼（赤）· 各处行迹材料花萼"}
        elif STAG_RE.search(s):
            p = STAG_RE.search(s).group(1)
            entry = {"kind": "stagnant", "place": p,
                     "text": f"凝滞虚影 · {p}"}
        elif ECHO_RE.search(s):
            p = ECHO_RE.search(s).group(1)
            entry = {"kind": "echo", "place": p,
                     "text": f"历战余响 · {p}"}
        elif "材料合成" in s or "材料置换" in s:
            entry = {"kind": "synth", "place": "", "text": "万能合成机 · 合成/置换"}
        elif "积分奖励" in s:
            entry = {"kind": "score", "place": "", "text": s}
        elif "星芒兑换" in s or "余烬兑换" in s or "无名勋礼" in s:
            entry = {"kind": "shop", "place": "", "text": s}
        elif "模拟宇宙" in s or "差分宇宙" in s:
            entry = {"kind": "su", "place": "", "text": s}
        elif "任务奖励" in s or "等级奖励" in s:
            entry = {"kind": "quest", "place": "", "text": s}
        else:
            m = ENEMY_RE.match(s)
            if m:
                entry = {"kind": "enemy", "place": m.group(1),
                         "text": m.group(1) + " 掉落"}
            else:
                entry = {"kind": "other", "place": "", "text": s}
        key = (entry["kind"], entry["place"], entry["text"])
        if key not in seen:
            seen.add(key)
            out.append(entry)

    order = {"stagnant": 0, "calyx": 1, "echo": 2, "enemy": 3, "su": 4,
             "calyx_gold": 5, "score": 6, "shop": 7, "quest": 8, "synth": 9, "other": 10}
    out.sort(key=lambda e: order.get(e["kind"], 11))
    return out


def merge(dst, materials):
    for m in materials or []:
        dst[m["id"]] = dst.get(m["id"], 0) + int(m["num"])


def promo_stages(materials_list):
    """7 段（末段空）→ 6 次晋阶；信用点单独拆出。"""
    stages = []
    for i, stage in enumerate(materials_list[:len(PROMO_LEVELS)]):
        acc = {}
        merge(acc, stage)
        credits = acc.pop("2", 0)
        stages.append({"level": PROMO_LEVELS[i], "credits": credits, "mats": acc})
    return stages


# 材料 sub_type -> (前端分类, 展示顺序)
KIND = {
    "AvatarRank": ("stagnant", 0),        # 凝滞虚影 BOSS 晋阶材料
    "TracePath": ("calyx", 1),            # 拟造花萼 行迹材料
    "WeeklyMonsterDrop": ("weekly", 2),   # 历战余响 周本材料
    "CommonMonsterDrop": ("enemy", 3),    # 敌人掉落
    "Virtual": ("credits", 4),
    "AvatarExp": ("exp", 5),
    "EquipmentExp": ("exp", 5),
}


# ---------------------------------------------------------------- 图标本地化
RATES = {
    "note": "刷取次数按「每次期望」折算；默认取 biligame 维基 均衡5 档（均衡6 略高），页面参数可改。",
    "stamina": {"calyx": 10, "stagnant": 30, "echo": 30},
    "calyx": {
        "trace": {"purple": 0.155, "blue": 1.0, "green": 1.25},
        "exp": {"character": 45000, "lightcone": 11250},
        "credits": 24000,
    },
    "stagnant": {"perRun": 5},
    "echo": {"perRun": 3.5, "weeklyCap": 3},
}


ICON_MAX = 128
ICON_KEEP_BYTES = 25 * 1024
WEBP_IMAGE_PREFIXES = (
    "image/character_preview/",
    "image/light_cone_preview/",
    "image/character_portrait/",
    "image/light_cone_portrait/",
)


def to_webp_rel(rel: str) -> str:
    """将立绘/半身预览图路径后缀统一映射为 .webp（保留完整 Alpha 通道并大幅减小体积）。"""
    if rel and rel.lower().endswith(".png") and rel.startswith(WEBP_IMAGE_PREFIXES):
        return rel[:-4] + ".webp"
    return rel


def download_icons(rels, workers=16):
    """并发下载缺失图标（串行太慢：单个文件经镜像约 1s）。"""
    from concurrent.futures import ThreadPoolExecutor, as_completed

    rels = sorted(r for r in rels if r)
    todo = []
    skipped = 0
    for rel in rels:
        dst = os.path.join(OUT_DIR, "assets", rel.replace("/", os.sep))
        alt_png = (dst[:-5] + ".png") if dst.lower().endswith(".webp") else None
        if (os.path.exists(dst) and os.path.getsize(dst) > 0) or (
            alt_png and os.path.exists(alt_png) and os.path.getsize(alt_png) > 0
        ):
            skipped += 1
        else:
            todo.append(rel)
    print(f"\n下载图标到 web/assets ...（待下 {len(todo)} / 已有 {skipped}）")
    if not todo:
        print("  图标：全部已存在")
        return

    def fetch(rel):
        remote_rel = (rel[:-5] + ".png") if rel.lower().endswith(".webp") else rel
        dst = os.path.join(OUT_DIR, "assets", remote_rel.replace("/", os.sep))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        for base in ICON_MIRRORS:
            url = base + urllib.parse.quote(remote_rel)
            for _ in range(2):
                try:
                    with urllib.request.urlopen(url, timeout=20) as r:
                        data = r.read()
                    tmp = dst + ".part"
                    with open(tmp, "wb") as f:
                        f.write(data)
                    os.replace(tmp, dst)
                    return rel, True
                except Exception:  # noqa: BLE001
                    time.sleep(0.2)
        return rel, False

    got = failed = done = 0
    bad = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(fetch, rel) for rel in todo]
        for fut in as_completed(futures):
            rel, ok = fut.result()
            done += 1
            if ok:
                got += 1
            else:
                failed += 1
                bad.append(rel)
            if done % 10 == 0 or done == len(todo):
                print(f"  图标 {done}/{len(todo)} ...", flush=True)
    if bad:
        print(f"  失败 {len(bad)} 个，例如：{bad[:5]}")
    print(f"  图标：新增 {got} / 已存在 {skipped} / 失败 {failed}")


def optimize_icons():
    """压缩 web/assets/ 下全部图片（常规小图标 128px 256 色 PNG；立绘/半身预览图转高画质带透明通道 WebP，多线程加速）。"""
    try:
        import io
        from concurrent.futures import ThreadPoolExecutor
        from PIL import Image
    except ImportError:
        print("  [icon] 未安装 Pillow，跳过压缩（pip install pillow）")
        return
    root = os.path.join(OUT_DIR, "assets")
    if not os.path.isdir(root):
        return
    bg_dir = os.path.normpath(os.path.join(root, "bg"))
    path_dir = os.path.normpath(os.path.join(root, "icon", "path"))
    preview_dirs = {
        os.path.normpath(os.path.join(root, "image", "light_cone_preview")),
        os.path.normpath(os.path.join(root, "image", "character_preview")),
    }
    portrait_dirs = {
        os.path.normpath(os.path.join(root, "image", "character_portrait")),
        os.path.normpath(os.path.join(root, "image", "light_cone_portrait")),
    }
    PREVIEW_MAX = 380
    PORTRAIT_MAX = 1024
    tasks = []
    for dirpath, _, files in os.walk(root):
        norm_dir = os.path.normpath(dirpath)
        keep_res = (norm_dir == bg_dir or norm_dir.startswith(bg_dir + os.sep))
        is_preview = norm_dir in preview_dirs
        is_portrait = norm_dir in portrait_dirs
        is_truecolor = is_preview or is_portrait
        for name in files:
            if not name.lower().endswith(".png"):
                continue
            no_resize = keep_res or (norm_dir == path_dir and not name.endswith("Small.png"))
            max_dim = PORTRAIT_MAX if is_portrait else (PREVIEW_MAX if is_preview else ICON_MAX)
            tasks.append((os.path.join(dirpath, name), is_truecolor, no_resize, max_dim))

    def process_one(job):
        p, is_truecolor, no_resize, max_dim = job
        try:
            size = os.path.getsize(p)
            with Image.open(p) as im:
                need_resize = (not no_resize) and (im.width > max_dim or im.height > max_dim)
                if is_truecolor:
                    work = im.convert("RGBA")
                    if need_resize:
                        work.thumbnail((max_dim, max_dim), Image.LANCZOS)
                    buf = io.BytesIO()
                    work.save(buf, "WEBP", quality=90, method=4)
                    data = buf.getvalue()
                    webp_p = p[:-4] + ".webp"
                    with open(webp_p, "wb") as f:
                        f.write(data)
                    os.chmod(p, 0o666)
                    os.remove(p)
                    return size, len(data), 1
                if im.mode == "P" and not need_resize:
                    return 0, 0, 0
                work = im.convert("RGBA")
                if need_resize:
                    work.thumbnail((max_dim, max_dim), Image.LANCZOS)
                q = work.quantize(colors=256, method=Image.Quantize.FASTOCTREE)
                buf = io.BytesIO()
                q.save(buf, "PNG", optimize=True, compress_level=9)
                data = buf.getvalue()
            if len(data) < size:
                os.chmod(p, 0o666)
                with open(p, "wb") as f:
                    f.write(data)
                return size, len(data), 1
        except Exception:  # noqa: BLE001
            pass
        return 0, 0, 0

    before = after = n = 0
    workers = min(8, (os.cpu_count() or 4))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for b, a, c in pool.map(process_one, tasks):
            before += b
            after += a
            n += c
    if n:
        print(f"  图片优化：{n} 个，{before/1048576:.2f} MB → {after/1048576:.2f} MB（-{(1-after/before)*100:.1f}%）")


# ---------------------------------------------------------------- JSON / API 导出
def _dump(path, obj, compact=True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False,
                  separators=(",", ":") if compact else None,
                  indent=None if compact else 2)


def write_api(payload, split=False):
    """导出纯 JSON；split=True 时额外写按实体拆分的静态 API。"""
    _dump(os.path.join(OUT_DIR, "data.json"), payload)
    if not split:
        print("写出 web/data.json（拆分 API 未生成，需要时加 --api）")
        return
    root = os.path.join(OUT_DIR, "api")
    _dump(os.path.join(root, "characters.json"), {
        "meta": payload["meta"],
        "characters": payload["characters"],
    })
    _dump(os.path.join(root, "light-cones.json"), {
        "meta": payload["meta"],
        "lightCones": payload["lightCones"],
    })
    _dump(os.path.join(root, "items.json"), {
        "meta": payload["meta"],
        "items": payload["items"],
    })
    _dump(os.path.join(root, "curves.json"), {
        "meta": payload["meta"],
        "curves": payload["curves"],
    })

    for c in payload["characters"]:
        _dump(os.path.join(root, "characters", c["id"] + ".json"), c)
    for lc in payload["lightCones"]:
        _dump(os.path.join(root, "light-cones", lc["id"] + ".json"), lc)

    _dump(os.path.join(root, "index.json"), {
        "schemaVersion": payload["meta"]["schemaVersion"],
        "generatedAt": payload["meta"]["generatedAt"],
        "counts": payload["meta"]["counts"],
        "endpoints": {
            "all": "../data.json",
            "characters": "characters.json",
            "lightCones": "light-cones.json",
            "items": "items.json",
            "curves": "curves.json",
            "character": "characters/<id>.json",
            "lightCone": "light-cones/<id>.json",
        },
        "accuracy": payload["meta"]["accuracy"],
    })
    n = 2 + 4 + len(payload["characters"]) + len(payload["lightCones"])
    print(f"写出 web/api/（{n} 个 JSON）与 web/data.json")


# ---------------------------------------------------------------- 配装推荐
def _prop_names():
    """属性 id → 中文名（properties.json 缺的键用 PROP_FALLBACK 补）。"""
    try:
        props = load("properties.json")
    except Exception:  # noqa: BLE001
        props = {}
    names = {k: (v.get("name") or k) for k, v in props.items()}
    for k, v in PROP_FALLBACK.items():
        names.setdefault(k, v)
    return names


def attach_relic_rec(out_chars, set_names):
    """把 StarRailScore 的推荐配装合并进角色；缺数据时静默跳过。"""
    try:
        recs = load("score_relic_recommend.json")
        main_w = load("score_main_weight.json")
        sub_w = load("score_sub_weight.json")
    except Exception:  # noqa: BLE001
        print("  配装推荐：无快照，跳过")
        return 0
    names = _prop_names()
    mw = {str(x.get("AvatarID")): x for x in main_w}
    sw = {str(x.get("AvatarID")): x for x in sub_w}
    by_id = {str(c["id"]): c for c in out_chars}
    hit = 0
    for r in recs:
        aid = str(r.get("AvatarID"))
        c = by_id.get(aid)
        if c is None and aid.isdigit() and int(aid) % 2 == 0 and int(aid) > 8000:
            c = by_id.get(str(int(aid) - 1))        # 开拓者男女主同一形态材料相同
        if c is None or "relicRec" in c:
            continue

        def pname(t):
            return names.get(t, t)

        weights = mw.get(aid, {})
        main = {}
        for slot, label in RELIC_SLOTS.items():
            rows = [p for p in (r.get("PropertyList") or []) if p.get("RelicType") == slot]
            lst = [pname(p.get("PropertyType")) for p in rows if p.get("PropertyType")]
            lst.sort(key=lambda n: -(_weight_of(weights, names, n) or 0.0))
            main[label] = _dedupe(lst)

        subs = []
        for t in r.get("SubAffixPropertyList") or []:
            w = _weight_of(sw.get(aid, {}), names, pname(t))
            subs.append({"name": pname(t), "weight": w})

        c["relicRec"] = {
            "sets4": [{"id": str(i), "name": set_names.get(str(i), f"未知套装({i})")}
                      for i in _dedupe([str(x) for x in r.get("Set4IDList") or []])],
            "sets2": [{"id": str(i), "name": set_names.get(str(i), f"未知套装({i})")}
                      for i in _dedupe([str(x) for x in r.get("Set2IDList") or []])],
            "main": main,
            "sub": subs,
        }
        hit += 1
    print(f"  配装推荐：{hit} 个角色")
    return hit


def attach_lc_rec(out_chars, out_cones):
    """把 data/raw/lc_recommend.json 的推荐光锥列表合并进角色；缺快照时静默跳过。"""
    p = os.path.join(RAW_DIR, "lc_recommend.json")
    if not os.path.isfile(p):
        print("  光锥推荐：无快照，跳过")
        return 0
    try:
        raw = load("lc_recommend.json")
    except Exception:  # noqa: BLE001
        return 0
    rec_map = raw.get("characters", {}) if isinstance(raw, dict) else {}
    cone_by_id = {str(lc["id"]): lc for lc in out_cones}
    hit = 0
    for c in out_chars:
        lids = rec_map.get(str(c["id"])) or []
        items = [{"id": str(i), "name": cone_by_id[str(i)]["name"]}
                 for i in lids if str(i) in cone_by_id]
        if items:
            c["lcRec"] = items
            hit += 1
    print(f"  光锥推荐：{hit} 个角色")
    return hit


def _dedupe(seq):
    out = []
    for x in seq:
        if x not in out:
            out.append(x)
    return out


def _weight_of(row, names, label):
    """权重表里既有 id 键也有中文名键？统一按「标签反查 id」后再取。"""
    for k, v in row.items():
        if k == "AvatarID":
            continue
        if names.get(k, k) == label:
            return v
    return None


# 加强版（1xxxx）部分角色额外能力与原图标语义互换的映射（仅修正图标路径使其与描述一致）
BUFF_ICON_SWAP = {
    "1205": {  # 刃加强后：Point06 无尽形寿改为终结技血池（对应剑图标），Point07 吞忍百死改为受治疗加成（对应治疗图标）
        "Point06": "icon/skill/1205_skilltree2.png",
        "Point07": "icon/skill/1205_skilltree1.png",
    },
}

TRACE_UNPACK_JS = (
    '(function(P,L){'
    'const S=P.S,'
    'Lv=P.L.map(a=>a.map(e=>e?{p:e[0],l:e[1],c:e[2],m:e[3]||{}}:{p:0,l:0,c:0,m:{}})),'
    'ic=s=>s.startsWith("p/")?"icon/property/"+s.slice(2)+".png":s.startsWith("s/")?"icon/skill/"+s.slice(2)+".png":s,'
    'ds=v=>typeof v==="number"?S[v]:v,'
    'fx=(c,x)=>/^\\d{3}$/.test(x)?c+x:x,'
    'un=(c,r)=>({id:fx(c,r[0]),anchor:typeof r[1]==="number"?"Point"+String(r[1]).padStart(2,"0"):r[1],'
    'name:ds(r[2]),type:ds(r[3]),desc:ds(r[4]),icon:ic(r[5]),levels:Lv[r[6]],'
    'max:r[7]!=null?r[7]:1,pre:(r[8]||[]).map(p=>fx(c,p)),params:r[9]||[]}),'
    'T={};'
    'for(const[c,v]of Object.entries(P.C)){'
    'const ns=v[1].map(r=>un(c,r));'
    'T[c]=v[2]?{id:c,name:v[0],hasBuff:true,nodes:ns,baseNodes:v[2].map(r=>typeof r==="number"?ns[r]:un(c,r))}:'
    '{id:c,name:v[0],nodes:ns};'
    '}'
    'window.SR_TRACE=T;window.SR_TRACE_LAYOUT=L;'
    '})('
)


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description="StarRailData 数据构建脚本")
    parser.add_argument("--offline", action="store_true", help="使用 data/raw 下已有快照（不联网）")
    parser.add_argument("--no-icons", action="store_true", help="跳过图标下载")
    parser.add_argument("--icons", action="store_true", help="离线模式下仍强制补齐缺失图标")
    parser.add_argument("--api", action="store_true", help="额外按实体拆分写出 web/api/")
    parser.add_argument("--only", choices=("all", "trace"), default="all",
                        help="局部重建目标：all（默认全量）或 trace（仅重建 web/trace-data.js）")
    return parser.parse_args(argv)


def disambiguate_chars(out_chars):
    """重名消歧：开拓者占位名 {NICKNAME}；男女主同形态去重；同名多形态追加命途/属性后缀。"""
    out_chars.sort(key=lambda x: (-x["rarity"], x["id"]))
    for c in out_chars:
        if not c["name"].strip() or "NICKNAME" in c["name"]:
            c["name"] = "开拓者"

    uniq, kept = [], set()
    for c in out_chars:
        key = (c["name"], c["path"], c["element"])
        if key in kept:          # 男女主 / 重复形态，材料完全相同
            continue
        kept.add(key)
        uniq.append(c)

    for suffix in ("path", "element"):
        groups = {}
        for c in uniq:
            groups.setdefault(c["name"], []).append(c)
        for name, group in groups.items():
            if len(group) < 2:
                continue
            for c in group:
                c["name"] = f"{name}·{c[suffix]}" if not name.endswith("·" + c[suffix]) else name

    uniq.sort(key=lambda x: (-x["rarity"], x["id"]))
    return uniq


def resolve_character_roster(chars, paths, elements):
    """轻量角色名录（仅含 id/name/rarity/path/element），供 --only trace 局部重建使用。"""
    roster = []
    for cid, c in chars.items():
        path = paths.get(c["path"], {})
        ele = elements.get(c["element"], {})
        roster.append({
            "id": cid,
            "name": c["name"],
            "rarity": c.get("rarity", 4),
            "path": path.get("name", c["path"]),
            "element": ele.get("name", c["element"]),
        })
    return disambiguate_chars(roster)


def build_characters(chars, promos, trees, paths, elements, char_level):
    used = set()
    out_chars = []
    for cid, c in chars.items():
        # 老角色 skill_trees 里混入 11xxxxxx 形态变体节点，只保留本体节点
        tree_ids = [t for t in c.get("skill_trees", []) if t.startswith(cid)]
        promo = promos.get(cid, {})
        stages = promo_stages(promo.get("materials", []))

        asc, asc_credits = {}, 0
        for st in stages:
            asc_credits += st["credits"]
            merge(asc, [{"id": k, "num": v} for k, v in st["mats"].items()])

        trace, trace_credits = {}, 0
        for tid in tree_ids:
            node = trees.get(tid)
            if not node:
                continue
            for lv in node.get("levels", []):
                acc = {}
                merge(acc, lv.get("materials"))
                trace_credits += acc.pop("2", 0)
                merge(trace, [{"id": k, "num": v} for k, v in acc.items()])

        used.update(asc)
        used.update(trace)

        path = paths.get(c["path"], {})
        ele = elements.get(c["element"], {})
        out_chars.append({
            "id": cid,
            "name": c["name"],
            "rarity": c.get("rarity", 4),
            "path": path.get("name", c["path"]),
            "pathId": c["path"],
            "pathIcon": path.get("icon_small", ""),
            "element": ele.get("name", c["element"]),
            "elementColor": ele.get("color", "#888"),
            "icon": c.get("icon", ""),
            "preview": to_webp_rel(c.get("preview", "")),
            "portrait": to_webp_rel(c.get("portrait", "")),
            "asc": {"credits": asc_credits, "mats": asc, "stages": stages},
            "trace": {"credits": trace_credits, "mats": trace},
            "level": {"exp": char_level["exp"], "credits": char_level["credits"],
                      "books": char_level["books"], "rest": char_level["rest"]},
            "totalCredits": asc_credits + trace_credits + char_level["credits"],
        })

    return disambiguate_chars(out_chars), used


def build_light_cones(cones, cone_promos, paths, lc_levels, cone_ranks=None):
    used = set()
    out_cones = []
    cone_ranks = cone_ranks or {}
    for lid, lc in cones.items():
        promo = cone_promos.get(lid, {})
        stages = promo_stages(promo.get("materials", []))
        asc, asc_credits = {}, 0
        for st in stages:
            asc_credits += st["credits"]
            merge(asc, [{"id": k, "num": v} for k, v in st["mats"].items()])
        used.update(asc)
        path = paths.get(lc.get("path", ""), {})
        rk = cone_ranks.get(lid) or {}
        rarity = lc.get("rarity", 4)
        lc_level = lc_levels.get(rarity, lc_levels[5]) if isinstance(lc_levels, dict) and 5 in lc_levels else lc_levels
        entry = {
            "id": lid,
            "name": lc.get("name", lid),
            "rarity": rarity,
            "path": path.get("name", lc.get("path", "")),
            "pathId": lc.get("path", ""),
            "pathIcon": path.get("icon_small", ""),
            "icon": lc.get("icon", ""),
            "preview": to_webp_rel(lc.get("preview", "")),
            "portrait": to_webp_rel(lc.get("portrait", "")),
            "desc": (lc.get("desc") or "").strip(),
            "asc": {"credits": asc_credits, "mats": asc, "stages": stages},
            "level": {"exp": lc_level["exp"], "credits": lc_level["credits"],
                      "books": lc_level["books"], "rest": lc_level["rest"]},
            "totalCredits": asc_credits + lc_level["credits"],
        }
        if rk.get("skill") or rk.get("desc"):
            entry["skill"] = {
                "name": rk.get("skill") or "",
                "desc": rk.get("desc") or "",
                "params": rk.get("params") or [],
            }
        out_cones.append(entry)
    out_cones.sort(key=lambda x: (-x["rarity"], x["id"]))
    return out_cones, used


def build_items(items, used):
    book_ids = {iid for group in BOOKS.values() for iid, _ in group}
    out_items = {}
    for iid in used | book_ids:
        it = items.get(iid, {})
        sub = it.get("sub_type", "")
        kind, _ = KIND.get(sub, ("other", 9))
        if iid == "241":
            kind = "trace_stone"     # 命运的足迹
        out_items[iid] = {
            "name": it.get("name", iid),
            "rarity": it.get("rarity", 1),
            "subType": sub,
            "kind": kind,
            "icon": it.get("icon", ""),
            "sources": parse_sources(it.get("come_from")),
        }
    return out_items


def build_relics(out_chars):
    """遗器：套装定义（relic_sets.json）+ 套装效果（wiki 抓取）+ 角色配装推荐。"""
    relics = []
    wiki_path = os.path.join(RAW_DIR, "relic_wiki.json")
    if os.path.exists(wiki_path):
        wiki = load("relic_wiki.json").get("sets", [])
        sets = load("relic_sets.json")
        by_name = {v.get("name"): (k, v) for k, v in sets.items()}
        for w in wiki:
            hit = by_name.get(w["name"])
            kind = w.get("kind") or ""
            raw_set4 = w.get("set4") or ""
            source = w.get("source") or ""
            if kind == "位面饰品":
                if not source and "获取方式=" in raw_set4:
                    source = raw_set4.split("获取方式=", 1)[1].strip()
                set4 = ""
            else:
                set4 = raw_set4
            relics.append({
                "id": hit[0] if hit else "",
                "name": w["name"],
                "kind": kind,
                "set2": w.get("set2") or "",
                "set4": set4,
                "source": source,
                "version": w.get("version") or "",
                "icon": (hit[1].get("icon") if hit else "") or "",
            })
        order = {"隧洞遗器": 0, "位面饰品": 1}
        relics.sort(key=lambda r: (order.get(r["kind"], 9), r["name"]))
        print(f"遗器 {len(relics)} 套")
        set_names = {str(k): v.get("name") for k, v in sets.items()}
        attach_relic_rec(out_chars, set_names)
    else:
        print("跳过遗器：缺少 data/raw/relic_wiki.json（先跑 scripts/fetch_relics.py）")
    return relics


def build_payload(out_chars, out_cones, out_items, relics, paths, elements, char_cum, lc_cum, lc4_cum=None, lc3_cum=None):
    return {
        "meta": {
            "schemaVersion": 1,
            "generatedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
            "source": "https://github.com/Mar-7th/StarRailRes",
            "license": "数据 AGPL-3.0（Mar-7th/StarRailRes），本站代码 MIT",
            "iconBase": "assets/",
            "maxLevel": MAX_LEVEL,
            "promoLevels": PROMO_LEVELS,
            "counts": {"characters": len(out_chars), "lightCones": len(out_cones),
                       "items": len(out_items), "relics": len(relics)},
            "note": "晋阶/行迹材料来自游戏解包数据；等级经验为官方养成计算器口径端点 + 段内插值。",
            "accuracy": {
                "asc": {"level": "exact", "desc": "晋阶材料与晋阶信用点逐阶来自游戏解包数据"},
                "trace": {"level": "exact", "desc": "行迹材料、信用点、命运的足迹来自游戏解包数据"},
                "levelExp": {"level": "anchored",
                             "desc": "端点取自官方养成计算器：角色 1→70 = 3,037,000、70→80 = 2,763,000（1→80 = 5,800,000，"
                                     "即整 290 本漫游指南）；光锥 1→70 = 582,690、70→80 = 413,010（1→80 = 995,700，整 166 本提纯以太）。"
                                     "段内几何插值，误差约 ±2%"},
                "levelCredits": {"level": "derived",
                                 "desc": "= 等级经验 × 0.1（角色）/ × 0.5（光锥）；角色合计 580,000 与官方一致，光锥 497,850 与官方 498,000 差 0.03%"},
                "official": {"level": "verified", "desc": "与 act-api-takumi 养成计算器逐项比对：晋阶材料/信用点、行迹材料、1→80 信用点 888,000、经验书 290 本全部一致"},
                "conflict": "光锥 70→80 经验存在 413,010（66game）与 416,500（9game）两说；官方计算器按整本折算给出 413,010–414,000 区间，本数据取 413,010",
            },
        },
        "paths": {k: {"name": v.get("name"), "icon": v.get("icon_small", ""), "emblem": v.get("icon", "")} for k, v in paths.items()},
        "elements": {k: {"name": v.get("name"), "color": v.get("color", "#888")} for k, v in elements.items()},
        "curves": {
            "character": {"cum": char_cum, "creditsRate": CHAR_CREDIT_RATE,
                          "anchors": [CHAR_EXP_HEAD, CHAR_EXP_TOTAL],
                          "books": [list(b) for b in BOOKS["character"]]},
            "lightcone": {"cum": lc_cum, "creditsRate": LC_CREDIT_RATE,
                          "anchors": [LC_EXP_HEAD, LC_EXP_TOTAL],
                          "books": [list(b) for b in BOOKS["lightcone"]]},
            "lightcone4": {"cum": lc4_cum or lc_cum, "creditsRate": LC_CREDIT_RATE,
                           "anchors": [LC4_EXP_HEAD, LC4_EXP_TOTAL],
                           "books": [list(b) for b in BOOKS["lightcone"]]},
            "lightcone3": {"cum": lc3_cum or lc_cum, "creditsRate": LC_CREDIT_RATE,
                           "anchors": [LC3_EXP_HEAD, LC3_EXP_TOTAL],
                           "books": [list(b) for b in BOOKS["lightcone"]]},
        },
        "items": out_items,
        "relics": relics,
        "characters": out_chars,
        "lightCones": out_cones,
        "rates": RATES,
    }


def write_main_data(payload, split_api=False):
    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, "data.js")
    with open(out, "w", encoding="utf-8") as f:
        f.write("// 自动生成，请勿手改。构建脚本: scripts/build.py\n")
        f.write("window.SR_DATA = ")
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    print(f"\n写出 {out} ({os.path.getsize(out)/1024:.0f} KB)")
    write_api(payload, split=split_api)


def normalize_buff_nodes(nodes_list, cid, buff_cid):
    """把 1xxxx 加强版节点的 id/pre/icon 归一到原角色前缀，确保切换加强前后时解锁状态与本地图标无缝衔接。"""
    swaps = BUFF_ICON_SWAP.get(cid, {})
    prefix_icon = f"icon/skill/{buff_cid}_"
    target_icon = f"icon/skill/{cid}_"
    for n in nodes_list:
        if n["id"].startswith(buff_cid):
            n["id"] = cid + n["id"][len(buff_cid):]
        n["pre"] = [cid + p[len(buff_cid):] if p.startswith(buff_cid) else p for p in n.get("pre", [])]
        if n["anchor"] in swaps:
            n["icon"] = swaps[n["anchor"]]
        elif n.get("icon", "").startswith(prefix_icon):
            n["icon"] = target_icon + n["icon"][len(prefix_icon):]
    return nodes_list


def pack_trace_data(trace_map):
    """将行迹数据压缩为紧凑格式（字符串池 + levels 去重元组 + 图标前缀缩写 + 加强前后节点复用）。"""
    str_counts = Counter()
    for cobj in trace_map.values():
        for key in ("nodes", "baseNodes"):
            for n in cobj.get(key, []):
                for f in ("name", "type", "desc"):
                    v = n.get(f, "")
                    if v:
                        str_counts[v] += 1

    str_pool, str_idx = [], {}
    def pack_str(s):
        if str_counts[s] >= 2 and len(s.encode("utf-8")) > 4:
            idx = str_idx.get(s)
            if idx is None:
                idx = len(str_pool)
                str_idx[s] = idx
                str_pool.append(s)
            return idx
        return s

    lvl_pool, lvl_idx = [], {}
    def pack_levels(lvs):
        arr = []
        for lv in lvs:
            p, l, c, m = lv.get("p", 0), lv.get("l", 0), lv.get("c", 0), lv.get("m") or {}
            if not p and not l and not c and not m:
                arr.append(0)
            elif not m:
                arr.append([p, l, c])
            else:
                arr.append([p, l, c, m])
        k = json.dumps(arr, ensure_ascii=False, separators=(",", ":"))
        idx = lvl_idx.get(k)
        if idx is None:
            idx = len(lvl_pool)
            lvl_idx[k] = idx
            lvl_pool.append(arr)
        return idx

    def pack_icon(ic):
        if ic.startswith("icon/property/") and ic.endswith(".png"):
            return "p/" + ic[14:-4]
        if ic.startswith("icon/skill/") and ic.endswith(".png"):
            return "s/" + ic[11:-4]
        return ic

    def strip_cid(val, cid):
        if val.startswith(cid) and len(val) == len(cid) + 3 and val[len(cid):].isdigit():
            return val[len(cid):]
        return val

    def pack_node(n, cid):
        anchor = n["anchor"]
        if anchor.startswith("Point") and len(anchor) == 7 and anchor[5:].isdigit():
            anchor = int(anchor[5:])
        row = [
            strip_cid(n["id"], cid),
            anchor,
            pack_str(n.get("name", "")),
            pack_str(n.get("type", "")),
            pack_str(n.get("desc", "")),
            pack_icon(n.get("icon", "")),
            pack_levels(n.get("levels", [])),
        ]
        mx = n.get("max", 1)
        pre = [strip_cid(p, cid) for p in (n.get("pre") or [])]
        pr = n.get("params") or []
        if pr:
            row.extend([mx, pre, pr])
        elif pre:
            row.extend([mx, pre])
        elif mx != 1:
            row.append(mx)
        return row

    packed_chars = {}
    for cid, cobj in trace_map.items():
        nodes_packed = [pack_node(n, cid) for n in cobj["nodes"]]
        if cobj.get("hasBuff") and cobj.get("baseNodes"):
            idx_by_packed = {
                json.dumps(r, ensure_ascii=False, separators=(",", ":")): i
                for i, r in enumerate(nodes_packed)
            }
            base_packed = []
            for bn in cobj["baseNodes"]:
                r = pack_node(bn, cid)
                rk = json.dumps(r, ensure_ascii=False, separators=(",", ":"))
                base_packed.append(idx_by_packed[rk] if rk in idx_by_packed else r)
            packed_chars[cid] = [cobj["name"], nodes_packed, base_packed]
        else:
            packed_chars[cid] = [cobj["name"], nodes_packed]
    return {"S": str_pool, "L": lvl_pool, "C": packed_chars}


def build_trace_data(out_chars, chars, trees):
    """构建并写出 web/trace-data.js（含行迹节点明细与 9 命途 1:1 坐标布局）。"""
    skills_path = os.path.join(RAW_DIR, "character_skills.json")
    skills = {}
    if os.path.isfile(skills_path):
        with open(skills_path, encoding="utf-8") as f:
            skills = json.load(f)
    props_path = os.path.join(RAW_DIR, "properties.json")
    props_map = {}
    if os.path.isfile(props_path):
        with open(props_path, encoding="utf-8") as f:
            props_map = json.load(f)
    by_icon = skill_index(skills)
    by_name = skill_name_index(skills)

    trace_all = {}
    for c in out_chars:
        cid = c["id"]
        all_tids = chars[cid].get("skill_trees", [])
        base_ids = [t for t in all_tids if len(t) == len(cid) + 3 and t.startswith(cid)]
        buff_cid = "1" + cid
        buff_ids = [t for t in all_tids if len(t) == len(buff_cid) + 3 and t.startswith(buff_cid)]
        base_nodes = trace_nodes(base_ids, trees, by_icon, by_name, props_map)
        if buff_ids:
            buff_nodes = normalize_buff_nodes(
                trace_nodes(buff_ids, trees, by_icon, by_name, props_map),
                cid, buff_cid,
            )
            trace_all[cid] = {
                "id": cid,
                "name": c["name"],
                "hasBuff": True,
                "nodes": buff_nodes,
                "baseNodes": base_nodes,
            }
        else:
            trace_all[cid] = {"id": cid, "name": c["name"], "nodes": base_nodes}

    layout = {"anchors": {}, "canvas": [1160, 1043]}
    layout_path = os.path.join(ROOT, "data", "trace-layout.json")
    if os.path.isfile(layout_path):
        with open(layout_path, encoding="utf-8") as f:
            layout = json.load(f)

    os.makedirs(OUT_DIR, exist_ok=True)
    trace_out = os.path.join(OUT_DIR, "trace-data.js")
    packed_trace = pack_trace_data(trace_all)
    with open(trace_out, "w", encoding="utf-8") as f:
        f.write(TRACE_UNPACK_JS)
        json.dump(packed_trace, f, ensure_ascii=False, separators=(",", ":"))
        f.write(",")
        json.dump(layout, f, ensure_ascii=False, separators=(",", ":"))
        f.write(");\n")
    print(f"写出行迹图数据（{len(trace_all)} 角色，{os.path.getsize(trace_out)/1024:.0f} KB）→ web/trace-data.js")
    return trace_all


def localize_icons(out_chars, out_cones, relics, out_items, trace_all, paths, no_icons):
    if not no_icons:
        rels = set()
        for c in out_chars:
            rels.add(c["icon"])
            rels.add(c["pathIcon"])
            if c.get("preview"):
                rels.add(c["preview"])
            if c.get("portrait"):
                rels.add(c["portrait"])
        for lc in out_cones:
            rels.add(lc["icon"])
            if lc.get("preview"):
                rels.add(lc["preview"])
            if lc.get("portrait"):
                rels.add(lc["portrait"])
        for r in relics:
            if r["icon"]:
                rels.add(r["icon"])
        for it in out_items.values():
            rels.add(it["icon"])
        for t in trace_all.values():
            for n in t["nodes"]:
                rels.add(n.get("icon") or "")
        for p in paths.values():
            rels.add(p.get("icon") or "")
        # 信用点、遗失碎金、遗失晶块（官方原版图标，用于计算器/详情/行迹展示）
        for extra in ("icon/item/2.png", "icon/item/232.png", "icon/item/233.png"):
            rels.add(extra)
        rels = {r for r in rels if r}
        print(f"\n下载图标到 web/assets ...（{len(rels)} 个）")
        download_icons(rels)
    else:
        print("\n跳过图标下载（离线/no-icons）：页面会缺图；补图标加 --icons，或联网构建")
    optimize_icons()


def print_summary(out_chars, out_cones, out_items, relics, char_cum, lc_cum):
    def show(name):
        c = next(x for x in out_chars if x["name"].startswith(name))
        print(f"\n[自检] {name} {c['rarity']}★ {c['path']}·{c['element']}")
        print(f"  晋阶 {c['asc']['credits']:,} 信用点 + "
              f"{', '.join(out_items[k]['name']+'×'+str(v) for k, v in c['asc']['mats'].items())}")
        print(f"  行迹 {c['trace']['credits']:,} 信用点 + {len(c['trace']['mats'])} 种材料")
        print(f"  升级 {c['level']['exp']:,} 经验 / {c['level']['credits']:,} 信用点 / "
              f"{', '.join(out_items[b['id']]['name']+'×'+str(b['count']) for b in c['level']['books'])}")
        print(f"  合计信用点 {c['totalCredits']:,}")

    show("黄泉")
    show("三月七")
    lc = next(x for x in out_cones if x["id"] == "20000")
    print(f"\n[自检] 光锥 {lc['name']} {lc['rarity']}★：晋阶 {lc['asc']['credits']:,}，"
          f"升级 {lc['level']['exp']:,} 经验 / {lc['level']['credits']:,} 信用点")
    print(f"曲线 角色 1→70={char_cum[70]:,} 70→80={char_cum[80]-char_cum[70]:,} "
          f"| 光锥 1→70={lc_cum[70]:,} 70→80={lc_cum[80]-lc_cum[70]:,}")
    print(f"角色 {len(out_chars)} / 光锥 {len(out_cones)} / 材料 {len(out_items)} / 遗器 {len(relics)}")


def main(argv=None):
    args = parse_args(argv)
    offline = args.offline or args.only == "trace"
    # 离线构建默认不联网补图标（源码包首次构建时 assets 为空，逐个下载会长时间卡住）；
    # 需要补图标时显式加 --icons。
    no_icons = args.no_icons or (offline and not args.icons)

    if args.only == "trace":
        print("局部重建行迹图（使用本地快照）...")
        chars = load("characters.json")
        trees = load("character_skill_trees.json")
        paths = load("paths.json")
        elements = load("elements.json")
        roster = resolve_character_roster(chars, paths, elements)
        build_trace_data(roster, chars, trees)
        return

    print("拉取数据 ..." if not offline else "使用本地快照 ...")
    fetch(offline)

    chars = load("characters.json")
    promos = load("character_promotions.json")
    trees = load("character_skill_trees.json")
    items = load("items.json")
    paths = load("paths.json")
    elements = load("elements.json")
    cones = load("light_cones.json")
    cone_promos = load("light_cone_promotions.json")
    ranks_path = os.path.join(RAW_DIR, "light_cone_ranks.json")
    cone_ranks = load("light_cone_ranks.json") if os.path.isfile(ranks_path) else {}

    char_cum, char_lv = level_curve(CHAR_EXP_TOTAL, CHAR_EXP_HEAD)
    lc_cum, lc_lv = level_curve(LC_EXP_TOTAL, LC_EXP_HEAD)
    lc4_cum, lc4_lv = level_curve(LC4_EXP_TOTAL, LC4_EXP_HEAD)
    lc3_cum, lc3_lv = level_curve(LC3_EXP_TOTAL, LC3_EXP_HEAD)
    char_level = level_payload(char_cum, char_lv, CHAR_CREDIT_RATE, BOOKS["character"])
    lc_levels = {
        5: level_payload(lc_cum, lc_lv, LC_CREDIT_RATE, BOOKS["lightcone"]),
        4: level_payload(lc4_cum, lc4_lv, LC_CREDIT_RATE, BOOKS["lightcone"]),
        3: level_payload(lc3_cum, lc3_lv, LC_CREDIT_RATE, BOOKS["lightcone"]),
    }

    out_chars, used_char = build_characters(chars, promos, trees, paths, elements, char_level)
    out_cones, used_cone = build_light_cones(cones, cone_promos, paths, lc_levels, cone_ranks)
    out_items = build_items(items, used_char | used_cone)
    relics = build_relics(out_chars)
    attach_lc_rec(out_chars, out_cones)

    payload = build_payload(out_chars, out_cones, out_items, relics, paths, elements, char_cum, lc_cum, lc4_cum, lc3_cum)
    write_main_data(payload, split_api=args.api)
    trace_all = build_trace_data(out_chars, chars, trees)
    localize_icons(out_chars, out_cones, relics, out_items, trace_all, paths, no_icons)
    print_summary(out_chars, out_cones, out_items, relics, char_cum, lc_cum)


if __name__ == "__main__":
    main()
