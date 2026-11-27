# StarRail MagicData

**《崩坏：星穹铁道》星穹智库离线版 + 养成计算器**

零外部后端、零登录、开箱即用的离线单页数据库与养成规划工具。采用深空星轨金「星穹智库」视觉风格，图标与高画质 WebP 角色/光锥立绘均本地化存储，支持**独立桌面窗口（无浏览器、无黑框）**启动，内置**游戏数据同步 + GitHub Releases 应用本体自更新**双轨更新中心。

---

## 核心功能

- **角色图鉴与星穹档案**：支持按名称 / 星级 / 属性 / 命途实时筛选（按 `/` 快速搜索）；详情页展示半身图与点击展开 **1024px 全身高清立绘大图**、晋阶/行迹材料汇总与秘境出处、**社区推荐光锥**、StarRailScore 配装推荐，以及 1:1 **交互式行迹图**。
- **光锥图鉴与双层大图**：完整收录全星级光锥属性、技能叠影与 1→80 养成消耗；点击卡片文字查看详情，点击光锥图标直接展开高清大图（从详情弹窗点击大图关闭后平滑返回详情）。
- **遗器图鉴**：按「侵蚀隧洞」与「位面饰品」分类展示 2/4 件套效果与刷取出处。
- **养成计算器**：
  - 角色 + 光锥 + 遗器三槽位联动，支持独立等级区间与「**当前等级已突破**」开关；
  - 角色与 **5★ / 4★ / 3★ 光锥**分别按星级经验曲线精确计算；
  - 内嵌交互式行迹图（支持开荒 / 常用 / 进阶 / 全满预设与单节点自定义勾选）；
  - 刷取计划支持实时填报「已有」抵扣、小数等效一键标记已齐、自定义花萼紫/蓝/绿与周本掉落参数，拆分「历战余响（周本）」与「命运的足迹」，动态汇总开拓力、天数与「刷取路线」。
- **双轨更新中心**：
  - **应用本体更新**：对接 GitHub Releases，按白名单原子升级程序代码（~200 KB），绝不覆盖本地数据与立绘素材，支持更新日志查看与一键回滚。
  - **游戏数据更新**：一键同步最新角色、光锥、行迹、社区光锥推荐、遗器词条与 WebP 素材，自动自检并在异常时回滚。

---

## 快速开始

### 方式一：独立桌面窗口启动（推荐，不依赖浏览器、无边框沉浸体验）

- **成品版（免 Python 环境）**：直接双击根目录 **`StarRail MagicData.exe`**（或在 GitHub Releases 下载），即可以无边框独立桌面窗口运行（顶栏可拖拽、双击最大化、右上角支持最小化 / 最大化 / 关闭）；
- **源码运行**：需要 Python 3.9+ 与 `pywebview`（`pip install pywebview`，Windows 使用系统自带 Edge WebView2）：

```bash
python scripts/desktop.py          # 启动无边框桌面窗口
python scripts/desktop.py --debug  # 开启开发者工具
```

- 关闭窗口自动停止内置本地服务，页面内「更新中心」全部功能可用，养成计算器配置持久化保存在 `data/webview_profile/`。
- 如需自行打包独立 `.exe`（需 `pip install pyinstaller`）：

```bash
python -m PyInstaller --noconfirm --clean --onefile --noconsole --uac-admin --name "StarRail MagicData" --icon "web/assets/app.ico" --paths scripts --distpath . --workpath build/pyi --specpath build/pyi scripts/desktop.py
```

### 方式二：浏览器模式 / 纯离线直接浏览

- 浏览器模式：运行 `scripts/serve.bat` 或 `python scripts/serve.py`（默认 `http://127.0.0.1:8731/`）；
- 纯离线零依赖：直接双击 `web/index.html` 即可浏览全部图鉴、立绘与养成计算器。

---

## 数据更新与打包

