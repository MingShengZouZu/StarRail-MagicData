(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const cleanups = new WeakMap();
  const TRACE_PRESETS = [
    { id: 'none', label: '不计行迹', tip: '全部重置为初始等级' },
    { id: 'starter', label: '开荒 1/6/6/6', tip: '普攻 1 · 技能 6 · 额外能力全开' },
    { id: 'common', label: '常用 1/8/8/8', tip: '普攻 1 · 技能 8 · 额外能力与属性全开' },
    { id: 'advanced', label: '进阶 1/10/10/10', tip: '普攻 1 · 技能 10 · 额外能力与属性全开' },
    { id: 'full', label: '全满', tip: '所有技能、额外能力与属性节点全满' },
  ];

  function svgEl(tag, attrs = {}, parent) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  }

  function ensureTrace() {
    if (window.SR_TRACE) return Promise.resolve(window.SR_TRACE);
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'trace-data.js';
      s.onload = () => resolve(window.SR_TRACE || {});
      s.onerror = () => reject(new Error('无法加载 trace-data.js'));
      document.head.appendChild(s);
    });
  }

  function traceSlots(nodes, cid, pathId) {
    const layout = window.SR_TRACE_LAYOUT || {};
    const pt = pathId && (layout.paths || {})[pathId];
    const pc = (layout.perChar || {})[cid];
    const slots = new Map();
    const apply = (map) => {
      if (!map) return;
      for (const n of nodes) {
        const xy = map[n.anchor];
        if (Array.isArray(xy) && xy.length === 2) slots.set(n.id, { x: xy[0], y: xy[1] });
      }
    };
    apply(pt && pt.anchors);
    apply(pc && (pc.anchors || pc));
    let gi = 0;
    for (const n of nodes) {
      if (!slots.has(n.id)) {
        slots.set(n.id, { x: 160 + (gi % 5) * 180, y: 120 + Math.floor(gi / 5) * 120 });
        gi++;
      }
    }
    return slots;
  }

  function traceLevelEntry(node, level) {
    const lvs = node.levels || [];
    return lvs[level - 1] || {};
  }

  function isFreeLevel1(node) {
    const lv1 = traceLevelEntry(node, 1);
    return !lv1.c && Object.keys(lv1.m || {}).length === 0;
  }

  function traceReqText(lv) {
    if (!lv) return '';
    const parts = [];
    if (lv.p) parts.push(`晋阶${lv.p}`);
    if (lv.l) parts.push(`等级${lv.l}`);
    return parts.join(' · ');
  }

  function fmtDesc(node, level) {
    const d = node.desc || '';
    if (!d) return '';
    const params = node.params || [];
    const p = params[Math.max(0, Math.min(params.length - 1, level - 1))] || [];
    return d.replace(/#(\d+)\[(i|f\d+)\](%)?/g, (m0, n, fmtKind, sign) => {
      const v = p[Number(n) - 1];
      if (v == null) return m0;
      const val = sign ? v * 100 : v;
      let s;
      if (fmtKind === 'i') {
        s = String(Math.round(val * 100) / 100);
      } else {
        const dec = Number(fmtKind.slice(1)) || 1;
        s = val.toFixed(dec);
      }
      return sign ? s + '%' : s;
    });
  }

  function traceEdges(nodes, slots, cid, pathId) {
    const byAnchor = new Map(nodes.map((n) => [n.anchor, n.id]));
    const edges = [];
    const seen = new Set();
    const add = (a, b, raw) => {
      if (!a || !b || a === b || !slots.has(a) || !slots.has(b)) return;
      const k = a < b ? a + '|' + b : b + '|' + a;
      if (seen.has(k)) return;
      seen.add(k);
      edges.push({ a, b, raw: raw || null });
    };

    const lay = window.SR_TRACE_LAYOUT || {};
    const pt = pathId && (lay.paths || {})[pathId];
    const pc = (lay.perChar || {})[cid] || {};
    const tplEdges = (pc.manualEdges && pc.manualEdges.length)
      ? pc.manualEdges
      : ((pt && pt.manualEdges && pt.manualEdges.length) ? pt.manualEdges : null);

    if (tplEdges) {
      for (const pair of tplEdges) add(byAnchor.get(pair[0]), byAnchor.get(pair[1]), pair);
      for (const item of (pt && pt.chains) || []) {
        if (!Array.isArray(item) && item.absent && !byAnchor.has(item.absent)) {
          const seq = (item.seq || []).map((a) => byAnchor.get(a)).filter((id) => id && slots.has(id));
          for (let i = 0; i + 1 < seq.length; i++) add(seq[i], seq[i + 1], [seq[i], seq[i + 1], 0, 0]);
        }
      }
      return edges;
    }

    for (const n of nodes) for (const pid of n.pre || []) add(pid, n.id);
    return edges;
  }

  function nodeRadius(n) {
    const isProp = /property/.test(n.icon || '');
    const isAeon = n.anchor === 'Point23';
    const isSkill = n.max > 1 || n.anchor === 'Point05' || n.anchor === 'Point21';
    const isAbility = !isProp && !isAeon && !isSkill;
    return { isProp, isAeon, isSkill, isAbility, r: isAeon ? 42 : (isSkill ? 40 : (isAbility ? 38 : 27)) };
  }

  function buildEdgeCache(nodes, slots, cid, pathId, layCenter) {
    const cx = layCenter[0], cy = layCenter[1];
    return traceEdges(nodes, slots, cid, pathId).map((e) => {
      const p = slots.get(e.a), q = slots.get(e.b);
      if (!p || !q) return null;
      const rA = Math.hypot(p.x - cx, p.y - cy) || 1;
      const rB = Math.hypot(q.x - cx, q.y - cy) || 1;
      const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
      const vx = mx - cx, vy = my - cy;
      const vlen = Math.hypot(vx, vy) || 1;
      const rMid = ((rA + rB) / 2) * 1.04;
      let qx = cx + (vx / vlen) * rMid;
      let qy = cy + (vy / vlen) * rMid;
      const chord = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const off = Math.hypot(qx - mx, qy - my);
      const cap = chord * 0.32;
      if (off > cap) {
        const k = cap / off;
        qx = mx + (qx - mx) * k;
        qy = my + (qy - my) * k;
      }
      if (Array.isArray(e.raw) && e.raw.length >= 4) {
        qx = mx + (e.raw[2] || 0);
        qy = my + (e.raw[3] || 0);
      }
      return { a: e.a, b: e.b, d: `M ${p.x} ${p.y} Q ${qx.toFixed(1)} ${qy.toFixed(1)} ${q.x} ${q.y}` };
    }).filter(Boolean);
  }

  /* ---------- SVG 静态背景与滤镜 ---------- */
  function paintTraceBg(svg, { W, H, cx, cy, R, pathIcon, iconUrl }) {
    svgEl('image', {
      x: 0, y: 0, width: W, height: H,
      href: 'assets/bg/starfield.png',
      preserveAspectRatio: 'xMidYMid slice',
      class: 'tr-bgimg',
    }, svg);
    const defs = svgEl('defs', {}, svg);
    const wcy = cy + 62;
    const glowOuterR = Math.round(R * 1.25);
    const glowCoreR = Math.round(R * 0.65);

    const cGlow = svgEl('radialGradient', {
      id: 'tr-center-glow', gradientUnits: 'userSpaceOnUse', cx, cy: wcy, r: glowOuterR,
    }, defs);
    svgEl('stop', { offset: '0%', 'stop-color': '#78b8ff', 'stop-opacity': '0.42' }, cGlow);
    svgEl('stop', { offset: '42%', 'stop-color': '#4284df', 'stop-opacity': '0.26' }, cGlow);
    svgEl('stop', { offset: '76%', 'stop-color': '#1f4b91', 'stop-opacity': '0.09' }, cGlow);
    svgEl('stop', { offset: '100%', 'stop-color': '#0b1830', 'stop-opacity': '0' }, cGlow);

    const coreGlow = svgEl('radialGradient', {
      id: 'tr-core-glow', gradientUnits: 'userSpaceOnUse', cx, cy: wcy, r: glowCoreR,
    }, defs);
    svgEl('stop', { offset: '0%', 'stop-color': '#b0dbff', 'stop-opacity': '0.30' }, coreGlow);
    svgEl('stop', { offset: '58%', 'stop-color': '#5c9df0', 'stop-opacity': '0.11' }, coreGlow);
    svgEl('stop', { offset: '100%', 'stop-color': '#4d8ee6', 'stop-opacity': '0' }, coreGlow);

    const spokeGrad = svgEl('radialGradient', {
      id: 'tr-spoke-grad', gradientUnits: 'userSpaceOnUse', cx, cy: wcy, r: Math.round(R * 0.70),
    }, defs);
    svgEl('stop', { offset: '16%', 'stop-color': '#a8ceff', 'stop-opacity': '0.01' }, spokeGrad);
    svgEl('stop', { offset: '52%', 'stop-color': '#9bc4f7', 'stop-opacity': '0.032' }, spokeGrad);
    svgEl('stop', { offset: '100%', 'stop-color': '#8eb8ef', 'stop-opacity': '0.028' }, spokeGrad);

    const vig = svgEl('radialGradient', { id: 'tr-vig', cx: '50%', cy: '50%', r: '74%' }, defs);
    svgEl('stop', { offset: '55%', 'stop-color': '#050812', 'stop-opacity': '0' }, vig);
    svgEl('stop', { offset: '100%', 'stop-color': '#050812', 'stop-opacity': '0.52' }, vig);

    const colorFilters = [
      ['tr-emblem-tint', '0 0 0 0 0.43  0 0 0 0 0.63  0 0 0 0 0.85  0 0 0 1 0'],
      ['tr-dark-icon', '0 0 0 0 0.08  0 0 0 0 0.11  0 0 0 0 0.18  0 0 0 1 0'],
      ['tr-ability-icon', '-0.88 0 0 0 0.96  0 -0.86 0 0 0.97  0 0 -0.80 0 0.99  0 0 0 1 0'],
      ['tr-ability-locked-icon', '-0.46 0 0 0 0.72  0 -0.46 0 0 0.72  0 0 -0.46 0 0.74  0 0 0 1 0'],
      ['tr-elation-icon', '0.96 0 0 0 0  0 0.66 0 0 0  0 0 0.58 0 0  0 0 0 1 0'],
    ];
    for (const [id, values] of colorFilters) {
      const f = svgEl('filter', { id, 'color-interpolation-filters': 'sRGB' }, defs);
      svgEl('feColorMatrix', { type: 'matrix', values }, f);
    }

    const fBlue = svgEl('filter', { id: 'tr-blueglow', x: '-40%', y: '-40%', width: '180%', height: '180%' }, defs);
    svgEl('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '7', result: 'blur' }, fBlue);
    const fmB = svgEl('feMerge', {}, fBlue);
    svgEl('feMergeNode', { in: 'blur' }, fmB);
    svgEl('feMergeNode', { in: 'SourceGraphic' }, fmB);

    const fGold = svgEl('filter', { id: 'tr-goldglow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    svgEl('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '5.5', result: 'blur1' }, fGold);
    svgEl('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '2.2', result: 'blur2' }, fGold);
    const fmG = svgEl('feMerge', {}, fGold);
    svgEl('feMergeNode', { in: 'blur1' }, fmG);
    svgEl('feMergeNode', { in: 'blur2' }, fmG);
    svgEl('feMergeNode', { in: 'SourceGraphic' }, fmG);

    svgEl('circle', { cx, cy: wcy, r: glowOuterR, fill: 'url(#tr-center-glow)' }, svg);
    svgEl('circle', { cx, cy: wcy, r: glowCoreR, fill: 'url(#tr-core-glow)' }, svg);
    const outerRingInnerR = R + 45;
    const outerRingOuterR = outerRingInnerR + 30;
    svgEl('circle', { cx, cy: wcy, r: outerRingOuterR, class: 'tr-ring outer' }, svg);
    svgEl('circle', { cx, cy: wcy, r: outerRingInnerR, class: 'tr-ring faint' }, svg);

    const wheelG = svgEl('g', { class: 'tr-wheel' }, svg);
    const spokeR1 = Math.round(R * 0.14);
    const spokeR2 = Math.round(R * 0.70);
    const spokeCount = 72;
    for (let i = 0; i < spokeCount; i++) {
      const ang = (i * Math.PI * 2) / spokeCount;
      const cos = Math.cos(ang), sin = Math.sin(ang);
      svgEl('line', {
        x1: +(cx + cos * spokeR1).toFixed(1),
        y1: +(wcy + sin * spokeR1).toFixed(1),
        x2: +(cx + cos * spokeR2).toFixed(1),
        y2: +(wcy + sin * spokeR2).toFixed(1),
        stroke: 'url(#tr-spoke-grad)',
        class: 'tr-spoke',
      }, wheelG);
    }
    svgEl('circle', { cx, cy: wcy, r: Math.round(R * 0.71), class: 'tr-wheel-rim' }, wheelG);

    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const dx = cx + side * (outerRingOuterR + 14 + i * 14);
        svgEl('circle', { cx: dx, cy: wcy - 8, r: 2.2, class: 'tr-dot' }, svg);
        svgEl('circle', { cx: dx, cy: wcy + 8, r: 2.2, class: 'tr-dot' }, svg);
      }
    }

    if (pathIcon) {
      const size = Math.round(R * 1.76);
      svgEl('image', {
        x: cx - size / 2, y: cy - size / 2 + 62, width: size, height: size,
        href: iconUrl(pathIcon), class: 'tr-emblem',
        filter: 'url(#tr-emblem-tint)',
        preserveAspectRatio: 'xMidYMid meet',
      }, svg);
    }
    svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: 'url(#tr-vig)' }, svg);
    return defs;
  }

  /* ---------- SVG 节点绘制 ---------- */
  function paintSelArrow(ax, tipY, parent) {
    const wrap = svgEl('g', { class: 'tr-sel-arrow', transform: `translate(${ax}, ${tipY})` }, parent);
    const bob = svgEl('g', { class: 'tr-sel-arrow-bob' }, wrap);
    svgEl('path', {
      d: 'M 0,0 L -12.5,-20.5 L -4.8,-20.5 L 0,-12 L 4.8,-20.5 L 12.5,-20.5 Z',
      class: 'tr-sel-arrow-shape',
    }, bob);
    svgEl('path', {
      d: 'M 0,-12.5 L -5.8,-22 L 0,-31.5 L 5.8,-22 Z',
      class: 'tr-sel-arrow-shape',
    }, bob);
  }

  function paintAeonNode(g, n, a, r, clipId, isSel, iconUrl) {
    const rOut = r + 10;
    const ptOut = (deg) => [
      a.x + rOut * Math.cos(deg * Math.PI / 180),
      a.y + rOut * Math.sin(deg * Math.PI / 180),
    ];
    const [tl0x, tl0y] = ptOut(-100);
    const [tl1x, tl1y] = ptOut(-170);
    const dyTop = Math.sqrt(Math.max(0, r * r - (tl0x - a.x) * (tl0x - a.x)));
    svgEl('path', {
      d: `M ${tl0x.toFixed(1)} ${(a.y - dyTop + 1).toFixed(1)} L ${tl0x.toFixed(1)} ${tl0y.toFixed(1)} A ${rOut} ${rOut} 0 0 0 ${tl1x.toFixed(1)} ${tl1y.toFixed(1)}`,
      class: 'tr-aeon-arc',
    }, g);
    const [tr0x, tr0y] = ptOut(-80);
    const [tr1x, tr1y] = ptOut(-10);
    svgEl('path', {
      d: `M ${tr0x.toFixed(1)} ${(a.y - dyTop + 1).toFixed(1)} L ${tr0x.toFixed(1)} ${tr0y.toFixed(1)} A ${rOut} ${rOut} 0 0 1 ${tr1x.toFixed(1)} ${tr1y.toFixed(1)}`,
      class: 'tr-aeon-arc',
    }, g);
    const [br0x, br0y] = ptOut(10);
    const [br1x, br1y] = ptOut(80);
    svgEl('path', {
      d: `M ${br0x.toFixed(1)} ${br0y.toFixed(1)} A ${rOut} ${rOut} 0 0 1 ${br1x.toFixed(1)} ${br1y.toFixed(1)} L ${br1x.toFixed(1)} ${(a.y + dyTop - 1).toFixed(1)}`,
      class: 'tr-aeon-arc',
    }, g);
    const [bl0x, bl0y] = ptOut(128);
    const [bl1x, bl1y] = ptOut(100);
    svgEl('path', {
      d: `M ${bl0x.toFixed(1)} ${bl0y.toFixed(1)} A ${rOut} ${rOut} 0 0 0 ${bl1x.toFixed(1)} ${bl1y.toFixed(1)} L ${bl1x.toFixed(1)} ${(a.y + dyTop - 1).toFixed(1)}`,
      class: 'tr-aeon-arc',
    }, g);
    svgEl('circle', { cx: a.x - rOut, cy: a.y, r: 4.6, class: 'tr-ornament-dot' }, g);
    svgEl('circle', { cx: a.x + rOut, cy: a.y, r: 4.6, class: 'tr-ornament-dot' }, g);
    for (const deg of [168, 158, 148, 138]) {
      const [dx, dy] = ptOut(deg);
      svgEl('circle', { cx: dx.toFixed(1), cy: dy.toFixed(1), r: 2.3, class: 'tr-ornament-dot' }, g);
    }
    svgEl('circle', { cx: a.x, cy: a.y, r, class: 'tr-disc aeon' }, g);
    const rIn = r - 7;
    const ptIn = (deg) => [
      (a.x + rIn * Math.cos(deg * Math.PI / 180)).toFixed(1),
      (a.y + rIn * Math.sin(deg * Math.PI / 180)).toFixed(1),
    ];
    const [a0x, a0y] = ptIn(-104);
    const [a1x, a1y] = ptIn(10);
    svgEl('path', { d: `M ${a0x} ${a0y} A ${rIn} ${rIn} 0 1 0 ${a1x} ${a1y}`, class: 'tr-aeon-inarc' }, g);
    const [af0x, af0y] = ptIn(-76);
    const [af1x, af1y] = ptIn(-62);
    svgEl('path', { d: `M ${af0x} ${af0y} A ${rIn} ${rIn} 0 0 1 ${af1x} ${af1y}`, class: 'tr-aeon-inarc' }, g);
    svgEl('polygon', {
      points: `${a.x - 4.5},${(a.y - rIn - 2).toFixed(1)} ${a.x + 4.5},${(a.y - rIn - 2).toFixed(1)} ${a.x},${(a.y - rIn + 4).toFixed(1)}`,
      class: 'tr-aeon-infill',
    }, g);
    for (const deg of [-48, -34, -20, -6]) {
      const [dx, dy] = ptIn(deg);
      svgEl('circle', { cx: dx, cy: dy, r: 2.2, class: 'tr-aeon-infill' }, g);
    }
    svgEl('image', {
      x: a.x - 30, y: a.y - 30, width: 60, height: 60,
      href: iconUrl(n.icon), 'clip-path': `url(#${clipId})`, class: 'tr-icon',
    }, g);
    if (isSel) {
      svgEl('circle', { cx: a.x, cy: a.y, r: r + 1.5, class: 'tr-sel-goldring', filter: 'url(#tr-goldglow)' }, g);
      paintSelArrow(a.x, a.y - r - 16, g);
    }
  }

  function paintAbilityNode(g, n, a, r, clipId, isUnlocked, isSel, iconUrl) {
    const rOut = r + 10;
    const sx = (a.x + rOut * Math.cos(-95 * Math.PI / 180)).toFixed(1);
    const sy = (a.y + rOut * Math.sin(-95 * Math.PI / 180)).toFixed(1);
    svgEl('path', {
      d: `M ${sx} ${sy} A ${rOut} ${rOut} 0 1 0 ${a.x + rOut} ${a.y} L ${a.x + r - 2} ${a.y}`,
      class: 'tr-ability-arc',
    }, g);
    svgEl('circle', { cx: (a.x + 7.5).toFixed(1), cy: (a.y - 47.4).toFixed(1), r: 4.2, class: 'tr-ornament-dot' }, g);
    svgEl('circle', { cx: a.x, cy: a.y, r, class: 'tr-disc light' }, g);
    const rIn = r - 5.5;
    const ptIn = (deg) => [
      (a.x + rIn * Math.cos(deg * Math.PI / 180)).toFixed(1),
      (a.y + rIn * Math.sin(deg * Math.PI / 180)).toFixed(1),
    ];
    const [m0x, m0y] = ptIn(-104);
    const [m1x, m1y] = ptIn(10);
    svgEl('path', { d: `M ${m0x} ${m0y} A ${rIn} ${rIn} 0 1 0 ${m1x} ${m1y}`, class: 'tr-ability-inarc' }, g);
    const [f0x, f0y] = ptIn(-76);
    const [f1x, f1y] = ptIn(-64);
    svgEl('path', { d: `M ${f0x} ${f0y} A ${rIn} ${rIn} 0 0 1 ${f1x} ${f1y}`, class: 'tr-ability-inarc' }, g);
    svgEl('polygon', {
      points: `${a.x - 4.2},${(a.y - rIn - 1.5).toFixed(1)} ${a.x + 4.2},${(a.y - rIn - 1.5).toFixed(1)} ${a.x},${(a.y - rIn + 4.5).toFixed(1)}`,
      class: 'tr-ability-infill',
    }, g);
    for (const deg of [-50, -35, -20, -5]) {
      const [dx, dy] = ptIn(deg);
      svgEl('circle', { cx: dx, cy: dy, r: 2.0, class: 'tr-ability-infill' }, g);
    }
    svgEl('image', {
      x: a.x - r + 9, y: a.y - r + 9, width: (r - 9) * 2, height: (r - 9) * 2,
      href: iconUrl(n.icon),
      filter: isUnlocked ? 'url(#tr-ability-icon)' : 'url(#tr-ability-locked-icon)',
      'clip-path': `url(#${clipId})`, class: 'tr-icon',
    }, g);
    if (isSel) {
      svgEl('circle', { cx: a.x, cy: a.y, r: r + 1.5, class: 'tr-sel-goldring', filter: 'url(#tr-goldglow)' }, g);
      paintSelArrow(a.x, a.y - r - 16, g);
    }
  }

  function paintPropNode(g, n, a, r, isMaxed, isSel, iconUrl) {
    svgEl('circle', { cx: a.x, cy: a.y, r, class: 'tr-disc prop' + (isMaxed ? ' maxed' : '') }, g);
    svgEl('image', {
      x: a.x - r + 5, y: a.y - r + 5, width: (r - 5) * 2, height: (r - 5) * 2,
      href: iconUrl(n.icon), filter: 'url(#tr-dark-icon)', class: 'tr-icon',
    }, g);
    if (isSel) {
      svgEl('circle', { cx: a.x, cy: a.y, r: r + 1.5, class: 'tr-sel-goldring prop', filter: 'url(#tr-goldglow)' }, g);
      paintSelArrow(a.x, a.y - r - 10, g);
    }
  }

  function paintSkillNode(g, n, a, r, clipId, cur, base, isMaxed, isSel, iconUrl) {
    const isElationSkill = n.anchor === 'Point22' || n.type === '欢愉技';
    if (!isSel && cur > base && !isMaxed) {
      svgEl('circle', { cx: a.x, cy: a.y, r: r + 7, class: 'tr-halo', filter: 'url(#tr-blueglow)' }, g);
    }
    if (isElationSkill) {
      svgEl('circle', { cx: a.x, cy: a.y, r, class: 'tr-disc elation' + (isMaxed ? ' maxed' : '') }, g);
      svgEl('circle', { cx: a.x, cy: a.y, r: r - 6, class: 'tr-elation-inring' }, g);
      svgEl('circle', { cx: a.x - (r - 6.5), cy: a.y, r: 2.8, class: 'tr-elation-pip' }, g);
      svgEl('circle', { cx: a.x + (r - 6.5), cy: a.y, r: 2.8, class: 'tr-elation-pip' }, g);
      svgEl('image', {
        x: a.x - r + 4, y: a.y - r + 4, width: (r - 4) * 2, height: (r - 4) * 2,
        href: iconUrl(n.icon), filter: 'url(#tr-elation-icon)', 'clip-path': `url(#${clipId})`, class: 'tr-icon',
      }, g);
    } else {
      svgEl('circle', { cx: a.x, cy: a.y, r: r + 2.5, class: 'tr-ringnode skill' }, g);
      svgEl('circle', { cx: a.x, cy: a.y, r, class: 'tr-disc skill' + (isMaxed ? ' maxed' : '') }, g);
      svgEl('image', {
        x: a.x - r + 3, y: a.y - r + 3, width: (r - 3) * 2, height: (r - 3) * 2,
        href: iconUrl(n.icon), 'clip-path': `url(#${clipId})`, class: 'tr-icon',
      }, g);
    }
    if (isSel) {
      svgEl('circle', { cx: a.x, cy: a.y, r: r + 1.8, class: 'tr-sel-goldring', filter: 'url(#tr-goldglow)' }, g);
      paintSelArrow(a.x, a.y - r - 10, g);
    }
    const lvY = a.y + r + 15;
    svgEl('rect', { x: a.x - 28, y: lvY - 11, width: 56, height: 22, rx: 11, class: 'tr-lvbg' }, g);
    svgEl('text', { x: a.x, y: lvY + 4.5, class: 'tr-lv' }, g).textContent = `${cur}/${n.max}`;
    if (n.max > 1) {
      const decG = svgEl('g', {
        class: 'tr-step-btn dec' + (cur <= base ? ' disabled' : ''),
        'data-id': n.id, 'data-act': 'dec',
      }, g);
      svgEl('circle', { cx: a.x - 42, cy: lvY, r: 10.5, class: 'tr-step-bg' }, decG);
      svgEl('path', { d: `M ${a.x - 46.5} ${lvY} H ${a.x - 37.5}`, class: 'tr-step-sym' }, decG);
      const incG = svgEl('g', {
        class: 'tr-step-btn inc' + (cur >= n.max ? ' disabled' : ''),
        'data-id': n.id, 'data-act': 'inc',
      }, g);
      svgEl('circle', { cx: a.x + 42, cy: lvY, r: 10.5, class: 'tr-step-bg' }, incG);
      svgEl('path', { d: `M ${a.x + 37.5} ${lvY} H ${a.x + 46.5} M ${a.x + 42} ${lvY - 4.5} V ${lvY + 4.5}`, class: 'tr-step-sym' }, incG);
    }
  }

  /* ---------- 侧栏面板 HTML 渲染 ---------- */
  function creditIconSrc(items, iconUrl) {
    if (items && items['2'] && items['2'].icon) return iconUrl(items['2'].icon);
    return (window.SRIcons && window.SRIcons.credit) || '';
  }

  function traceCostRows(node, level, { items, fmt, esc, iconUrl }) {
    const lv = traceLevelEntry(node, level);
    const m = lv.m || {};
    const rows = [];
    const cSrc = creditIconSrc(items, iconUrl);
    if (lv.c) rows.push(`<li>${cSrc ? `<img src="${cSrc}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : ''}<span>信用点</span><b>${fmt(lv.c)}</b></li>`);
    for (const [id, count] of Object.entries(m)) {
      const it = items[id] || { name: id, rarity: 1, icon: '', kind: '' };
      rows.push(`<li><img src="${iconUrl(it.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"><span>${esc(it.name)}</span><b>×${fmt(count)}</b></li>`);
    }
    return rows.length ? rows.join('') : '<li><span>本级不需要材料</span></li>';
  }

  function traceTotalRows(node, { items, fmt, esc, iconUrl }) {
    let credits = 0;
    const mats = {};
    for (let lv = 1; lv <= (node.max || 1); lv++) {
      const e = traceLevelEntry(node, lv);
      credits += e.c || 0;
      for (const [id, count] of Object.entries(e.m || {})) mats[id] = (mats[id] || 0) + count;
    }
    const rows = [];
    const cSrc = creditIconSrc(items, iconUrl);
    if (credits) rows.push(`<li>${cSrc ? `<img src="${cSrc}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : ''}<span>信用点</span><b>${fmt(credits)}</b></li>`);
    for (const [id, count] of Object.entries(mats)) {
      const it = items[id] || { name: id, rarity: 1, icon: '', kind: '' };
      rows.push(`<li><img src="${iconUrl(it.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"><span>${esc(it.name)}</span><b>×${fmt(count)}</b></li>`);
    }
    return rows.join('');
  }

  function traceLevelBreakdown(node, cur, { items, fmt, esc, iconUrl }) {
    const rows = [];
    const cSrc = creditIconSrc(items, iconUrl);
    for (let lv = 2; lv <= (node.max || 1); lv++) {
      const e = traceLevelEntry(node, lv);
      const req = traceReqText(e);
      const pills = [];
      if (e.c) pills.push(`<span class="tr-mpill gold">${cSrc ? `<img src="${cSrc}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : ''}信用点 <b>${fmt(e.c)}</b></span>`);
      for (const [id, count] of Object.entries(e.m || {})) {
        const it = items[id] || { name: id, icon: '' };
        pills.push(`<span class="tr-mpill"><img src="${iconUrl(it.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">${esc(it.name)}<b>×${fmt(count)}</b></span>`);
      }
      rows.push(`<div class="tr-lvrow${lv <= cur ? ' done' : ''}">
        <div class="tr-lvhead"><b>Lv.${lv - 1}→${lv}</b>${req ? `<span class="tr-req">${esc(req)}</span>` : ''}</div>
        <div class="tr-mpills">${pills.join('') || '<span class="hint">无需材料</span>'}</div>
      </div>`);
    }
    return rows.join('');
  }

  function renderNodeInfoHtml(n, cur, missingPre, ctx) {
    const { esc } = ctx;
    const next = Math.min(n.max, cur + 1);
    const desc = fmtDesc(n, cur || 1) || '暂无描述';
    const typeBadge = n.type ? `<span class="tr-typebadge">${esc(n.type)}</span>` : '';
    const lvBadge = n.max > 1
      ? `Lv.${cur}/${n.max}`
      : (isFreeLevel1(n) ? '初始已解锁' : (cur >= 1 ? '已解锁' : '未解锁'));

    const lockedByPre = cur < 1 && missingPre.length > 0;
    let ctrlHtml = '';
    if (n.max > 1) {
      ctrlHtml = `<div class="tr-lvctrl">
        <button type="button" class="tr-lvbtn" data-act="max"${cur >= n.max ? ' disabled' : ''}>满级</button>
      </div>`;
    } else if (!isFreeLevel1(n)) {
      ctrlHtml = `<div class="tr-lvctrl">
        <button type="button" class="tr-lvbtn" data-act="toggle"${lockedByPre ? ' disabled title="需先点亮前置节点"' : ''}>${cur >= 1 ? '取消解锁' : '标记解锁'}</button>
      </div>`;
    }
    const preWarnHtml = lockedByPre
      ? `<div class="tr-pre-warn">需先点亮前置节点：${missingPre.map((p) => esc(p.name)).join('、')}</div>`
      : '';

    let matHtml = '';
    if (n.max <= 1) {
      if (isFreeLevel1(n)) {
        matHtml = '<div class="hint">初始已解锁，无需消耗材料</div>';
      } else {
        const req = traceReqText(traceLevelEntry(n, 1));
        matHtml = `<div class="tr-sec-head">解锁所需材料${req ? ` <span class="tr-req">${esc(req)}</span>` : ''}</div>
          <ul class="cost">${traceCostRows(n, 1, ctx)}</ul>`;
      }
    } else {
      const nextReq = cur < n.max ? traceReqText(traceLevelEntry(n, next)) : '';
      const nextBlock = cur < n.max
        ? `<div class="tr-sec-head">下一级 Lv.${next} 需要${nextReq ? ` <span class="tr-req">${esc(nextReq)}</span>` : ''}</div>
           <ul class="cost">${traceCostRows(n, next, ctx)}</ul>`
        : `<div class="hint">已满级（Lv.${n.max}）</div>`;
      const totalRows = traceTotalRows(n, ctx);
      const breakdown = traceLevelBreakdown(n, cur, ctx);
      matHtml = `${nextBlock}
        ${totalRows ? `<div class="tr-sec-head">满级累计材料（Lv.1→${n.max}）</div><ul class="cost">${totalRows}</ul>` : ''}
        ${breakdown ? `<div class="tr-sec-head">逐级升级材料明细</div><div class="tr-lvlist">${breakdown}</div>` : ''}`;
    }

    return `<div class="tr-headrow">
        <div class="tr-title">${typeBadge}${esc(n.name)} <span class="hint">${lvBadge}</span></div>
        ${ctrlHtml}
      </div>
      ${preWarnHtml}
      <div class="desc">${esc(desc)}</div>
      ${matHtml}`;
  }

  /* ---------- 主视图入口 ---------- */
  function render(cid, ctx) {
    const { D, chars, items, fmt, esc, iconUrl, embed, defaultPreset, onChange, backLabel, onBack } = ctx;
    const host = ctx.container || ctx.traceView;
    if (!host) return;
    const prevCleanup = cleanups.get(host);
    if (prevCleanup) { prevCleanup(); cleanups.delete(host); }
    const renderToken = Symbol('tr');
    host._traceRenderToken = renderToken;

    ensureTrace().then((all) => {
      if (host._traceRenderToken !== renderToken) return;
      const curCleanup = cleanups.get(host);
      if (curCleanup) { curCleanup(); cleanups.delete(host); }
      const t = all[cid];
      if (!t) {
        host.innerHTML = '<p class="hint">没有这个角色的行迹数据。</p>';
        if (onChange) onChange({ cid, credits: 0, mats: {}, preset: 'none', activeCount: 0, totalCount: 0 });
        return;
      }
      const c = chars.find((x) => x.id === cid) || { name: t.name, path: '', element: '' };
      const hasBuff = !!(t.hasBuff && Array.isArray(t.baseNodes) && t.baseNodes.length);
      let useBuff = hasBuff;
      let nodes = useBuff ? (t.nodes || []) : (t.baseNodes || t.nodes || []);
      const pathId = c.pathId || '';
      let slots = traceSlots(nodes, cid, pathId);
      const pathTpl = ((window.SR_TRACE_LAYOUT || {}).paths || {})[pathId] || null;
      const layCanvas = pathTpl && pathTpl.canvas;
      const maxY = layCanvas ? layCanvas[1] : Math.max(400, ...Array.from(slots.values(), (s) => s.y)) + 70;
      const maxX = layCanvas ? layCanvas[0] : Math.max(900, ...Array.from(slots.values(), (s) => s.x)) + 60;
      const key = 'sr.trace.' + cid;
      let rawStored = null;
      if (!embed) {
        try { rawStored = localStorage.getItem(key); } catch (e) { rawStored = null; }
      }
      let state = {};
      try { state = JSON.parse(rawStored || '{}') || {}; } catch (e) { state = {}; }
      const uid = ctx.uid || (embed ? 'calc-tr' : 'page-tr');

      const modeToggleHtml = hasBuff
        ? `<div class="tr-mode-toggle" role="group" aria-label="加强版本切换">
            <button type="button" class="tr-mode-btn on" data-mode="buff">加强后</button>
            <button type="button" class="tr-mode-btn" data-mode="base">加强前</button>
          </div>`
        : '';

      const presetsHtml = `<div class="tr-presets" role="group" aria-label="常用行迹档位">
        <span class="tr-presets-lbl">常用档位</span>
        ${TRACE_PRESETS.map((p) => `<button type="button" class="chip tr-preset-btn" data-preset="${p.id}" title="${esc(p.tip)}">${esc(p.label)}</button>`).join('')}
      </div>`;

      if (embed) {
        host.innerHTML = `
          <div class="tr-embed-bar">
            ${presetsHtml}
            <div class="tr-embed-acts">
              ${modeToggleHtml}
              <a class="chip tr-full-link" href="#/trace/c/${cid}">独立全屏查看 ↗</a>
            </div>
          </div>
          <div class="tracewrap tr-embed-wrap">
            <div class="tracecanvas"><svg class="tr-svg"></svg></div>
            <aside class="traceaside">
              <div class="panel"><h3 class="tr-who">${esc(c.name)} · 行迹节点</h3><div class="tr-info hint">点击节点查看详情与升级材料；双击额外能力或小属性节点可快速点亮/取消。</div></div>
              <div class="panel"><h3>已点行迹汇总</h3><div class="tr-sum hint">—</div></div>
            </aside>
          </div>`;
      } else {
        const bText = backLabel || ('返回 ' + c.name);
        host.innerHTML = `
          <div class="tracehead">
            <button type="button" class="back tr-back-btn"><i aria-hidden="true">←</i><span>${esc(bText)}</span></button>
            <div class="traceacts">
              ${modeToggleHtml}
              <a class="btn small ghost-btn d-to-calc" href="#/calc/c/${cid}">⚡ 按当前等级算材料</a>
            </div>
          </div>
          <div class="tr-presets-bar">${presetsHtml}</div>
          <div class="tracewrap">
            <div class="tracecanvas"><svg id="trace-graph" class="tr-svg"></svg></div>
            <aside class="traceaside">
              <div class="panel"><h3 id="tr-who" class="tr-who">${esc(c.name)}</h3><div id="tr-info" class="tr-info hint">点击节点查看详情与升级材料；双击额外能力或小属性节点可快速点亮/取消。</div></div>
              <div class="panel"><h3>已点汇总</h3><div id="tr-sum" class="tr-sum hint">—</div></div>
            </aside>
          </div>`;
        const backBtn = host.querySelector('.tr-back-btn');
        if (backBtn) {
          backBtn.addEventListener('click', () => {
            if (typeof onBack === 'function') onBack();
            else location.hash = '#/c/' + cid;
          });
        }
      }

      const svg = host.querySelector('.tr-svg');
      const info = host.querySelector('.tr-info');
      const sum = host.querySelector('.tr-sum');
      svg.setAttribute('viewBox', `0 0 ${maxX} ${maxY}`);

      let selected = null;
      let nodeMap = new Map(nodes.map((n) => [n.id, n]));
      const byId = (id) => nodeMap.get(id);
      const baseLevel = (n) => (isFreeLevel1(n) ? 1 : 0);
      const curLevel = (n) => {
        const b = baseLevel(n);
        if (state[n.id] == null) return b;
        return Math.max(b, Math.min(n.max || 1, Number(state[n.id]) || 0));
      };
      const missingPreNodes = (n) => (n && n.pre ? n.pre : []).map(byId).filter((p) => p && curLevel(p) < 1);
      const canUnlock = (n) => missingPreNodes(n).length === 0;

      function saveState() {
        if (embed) return;
        try { localStorage.setItem(key, JSON.stringify(state)); } catch (e) { /* ignore */ }
      }

      function computePresetState(presetId) {
        const next = {};
        if (presetId === 'none') return next;
        const unlockWithPre = (n) => {
          if (!n) return;
          for (const pid of n.pre || []) unlockWithPre(byId(pid));
          const b = baseLevel(n);
          const lv = n.max > 1 ? Math.max(b, 1) : 1;
          if (lv > b) next[n.id] = lv;
        };
        for (const n of nodes) {
          const b = baseLevel(n);
          if (presetId === 'full') {
            if (n.max > b) next[n.id] = n.max;
            continue;
          }
          const tp = n.type || '';
          const isBasic = tp === '普攻' || n.anchor === 'Point01';
          const isAbility = tp === '额外能力' || ['Point06', 'Point07', 'Point08'].includes(n.anchor);
          const isProp = tp === '属性加成' || /property/.test(n.icon || '');
          const isSkill = n.max > 1 && !isBasic;
          if (presetId === 'starter') {
            if (isSkill) {
              const target = n.max <= 6 ? Math.min(n.max, 4) : Math.min(n.max, 6);
              if (target > b) next[n.id] = target;
            } else if (isAbility) {
              unlockWithPre(n);
            }
          } else if (presetId === 'common') {
            if (isSkill) {
              const target = n.max <= 6 ? Math.min(n.max, 5) : Math.min(n.max, 8);
              if (target > b) next[n.id] = target;
            } else if (isAbility || isProp) {
              unlockWithPre(n);
            }
          } else if (presetId === 'advanced') {
            if (isSkill) {
              if (n.max > b) next[n.id] = n.max;
            } else if (isAbility || isProp) {
              unlockWithPre(n);
            }
          }
        }
        return next;
      }

      function detectPreset() {
        for (const p of TRACE_PRESETS) {
          const target = computePresetState(p.id);
          let match = true;
          for (const n of nodes) {
            const b = baseLevel(n);
            const cur = curLevel(n);
            const want = target[n.id] != null ? target[n.id] : b;
            if (cur !== want) { match = false; break; }
          }
          if (match) return p.id;
        }
        return 'custom';
      }

      function applyPreset(presetId, persist = true) {
        state = computePresetState(presetId);
        if (persist) saveState();
      }

      if (embed && rawStored === null && defaultPreset && defaultPreset !== 'none') {
        applyPreset(defaultPreset, false);
      }

      function cascadeLock(rootId) {
        const queue = [rootId];
        const visited = new Set(queue);
        while (queue.length) {
          const pid = queue.shift();
          for (const child of nodes) {
            if (!visited.has(child.id) && (child.pre || []).includes(pid)) {
              visited.add(child.id);
              if (curLevel(child) > baseLevel(child)) delete state[child.id];
              queue.push(child.id);
            }
          }
        }
      }

      function setNodeLevel(n, lv) {
        const b = baseLevel(n);
        const clamped = Math.max(b, Math.min(n.max || 1, lv));
        if (clamped > b && !canUnlock(n)) return false;
        if (clamped === b) {
          delete state[n.id];
          cascadeLock(n.id);
        } else {
          state[n.id] = clamped;
        }
        saveState();
        return true;
      }

      const layCenter = (pathTpl && pathTpl.center) || [maxX > 1000 ? 580 : maxX / 2, maxY > 1000 ? 504 : maxY / 2];
      const layRingR = (pathTpl && pathTpl.ringRadius) || Math.min(maxX, maxY) * 0.42;
      const stageShiftX = Math.round(maxX / 2 - layCenter[0]);
      const stageShiftY = Math.round(maxY / 2 - (layCenter[1] + 62));
      const fgOffsetX = stageShiftX;
      const fgOffsetY = ((pathTpl && Number(pathTpl.offsetY)) || 0) + stageShiftY;

      const pathObj = D.paths && D.paths[pathId];
      const pathIcon = (pathObj && pathObj.emblem) || c.pathIcon;
      const defs = paintTraceBg(svg, {
        W: maxX, H: maxY,
        cx: layCenter[0] + stageShiftX,
        cy: layCenter[1] + stageShiftY,
        R: layRingR, pathIcon, iconUrl,
      });
      const clipGroup = svgEl('g', {}, defs);
      const fg = svgEl('g', (fgOffsetX || fgOffsetY)
        ? { class: 'tr-fg', transform: `translate(${fgOffsetX}, ${fgOffsetY})` }
        : { class: 'tr-fg' }, svg);

      let edgeCache = [];
      function rebuildStaticGraph() {
        nodeMap = new Map(nodes.map((n) => [n.id, n]));
        clipGroup.innerHTML = '';
        for (const n of nodes) {
          const a = slots.get(n.id);
          if (!a) continue;
          const { isAeon, isAbility, r } = nodeRadius(n);
          const cp = svgEl('clipPath', { id: uid + '-clip-' + n.id }, clipGroup);
          svgEl('circle', { cx: a.x, cy: a.y, r: isAeon ? r - 10 : (isAbility ? r - 8 : r - 3) }, cp);
        }
        edgeCache = buildEdgeCache(nodes, slots, cid, pathId, layCenter);
      }
      rebuildStaticGraph();

      function syncPresetButtons() {
        const curP = detectPreset();
        host.querySelectorAll('.tr-preset-btn').forEach((b) => {
          b.classList.toggle('on', b.dataset.preset === curP);
        });
        return curP;
      }

      function paintSum(notify = true) {
        let credits = 0, mats = {}, activeCount = 0;
        for (const n of nodes) {
          const cur = curLevel(n);
          if (cur > baseLevel(n)) activeCount++;
          for (let i = 1; i <= cur; i++) {
            const lv = traceLevelEntry(n, i);
            credits += lv.c || 0;
            for (const [id, k] of Object.entries(lv.m || {})) mats[id] = (mats[id] || 0) + k;
          }
        }
        const list = Object.entries(mats).map(([id, k]) => {
          const it = items[id] || { name: id };
          const ico = it.icon ? `<img src="${iconUrl(it.icon)}" alt="" loading="lazy" onerror="this.style.display='none'">` : '';
          return `<li>${ico}<span>${esc(it.name)}</span><b>×${fmt(k)}</b></li>`;
        }).join('');
        const cSrc = creditIconSrc(items, iconUrl);
        const credIco = cSrc ? `<img src="${cSrc}" alt="" loading="lazy" onerror="this.style.display='none'">` : '';
        sum.innerHTML = `<div class="tr-sum-cred">${credIco}<span>信用点</span><b class="gold">${fmt(credits)}</b></div>`
          + (list ? `<ul class="cost">${list}</ul>` : '<div class="hint">尚未点亮需要材料的行迹</div>');
        const preset = syncPresetButtons();
        if (notify && onChange) {
          onChange({ cid, credits, mats, preset, activeCount, totalCount: nodes.length });
        }
      }

      function paint(notify = true) {
        fg.innerHTML = '';
        for (const e of edgeCache) {
          const na = byId(e.a), nb = byId(e.b);
          const isEdgeLit = !!(na && nb && (curLevel(na) >= 1 || curLevel(nb) >= 1));
          svgEl('path', { d: e.d, class: 'tr-edge' + (isEdgeLit ? ' lit' : ' locked') }, fg);
        }

        const drawNodes = selected
          ? [...nodes.filter((n) => n.id !== selected), ...nodes.filter((n) => n.id === selected)]
          : nodes;
        for (const n of drawNodes) {
          const a = slots.get(n.id);
          const base = baseLevel(n);
          const cur = curLevel(n);
          const isUnlocked = cur >= 1;
          const { isProp, isAeon, isAbility, r } = nodeRadius(n);
          const isSel = selected === n.id;
          const isMaxed = cur >= n.max && n.max > 0 && (n.max > 1 || !isFreeLevel1(n));
          const g = svgEl('g', {
            class: 'tr-node' + (isUnlocked ? ' unlocked' : ' locked') + (isMaxed ? ' maxed' : '') + (isSel ? ' sel' : '')
              + (isProp ? ' prop' : '') + (isAbility ? ' ability' : '') + (isAeon ? ' aeon' : ''),
            'data-id': n.id,
          }, fg);
          const clipId = uid + '-clip-' + n.id;

          if (isAeon) paintAeonNode(g, n, a, r, clipId, isSel, iconUrl);
          else if (isAbility) paintAbilityNode(g, n, a, r, clipId, isUnlocked, isSel, iconUrl);
          else if (isProp) paintPropNode(g, n, a, r, isMaxed, isSel, iconUrl);
          else paintSkillNode(g, n, a, r, clipId, cur, base, isMaxed, isSel, iconUrl);

          svgEl('title', {}, g).textContent = `${n.type ? n.type + ' · ' : ''}${n.name}${n.max > 1 || n.anchor === 'Point05' ? ' ' + cur + '/' + n.max : ''}`;
        }
        paintSum(notify);
      }

      function showInfo(n) {
        info.innerHTML = renderNodeInfoHtml(n, curLevel(n), missingPreNodes(n), ctx);
      }

      function clearSelection() {
        selected = null;
        info.innerHTML = '<div class="tr-title">点节点查看详情</div><div class="desc">点左侧/环上的节点，查看技能描述与这一级的花费。</div>';
      }

      info.addEventListener('click', (ev) => {
        const btn = ev.target.closest('.tr-lvbtn');
        if (!btn || !selected) return;
        const n = byId(selected);
        if (!n) return;
        const act = btn.getAttribute('data-act');
        if (act === 'max') setNodeLevel(n, n.max);
        else if (act === 'toggle') setNodeLevel(n, curLevel(n) >= 1 ? 0 : 1);
        paint();
        showInfo(n);
      });

      const presetWrap = host.querySelector('.tr-presets');
      if (presetWrap) {
        presetWrap.addEventListener('click', (ev) => {
          const btn = ev.target.closest('.tr-preset-btn');
          if (!btn) return;
          applyPreset(btn.dataset.preset, true);
          paint();
          if (selected) {
            const curNode = byId(selected);
            if (curNode) showInfo(curNode);
          }
        });
      }

      const onViewClick = (ev) => {
        if (!ev.target.isConnected) return;
        if (ev.target.closest('svg') || ev.target.closest('.traceacts') || ev.target.closest('.tr-info') || ev.target.closest('.tr-presets') || ev.target.closest('.tr-embed-bar')) return;
        if (selected) { clearSelection(); paint(false); }
      };
      host.addEventListener('click', onViewClick);

      let lastClickId = null, lastClickAt = 0;
      let lastToggleId = null, lastToggleAt = 0;
      function toggleUnlockNode(n) {
        if (!n || n.max > 1 || isFreeLevel1(n)) return false;
        const nextLv = curLevel(n) >= 1 ? 0 : 1;
        if (nextLv >= 1 && !canUnlock(n)) return false;
        setNodeLevel(n, nextLv);
        lastToggleId = n.id;
        lastToggleAt = Date.now();
        return true;
      }

      svg.addEventListener('click', (ev) => {
        const stepBtn = ev.target.closest('.tr-step-btn');
        if (stepBtn) {
          if (stepBtn.classList.contains('disabled')) return;
          const id = stepBtn.getAttribute('data-id');
          const act = stepBtn.getAttribute('data-act');
          const n = byId(id);
          if (!n) return;
          const cur = curLevel(n);
          setNodeLevel(n, act === 'dec' ? cur - 1 : cur + 1);
          selected = id;
          lastClickId = null;
          showInfo(n);
          paint();
          return;
        }
        const g = ev.target.closest('.tr-node');
        if (!g) {
          lastClickId = null;
          clearSelection();
          paint(false);
          return;
        }
        const id = g.getAttribute('data-id');
        const n = byId(id);
        const now = Date.now();
        selected = id;
        let changed = false;
        if (id === lastClickId && (now - lastClickAt) < 380 && toggleUnlockNode(n)) {
          lastClickId = null;
          lastClickAt = 0;
          changed = true;
        } else {
          lastClickId = id;
          lastClickAt = now;
        }
        showInfo(n);
        paint(changed);
      });

      svg.addEventListener('dblclick', (ev) => {
        if (ev.target.closest('.tr-step-btn')) return;
        const g = ev.target.closest('.tr-node');
        if (!g) return;
        const id = g.getAttribute('data-id');
        const n = byId(id);
        if (id === lastToggleId && Date.now() - lastToggleAt < 380) return;
        if (!toggleUnlockNode(n)) return;
        selected = id;
        paint();
        showInfo(n);
      });

      const onKeydown = (ev) => {
        if (host.hidden) return;
        if (ev.key === 'Escape' && selected) {
          clearSelection();
          if (host.querySelector('.tr-node')) paint(false);
        }
      };
      window.addEventListener('keydown', onKeydown);
      cleanups.set(host, () => {
        host.removeEventListener('click', onViewClick);
        window.removeEventListener('keydown', onKeydown);
      });

      const modeWrap = host.querySelector('.tr-mode-toggle');
      if (modeWrap) {
        modeWrap.addEventListener('click', (ev) => {
          const btn = ev.target.closest('.tr-mode-btn');
          if (!btn) return;
          const nextBuff = btn.dataset.mode === 'buff';
          if (nextBuff === useBuff) return;
          useBuff = nextBuff;
          nodes = useBuff ? (t.nodes || []) : (t.baseNodes || t.nodes || []);
          slots = traceSlots(nodes, cid, pathId);
          rebuildStaticGraph();
          modeWrap.querySelectorAll('.tr-mode-btn').forEach((b) => b.classList.toggle('on', b === btn));
          paint();
          if (selected) {
            const curNode = byId(selected);
            if (curNode) showInfo(curNode);
            else clearSelection();
          }
        });
      }
      paint(true);
    }).catch((e) => {
      if (host._traceRenderToken !== renderToken) return;
      host.innerHTML = `<p class="hint">行迹图数据加载失败：${esc(e.message)}（用 serve.bat 或 python -m http.server 打开时可用）。</p>`;
    });
  }

  window.SRTraceView = { render, ensureTrace, PRESETS: TRACE_PRESETS };
})();
