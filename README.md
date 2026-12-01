<div align="center">

<img src="web/assets/app.ico" alt="StarRail MagicData" width="84" height="84" />

# ✦ StarRail MagicData · 崩铁奇妙数据库

**《崩坏：星穹铁道》StarRailCore 生态纯前端视觉图鉴与离线桌面展示端**

极致轻量化（~14.5 MB） · 纯离线零登录 · 高清立绘与星穹动效 · StarRailHub 生态共享数据

[![Release](https://img.shields.io/github/v/release/MingShengZouZu/StarRail-MagicData?style=flat-square&color=e8c46a&label=Release)](https://github.com/MingShengZouZu/StarRail-MagicData/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-3b82f6?style=flat-square)](https://github.com/MingShengZouZu/StarRail-MagicData/releases/latest)
[![Architecture](https://img.shields.io/badge/Data-StarRailCore%20v1-8b7bff?style=flat-square)](#生态架构与数据解耦)
[![Slim](https://img.shields.io/badge/Package-~14.5%20MB%20纯前端壳-10b981?style=flat-square)](#快速开始)
[![License](https://img.shields.io/badge/License-MIT-64748b?style=flat-square)](LICENSE)

[快速开始](#快速开始) · [生态架构](#生态架构与数据解耦) · [核心视觉与功能](#核心视觉与功能) · [桌面端体验](#无边框独立桌面端) · [开发者指南](#开发者指南)

</div>

---

## ✨ 产品定位

**StarRail MagicData（崩铁奇妙数据库）** 是 **StarRailHub 生态**中专注于 **「视觉呈现 + 数据观赏与速查」** 的独立前端桌面端：

- **纯展示、零耦合**：不夹带养成计算器、不管理外部模块、不内置臃肿游戏原始数据与爬虫脚本；所有游戏数据与高清立绘均由 0 号纯数据底库 [**`StarRailCore`**](https://github.com/MingShengZouZu/StarRailCore) 统一供给。
- **全生态共用一份数据**：与 `StarRail-Calc`（养成计算器）、`StarRail-Toolbox`（生态总控）共享 `<dataRoot>/data/`，绝不重复下载与占用磁盘。
- **极致轻量化**：桌面成品包体积由 94 MB 直降至 **~14.5 MB**，软件内一键本体升级补丁仅 **~100 KB**。

---

## 🏗️ 生态架构与数据解耦

```mermaid
flowchart LR
  Core["0 号底库 StarRailCore<br/>core-meta / icons-common / art-hd"] -->|"Toolbox 按需拉取校验"| Root["&lt;dataRoot&gt;/data/<br/>manifest.json + data.* + assets/"]
  Root -->|"零改动优先映射"| MagicData["StarRail MagicData<br/>崩铁奇妙数据库（视觉图鉴端）"]
  Root -->|"共用 core-meta + icons-common"| Calc["StarRail-Calc<br/>独立养成计算器"]
  Root -->|"统一调度与更新"| Toolbox["StarRail-Toolbox<br/>生态总控工具箱"]
```

- **路径定位优先级**：`STARRAIL_DATA_DIR` → `STARRAIL_HUB_HOME/data` → `%LOCALAPPDATA%\StarRailHub\bootstrap.json` 指向的 `<dataRoot>/data/`。
- **三层按需包优雅降级**：
  - 缺 `art-hd`（高清立绘包）时，卡片与详情立绘自动回退至 `icons-common` 图标占位，并在首页展示可关闭轻提示；
  - 缺 `core-meta`（基础数据包）时，展示清晰的共享目录引导卡片，不再白屏。

---

## 🎨 核心视觉与功能

| 模块 | 亮点特性 |
| --- | --- |
| **角色星穹图鉴** | 多维组合筛选（星级 / 属性 / 命途）与 `/` 瞬时检索；五星暖金 / 四星星紫卡片流光扫过动效；零抖动筛选栏与固定滚动条槽位。 |
| **角色星穹档案 Hero** | 元素色氛围呼吸光晕 + 命途纹章微浮 + 4 格核心 KPI；点击半身图居中弹出 `1024×1024` 高清全身立绘；4 大标签页（养成材料 / 推荐配装 / 行迹与技能 / 同命途光锥）。 |
| **交互式行迹图** | 1:1 还原星铁各命途星盘布局，支持多级技能 `+/-` 实时调级、小属性与额外能力双击点亮/前置级联校验、全等级消耗汇总与加强角色形态切换。 |
| **光锥 & 遗器图鉴** | 竖版光锥卡面大图弹窗，原地切换叠影 1–5 阶数值（金色脉冲反馈、零整窗重建抖动）；遗器按隧洞遗器 / 位面饰品分类展示与社区推荐角色联动跳转。 |
| **更新与生态状态中心** | 软件本体 GitHub Releases 一键增量升级与回滚；实时展示共享数据目录路径与 `StarRailCore` 三层包（`core-meta` / `icons-common` / `art-hd`）就绪状态徽章。 |

---

## 🚀 快速开始

### 方式一：下载独立桌面版（推荐）

1. 前往 [**Releases 最新版本页**](https://github.com/MingShengZouZu/StarRail-MagicData/releases/latest) 下载 **`StarRailData-<版本号>-release.zip`**（约 14.5 MB，免 Python 环境）。
2. 解压至任意目录（支持中文路径），双击 **`StarRail MagicData.exe`**。
3. **首次启动引导**：弹窗引导选择 `<dataRoot>` 共享数据与缓存目录（建议选非 C 盘，路径自动写入 `%LOCALAPPDATA%\StarRailHub\bootstrap.json` 供全生态共用）。
4. 通过 **StarRail-Toolbox** 拉取 `StarRailCore` 三层数据包至 `<dataRoot>/data/`，即可畅享全量离线高清图鉴。

### 方式二：源码运行（开发者）

需要 **Python 3.9+** 与 `pywebview`（Windows 直接复用系统内置 Edge WebView2）：

```bash
git clone https://github.com/MingShengZouZu/StarRail-MagicData.git
cd StarRail-MagicData
pip install pywebview

# 确保 <dataRoot>/data/ 已由 StarRailCore 就绪，或通过 STARRAIL_DATA_DIR 指定数据目录
python scripts/desktop.py
```

---

## 🖥️ 无边框独立桌面端

- **深空星轨无边框顶栏**：内置最小化 / 最大化与还原 / 关闭按钮，支持拖拽顶栏移动与双击最大化。
- **单实例保护 & 干净退出**：重复启动自动激活已有窗口；退出时自动注销 `<dataRoot>/services.json` 中的本进程记录。
- **共享缓存目录**：Edge WebView2 持久化缓存统一写入 `<dataRoot>/cache/magicdata/`，不再污染程序目录或 C 盘。
- **常用快捷键**：任意页面按 `/` 聚焦搜索框；按 `Esc` 逐层关闭立绘大图、详情弹窗或返回上一页。

---

## 🛠️ 开发者指南

### 目录结构（`v1.5.0` 纯前端解耦版）

```text
StarRail-MagicData/
├── web/                  # 纯静态前端（index.html / style.css / app.js / detail.js / trace.js + app.ico / starfield.png）
├── scripts/              # 桌面壳与本机服务（desktop.py / serve.py / self_update.py / package.py / serve.bat）
├── starrail_data/        # 轻量运行时定位模块（hub.py：bootstrap.json / 三层包检测 / services.json）
├── config/app.json       # 应用本体自更新仓库配置
├── docs/                 # 生态协同规范与 StarRailCore 拆分协议
└── tests/                # Python 回归测试（test_module.py）与 jsdom 前端测试（ui.test.js）
```

### 运行自动化测试

```bash
# Python 回归测试（路径定位、外部数据映射、本体升级回滚、防路径穿越）
python tests/test_module.py

# 前端回归测试（需 tests/ 下已安装 jsdom，自动从 <dataRoot>/data/ 读取 StarRailCore 数据）
node tests/ui.test.js
```

### 打包发行（双包并行）

```bash
# 生成完整桌面发行包（~14.5 MB）与软件内增量补丁包（~0.1 MB）
python scripts/package.py --target release
python scripts/package.py --target app-patch
```

---

## 📄 开源协议

- 本仓库程序代码采用 [MIT License](LICENSE)。
- 外部引用的《崩坏：星穹铁道》游戏数据与图片素材均由独立底库 `StarRailCore` 管理，版权归米哈游（miHoYo / HoYoverse）及相关开源数据项目所有，仅供玩家学习与离线查询使用。
