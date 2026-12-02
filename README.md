<div align="center">

<img src="web/assets/app.svg" alt="StarRailMagicData" width="84" height="84" />

# ✦ StarRailMagicData

**【StarRailHub 生态】《崩坏：星穹铁道》纯视觉图鉴与数据观察前端**

角色 / 光锥 / 遗器全维度图鉴 · 交互式星轨行迹树 · 高清立绘沉浸浏览 · 零内置数据单向消费 `StarRailCore`

[![Release](https://img.shields.io/github/v/release/MingShengZouZu/StarRailMagicData?style=flat-square&color=e4c378&label=Release)](https://github.com/MingShengZouZu/StarRailMagicData/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-6ea8fe?style=flat-square)](https://github.com/MingShengZouZu/StarRailMagicData/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/MingShengZouZu/StarRailMagicData/ci.yml?style=flat-square&label=CI)](https://github.com/MingShengZouZu/StarRailMagicData/actions)
[![License](https://img.shields.io/badge/License-MIT-8f9bb2?style=flat-square)](LICENSE)

[界面预览](#1-界面预览) · [生态全家桶](#2-starrailhub-生态全家桶导航) · [核心功能与边界](#3-核心功能与解耦边界) · [快速开始](#4-快速开始普通用户) · [开发与打包](#5-目录结构与开发测试打包)

</div>

---

## 1. 界面预览

遵循 **StarRailHub Design System v1**（星穹黑金智库风，详见 [StarRailCore/docs/CONTRACT.md §8](https://github.com/MingShengZouZu/StarRailCore/blob/main/docs/CONTRACT.md)），原生支持无边框独立桌面端与 `StarRailToolbox` 多标签内嵌模式：

| 角色图鉴首页（94 名角色多维检索） | 角色详情页（高清立绘 / 养成材料 / 刷取路线） |
| :---: | :---: |
| ![角色图鉴首页](docs/screenshots/home.webp) | ![角色详情页](docs/screenshots/detail.webp) |

<details>
<summary>展开查看：交互式星轨行迹树</summary>

![交互式星轨行迹树](docs/screenshots/trace.webp)

</details>

---

## 2. StarRailHub 生态全家桶导航

```mermaid
flowchart TB
  Core["StarRailCore<br/>0 号纯数据与分层素材底库"] -->|<dataRoot>/data/| Magic["StarRailMagicData<br/>纯视觉图鉴观察前端 (:8731)"]
  Core -->|<dataRoot>/data/| Calc["StarRailCalc<br/>独立养成计算器 (:8732)"]
  Core -.->|可选| OCR["StarRailOCR<br/>背包与体力识别 (:8733)"]
  Core -->|<dataRoot>/data/| Runner["StarRailRunner<br/>刷本执行器 (:8734)"]
  Toolbox["StarRailToolbox<br/>模块管家与多标签工作台 (:8730)"] -.->|调度/更新/内嵌托管| Magic
  Toolbox -.->|调度/更新/内嵌托管| Calc
  Toolbox -.->|调度/更新/内嵌托管| OCR
  Toolbox -.->|调度/更新/内嵌托管| Runner
```

| 生态模块 | 仓库 | 职责定位 | 默认端口 |
| :--- | :--- | :--- | :--- |
| **`StarRailMagicData`（当前仓库）** | [MingShengZouZu/StarRailMagicData](https://github.com/MingShengZouZu/StarRailMagicData) | 纯视觉图鉴观察前端（角色 / 光锥 / 遗器 / 行迹图） | `127.0.0.1:8731` |
| `StarRailCore` | [MingShengZouZu/StarRailCore](https://github.com/MingShengZouZu/StarRailCore) | 0 号纯数据底库与三层按需分包、全生态契约总源 | 无 |
| `StarRailToolbox` | [MingShengZouZu/StarRailToolbox](https://github.com/MingShengZouZu/StarRailToolbox) | 可选模块管家、多源下载器与多标签内嵌工作台 | `127.0.0.1:8730` |
| `StarRailCalc` | [MingShengZouZu/StarRailCalc](https://github.com/MingShengZouZu/StarRailCalc) | 独立养成材料计算与刷取规划工作台 | `127.0.0.1:8732` |
| `StarRailOCR` | [MingShengZouZu/StarRailOCR](https://github.com/MingShengZouZu/StarRailOCR) | 零点击背包材料与开拓力 OCR 识别工具 | `127.0.0.1:8733` |
| `StarRailRunner` | [MingShengZouZu/StarRailRunner](https://github.com/MingShengZouZu/StarRailRunner) | 自动化执行器前端（驱动外部小助手刷本） | `127.0.0.1:8734` |

> 全生态统一接口契约与视觉规范见上游权威文档：[StarRailCore/docs/CONTRACT.md](https://github.com/MingShengZouZu/StarRailCore/blob/main/docs/CONTRACT.md)。

---

## 3. 核心功能与解耦边界

- **沉浸式图鉴浏览**：全角色 / 光锥 / 遗器多维筛选与实时检索；详情页支持全屏高清立绘预览、交互式星轨行迹树、光锥 1–5 阶数值原地切换与遗器/光锥配装展示。
- **极致轻量壳体**：零内置游戏数据与高清立绘，完整绿色桌面发行包仅 ~15 MB，增量更新补丁包仅 ~0.1 MB。
- **独立与内嵌双栖**：双击 EXE 独立秒开，亦可由 `StarRailToolbox` 通过 `--no-gui` + `iframe` 无缝内嵌至多标签页，且不强依赖 `window.pywebview`。
- **明确边界**：本仓库**不包含**任何养成材料计算器、OCR 识别引擎、游戏数据抓取脚本或美术素材副本，均由对应生态模块各司其职。

---

## 4. 快速开始（普通用户）

### 方式 A：通过 `StarRailToolbox` 一键安装（推荐）
1. 启动 [StarRailToolbox](https://github.com/MingShengZouZu/StarRailToolbox/releases)，在「模块商店」一键安装 `StarRailMagicData`。
2. Toolbox 会自动按需拉取并校验 `StarRailCore` 三层底库（`core-meta`、`icons-common`、`art-hd`）落盘至 `<dataRoot>/data/`。
3. 直接在 Toolbox 多标签页内打开，或切换为独立窗口运行。

### 方式 B：独立绿色版运行
1. 前往 [Releases](https://github.com/MingShengZouZu/StarRailMagicData/releases) 下载最新 `StarRailMagicData-<ver>-release.zip`（首次完整包）并解压至任意目录（支持中文路径）。
2. 双击 `StarRailMagicData.exe` 启动（免装 Python，内置 Edge WebView2 无边框窗口）。
3. 首次启动会引导选择本机共享数据目录 `<dataRoot>`（建议非 C 盘，例如 `D:\StarRailHubData`）；若尚未安装底库，可在「更新」页查看三层分包状态并通过 Toolbox 同步。

---

## 5. 目录结构与开发、测试、打包

```text
StarRailMagicData/
├── module.json               # 模块元数据（供 StarRailToolbox 识别图标、端口、内嵌与依赖）
├── VERSION                   # 应用版本号
├── config/app.json           # 本体自更新仓库与镜像源配置
├── AGENTS.md                 # 全生态开发铁律（指向 StarRailCore/docs/CONTRACT.md）
├── starrail_data/hub.py      # 轻量 Hub 协议（bootstrap.json 定位、底库三包检测、服务发现）
├── scripts/
│   ├── desktop.py            # pywebview 无边框桌面入口（支持 --no-gui / --smoke-test）
│   ├── serve.py              # 本地 HTTP 服务（优先映射 <dataRoot>/data/，127.0.0.1:8731）
│   ├── self_update.py        # 应用本体增量自更新与回滚
│   └── package.py            # 打包 release / app-patch / src 及 .sha256 校验文件
├── tests/
│   ├── test_module.py        # Hub 定位、三包检测与安全校验单元测试
│   └── ui.test.js            # 前端渲染与交互逻辑自动化测试
└── web/                      # 纯前端静态页面（index.html / style.css / app.js / detail.js / trace.js / assets/app.svg）
```

常用开发命令：
```powershell
# 1. 启动本地桌面窗口（需已配置 <dataRoot>/data/ 或设置 $env:STARRAIL_DATA_DIR）
python scripts/desktop.py

# 2. 仅启动本地 HTTP 服务（无窗口内嵌模式）
python scripts/desktop.py --no-gui

# 3. 运行自动化测试
python tests/test_module.py
node tests/ui.test.js

# 4. 生成发行包、增量补丁包与 .sha256 校验文件
python scripts/package.py --target all
```

---

## 6. 免责声明与开源协议

- 《崩坏：星穹铁道》相关游戏角色名称、图标、立绘与文本素材版权均归 **米哈游（miHoYo / HoYoverse）** 所有。本项目为非商业开源工具前端，不直接分发游戏版权美术资源。
- 数据底库由上游开源项目 [StarRailCore](https://github.com/MingShengZouZu/StarRailCore) 与社区资料整理提供。
- 本项目源代码采用 [MIT License](LICENSE) 开源许可。
