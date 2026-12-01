# StarRailHub 生态架构与 StarRailCore 数据对接规范（v2.0）

> 本文档是 `StarRailHub` 全生态（`StarRailCore`、`StarRail-Toolbox`、`StarRail-MagicData`、`StarRail-Calc` 及未来任意独立模块）的**统一架构与接口契约**，合并了生态模块化治理、共享数据目录、轻 Hub 协议与 **0 号纯数据底库 `StarRailCore`** 的三层分包规范。可直接同步至各独立仓库作为开发与发版基准。

---

## 0. 命名总表（防混淆速查）

生态演进过程中出现过多个相近名称，后续**所有新代码、配置与文档**统一按本表严格区分：

| 名称 | 真正含义 | 实际出现位置 | 使用规范 |
|---|---|---|---|
| **`StarRailHub`** | **整个生态的总品牌名**（不是某个独立 EXE） | `%LOCALAPPDATA%\StarRailHub\bootstrap.json`、`STARRAIL_HUB_HOME`、生态级文档 | 仅用于生态总称与 C 盘引导目录 |
| **`<dataRoot>`**（默认建议名 `StarRailHubData`） | **用户自选的本机共享总目录**（内含 `data/`、`user/`、`cache/`、`logs/`、`apps/`） | `bootstrap.json` 中的 `dataRoot` 字段（如 `D:\StarRailHubData`） | 代码中**一律读取 `<dataRoot>`**，绝不写死 `StarRailHubData`；`StarRailHubData` 仅作首次引导的默认文件夹建议名 |
| **`StarRailCore`** | **0 号纯数据底库**（纯数据与分包素材仓，无前端/EXE） | GitHub 仓库 `MingShengZouZu/StarRailCore`、Release 三层包、`schema: "starrail-core-v1"`，落盘至 `<dataRoot>/data/` | 统一指代底库仓库与底库数据包 |
| **`StarRail-MagicData`** | **视觉图鉴前端应用**（纯观察表现层） | GitHub 仓库 `MingShengZouZu/StarRail-MagicData`、模块 `id: "magicdata"` | 统一指代视觉图鉴应用，不再兼指底层数据库 |
| **`StarRail-Calc`** | **独立养成计算器应用** | GitHub 仓库 `MingShengZouZu/StarRail-Calc`、模块 `id: "calc"` | 统一指代养成计算器 |
| **`StarRail-Toolbox`** | **可选模块管家应用** | 模块商店、装卸更新与 `StarRailCore` 分包调度 | 统一指代模块管家 |
| **`StarRailData` / `starrail_data`** | **历史旧名**（拆分前 MagicData 的旧包前缀与旧 Python 包目录） | 仅残留在 MagicData 现有发行包名 `StarRailData-*-release.zip` 与内部 `starrail_data/hub.py` | **禁止用于新模块/新接口命名**；新文档与对话中不再用 `StarRailData` 指代底库或图鉴 |

> **一句话记忆**：品牌叫 **`StarRailHub`**，用户数据盘根目录叫 **`<dataRoot>`**（默认建议叫 `StarRailHubData`），0 号纯数据底库叫 **`StarRailCore`**（落盘在 `<dataRoot>/data/`），视觉图鉴叫 **`StarRail-MagicData`**，历史旧名 **`StarRailData`** 仅作兼容不再新增使用。

---

## 1. 生态定位与职责边界（彻底单向解耦）

