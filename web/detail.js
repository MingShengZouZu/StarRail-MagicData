(() => {
  /* =====================================================================
   * 角色详情页模块（星穹档案 Hero + 4 Tab：养成材料 / 推荐配装 / 行迹与技能 / 同命途光锥）
   * ===================================================================== */
  function create(ctx) {
    const {
      D, chars, cones, items, relics,
      KIND_NAME, $, fmt, esc, star, iconUrl, matList,
      eleDisplayColor, prevNavEntry, goBackFromDetail, openLcModal,
    } = ctx;

    const detail = $('#detail');

    function matRow(m) {
      const it = m.it;
      const all = it.sources || [];
      const shown = all.slice(0, 3).map(s =>
        `<span class="${['stagnant', 'calyx', 'echo'].includes(s.kind) ? 'key' : ''}">${esc(s.text)}</span>`).join('');
      const more = all.length > 3 ? `<span class="more">+${all.length - 3}</span>` : '';
      const tip = [it.name + ' ×' + fmt(m.count)].concat(all.map(s => s.text)).join('\n');
      return `
        <li class="mat r${it.rarity}" title="${esc(tip)}">
          <img src="${iconUrl(it.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
          <div class="mline">
            <span class="nm">${esc(it.name)}</span>
            <span class="num">×${fmt(m.count)}</span>
          </div>
          <div class="src">${shown}${more}</div>
        </li>`;
    }

    function relicIconImg(id) {
      const r = relics.find(x => x.id === id);
      return r && r.icon
        ? `<img class="seticon" src="${iconUrl(r.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
        : '<span class="seticon ph">✦</span>';
    }

    function relicRecHtml(c) {
      const r = c.relicRec;
      if (!r) return '<div class="panel"><p class="hint">暂无该角色的社区配装推荐数据。</p></div>';
      const sub = (r.sub || []).filter(x => x.weight);
      const setRow = (x, i, tag) => `<a class="recset${i === 0 ? ' top' : ''}" href="#/relics" data-set="${esc(x.name)}" title="在遗器图鉴里查看">
        ${relicIconImg(x.id)}
        <span class="snm">${esc(x.name)}</span>
        ${i === 0 ? `<span class="rank">${tag}</span>` : ''}
      </a>`;
      const mainCells = Object.entries(r.main || {}).map(([slot, list]) =>
        `<div class="maincell"><span class="k">${esc(slot)}</span><b>${list.map(esc).join(' / ') || '—'}</b></div>`).join('');
      const subChips = sub.map(x =>
        `<span class="subchip"><span>${esc(x.name)}</span><span class="wbar"><i style="width:${Math.round(x.weight * 100)}%"></i></span></span>`).join('');
      return `
        <div class="panel recpanel">
          <div class="rec-head-row">
            <div>
              <h3>推荐遗器与词条 <span class="badge">StarRailScore 社区评分</span></h3>
              <p class="hint">套装优先级与主副词条权重来自社区评分模型，点击任意套装可前往遗器图鉴查看详情。</p>
            </div>
            <a class="btn small d-to-calc" href="#/calc/c/${c.id}">⚡ 带入计算器</a>
          </div>
          <div class="recgrid">
            <div class="reccol">
              <div class="rechead">外圈 <span>2件/4件套 · 优先前 ${Math.min(3, r.sets4.length)}</span></div>
              <div class="recsets">${r.sets4.slice(0, 4).map((x, i) => setRow(x, i, '首选')).join('') || '<p class="hint">—</p>'}</div>
            </div>
            <div class="reccol">
              <div class="rechead">内圈 <span>位面饰品 · 优先前 ${Math.min(3, r.sets2.length)}</span></div>
              <div class="recsets">${r.sets2.slice(0, 4).map((x, i) => setRow(x, i, '首选')).join('') || '<p class="hint">—</p>'}</div>
            </div>
          </div>
          <div class="recstats">
            <div class="recmain">${mainCells}</div>
            ${subChips ? `<div class="recsub"><span class="k">副词条权重</span>${subChips}</div>` : ''}
          </div>
        </div>`;
    }

    function mergedMats(c) {
      const bag = {};
      for (const src of [c.asc && c.asc.mats, c.trace && c.trace.mats]) {
        if (!src) continue;
        for (const [id, n] of Object.entries(src)) bag[id] = (bag[id] || 0) + n;
      }
      return matList(bag);
    }

    function samePathConesHtml(c) {
      const list = cones
        .filter(lc => lc.path && lc.path === c.path)
        .sort((a, b) => b.rarity - a.rarity || Number(b.id) - Number(a.id));
      if (!list.length) return '<div class="panel"><p class="hint">暂无同命途光锥数据。</p></div>';
      const byId = new Map(cones.map(x => [x.id, x]));
      const recList = (c.lcRec || []).map(x => byId.get(x.id)).filter(Boolean);
      const cardHtml = (lc, recIdx) => {
        const art = iconUrl(lc.preview || lc.icon);
        const fb = iconUrl(lc.icon);
        const skName = (lc.skill && lc.skill.name) || '';
        const badge = recIdx === 0
          ? '<span class="dlc-rec-tag top">首选</span>'
          : (recIdx > 0 ? '<span class="dlc-rec-tag">推荐</span>' : '');
        return `
          <button type="button" class="dlc-card r${lc.rarity}${recIdx === 0 ? ' is-top' : ''}" data-lcid="${esc(lc.id)}" title="点击查看光锥详情与叠影 1–5 效果">
            <div class="dlc-art">
              <img src="${art}" alt="${esc(lc.name)}" loading="lazy" onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='${fb}'}">
            </div>
            <div class="dlc-info">
              <div class="dlc-nm"><span>${esc(lc.name)}</span>${badge}</div>
              <div class="dlc-sub"><span class="stars r${lc.rarity}">${star(lc.rarity)}</span>${skName ? ` · ${esc(skName)}` : ''}</div>
            </div>
          </button>`;
      };
      const recPanel = recList.length ? `
        <div class="panel dlc-rec-panel">
          <h3>社区推荐光锥 <span class="badge">米游社 WIKI 推荐 · 共 ${recList.length} 张</span></h3>
          <p class="hint">按角色契合度排序，点击任意光锥可查看叠影 1–5 数值或一键加入养成计算器。</p>
          <div class="dlc-grid">${recList.map((lc, i) => cardHtml(lc, i)).join('')}</div>
        </div>` : '';
      return `
        ${recPanel}
        <div class="panel">
          <h3>全部同命途光锥 <span class="badge">${esc(c.path)} · 共 ${list.length} 张</span></h3>
          <p class="hint">点击任意光锥可放大查看完整卡面、切换叠影 1–5 数值或一键加入养成计算器。</p>
          <div class="dlc-grid">${list.map(lc => cardHtml(lc, -1)).join('')}</div>
        </div>`;
    }

    function render(c) {
      if (!detail || !c) return;
      const routes = SRData.routes(c);
      const enemies = SRData.enemyDrops(c);
      const merged = mergedMats(c);
      const uniqueMats = merged.length;
      const lv = c.level;
      const topBook = (lv.books || [])[0];

      const credIco = (items['2'] && items['2'].icon)
        ? iconUrl(items['2'].icon)
        : ((window.SRIcons && window.SRIcons.credit) || '');
      const credImg = credIco ? `<img class="inline-mat-ico" src="${credIco}" alt="" onerror="this.style.display='none'">` : '';
      const topBookIt = topBook && items[topBook.id];
      const topBookImg = topBookIt && topBookIt.icon
        ? `<img class="inline-mat-ico" src="${iconUrl(topBookIt.icon)}" alt="" onerror="this.style.display='none'">`
        : '';

      const routeMatChip = (m) => {
        const ico = m.icon || (items[m.id] && items[m.id].icon) || '';
        const img = ico ? `<img class="m-ico" src="${iconUrl(ico)}" alt="" loading="lazy" onerror="this.style.display='none'">` : '';
        return `<span class="m">${img}<span>${esc(m.name)}</span> <b>×${fmt(m.count)}</b></span>`;
      };

      const routeHtml = routes.length ? routes.map(r => `
        <div class="route ${r.kind}">
          <span class="kind">${esc(KIND_NAME[r.kind] || r.kind)}</span>
          <span class="place">${esc(r.place)}</span>
          <span class="mats">${r.items.map(routeMatChip).join('')}</span>
        </div>`).join('') : '<p class="hint">该角色材料无固定秘境（或数据缺失）。</p>';

      const enemyHtml = enemies.length ? `
        <div class="panel tight">
          <h3>敌人掉落 <span class="badge">刷怪即可</span></h3>
          <div class="routeinfo">
            ${enemies.map(g => `
              <div class="route">
                <span class="place">${esc(g.faction)}</span>
                <span class="mats">${g.items.map(routeMatChip).join('')}</span>
              </div>`).join('')}
          </div>
        </div>` : '';

      const booksHtml = lv.books.map(b => {
        const it = items[b.id] || { name: b.id, rarity: 4, icon: '' };
        return `
          <li class="mat r${it.rarity}" title="${esc(it.name)} ×${fmt(b.count)}">
            <img src="${iconUrl(it.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
            <div class="mline"><span class="nm">${esc(it.name)}</span><span class="num">×${fmt(b.count)}</span></div>
            <div class="src"><span class="key">拟造花萼（金）· 各处</span><span>万能合成机</span></div>
          </li>`;
      }).join('');

      const prev = prevNavEntry();
      const backLabel = prev ? `返回${prev.label}` : '返回角色列表';
      const ec = eleDisplayColor ? eleDisplayColor(c.element, c.elementColor) : (c.elementColor || '#8b7bff');
      const pathObj = D.paths && D.paths[c.pathId];
      const emblem = (pathObj && pathObj.emblem) || c.pathIcon || '';
      const art = iconUrl(c.preview || c.icon);
      const fb = iconUrl(c.icon);
      const samePathCount = cones.filter(lc => lc.path && lc.path === c.path).length;

      detail.innerHTML = `
        <button type="button" class="back" id="back"><i aria-hidden="true">←</i><span>${esc(backLabel)}</span></button>

        <div class="d-hero r${c.rarity}" style="--ele:${esc(ec)}">
          ${emblem ? `<img class="d-hero-emblem" src="${iconUrl(emblem)}" alt="" aria-hidden="true" onerror="this.style.display='none'">` : ''}
          <a class="d-hero-calc d-to-calc" href="#/calc/c/${c.id}" aria-label="加入养成计算器" title="加入养成计算器">
            <span class="d-calc-lbl">加入养成计算器</span>
            <i class="d-calc-plus" aria-hidden="true">+</i>
          </a>
          <button type="button" class="d-hero-art r${c.rarity}" id="d-art-btn" title="点击查看全身立绘大图" aria-label="查看${esc(c.name)}全身立绘大图">
            <img src="${art}" alt="${esc(c.name)}" onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='${fb}'}">
            <span class="d-art-zoom" aria-hidden="true">查看大图</span>
          </button>
          <div class="d-hero-body">
            <div class="d-hero-top">
              <div>
                <div class="d-hero-title">
                  <h2>${esc(c.name)}</h2>
                  <span class="d-stars r${c.rarity}">${star(c.rarity)}</span>
                </div>
                <div class="tags">
                  <span class="tag ele" style="background:${esc(ec)}26;border-color:${esc(ec)}88;color:#fff">
                    <i class="d-ele-dot" style="background:${esc(ec)}"></i>${esc(c.element)}
                  </span>
                  <span class="tag path-tag">
                    ${c.pathIcon ? `<img src="${iconUrl(c.pathIcon)}" alt="" onerror="this.style.display='none'">` : ''}${esc(c.path)}
                  </span>
                </div>
              </div>
            </div>

            <div class="d-hero-kpis">
              <div class="d-kpi">
                <span class="k">满培养总信用点</span>
                <b class="v gold">${credImg}${fmt(c.totalCredits)}</b>
              </div>
              <div class="d-kpi">
                <span class="k">1→80 经验书</span>
                <b class="v">${topBookImg}${topBook ? `×${fmt(topBook.count)}` : fmt(lv.exp)}</b>
              </div>
              <div class="d-kpi">
                <span class="k">材料种类</span>
                <b class="v">${uniqueMats} 种</b>
              </div>
              <div class="d-kpi">
                <span class="k">刷取秘境</span>
                <b class="v">${routes.length} 处</b>
              </div>
            </div>
          </div>
        </div>

        <div class="d-tabs" role="tablist">
          <button type="button" class="d-tab-btn on" data-dtab="mats">养成材料</button>
          <button type="button" class="d-tab-btn" data-dtab="relic">推荐配装</button>
          <button type="button" class="d-tab-btn" data-dtab="trace">行迹与技能</button>
          <button type="button" class="d-tab-btn" data-dtab="cones">同命途光锥 <span class="d-tab-cnt">${samePathCount}</span></button>
        </div>

        <div class="d-tab-panel" data-dpanel="mats">
          <div class="d-mats-layout">
            <div class="panel d-mats-main">
              <div class="d-mats-head">
                <h3>材料清单 <span class="badge">晋阶 6 阶 + 行迹满级 + 1→80</span></h3>
                <div class="d-mat-mode" role="group" aria-label="材料视图切换">
                  <button type="button" class="chip sm on" data-mmode="merged">合并总览</button>
                  <button type="button" class="chip sm" data-mmode="split">分项明细</button>
                </div>
              </div>

              <div class="d-mat-view" data-mview="merged">
                <div class="mgroup"><span>晋阶 + 行迹材料合并总计</span><em>${credImg}信用点 ${fmt((c.asc.credits || 0) + (c.trace.credits || 0))}</em></div>
                <ul class="mats d-mats-grid">${merged.map(matRow).join('') || '<li class="hint">无</li>'}</ul>
                <div class="mgroup"><span>1→80 等级经验</span><em>经验 ${fmt(lv.exp)} · ${credImg}信用点 ${fmt(lv.credits)}</em></div>
                <ul class="mats d-mats-grid">${booksHtml}</ul>
              </div>

              <div class="d-mat-view" data-mview="split" hidden>
                <div class="mgroup"><span>晋阶材料（20–70 级突破）</span><em>${credImg}信用点 ${fmt(c.asc.credits)}</em></div>
                <ul class="mats d-mats-grid">${matList(c.asc.mats).map(matRow).join('') || '<li class="hint">无</li>'}</ul>
                <div class="mgroup"><span>行迹材料</span><em>${credImg}信用点 ${fmt(c.trace.credits)} · 全满</em></div>
                <ul class="mats d-mats-grid">${matList(c.trace.mats).map(matRow).join('') || '<li class="hint">无</li>'}</ul>
                <div class="mgroup"><span>等级经验</span><em>经验 ${fmt(lv.exp)} · ${credImg}信用点 ${fmt(lv.credits)}</em></div>
                <ul class="mats d-mats-grid">${booksHtml}</ul>
              </div>
            </div>

            <aside class="d-mats-side">
              <div class="panel tight">
                <h3>去哪儿刷 <span class="badge">按顺序打完，再补敌人掉落</span></h3>
                <div class="routeinfo">${routeHtml}</div>
              </div>
              ${enemyHtml}
            </aside>
          </div>
        </div>

        <div class="d-tab-panel" data-dpanel="relic" hidden>
          ${relicRecHtml(c)}
        </div>

        <div class="d-tab-panel" data-dpanel="trace" hidden>
          <div class="panel d-trace-wrap">
            <div class="d-trace-stage" id="d-trace-stage">
              <p class="hint">切换到此标签页时加载交互式行迹图…</p>
            </div>
          </div>
        </div>

        <div class="d-tab-panel" data-dpanel="cones" hidden>
          ${samePathConesHtml(c)}
        </div>

        <div class="lc-modal d-portrait-modal" id="d-portrait-modal" hidden style="--ele:${esc(ec)}"></div>
      `;

      $('#back').onclick = goBackFromDetail;

      const artBtn = detail.querySelector('#d-art-btn');
      const pModal = detail.querySelector('#d-portrait-modal');
      let onEscPortrait = null;
      function closePortraitModal() {
        if (!pModal) return;
        pModal.hidden = true;
        pModal.innerHTML = '';
        if (onEscPortrait) {
          document.removeEventListener('keydown', onEscPortrait);
          onEscPortrait = null;
        }
      }
      function openPortraitModal() {
        if (!pModal) return;
        const fullSrc = iconUrl(c.portrait || c.preview || c.icon);
        const fb1 = iconUrl(c.preview || c.icon);
        const fb2 = iconUrl(c.icon);
        pModal.hidden = false;
        pModal.innerHTML = `
          <div class="d-portrait-dialog" role="dialog" aria-modal="true" aria-label="${esc(c.name)} 全身立绘">
            <button type="button" class="lc-close d-portrait-close" id="d-portrait-close" aria-label="关闭">×</button>
            <div class="d-portrait-stage">
              <img src="${fullSrc}" alt="${esc(c.name)} 全身立绘"
                onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='${fb1}'}else if(this.dataset.fb==='1'){this.dataset.fb='2';this.src='${fb2}'}">
            </div>
            <div class="d-portrait-cap">
              <b>${esc(c.name)}</b>
              <span class="d-stars r${c.rarity}">${star(c.rarity)}</span>
              <span class="d-portrait-meta">${esc(c.element)} · ${esc(c.path)}</span>
            </div>
          </div>`;
        const cls = pModal.querySelector('#d-portrait-close');
        if (cls) cls.onclick = closePortraitModal;
        pModal.onclick = (e) => {
          if (e.target === pModal || e.target.classList.contains('d-portrait-stage')) closePortraitModal();
        };
        if (onEscPortrait) document.removeEventListener('keydown', onEscPortrait);
        onEscPortrait = (e) => { if (e.key === 'Escape') closePortraitModal(); };
        document.addEventListener('keydown', onEscPortrait);
      }
      if (artBtn) artBtn.addEventListener('click', openPortraitModal);

      let traceMounted = false;
      function mountDetailTrace() {
        if (traceMounted) return;
        traceMounted = true;
        const stage = detail.querySelector('#d-trace-stage');
        if (!stage) return;
        if (window.SRTraceView && typeof window.SRTraceView.render === 'function') {
          window.SRTraceView.render(c.id, {
            D, chars, items, fmt, esc, iconUrl,
            embed: true,
            uid: 'detail-tr',
            container: stage,
            defaultPreset: 'full',
          });
        } else {
          stage.innerHTML = '<p class="hint">行迹图模块未加载</p>';
        }
      }

      detail.querySelectorAll('.d-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const target = btn.dataset.dtab;
          const apply = () => {
            detail.querySelectorAll('.d-tab-btn').forEach(b => b.classList.toggle('on', b === btn));
            detail.querySelectorAll('.d-tab-panel').forEach(p => { p.hidden = p.dataset.dpanel !== target; });
          };
          if (window.SRAnim && window.SRAnim.smoothSize) window.SRAnim.smoothSize(detail, apply);
          else apply();
          if (target === 'trace') mountDetailTrace();
          if (target === 'cones' && window.SRAnim && window.SRAnim.stagger) {
            window.SRAnim.stagger(detail.querySelector('[data-dpanel="cones"]'), '.dlc-card', 14, 220);
          }
        });
      });

      detail.querySelectorAll('[data-mmode]').forEach(btn => {
        btn.addEventListener('click', () => {
          const mode = btn.dataset.mmode;
          const matsMain = detail.querySelector('.d-mats-main');
          const apply = () => {
            detail.querySelectorAll('[data-mmode]').forEach(b => b.classList.toggle('on', b === btn));
            detail.querySelectorAll('[data-mview]').forEach(v => { v.hidden = v.dataset.mview !== mode; });
          };
          if (window.SRAnim && window.SRAnim.smoothSize && matsMain) window.SRAnim.smoothSize(matsMain, apply);
          else apply();
          if (window.SRAnim && window.SRAnim.stagger) {
            window.SRAnim.stagger(detail.querySelector(`[data-mview="${mode}"]`), '.mat', 14, 200);
          }
        });
      });

      if (window.SRAnim && window.SRAnim.stagger) {
        window.SRAnim.stagger(detail.querySelector('[data-mview="merged"]'), '.mat', 14, 200);
      }

      detail.querySelectorAll('.dlc-card').forEach(btn => {
        btn.addEventListener('click', () => {
          const lc = cones.find(x => x.id === btn.dataset.lcid);
          if (lc && typeof openLcModal === 'function') openLcModal(lc, 0);
        });
      });

      window.scrollTo({ top: 0, behavior: 'instant' });
    }

    return { render };
  }

  window.SRDetailView = { create };
})();
