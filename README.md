<div align="center">

<img src="web/assets/app.ico" alt="StarRail MagicData" width="84" height="84" />

# ✦ StarRail MagicData

**《崩坏：星穹铁道》星穹智库离线桌面版 · 全角色图鉴与养成计算器**

零外部后端 · 零登录 · 开箱即用 · 无边框独立桌面窗口 · 双轨一键更新

[![Release](https://img.shields.io/github/v/release/MingShengZouZu/StarRail-MagicData?style=flat-square&color=e8c46a&label=Release)](https://github.com/MingShengZouZu/StarRail-MagicData/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-3b82f6?style=flat-square)](https://github.com/MingShengZouZu/StarRail-MagicData/releases/latest)
[![Python](https://img.shields.io/badge/Python-3.9%2B-3776ab?style=flat-square)](#开发者指南)
[![Data](https://img.shields.io/badge/Offline%20Data-94%20角色%20%7C%20172%20光锥%20%7C%2064%20遗器-8b7bff?style=flat-square)](#数据精度与校验标准)
[![CI](https://img.shields.io/github/actions/workflow/status/MingShengZouZu/StarRail-MagicData/ci.yml?branch=main&style=flat-square&label=CI%20Tests)](https://github.com/MingShengZouZu/StarRail-MagicData/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-MIT-64748b?style=flat-square)](LICENSE)

[立即下载](#-快速开始) · [界面预览](#-界面预览) · [核心功能](#-核心功能详解) · [桌面端交互](#-无边框独立桌面端) · [双轨更新](#-双轨更新中心) · [开发者指南](#-开发者指南) · [常见问题](#-常见问题-faq)

</div>

---

## 📸 界面预览

| 角色图鉴首页（无边框桌面端） | 角色星穹档案与养成材料 |
| :---: | :---: |
| ![角色图鉴首页](web/assets/preview/home.png) | ![角色星穹档案](web/assets/preview/detail.png) |
| **1:1 交互式行迹图** | **养成计算器 & 开拓力刷取计划** |
| ![交互式行迹图](web/assets/preview/trace.png) | ![养成计算器](web/assets/preview/calc.png) |

---

## ✨ 为什么选择 StarRail MagicData？

| 特性 | 说明 |
| --- | --- |
| **🛰️ 纯离线 · 零登录** | 全部角色、光锥、遗器、材料数据与高画质 WebP 立绘均本地化存储，无需联网、无需登录米游社账号，断网也能秒开。 |
| **🖥️ 无边框独立桌面端** | 基于 Edge WebView2 封装的 Windows 独立 `.exe`（免安装 Python），深空星轨金视觉风格，告别浏览器标签页干扰。 |
| **🧮 精确养成与刷取规划** | 角色 + 光锥 + 遗器三槽位联动，支持已有材料实时抵扣、周本与命运的足迹拆分、开拓力与天数精确汇总。 |
| **🔄 双轨一键自更新** | **游戏数据**与**程序本体**独立更新：程序升级走 ~160 KB 轻量增量补丁包，绝不覆盖本地立绘与养成配置，支持一键回滚。 |

---

## 🚀 快速开始

### 方式一：下载成品桌面版（推荐 · 普通玩家开箱即用）

无需安装 Python 或任何运行环境，3 步即可使用：

1. 前往 [**Releases 最新版本页**](https://github.com/MingShengZouZu/StarRail-MagicData/releases/latest)，下载全量成品包 **`StarRailData-1.2.0-release.zip`**（约 91 MB，内含全部离线数据与高清 WebP 立绘）。
2. 解压到任意目录（支持中文路径）。
3. 双击根目录下的 **`StarRail MagicData.exe`**，确认管理员权限提示即可进入独立桌面窗口。

> [!TIP]
> 如果你只需要纯静态离线浏览（不使用内置更新中心），也可以直接双击解压目录中的 `web/index.html` 用浏览器打开。

### 方式二：源码运行（开发者 / 自定义数据更新）

需要 **Python 3.9+**（独立窗口需安装 `pywebview`，压缩图片可选 `pillow`）：

```bash
# 克隆仓库
git clone https://github.com/MingShengZouZu/StarRail-MagicData.git
cd StarRail-MagicData

# 安装桌面壳依赖（Windows 使用系统自带 Edge WebView2）
pip install pywebview

# 首次拉取本地图标与高清立绘（或使用 --offline 从本地快照重建）
python scripts/build.py

# 启动无边框独立桌面窗口
python scripts/desktop.py
```

---

## 🖥️ 无边框独立桌面端

`StarRail MagicData.exe` 专为桌面使用场景打磨，兼顾沉浸视觉与原生窗口操作体验：

- **无边框深空标题栏**：顶栏内置自定义窗口控制按钮，支持 **最小化 (`−`) / 最大化与还原 (`□`/`❐`) / 关闭 (`✕`)**。
- **自然窗口手势**：拖动顶栏左侧品牌区或中间空白区域移动窗口；**双击顶栏空白区**快速最大化/还原；窗口四边支持自由拖拽缩放。
- **单实例保护 & 无残留退出**：重复双击自动唤起已有窗口；关闭窗口时自动优雅停止内置本地服务，不留后台僵尸进程。
- **配置持久化**：养成计算器中的已有材料、自定义掉落率等 `localStorage` 数据独立持久化保存在 `data/webview_profile/`，重启不丢失。

### 常用快捷键

| 快捷键 / 操作 | 功能 |
| --- | --- |
| `/` | 任意页面快速聚焦搜索框（角色 / 光锥 / 遗器） |
| `Esc` | 逐层关闭弹窗（立绘大图 → 详情弹窗 → 使用指南 → 返回上级） |
| 双击顶栏空白区 | 切换窗口最大化 / 还原 |
| 悬停角色卡片点 `+` | 一键将该角色加入养成计算器 |

---

## 📚 核心功能详解

### 1. 角色图鉴与星穹档案（94 名角色）
- **多维实时检索**：支持按名称、星级（5★ / 4★）、属性、命途组合筛选与关键词搜索。
- **星穹档案详情**：展示真彩半身立绘与点击展开 **1024px 全身高清立绘大图**，汇总 1→80 晋阶/行迹材料与秘境出处。
- **1:1 交互式行迹图**：完整还原各命途行迹节点坐标与连线，支持节点点击查看技能效果、前置依赖联动解锁与材料实时汇总；支持加强角色「加强后 / 加强前」一键切换。
- **配装与光锥推荐**：集成社区推荐光锥与 StarRailScore 遗器套装 / 主副词条权重推荐，点击套装标签可直达遗器图鉴。

### 2. 光锥图鉴与双层大图（172 张光锥）
- 完整收录 5★ / 4★ / 3★ 光锥面板、叠影 1–5 阶动态数值切换与 1→80 晋阶消耗。
- **双层浏览体验**：列表点击卡面直接展开高清大图；点击文字打开详情弹窗，弹窗内再点卡面查看高清大图，关闭后平滑回到详情。

### 3. 遗器套装图鉴（64 套遗器）
- 自动区分 **侵蚀隧洞（外圈 4 件套）** 与 **位面饰品（内圈 2 件套）**，清晰展示套装效果、刷取秘境出处与适配角色头像标签。

### 4. 养成计算器 & 开拓力刷取规划
- **三槽位联动**：支持「角色 + 光锥 + 遗器」同时规划，角色与光锥支持各自独立的等级区间及「**当前等级已突破**」开关。
- **分星级精确曲线**：角色与 5★ / 4★ / 3★ 光锥分别采用独立经验与信用点曲线；选定角色后自动套用推荐遗器并支持 +0→+15 强化消耗核算。
- **内嵌行迹规划**：提供 `不计 / 开荒 / 常用 / 进阶 / 全满` 一键档位，同时支持在计算器内直接微调单个行迹节点。
- **智能刷取计划**：
  - 实时填报「已有材料」自动抵扣缺口，行迹花萼支持小数等效一键标记已齐；
  - 可自定义花萼紫/蓝/绿与周本掉落参数；
  - 独立拆分「历战余响（周本）」与「命运的足迹」，动态汇总所需**开拓力、刷取天数与秘境路线**。

---

## 🔄 双轨更新中心

内置本机轻服务（`127.0.0.1:8731`）驱动页面内「更新」模块，将**程序升级**与**游戏数据同步**彻底解耦：

```mermaid
flowchart LR
  UI["StarRail MagicData.exe<br/>(无边框 WebView2 窗口)"] -->|localhost /api/*| SRV["scripts/serve.py<br/>(内嵌本机轻服务)"]
  SRV -->|游戏数据更新| UPD["scripts/update.py<br/>(拉取 → 重建 → 55项自检 → 异常回滚)"]
  SRV -->|应用本体更新| SELF["scripts/self_update.py<br/>(GitHub Releases 增量补丁 + 原子回滚)"]
  UPD --> DATA["web/data.js & web/assets/<br/>(离线数据与 WebP 立绘)"]
  SELF --> CODE["web/*.js & scripts/*.py<br/>(严格白名单，绝不覆盖用户数据)"]
```

- **应用本体更新**：自动对接本仓库 GitHub Releases，优先下载 ~160 KB 的 `*-app-patch.zip` 增量补丁包，按严格白名单原子替换程序代码，升级前自动备份到 `.backup/`，支持随时一键回滚。
- **游戏数据更新**（源码版）：一键拉取最新角色、光锥、行迹、社区光锥推荐、遗器词条与 WebP 素材，自动执行 55 项交叉校验，失败时自动回滚到更新前快照。

---

## 🛠️ 开发者指南

### 数据更新与构建命令

```bash
# 联网全量更新（拉取最新解包数据 + 社区光锥推荐 + 重建 + 55 项自检）
python scripts/update.py

# 常用参数
python scripts/update.py --check          # 仅与官方养成计算器目录只读比对
python scripts/update.py --offline        # 使用本地 data/raw/ 快照离线重建
python scripts/update.py --no-icons       # 跳过图标与立绘下载
python scripts/update.py --with-relics    # 同时刷新 biligame 遗器词条
python scripts/update.py --only-trace     # 仅秒级重建行迹图数据
```

### 打包独立 EXE 与发行压缩包

```bash
# 1. 使用 PyInstaller 打包无边框管理员版 EXE（需 pip install pyinstaller）
python -m PyInstaller --noconfirm --clean --onefile --noconsole --uac-admin \
  --name "StarRail MagicData" \
  --icon "web/assets/app.ico" \
  --paths scripts --distpath . --workpath build/pyi --specpath build/pyi \
  scripts/desktop.py

# 2. 生成发行包（产物位于 dist/）
python scripts/package.py --target release     # 全量成品包（含 EXE + 离线数据与立绘）
python scripts/package.py --target app-patch   # 轻量本体补丁包（~160 KB，供软件内自更新）
python scripts/package.py --target all         # 一次性生成 release / src / app-patch
```

### 本地测试与验证

项目内置 **346 项自动化校验**，确保数据、计算公式与界面交互零回归：

```bash
python scripts/validate.py        # 数据结构、经验曲线与官方目录交叉校验（55 项）
python tests/test_module.py       # Python SDK、CLI、批处理与本体自更新测试（61 项）
node tests/ui.test.js             # jsdom 全页面交互、行迹图与养成计算器回归测试（230 项）
```

<details>
<summary><b>📦 Python / JavaScript SDK 快速接入示例（点击展开）</b></summary>

#### Python SDK（`starrail_data`）
```python
import starrail_data as srd

srd.find_character("黄泉")
srd.calc(character="黄泉", light_cone="行于流逝的岸", frm=1, to=80)
srd.plan(character="黄泉", light_cone="行于流逝的岸", frm=1, to=80)
srd.routes("黄泉")
```

命令行调用：
```bash
python -m starrail_data info
python -m starrail_data calc 黄泉 --lc 行于流逝的岸 --from 1 --to 80 --json
python -m starrail_data routes 黄泉
```

#### JavaScript SDK（`web/srdata.js`）
```js
const SR = require("./web/srdata.js");
const res = SR.calc({ character: "黄泉", lightCone: "锋镝" });
console.log(res.totalCredits, SR.routes("黄泉"));
```

</details>

---

## 📊 数据精度与校验标准

| 数据维度 | 精度等级 | 口径说明 |
| --- | --- | --- |
| 晋阶与行迹材料 / 信用点 | `exact`（精确） | 逐阶提取自游戏解包数据，零误差 |
| 5★ 遗器强化（+0 → +15） | `exact`（精确） | 逐级精确查表（单件 `76,000` 经验与 `76,000` 信用点） |
| 角色 / 光锥等级经验 | `anchored`（端点锁定） | 端点按米游社官方养成计算器校准（角色 1→80 = `5,800,000`；5★/4★/3★ 光锥分别为 `995,700` / `663,800` / `398,280`），段内平滑插值误差约 ±2% |
| 升级信用点 | `derived`（公式推导） | 角色 `经验 × 0.1`、光锥 `经验 × 0.5`，与官方计算器差异 < 0.05% |

---

## 📁 目录结构

```text
StarRail MagicData/
├─ LICENSE                    MIT 代码协议与第三方数据声明
├─ VERSION                    发行版本号（1.2.0）
├─ pyproject.toml             Python SDK 包配置（starrail_data）
├─ config/app.json            应用本体更新配置（GitHub 仓库与镜像）
├─ scripts/
│  ├─ desktop.py              pywebview 无边框独立桌面壳（内嵌本机服务、单实例前置）
│  ├─ serve.py / serve.bat    本机静态预览与更新 API 服务
│  ├─ update.py / update.bat  数据更新流水线（备份 → 重建 → 对比 → 自检 → 回滚）
│  ├─ build.py                数据聚合、5★/4★/3★ 曲线、WebP 立绘优化与产物生成
│  ├─ self_update.py          GitHub Releases 应用本体自更新与回滚引擎
│  ├─ package.py              发行版 / 源码版 / 本体补丁包打包工具
│  ├─ validate.py             55 项数据一致性与外部锚点自检
│  ├─ fetch_official.py       米游社官方养成计算器目录抓取
│  ├─ fetch_lc_rec.py         米游社官方 Wiki 角色光锥推荐抓取
│  └─ fetch_relics.py         biligame 遗器词条抓取
├─ data/
│  ├─ trace-layout.json       全命途行迹图 1:1 坐标与连线模板
│  └─ raw/                    原始数据快照（供离线重建）
├─ web/                       静态前端（原生 HTML/CSS/JS + 离线数据与 WebP 素材）
├─ starrail_data/             Python 查询/计算 SDK 与 CLI
└─ tests/                     UI 回归测试（230 项）+ Python 模块与自更新测试（61 项）
```

---

## ❓ 常见问题 (FAQ)

<details>
<summary><b>1. 为什么双击 StarRail MagicData.exe 会弹出管理员权限提示？</b></summary>

EXE 内嵌了 Windows UAC `requireAdministrator` 清单，以确保在受限目录（如 `Program Files`）下也能正常写入本地缓存与执行软件内本体更新。程序仅监听本机 `127.0.0.1`，不向任何第三方服务器上传用户数据。
</details>

<details>
<summary><b>2. 全量包（~91 MB）和增量补丁包（~160 KB）有什么区别？</b></summary>

- **全量成品包（`*-release.zip`）**：包含独立 `.exe` 以及全部 1,800+ 本地化图标与 1024px WebP 立绘，供**新用户首次下载**。
- **增量补丁包（`*-app-patch.zip`）**：只包含程序代码，供**老用户在软件「更新中心」一键秒级升级**，不会覆盖或重新下载本地立绘与已有材料记录。
</details>

<details>
<summary><b>3. 更换电脑时如何迁移我的养成计算器配置？</b></summary>

桌面版的 `localStorage` 配置全部保存在解压目录下的 `data/webview_profile/` 文件夹中；迁移时直接将该文件夹复制到新电脑的同级目录即可保留全部已有材料与掉落参数设置。
</details>

---

## 📄 开源协议与致谢

- 本项目源代码采用 [MIT License](LICENSE) 开源。
- 游戏基础数据来自 [Mar-7th/StarRailRes](https://github.com/Mar-7th/StarRailRes)（AGPL-3.0），配装权重模型参考 StarRailScore，遗器词条与光锥推荐参考 biligame 维基与米游社星穹智库。
- 本项目为开源同人辅助工具，与 HoYoverse / miHoYo 无官方关联；所有游戏角色、名称与美术素材版权归原权利人所有。