```text
                    ┌───────────────────────────────────┐
                    │         StarRail-Toolbox          │  ← 可选模块管家
                    │  注册表 / 商店 / 装卸 / 更新 / 拉起  │    调度应用与底库分包
                    └──────────┬─────────────┬──────────┘
                               │ 管理/拉起    │ 管理/拉起
                               ▼             ▼
          ┌────────────────────────┐   ┌────────────────────────┐
          │   StarRail-MagicData   │   │     StarRail-Calc      │  ← 平等的独立应用
          │    纯视觉图鉴观察前端    │   │     独立养成计算器      │    (及 OCR / 未来模块)
          │ （零内置数据 / 零计算） │   │                        │
          └───────────┬────────────┘   └───────────┬────────────┘
                      │ 只读 data/ + 读写 user/     │ 只读 data/ + 读写 user/
                      └──────────────┬─────────────┘
                                     ▼
            ┌─────────────────────────────────────────────────┐
            │        <用户自选 dataRoot>（本机共享目录）         │
            │  bootstrap.json 指针 + 轻 Hub 协议（无 Core.exe） │
            │   ├── data/   ← 由 StarRailCore 三层分包落盘      │
            │   ├── user/   ← 跨模块共享存档（库存/练度/设置）   │
            │   └── cache/ logs/ services.json                │
            └────────────────────────▲────────────────────────┘
                                     │ GitHub Releases（三层按需分包）
            ┌────────────────────────┴────────────────────────┐
            │     MingShengZouZu/StarRailCore（0 号纯数据底库）  │
            │  上游抓取 → 清洗构建 → 55 项校验 → 三层分包发布    │
            │       （无前端 / 无 GUI / 无 EXE / 无业务计算）    │
            └─────────────────────────────────────────────────┘
```

### 核心原则
1. **0 号纯数据底库独立（`StarRailCore`）**：`MingShengZouZu/StarRailCore` 是全生态唯一的游戏数据与素材生产/分发源头，**不含任何前端、GUI、EXE 或业务计算逻辑**；通过 GitHub Releases 发布三层按需分包与 `manifest.json`（Git 仓本身不存 77 MB+ 大图与压缩包）。
2. **表现层与业务层彻底纯净**：
   - `StarRail-MagicData` 是**纯粹的视觉图鉴观察前端与桌面壳**（专注视觉呈现与准确数据查询观看，不内置游戏数据/立绘素材，不含模块管理与养成计算逻辑）。
   - `StarRail-Calc`（养成计算器）、OCR 及未来新模块各自专注单一业务领域。
3. **无强制中心宿主**：所有桌面应用都是平等的独立应用，用户只安装其中任意 1 个模块也必须能独立运行。
4. **Toolbox 统一治理**：声明式注册表、多镜像下载、本地 ZIP 导入、`.git` 开发仓防误删保护、三层底库分包按需调度、独立进程拉起，全部归属 `StarRail-Toolbox`。
5. **轻 Hub 协议层（无 `Core.exe`）**：不需要用户安装额外常驻底座程序；路径定位、存档原子读写与服务发现由各模块内置的轻量 `hub` 协议代码（~9 KB 级别，跨语言按同一 JSON Schema 实现）完成。

---

## 2. 统一数据与缓存目录规范

### 2.1 C 盘“门牌号”指针与定位优先级
所有模块启动时，按以下固定优先级定位生态总目录 `<dataRoot>` 与底库数据目录 `<dataDir>`：

1. **环境变量 `STARRAIL_DATA_DIR`**（仅覆盖底库数据目录 `<dataDir>`，最高优先级，便于开发/测试指定底库）
2. **环境变量 `STARRAIL_HUB_HOME`**（覆盖生态总目录 `<dataRoot>`，此时 `<dataDir> = <STARRAIL_HUB_HOME>/data`）
3. **门牌号指针文件**：`%LOCALAPPDATA%\StarRailHub\bootstrap.json`
   ```json
   {
     "schema": "starrail-hub-bootstrap-v1",
     "dataRoot": "D:\\StarRailHubData"
   }
   ```
   此时 `<dataDir> = <dataRoot>/data`。
4. **首次引导（全局只弹一次）**：若未配置 `bootstrap.json`，由首个启动的模块弹出目录选择引导（默认建议非 C 盘目录），确认后写入 `bootstrap.json`；后续安装或启动其他任何模块均静默读取，不再重复询问。

> **设计收益**：无论各模块解压在哪个盘符，所有工具仅凭 ~100 字节的 `bootstrap.json` 即可零配置共享同一份底库与存档；C 盘仅留 `bootstrap.json` 与必要时的 `pythonnet_rt`（~500 KB），99.9% 体积落在用户自选盘。

