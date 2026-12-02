(() => {
  const D = window.SR_DATA;
  if (!D) {
    const metaEl = document.getElementById('meta');
    if (metaEl) metaEl.textContent = 'StarRailCore 基础数据包（core-meta）未就绪';
    const appEl = document.getElementById('app');
    if (appEl) {
      appEl.innerHTML = `
        <section class="panel core-missing-card" id="core-missing-panel">
          <h2>✦ 尚未检测到 StarRailCore 基础数据包</h2>
          <p class="hint">StarRailMagicData 已解耦为纯图鉴前端，数据与立绘素材统一存放于共享数据目录 <code>&lt;dataRoot&gt;/data/</code>。</p>
          <div class="hub-root-box"><code id="core-miss-dir">正在读取当前共享数据目录…</code></div>
          <ul class="core-miss-steps">
            <li>通过 <b>StarRailToolbox</b> 一键下载 <code>core-meta</code> + <code>icons-common</code>（以及可选高清包 <code>art-hd</code>）；</li>
            <li>或将已有的共享数据目录指向包含 <code>data.json</code> / <code>data.js</code> 的位置。</li>
          </ul>
          <div class="upd-actions">
            <button type="button" class="btn primary" id="core-miss-pick">选择已有共享数据目录…</button>
            <button type="button" class="btn" id="core-miss-reload">刷新重试</button>
          </div>
          <p class="hint" id="core-miss-msg" hidden></p>
        </section>`;
      const apiBase = (location.protocol === 'http:' || location.protocol === 'https:') ? '/api' : '';
      const dirEl = document.getElementById('core-miss-dir');
      const msgEl = document.getElementById('core-miss-msg');
      const pickBtn = document.getElementById('core-miss-pick');
      const reloadBtn = document.getElementById('core-miss-reload');
      if (reloadBtn) reloadBtn.onclick = () => location.reload();
      if (apiBase && typeof fetch === 'function') {
        fetch(apiBase + '/hub/status', { cache: 'no-store' }).then(r => r.json()).then(d => {
          if (dirEl && d && d.ok) dirEl.textContent = d.coreDataDir || d.dataRoot || '尚未配置共享数据目录';
        }).catch(() => {});
        if (pickBtn) pickBtn.onclick = async () => {
          let picked = '';
          const pyApi = window.pywebview && window.pywebview.api;
          if (pyApi && typeof pyApi.pick_data_root === 'function') {
            try { picked = await pyApi.pick_data_root(); } catch (e) { /* ignore */ }
          }
          if (!picked && apiBase) {
            try {
              const pr = await fetch(apiBase + '/hub/pick-data-root', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
                body: '{}',
              });
              const pj = await pr.json();
              if (pj && pj.ok && pj.path) picked = pj.path;
            } catch (e) { /* fallback to prompt */ }
          }
          if (!picked) picked = window.prompt('请输入 StarRailHub 共享数据根目录（其下应有 data/ 子目录）：', '') || '';
          picked = picked.trim();
          if (!picked) return;
          try {
            const r = await fetch(apiBase + '/hub/data-root', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
              body: JSON.stringify({ dataRoot: picked }),
            });
            const d = await r.json();
            if (!r.ok || !d.ok) throw new Error((d && d.error) || ('HTTP ' + r.status));
            location.reload();
          } catch (e) {
            if (msgEl) { msgEl.hidden = false; msgEl.textContent = '设置失败：' + (e.message || e); }
          }
        };
      } else if (pickBtn) {
        pickBtn.disabled = true;
      }
    }
    return;
  }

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
  const lcView = $('#lightcones'), lcGrid = $('#lc-grid'), lcEmpty = $('#lc-empty'), lcq = $('#lcq');
  const lcFilters = $('#lc-filters'), lcCount = $('#lc-count'), lcModal = $('#lc-modal'), lcArtModal = $('#lc-art-modal');
  const relicsView = $('#relics'), relicGrid = $('#relic-grid'), relicFilters = $('#relic-filters'), relicCount = $('#relic-count'), relicEmpty = $('#relic-empty'), rq = $('#rq'), relicModal = $('#relic-modal');
  const upd = $('#update'), updVer = $('#upd-ver');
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
      if (el._srEnterTimer) { clearTimeout(el._srEnterTimer); el._srEnterTimer = null; }
      el.classList.remove('sr-view-enter');
      void el.offsetWidth;
      el.classList.add('sr-view-enter');
      const cleanup = () => {
        el.classList.remove('sr-view-enter');
        el.removeEventListener('animationend', onEnd);
        if (el._srEnterTimer) { clearTimeout(el._srEnterTimer); el._srEnterTimer = null; }
      };
      const onEnd = (ev) => { if (ev.target === el) cleanup(); };
      el.addEventListener('animationend', onEnd);
      el._srEnterTimer = setTimeout(cleanup, 320);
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
        </div>`;
    }).join('');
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

  /* ---------- 更新与底库（极简双卡片） ---------- */
  const API = (() => {
    if (!/^https?:$/.test(location.protocol)) return null;
    return location.origin + '/api';
  })();
  const hubRootPathEl = $('#hub-root-path');
  const hubRootPickBtn = $('#hub-root-pick');
  const hubRootMsgEl = $('#hub-root-msg');
  const coreVerBadge = $('#core-ver-badge');
  const coreSyncBtn = $('#core-sync-btn');
  const coreSyncCancel = $('#core-sync-cancel');
  const coreSyncRetry = $('#core-sync-retry');
  const coreSyncReload = $('#core-sync-reload');
  const coreSyncBar = $('#core-sync-bar');
  const coreSyncBarLbl = $('#core-sync-bar-lbl');
  const coreSyncBarPct = $('#core-sync-bar-pct');
  const coreSyncBarFill = $('#core-sync-bar-fill');
  const coreSyncBarMeta = $('#core-sync-bar-meta');
  const coreSyncBarSize = $('#core-sync-bar-size');
  const coreSyncBarSpeed = $('#core-sync-bar-speed');
  const coreSyncBarMirror = $('#core-sync-bar-mirror');
  let hubDefaultSuggested = '';
  let coreSyncing = false;
  let corePollTimer = null;
  let coreMirrorOffset = 0;
  const hubPacksEl = $('#hub-packs');
  const coreArtBanner = $('#core-art-banner');
  const coreArtClose = $('#core-art-close');
  if (coreArtClose && coreArtBanner) {
    coreArtClose.addEventListener('click', () => { coreArtBanner.hidden = true; });
  }

  function renderCorePacks(corePacks) {
    if (!corePacks || typeof corePacks !== 'object') return;
    const packs = corePacks.packs || {};
    const mf = corePacks.manifest;
    if (coreVerBadge) {
      coreVerBadge.textContent = mf && mf.version
        ? `v${mf.version}${mf.gameVersion ? ' · ' + mf.gameVersion : ''}`
        : '未检测版本';
    }
    if (hubPacksEl) {
      hubPacksEl.innerHTML = [
        ['core-meta', '核心数据'],
        ['icons-common', '通用图标'],
        ['art-hd', '高清立绘'],
      ].map(([k, lbl]) => {
        const ok = !!packs[k];
        return `<span class="hub-pack-pill ${ok ? 'ok' : 'miss'}"><i></i>${lbl} <code>${k}</code> · ${ok ? '已就绪' : '未安装'}</span>`;
      }).join('');
      hubPacksEl.hidden = false;
    }
    if (coreArtBanner) {
      const showArtHint = !!(corePacks.dataDir && packs['core-meta'] && !packs['art-hd']);
      coreArtBanner.hidden = !showArtHint;
    }
  }

  async function loadHubRootStatus() {
    if (!hubRootPathEl) return;
    if (!API || typeof fetch !== 'function') {
      hubRootPathEl.textContent = '静态预览模式（请通过桌面版或本地服务启动后配置）';
      if (hubRootPickBtn) hubRootPickBtn.disabled = true;
      if (coreSyncBtn) coreSyncBtn.disabled = true;
      return;
    }
    try {
      const r = await fetch(API + '/hub/status', { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      if (!d || !d.ok) return;
      hubDefaultSuggested = d.defaultSuggested || '';
      hubRootPathEl.textContent = d.dataRoot || '未配置（请先点击「切换目录…」选择共享目录）';
      if (hubRootPickBtn) hubRootPickBtn.disabled = false;
      if (coreSyncBtn) coreSyncBtn.disabled = coreSyncing;
      if (d.corePacks) renderCorePacks(d.corePacks);
    } catch (e) { /* ignore */ }
  }

  if (hubRootPickBtn) {
    hubRootPickBtn.addEventListener('click', async () => {
      if (!API) return;
      let picked = '';
      const pyApi = window.pywebview && window.pywebview.api;
      if (pyApi && typeof pyApi.pick_data_root === 'function') {
        try {
          picked = await pyApi.pick_data_root();
        } catch (e) { /* fallback */ }
      }
      if (!picked && API) {
        try {
          const pr = await fetch(API + '/hub/pick-data-root', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
            body: '{}',
          });
          const pj = await pr.json();
          if (pj && pj.ok && pj.path) picked = pj.path;
        } catch (e) { /* fallback to prompt */ }
      }
      if (!picked) {
        const cur = (hubRootPathEl && hubRootPathEl.textContent && !hubRootPathEl.textContent.startsWith('未配置'))
          ? hubRootPathEl.textContent : hubDefaultSuggested;
        picked = window.prompt('请输入 StarRailHub 共享数据与缓存目录路径（建议选择非 C 盘）：', cur || '') || '';
      }
      picked = picked.trim();
      if (!picked) return;
      hubRootPickBtn.disabled = true;
      try {
        const r = await fetch(API + '/hub/data-root', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
          body: JSON.stringify({ dataRoot: picked }),
        });
        const d = await r.json();
        if (!r.ok || !d.ok) throw new Error((d && d.error) || ('HTTP ' + r.status));
        if (hubRootPathEl) hubRootPathEl.textContent = d.dataRoot;
        if (hubRootMsgEl) {
          hubRootMsgEl.hidden = false;
          hubRootMsgEl.textContent = '已写入共享配置（bootstrap.json）并同步数据；WebView2 缓存目录将在下次重启程序后生效。';
        }
      } catch (e) {
        if (hubRootMsgEl) {
          hubRootMsgEl.hidden = false;
          hubRootMsgEl.textContent = '设置失败：' + (e.message || e);
        }
      } finally {
        hubRootPickBtn.disabled = false;
      }
    });
  }

  function renderUpdate() {
    loadHubRootStatus();
    const m = D.meta || {};
    if (updVer) {
      const parts = [
        `${D.characters.length} 角色`,
        `${D.lightCones.length} 光锥`,
        `${(D.relics || []).length} 遗器`,
      ];
      if (m.generatedAt) parts.push(m.generatedAt);
      updVer.textContent = parts.join(' · ');
    }
  }

  function setCoreBar(show, label, pct, opts = {}) {
    if (!coreSyncBar) return;
    coreSyncBar.hidden = !show;
    if (!show) {
      if (coreSyncBarFill) coreSyncBarFill.classList.remove('indeterminate');
      if (coreSyncBarMeta) coreSyncBarMeta.hidden = true;
      return;
    }
    if (coreSyncBarLbl) coreSyncBarLbl.textContent = label || '';
    const indeterminate = Boolean(opts.indeterminate) || pct === null || pct === undefined;
    if (coreSyncBarFill) {
      coreSyncBarFill.classList.toggle('indeterminate', indeterminate);
      if (!indeterminate) {
        const v = Math.max(0, Math.min(100, Number(pct) || 0));
        coreSyncBarFill.style.width = v.toFixed(1) + '%';
      }
    }
    if (coreSyncBarPct) {
      coreSyncBarPct.textContent = indeterminate ? '…' : Math.max(0, Math.min(100, Math.round(Number(pct) || 0))) + '%';
    }
    const sizeTxt = opts.sizeText || '';
    const speedTxt = opts.speedText || '';
    const mirrorTxt = opts.mirror ? `镜像：${opts.mirror}` : '';
    if (coreSyncBarSize) coreSyncBarSize.textContent = sizeTxt;
    if (coreSyncBarSpeed) coreSyncBarSpeed.textContent = speedTxt;
    if (coreSyncBarMirror) coreSyncBarMirror.textContent = mirrorTxt;
    if (coreSyncBarMeta) coreSyncBarMeta.hidden = !(sizeTxt || speedTxt || mirrorTxt);
  }

  function stopCorePolling() {
    if (corePollTimer) { clearInterval(corePollTimer); corePollTimer = null; }
  }

  async function cancelCoreSync() {
    if (!API || !coreSyncing) return;
    if (coreSyncCancel) coreSyncCancel.disabled = true;
    try {
      await fetch(API + '/core/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
        body: '{}',
      });
    } catch (e) { /* ignore */ }
  }

  async function runCoreSync(mirrorOffset = 0) {
    if (!API || coreSyncing) return;
    coreSyncing = true;
    coreMirrorOffset = Number(mirrorOffset || 0);
    if (coreSyncBtn) coreSyncBtn.disabled = true;
    if (coreSyncRetry) coreSyncRetry.hidden = true;
    if (coreSyncReload) coreSyncReload.hidden = true;
    if (coreSyncCancel) { coreSyncCancel.hidden = false; coreSyncCancel.disabled = false; }
    if (hubRootMsgEl) { hubRootMsgEl.hidden = false; hubRootMsgEl.textContent = '正在连接 StarRailCore 镜像并核对分包…'; }
    setCoreBar(true, '正在连接镜像…', null, { indeterminate: true });
    try {
      const r = await fetch(API + '/core/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
        body: JSON.stringify({ mirrorOffset: coreMirrorOffset }),
      });
      const init = await r.json();
      if (!r.ok || !init.ok) {
        coreSyncing = false;
        if (coreSyncBtn) coreSyncBtn.disabled = false;
        if (coreSyncCancel) coreSyncCancel.hidden = true;
        if (coreSyncRetry) coreSyncRetry.hidden = false;
        setCoreBar(false);
        if (hubRootMsgEl) { hubRootMsgEl.hidden = false; hubRootMsgEl.textContent = init.error || '无法启动底库同步'; }
        return;
      }
      stopCorePolling();
      corePollTimer = setInterval(async () => {
        try {
          const pr = await fetch(API + '/core/progress', { cache: 'no-store' });
          if (!pr.ok) return;
          const p = await pr.json();
          if (p.running) {
            const stage = p.stage || 'connecting';
            const dlDone = Number(p.downloadedBytes || 0);
            const dlTotal = Number(p.totalBytes || 0);
            const speedTxt = fmtSpeed(p.speedBps);
            const mirror = p.mirror || '';
            let sizeTxt = '';
            let indet = stage === 'connecting' || p.percent == null;
            if (stage === 'downloading') {
              sizeTxt = dlTotal > 0 ? `${fmtBytes(dlDone)} / ${fmtBytes(dlTotal)}` : `已下载 ${fmtBytes(dlDone)}`;
            }
            setCoreBar(true, p.stageLabel || '正在同步底库…', p.percent, {
              indeterminate: indet, sizeText: sizeTxt, speedText: speedTxt, mirror,
            });
            if (hubRootMsgEl) {
              hubRootMsgEl.hidden = false;
              hubRootMsgEl.textContent = mirror ? `${p.stageLabel || '正在同步…'}（${mirror}）` : (p.stageLabel || '正在同步…');
            }
          } else {
            stopCorePolling();
            coreSyncing = false;
            if (coreSyncBtn) coreSyncBtn.disabled = false;
            if (coreSyncCancel) coreSyncCancel.hidden = true;
            const res = p.result || {};
            if (res.ok) {
              if (coreSyncRetry) coreSyncRetry.hidden = true;
              setCoreBar(true, p.stageLabel || '底库同步完成', 100, { mirror: p.mirror || '' });
              setTimeout(() => setCoreBar(false), 1200);
              const synced = (res.syncedPacks || []).length;
              if (hubRootMsgEl) {
                hubRootMsgEl.hidden = false;
                hubRootMsgEl.textContent = synced > 0
                  ? `已同步 ${synced} 个底库分包（StarRailCore v${res.version || '最新'}），点击「刷新载入」生效。`
                  : `StarRailCore v${res.version || '最新'} 全部分包已是最新，无需重复下载。`;
              }
              if (synced > 0 && coreSyncReload) coreSyncReload.hidden = false;
              loadHubRootStatus();
            } else {
              setCoreBar(false);
              if (coreSyncRetry) coreSyncRetry.hidden = false;
              if (hubRootMsgEl) {
                hubRootMsgEl.hidden = false;
                hubRootMsgEl.textContent = res.error || p.error || (p.cancelled ? '已取消底库同步' : '底库同步失败');
              }
            }
          }
        } catch (e) { /* ignore */ }
      }, 250);
    } catch (e) {
      coreSyncing = false;
      if (coreSyncBtn) coreSyncBtn.disabled = false;
      if (coreSyncCancel) coreSyncCancel.hidden = true;
      if (coreSyncRetry) coreSyncRetry.hidden = false;
      setCoreBar(false);
      if (hubRootMsgEl) { hubRootMsgEl.hidden = false; hubRootMsgEl.textContent = '底库同步请求失败：' + e.message; }
    }
  }

  if (coreSyncBtn) coreSyncBtn.addEventListener('click', () => runCoreSync(0));
  if (coreSyncCancel) coreSyncCancel.addEventListener('click', cancelCoreSync);
  if (coreSyncRetry) coreSyncRetry.addEventListener('click', () => runCoreSync(coreMirrorOffset + 1));
  if (coreSyncReload) coreSyncReload.addEventListener('click', () => location.reload());
  loadHubRootStatus();

  /* ---------- 应用本体更新（GitHub Releases） ---------- */
  const navUpdDot = $('#nav-upd-dot');
  const appVerBadge = $('#app-ver-badge');
  const appVerDiff = $('#app-ver-diff');
  const appGhLink = $('#app-gh-link');
  const appUpdDot = $('#app-upd-dot');
  const appUpdLive = $('#app-upd-live');
  const appUpdCheck = $('#app-upd-check');
  const appUpdGo = $('#app-upd-go');
  const appUpdCancel = $('#app-upd-cancel');
  const appUpdRetry = $('#app-upd-retry');
  const appUpdRollback = $('#app-upd-rollback');
  const appUpdEmbeddedHint = $('#app-upd-embedded-hint');
  const appUpdReload = $('#app-upd-reload');
  const appUpdRestart = $('#app-upd-restart');
  const appUpdMeta = $('#app-upd-meta');
  const appUpdBar = $('#app-upd-bar');
  const appUpdBarLbl = $('#app-upd-bar-lbl');
  const appUpdBarPct = $('#app-upd-bar-pct');
  const appUpdBarFill = $('#app-upd-bar-fill');
  const appUpdBarMeta = $('#app-upd-bar-meta');
  const appUpdBarSize = $('#app-upd-bar-size');
  const appUpdBarSpeed = $('#app-upd-bar-speed');
  const appUpdBarMirror = $('#app-upd-bar-mirror');
  const appUnconf = $('#app-unconf');
  const appNotes = $('#app-upd-notes');
  const appNotesTitle = $('#app-notes-title');
  const appNotesDate = $('#app-notes-date');
  const appNotesBody = $('#app-notes-body');
  const appHist = $('#app-upd-history');
  const appHistCnt = $('#app-hist-cnt');
  const appHistList = $('#app-hist-list');
  const APP_CHECK_CACHE_KEY = 'sr.appCheckCache';
  const isEmbeddedMode = () => document.documentElement.classList.contains('sr-embedded');
  let appUpdating = false;
  let appPollTimer = null;
  let appMirrorOffset = 0;

  function fmtBytes(n) {
    const v = Number(n || 0);
    if (v >= 1024 * 1024) return (v / (1024 * 1024)).toFixed(2) + ' MB';
    if (v >= 1024) return (v / 1024).toFixed(0) + ' KB';
    return Math.max(0, Math.round(v)) + ' B';
  }
  function fmtSpeed(bps) {
    const v = Number(bps || 0);
    if (v <= 0) return '';
    if (v >= 1024 * 1024) return (v / (1024 * 1024)).toFixed(2) + ' MB/s';
    if (v >= 1024) return (v / 1024).toFixed(0) + ' KB/s';
    return Math.round(v) + ' B/s';
  }

  function applyEmbeddedUpdateGuard() {
    if (!isEmbeddedMode()) return false;
    if (appUpdGo) appUpdGo.hidden = true;
    if (appUpdRollback) appUpdRollback.hidden = true;
    if (appUpdRestart) appUpdRestart.hidden = true;
    if (appUpdRetry) appUpdRetry.hidden = true;
    if (appUpdEmbeddedHint) appUpdEmbeddedHint.hidden = false;
    return true;
  }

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

  function setAppBar(show, label, pct, opts = {}) {
    if (!appUpdBar) return;
    appUpdBar.hidden = !show;
    if (!show) {
      if (appUpdBarFill) appUpdBarFill.classList.remove('indeterminate');
      if (appUpdBarMeta) appUpdBarMeta.hidden = true;
      return;
    }
    if (appUpdBarLbl) appUpdBarLbl.textContent = label || '';
    const indeterminate = Boolean(opts.indeterminate) || pct === null || pct === undefined;
    if (appUpdBarFill) {
      appUpdBarFill.classList.toggle('indeterminate', indeterminate);
      if (!indeterminate) {
        const p = Math.max(0, Math.min(100, Number(pct) || 0));
        appUpdBarFill.style.width = p.toFixed(1) + '%';
      }
    }
    if (appUpdBarPct) {
      appUpdBarPct.textContent = indeterminate ? '…' : Math.max(0, Math.min(100, Math.round(Number(pct) || 0))) + '%';
    }
    const sizeTxt = opts.sizeText || '';
    const speedTxt = opts.speedText || '';
    const mirrorTxt = opts.mirror ? `镜像：${opts.mirror}` : '';
    if (appUpdBarSize) appUpdBarSize.textContent = sizeTxt;
    if (appUpdBarSpeed) appUpdBarSpeed.textContent = speedTxt;
    if (appUpdBarMirror) appUpdBarMirror.textContent = mirrorTxt;
    if (appUpdBarMeta) appUpdBarMeta.hidden = !(sizeTxt || speedTxt || mirrorTxt);
  }

  function renderAppCheckResult(res) {
    if (!res) return;
    const embedded = applyEmbeddedUpdateGuard();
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
        appUpdGo.hidden = embedded;
      }
      if (appUpdMeta) {
        const kindTxt = res.downloadKind === 'patch' ? '轻量补丁包' : 'GitHub 源码增量包';
        const sizeTxt = res.assetSize ? ` · ${(res.assetSize / 1024).toFixed(0)} KB` : '';
        appUpdMeta.textContent = embedded
          ? '内嵌态下由 StarRailToolbox 统一管理本体更新与重启'
          : `${kindTxt}${sizeTxt}（自动保留本地立绘与数据）`;
      }
      if (navUpdDot) navUpdDot.hidden = false;
      setAppLive(
        true,
        embedded
          ? `发现新版本 v${res.latest}（当前 v${res.current}），请由 StarRailToolbox 统一更新`
          : `发现新版本 v${res.latest}（当前 v${res.current}），可一键升级`,
        false,
        'ok'
      );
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
      const embedded = applyEmbeddedUpdateGuard();
      if (appVerBadge && s.current) appVerBadge.textContent = '当前 v' + s.current;
      if (appUpdRollback) {
        const bk = !embedded && s.backup && s.backup.available;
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

  async function cancelAppUpdate() {
    if (!API || !appUpdating) return;
    if (appUpdCancel) appUpdCancel.disabled = true;
    setAppLive(true, '正在取消下载…', true, 'busy');
    try {
      await fetch(API + '/app/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
        body: '{}',
      });
    } catch (e) { /* ignore */ }
  }

  async function runAppUpdate(mirrorOffset = 0) {
    if (!API || appUpdating || isEmbeddedMode()) return;
    appUpdating = true;
    appMirrorOffset = Number(mirrorOffset || 0);
    if (appUpdReload) appUpdReload.hidden = true;
    if (appUpdRestart) appUpdRestart.hidden = true;
    if (appUpdRetry) appUpdRetry.hidden = true;
    if (appUpdCancel) { appUpdCancel.hidden = false; appUpdCancel.disabled = false; }
    setAppLive(true, '正在连接镜像并启动升级…', true, 'busy');
    setAppBar(true, '正在连接镜像…', null, { indeterminate: true });
    try {
      const r = await fetch(API + '/app/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
        body: JSON.stringify({ mirrorOffset: appMirrorOffset }),
      });
      const init = await r.json();
      if (!r.ok || !init.ok) {
        appUpdating = false;
        if (appUpdCancel) appUpdCancel.hidden = true;
        if (appUpdRetry) appUpdRetry.hidden = false;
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
            const stage = p.stage || 'connecting';
            const dlDone = Number(p.downloadedBytes ?? p.dlDone ?? 0);
            const dlTotal = Number(p.totalBytes ?? p.dlTotal ?? 0);
            const speedTxt = fmtSpeed(p.speedBps);
            const mirror = p.mirror || '';
            let lbl = p.stageLabel || '正在升级…';
            let pct = p.percent;
            let sizeTxt = '';
            let indet = false;
            if (stage === 'connecting') {
              indet = true;
              pct = null;
            } else if (stage === 'downloading') {
              if (dlTotal > 0) {
                sizeTxt = `${fmtBytes(dlDone)} / ${fmtBytes(dlTotal)}`;
                pct = p.percent != null ? p.percent : Math.round((dlDone / dlTotal) * 100);
              } else {
                sizeTxt = `已下载 ${fmtBytes(dlDone)}`;
                indet = true;
                pct = null;
              }
            } else if (stage === 'verifying') {
              if (dlTotal > 0) sizeTxt = `${fmtBytes(dlDone)} / ${fmtBytes(dlTotal)}`;
              pct = 100;
            } else if (stage === 'extracting') {
              if (p.filesTotal > 0) sizeTxt = `文件 ${p.filesDone || 0} / ${p.filesTotal}`;
              pct = p.percent != null ? p.percent : (p.filesTotal > 0 ? Math.round((p.filesDone / p.filesTotal) * 100) : 50);
            }
            setAppBar(true, lbl, pct, { indeterminate: indet, sizeText: sizeTxt, speedText: speedTxt, mirror });
            setAppLive(true, mirror ? `${lbl}（${mirror}）` : lbl, true, 'busy');
          } else {
            stopAppPolling();
            appUpdating = false;
            if (appUpdCancel) appUpdCancel.hidden = true;
            const res = p.result || {};
            if (res.ok) {
              if (appUpdRetry) appUpdRetry.hidden = true;
              setAppBar(true, '升级完成', 100, { mirror: p.mirror || '' });
              setTimeout(() => setAppBar(false), 1200);
              try { localStorage.removeItem(APP_CHECK_CACHE_KEY); } catch (e) { /* ignore */ }
              if (res.alreadyLatest) {
                setAppLive(true, `当前 v${res.current} 已是最新版本`, false, 'ok');
              } else {
                if (appVerBadge && res.toVersion) appVerBadge.textContent = '当前 v' + res.toVersion;
                if (appVerDiff) appVerDiff.hidden = true;
                if (appUpdGo) appUpdGo.hidden = true;
                if (navUpdDot) navUpdDot.hidden = true;
                if (res.needRestart && !isEmbeddedMode()) {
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
              if (appUpdRetry && !isEmbeddedMode()) appUpdRetry.hidden = false;
              const errMsg = res.error || p.error || (p.cancelled ? '已取消升级' : '升级失败');
              setAppLive(true, errMsg, false, p.cancelled ? 'off' : 'err');
            }
          }
        } catch (e) { /* ignore */ }
      }, 250);
    } catch (e) {
      appUpdating = false;
      if (appUpdCancel) appUpdCancel.hidden = true;
      if (appUpdRetry && !isEmbeddedMode()) appUpdRetry.hidden = false;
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
  if (appUpdGo) appUpdGo.addEventListener('click', () => runAppUpdate(0));
  if (appUpdCancel) appUpdCancel.addEventListener('click', cancelAppUpdate);
  if (appUpdRetry) appUpdRetry.addEventListener('click', () => runAppUpdate(appMirrorOffset + 1));
  if (appUpdRollback) appUpdRollback.addEventListener('click', rollbackApp);
  if (appUpdReload) appUpdReload.addEventListener('click', () => location.reload());
  if (appUpdRestart) appUpdRestart.addEventListener('click', restartAppServer);
  applyEmbeddedUpdateGuard();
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
    relicGrid.innerHTML = groups.map(g => `
        <section class="relic-group">
          <div class="relic-group-head">
            <h3>${g.title}</h3>
            <span class="badge">${g.list.length} 套</span>
            <span class="hint">${g.sub}</span>
          </div>
          <div class="relic-grid">${g.list.map(r => relicCard(r, idx.get(r.id) || [])).join('')}</div>
        </section>`).join('');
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
    lcGrid.innerHTML = list.map(lcCard).join('');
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
        </div>
        ${rankCount ? `<div class="lc-ranks"><span class="k">叠影</span>${Array.from({ length: rankCount }, (_, i) =>
          `<button type="button" class="lc-rank-btn${i === rankIdx ? ' on' : ''}" data-rank="${i}">${i + 1} 阶</button>`).join('')}</div>` : ''}
        ${sk && sk.desc ? `<div class="lc-modal-skill"><div class="sk-t">${esc(sk.name || '光锥技能')}</div><div class="sk-body">${fmtLcSkillHtml(sk, rankIdx)}</div></div>` : ''}
        ${mats.length ? `<div class="lc-modal-mats">${mats.map(m =>
          `<span class="lc-modal-mat"><img src="${iconUrl(m.it.icon)}" alt=""><span>${esc(m.it.name)}</span><b>×${fmt(m.count)}</b></span>`).join('')}</div>` : ''}
        ${lc.desc ? `<p class="lc-modal-desc">${esc(lc.desc)}</p>` : ''}
      </div>
    </div>`;
    const cls = lcModal.querySelector('#lc-close');
    if (cls) cls.onclick = closeLcModal;
    const artBtn = lcModal.querySelector('#lc-modal-art-btn');
    if (artBtn) artBtn.onclick = () => openLcArtModal(lc);
    const rankBtns = lcModal.querySelectorAll('.lc-rank-btn');
    const skBody = lcModal.querySelector('.lc-modal-skill .sk-body');
    rankBtns.forEach(b => {
      b.onclick = () => {
        const nextRank = Number(b.dataset.rank) || 0;
        rankBtns.forEach(btn => btn.classList.toggle('on', btn === b));
        if (sk && sk.desc && skBody) {
          skBody.innerHTML = fmtLcSkillHtml(sk, nextRank);
          skBody.querySelectorAll('.lc-val').forEach(v => SRAnim.bump(v));
        }
      };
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
    if (upd) upd.hidden = view !== 'update';
    if (lcView) lcView.hidden = view !== 'lightcones';
    if (relicsView) relicsView.hidden = view !== 'relics';
    if (traceView) traceView.hidden = view !== 'trace';
    const navMap = { home: 'home', lightcones: 'lightcones', update: 'update', relic: 'relics', relics: 'relics', detail: 'home', trace: 'home' };
    navlinks.forEach(a => a.classList.toggle('on', a.dataset.view === navMap[view]));
    syncPageBackBar(view);
    const activeSec = { home, detail, update: upd, lightcones: lcView, relics: relicsView, trace: traceView }[view];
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