```bash
# 联网全量更新（拉取最新解包数据 + 社区光锥推荐 + 重建 + 55 项自检）
python scripts/update.py

# 常用参数
python scripts/update.py --check          # 仅与官方目录只读比对
python scripts/update.py --offline        # 使用本地 data/raw 快照重建
python scripts/update.py --no-icons       # 跳过图标/立绘下载
python scripts/update.py --with-relics    # 同时刷新 biligame 遗器词条
python scripts/update.py --only-trace     # 仅秒级重建行迹图数据

# 打包发行物（dist/ 下生成 release / src / app-patch 压缩包）
python scripts/package.py
```

### 启用应用本体自更新

在 `config/app.json` 中填入你的 GitHub 仓库路径（`owner/repo`）：

```json
{
  "name": "StarRail MagicData",
  "repo": "your-name/StarRail-MagicData",
  "mirrors": ["https://ghproxy.net/", ""]
}
```

发布 GitHub Release（标签如 `v1.2.0`）时，可选上传 `python scripts/package.py --target app-patch` 生成的轻量补丁包，用户在页面「更新」中即可一键秒级升级。

---

## 目录结构

```text
StarRail MagicData/
├─ LICENSE                  MIT 代码协议与第三方数据声明
├─ VERSION                  发行版本号（1.2.0）
├─ pyproject.toml           Python SDK 包配置（starrail_data）
├─ config/app.json          应用本体更新配置（GitHub 仓库与镜像）
├─ scripts/
│  ├─ desktop.py            pywebview 无边框独立桌面壳（内嵌本机服务、单实例前置）
│  ├─ serve.py / serve.bat  本机静态预览与更新 API 服务
│  ├─ update.py / update.bat 数据更新流水线（备份 → 重建 → 对比 → 自检 → 回滚）
│  ├─ build.py              数据聚合、5★/4★/3★ 曲线、WebP 立绘优化与产物生成
│  ├─ self_update.py        GitHub Releases 应用本体自更新与回滚引擎
│  ├─ package.py            发行版 / 源码版 / 本体补丁包打包工具
│  ├─ validate.py           55 项数据一致性与外部锚点自检
│  ├─ fetch_official.py     米游社官方养成计算器目录抓取
│  ├─ fetch_lc_rec.py       米游社官方 Wiki 角色光锥推荐抓取
│  └─ fetch_relics.py       biligame 遗器词条抓取
├─ data/
│  ├─ trace-layout.json     全命途行迹图 1:1 坐标与连线模板
│  └─ raw/                  原始数据快照（供离线重建）
├─ web/                     静态前端（原生 HTML/CSS/JS + 离线数据与 WebP 素材）
├─ starrail_data/           Python 查询/计算 SDK 与 CLI
└─ tests/                   UI 回归测试（230 项）+ Python 模块与自更新测试（61 项）
```

---

## 本地测试

```bash
python scripts/validate.py        # 数据结构、曲线与官方目录交叉校验（55 项）
python tests/test_module.py       # Python SDK、CLI 与本体自更新测试（61 项）
node tests/ui.test.js             # jsdom 全页面交互与计算器回归测试（230 项）
```

---

## 数据精度说明

- **晋阶与行迹材料 / 信用点**：精确（来自游戏解包数据）。
- **等级经验与升级信用点**：端点按官方养成计算器校准（角色 1→80 = `5,800,000`；5★/4★/3★ 光锥 1→80 分别为 `995,700` / `663,800` / `398,280`），段内平滑插值误差约 ±2%。
- **5★ 遗器强化**：+0→+15 逐级精确查表（单件 `76,000` 经验与 `76,000` 信用点）。

---

## 开源协议与致谢

- 本项目代码采用 [MIT License](LICENSE) 开源。
- 游戏基础数据来自 [Mar-7th/StarRailRes](https://github.com/Mar-7th/StarRailRes)（AGPL-3.0），配装权重模型参考 StarRailScore，遗器词条与光锥推荐参考 biligame 维基与米游社星穹智库。所有游戏角色、名称与美术素材版权归 HoYoverse / miHoYo 所有。