### 2.2 `<dataRoot>` 内部标准目录树
```text
<dataRoot>/                          # 例如 D:\StarRailHubData
├── data/                            # 共享只读底库（由 StarRailCore 三层分包落盘）
│   ├── manifest.json                # 顶层清单（Toolbox 校验后独立写入）
│   ├── data.json                    # [core-meta] 全量角色/光锥/材料/遗器/配装/曲线
│   ├── data.js                      # [core-meta] window.SR_DATA = {...};
│   ├── trace-data.js                # [core-meta] window.SR_TRACE = {...};
│   ├── srdata.js                    # [core-meta] UMD 无依赖只读查询 SDK
│   └── assets/
│       ├── icon/                    # [icons-common] 128×128 通用图标 PNG（含 path 64/512px）
│       ├── image/                   # [art-hd] 高清立绘/半身像/光锥卡面 WebP
│       └── bg/                      # [art-hd] starfield.png
├── user/                            # 共享用户动态存档（独立于任何应用，卸载重装不丢）
│   ├── inventory.json               # 背包材料库存 + 体力（Calc / OCR / 未来模块共享）
│   ├── owned.json                   # 已拥有角色与练度配置
│   └── settings.json                # 生态级偏好设置
├── cache/                           # 各模块独立运行缓存（互不锁文件）
│   ├── magicdata/                   # MagicData 的 WebView2 profile
│   ├── calc/                        # Calc 的 WebView2 profile
│   └── toolbox/                     # Toolbox 的 WebView2 profile
├── logs/                            # 统一运行与崩溃日志
│   ├── magicdata.log
│   ├── calc.log
│   └── toolbox.log
├── services.json                    # 运行时服务发现表（活跃模块 URL/PID/版本）
└── apps/                            # （可选）Toolbox 默认模块安装根目录
    └── <dirName>/
```

---

## 3. `StarRailCore` 三层按需分包与校验协议

### 3.1 Release 资产清单（`MingShengZouZu/StarRailCore`）
每次发布 GitHub Release（Tag `v<version>`）固定产出 **7 个资产**（3 个 `.zip` + 3 个同名 `.sha256` + 1 个独立 `manifest.json`）：

| 资产名 | 分包 ID | 受众 | 包内相对路径（直接解压至 `<dataRoot>/data/`） | 体积参考 |
|---|---|---|---|---:|
| `core-meta.zip` | `core-meta` | **全生态必装** | `data.json`, `data.js`, `trace-data.js`, `srdata.js` | ~0.3 MB |
| `icons-common.zip` | `icons-common` | Calc + OCR + 图鉴列表 | `assets/icon/{character,item,light_cone,relic,skill,property,path}/**` | ~6.1 MB |
| `art-hd.zip` | `art-hd` | 仅视觉图鉴按需下载 | `assets/image/{character_portrait,character_preview,light_cone_portrait,light_cone_preview}/**`, `assets/bg/starfield.png` | ~70.6 MB |
| `manifest.json` | — | 独立 Release 资产 | 直接落盘至 `<dataRoot>/data/manifest.json` | ~1 KB |

> **关键约束**：
> - 三个分包的目录前缀严格互斥，任意顺序解压或单层升级都不会互相覆盖。
> - `manifest.json` **不打入 `core-meta.zip`**，从根源避免哈希循环依赖。
> - 应用私有资源（如 `app.ico`、README 截图、UI 样式）保留在各自应用仓，不进入 `StarRailCore`。

### 3.2 `manifest.json` 格式（`schema: "starrail-core-v1"`）
```json
{
  "schema": "starrail-core-v1",
  "version": "1.4.1",
  "gameVersion": "2026-12-01 23:43:16",
  "updatedAt": "2026-12-01T15:43:40Z",
  "packs": {
    "core-meta":    { "version": "1.4.1", "asset": "core-meta.zip",    "sha256": "<64-hex>", "size": 299232 },
    "icons-common": { "version": "1.4.1", "asset": "icons-common.zip", "sha256": "<64-hex>", "size": 6340052 },
    "art-hd":       { "version": "1.4.1", "asset": "art-hd.zip",       "sha256": "<64-hex>", "size": 74069767 }
  }
}
```
同名 `.sha256` 文件遵循 GNU `sha256sum` 格式：`<64位小写hex>  <文件名>\n`。

