(() => {
  const D = window.SR_DATA;
  if (!D) { document.getElementById('meta').textContent = 'data.js 未加载'; return; }

  const ICON = D.meta.iconBase;
  const items = D.items;
  const chars = D.characters;
  const cones = D.lightCones || [];
  const relics = D.relics || [];
  const CURVES = D.curves;
  const MAXLV = D.meta.maxLevel || 80;

  const KIND_NAME = {
    stagnant: '凝滞虚影', calyx: '拟造花萼', echo: '历战余响', weekly: '历战余响',
    enemy: '敌人掉落', trace_stone: '命运的足迹', credits: '信用点', exp: '经验',
  };
  const MAT_ORDER = { stagnant: 0, calyx: 1, weekly: 2, trace_stone: 3, enemy: 4, credits: 5, exp: 6 };

  const $ = (s, r = document) => r.querySelector(s);
  const q = $('#q'), grid = $('#grid'), detail = $('#detail'), home = $('#home');
  const filters = $('#filters'), empty = $('#empty'), homeCount = $('#home-count'), homeMeta = $('#home-meta'), homeReset = $('#home-reset');
  const modulesView = $('#modules'), modulesList = $('#modules-list');
  const lcView = $('#lightcones'), lcGrid = $('#lc-grid'), lcEmpty = $('#lc-empty'), lcq = $('#lcq');
  const lcFilters = $('#lc-filters'), lcCount = $('#lc-count'), lcModal = $('#lc-modal'), lcArtModal = $('#lc-art-modal');
  const relicsView = $('#relics'), relicGrid = $('#relic-grid'), relicFilters = $('#relic-filters'), relicCount = $('#relic-count'), relicEmpty = $('#relic-empty'), rq = $('#rq'), relicModal = $('#relic-modal');
  const upd = $('#update'), updVer = $('#upd-ver'), updLog = $('#upd-log');
  const updRun = $('#upd-run'), updOff = $('#upd-offline'), updChk = $('#upd-check'), updTrace = $('#upd-trace');
  const updNoIcons = $('#upd-no-icons'), updWithRelics = $('#upd-with-relics');
  const updDot = $('#upd-dot'), updTimer = $('#upd-timer'), updReload = $('#upd-reload'), updCancel = $('#upd-cancel');
  const updSteps = $('#upd-steps'), updDiff = $('#upd-diff'), updConsole = $('#upd-console');
  const updSubbar = $('#upd-subbar'), updSubLbl = $('#upd-sub-lbl'), updSubPct = $('#upd-sub-pct'), updSubFill = $('#upd-sub-fill');
  const updOutTitle = $('#upd-out-title'), updOutCopy = $('#upd-out-copy'), updOutClose = $('#upd-out-close');
  const updLive = $('#upd-live'), updOut = $('#upd-out');
  const navlinks = [...document.querySelectorAll('.navlink')];

  const filterState = { rarity: 0, element: '', path: '' };

  /* ---------- 官方原版特殊材料图标（信用点 / 遗失晶块 / 遗失碎金） ---------- */
  const SRIcons = {
    credit: ICON + 'icon/item/2.png',
    relicCrystal: ICON + 'icon/item/233.png',
    relicFragment: ICON + 'icon/item/232.png',
  };
  window.SRIcons = SRIcons;

  /* ---------- 全局渐进动效与平滑尺寸变化工具 ---------- */
  const SRAnim = (() => {
    const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    function stagger(root, sel, step = 16, maxDelay = 240, maxItems = 24) {
      if (!root || reduced()) return;
      const els = root.querySelectorAll(sel);
      const limit = Math.min(els.length, maxItems);
      for (let i = 0; i < limit; i++) {
        const el = els[i];
        el.style.setProperty('--sr-d', Math.min(i * step, maxDelay) + 'ms');
        el.classList.remove('sr-stagger-item');
        el.classList.add('sr-stagger-item');
      }
    }
    function enter(el) {
      if (!el || reduced()) return;
      el.classList.remove('sr-view-enter');
      void el.offsetWidth;
      el.classList.add('sr-view-enter');
    }
    function bump(el) {
      if (!el || reduced()) return;
      el.classList.remove('sr-num-bump');
      void el.offsetWidth;
      el.classList.add('sr-num-bump');
    }
    function smoothSize(el, mutate) {
      if (!el || typeof mutate !== 'function') return;
      if (reduced() || typeof requestAnimationFrame !== 'function') {
        mutate();
        return;
      }
      if (el._srSizeTimer) {
        clearTimeout(el._srSizeTimer);
        el._srSizeTimer = null;
      }
      const before = el.getBoundingClientRect().height;
      el.classList.remove('sr-sizing');
      el.style.height = '';
      mutate();
      const after = el.getBoundingClientRect().height;
      if (before <= 0 && after <= 0) return;
      if (Math.abs(after - before) < 2) return;
      el.style.height = before + 'px';
      el.classList.add('sr-sizing');
      void el.offsetHeight;
      requestAnimationFrame(() => {
        el.style.height = after + 'px';
      });
      const finish = () => {
        el.classList.remove('sr-sizing');
        el.style.height = '';
        el.removeEventListener('transitionend', onEnd);
        if (el._srSizeTimer) { clearTimeout(el._srSizeTimer); el._srSizeTimer = null; }
      };
      const onEnd = (ev) => { if (ev.target === el && ev.propertyName === 'height') finish(); };
      el.addEventListener('transitionend', onEnd);
      el._srSizeTimer = setTimeout(finish, 340);
    }
    return { stagger, enter, bump, smoothSize };
  })();
  window.SRAnim = SRAnim;

  /* ---------- 工具 ---------- */
  const fmt = n => n.toLocaleString('en-US');
  const star = n => '★'.repeat(n);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const iconUrl = p => p ? ICON + p : '';

  function matList(obj) {
    return Object.entries(obj).map(([id, count]) => ({ id, count, it: items[id] || { name: id, rarity: 1, kind: 'other', sources: [] } }))
      .sort((a, b) => (MAT_ORDER[a.it.kind] ?? 9) - (MAT_ORDER[b.it.kind] ?? 9)
        || b.it.rarity - a.it.rarity || b.count - a.count);
  }

  /* ---------- 首页 ---------- */
  function eleDisplayColor(name, rawColor) {
    if (name === '量子') return '#5c6eff';
    if (name === '物理') return '#dce2ee';
    return rawColor || '#999';
  }

  function renderFilters() {
    const pathIcons = new Map();
    const eleColors = new Map();
    for (const c of chars) {
      if (c.path && !pathIcons.has(c.path)) pathIcons.set(c.path, c.pathIcon || '');
      if (c.element && !eleColors.has(c.element)) eleColors.set(c.element, eleDisplayColor(c.element, c.elementColor));
    }
    const rarityRow = [{ v: 0, t: '全部' }, { v: 5, t: '5★' }, { v: 4, t: '4★' }];
    const eleRow = [{ v: '', t: '全部' }, ...[...eleColors.entries()].map(([n, col]) => ({ v: n, t: n, color: col }))];
    const pathRow = [{ v: '', t: '全部' }, ...[...pathIcons.entries()].map(([n, ic]) => ({ v: n, t: n, icon: ic }))];

    const renderRow = (label, rowIdx, itemsRow, activeVal) => `
      <div class="filter-row">
        <span class="filter-lbl">${label}</span>
        ${itemsRow.map(o => {
          const on = activeVal === o.v;
          const dot = o.color ? `<i class="edot" style="--ec:${esc(o.color)}"></i>` : '';
          const ico = o.icon ? `<img class="pico" src="${iconUrl(o.icon)}" alt="">` : '';
          return `<button class="chip${on ? ' on' : ''}" data-row="${rowIdx}" data-v="${esc(o.v)}">${dot}${ico}${esc(o.t)}</button>`;
        }).join('')}
      </div>`;

    filters.innerHTML =
      renderRow('星级', 0, rarityRow, filterState.rarity) +
      renderRow('属性', 1, eleRow, filterState.element) +
      renderRow('命途', 2, pathRow, filterState.path);
  }

  function applyFilter() {
    const kw = q.value.trim().toLowerCase();
    return chars.filter(c =>
      (!kw || c.name.toLowerCase().includes(kw) || c.id.includes(kw)
        || (c.element || '').toLowerCase().includes(kw) || (c.path || '').toLowerCase().includes(kw))
      && (!filterState.rarity || c.rarity === filterState.rarity)
      && (!filterState.element || c.element === filterState.element)
      && (!filterState.path || c.path === filterState.path));
  }

  function renderGrid() {
    const list = applyFilter();
    const hasFilter = !!(filterState.rarity || filterState.element || filterState.path || q.value.trim());
    if (homeCount) homeCount.textContent = list.length === chars.length ? `共 ${chars.length} 名` : `${list.length} / ${chars.length} 名`;
    if (homeMeta) homeMeta.hidden = !hasFilter;
    if (homeReset) homeReset.hidden = !hasFilter;
    SRAnim.smoothSize(grid, () => {
      grid.innerHTML = list.map(c => {
        const ec = eleDisplayColor(c.element, c.elementColor);
        const art = iconUrl(c.preview || c.icon);
        const fb = iconUrl(c.icon);
        return `
        <div class="card r${c.rarity}" data-id="${c.id}">
          <img class="card-art" src="${art}" alt="${esc(c.name)}" loading="lazy" decoding="async" onerror="if(this.dataset.fb){this.style.visibility='hidden'}else{this.dataset.fb='1';this.src='${fb}'}">
          <div class="card-badges">
            <span class="card-ele"><i style="--ec:${esc(ec)}"></i>${esc(c.element)}</span>
            ${c.pathIcon ? `<span class="card-path" title="${esc(c.path)}"><img src="${iconUrl(c.pathIcon)}" alt="${esc(c.path)}"></span>` : ''}
          </div>
          <div class="card-overlay">
            <div class="nm" title="${esc(c.name)}">${esc(c.name)}</div>
            <div class="meta"><span class="stars">${star(c.rarity)}</span><span class="c-path-txt">${esc(c.path)}</span></div>
          </div>
          <a class="card-calc" href="#/calc/c/${c.id}" title="加入材料计算" aria-label="加入材料计算" data-tip="加入材料计算">+</a>
        </div>`;
      }).join('');
    });
    SRAnim.stagger(grid, '.card', 14, 220);
    empty.hidden = list.length > 0;
  }

  /* ---------- 详情（委托给 web/detail.js） ---------- */
  const detailCtrl = (typeof window.SRDetailView !== 'undefined' && window.SRDetailView.create)
    ? window.SRDetailView.create({
      D, chars, cones, items, relics,
      KIND_NAME, $, fmt, esc, star, iconUrl, matList, eleDisplayColor,
      prevNavEntry: () => prevNavEntry(),
      goBackFromDetail: () => goBackFromDetail(),
      openLcModal: (lc, rankIdx) => openLcModal(lc, rankIdx),
    })
    : null;

  function renderDetail(c) {
    if (detailCtrl) detailCtrl.render(c);
  }

  /* ---------- 扩展模块宿主（模块中心 / 检测 / 下载 / 独立程序拉起） ---------- */
  const navCalcLink = $('#nav-calc');

  const IS_LIVE_HTTP = /^https?:$/i.test(location.protocol || '');
  let allModulesInfo = [];
  let calcModInfo = null;
  let calcModChecked = false;
  let calcModPolling = false;

  function isCalcInstalled() {
    return !!(calcModInfo && calcModInfo.installed);
  }

  function updateCalcNavState() {
    const ready = isCalcInstalled();
    // 未安装时：顶栏不显眼展示「养成计算器」，卡片/详情里的加入计算器按钮同步隐藏；统一在「模块」中心提示与下载
    if (navCalcLink) {
      navCalcLink.hidden = !ready;
      navCalcLink.title = ready ? '打开独立养成计算器程序（StarRail-Calc）' : '';
    }
    document.body.classList.toggle('no-calc-mod', !ready);
  }

  function openCalcStandalone(params) {
    if (IS_LIVE_HTTP && typeof fetch === 'function') {
      const payload = {};
      if (params && params.char) payload.char = String(params.char);
      if (params && params.lc) payload.lc = String(params.lc);
      if (params && params.relic) payload.relic = String(params.relic);
      fetch('/api/modules/calc/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
        body: JSON.stringify(payload),
      }).then(r => r.json()).then(d => {
        if (!d || !d.ok) {
          alert('启动独立养成计算器失败：' + ((d && d.error) || '请先在「模块」中心安装或更新 StarRail-Calc'));
        }
      }).catch(e => {
        alert('无法连接本机服务启动 StarRail-Calc：' + (e && e.message || e));
      });
      return true;
    }
    return false;
  }

  async function detectCalcModule(force) {
    if (calcModChecked && !force && calcModInfo) return calcModInfo;
    if (typeof fetch !== 'function' || !IS_LIVE_HTTP) {
      calcModChecked = true;
      if (!calcModInfo) {
        calcModInfo = {
          id: 'calc', name: '养成计算器', installed: false, version: '',
          repo: 'MingShengZouZu/StarRail-Calc',
          description: '独立养成规划桌面程序：可单独启动，共享本机数据底库，支持从图鉴传送角色/光锥/遗器与 StarRailOCR 背包体力实时联动。',
          dependenciesReady: true, dependencies: [{ id: 'core-data', ready: true }],
        };
        allModulesInfo = [calcModInfo];
      }
      updateCalcNavState();
      return calcModInfo;
    }
    try {
      const r = await fetch('/api/modules', { cache: 'no-store' });
      if (r.ok) {
        const data = await r.json();
        if (data && Array.isArray(data.modules)) {
          allModulesInfo = data.modules;
          const found = data.modules.find(m => m.id === 'calc');
          if (found) calcModInfo = found;
        }
      }
    } catch (e) { /* ignore */ }
    calcModChecked = true;
    updateCalcNavState();
    return calcModInfo;
  }

  function renderModuleCardHtml(info, progress) {
    const prog = progress || info.progress || {};
    const running = !!prog.running;
    const installed = !!info.installed;
    const pct = (prog.dlTotal > 0) ? Math.min(100, Math.round((prog.dlDone / prog.dlTotal) * 100)) : (running ? 35 : 0);
    const depsHtml = (info.dependencies || [{ id: 'core-data', ready: true }]).map(d =>
      `<span class="mod-dep ${d.ready ? 'ok' : 'miss'}">${d.ready ? '✓' : '✕'} ${esc(d.id)}${d.ready ? ' 已就绪' : ' 缺失'}</span>`
    ).join('');
    const repoUrl = info.repo ? `https://github.com/${info.repo}` : '';
    const statusPill = installed
      ? `<span class="mod-status-pill on">已安装${info.version && info.version !== 'local' ? ' v' + esc(info.version) : ''}</span>`
      : `<span class="mod-status-pill">未安装</span>`;
    const actsHtml = installed
      ? `<button type="button" class="btn-primary" data-mod-open="${esc(info.id)}">打开独立工作台 ↗</button>
         <button type="button" class="chip" data-mod-install="${esc(info.id)}" ${(!IS_LIVE_HTTP || running) ? 'disabled' : ''}>重新下载 / 更新</button>
         <button type="button" class="chip" data-mod-uninstall="${esc(info.id)}" ${(!IS_LIVE_HTTP || running) ? 'disabled' : ''}>卸载模块</button>`
      : `<button type="button" class="btn-primary" id="mod-install-btn" data-mod-install="${esc(info.id)}" ${(!IS_LIVE_HTTP || running) ? 'disabled' : ''}>
           ${running ? '正在下载安装…' : `下载并安装 ${esc(info.name || info.id)}`}
         </button>
         <button type="button" class="chip" id="mod-import-btn" data-mod-import="${esc(info.id)}" ${(!IS_LIVE_HTTP || running) ? 'disabled' : ''}>导入本地模块包 (.zip)</button>
         <input type="file" id="mod-import-file" data-mod-file="${esc(info.id)}" accept=".zip,application/zip" hidden>
         <button type="button" class="chip" id="mod-redetect-btn" data-mod-redetect="1" ${running ? 'disabled' : ''}>重新检测</button>`;

    return `
      <div class="mod-card">
        <div class="mod-card-head">
          <div class="mod-icon">✦</div>
          <div>
            <div class="mod-title-row">
              <h2>${esc(info.name || info.id)}</h2>
              ${statusPill}
            </div>
            <p class="mod-desc">${esc(info.description || '')}</p>
          </div>
        </div>

        <div class="mod-meta-grid">
          <div><span class="k">独立仓库</span><span class="v">${repoUrl ? `<a href="${esc(repoUrl)}" target="_blank" rel="noopener">${esc(info.repo)}</a>` : '—'}</span></div>
          <div><span class="k">打开方式</span><span class="v">独立桌面程序（可单独运行，共享本机数据底库）</span></div>
          <div><span class="k">依赖检测</span><span class="v mod-deps">${depsHtml}</span></div>
          <div><span class="k">安装目录</span><span class="v"><code>../${esc(info.dirName || info.id)}/</code>（与主程序平级，兼容共享目录）</span></div>
        </div>

        ${running || prog.error ? `
          <div class="mod-prog-box ${prog.error ? 'is-err' : ''}">
            <div class="mod-prog-lbl">${esc(prog.stageLabel || (prog.error ? ('安装失败：' + prog.error) : '正在下载安装…'))}</div>
            ${running ? `<div class="mod-prog-bar"><i style="width:${pct}%"></i></div>` : ''}
          </div>` : ''}

        <div class="mod-acts">${actsHtml}</div>
        ${!IS_LIVE_HTTP ? '<p class="hint">当前为纯静态预览模式，请通过本机服务（StarRail MagicData.exe 或 scripts/serve.py）启动以启用下载安装。</p>' : ''}
      </div>`;
  }

  function bindModuleCardEvents(scope) {
    if (!scope) return;
    scope.querySelectorAll('[data-mod-open]').forEach(btn => {
      btn.onclick = () => {
        openCalcStandalone(null);
      };
    });
    scope.querySelectorAll('[data-mod-install]').forEach(btn => {
      btn.onclick = () => startCalcModuleInstall();
    });
    scope.querySelectorAll('[data-mod-import]').forEach(btn => {
      const id = btn.dataset.modImport;
      const fileInp = scope.querySelector(`[data-mod-file="${id}"]`);
      if (!fileInp) return;
      btn.onclick = () => fileInp.click();
      fileInp.onchange = async () => {
        const f = fileInp.files && fileInp.files[0];
        if (!f) return;
        fileInp.value = '';
        updateModuleViews({ running: true, stageLabel: `正在导入 ${f.name}…`, dlDone: 50, dlTotal: 100 });
        try {
          const r = await fetch(`/api/modules/${id}/import`, {
            method: 'POST',
            headers: { 'X-SR-Request': '1', 'Content-Type': 'application/zip' },
            body: f,
          });
          const data = await r.json();
          if (!r.ok || !data.ok) throw new Error((data && data.error) || ('HTTP ' + r.status));
          await onCalcInstalled();
        } catch (e) {
          updateModuleViews({ running: false, error: e.message || String(e), stageLabel: '导入失败：' + (e.message || e) });
        }
      };
    });
    scope.querySelectorAll('[data-mod-uninstall]').forEach(btn => {
      btn.onclick = () => uninstallCalcModule();
    });
    scope.querySelectorAll('[data-mod-redetect]').forEach(btn => {
      btn.onclick = async () => {
        await detectCalcModule(true);
        if (modulesView && !modulesView.hidden) renderModulesCenter();
      };
    });
  }

  function updateModuleViews(progress) {
    if (modulesView && !modulesView.hidden) renderModulesCenter(progress);
  }

  function renderModulesCenter(progress) {
    if (!modulesList) return;
    const list = allModulesInfo.length ? allModulesInfo : [{
      id: 'calc', name: '养成计算器', installed: isCalcInstalled(), version: (calcModInfo && calcModInfo.version) || '',
      repo: 'MingShengZouZu/StarRail-Calc',
      description: '独立养成规划桌面程序：可单独启动，共享本机数据底库，支持从图鉴传送角色/光锥/遗器与 StarRailOCR 背包体力实时联动。',
      dependencies: [{ id: 'core-data', ready: true }], dependenciesReady: true,
    }];
    modulesList.innerHTML = list.map(m => renderModuleCardHtml(m, m.id === 'calc' ? progress : null)).join('');
    bindModuleCardEvents(modulesList);
  }

  async function onCalcInstalled() {
    await detectCalcModule(true);
    updateCalcNavState();
    if (modulesView && !modulesView.hidden) {
      renderModulesCenter();
    }
  }

  async function startCalcModuleInstall() {
    updateModuleViews({ running: true, stageLabel: '正在向本机服务发起安装请求…', dlDone: 0, dlTotal: 0 });
    try {
      const r = await fetch('/api/modules/calc/install', {
        method: 'POST',
        headers: { 'X-SR-Request': '1' },
      });
      const data = await r.json();
      if (!r.ok && r.status !== 409) throw new Error((data && data.error) || ('HTTP ' + r.status));
      pollCalcInstallProgress();
    } catch (e) {
      updateModuleViews({ running: false, error: e.message || String(e), stageLabel: '触发安装失败：' + (e.message || e) });
    }
  }

  async function pollCalcInstallProgress() {
    if (calcModPolling) return;
    calcModPolling = true;
    try {
      for (let i = 0; i < 180; i++) {
        await new Promise(r => setTimeout(r, 500));
        const r = await fetch('/api/modules/calc/progress', { cache: 'no-store' });
        if (!r.ok) continue;
        const p = await r.json();
        if (p.running) {
          updateModuleViews(p);
          continue;
        }
        if (p.stage === 'done' && p.result && p.result.ok) {
          await onCalcInstalled();
          return;
        }
        updateModuleViews({ running: false, error: p.error || '安装未完成', stageLabel: p.stageLabel || ('安装失败：' + (p.error || '未知错误')) });
        return;
      }
    } finally {
      calcModPolling = false;
    }
  }

  async function uninstallCalcModule() {
    if (!confirm('确认卸载「养成计算器 (StarRail-Calc)」模块？卸载后可随时在模块中心重新下载安装，本地背包数据不受影响。')) return;
    try {
      const r = await fetch('/api/modules/calc/uninstall', { method: 'POST', headers: { 'X-SR-Request': '1' } });
      const data = await r.json();
      if (!r.ok || !data.ok) throw new Error((data && data.error) || '卸载失败');
      await detectCalcModule(true);
      updateCalcNavState();
      if (modulesView && !modulesView.hidden) renderModulesCenter();
    } catch (e) {
      alert('卸载失败：' + (e.message || e));
    }
  }

  detectCalcModule(false);

  /* ---------- 更新页 ---------- */
  function renderUpdate() {
    const m = D.meta || {};
    const cell = (k, v) => `<div class="vcell"><span class="k">${k}</span><span class="v">${v}</span></div>`;
    updVer.innerHTML =
      cell('数据版本', esc(m.generatedAt || '未知')) +
      cell('角色', `${D.characters.length} 个`) +
      cell('光锥', `${D.lightCones.length} 个`) +
      cell('材料', `${D.items ? Object.keys(D.items).length : 0} 种`) +
      cell('遗器', `${(D.relics || []).length} 套`);

    const log = window.SR_UPDATE_LOG || [];
    if (!log.length) {
      updLog.innerHTML = `<p class="hint">还没有更新记录。跑一次 <code>python scripts/update.py</code> 后，这里会列出每次更新的时间、模式和新增内容。</p>`;
      return;
    }
    const LIMIT = 4;
    const expanded = updLog.dataset.all === '1';
    const shown = expanded ? log : log.slice(0, LIMIT);
    const modeLabel = { offline: '离线重建', trace: '行迹重建', online: '在线更新' };
    updLog.innerHTML = `<ol class="loglist">` + shown.map(e => {
      const ch = e.changes || {};
      const keys = ['characters', 'lightCones', 'items', 'relics'];
      const added = keys.flatMap(k => ((ch[k] || {}).added || []));
      const removed = keys.flatMap(k => ((ch[k] || {}).removed || []));
      const mClass = e.mode === 'trace' ? 'trace' : (e.mode === 'offline' ? '' : 'online');
      const chips = [
        ...added.slice(0, 8).map(n => `<span class="log-chip">+ ${esc(n)}</span>`),
        ...removed.slice(0, 4).map(n => `<span class="log-chip rem">- ${esc(n)}</span>`),
      ].join('');
      const countsTxt = e.mode === 'trace'
        ? '仅重建 web/trace-data.js'
        : `角色 ${e.before.characters}→${e.after.characters} · 光锥 ${e.before.lightCones}→${e.after.lightCones} · 材料 ${e.before.items}→${e.after.items}${e.after.relics !== undefined ? ` · 遗器 ${e.before.relics}→${e.after.relics}` : ''}`;
      return `<li class="logitem">
        <div class="loghead"><b>${esc(e.at)}</b>
          <span class="log-badge ${mClass}">${modeLabel[e.mode] || '在线更新'}</span>
          ${e.validate ? `<span class="log-badge ok">${esc(e.validate)}</span>` : ''}
          <span class="hint">${countsTxt}</span>
        </div>
        ${chips ? `<div class="log-chips">${chips}</div>` : (e.mode !== 'trace' ? `<div class="hint">新增 ${added.length} 个实体</div>` : '')}
      </li>`;
    }).join('') + `</ol>` + (log.length > LIMIT
      ? `<button class="btn ghost sm" id="log-more">${expanded ? '收起' : `展开全部 ${log.length} 条`}</button>`
      : '');
    const more = document.getElementById('log-more');
    if (more) more.onclick = () => {
      updLog.dataset.all = expanded ? '' : '1';
      renderUpdate();
      if (expanded) updLog.scrollIntoView({ block: 'nearest' });
    };
  }

  /* ---------- 更新服务（serve.py） ---------- */
  const API = (() => {
    if (!/^https?:$/.test(location.protocol)) return null;
    return location.origin + '/api';
  })();
  let updating = false;
  let pollTimer = null;

  function setLive(on, text, busy, stateKind) {
    [updRun, updOff, updChk, updTrace].forEach(b => { if (b) b.disabled = !on || updating || !!busy; });
    if (updNoIcons) updNoIcons.disabled = !on || updating || !!busy;
    if (updLive) updLive.textContent = text;
    if (updDot) {
      const cls = stateKind || (busy || updating ? 'busy' : (on ? 'ok' : 'off'));
      updDot.className = 'upd-dot ' + cls;
    }
  }

  function showOut(text, title) {
    if (updConsole) updConsole.hidden = false;
    if (updOutTitle && title) updOutTitle.textContent = title;
    if (!updOut) return;
    updOut.hidden = false;
    updOut.textContent = text;
    updOut.scrollTop = updOut.scrollHeight;
  }

  function renderSteps(mode, stage, state) {
    if (!updSteps) return;
    if (!mode) { updSteps.hidden = true; return; }
    const single = mode === 'check' || mode === 'trace';
    updSteps.hidden = false;
    updSteps.classList.toggle('single', single);
    const labels = mode === 'check' ? ['核对官方目录']
      : (mode === 'trace' ? ['局部重建行迹图'] : ['重建数据', '数据自检', '写入日志']);
    updSteps.innerHTML = labels.map((lb, i) => {
      const idx = i + 1;
      let cls = '';
      if (state === 'done') cls = 'done';
      else if (state === 'fail') cls = idx < stage ? 'done' : (idx === stage ? 'fail' : '');
      else if (idx < stage) cls = 'done';
      else if (idx === stage) cls = 'active';
      return `<div class="upd-step ${cls}" data-step="${idx}"><i>${cls === 'done' ? '✓' : idx}</i><span>${lb}</span></div>`;
    }).join('');
  }

  function renderCheckDiff(res) {
    if (!updDiff) return;
    const r = (res && res.result) || {};
    if (r.unreachable) {
      updDiff.hidden = false;
      updDiff.className = 'upd-diff err';
      updDiff.innerHTML = `<div class="upd-diff-head"><b>官方目录不可达</b><span>${esc(r.error || '请检查网络或代理')}</span></div>`;
      return;
    }
    const iss = r.issues || {};
    const missChars = iss.characters_missing || [];
    const missCones = iss.lightCones_missing || [];
    const totalMiss = missChars.length + missCones.length;
    updDiff.hidden = false;
    if (totalMiss === 0) {
      const oc = iss.official_counts || {};
      updDiff.className = 'upd-diff ok';
      updDiff.innerHTML = `<div class="upd-diff-head"><b>目录一致，无需更新</b><span>官方目录：${oc.characters || '-'} 角色 / ${oc.lightCones || '-'} 光锥</span></div>`;
      return;
    }
    const tags = [
      ...missChars.map(x => `<span class="upd-diff-tag">角色 · ${esc(x)}</span>`),
      ...missCones.map(x => `<span class="upd-diff-tag">光锥 · ${esc(x)}</span>`),
    ].join('');
    updDiff.className = 'upd-diff warn';
    updDiff.innerHTML = `<div class="upd-diff-head">
        <b>发现官方新增 ${totalMiss} 项未收录</b>
        <button type="button" class="btn primary sm" id="upd-diff-go">立即拉取更新</button>
      </div>
      <div class="upd-diff-tags">${tags}</div>`;
    const go = document.getElementById('upd-diff-go');
    if (go) go.onclick = () => runUpdate('full');
  }

  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  function renderSubbar(p) {
    if (!updSubbar) return;
    if (!p || !p.subTotal || p.subTotal <= 0) {
      updSubbar.hidden = true;
      return;
    }
    const done = Math.min(p.subDone || 0, p.subTotal);
    const pct = Math.max(0, Math.min(100, Math.round((done / p.subTotal) * 100)));
    updSubbar.hidden = false;
    if (updSubLbl) updSubLbl.textContent = `${p.subLabel || '下载素材'} ${done} / ${p.subTotal}`;
    if (updSubPct) updSubPct.textContent = pct + '%';
    if (updSubFill) updSubFill.style.width = pct + '%';
  }

  let lastCheckMissing = 0;

  async function attachRunningUpdate() {
    if (!API || updating) return;
    let init = null;
    try {
      const pr = await fetch(API + '/update/progress', { cache: 'no-store' });
      if (pr && pr.ok) init = await pr.json();
    } catch (e) { /* ignore */ }
    if (!init || !init.running) return;
    updating = true;
    if (updReload) updReload.hidden = true;
    if (updCancel) { updCancel.hidden = false; updCancel.disabled = false; updCancel.textContent = '中止'; }
    if (updTimer) updTimer.hidden = false;
    let mode = init.mode || 'full', lastStage = init.stage || 1;
    renderSteps(mode, lastStage, 'active');
    renderSubbar(init);
    if (init.lines && init.lines.length) showOut(init.lines.join('\n'), '后台更新 · 实时输出');
    setLive(true, `正在更新中 · ${init.stageLabel || '已自动接管后台进度'}`, true, 'busy');
    stopPolling();
    pollTimer = setInterval(async () => {
      try {
        const pr = await fetch(API + '/update/progress', { cache: 'no-store' });
        if (!pr || !pr.ok) {
          stopPolling();
          updating = false;
          renderSubbar(null);
          if (updCancel) updCancel.hidden = true;
          return;
        }
        const p = await pr.json();
        if (p.mode) mode = p.mode;
        if (updTimer && p.elapsed != null) updTimer.textContent = Number(p.elapsed).toFixed(1) + 's';
        if (p.lines && p.lines.length) showOut(p.lines.join('\n'), '后台更新 · 实时输出');
        if (p.running) {
          if (p.stage) { lastStage = p.stage; renderSteps(mode, p.stage, 'active'); }
          if (p.stageLabel) setLive(true, `正在更新中 · ${p.stageLabel}`, true, 'busy');
          renderSubbar(p);
        } else {
          stopPolling();
          updating = false;
          renderSubbar(null);
          if (updCancel) updCancel.hidden = true;
          if (p.cancelled) {
            renderSteps(mode, lastStage, 'fail');
            setLive(true, '后台更新已中止，现有数据未受损', false, 'err');
          } else {
            renderSteps(mode, mode === 'check' || mode === 'trace' ? 1 : 3, 'done');
            if (updReload && mode !== 'check') updReload.hidden = false;
            setLive(true, '后台更新已完成，点击右侧按钮刷新载入新数据', false, 'ok');
          }
          loadStatus();
        }
      } catch (e) { /* ignore */ }
    }, 350);
  }

  async function cancelUpdate() {
    if (!API || !updating) return;
    if (updCancel) { updCancel.disabled = true; updCancel.textContent = '中止中…'; }
    try {
      await fetch(API + '/update/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
        body: '{}',
      });
    } catch (e) {
      if (updCancel) { updCancel.disabled = false; updCancel.textContent = '中止'; }
    }
  }

  async function loadStatus(silent = false) {
    const cmdPanel = document.getElementById('upd-cmd');
    if (!API || typeof fetch !== 'function') {
      if (cmdPanel) cmdPanel.open = true;
      if (!silent) setLive(false, '未检测到本机服务（file:// 打开）→ 用 update.bat 或 python scripts/update.py');
      return;
    }
    try {
      const r = await fetch(API + '/status', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const st = await r.json();
      if (st.canUpdate === false) {
        if (!silent) setLive(false, '发行版（只读浏览）· 需要重建数据请用源码版');
        if (cmdPanel) cmdPanel.hidden = true;
        const help = document.getElementById('upd-help');
        if (help) help.textContent = '当前是发行版：只含站点与数据，不含构建脚本（scripts/build.py、update.py）。需要更新数据请换用源码版，或在源码目录里跑 python scripts/build.py。';
        return;
      }
      if (cmdPanel) cmdPanel.open = false;
      if (!silent) setLive(true, `本机服务已连接 · 数据 ${st.generatedAt || '未知'}` + (st.busy ? '（正在更新中）' : ''), st.busy);
      if (st.log && st.log.length) {
        window.SR_UPDATE_LOG = st.log;
        renderUpdate();
      }
      if (st.busy && !updating) attachRunningUpdate();
    } catch (e) {
      if (cmdPanel) cmdPanel.open = true;
      if (!silent) setLive(false, '本机服务不可用 → 先双击 serve.bat，再从 127.0.0.1:8731 打开');
    }
  }

  async function runUpdate(mode) {
    if (!API || updating) return;
    updating = true;
    const noIcons = !!(updNoIcons && updNoIcons.checked && (mode === 'full' || mode === 'offline'));
    const withRelics = !!(updWithRelics && updWithRelics.checked && mode === 'full');
    const modeTitle = { check: '检查更新', full: '在线更新', offline: '离线重建', trace: '局部重建行迹' }[mode] || mode;
    const t0 = Date.now();
    if (updDiff) updDiff.hidden = true;
    if (updReload) updReload.hidden = true;
    if (updCancel) { updCancel.hidden = false; updCancel.disabled = false; updCancel.textContent = '中止'; }
    renderSubbar(null);
    if (updTimer) { updTimer.hidden = false; updTimer.textContent = '0.0s'; }
    renderSteps(mode, 1, 'active');
    setLive(true, `正在执行 ${modeTitle}…`, true, 'busy');
    showOut('运行中，请稍候…', `${modeTitle} · 实时输出`);

    let lastStage = 1;
    stopPolling();
    pollTimer = setInterval(async () => {
      if (!updating) return;
      if (updTimer) updTimer.textContent = ((Date.now() - t0) / 1000).toFixed(1) + 's';
      try {
        const pr = await fetch(API + '/update/progress', { cache: 'no-store' });
        if (!pr || !pr.ok) return;
        const p = await pr.json();
        if (p && p.running) {
          if (p.stage) { lastStage = p.stage; renderSteps(mode, p.stage, 'active'); }
          if (p.stageLabel) setLive(true, `正在执行 ${modeTitle} · ${p.stageLabel}`, true, 'busy');
          renderSubbar(p);
          if (p.lines && p.lines.length) showOut(p.lines.join('\n'));
        }
      } catch (e) { /* 忽略轮询瞬时错误 */ }
    }, 350);

    try {
      const payload = { mode };
      if (noIcons) payload.noIcons = true;
      if (withRelics) payload.withRelics = true;
      const r = await fetch(API + '/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
        body: JSON.stringify(payload)
      });
      const res = await r.json();
      stopPolling();
      renderSubbar(null);
      if (updCancel) updCancel.hidden = true;
      const sec = res.seconds != null ? res.seconds : Number(((Date.now() - t0) / 1000).toFixed(1));
      if (updTimer) updTimer.textContent = sec + 's';

      if (r.status === 501 || res.canUpdate === false) {
        updating = false;
        renderSteps(null);
        showOut((res.output || '').trim() || '当前是发行版，不含构建脚本。', `${modeTitle} · 不可用`);
        setLive(false, '发行版（只读浏览）· 需要重建数据请用源码版', false, 'off');
        return;
      }
      if (r.status === 409 || res.busy) {
        updating = false;
        renderSteps(null);
        showOut(res.output || '已有更新在运行，请等它结束后再试。', `${modeTitle} · 忙碌`);
        setLive(true, '正在更新中（另一个窗口在跑），稍后刷新', true, 'busy');
        attachRunningUpdate();
        return;
      }
      showOut((res.output || '').trim() || ('退出码 ' + res.code), `${modeTitle} · 耗时 ${sec}s`);
      updating = false;

      if (res.cancelled || (res.result && res.result.cancelled)) {
        renderSteps(mode, lastStage, 'fail');
        setLive(true, `${modeTitle}已手动中止（${sec}s），现有数据未受损`, false, 'err');
      } else if (mode === 'check' && res.result) {
        const iss = res.result.issues || {};
        const miss = (iss.characters_missing || []).length + (iss.lightCones_missing || []).length;
        lastCheckMissing = miss;
        renderCheckDiff(res);
        if (res.result.unreachable) {
          renderSteps(mode, 1, 'fail');
          setLive(true, '检查失败：官方目录不可达，请检查网络', false, 'err');
        } else {
          renderSteps(mode, 1, 'done');
          setLive(true, miss ? (`检查完成：官方有 ${miss} 项本地缺失，建议更新`) : '检查完成：目录一致，无需更新', false, 'ok');
        }
      } else if (res.ok) {
        renderSteps(mode, 3, 'done');
        if (updReload) updReload.hidden = false;
        const ch = (res.result && res.result.changes) || {};
        const addedEntities = ((ch.characters && ch.characters.added) || []).length + ((ch.lightCones && ch.lightCones.added) || []).length;
        if (mode === 'full' && lastCheckMissing > 0 && addedEntities === 0) {
          setLive(true, `${modeTitle}完成（${sec}s），但上游 StarRailRes 仓库尚未同步官方最新条目，可稍后再试`, false, 'ok');
        } else {
          setLive(true, `${modeTitle}完成（${sec}s），点击右侧按钮刷新载入新数据`, false, 'ok');
        }
        if (mode === 'full' && addedEntities > 0) lastCheckMissing = 0;
        if (res.result && res.result.logEntry) {
          const cur = window.SR_UPDATE_LOG || [];
          if (!cur.some(x => x.at === res.result.logEntry.at)) {
            window.SR_UPDATE_LOG = [res.result.logEntry, ...cur];
            renderUpdate();
          }
        }
        loadStatus(true);
      } else {
        renderSteps(mode, lastStage, 'fail');
        const errText = ((res.result && res.result.error) || '') + (res.output || '');
        const rolled = errText.includes('回滚');
        setLive(true, rolled
          ? `${modeTitle}失败，已自动回滚至更新前数据，现有内容未受损`
          : `${modeTitle}未成功（退出码 ${res.code}），详见下方输出`, false, 'err');
      }
    } catch (e) {
      stopPolling();
      renderSubbar(null);
      if (updCancel) updCancel.hidden = true;
      updating = false;
      renderSteps(mode, lastStage, 'fail');
      showOut('请求失败：' + e.message, `${modeTitle} · 异常`);
      setLive(true, '请求失败，检查服务是否还在运行', false, 'err');
    }
  }

  if (updRun) updRun.addEventListener('click', () => runUpdate('full'));
  if (updOff) updOff.addEventListener('click', () => runUpdate('offline'));
  if (updChk) updChk.addEventListener('click', () => runUpdate('check'));
  if (updTrace) updTrace.addEventListener('click', () => runUpdate('trace'));
  if (updCancel) updCancel.addEventListener('click', cancelUpdate);
  if (updReload) updReload.addEventListener('click', () => location.reload());
  if (updOutClose) updOutClose.addEventListener('click', () => { if (updConsole) updConsole.hidden = true; });
  if (updOutCopy) updOutCopy.addEventListener('click', () => {
    const txt = (updOut && updOut.textContent) || '';
    if (navigator.clipboard && txt) navigator.clipboard.writeText(txt).catch(() => {});
    updOutCopy.textContent = '已复制';
    setTimeout(() => { updOutCopy.textContent = '复制日志'; }, 1200);
  });
  loadStatus();

  /* ---------- 应用本体更新（GitHub Releases） ---------- */
  const navUpdDot = $('#nav-upd-dot');
  const appVerBadge = $('#app-ver-badge');
  const appVerDiff = $('#app-ver-diff');
  const appGhLink = $('#app-gh-link');
  const appUpdDot = $('#app-upd-dot');
  const appUpdLive = $('#app-upd-live');
  const appUpdCheck = $('#app-upd-check');
  const appUpdGo = $('#app-upd-go');
  const appUpdRollback = $('#app-upd-rollback');
  const appUpdReload = $('#app-upd-reload');
  const appUpdRestart = $('#app-upd-restart');
  const appUpdMeta = $('#app-upd-meta');
  const appUpdBar = $('#app-upd-bar');
  const appUpdBarLbl = $('#app-upd-bar-lbl');
  const appUpdBarPct = $('#app-upd-bar-pct');
  const appUpdBarFill = $('#app-upd-bar-fill');
  const appUnconf = $('#app-unconf');
  const appNotes = $('#app-upd-notes');
  const appNotesTitle = $('#app-notes-title');
  const appNotesDate = $('#app-notes-date');
  const appNotesBody = $('#app-notes-body');
  const appHist = $('#app-upd-history');
  const appHistCnt = $('#app-hist-cnt');
  const appHistList = $('#app-hist-list');
  const APP_CHECK_CACHE_KEY = 'sr.appCheckCache';
  let appUpdating = false;
  let appPollTimer = null;

  function setAppLive(ok, text, busy, state) {
    if (appUpdLive) appUpdLive.textContent = text;
    if (appUpdDot) appUpdDot.className = 'upd-dot ' + (state || (busy ? 'busy' : ok ? 'ok' : 'off'));
    if (appUpdCheck) appUpdCheck.disabled = !ok || !!busy;
    if (appUpdGo) appUpdGo.disabled = !ok || !!busy;
    if (appUpdRollback) appUpdRollback.disabled = !ok || !!busy;
  }

  function renderReleaseNotesMd(md) {
    if (!md) return '<p class="hint">本次发布未附带更新说明。</p>';
    const lines = String(md).replace(/\r\n/g, '\n').split('\n');
    const inline = (s) => esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    let html = '', inList = false;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        if (inList) { html += '</ul>'; inList = false; }
        continue;
      }
      const hm = line.match(/^#{1,4}\s+(.+)$/);
      if (hm) {
        if (inList) { html += '</ul>'; inList = false; }
        html += `<h4>${inline(hm[1])}</h4>`;
        continue;
      }
      const lm = line.match(/^[-*+]\s+(.+)$/);
      if (lm) {
        if (!inList) { html += '<ul>'; inList = true; }
        html += `<li>${inline(lm[1])}</li>`;
        continue;
      }
      if (inList) { html += '</ul>'; inList = false; }
      html += `<p>${inline(line)}</p>`;
    }
    if (inList) html += '</ul>';
    return html;
  }

  function setAppBar(show, label, pct) {
    if (!appUpdBar) return;
    appUpdBar.hidden = !show;
    if (!show) return;
    if (appUpdBarLbl) appUpdBarLbl.textContent = label || '';
    const p = Math.max(0, Math.min(100, Math.round(pct || 0)));
    if (appUpdBarPct) appUpdBarPct.textContent = p + '%';
    if (appUpdBarFill) appUpdBarFill.style.width = p + '%';
  }

  function renderAppCheckResult(res) {
    if (!res) return;
    if (appVerBadge && res.current) appVerBadge.textContent = '当前 v' + res.current;
    if (res.configured === false) {
      if (appUnconf) appUnconf.hidden = false;
      if (appVerDiff) appVerDiff.hidden = true;
      if (appGhLink) appGhLink.hidden = true;
      if (appUpdGo) appUpdGo.hidden = true;
      if (appNotes) appNotes.hidden = true;
      if (appHist) appHist.hidden = true;
      if (navUpdDot) navUpdDot.hidden = true;
      setAppLive(true, res.message || '尚未绑定 GitHub 仓库', false, 'off');
      return;
    }
    if (appUnconf) appUnconf.hidden = true;
    if (!res.ok) {
      setAppLive(true, res.error || '检查软件更新失败', false, 'err');
      return;
    }
    if (appGhLink && res.htmlUrl) {
      appGhLink.href = res.htmlUrl;
      appGhLink.hidden = false;
    }
    if (res.hasUpdate) {
      if (appVerDiff) {
        appVerDiff.textContent = `v${res.current} → v${res.latest}`;
        appVerDiff.hidden = false;
      }
      if (appUpdGo) {
        appUpdGo.textContent = `立即升级到 v${res.latest}`;
        appUpdGo.hidden = false;
      }
      if (appUpdMeta) {
        const kindTxt = res.downloadKind === 'patch' ? '轻量补丁包' : 'GitHub 源码增量包';
        const sizeTxt = res.assetSize ? ` · ${(res.assetSize / 1024).toFixed(0)} KB` : '';
        appUpdMeta.textContent = `${kindTxt}${sizeTxt}（自动保留本地立绘与数据）`;
      }
      if (navUpdDot) navUpdDot.hidden = false;
      setAppLive(true, `发现新版本 v${res.latest}（当前 v${res.current}），可一键升级`, false, 'ok');
    } else {
      if (appVerDiff) appVerDiff.hidden = true;
      if (appUpdGo) appUpdGo.hidden = true;
      if (appUpdMeta) appUpdMeta.textContent = res.repo ? `仓库：${res.repo}` : '';
      if (navUpdDot) navUpdDot.hidden = true;
      setAppLive(true, res.message || `当前 v${res.current} 已是最新版本`, false, 'ok');
    }
    if (appNotes && (res.notes || res.name)) {
      appNotes.hidden = false;
      if (appNotesTitle) appNotesTitle.textContent = res.name ? `${res.name} 更新说明` : `v${res.latest || res.current} 更新说明`;
      if (appNotesDate) appNotesDate.textContent = res.publishedAt ? `发布于 ${res.publishedAt}` : '';
      if (appNotesBody) appNotesBody.innerHTML = renderReleaseNotesMd(res.notes);
    } else if (appNotes) {
      appNotes.hidden = true;
    }
    const hist = Array.isArray(res.history) ? res.history : [];
    if (appHist && hist.length) {
      appHist.hidden = false;
      if (appHistCnt) appHistCnt.textContent = `最近 ${hist.length} 版`;
      if (appHistList) {
        appHistList.innerHTML = hist.map(h => `
          <div class="app-hist-item">
            <div class="app-hist-head">
              <b>${esc(h.name || ('v' + h.version))}</b>
              <span>${esc(h.publishedAt || '')}${h.htmlUrl ? ` · <a href="${esc(h.htmlUrl)}" target="_blank" rel="noopener">查看 ↗</a>` : ''}</span>
            </div>
            <div class="app-notes-body">${renderReleaseNotesMd(h.notes)}</div>
          </div>`).join('');
      }
    } else if (appHist) {
      appHist.hidden = true;
    }
  }

  function stopAppPolling() {
    if (appPollTimer) { clearInterval(appPollTimer); appPollTimer = null; }
  }

  async function loadAppStatus(silentCheck = true) {
    if (!appUpdLive) return;
    if (!API) {
      setAppLive(false, '未检测到本机服务（双击 serve.bat 启动后可检查本体更新）', false, 'off');
      return;
    }
    try {
      const r = await fetch(API + '/app/status', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const s = await r.json();
      if (appVerBadge && s.current) appVerBadge.textContent = '当前 v' + s.current;
      if (appUpdRollback) {
        const bk = s.backup && s.backup.available;
        appUpdRollback.hidden = !bk;
        if (bk && s.backup.fromVersion) {
          appUpdRollback.textContent = `回滚到 v${s.backup.fromVersion}`;
        }
      }
      if (!s.configured) {
        renderAppCheckResult({ configured: false, current: s.current });
        return;
      }
      if (appUnconf) appUnconf.hidden = true;
      if (appUpdMeta) appUpdMeta.textContent = `仓库：${s.repo}`;
      setAppLive(true, `服务已连接 · 当前 v${s.current}`, false, 'ok');
      // 6 小时缓存内自动回显，超期后台静默检查一次
      if (silentCheck) {
        let cached = null;
        try { cached = JSON.parse(localStorage.getItem(APP_CHECK_CACHE_KEY) || 'null'); } catch (e) { /* ignore */ }
        if (cached && cached.repo === s.repo && cached.current === s.current && Date.now() - cached.at < 6 * 3600 * 1000) {
          renderAppCheckResult(cached.data);
        } else {
          checkAppUpdate(true);
        }
      }
    } catch (e) {
      setAppLive(false, '本机服务未连接（仅支持通过 serve.bat 检查本体更新）', false, 'off');
    }
  }

  async function checkAppUpdate(silent = false) {
    if (!API || appUpdating) return;
    if (!silent) setAppLive(true, '正在查询 GitHub Releases…', true, 'busy');
    try {
      const r = await fetch(API + '/app/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
        body: '{}',
      });
      const res = await r.json();
      renderAppCheckResult(res);
      if (res && res.ok && res.configured) {
        try {
          localStorage.setItem(APP_CHECK_CACHE_KEY, JSON.stringify({
            at: Date.now(), repo: res.repo, current: res.current, data: res,
          }));
        } catch (e) { /* ignore */ }
      }
    } catch (e) {
      if (!silent) setAppLive(true, '检查软件更新失败：' + e.message, false, 'err');
    }
  }

  async function runAppUpdate() {
    if (!API || appUpdating) return;
    appUpdating = true;
    if (appUpdReload) appUpdReload.hidden = true;
    if (appUpdRestart) appUpdRestart.hidden = true;
    setAppLive(true, '正在启动应用本体升级…', true, 'busy');
    setAppBar(true, '准备下载更新包…', 5);
    try {
      const r = await fetch(API + '/app/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
        body: '{}',
      });
      const init = await r.json();
      if (!r.ok || !init.ok) {
        appUpdating = false;
        setAppBar(false);
        setAppLive(true, init.error || '无法启动升级', false, 'err');
        return;
      }
      stopAppPolling();
      appPollTimer = setInterval(async () => {
        try {
          const pr = await fetch(API + '/app/progress', { cache: 'no-store' });
          if (!pr.ok) return;
          const p = await pr.json();
          if (p.running) {
            let pct = 15;
            let lbl = p.stageLabel || '正在升级…';
            if (p.stage === 'download') {
              pct = p.dlTotal > 0 ? Math.min(70, Math.round((p.dlDone / p.dlTotal) * 70)) : 35;
              const mb = (p.dlDone / 1024).toFixed(0) + ' KB';
              lbl = p.dlTotal > 0
                ? `下载更新包 ${mb} / ${(p.dlTotal / 1024).toFixed(0)} KB`
                : `下载更新包 ${mb}…`;
            } else if (p.stage === 'apply') {
              pct = p.filesTotal > 0 ? 70 + Math.round((p.filesDone / p.filesTotal) * 28) : 80;
            }
            setAppBar(true, lbl, pct);
            setAppLive(true, lbl, true, 'busy');
          } else {
            stopAppPolling();
            appUpdating = false;
            const res = p.result || {};
            if (res.ok) {
              setAppBar(true, '升级完成', 100);
              setTimeout(() => setAppBar(false), 1200);
              try { localStorage.removeItem(APP_CHECK_CACHE_KEY); } catch (e) { /* ignore */ }
              if (res.alreadyLatest) {
                setAppLive(true, `当前 v${res.current} 已是最新版本`, false, 'ok');
              } else {
                if (appVerBadge && res.toVersion) appVerBadge.textContent = '当前 v' + res.toVersion;
                if (appVerDiff) appVerDiff.hidden = true;
                if (appUpdGo) appUpdGo.hidden = true;
                if (navUpdDot) navUpdDot.hidden = true;
                if (res.needRestart) {
                  if (appUpdRestart) appUpdRestart.hidden = false;
                  setAppLive(true, `已升级到 v${res.toVersion}（更新了 ${res.updatedCount} 个文件），请重启服务生效`, false, 'ok');
                } else {
                  if (appUpdReload) appUpdReload.hidden = false;
                  setAppLive(true, `已升级到 v${res.toVersion}（更新了 ${res.updatedCount} 个文件），点击刷新即可生效`, false, 'ok');
                }
                loadAppStatus(false);
              }
            } else {
              setAppBar(false);
              setAppLive(true, res.error || p.error || '升级失败', false, 'err');
            }
          }
        } catch (e) { /* ignore */ }
      }, 300);
    } catch (e) {
      appUpdating = false;
      setAppBar(false);
      setAppLive(true, '升级请求失败：' + e.message, false, 'err');
    }
  }

  async function rollbackApp() {
    if (!API || appUpdating) return;
    setAppLive(true, '正在回滚到上一版本…', true, 'busy');
    try {
      const r = await fetch(API + '/app/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
        body: '{}',
      });
      const res = await r.json();
      if (res.ok) {
        try { localStorage.removeItem(APP_CHECK_CACHE_KEY); } catch (e) { /* ignore */ }
        if (res.needRestart) {
          if (appUpdRestart) appUpdRestart.hidden = false;
          setAppLive(true, `已回滚至 v${res.toVersion}，请点击「重启服务并刷新」生效`, false, 'ok');
        } else {
          if (appUpdReload) appUpdReload.hidden = false;
          setAppLive(true, `已回滚至 v${res.toVersion}（恢复 ${res.restoredCount} 个文件），请刷新页面`, false, 'ok');
        }
        loadAppStatus(false);
      } else {
        setAppLive(true, res.error || '回滚失败', false, 'err');
      }
    } catch (e) {
      setAppLive(true, '回滚请求失败：' + e.message, false, 'err');
    }
  }

  async function restartAppServer() {
    if (!API) return;
    setAppLive(true, '正在重启本机服务，请稍候…', true, 'busy');
    if (appUpdRestart) appUpdRestart.disabled = true;
    try {
      await fetch(API + '/app/restart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
        body: '{}',
      });
    } catch (e) { /* 旧服务断开连接属正常 */ }
    let tries = 0;
    const waitTimer = setInterval(async () => {
      tries++;
      try {
        const r = await fetch(API + '/status', { cache: 'no-store' });
        if (r.ok) {
          clearInterval(waitTimer);
          location.reload();
        }
      } catch (e) { /* 等待新服务拉起 */ }
      if (tries > 25) {
        clearInterval(waitTimer);
        setAppLive(true, '重启超时，请手动重新运行 serve.bat 后刷新', false, 'err');
      }
    }, 400);
  }

  if (appUpdCheck) appUpdCheck.addEventListener('click', () => checkAppUpdate(false));
  if (appUpdGo) appUpdGo.addEventListener('click', runAppUpdate);
  if (appUpdRollback) appUpdRollback.addEventListener('click', rollbackApp);
  if (appUpdReload) appUpdReload.addEventListener('click', () => location.reload());
  if (appUpdRestart) appUpdRestart.addEventListener('click', restartAppServer);
  loadAppStatus(true);

  /* ---------- 遗器 ---------- */

  function openRelic(name) {
    relicKindFilter = '';
    const qEl = document.querySelector('#rq');
    if (qEl) qEl.value = name;
    if (location.hash === '#/relics') {
      route();
    } else {
      window.location.hash = '#/relics';
      route();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function findCharByName(name) {
    return chars.find(x => x.name === name) || chars.find(x => x.name.startsWith(name + '·')) || null;
  }

  function charLink(name) {
    const c = findCharByName(name);
    const ava = c && c.icon ? `<img class="c-ava" src="${iconUrl(c.icon)}" alt="" loading="lazy" onerror="this.style.display='none'">` : '';
    return c ? `<a href="#/c/${c.id}">${ava}${esc(name)}</a>` : `<span>${esc(name)}</span>`;
  }

  function relicCard(r, recNames) {
    const icon = r.icon
      ? `<img src="${iconUrl(r.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
      : '<span class="ricon">✦</span>';
    const isOrnament = r.kind === '位面饰品';
    const set4Html = (!isOrnament && r.set4)
      ? `<div class="eff" title="${esc(r.set4)}"><b>4 件</b><span>${esc(r.set4)}</span></div>`
      : '';
    return `<article class="relic-card" data-name="${esc(r.name)}">
      <header>${icon}
        <div style="min-width:0">
          <div class="nm">${esc(r.name)}</div>
          <div class="meta"><span class="tag">${esc(r.kind || '遗器')}</span>${r.version ? `<span class="ver">v${esc(r.version)}</span>` : ''}</div>
        </div>
      </header>
      <div class="eff" title="${esc(r.set2 || '')}"><b>2 件</b><span>${esc(r.set2 || '—')}</span></div>
      ${set4Html}
      ${r.source ? `<div class="src">${esc(r.source)}</div>` : ''}
      ${(recNames && recNames.length) ? `<div class="chars rec"><span class="klabel">推荐角色</span>${recNames.slice(0, 6).map(charLink).join('')}${recNames.length > 6 ? `<span class="hint">+${recNames.length - 6}</span>` : ''}</div>` : ''}
    </article>`;
  }

  function closeRelicModal() {
    if (!relicModal) return;
    relicModal.hidden = true;
    relicModal.innerHTML = '';
  }

  function openRelicModal(r) {
    if (!relicModal || !r) return;
    const recNames = (recIndex().get(r.id) || []);
    const artHtml = r.icon
      ? `<img src="${iconUrl(r.icon)}" alt="${esc(r.name)}" onerror="this.style.visibility='hidden'">`
      : '<span class="ricon">✦</span>';
    const charPills = recNames.map(name => {
      const c = findCharByName(name);
      const ava = c && c.icon ? `<img src="${iconUrl(c.icon)}" alt="" loading="lazy" onerror="this.style.display='none'">` : '';
      return c
        ? `<a class="relic-char-pill" href="#/c/${c.id}" title="${esc(c.name)} · ${esc(c.path)}·${esc(c.element)}">${ava}<span>${esc(name)}</span></a>`
        : `<span class="relic-char-pill">${esc(name)}</span>`;
    }).join('');
    relicModal.hidden = false;
    relicModal.innerHTML = `<div class="relic-dialog">
      <button type="button" class="lc-close" id="relic-close" aria-label="关闭">×</button>
      <div class="relic-modal-art">${artHtml}</div>
      <div class="lc-modal-info">
        <h3>${esc(r.name)}</h3>
        <div class="lc-meta">
          <span class="tag">${esc(r.kind || '遗器')}</span>
          ${r.version ? `<span class="tag ghost">实装 v${esc(r.version)}</span>` : ''}
          <button type="button" class="chip sm relic-to-calc">+ 加入计算器</button>
        </div>
        <div class="relic-modal-effs">
          <div class="relic-modal-eff"><b>2 件套</b><span>${esc(r.set2 || '—')}</span></div>
          ${(r.kind !== '位面饰品' && r.set4) ? `<div class="relic-modal-eff"><b>4 件套</b><span>${esc(r.set4)}</span></div>` : ''}
        </div>
        ${r.source ? `<div class="relic-modal-src">获取途径：${esc(r.source)}</div>` : ''}
        ${recNames.length ? `<div><div class="relic-modal-chars-head">推荐角色（${recNames.length} 名，点击查看培养材料）</div><div class="relic-modal-chars">${charPills}</div></div>` : ''}
      </div>
    </div>`;
    const cls = relicModal.querySelector('#relic-close');
    if (cls) cls.onclick = closeRelicModal;
    const toCalc = relicModal.querySelector('.relic-to-calc');
    if (toCalc) toCalc.onclick = () => {
      closeRelicModal();
      if (isCalcInstalled() && openCalcStandalone({ relic: r.id })) return;
      location.hash = '#/modules';
    };
    relicModal.querySelectorAll('a.relic-char-pill').forEach(a => {
      a.addEventListener('click', closeRelicModal);
    });
  }

  let recBySet = null;
  function recIndex() {
    if (recBySet) return recBySet;
    recBySet = new Map();
    for (const c of chars) {
      const rec = c.relicRec;
      if (!rec) continue;
      for (const x of (rec.sets4 || []).concat(rec.sets2 || [])) {
        if (!recBySet.has(x.id)) recBySet.set(x.id, []);
        if (!recBySet.get(x.id).includes(c.name)) recBySet.get(x.id).push(c.name);
      }
    }
    return recBySet;
  }

  let relicKindFilter = '';

  function renderRelicFilters(cavernCount, ornamentCount) {
    if (!relicFilters) return;
    const total = cavernCount + ornamentCount;
    const tabs = [
      { v: '', label: `全部 (${total})` },
      { v: '隧洞遗器', label: `隧洞遗器 · 外圈 (${cavernCount})` },
      { v: '位面饰品', label: `位面饰品 · 内圈 (${ornamentCount})` },
    ];
    relicFilters.innerHTML = `<div class="filter-row"><span class="filter-lbl">分类</span><div class="filter-chips">${tabs.map(t =>
      `<button type="button" class="chip${relicKindFilter === t.v ? ' on' : ''}" data-rkind="${esc(t.v)}">${t.label}</button>`
    ).join('')}</div></div>`;
  }

  function renderRelics() {
    if (!relicGrid) return;
    const idx = recIndex();
    const kw = (rq.value || '').trim().toLowerCase();
    const matched = relics.filter(r => !kw
      || r.name.toLowerCase().includes(kw)
      || (r.set2 || '').toLowerCase().includes(kw)
      || (r.kind !== '位面饰品' && (r.set4 || '').toLowerCase().includes(kw))
      || (r.source || '').toLowerCase().includes(kw)
      || (idx.get(r.id) || []).some(n => n.toLowerCase().includes(kw)));
    const cavern = matched.filter(r => r.kind !== '位面饰品');
    const ornament = matched.filter(r => r.kind === '位面饰品');
    const shownCount = (relicKindFilter === '隧洞遗器' ? cavern.length : (relicKindFilter === '位面饰品' ? ornament.length : matched.length));
    if (relicCount) relicCount.textContent = shownCount === relics.length ? `共 ${relics.length} 套` : `${shownCount} / ${relics.length} 套`;
    renderRelicFilters(cavern.length, ornament.length);

    const groups = [];
    if ((!relicKindFilter || relicKindFilter === '隧洞遗器') && cavern.length) {
      groups.push({ title: '隧洞遗器', sub: '外圈 · 2件 / 4件套', list: cavern });
    }
    if ((!relicKindFilter || relicKindFilter === '位面饰品') && ornament.length) {
      groups.push({ title: '位面饰品', sub: '内圈 · 2件套', list: ornament });
    }
    SRAnim.smoothSize(relicGrid, () => {
      relicGrid.innerHTML = groups.map(g => `
        <section class="relic-group">
          <div class="relic-group-head">
            <h3>${g.title}</h3>
            <span class="badge">${g.list.length} 套</span>
            <span class="hint">${g.sub}</span>
          </div>
          <div class="relic-grid">${g.list.map(r => relicCard(r, idx.get(r.id) || [])).join('')}</div>
        </section>`).join('');
    });
    SRAnim.stagger(relicGrid, '.relic-card', 14, 220);
    relicEmpty.hidden = groups.length > 0;
  }

  if (relicFilters) relicFilters.addEventListener('click', e => {
    const b = e.target.closest('[data-rkind]');
    if (!b) return;
    relicKindFilter = b.dataset.rkind;
    renderRelics();
  });
  if (rq) rq.addEventListener('input', renderRelics);
  if (relicGrid) relicGrid.addEventListener('click', e => {
    if (e.target.closest('a')) return;
    const card = e.target.closest('.relic-card');
    if (!card) return;
    const r = relics.find(x => x.name === card.dataset.name);
    if (r) openRelicModal(r);
  });
  if (relicModal) relicModal.addEventListener('click', e => {
    if (e.target === relicModal) closeRelicModal();
  });

  /* ---------- 光锥图鉴 ---------- */
  const lcFilterState = { rarity: 0, path: '' };

  function fmtLcSkillHtml(skill, rankIdx) {
    if (!skill || !skill.desc) return '';
    const params = skill.params || [];
    const p = params[Math.max(0, Math.min(params.length - 1, rankIdx))] || [];
    return esc(skill.desc).replace(/#(\d+)\[(i|f\d+)\](%)?/g, (m0, n, fmtKind, sign) => {
      const v = p[Number(n) - 1];
      if (v == null) return m0;
      const val = sign ? v * 100 : v;
      const s = fmtKind === 'i' ? String(Math.round(val * 100) / 100) : val.toFixed(Number(fmtKind.slice(1)) || 1);
      return `<b class="lc-val">${sign ? s + '%' : s}</b>`;
    });
  }

  function lcArtUrl(lc) {
    return iconUrl(lc.preview || lc.icon);
  }

  function renderLcFilters() {
    if (!lcFilters) return;
    const pathIcons = new Map();
    for (const x of cones) {
      if (x.path && !pathIcons.has(x.path)) pathIcons.set(x.path, x.pathIcon || '');
    }
    const rarityRow = [{ v: 0, t: '全部' }, { v: 5, t: '5★' }, { v: 4, t: '4★' }, { v: 3, t: '3★' }];
    const pathRow = [{ v: '', t: '全部' }, ...[...pathIcons.entries()].map(([n, ic]) => ({ v: n, t: n, icon: ic }))];
    const renderRow = (label, rowIdx, itemsRow, activeVal) => `
      <div class="filter-row">
        <span class="filter-lbl">${label}</span>
        ${itemsRow.map(o => {
          const on = activeVal === o.v;
          const ico = o.icon ? `<img class="pico" src="${iconUrl(o.icon)}" alt="">` : '';
          return `<button class="chip${on ? ' on' : ''}" data-row="${rowIdx}" data-v="${esc(o.v)}">${ico}${esc(o.t)}</button>`;
        }).join('')}
      </div>`;
    lcFilters.innerHTML =
      renderRow('星级', 0, rarityRow, lcFilterState.rarity) +
      renderRow('命途', 1, pathRow, lcFilterState.path);
  }

  function lcCard(lc) {
    const sk = lc.skill;
    const skHtml = sk && sk.desc ? fmtLcSkillHtml(sk, 0) : '';
    const mats = matList((lc.asc && lc.asc.mats) || {}).slice(0, 4);
    const fallbackIcon = iconUrl(lc.icon);
    return `<article class="lc-card r${lc.rarity}" data-id="${esc(lc.id)}">
      <div class="lc-art">
        <img src="${lcArtUrl(lc)}" alt="${esc(lc.name)}" loading="lazy" decoding="async" onerror="if(this.dataset.fb){this.style.visibility='hidden'}else{this.dataset.fb='1';this.src='${fallbackIcon}'}">
        <span class="lc-zoom">大图</span>
      </div>
      <div class="lc-body">
        <div class="lc-head">
          <div class="lc-nm" title="${esc(lc.name)}">${esc(lc.name)}</div>
          <span class="stars">${star(lc.rarity)}</span>
        </div>
        <div class="lc-meta">
          <span class="lc-path">${lc.pathIcon ? `<img src="${iconUrl(lc.pathIcon)}" alt="">` : ''}${esc(lc.path || '')}</span>
          ${sk && sk.name ? `<span class="lc-skill-nm">${esc(sk.name)}</span>` : ''}
        </div>
        ${skHtml ? `<div class="lc-skill-desc" title="${esc((sk.desc || '').replace(/#\d+\[[^\]]+\]%?/g, ''))}">${skHtml}</div>`
          : (lc.desc ? `<div class="lc-skill-desc">${esc(lc.desc)}</div>` : '')}
        <div class="lc-foot">
          <div class="lc-mats">${mats.map(m => `<img src="${iconUrl(m.it.icon)}" alt="" title="${esc(m.it.name)} ×${m.count}" loading="lazy" decoding="async">`).join('')}</div>
          <span class="lc-cred">1→80 <b>${fmt(lc.totalCredits || 0)}</b></span>
        </div>
      </div>
    </article>`;
  }

  function renderLightCones() {
    if (!lcGrid) return;
    if (lcFilters && !lcFilters.children.length) renderLcFilters();
    const kw = (lcq ? lcq.value : '').trim().toLowerCase();
    const list = cones.filter(lc => {
      if (lcFilterState.rarity && lc.rarity !== lcFilterState.rarity) return false;
      if (lcFilterState.path && lc.path !== lcFilterState.path) return false;
      if (!kw) return true;
      const sk = lc.skill || {};
      return lc.name.toLowerCase().includes(kw)
        || lc.id.includes(kw)
        || (lc.path || '').toLowerCase().includes(kw)
        || (sk.name || '').toLowerCase().includes(kw)
        || (sk.desc || '').toLowerCase().includes(kw)
        || (lc.desc || '').toLowerCase().includes(kw);
    });
    if (lcCount) lcCount.textContent = list.length === cones.length ? `共 ${cones.length} 张` : `${list.length} / ${cones.length} 张`;
    SRAnim.smoothSize(lcGrid, () => {
      lcGrid.innerHTML = list.map(lcCard).join('');
    });
    SRAnim.stagger(lcGrid, '.lc-card', 14, 220);
    if (lcEmpty) lcEmpty.hidden = list.length > 0;
  }

  function closeLcModal() {
    if (!lcModal) return;
    lcModal.hidden = true;
    lcModal.innerHTML = '';
  }

  function closeLcArtModal() {
    if (!lcArtModal) return;
    lcArtModal.hidden = true;
    lcArtModal.innerHTML = '';
  }

  function openLcArtModal(lc) {
    if (!lcArtModal || !lc) return;
    const fullSrc = iconUrl(lc.portrait || lc.preview || lc.icon);
    const fb1 = iconUrl(lc.preview || lc.icon);
    const fb2 = iconUrl(lc.icon);
    lcArtModal.hidden = false;
    lcArtModal.innerHTML = `
      <div class="d-portrait-dialog lc-art-dialog" role="document">
        <button type="button" class="lc-close d-portrait-close" id="lc-art-close" aria-label="关闭">×</button>
        <div class="d-portrait-stage">
          <img src="${fullSrc}" alt="${esc(lc.name)} 大图"
            onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='${fb1}'}else if(this.dataset.fb==='1'){this.dataset.fb='2';this.src='${fb2}'}">
        </div>
        <div class="d-portrait-cap">
          <b>${esc(lc.name)}</b>
          <span class="d-stars r${lc.rarity}">${star(lc.rarity)}</span>
          ${lc.path ? `<span class="d-portrait-meta">${esc(lc.path)}</span>` : ''}
        </div>
      </div>`;
    const cls = lcArtModal.querySelector('#lc-art-close');
    if (cls) cls.onclick = closeLcArtModal;
  }

  function openLcModal(lc, rankIdx = 0) {
    if (!lcModal || !lc) return;
    const sk = lc.skill;
    const rankCount = sk && Array.isArray(sk.params) && sk.params.length ? sk.params.length : 0;
    const mats = matList((lc.asc && lc.asc.mats) || {});
    const fallbackIcon = iconUrl(lc.icon);
    lcModal.hidden = false;
    lcModal.innerHTML = `<div class="lc-dialog">
      <button type="button" class="lc-close" id="lc-close" aria-label="关闭">×</button>
      <button type="button" class="lc-modal-art" id="lc-modal-art-btn" title="点击查看光锥大图" aria-label="查看${esc(lc.name)}大图">
        <img src="${lcArtUrl(lc)}" alt="${esc(lc.name)}" onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='${fallbackIcon}'}">
        <span class="d-art-zoom" aria-hidden="true">查看大图</span>
      </button>
      <div class="lc-modal-info">
        <h3>${esc(lc.name)}</h3>
        <div class="lc-meta">
          <span class="stars">${star(lc.rarity)}</span>
          <span class="lc-path">${lc.pathIcon ? `<img src="${iconUrl(lc.pathIcon)}" alt="">` : ''}${esc(lc.path || '')}</span>
          <span class="hint">1→80 合计信用点 <img class="inline-mat-ico" src="${SRIcons.credit}" alt=""><b class="lc-val">${fmt(lc.totalCredits || 0)}</b></span>
          <button type="button" class="chip sm lc-to-calc">+ 加入计算器</button>
        </div>
        ${rankCount ? `<div class="lc-ranks"><span class="k">叠影</span>${Array.from({ length: rankCount }, (_, i) =>
          `<button type="button" class="lc-rank-btn${i === rankIdx ? ' on' : ''}" data-rank="${i}">${i + 1} 阶</button>`).join('')}</div>` : ''}
        ${sk && sk.desc ? `<div class="lc-modal-skill"><div class="sk-t">${esc(sk.name || '光锥技能')}</div><div>${fmtLcSkillHtml(sk, rankIdx)}</div></div>` : ''}
        ${mats.length ? `<div class="lc-modal-mats">${mats.map(m =>
          `<span class="lc-modal-mat"><img src="${iconUrl(m.it.icon)}" alt=""><span>${esc(m.it.name)}</span><b>×${fmt(m.count)}</b></span>`).join('')}</div>` : ''}
        ${lc.desc ? `<p class="lc-modal-desc">${esc(lc.desc)}</p>` : ''}
      </div>
    </div>`;
    const cls = lcModal.querySelector('#lc-close');
    if (cls) cls.onclick = closeLcModal;
    const artBtn = lcModal.querySelector('#lc-modal-art-btn');
    if (artBtn) artBtn.onclick = () => openLcArtModal(lc);
    const toCalc = lcModal.querySelector('.lc-to-calc');
    if (toCalc) toCalc.onclick = () => {
      closeLcArtModal();
      closeLcModal();
      if (isCalcInstalled() && openCalcStandalone({ lc: lc.id })) return;
      location.hash = '#/modules';
    };
    lcModal.querySelectorAll('.lc-rank-btn').forEach(b => {
      b.onclick = () => openLcModal(lc, Number(b.dataset.rank) || 0);
    });
  }

  if (lcq) lcq.addEventListener('input', renderLightCones);
  if (lcFilters) lcFilters.addEventListener('click', e => {
    const b = e.target.closest('.chip');
    if (!b) return;
    if (b.dataset.row === '0') lcFilterState.rarity = Number(b.dataset.v);
    else lcFilterState.path = b.dataset.v;
    renderLcFilters();
    renderLightCones();
  });
  if (lcGrid) lcGrid.addEventListener('click', e => {
    const card = e.target.closest('.lc-card');
    if (!card) return;
    const lc = cones.find(x => x.id === card.dataset.id);
    if (!lc) return;
    // 点击光锥图标区域直接展开大图；点击描述文字区域打开详细信息弹窗
    if (e.target.closest('.lc-art')) {
      openLcArtModal(lc);
    } else {
      openLcModal(lc, 0);
    }
  });
  if (lcModal) lcModal.addEventListener('click', e => {
    if (e.target === lcModal) closeLcModal();
  });
  if (lcArtModal) lcArtModal.addEventListener('click', e => {
    if (e.target === lcArtModal || e.target.classList.contains('d-portrait-stage')) closeLcArtModal();
  });


  /* ---------- 行迹图（实现位于 web/trace.js） ---------- */
  const traceView = $('#trace');
  function renderTrace(cid) {
    if (!traceView) return;
    const prev = prevNavEntry();
    const c = chars.find(x => x.id === cid);
    const backLabel = prev ? `返回${prev.label}` : (`返回 ${c ? c.name : '角色详情'}`);
    if (window.SRTraceView && typeof window.SRTraceView.render === 'function') {
      window.SRTraceView.render(cid, {
        D, chars, items, traceView, fmt, esc, iconUrl,
        backLabel,
        onBack: () => goBack('#/c/' + cid),
      });
    } else {
      traceView.innerHTML = '<p class="hint">行迹图模块（trace.js）未加载。</p>';
    }
  }

  /* ---------- 线性历史栈路由 ---------- */
  let navStack = [];
  let navResetPending = false;
  let navPopping = false;

  const VIEW_LABEL = {
    home: '角色列表',
    relics: '遗器图鉴',
    lightcones: '光锥图鉴',
    calc: '养成计算器',
    modules: '模块中心',
    update: '数据更新',
  };

  function prevNavEntry() {
    return navStack.length > 1 ? navStack[navStack.length - 2] : null;
  }

  function recordNav(entry) {
    if (navResetPending) {
      navStack = [entry];
      navResetPending = false;
      return;
    }
    if (navPopping) {
      navPopping = false;
      if (!navStack.length || navStack[navStack.length - 1].key !== entry.key) {
        navStack = [entry];
      }
      return;
    }
    const top = navStack[navStack.length - 1];
    if (top && top.key === entry.key) {
      navStack[navStack.length - 1] = entry;
    } else {
      navStack.push(entry);
    }
  }

  function syncPageBackBar(view) {
    const map = { relics: relicsView, lightcones: lcView, update: upd };
    Object.values(map).forEach(sec => {
      if (!sec) return;
      const bar = sec.querySelector('.page-back-bar');
      if (bar) bar.hidden = true;
    });
    const host = map[view];
    if (!host) return;
    const prev = prevNavEntry();
    let bar = host.querySelector('.page-back-bar');
    if (!prev) {
      if (bar) bar.hidden = true;
      return;
    }
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'page-back-bar';
      host.insertBefore(bar, host.firstChild);
    }
    bar.hidden = false;
    bar.innerHTML = `<button type="button" class="back page-back-btn"><i aria-hidden="true">←</i><span>返回${esc(prev.label)}</span></button>`;
    bar.querySelector('.page-back-btn').onclick = () => goBack('');
  }

  function showView(view) {
    home.hidden = view !== 'home';
    detail.hidden = view !== 'detail';
    if (modulesView) modulesView.hidden = view !== 'modules';
    if (upd) upd.hidden = view !== 'update';
    if (lcView) lcView.hidden = view !== 'lightcones';
    if (relicsView) relicsView.hidden = view !== 'relics';
    if (traceView) traceView.hidden = view !== 'trace';
    const navMap = { home: 'home', lightcones: 'lightcones', modules: 'modules', update: 'update', relic: 'relics', relics: 'relics', detail: 'home', trace: 'home' };
    navlinks.forEach(a => a.classList.toggle('on', a.dataset.view === navMap[view]));
    syncPageBackBar(view);
    const activeSec = { home, detail, modules: modulesView, update: upd, lightcones: lcView, relics: relicsView, trace: traceView }[view];
    if (activeSec) SRAnim.enter(activeSec);
  }

  function goHome() {
    navStack = [{ key: 'home', view: 'home', hash: '', label: VIEW_LABEL.home }];
    if (location.hash) {
      navPopping = true;
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; }
    }
    showView('home');
    renderGrid();
  }

  function goBack(fallbackHash = '') {
    if (navStack.length > 1) {
      navStack.pop();
      const target = navStack[navStack.length - 1];
      navPopping = true;
      const curHash = location.hash || '';
      const wantHash = target.hash || '';
      if (wantHash === curHash) {
        route();
      } else if (!wantHash) {
        try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; }
        route();
      } else {
        location.hash = wantHash;
      }
      return;
    }
    if (fallbackHash) {
      navResetPending = true;
      location.hash = fallbackHash;
    } else {
      goHome();
    }
  }

  function goBackFromDetail() {
    goBack('');
  }

  navlinks.forEach(a => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      if (a.dataset.view === 'calc' && isCalcInstalled() && openCalcStandalone(null)) {
        return;
      }
      navStack = [];
      navResetPending = true;
      const href = a.getAttribute('href') || '';
      const targetHash = href === '#' ? '' : href;
      if ((location.hash || '') === targetHash) {
        route();
      } else if (!targetHash) {
        try { history.replaceState(null, '', location.pathname + location.search); } catch (err) { location.hash = ''; }
        route();
      } else {
        location.hash = targetHash;
      }
    });
  });

  function route() {
    if (location.hash === '#/modules') {
      recordNav({ key: 'modules', view: 'modules', hash: '#/modules', label: VIEW_LABEL.modules });
      showView('modules');
      detectCalcModule(true).then(() => renderModulesCenter());
      return;
    }
    if (location.hash === '#/lightcones') {
      recordNav({ key: 'lightcones', view: 'lightcones', hash: '#/lightcones', label: VIEW_LABEL.lightcones });
      showView('lightcones');
      renderLightCones();
      return;
    }
    if (location.hash === '#/relics') {
      recordNav({ key: 'relics', view: 'relics', hash: '#/relics', label: VIEW_LABEL.relics });
      showView('relics');
      renderRelics();
      return;
    }
    if (location.hash === '#/update') {
      recordNav({ key: 'update', view: 'update', hash: '#/update', label: VIEW_LABEL.update });
      showView('update');
      renderUpdate();
      return;
    }
    const mt = location.hash.match(/^#\/trace\/c\/(\d+)$/);
    if (mt) {
      const c = chars.find(x => x.id === mt[1]);
      recordNav({ key: 'trace:' + mt[1], view: 'trace', hash: '#/trace/c/' + mt[1], label: (c ? c.name : '角色') + ' · 行迹图' });
      showView('trace');
      renderTrace(mt[1]);
      return;
    }
    const mc = location.hash.match(/^#\/calc(?:\/c\/(\d+))?$/);
    if (mc) {
      if (isCalcInstalled() && openCalcStandalone(mc[1] ? { char: mc[1] } : null)) {
        try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
        if (home.hidden && detail.hidden && (!lcView || lcView.hidden) && (!relicsView || relicsView.hidden) && (!modulesView || modulesView.hidden)) {
          showView('home');
          renderGrid();
        }
        return;
      }
      recordNav({ key: 'modules', view: 'modules', hash: '#/modules', label: VIEW_LABEL.modules });
      showView('modules');
      detectCalcModule(true).then(() => renderModulesCenter());
      return;
    }
    const m = location.hash.match(/^#\/c\/(\d+)$/);
    if (m) {
      const c = chars.find(x => x.id === m[1]);
      if (c) {
        recordNav({ key: 'detail:' + c.id, view: 'detail', hash: '#/c/' + c.id, label: c.name });
        showView('detail');
        renderDetail(c);
        return;
      }
    }
    recordNav({ key: 'home', view: 'home', hash: '', label: VIEW_LABEL.home });
    showView('home');
    renderGrid();
  }

  /* ---------- 事件 ---------- */
  q.addEventListener('input', () => {
    // 输入即回到角色列表并筛选，不用先手动切页面
    if (home.hidden) {
      history.replaceState(null, '', location.pathname + location.search);
      showView('home');
    }
    renderGrid();
  });
  q.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const first = applyFilter()[0];
    if (first) location.hash = '#/c/' + first.id;
  });
  document.addEventListener('keydown', e => {
    const ae = document.activeElement;
    const editing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable);
    if (e.key === '/' && !editing) {
      e.preventDefault();
      const targetInput = (!lcView.hidden && lcq) ? lcq : ((!relicsView.hidden && rq) ? rq : q);
      if (targetInput) { targetInput.focus(); targetInput.select(); }
    }
    if (e.key === 'Escape') {
      if (helpModal && !helpModal.hidden) { closeHelpModal(); return; }
      if (lcArtModal && !lcArtModal.hidden) { closeLcArtModal(); return; }
      if (lcModal && !lcModal.hidden) { closeLcModal(); return; }
      if (relicModal && !relicModal.hidden) { closeRelicModal(); return; }
      if (!detail.hidden) goBackFromDetail();
    }
  });
  grid.addEventListener('click', e => {
    if (e.target.closest('a')) return;
    const card = e.target.closest('.card');
    if (card) location.hash = '#/c/' + card.dataset.id;
  });
  detail.addEventListener('click', e => {
    const chip = e.target.closest('[data-set]');
    if (!chip) return;
    e.preventDefault();
    openRelic(chip.dataset.set);
  });
  filters.addEventListener('click', e => {
    const b = e.target.closest('.chip');
    if (!b) return;
    if (b.dataset.row === '0') filterState.rarity = Number(b.dataset.v);
    else if (b.dataset.row === '1') filterState.element = b.dataset.v;
    else filterState.path = b.dataset.v;
    renderFilters();
    renderGrid();
  });
  if (homeReset) homeReset.addEventListener('click', () => {
    filterState.rarity = 0;
    filterState.element = '';
    filterState.path = '';
    q.value = '';
    renderFilters();
    renderGrid();
  });
  const copyBtn = $('#upd-copy');
  if (copyBtn) copyBtn.addEventListener('click', async () => {
    const text = 'python scripts/update.py';
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = '已复制';
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (_) {}
      document.body.removeChild(ta);
      copyBtn.textContent = ok ? '已复制' : '请手动复制';
    }
    setTimeout(() => { copyBtn.textContent = '复制'; }, 1500);
  });
  window.addEventListener('hashchange', route);

  /* ---------- 首次访问轻提示横幅 + 顶栏「?」智库使用指南 ---------- */
  const GUIDE_KEY = 'sr.guideDismissed';
  const guideBanner = $('#guide-banner');
  const guideClose = $('#guide-close');
  const guideMore = $('#guide-more');
  const helpBtn = $('#help-btn');
  const helpModal = $('#help-modal');
  const helpClose = $('#help-close');
  function openHelpModal() {
    if (helpModal) helpModal.hidden = false;
  }
  function closeHelpModal() {
    if (helpModal) helpModal.hidden = true;
  }
  function dismissGuide() {
    if (guideBanner) guideBanner.hidden = true;
    try { localStorage.setItem(GUIDE_KEY, '1'); } catch (e) { /* ignore */ }
  }
  if (guideBanner) {
    let dismissed = false;
    try { dismissed = localStorage.getItem(GUIDE_KEY) === '1'; } catch (e) { /* ignore */ }
    guideBanner.hidden = dismissed;
  }
  if (guideClose) guideClose.addEventListener('click', dismissGuide);
  if (guideMore) guideMore.addEventListener('click', openHelpModal);
  if (helpBtn) helpBtn.addEventListener('click', openHelpModal);
  if (helpClose) helpClose.addEventListener('click', closeHelpModal);
  if (helpModal) helpModal.addEventListener('click', e => {
    if (e.target === helpModal) closeHelpModal();
  });

  /* ---------- 独立桌面无边框窗口控制 ---------- */
  (function initDesktopWindow() {
    const isDesktop = /[?&]desktop=1(?:&|$)/.test(location.search || '') || !!window.pywebview;
    if (!isDesktop) return;
    document.body.classList.add('desktop-frameless');
    const wrap = $('#win-controls');
    if (wrap) wrap.hidden = false;
    const minBtn = $('#win-min');
    const maxBtn = $('#win-max');
    const closeBtn = $('#win-close');
    const callApi = async (name) => {
      const api = window.pywebview && window.pywebview.api;
      if (api && typeof api[name] === 'function') return api[name]();
      return null;
    };
    const doToggleMax = async () => {
      const maxed = await callApi('toggle_maximize');
      if (maxBtn && typeof maxed === 'boolean') {
        maxBtn.textContent = maxed ? '❐' : '□';
        maxBtn.title = maxed ? '还原窗口' : '最大化';
      }
    };
    if (minBtn) minBtn.addEventListener('click', () => callApi('minimize'));
    if (maxBtn) maxBtn.addEventListener('click', doToggleMax);
    if (closeBtn) closeBtn.addEventListener('click', () => callApi('close'));
    document.querySelectorAll('.topbar .pywebview-drag-region').forEach(el => {
      el.addEventListener('dblclick', doToggleMax);
    });
  })();

  /* ---------- 启动 ---------- */
  renderFilters();
  route();
  $('#meta').textContent = `共 ${chars.length} 名角色 · ${cones.length} 个光锥 · ${Object.keys(items).length} 种材料 · ${relics.length} 套遗器 · 图标已本地打包 · 数据更新于 ${D.meta.generatedAt} · 来源 `;
  const a = document.createElement('a');
  a.href = D.meta.source; a.target = '_blank'; a.rel = 'noopener';
  a.textContent = 'Mar-7th/StarRailRes';
  $('#meta').appendChild(a);
})();
