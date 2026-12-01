# MagicData → StarRailCore 自分割对接规范

本文档记录 `MingShengZouZu/StarRail-MagicData` 向 0 号纯数据底库仓库 `MingShengZouZu/StarRailCore` 迁出纯数据与素材的精确边界、落盘约定与运行时降级协议，供 `StarRailCore` 与 `StarRail-Toolbox` 同步对接。

---

## 1. 本机统一落盘路径与定位优先级

- 统一数据落盘目录：`<dataRoot>/data/`
- 定位优先级（已在 `starrail_data/hub.py:get_core_data_dir()` 实现）：
  1. 环境变量 `STARRAIL_DATA_DIR`（最高优先级，直接指向 `<dataDir>`）
  2. 环境变量 `STARRAIL_HUB_HOME` → `<STARRAIL_HUB_HOME>/data`
  3. `%LOCALAPPDATA%\StarRailHub\bootstrap.json` → `<dataRoot>/data`
  4. 均未配置时返回空串，由 `serve.py` 回退本地 `web/`（开发/过渡模式）

---

## 2. 三层按需分包清单与体积基准

| 分包名 | 目标受众 | 现有文件数 | 未压缩体积 | 包内路径前缀（直接解压至 `<dataRoot>/data/`） |
|---|---|---:|---:|---|
| **`core-meta.zip`** | 全生态必装 | 4 | ~1.48 MB | `data.json`, `data.js`, `trace-data.js`, `srdata.js` |
| **`icons-common.zip`** | Calc + OCR + 图鉴列表 | 1,283 | ~6.45 MB | `assets/icon/{character,item,light_cone,relic,skill,property,path}/**` |
| **`art-hd.zip`** | 仅 MagicData 按需下载 | 533 | ~70.60 MB | `assets/image/{character_portrait,character_preview,light_cone_portrait,light_cone_preview}/**`, `assets/bg/starfield.png` |
| **`manifest.json`** | 独立 Release 资产 | 1 | ~1 KB | 直接落盘至 `<dataRoot>/data/manifest.json`（避免循环哈希） |

> **排除项（保留在 MagicData 仓库）**：`web/assets/app.ico`（应用图标）、`web/assets/preview/`（README 截图）。

### `manifest.json` 结构（`schema: "starrail-core-v1"`）
```json
{
  "schema": "starrail-core-v1",
  "version": "1.4.1",
  "gameVersion": "2026-11-26",
  "updatedAt": "2026-12-01T15:10:00Z",
  "packs": {
    "core-meta":    { "version": "1.4.1", "asset": "core-meta.zip",    "sha256": "...", "size": 0 },
    "icons-common": { "version": "1.4.1", "asset": "icons-common.zip", "sha256": "...", "size": 0 },
    "art-hd":       { "version": "1.4.1", "asset": "art-hd.zip",       "sha256": "...", "size": 0 }
  }
}
```

---

## 3. 导出格式与脚本迁出边界

- **前端数据导出格式**：
  - `data.js`：全局挂载 `window.SR_DATA = {...};`
  - `trace-data.js`：全局挂载 `window.SR_TRACE = {...};`（由 `trace.js` 懒加载）
  - `srdata.js`：UMD（浏览器 `window.SRData` / Node `module.exports` / AMD）
- **随数据迁入 `StarRailCore` 的脚本与快照**：
  - `scripts/build.py`、`scripts/update.py`、`scripts/validate.py`、`scripts/fetch_official.py`、`scripts/fetch_relics.py`、`scripts/fetch_lc_rec.py`
  - `data/raw/`（23 个原始 JSON 快照）、`data/trace-layout.json`（行迹坐标模板）
- **留在 `StarRail-MagicData` 的脚本与轻模块**：
  - `scripts/desktop.py`、`scripts/serve.py`、`scripts/self_update.py`、`scripts/package.py`、`scripts/serve.bat`、`scripts/_py.bat`
  - `starrail_data/hub.py`（及极简 `starrail_data/__init__.py`）：仅保留路径定位、三层包状态检测与服务注册功能；历史遗留的 Python 养成计算 SDK（原 `__init__.py` 计算函数与 `__main__.py`）及冗余数据副本 `starrail_data/data/data.json` **已从 MagicData 彻底移除**。
- **一键导出工具（过渡期）**：
  - `python scripts/export_core_packs.py`：在 `dist/starrail-core/` 生成三层 zip、`.sha256` 校验文件与 `manifest.json`。
  - `python scripts/export_core_packs.py --install-local`：额外直接解压安装至本机 `<dataRoot>/data/` 供本地端到端联调。

---

## 4. 素材尺寸现状

- **`icons-common`**：除 `assets/icon/path/`（9 张 `64×64` + 9 张 `512×512`）外，其余 6 类均为统一 **`128×128` PNG**。若 OCR 需要 `64×64` 档，可在 `StarRailCore` 打包脚本中由 Pillow 批量缩放生成。
- **`art-hd`**：均已由 Pillow 转码为 WebP（角色全身 `1024×1024`、半身 `279×380`、光锥大图 `735×1024`、光锥卡面 `324×380`）。

---

## 5. MagicData 运行时加载与降级行为

- `scripts/serve.py` 对 `/data.json`、`/data.js`、`/trace-data.js`、`/srdata.js`、`/manifest.json` 及 `/assets/{icon,image,bg}/*` **优先映射到 `<dataRoot>/data/`**，未命中时回落到本地 `web/`。
- **缺少 `art-hd`**：所有角色/光锥立绘通过 `onerror` 自动回退至 `icons-common` 图标占位，并在首页显示可关闭轻提示横幅。
- **缺少 `core-meta`**：首页展示引导卡片（展示当前 `<dataRoot>/data/` 路径、支持切换目录或引导通过 StarRail-Toolbox 下载基础包），不再白屏。
- **更新页状态可视化**：展示 `core-meta` / `icons-common` / `art-hd` 三层就绪状态徽章与 `manifest.json` 版本。