### 3.3 Toolbox 安装与增量更新标准流程
1. 从 `MingShengZouZu/StarRailCore` 最新 Release 下载 `manifest.json` 至临时路径。
2. 取当前已安装（或即将安装）模块的 `requires` 并集，得到目标分包集合。
3. 比对本地 `<dataRoot>/data/manifest.json`：仅对**缺失**或 **`sha256` 变更**的分包执行下载。
4. 下载完成后逐包校验 `size` 与 `sha256`；不匹配立即丢弃并报错。
5. 将校验通过的 `.zip` 解压至 `<dataRoot>/data/`。
6. 全部目标分包解压成功后，原子替换写入 `<dataRoot>/data/manifest.json`。

### 3.4 数据文件消费格式速查
| 文件 | 导出格式 | 适用场景 |
|---|---|---|
| `data.json` | UTF-8 JSON | Python / Node / Rust / HTTP 服务直接读取 |
| `data.js` | `window.SR_DATA = {...};` | 浏览器 `<script>` 直接挂载 |
| `trace-data.js` | `window.SR_TRACE = {...};` | 浏览器动态 `<script>` 懒加载行迹树 |
| `srdata.js` | UMD（无外部依赖） | 浏览器 `window.SRData` / Node `module.exports` / AMD 只读查询 |

---

## 4. 轻 Hub 共享协议与运行时降级

所有应用内置轻量 Hub 协议（严禁塞入 OCR 引擎、UI 框架或游戏数据副本），统一实现以下 4 项能力：

1. **目录定位与分包状态检测**：按第 2.1 节解析 `<dataRoot>` 与 `<dataDir>`，检查 `manifest.json` 与三层分包就绪状态。
2. **底库读取与降级链**：
   - 优先读取 `<dataRoot>/data/`（或环境变量 `STARRAIL_DATA_DIR`）。
   - 若本机存在活跃 `MagicData` 服务（查 `services.json`），业务模块亦可通过其只读 HTTP 端点兜底获取。
   - **缺 `art-hd`**：视觉图鉴正常启动，立绘自动回退 `icons-common` 128×128 图标占位，显示可关闭轻提示横幅。
   - **缺 `core-meta`**：不得白屏或崩溃，展示引导页显示当前 `<dataRoot>/data/` 路径，并引导通过 Toolbox 下载基础数据包或重新指定共享目录。
3. **共享用户存档原子读写（带乐观锁 `rev`）**：
   - 统一采用“写临时文件 + 原子 `os.replace`”，防止多模块并发写入损坏：
     ```json
     {
       "schema": "starrail-inventory-v1",
       "rev": 12,
       "updatedAt": "2026-11-28T08:00:00Z",
       "source": "calc",
       "items": { "110111": 45 },
       "stamina": { "current": 180, "max": 240, "reserve": 1200 }
     }
     ```
4. **运行时服务发现（`services.json`）**：
   - 模块启动本地 HTTP 服务后注册到 `<dataRoot>/services.json`，退出时注销；调用方须先校验 PID 存活或 `/api/status` 探活：
     ```json
     {
       "magicdata": { "url": "http://127.0.0.1:8731", "pid": 12345, "version": "1.4.1" },
       "calc":      { "url": "http://127.0.0.1:8732", "pid": 23456, "version": "1.1.1" }
     }
     ```

