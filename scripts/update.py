#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""StarRailData 一键更新入口（显式、可控制）。

默认：拉取最新解包数据 → 重建 → 与更新前对比 → 数据自检 → 写入更新日志。
页面「更新」页通过 scripts/serve.py 的 /api/update 调它（本地服务，按钮触发）。

用法:
    python scripts/update.py                 # 全量更新（联网 + 图标 + 自检）
    python scripts/update.py --check         # 只检查，不写任何文件
    python scripts/update.py --offline       # 用 data/raw 快照重建（不联网）
    python scripts/update.py --only-trace    # 仅局部重建 web/trace-data.js（秒级）
    python scripts/update.py --no-icons      # 跳过图标下载/压缩
    python scripts/update.py --no-validate   # 跳过自检
    python scripts/update.py --json          # 末尾输出一行机器可读 JSON（供服务调用）

退出码: 0 正常 / 1 构建或自检失败 / 2 目录有差异需更新 / 3 官方目录不可达
"""
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_JSON = os.path.join(ROOT, "web", "data.json")
DATA_JS = os.path.join(ROOT, "web", "data.js")
TRACE_JS = os.path.join(ROOT, "web", "trace-data.js")
PKG_DATA_JSON = os.path.join(ROOT, "starrail_data", "data", "data.json")
BACKUP_TARGETS = [
    (DATA_JSON, "data.json"),
    (DATA_JS, "data.js"),
    (TRACE_JS, "trace-data.js"),
    (PKG_DATA_JSON, "pkg-data.json"),
]
LOG_JSON = os.path.join(ROOT, "data", "update-log.json")
LOG_JS = os.path.join(ROOT, "web", "update-log.js")
BACKUP_DIR = os.path.join(ROOT, "data", ".backup")
OFFICIAL = "https://act-api-takumi.mihoyo.com/event/rpgcultivate"

UA = {"User-Agent": "StarRailData/1.0 (+local update tool)",
      "x-rpc-lang": "zh-cn", "Referer": "https://act.mihoyo.com/"}


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def counts(data):
    return {"characters": len(data["characters"]),
            "lightCones": len(data["lightCones"]),
            "items": len(data["items"]),
            "relics": len(data.get("relics") or [])}


def official_ids(path, key):
    url = "%s%s?game=hkrpg_cn&t=%d" % (OFFICIAL, path, int(time.time() * 1000))
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=20) as r:
        body = json.loads(r.read().decode("utf-8"))
    if body.get("retcode") != 0:
        raise RuntimeError("官方接口返回 %s" % body)
    return {x["item_id"]: x for x in body["data"][key]}


def check(local):
    """只读检查：本地 vs 官方目录。返回 (issues|None, 错误文本)。"""
    try:
        off_chars = official_ids("/avatar/list", "avatars")
        off_cones = official_ids("/equipment/list", "list")
    except Exception as e:
        return None, str(e)
    local_chars = {c["id"]: c for c in local["characters"]}
    local_cones = {c["id"]: c for c in local["lightCones"]}
    issues = {
        "characters_missing": [(i, off_chars[i]["item_name"]) for i in sorted(set(off_chars) - set(local_chars))],
        "lightCones_missing": [(i, off_cones[i]["item_name"]) for i in sorted(set(off_cones) - set(local_cones))],
        "characters_extra": [(i, local_chars[i]["name"]) for i in sorted(set(local_chars) - set(off_chars))],
        "official_counts": {"characters": len(off_chars), "lightCones": len(off_cones)},
    }
    print("  官方：%d 角色 / %d 光锥" % (len(off_chars), len(off_cones)))
    print("  本地：%d 角色 / %d 光锥" % (len(local_chars), len(local_cones)))
    for key, label in (("characters_missing", "官方有、本地缺角色"),
                       ("lightCones_missing", "官方有、本地缺光锥"),
                       ("characters_extra", "本地多出角色（开拓者变体属正常）")):
        items = issues[key]
        print("  %s：%d %s" % (label, len(items), " ".join("%s(%s)" % (n, i) for i, n in items[:8])))
    return issues, None


def backup():
    """构建前备份数据文件，失败时回滚，避免留下半成品。"""
    os.makedirs(BACKUP_DIR, exist_ok=True)
    for src, bname in BACKUP_TARGETS:
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(BACKUP_DIR, bname))
            print("  已备份 %s" % os.path.relpath(src, ROOT))


def restore():
    ok = False
    for dst, bname in BACKUP_TARGETS:
        src = os.path.join(BACKUP_DIR, bname)
        if os.path.exists(src):
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(src, dst)
            ok = True
    if ok:
        print("  已回滚到更新前的数据（data/.backup）")
    return ok


def run(cmd, timeout=900):
    """运行子进程，边跑边打印，返回 (退出码, 全部输出)。"""
    print("\n$ " + " ".join(cmd))
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    p = subprocess.Popen(cmd, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                         text=True, encoding="utf-8", errors="replace", bufsize=1, env=env)
    timed_out = [False]

    def _on_timeout():
        timed_out[0] = True
        try:
            p.kill()
        except Exception:
            pass

    timer = threading.Timer(timeout, _on_timeout)
    timer.daemon = True
    timer.start()
    lines = []
    try:
        for line in p.stdout:
            sys.stdout.write(line)
            sys.stdout.flush()
            lines.append(line)
        rc = p.wait()
    finally:
        timer.cancel()
    if timed_out[0]:
        rc = -9
        print("\n  超时（%ds），已终止" % timeout)
    return rc, "".join(lines)


def diff(before, after):
    def ids(d, k):
        rows = d.get(k) or []
        if isinstance(rows, dict):
            return {i: (v.get("name") or i) for i, v in rows.items()}
        return {x["id"]: (x.get("name") or x["id"]) for x in rows}
    out = {}
    for key, label in (("characters", "角色"), ("lightCones", "光锥"), ("items", "材料"), ("relics", "遗器")):
        b, a = ids(before, key), ids(after, key)
        out[key] = {
            "added": [a[i] for i in sorted(set(a) - set(b))],
            "removed": [b[i] for i in sorted(set(b) - set(a))],
        }
        if out[key]["added"] or out[key]["removed"]:
            print("  %s：+%d / -%d  %s" % (label, len(out[key]["added"]), len(out[key]["removed"]),
                                           " ".join(out[key]["added"][:10])))
    return out


def write_log(entry):
    log = []
    if os.path.exists(LOG_JSON):
        try:
            log = load_json(LOG_JSON)
        except Exception:
            log = []
    log.insert(0, entry)
    log = log[:30]
    os.makedirs(os.path.dirname(LOG_JSON), exist_ok=True)
    with open(LOG_JSON, "w", encoding="utf-8") as f:
        json.dump(log, f, ensure_ascii=False, indent=1)
    with open(LOG_JS, "w", encoding="utf-8") as f:
        f.write("window.SR_UPDATE_LOG = " + json.dumps(log, ensure_ascii=False) + ";\n")
    print("  日志已写入 data/update-log.json（页面「更新」页可见）")


def main():
    args = sys.argv[1:]
    offline = "--offline" in args
    check_only = "--check" in args
    only_trace = "--only-trace" in args
    no_icons = "--no-icons" in args
    no_validate = "--no-validate" in args
    with_relics = "--with-relics" in args
    as_json = "--json" in args

    os.chdir(ROOT)
    mode_name = "check" if check_only else ("trace" if only_trace else ("offline" if offline else "online"))
    result = {"ok": False, "mode": mode_name}
    if not os.path.exists(DATA_JSON):
        msg = "找不到 web/data.json，先跑一次 python scripts/build.py"
        print(msg)
        result["error"] = msg
        if as_json:
            print("__JSON__" + json.dumps(result, ensure_ascii=False))
        return 1
    before = load_json(DATA_JSON)
    print("当前版本：%s  %s" % (before["meta"].get("generatedAt"), counts(before)))
    result["before"] = counts(before)
    result["generatedAt"] = before["meta"].get("generatedAt")

    if only_trace:
        print("\n== 1/1 局部重建行迹图 ==")
        backup()
        rc, build_out = run([sys.executable, os.path.join("scripts", "build.py"), "--only", "trace"], timeout=120)
        if rc != 0:
            restore()
            msg = "行迹图重建失败（退出码 %s），已回滚" % rc
            print(msg)
            result.update({"ok": False, "error": msg, "buildLog": build_out[-4000:]})
            if as_json:
                print("__JSON__" + json.dumps(result, ensure_ascii=False))
            return 1
        entry = {
            "at": time.strftime("%Y-%m-%d %H:%M:%S"),
            "mode": "trace",
            "flags": args,
            "before": counts(before),
            "after": counts(before),
            "changes": {},
            "validate": "行迹局部重建",
        }
        write_log(entry)
        result.update({"ok": True, "after": counts(before), "logEntry": entry, "validate": "行迹局部重建"})
        print("\n完成：web/trace-data.js 已更新。")
        if as_json:
            print("__JSON__" + json.dumps(result, ensure_ascii=False))
        return 0

    if check_only:
        print("\n== 只读检查（不写文件）==")
        issues, err = check(before)
        if issues is None:
            print("  官方目录不可达：%s" % err)
            print("  提示：检查网络/代理；离线时可用 --offline 直接重建。")
            result.update({"ok": False, "unreachable": True, "error": err})
            if as_json:
                print("__JSON__" + json.dumps(result, ensure_ascii=False))
            return 3
        bad = len(issues["characters_missing"]) + len(issues["lightCones_missing"])
        result.update({"ok": bad == 0, "issues": issues})
        if bad:
            print("\n发现 %d 个官方实体不在本地 → 需要更新：python scripts/update.py" % bad)
            if as_json:
                print("__JSON__" + json.dumps(result, ensure_ascii=False))
            return 2
        print("\n目录一致，无需更新。")
        if as_json:
            print("__JSON__" + json.dumps(result, ensure_ascii=False))
        return 0

    print("\n== 1/3 重建数据 ==", flush=True)
    backup()
    if with_relics and not offline:
        fetch_relics_py = os.path.join("scripts", "fetch_relics.py")
        if os.path.isfile(fetch_relics_py):
            print("  同步维基遗器套装效果 ...", flush=True)
            rrc, _ = run([sys.executable, "-u", fetch_relics_py], timeout=180)
            if rrc != 0:
                print("  [警告] 遗器维基同步未成功（退出码 %s），继续使用本地遗器快照" % rrc, flush=True)
    if not offline:
        fetch_lc_rec_py = os.path.join("scripts", "fetch_lc_rec.py")
        if os.path.isfile(fetch_lc_rec_py):
            print("  增量同步社区光锥推荐 ...", flush=True)
            lrc, _ = run([sys.executable, "-u", fetch_lc_rec_py], timeout=180)
            if lrc != 0:
                print("  [警告] 光锥推荐同步未成功（退出码 %s），继续使用本地快照" % lrc, flush=True)
    cmd = [sys.executable, "-u", os.path.join("scripts", "build.py")]
    if offline:
        cmd.append("--offline")
    if no_icons:
        cmd.append("--no-icons")
    rc, build_out = run(cmd)
    if rc != 0:
        restore()
        msg = "构建失败（退出码 %s），已回滚；网络不可用时可加 --offline" % rc
        print(msg)
        if rc == -9:
            print("  提示：取消超时限制可手动跑 python scripts/build.py 观察卡在哪一步。")
        result.update({"ok": False, "error": msg, "buildLog": build_out[-4000:]})
        if as_json:
            print("__JSON__" + json.dumps(result, ensure_ascii=False))
        return 1

    after = load_json(DATA_JSON)
    print("\n更新后：%s  %s" % (after["meta"].get("generatedAt"), counts(after)))
    result["after"] = counts(after)
    result["generatedAt"] = after["meta"].get("generatedAt")
    changes = diff(before, after)
    result["changes"] = changes

    print("\n== 2/3 数据自检 ==")
    if no_validate:
        print("  跳过（--no-validate）")
        passed = None
    else:
        vrc, vout = run([sys.executable, os.path.join("scripts", "validate.py")], timeout=300)
        tail = [l for l in vout.splitlines() if "PASS /" in l]
        passed = tail[-1].strip() if tail else "未知"
        result["validate"] = passed
        if vrc != 0:
            restore()
            msg = "自检失败，已回滚到更新前数据"
            print(msg)
            result.update({"ok": False, "error": msg})
            if as_json:
                print("__JSON__" + json.dumps(result, ensure_ascii=False))
            return 1

    print("\n== 3/3 记录 ==")
    try:
        os.makedirs(os.path.dirname(PKG_DATA_JSON), exist_ok=True)
        shutil.copyfile(DATA_JSON, PKG_DATA_JSON)
    except OSError:
        pass
    entry = {
        "at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "mode": "offline" if offline else "online",
        "flags": args,
        "before": counts(before),
        "after": counts(after),
        "changes": changes,
        "validate": passed,
    }
    write_log(entry)
    result.update({"ok": True, "logEntry": entry, "validate": passed})
    added = sum(len(v["added"]) for v in changes.values())
    print("\n完成：新增 %d 个实体%s" % (added, "，自检 " + passed if passed else ""))
    if as_json:
        print("__JSON__" + json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