### `StarRail-MagicData` 本地 HTTP 稳定契约（默认 `127.0.0.1:8731`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/manifest.json`, `/data.json`, `/data.js`, `/trace-data.js`, `/srdata.js` | `GET` | 优先映射 `<dataRoot>/data/` 提供只读底库（带 `ETag`） |
| `/assets/{icon,image,bg}/*` | `GET` | 优先映射 `<dataRoot>/data/assets/`（`ETag` + 缓存头） |
| `/api/status` / `/api/hub/status` | `GET` | 服务存活探针、应用版本与三层底库就绪状态 |
| `/api/hub/data-root` | `POST` | 切换 `<dataRoot>` 并同步更新 `bootstrap.json` |
| `/api/inventory` / `/api/inventory/clear` | `GET` / `POST` | 共享背包材料与体力读写（透传 `<dataRoot>/user/inventory.json`） |
| `/api/app/*` | `GET` / `POST` | MagicData 应用本体版本检查、更新与回滚 |

---

## 5. `StarRail-Toolbox` 注册表与安全治理规范

```json
{
  "schema": "starrail-modules-registry-v2",
  "coreData": {
    "repo": "MingShengZouZu/StarRailCore",
    "manifestAsset": "manifest.json",
    "mirrors": ["https://ghfast.top/", "https://ghproxy.net/", ""]
  },
  "modules": [
    {
      "id": "magicdata",
      "dirName": "StarRail-MagicData",
      "name": "StarRail MagicData（视觉图鉴）",
      "repo": "MingShengZouZu/StarRail-MagicData",
      "type": "standalone-app",
      "requires": ["core-meta", "icons-common", "art-hd"],
      "assetPattern": "StarRailData-*-release.zip",
      "patchPattern": "StarRailData-*-app-patch.zip",
      "mirrors": ["https://ghfast.top/", "https://ghproxy.net/", ""]
    },
    {
      "id": "calc",
      "dirName": "StarRail-Calc",
      "name": "StarRail Calc（养成计算器）",
      "repo": "MingShengZouZu/StarRail-Calc",
      "type": "standalone-app",
      "requires": ["core-meta", "icons-common"],
      "optional": ["inventory.scan", "stamina.scan"],
      "assetPattern": "StarRail-Calc-*-release.zip",
      "patchPattern": "StarRail-Calc-*-app-patch.zip",
      "mirrors": ["https://ghfast.top/", "https://ghproxy.net/", ""]
    }
  ]
}
```

**强制保护规则**：
- 安装/覆盖/卸载目标目录前，若检测到目录内存在 `.git`（开发态源码仓），**必须拒绝操作并给出明确提示**。
- 所有模块以独立进程拉起（`subprocess.Popen`），严禁互相嵌入 DOM 或共享同一 WebView2 进程。

---

## 6. 打包与发版规范

### 6.1 桌面应用仓（双包齐发 + Windows 公共底座）
所有桌面应用（`MagicData`、`Calc`、`Toolbox` 等）发正式 Release 时：
1. **双包齐发**：同时上传完整绿色发行包（`*-<ver>-release.zip`，含 `--onedir` 完整运行时供新用户与 Toolbox 首次安装）与轻量增量补丁包（`*-<ver>-app-patch.zip`，< 1 MB，仅更新程序本体，绝不覆盖用户数据/存档/底库素材）。
2. **PyInstaller + pywebview 统一底座**：
   - `--onedir` 零解压秒开 + 同级 `<exe>.config` 开启 `<loadFromRemoteSources enabled="true"/>`（防 `Zone.Identifier` 触发 `.NET 0x80131515`）。
   - 初始化 `pywebview` 前将 `pythonnet/runtime` 镜像至纯 ASCII 路径 `%LOCALAPPDATA%\StarRailHub\pythonnet_rt`，兼容中文路径。
   - 统一启用 `--uac-admin`，Toolbox 拉起子模块时自动继承权限，全程仅一次 UAC 确认。

### 6.2 `StarRailCore` 纯数据仓（三层分包 + 独立清单）
- 仅通过 `scripts/pack.py`（内置 `validate.py` 55 项门禁）生成并发布 `core-meta.zip`、`icons-common.zip`、`art-hd.zip`（均附 `.sha256`）与 `manifest.json`，不产出 EXE 或补丁包。
