/**
 * 前端回归测试（jsdom）
 *
 * 用法:
 *   cd tests && npm i jsdom && node ui.test.js
 *
 * 检查：首页渲染、搜索、筛选、详情内容、全部角色可渲染、来源文本无脏数据。
 */
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..', 'web');
const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');

const dom = new JSDOM(html, {
  url: 'http://localhost/index.html',
  runScripts: 'dangerously',
  pretendToBeVisual: true,
});
const { window } = dom;
window.scrollTo = () => {};
window.eval(fs.readFileSync(path.join(WEB, 'data.js'), 'utf8'));
const updateLogPath = path.join(WEB, 'update-log.js');
if (fs.existsSync(updateLogPath)) {
  window.eval(fs.readFileSync(updateLogPath, 'utf8'));
} else {
  window.SR_UPDATE_LOG = [];
}
window.eval(fs.readFileSync(path.join(WEB, 'srdata.js'), 'utf8'));
window.eval(fs.readFileSync(path.join(WEB, 'trace.js'), 'utf8'));
window.eval(fs.readFileSync(path.join(WEB, 'detail.js'), 'utf8'));
window.eval(fs.readFileSync(path.join(WEB, 'calc.js'), 'utf8'));
window.eval(fs.readFileSync(path.join(WEB, 'app.js'), 'utf8'));

const doc = window.document;
const q = doc.querySelector('#q');
const detail = doc.querySelector('#detail');
const home = doc.querySelector('#home');
const cnt = sel => doc.querySelectorAll(sel).length;

const results = [];
const check = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
const open = id => {
  window.location.hash = '#/c/' + id;
  window.dispatchEvent(new window.Event('hashchange'));
};

// 首页
check('首页卡片渲染', cnt('#grid .card') === window.SR_DATA.characters.length, `cards=${cnt('#grid .card')}`);
// 首次访问轻提示横幅 + 顶栏「?」智库使用指南
const guideBanner = doc.querySelector('#guide-banner');
const helpModal = doc.querySelector('#help-modal');
check('首次访问显示可关闭单行轻提示横幅', guideBanner && !guideBanner.hidden);
doc.querySelector('#guide-close').click();
check('关闭轻提示横幅后写入 localStorage 不再显示', guideBanner.hidden === true && window.localStorage.getItem('sr.guideDismissed') === '1');
doc.querySelector('#help-btn').click();
check('点击顶栏 ? 按钮弹出智库使用指南', helpModal && !helpModal.hidden && helpModal.textContent.includes('智库使用指南'));
doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
check('按 Esc 关闭智库使用指南弹窗', helpModal.hidden === true);
check('筛选按钮', cnt('#filters .chip') > 10, `chips=${cnt('#filters .chip')}`);
check('首页显示角色计数', doc.querySelector('#home-count').textContent.includes(String(window.SR_DATA.characters.length)));
check('角色卡片含属性徽章与右下角计算入口（无行迹按钮）',
  !!doc.querySelector('#grid .card .card-ele')
  && !!doc.querySelector('#grid .card .card-calc[href^="#/calc/c/"]')
  && !doc.querySelector('#grid .card a[href^="#/trace/c/"]'));
// 属性筛选 + 重置筛选
const thunderChip = doc.querySelector('#filters .chip[data-row="1"][data-v="雷"]');
thunderChip.click();
check('按雷属性筛选生效', cnt('#grid .card') > 0 && cnt('#grid .card') < window.SR_DATA.characters.length && !doc.querySelector('#home-reset').hidden);
doc.querySelector('#home-reset').click();
check('重置筛选恢复全部角色', cnt('#grid .card') === window.SR_DATA.characters.length && doc.querySelector('#home-reset').hidden);
check('底部信息', doc.querySelector('#meta').textContent.includes('角色'));

// 搜索 / 空结果
const type = v => { q.value = v; q.dispatchEvent(new window.Event('input')); };
type('黄泉');
check('搜索黄泉', cnt('#grid .card') === 1, `cards=${cnt('#grid .card')}`);
type('不存在的角色');
check('空结果提示', !doc.querySelector('#empty').hidden);
type('');

// 详情（黄泉，数值已与攻略交叉校验）
open('1308');
const txt = detail.textContent;
check('详情隐藏首页', home.hidden && !detail.hidden);
check('角色名', txt.includes('黄泉'));
check('秘境清单', txt.includes('去哪儿刷') && txt.includes('凝滞虚影') && txt.includes('拟造花萼') && txt.includes('历战余响'));
check('晋阶信用点', txt.includes('308,000'));
check('行迹信用点', txt.includes('3,000,000'));
check('材料行数', detail.querySelectorAll('.mats .mat').length >= 10);
check('秘境条目=3', detail.querySelectorAll('.route.stagnant,.route.calyx,.route.echo').length === 3);
check('命运足迹×8', txt.includes('命运的足迹') && txt.includes('×8'));
check('漫游指南×290', txt.includes('×290'));

// 返回 + 全量渲染
doc.querySelector('#back').click();
check('返回首页', !home.hidden && detail.hidden);

const bad = [];
for (const c of window.SR_DATA.characters) {
  open(c.id);
  const t = detail.textContent;
  if (!t.includes(c.name) || detail.querySelectorAll('.mats .mat').length === 0) bad.push(`${c.name}(${c.id})`);
  if (t.includes('undefined')) bad.push('undefined@' + c.id);
}
check('全部角色详情渲染', bad.length === 0, bad.slice(0, 5).join(','));

// 来源文本洁净度
open('1001');
const dirty = [...detail.querySelectorAll('.src span')]
  .map(s => s.textContent.trim())
  .filter(s => /^(金|赤)$/.test(s) || /突破至均衡等级/.test(s));
check('来源文本无脏数据', dirty.length === 0, dirty.slice(0, 3).join('|'));

// 全局搜索：任何页面输入都直接跳角色结果
window.location.hash = '#/relics';
window.dispatchEvent(new window.Event('hashchange'));
q.value = '黄泉'; q.dispatchEvent(new window.Event('input'));
check('遗器页搜索自动跳角色列表', !home.hidden && doc.querySelector('#grid .card'), 'home hidden=' + home.hidden);
q.value = ''; q.dispatchEvent(new window.Event('input'));

// ---------------- 遗器 ----------------
const relics = window.SR_DATA.relics || [];
check('遗器 64 套', relics.length === 64, String(relics.length));
const rv = doc.querySelector('#relics');
window.location.hash = '#/relics';
window.dispatchEvent(new window.Event('hashchange'));
check('遗器视图可见', !rv.hidden);
const cardN = rv.querySelectorAll('.relic-card').length;
check('遗器卡片渲染', cardN >= 60, String(cardN));
const rq = doc.querySelector('#rq');
rq.value = '黄泉'; rq.dispatchEvent(new window.Event('input'));
const filteredN = rv.querySelectorAll('.relic-card').length;
check('遗器搜索过滤', filteredN > 0 && filteredN < 12, String(filteredN));
check('遗器搜索命中死水', rv.textContent.includes('死水深潜的先驱'));
rv.querySelector('.relic-card').click();
const relicModal = doc.querySelector('#relic-modal');
check('点击遗器卡片打开详情弹窗', relicModal && !relicModal.hidden && relicModal.textContent.includes('2 件套'));
check('遗器弹窗推荐角色带小头像', relicModal.querySelectorAll('.relic-char-pill img').length > 0);
// 从遗器弹窗点角色跳转详情后，点返回应回到遗器页
const relicCharLink = relicModal.querySelector('a.relic-char-pill');
relicCharLink.click();
window.location.hash = relicCharLink.getAttribute('href');
window.dispatchEvent(new window.Event('hashchange'));
check('从遗器进入角色详情时返回按钮显示返回遗器图鉴', !detail.hidden && doc.querySelector('#back').textContent.includes('遗器'));
doc.querySelector('#back').click();
window.dispatchEvent(new window.Event('hashchange'));
check('点返回回到遗器图鉴而非角色列表', !rv.hidden && home.hidden);
rq.value = ''; rq.dispatchEvent(new window.Event('input'));
open('1308');
check('详情 推荐遗器', detail.textContent.includes('推荐遗器') && detail.textContent.includes('死水深潜的先驱'));
check('详情 遗器图标', detail.querySelectorAll('.recset .seticon').length >= 2);
check('推荐角色标签', rv.textContent.includes('推荐角色'));
check('遗器不再有 wiki 标注', !rv.textContent.includes('wiki 标注') && !rv.textContent.includes('适配遗器'));
check('配装主词条', detail.textContent.includes('雷属性伤害提高'));
check('遗器面板用外圈/内圈', detail.textContent.includes('外圈') && detail.textContent.includes('内圈') && !detail.textContent.includes('四件套'));
check('SDK relicRec', !!window.SRData.relicRec('1308') && window.SRData.relicRec('1308').sets4[0].name === '死水深潜的先驱');
check('配装副词条带权重', detail.querySelectorAll('.recsub .subchip').length >= 3 && detail.querySelectorAll('.recsub .wbar i').length >= 3);
const setChip = detail.querySelector('.recset.top');
setChip.click();
check('套装跳转遗器页', !rv.hidden && doc.querySelector('#rq').value === setChip.dataset.set);
check('套装跳转命中卡片', rv.querySelectorAll('.relic-card').length === 1 && rv.textContent.includes(setChip.dataset.set), String(rv.querySelectorAll('.relic-card').length));
doc.querySelector('#rq').value = ''; doc.querySelector('#rq').dispatchEvent(new window.Event('input'));

// ---------------- 养成计算器 ----------------
const D = window.SR_DATA;
const calc = doc.querySelector('#calc');
const setCalc = (cid, lid, from, to) => {
  window.location.hash = '#/calc' + (cid ? '/c/' + cid : '');
  window.dispatchEvent(new window.Event('hashchange'));
  doc.querySelector('#calc-char').value = cid ? D.characters.find(x => x.id === cid).name : '';
  doc.querySelector('#calc-cone').value = lid || '';
  doc.querySelector('#calc-from').value = String(from);
  doc.querySelector('#calc-to').value = String(to);
  doc.querySelector('#calc-to').dispatchEvent(new window.Event('change'));
};

// 曲线锚点
const cum = D.curves.character.cum;
check('角色曲线 1→80=5,800,000', cum[80] === 5800000, `cum80=${cum[80]}`);
check('角色曲线 70→80=2,763,000', cum[80] - cum[70] === 2763000, `${cum[80] - cum[70]}`);
const lcum = D.curves.lightcone.cum;
check('光锥曲线 1→80=995,700', lcum[80] === 995700, `cum80=${lcum[80]}`);
check('光锥曲线 70→80=413,010', lcum[80] - lcum[70] === 413010, `${lcum[80] - lcum[70]}`);
check('曲线单调不减', cum.every((v, i) => i === 0 || v >= cum[i - 1]) && lcum.every((v, i) => i === 0 || v >= lcum[i - 1]));

// 路由
setCalc('1308', '', 1, 80);
check('计算器视图显示', !calc.hidden && home.hidden && detail.hidden);
check('导航高亮切换', doc.querySelector('.navlink.on').dataset.view === 'calc');

// 角色 1→80
let out = calc.textContent;
check('计算器 角色经验', out.includes('5,800,000'));
check('计算器 角色升级信用点', out.includes('580,000'));
check('计算器 角色晋阶信用点', out.includes('308,000'));
check('计算器 角色段信用点合计', out.includes('888,000'));
check('计算器 经验书×290', out.includes('×290'));
check('计算器 六个晋阶节点', calc.querySelectorAll('#calc-out .stage').length === 6,
  `stages=${calc.querySelectorAll('#calc-out .stage').length}`);
check('计算器 晋阶材料图标', calc.querySelectorAll('#calc-out .mchip img').length > 0);
check('计算器 晋阶材料有名称（非 [object Object]）', calc.textContent.includes('蓄梦元件') && !calc.textContent.includes('[object Object]'));

// 角色 70→80：不跨晋阶
setCalc('1308', '', 70, 80);
out = calc.textContent;
check('70→80 经验', out.includes('2,763,000'));
check('70→80 只跨 70 级一次晋阶', calc.querySelectorAll('#calc-out .stage').length === 1,
  `stages=${calc.querySelectorAll('#calc-out .stage').length}`);
setCalc('1308', '', 71, 80);
check('71→80 无晋阶材料', calc.textContent.includes('不跨晋阶节点'));

// 跨单个节点：19→21 只触发 20 级晋阶
setCalc('1308', '', 19, 21);
check('19→21 单节点晋阶', calc.querySelectorAll('#calc-out .stage').length === 1,
  `stages=${calc.querySelectorAll('#calc-out .stage').length}`);

// 角色 + 光锥同时（锋镝为 3★ 光锥）
setCalc('1308', '锋镝', 1, 80);
out = calc.textContent;
check('计算器 3★ 光锥经验', out.includes('398,280'));
check('计算器 3★ 光锥信用点', out.includes('199,140'));
check('计算器 合计信用点', out.includes('1,318,140'), out.match(/总信用点[^\d]*([\d,]+)/)?.[1] || '');
check('计算器 两部分都显示', out.includes('角色：黄泉') && out.includes('光锥：锋镝'));

// 非法区间（起始 > 目标）
setCalc('1308', '', 80, 50);
check('区间非法提示', calc.querySelector('#calc-warn').textContent.includes('目标等级'));
// 起始 = 目标：允许，提示已在该等级
setCalc('1308', '', 80, 80);
check('满级提示不再消耗材料', calc.querySelector('#calc-warn').textContent.includes('已在该等级'));


// ---------------- srdata.js 数据 SDK ----------------
const SR = window.SRData;
check('SRData 已挂载', !!SR);
check('SRData 角色数', SR.characters.length === 94, `${SR.characters.length}`);
check('SRData 按名查找角色', SR.findCharacter('黄泉').id === '1308');
check('SRData 按 id 查找光锥', SR.findLightCone('20000').name === '锋镝');
const r = SR.calc({ character: '黄泉', lightCone: '锋镝', from: 1, to: 80 });
check('SRData.calc 角色经验', r.character.exp === 5800000, `${r.character.exp}`);
check('SRData.calc 晋阶信用点', r.character.ascCredits === 308000, `${r.character.ascCredits}`);
check('SRData.calc 合计信用点', r.totalCredits === 1318140, `${r.totalCredits}`);
check('SRData.materials 4★ 光锥经验 663,800', SR.materials('lightcone', '一场术后对话', 1, 80).exp === 663800);
check('SRData.materials 5★ 光锥经验 995,700', SR.materials('lightcone', '银河铁道之夜', 1, 80).exp === 995700);
setCalc('1308', '锋镝', 1, 80);
check('SRData 与界面数值一致', calc.textContent.includes('1,318,140'));
check('SRData.materials 19→21 单阶', SR.materials('character', '黄泉', 19, 21).stages.length === 1);
check('SRData.materials 70→80 已突破跳过晋阶', SR.materials('character', '黄泉', 70, 80, { ascended: true }).stages.length === 0);
check('SRData 经验书折算 290 本', SR.materials('character', '黄泉', 1, 80).books[0].count === 290);
check('SRData 秘境清单非空', SR.routes('黄泉').length > 0);
check('SRData 搜索', SR.search('黄').characters.length > 0);
check('SRData 材料带来源', r.character.mats.every(m => m.sources.length > 0));

// ---------------- 图标本地化 ----------------
const fsx = require('fs');
const pathx = require('path');
check('iconBase 指向本地', D.meta.iconBase === 'assets/', D.meta.iconBase);
const hasLocalIcons = fsx.existsSync(pathx.join(__dirname, '..', 'web', 'assets', 'icon'));
if (hasLocalIcons || !process.env.CI) {
  const sample = [D.characters[0].icon, Object.values(D.items)[0].icon, D.lightCones[0].icon];
  const localOk = sample.every(rel => rel && fsx.existsSync(pathx.join(__dirname, '..', 'web', 'assets', rel.replace(/\//g, pathx.sep))));
  check('图标文件已落盘', localOk, sample.join(' '));
}
check('页面图片用本地路径', !doc.querySelector('#grid .card img').getAttribute('src').startsWith('http'));

// ---------------- 刷取计划 ----------------
setCalc('1308', '行于流逝的岸', 1, 80);
const planEl = doc.querySelector('.plan');
check('计划面板出现', !!planEl);
check('计划表行数 ≥ 6', doc.querySelectorAll('.plan-table tbody tr').length >= 6,
  String(doc.querySelectorAll('.plan-table tbody tr').length));
const planTxt = planEl ? planEl.textContent : '';
check('计划含经验/信用点/行迹', planTxt.includes('回忆之蕾') && planTxt.includes('藏珍之蕾') && planTxt.includes('拟造花萼'));
check('计划含周本', planTxt.includes('历战余响'));
check('计划含命运的足迹独立提示', planTxt.includes('命运的足迹') && planTxt.includes('不耗开拓力'));
check('周本行不再混入命运的足迹', (() => {
  const echoRow = doc.querySelector('.plan-table tbody tr[data-kind="echo"]');
  return echoRow && echoRow.querySelector('.need').textContent.trim() === '12';
})());
const staminaOf = () => {
  const t = doc.querySelector('.plan-total');
  const m = t ? t.textContent.match(/开拓力\s*([\d,]+)/) : null;
  return m ? Number(m[1].replace(/,/g, '')) : NaN;
};
const staminaFull = staminaOf();
check('计划体力与 SDK 一致（7610）', staminaFull === 7610, String(staminaFull));
// 小数花萼行点击「标记已齐」应直接已齐
const traceRow = doc.querySelector('.plan-table tbody tr[data-kind="calyx-trace"]');
traceRow.querySelector('.plan-fill').click();
check('行迹花萼小数行一键标记已齐生效', traceRow.classList.contains('is-done') && traceRow.querySelector('.lack').textContent.includes('已齐'));
traceRow.querySelector('.plan-fill').click();
check('行迹花萼再次点击恢复清零', !traceRow.classList.contains('is-done'));
const expRow = doc.querySelector('.plan-table tbody tr[data-kind="calyx-exp"]');
const expNum = expRow.querySelector('.onum');
expNum.value = '4060000';
expNum.dispatchEvent(new window.Event('input'));
const staminaOwned = staminaOf();
check('填已有后体力下降', staminaOwned < staminaFull, `${staminaFull} → ${staminaOwned}`);
check('已有写入 localStorage', Number(JSON.parse(window.localStorage.getItem('sr.planOwned'))[expRow.dataset.key]) === 4060000);
check('滑块与输入框同步', expRow.querySelector('.orng').value === '4060000');
check('缺少/次数即时更新', expRow.querySelector('.lack').textContent === '1,740,000', expRow.querySelector('.lack').textContent);
doc.querySelector('#plan-clear').click();
check('清空后体力恢复', staminaOf() === staminaFull, String(staminaOf()));
const rateInput = doc.querySelector('[data-rate="calyx.trace.purple"]');
rateInput.value = '0.2';
rateInput.dispatchEvent(new window.Event('change'));
check('掉落参数写入 localStorage', JSON.parse(window.localStorage.getItem('sr.rates')).calyx.trace.purple === 0.2);
window.localStorage.removeItem('sr.rates');
window.localStorage.removeItem('sr.planOwned');
setCalc('1308', '行于流逝的岸', 1, 80);
check('计划合计次数为正整数', /\d/.test(doc.querySelector('.plan-total').textContent));
// 70→80 已突破开关 + 只选光锥的刷取路线联动
setCalc('1308', '', 70, 80);
const ascCb = doc.querySelector('#calc-char-asc');
check('70→80 显示已突破勾选框', !!ascCb);
if (ascCb) {
  ascCb.checked = true;
  ascCb.dispatchEvent(new window.Event('change'));
  check('勾选已突破后跳过 70 级晋阶', doc.querySelector('[data-tab-panel="mats"]').textContent.includes('不跨晋阶节点'));
  ascCb.checked = false;
  ascCb.dispatchEvent(new window.Event('change'));
}
setCalc('', '行于流逝的岸', 1, 80);
check('仅选光锥时刷取路线显示拟造花萼出处', doc.querySelector('[data-tab-panel="routes"]').textContent.includes('拟造花萼'));

// ---------------- 光锥图鉴 ----------------
check('导航有"光锥"入口', !!doc.querySelector('.navlink[data-view="lightcones"]'));
window.location.hash = '#/lightcones';
window.dispatchEvent(new window.Event('hashchange'));
const lcView = doc.querySelector('#lightcones');
check('光锥视图可见', lcView && !lcView.hidden);
check('光锥卡片渲染全部 172 张', cnt('#lc-grid .lc-card') === D.lightCones.length, String(cnt('#lc-grid .lc-card')));
const lcq = doc.querySelector('#lcq');
lcq.value = '银河铁道';
lcq.dispatchEvent(new window.Event('input'));
check('光锥搜索命中银河铁道之夜', cnt('#lc-grid .lc-card') === 1 && doc.querySelector('#lc-grid .lc-card').textContent.includes('银河铁道之夜'));
// 1) 光锥列表点击图标区域(.lc-art)直接展开大图，关闭后回到列表（不打开详情弹窗）
const lcCardEl = doc.querySelector('#lc-grid .lc-card');
const lcModal = doc.querySelector('#lc-modal');
const lcArtModal = doc.querySelector('#lc-art-modal');
lcCardEl.querySelector('.lc-art').click();
check('光锥列表点击图标直接展开大图', lcArtModal && !lcArtModal.hidden && lcModal.hidden === true && !!lcArtModal.querySelector('img[src*="light_cone_portrait/"]'));
lcArtModal.querySelector('#lc-art-close').click();
check('列表大图关闭后回到光锥列表', lcArtModal.hidden === true && lcModal.hidden === true);
// 2) 光锥列表点击描述文字区域(.lc-body)打开详细信息弹窗；再点击详情内光锥图标展开大图，关闭后返回详细信息弹窗
lcCardEl.querySelector('.lc-body').click();
check('点击光锥描述区域打开详情弹窗', lcModal && !lcModal.hidden && lcModal.textContent.includes('银河铁道之夜'));
const r5Btn = lcModal.querySelector('.lc-rank-btn[data-rank="4"]');
if (r5Btn) r5Btn.click();
check('弹窗支持切换叠影 5 阶', !r5Btn || !!lcModal.querySelector('.lc-rank-btn.on[data-rank="4"]'));
lcModal.querySelector('#lc-modal-art-btn').click();
check('详情弹窗点击光锥图标展开大图（下层详情保留）', !lcArtModal.hidden && !lcModal.hidden);
lcArtModal.querySelector('#lc-art-close').click();
check('从详情打开的大图关闭后返回详情弹窗', lcArtModal.hidden === true && lcModal.hidden === false);
// Esc 先关大图再关详情
lcModal.querySelector('#lc-modal-art-btn').click();
doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
check('按 Esc 优先关闭光锥大图并保留详情弹窗', lcArtModal.hidden === true && lcModal.hidden === false);
doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
check('再按 Esc 关闭光锥详情弹窗', lcModal.hidden === true);
lcq.value = '';
lcq.dispatchEvent(new window.Event('input'));

// ---------------- 更新入口 ----------------
check('导航有"更新"入口', !!doc.querySelector('.navlink[data-view="update"]'));
check('页脚有"更新 / 版本"链接', !!doc.querySelector('.upd-link'));
window.location.hash = '#/update';
window.dispatchEvent(new window.Event('hashchange'));
const upd = doc.querySelector('#update');
const updVer = doc.querySelector('#upd-ver');
check('更新页可打开', upd && !upd.hidden);
check('更新页显示版本', updVer.textContent.includes(D.meta.generatedAt));
check('更新页显示数量', updVer.textContent.includes('94') && updVer.textContent.includes('172'));
check('更新页有命令与复制', !!doc.querySelector('#upd-copy') && doc.querySelector('.cmd code').textContent.includes('update.py'));
check('更新日志已加载', Array.isArray(window.SR_UPDATE_LOG));
check('更新页渲染日志区', doc.querySelector('#upd-log').innerHTML.length > 0);
check('更新日志默认折叠（≤4 条 + 展开按钮）', doc.querySelectorAll('#upd-log .logitem').length <= 4);

// ---------------- 更新按钮（模拟本机服务） ----------------
const updRunBtn = doc.querySelector('#upd-run');
const updChkBtn = doc.querySelector('#upd-check');
const updOffBtn = doc.querySelector('#upd-offline');
const updLive = doc.querySelector('#upd-live');
const updOut = doc.querySelector('#upd-out');
check('更新按钮齐全', !!(updRunBtn && updChkBtn && updOffBtn));
check('无服务时按钮禁用', updChkBtn.disabled === true);

let posted = null;
window.fetch = async (url, opts = {}) => {
  if (String(url).endsWith('/status')) {
    return { ok: true, json: async () => ({ ok: true, generatedAt: D.meta.generatedAt, counts: { characters: 94, lightCones: 172, items: 139 }, log: [] }) };
  }
  posted = JSON.parse(opts.body || '{}');
  return { ok: true, json: async () => ({ ok: true, code: 0, seconds: 0.3, output: '\u76ee\u5f55\u4e00\u81f4\uff0c\u65e0\u9700\u66f4\u65b0\u3002',
    result: { issues: { characters_missing: [], lightCones_missing: [], characters_extra: [], official_counts: { characters: 89, lightCones: 172 } } } }) };
};

async function liveTests() {
  // 抓取链路已移除：计划面板只接受手动输入，不应再有官方请求/书签
  setCalc('1308', '行于流逝的岸', 1, 80);
  check('不再有抓取按钮', !doc.querySelector('#plan-open') && !doc.querySelector('#plan-bm') && !doc.querySelector('#plan-pull'));
  check('计划面板行内输入', doc.querySelectorAll('.plan-table .onum').length >= 5);
  {
    const row1 = doc.querySelector('.plan-table tbody tr[data-kind="calyx-exp"]');
    const num1 = row1.querySelector('.onum');
    num1.value = '4060000';
    num1.dispatchEvent(new window.Event('input'));
    check('行内输入即时反映', row1.querySelector('.onum').value === '4060000' && row1.querySelector('.lack').textContent === '1,740,000', row1.querySelector('.lack').textContent);
  }
  window.localStorage.removeItem('sr.planOwned');

  updChkBtn.disabled = false;
  updChkBtn.click();
  await new Promise(r => setTimeout(r, 80));
  check('按钮发起检查请求', posted && posted.mode === 'check', JSON.stringify(posted));
  check('输出无 __JSON__ 泄漏', !updOut.textContent.includes('__JSON__'));
  check('输出无乱码', !/[\ufffd]/.test(updOut.textContent));
  check('检查后提示目录一致', updLive.textContent.includes('目录一致'), updLive.textContent);
  check('检查后三个更新按钮全部恢复可用', !updRunBtn.disabled && !updOffBtn.disabled && !updChkBtn.disabled);

  // 全局 / 快捷键不抢占其他输入框焦点
  window.location.hash = '#/relics';
  window.dispatchEvent(new window.Event('hashchange'));
  rq.focus();
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: '/', bubbles: true }));
  check('在输入框按 / 不抢占焦点', doc.activeElement === rq);

  // 忙碌：另一个窗口正在更新 → 409
  window.fetch = async () => ({ status: 409, ok: false, json: async () => ({
    ok: false, busy: true, output: '\u5df2\u6709\u66f4\u65b0\u5728\u8fd0\u884c\uff08\u53e6\u4e00\u4e2a\u7a97\u53e3\u6216\u8bf7\u6c42\uff09\uff0c\u8bf7\u7b49\u5b83\u7ed3\u675f\u540e\u518d\u8bd5\u3002' }) });
  updChkBtn.disabled = false;
  updChkBtn.click();
  await new Promise(r => setTimeout(r, 60));
  check('忙碌时按钮禁用', updChkBtn.disabled === true);
  check('忙碌时给出提示', updLive.textContent.includes('正在更新中'), updLive.textContent);
  check('忙碌时输出说明', updOut.textContent.includes('已有更新在运行'));

  // 检查发现官方新增（exit code 2, ok: false）→ 显示差异卡片与缺失角色标签
  window.fetch = async (url, opts = {}) => {
    if (String(url).endsWith('/status')) return { ok: true, json: async () => ({ ok: true, generatedAt: D.meta.generatedAt, log: [] }) };
    if (String(url).endsWith('/progress')) return { ok: false };
    posted = JSON.parse(opts.body || '{}');
    return { ok: true, json: async () => ({ ok: false, code: 2, seconds: 0.5, output: '发现 1 个官方实体不在本地',
      result: { ok: false, issues: { characters_missing: ['测试新角色'], lightCones_missing: [], official_counts: { characters: 90, lightCones: 172 } } } }) };
  };
  updChkBtn.disabled = false;
  updChkBtn.click();
  await new Promise(r => setTimeout(r, 60));
  const updDiff = doc.querySelector('#upd-diff');
  check('检查发现缺失时渲染差异卡片', updDiff && !updDiff.hidden && updDiff.textContent.includes('测试新角色') && !!doc.querySelector('#upd-diff-go'));
  check('检查发现缺失时状态栏正确提示', updLive.textContent.includes('1 项本地缺失'), updLive.textContent);

  // 仅重建行迹 + 跳过图标选项
  const updTraceBtn = doc.querySelector('#upd-trace');
  const updNoIconsCb = doc.querySelector('#upd-no-icons');
  const updReloadBtn = doc.querySelector('#upd-reload');
  window.fetch = async (url, opts = {}) => {
    if (String(url).endsWith('/status')) return { ok: true, json: async () => ({ ok: true, generatedAt: D.meta.generatedAt, log: [] }) };
    if (String(url).endsWith('/progress')) return { ok: false };
    posted = JSON.parse(opts.body || '{}');
    return { ok: true, json: async () => ({ ok: true, code: 0, seconds: 0.4, output: '完成：web/trace-data.js 已更新。',
      result: { ok: true, logEntry: { at: '2099-01-01 00:00:00', mode: 'trace', before: { characters: 94, lightCones: 172, items: 139 }, after: { characters: 94, lightCones: 172, items: 139 }, changes: {}, validate: '行迹局部重建' } } }) };
  };
  updTraceBtn.disabled = false;
  updTraceBtn.click();
  await new Promise(r => setTimeout(r, 60));
  check('仅重建行迹按钮发起 trace 请求', posted && posted.mode === 'trace', JSON.stringify(posted));
  check('更新完成后显示一键刷新按钮', updReloadBtn && !updReloadBtn.hidden);
  updNoIconsCb.checked = true;
  updOffBtn.disabled = false;
  updOffBtn.click();
  await new Promise(r => setTimeout(r, 60));
  check('勾选跳过图标时传递 noIcons: true', posted && posted.mode === 'offline' && posted.noIcons === true, JSON.stringify(posted));

  // 同步遗器选项 + 上游 StarRailRes 时间差提示 + 中止/子进度条 DOM
  const updWithRelicsCb = doc.querySelector('#upd-with-relics');
  check('更新页含中止按钮、同步遗器勾选与素材子进度条',
    !!doc.querySelector('#upd-cancel') && !!updWithRelicsCb && !!doc.querySelector('#upd-subbar'));
  updNoIconsCb.checked = false;
  updWithRelicsCb.checked = true;
  updRunBtn.disabled = false;
  updRunBtn.click();
  await new Promise(r => setTimeout(r, 60));
  check('勾选同步遗器时传递 withRelics: true', posted && posted.mode === 'full' && posted.withRelics === true, JSON.stringify(posted));
  check('此前检查有缺失且在线更新未新增时提示上游仓库时间差',
    updLive.textContent.includes('上游 StarRailRes 仓库尚未同步'), updLive.textContent);

  // 应用本体更新面板（GitHub Releases 版本对比 + 更新说明 + 历史版本 + 导航红点）
  const appCheckBtn = doc.querySelector('#app-upd-check');
  const appGoBtn = doc.querySelector('#app-upd-go');
  const appVerDiff = doc.querySelector('#app-ver-diff');
  const appNotes = doc.querySelector('#app-upd-notes');
  const navDot = doc.querySelector('#nav-upd-dot');
  check('更新页含应用本体更新面板与检查按钮', !!doc.querySelector('#app-upd-panel') && !!appCheckBtn);
  window.fetch = async (url) => {
    if (String(url).endsWith('/app/check')) {
      return {
        ok: true,
        json: async () => ({
          ok: true, configured: true, repo: 'demo/StarRailMagicData',
          current: '1.1.0', latest: '1.2.0', tag: 'v1.2.0', hasUpdate: true,
          name: 'v1.2.0 星穹大版本', publishedAt: '2026-12-01',
          htmlUrl: 'https://github.com/demo/StarRailMagicData/releases/tag/v1.2.0',
          downloadKind: 'patch', assetSize: 204800,
          notes: '### 新增功能\n- 支持软件本体一键升级\n- 新增推荐光锥栏',
          history: [{ version: '1.2.0', name: 'v1.2.0 星穹大版本', publishedAt: '2026-12-01', notes: '- 本次更新' }],
        }),
      };
    }
    return { ok: true, json: async () => ({ ok: true }) };
  };
  appCheckBtn.disabled = false;
  appCheckBtn.click();
  await new Promise(r => setTimeout(r, 60));
  check('检查到软件新版时显示版本号变更与升级按钮',
    !appVerDiff.hidden && appVerDiff.textContent.includes('1.1.0') && appVerDiff.textContent.includes('1.2.0') && !appGoBtn.hidden);
  check('检查到软件新版时渲染 Release Notes 与导航红点',
    !appNotes.hidden && appNotes.textContent.includes('支持软件本体一键升级') && navDot && !navDot.hidden);
}

async function traceTests() {
  window.eval(fs.readFileSync(path.join(WEB, 'trace-data.js'), 'utf8'));
  const goHash = (h) => { window.location.hash = h; window.dispatchEvent(new window.Event('hashchange')); };

  // 角色详情右上角为圆形 + 按钮（悬停显示「加入养成计算器」），无独立行迹图按钮；且路线材料带图标
  goHash('#/c/1511');
  await new Promise(r => setTimeout(r, 60));
  const detail = window.document.querySelector('#detail');
  const heroCalc = detail.querySelector('.d-hero-calc');
  check('详情右上角不再单独显示行迹图按钮', !detail.querySelector('.d-hero a[href="#/trace/c/1511"]'));
  check('详情右上角圆形加号按钮指向养成计算器', !!heroCalc && heroCalc.getAttribute('href') === '#/calc/c/1511' && heroCalc.textContent.includes('加入养成计算器'));
  check('详情保留行迹与技能 Tab 入口', !!detail.querySelector('.d-tab-btn[data-dtab="trace"]'));
  check('详情去哪儿刷材料带图标', detail.querySelectorAll('.d-mats-side .route .mats .m img.m-ico').length > 0);
  // 点击半身图打开全身立绘大图弹窗，按 Esc 关闭
  const artBtn = detail.querySelector('#d-art-btn');
  const pModal = detail.querySelector('#d-portrait-modal');
  check('详情半身图可点击查看全身立绘', !!artBtn && !!pModal && pModal.hidden);
  artBtn.click();
  check('点击半身图弹出全身立绘大图', !pModal.hidden && !!pModal.querySelector('img[src*="character_portrait/1511.webp"]'));
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
  check('按 Esc 关闭全身立绘大图弹窗', pModal.hidden);
  // 同命途光锥 Tab 单独展示社区推荐光锥一栏
  const conesTab = detail.querySelector('.d-tab-btn[data-dtab="cones"]');
  conesTab.click();
  const recPanel = detail.querySelector('[data-dpanel="cones"] .dlc-rec-panel');
  check('同命途光锥 Tab 单独展示社区推荐光锥', !!recPanel && recPanel.querySelectorAll('.dlc-card').length > 0 && !!recPanel.querySelector('.dlc-rec-tag.top'));

  // 行迹图视图
  goHash('#/trace/c/1511');
  await new Promise(r => setTimeout(r, 120));
  const trace = window.document.querySelector('#trace');
  const svg = trace.querySelector('svg');
  check('行迹图渲染节点', svg && svg.querySelectorAll('.tr-node').length === 20, svg ? svg.querySelectorAll('.tr-node').length : 'no svg');
  check('行迹图有等级角标', svg.querySelectorAll('.tr-lv').length === 6, svg.querySelectorAll('.tr-lv').length);
  check('行迹图有欢愉技', svg.textContent.includes('欢愉技'));
  check('行迹图有秘技', svg.textContent.includes('秘技'));
  check('行迹图按截图布局（Point22 在顶部）', (() => {
    const g = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511420');
    const img = g && g.querySelector('image');
    return img && Number(img.getAttribute('x')) > 400 && Number(img.getAttribute('y')) < 150;
  })());

  // 点节点看花费（普攻初始 Lv.1，点节点显示 Lv.2 所需材料 + 逐级明细）
  const node = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511001');
  node.dispatchEvent(new window.Event('click', { bubbles: true }));
  const info = trace.querySelector('#tr-info');
  check('点节点显示技能名', info.textContent.includes('点星，开幕'), info.textContent.slice(0, 40));
  check('点节点显示花费', info.textContent.includes('信用点') && info.textContent.includes('4,000'), info.textContent.slice(0, 120));
  check('点节点显示逐级升级明细与满级合计', info.textContent.includes('Lv.1→2') && info.textContent.includes('Lv.5→6') && info.textContent.includes('满级累计材料'));

  // 有升级的多级技能节点：画布双击不升级，通过行迹等级两侧 +/- 按钮升降级 → 汇总变化（初始 Lv.1 → Lv.2 → Lv.1 → Lv.2）
  const node2 = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511001');
  node2.dispatchEvent(new window.Event('dblclick', { bubbles: true }));
  await new Promise(r => setTimeout(r, 30));
  const sum = trace.querySelector('#tr-sum');
  check('多级技能节点双击不自动升级', svg.textContent.includes('1/6') && !sum.textContent.includes('4,000'));
  check('右侧详情不再重复显示加减按钮', !info.querySelector('.tr-lvbtn[data-act="inc"]') && !info.querySelector('.tr-lvbtn[data-act="dec"]'));
  svg.querySelector('.tr-step-btn.inc[data-id="1511001"]').dispatchEvent(new window.Event('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 30));
  check('点图标旁+号后汇总信用点增加', sum.textContent.includes('4,000'), sum.textContent.slice(0, 60));
  check('点图标旁+号后等级角标变成 2/6', svg.textContent.includes('2/6'));
  svg.querySelector('.tr-step-btn.dec[data-id="1511001"]').dispatchEvent(new window.Event('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 30));
  check('点图标旁-号后等级角标回到 1/6', svg.textContent.includes('1/6') && !sum.textContent.includes('4,000'));
  svg.querySelector('.tr-step-btn.inc[data-id="1511001"]').dispatchEvent(new window.Event('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 30));

  // 欢愉技节点：显示正式技能名、具体效果（无残留占位符）与全等级材料
  const elationNode = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511420');
  elationNode.dispatchEvent(new window.Event('click', { bubbles: true }));
  check('欢愉技显示正式技能名与类型', info.textContent.includes('满月，是神在的时间') && info.textContent.includes('欢愉技'), info.textContent.slice(0, 60));
  check('欢愉技显示具体效果且无未替换占位符', info.textContent.includes('量子属性欢愉伤害') && !/#\d+\[/.test(info.textContent), info.textContent.slice(0, 120));
  check('欢愉技显示全等级升级材料', info.textContent.includes('Lv.9→10') && info.textContent.includes('250,000'));

  // 额外能力节点：显示具体效果与解锁材料，选中带暖金环与上方浮动箭头
  const abilityNode = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511101');
  abilityNode.dispatchEvent(new window.Event('click', { bubbles: true }));
  check('额外能力显示效果与解锁材料', info.textContent.includes('愚弄众神的玩笑') && info.textContent.includes('5,000') && info.textContent.includes('伪觉者的期许'), info.textContent.slice(0, 120));
  check('额外能力选中显示暖金外环与上方箭头', !!svg.querySelector('.tr-node.sel .tr-sel-goldring') && !!svg.querySelector('.tr-node.sel .tr-sel-arrow'));

  // 阿哈正传节点：选中与其余节点一致（暖金外环 + 上方浮动箭头）
  const aeonNode = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511601');
  aeonNode.dispatchEvent(new window.Event('click', { bubbles: true }));
  check('阿哈正传选中显示暖金外环与上方箭头', !!svg.querySelector('.tr-node.aeon.sel .tr-sel-goldring') && !!svg.querySelector('.tr-node.aeon.sel .tr-sel-arrow'));

  // 初始点亮/未解锁态（技能默认已解锁，额外能力与小属性默认未解锁，连线同步区分）
  check('初始技能节点默认点亮态',
    !!svg.querySelector('.tr-node.unlocked[data-id="1511001"]') && !!svg.querySelector('.tr-node.unlocked[data-id="1511420"]'));
  check('初始额外能力与小属性节点默认暗态',
    !!svg.querySelector('.tr-node.ability.locked[data-id="1511101"]') && !!svg.querySelector('.tr-node.prop.locked[data-id="1511201"]'));
  check('初始连线区分已点亮与未解锁',
    svg.querySelectorAll('.tr-edge.lit').length > 0 && svg.querySelectorAll('.tr-edge.locked').length > 0);

  // 小属性节点：显示具体属性加成效果与解锁材料，双击计入已点汇总并点亮节点
  const propNode = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511201');
  propNode.dispatchEvent(new window.Event('click', { bubbles: true }));
  check('小属性节点显示具体效果与解锁材料', info.textContent.includes('暴击伤害提高 5.3%') && info.textContent.includes('2,000') && info.textContent.includes('童真蜡笔'), info.textContent.slice(0, 120));
  const propNode2 = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511201');
  propNode2.dispatchEvent(new window.Event('dblclick', { bubbles: true }));
  await new Promise(r => setTimeout(r, 30));
  check('双击解锁小属性节点计入汇总', sum.textContent.includes('6,000'), sum.textContent.slice(0, 80));
  check('解锁后小属性节点切换为点亮态', !!svg.querySelector('.tr-node.prop.unlocked[data-id="1511201"]'));

  // 前置顺序逻辑：1511205 的前置是 1511102（戏中人的异想国），未解锁前置时不能点亮后置
  const childNode = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511205');
  childNode.dispatchEvent(new window.Event('click', { bubbles: true }));
  check('未解锁前置时显示前置提示且禁用解锁按钮',
    info.textContent.includes('需先点亮前置节点：戏中人的异想国') && info.querySelector('.tr-lvbtn[data-act="toggle"]').disabled);
  const childNode2 = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511205');
  childNode2.dispatchEvent(new window.Event('dblclick', { bubbles: true }));
  await new Promise(r => setTimeout(r, 30));
  check('未解锁前置时双击后置节点不点亮', !!svg.querySelector('.tr-node.prop.locked[data-id="1511205"]'));

  // 先点亮前置 1511102，再点亮后置 1511205；取消前置时级联熄灭后置
  const preNode = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511102');
  preNode.dispatchEvent(new window.Event('dblclick', { bubbles: true }));
  await new Promise(r => setTimeout(r, 420));
  const childNode3 = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511205');
  childNode3.dispatchEvent(new window.Event('dblclick', { bubbles: true }));
  await new Promise(r => setTimeout(r, 30));
  check('点亮前置后可顺利点亮后置节点', !!svg.querySelector('.tr-node.prop.unlocked[data-id="1511205"]'));
  await new Promise(r => setTimeout(r, 420));
  const preNode2 = [...svg.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1511102');
  preNode2.dispatchEvent(new window.Event('dblclick', { bubbles: true }));
  await new Promise(r => setTimeout(r, 30));
  check('取消前置节点时级联取消后置节点',
    !!svg.querySelector('.tr-node.ability.locked[data-id="1511102"]') && !!svg.querySelector('.tr-node.prop.locked[data-id="1511205"]'));

  // 恢复 localStorage
  window.localStorage.removeItem('sr.trace.1511');

  // 命途模板：同命途角色复用同一套坐标（欢愉：1511 阿哈 / 1501 火花）
  goHash('#/trace/c/1501');
  await new Promise(r => setTimeout(r, 30));
  const tr2 = window.document.querySelector('#trace');
  const pos = (root, id) => {
    const g = [...root.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === id);
    const c = g && g.querySelector('circle');
    return c ? [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))] : null;
  };
  const elationP1 = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'trace-layout.json'), 'utf8')).paths.Elation.anchors.Point01;
  check('火花也走欢愉命途模板（普攻坐标同阿哈）',
    JSON.stringify(pos(tr2, '1501001')) === JSON.stringify(elationP1), JSON.stringify(pos(tr2, '1501001')));
  check('火花模板节点数 19', tr2.querySelectorAll('.tr-node').length === 19, tr2.querySelectorAll('.tr-node').length);
  check('已移除按命途模板来源描述', !tr2.querySelector('#tr-src') && !tr2.querySelector('.tracehead').textContent.includes('命途模板'));
  check('已移除手动校准工具栏按钮', !tr2.querySelector('#tr-cal') && !tr2.querySelector('#tr-edge') && !tr2.querySelector('#tr-exp'));
  check('未加强角色不显示加强切换按钮', !tr2.querySelector('.tr-mode-toggle'));

  // 加强角色（刃 1205）：默认显示加强后，支持切换加强前，且图标与描述一一对应
  goHash('#/trace/c/1205');
  await new Promise(r => setTimeout(r, 30));
  const trB = window.document.querySelector('#trace');
  const modeWrap = trB.querySelector('.tr-mode-toggle');
  check('加强角色显示加强后/加强前切换按钮', !!modeWrap && trB.querySelector('.tr-mode-btn.on').dataset.mode === 'buff');
  const bP6 = [...trB.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1205101');
  const bP7 = [...trB.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1205102');
  check('刃加强后 Point06/07 图标与描述一致',
    bP6.querySelector('image').getAttribute('href').includes('1205_skilltree2.png')
    && bP7.querySelector('image').getAttribute('href').includes('1205_skilltree1.png'));
  bP6.dispatchEvent(new window.Event('click', { bubbles: true }));
  check('刃加强后无尽形寿为终结技清空已损失生命值改为50%',
    trB.querySelector('#tr-info').textContent.includes('无尽形寿') && trB.querySelector('#tr-info').textContent.includes('累计已损失生命值改为50%'));
  // 切换至加强前
  trB.querySelector('.tr-mode-btn[data-mode="base"]').click();
  await new Promise(r => setTimeout(r, 20));
  const bP6Base = [...trB.querySelectorAll('.tr-node')].find(n => n.getAttribute('data-id') === '1205101');
  check('刃切回加强前无尽形寿恢复治疗图标与原描述',
    bP6Base.querySelector('image').getAttribute('href').includes('1205_skilltree1.png')
    && trB.querySelector('#tr-info').textContent.includes('小于等于生命上限的50%时，受到治疗时的回复量提高20%'));

  // ---------------- 计算器大改回归 ----------------
  window.localStorage.removeItem('sr.trace.1308');
  window.localStorage.removeItem('sr.planOwned');
  window.localStorage.setItem('sr.traces', '1');
  goHash('#/calc/c/1308');
  await new Promise(r => setTimeout(r, 40));
  const cSlots = doc.querySelector('#calc-slots');
  const cTrace = doc.querySelector('#calc-trace-box');
  check('计算器渲染三槽位卡片', cSlots.querySelectorAll('.calc-slot').length === 3);
  check('计算器渲染 4 格总览仪表盘', doc.querySelectorAll('#calc-out .dash-card').length === 4);
  check('计算器内嵌角色行迹图与常用档位',
    !cTrace.hidden && cTrace.querySelectorAll('.tr-node').length === 18 && cTrace.querySelectorAll('.tr-preset-btn').length === 5);
  check('已点行迹汇总显示材料图标', cTrace.querySelectorAll('.tr-sum .cost img').length > 0);

  // 行迹常用档位联动总信用点
  const fullCreditsTxt = doc.querySelector('[data-dash="credits"] .dv').textContent;
  cTrace.querySelector('.tr-preset-btn[data-preset="common"]').click();
  await new Promise(r => setTimeout(r, 20));
  const commonCreditsTxt = doc.querySelector('[data-dash="credits"] .dv').textContent;
  cTrace.querySelector('.tr-preset-btn[data-preset="none"]').click();
  await new Promise(r => setTimeout(r, 20));
  const noneCreditsTxt = doc.querySelector('[data-dash="credits"] .dv').textContent;
  const toNum = s => Number(String(s).replace(/,/g, ''));
  check('行迹档位切换实时联动总信用点（全满 > 常用 > 不计）',
    toNum(fullCreditsTxt) > toNum(commonCreditsTxt) && toNum(commonCreditsTxt) > toNum(noneCreditsTxt),
    `${fullCreditsTxt} > ${commonCreditsTxt} > ${noneCreditsTxt}`);

  // 遗器自动套用推荐（切换新角色时自动覆盖）
  check('初次选中黄泉已自动套用黄泉推荐遗器',
    doc.querySelector('#calc-slots').textContent.includes('死水深潜的先驱')
    && doc.querySelector('#calc-slots').textContent.includes('出云显世与高天神国'));
  // 切换为刃（1205），应自动覆盖为刃的推荐套装
  goHash('#/calc/c/1205');
  await new Promise(r => setTimeout(r, 30));
  const bladeRec4 = window.SRData.relicRec('1205').sets4[0].name;
  check('切换新角色自动覆盖推荐遗器',
    doc.querySelector('#calc-slots').textContent.includes(bladeRec4)
    && !doc.querySelector('#calc-slots').textContent.includes('死水深潜的先驱'));
  doc.querySelector('.calc-slot-char [data-clear="char"]').click();
  check('清空角色时遗器自动清空恢复默认',
    !doc.querySelector('#calc-slots').textContent.includes(bladeRec4)
    && doc.querySelector('#calc-rel-cnt').value === '0');
  goHash('#/calc/c/1308');
  await new Promise(r => setTimeout(r, 30));

  // 遗器套用推荐与强化计算（不估算遗器体力）
  const applyRec = doc.querySelector('#calc-apply-rec');
  check('选中角色后显示一键套用推荐遗器', !!applyRec);
  const stamBeforeRelic = doc.querySelector('[data-dash="stamina"] .dv').textContent;
  applyRec.click();
  await new Promise(r => setTimeout(r, 20));
  const relExp = window.SRData.relicExp(0, 15, 6);
  check('SRData.relicExp 6件+0→+15 精确为 456,000 经验', relExp.exp === 456000 && relExp.crystals === 456 && relExp.credits === 456000);
  check('套用推荐遗器计入强化信用点且不新增遗器刷取行',
    doc.querySelector('#calc-slots').textContent.includes('456,000')
    && !doc.querySelector('#calc-out').textContent.includes('侵蚀隧洞刷取'),
    `stamBefore=${stamBeforeRelic}`);

  // 独立光锥等级区间
  doc.querySelector('#calc-cone').value = '锋镝';
  doc.querySelector('#calc-cone').dispatchEvent(new window.Event('change'));
  doc.querySelector('[data-qlc="70,80"]').click();
  await new Promise(r => setTimeout(r, 20));
  check('光锥支持独立等级 70→80 与角色 1→80 分开计算',
    doc.querySelector('#calc-out').textContent.includes('165,204') && doc.querySelector('#calc-out').textContent.includes('5,800,000'));

  // 网格选择器弹窗
  doc.querySelector('.calc-slot-char [data-pick="char"]').click();
  const picker = doc.querySelector('#calc-picker');
  check('角色可视化选择器弹窗可打开', !picker.hidden && picker.querySelectorAll('.pcard').length === window.SR_DATA.characters.length);
  picker.querySelector('.lc-close').click();
  check('角色选择器弹窗可关闭', picker.hidden);
  window.localStorage.removeItem('sr.trace.1308');

  // 遗器分类与位面饰品清理回归
  goHash('#/relics');
  const rGroups = doc.querySelectorAll('#relic-grid .relic-group');
  check('遗器页按隧洞遗器与位面饰品分两类展示', rGroups.length === 2);
  const ornData = window.SR_DATA.relics.filter(r => r.kind === '位面饰品');
  check('位面饰品数据已清空 set4 脏文本', ornData.length > 0 && ornData.every(r => !r.set4));
  const ornGroup = rGroups[1];
  const firstOrnCard = ornGroup && ornGroup.querySelector('.relic-card');
  check('位面饰品卡片无 4 件描述且保留小字获取方式',
    !!firstOrnCard && !firstOrnCard.textContent.includes('4 件') && !!firstOrnCard.querySelector('.src'));
  doc.querySelector('#relic-filters [data-rkind="位面饰品"]').click();
  check('遗器分类筛选切换为仅看位面饰品生效',
    doc.querySelectorAll('#relic-grid .relic-group').length === 1
    && doc.querySelector('#relic-grid .relic-group-head h3').textContent === '位面饰品');
  doc.querySelector('#relic-filters [data-rkind=""]').click();

  // ---------------- 线性导航历史栈回归 ----------------
  // 1) 点顶部导航切到角色页：重置历史栈，一级页不显示返回
  doc.querySelector('.navlink[data-view="relics"]').click();
  goHash('#/relics');
  const relicBar0 = doc.querySelector('#relics .page-back-bar');
  check('点击顶部导航进入遗器页时不显示返回按钮', !relicBar0 || relicBar0.hidden);

  // 2) 角色详情 -> 点推荐遗器套装 -> 遗器页顶部临时出现返回角色详情，点返回回到角色详情
  doc.querySelector('.navlink[data-view="home"]').click();
  goHash('');
  goHash('#/c/1308');
  doc.querySelector('#detail .recset.top').click();
  const relicBar1 = doc.querySelector('#relics .page-back-bar');
  check('从角色详情跳转遗器页时顶部出现返回黄泉',
    !doc.querySelector('#relics').hidden && relicBar1 && !relicBar1.hidden && relicBar1.textContent.includes('黄泉'));
  relicBar1.querySelector('.page-back-btn').click();
  window.dispatchEvent(new window.Event('hashchange'));
  check('遗器页点返回严格回到角色详情', !detail.hidden && detail.textContent.includes('黄泉'));

  // 3) 计算器 -> 独立全屏查看行迹图 -> 点返回严格回到计算器（不跳去角色详情）
  doc.querySelector('.navlink[data-view="calc"]').click();
  goHash('#/calc');
  await new Promise(r => setTimeout(r, 30));
  const calcBar0 = doc.querySelector('#calc .page-back-bar');
  check('顶部导航进入计算器时不显示返回按钮', !calcBar0 || calcBar0.hidden, calcBar0 ? calcBar0.textContent : '');
  doc.querySelector('#calc-char').value = '黄泉';
  doc.querySelector('#calc-char').dispatchEvent(new window.Event('change'));
  await new Promise(r => setTimeout(r, 30));
  goHash('#/trace/c/1308');
  await new Promise(r => setTimeout(r, 30));
  const trBack = doc.querySelector('#trace .tr-back-btn');
  check('从计算器进入行迹图时返回文案为返回养成计算器', !!trBack && trBack.textContent.includes('养成计算器'));
  trBack.click();
  window.dispatchEvent(new window.Event('hashchange'));
  check('从行迹图点返回严格回到养成计算器', !doc.querySelector('#calc').hidden && detail.hidden);

  // ---------------- 角色详情页大改回归 ----------------
  goHash('#/c/1308');
  await new Promise(r => setTimeout(r, 30));
  check('角色详情 Hero 展示真彩半身立绘与 4 格 KPI',
    !!detail.querySelector('.d-hero-art img[src*="character_preview"]')
    && detail.querySelectorAll('.d-hero-kpis .d-kpi').length === 4);
  check('角色详情含 4 个 Tab 且默认激活养成材料与合并总览',
    detail.querySelectorAll('.d-tab-btn').length === 4
    && detail.querySelector('.d-tab-btn.on').dataset.dtab === 'mats'
    && !detail.querySelector('[data-mview="merged"]').hidden
    && detail.querySelector('[data-mview="split"]').hidden);
  detail.querySelector('[data-mmode="split"]').click();
  check('材料视图可切换至分项明细',
    detail.querySelector('[data-mview="merged"]').hidden && !detail.querySelector('[data-mview="split"]').hidden);
  detail.querySelector('.d-tab-btn[data-dtab="trace"]').click();
  await new Promise(r => setTimeout(r, 30));
  check('切至行迹与技能 Tab 懒加载内嵌行迹图',
    !detail.querySelector('[data-dpanel="trace"]').hidden
    && detail.querySelectorAll('#d-trace-stage .tr-node').length === 18);
  detail.querySelector('.d-tab-btn[data-dtab="cones"]').click();
  const samePathCards = detail.querySelectorAll('.dlc-card');
  check('同命途光锥 Tab 列出虚无光锥', samePathCards.length >= 10, String(samePathCards.length));
  samePathCards[0].click();
  check('点击同命途光锥打开光锥详情弹窗', !doc.querySelector('#lc-modal').hidden);
  doc.querySelector('#lc-close').click();

  // ---------------- StarRailOCR 背包回填与体力抵扣测试 ----------------
  window.location.hash = '#/calc';
  window.dispatchEvent(new window.Event('hashchange'));
  setCalc('1308', '行于流逝的岸', 1, 80);
  const stamBeforeOcr = doc.querySelector('[data-dash="stamina"] .dv').textContent;
  const origFetch = window.fetch;
  const sampleOcr = {
    ok: true, exists: true, rev: 7,
    schema: 'starrail-magicdata-inventory-v1',
    source: 'StarRailOCR',
    updatedAt: '2026-11-27T23:34:26+08:00',
    count: 3,
    items: { '2': 164584, '213': 100, '110404': 65 },
    stamina: {
      schema: 'starrail-magicdata-stamina-v1',
      power: 300, powerMax: 300, reservedPower: 653,
      fuel: 41, fuelPowerValue: 60, totalAvailablePower: 3413, stellarJade: 154,
    },
  };
  window.fetch = async (url, opts) => {
    if (String(url).startsWith('/api/inventory') && (!opts || opts.method !== 'DELETE')) {
      return { ok: true, json: async () => sampleOcr };
    }
    return { ok: true, json: async () => ({ ok: true, cleared: true, rev: 8 }) };
  };
  doc.querySelector('#ocr-sync-btn').click();
  await new Promise(r => setTimeout(r, 30));
  const stamAfterOcr = doc.querySelector('[data-dash="stamina"] .dv').textContent;
  const stamSubDefault = doc.querySelector('[data-dash="stamina"] .ds').textContent;
  check('OCR 同步后状态徽章显示 StarRailOCR 已同步', doc.querySelector('.ocr-badge.on') && doc.querySelector('.ocr-badge.on').textContent.includes('StarRailOCR'));
  check('OCR 同步后材料自动回填且总开拓力下降', stamAfterOcr !== stamBeforeOcr, `${stamBeforeOcr} -> ${stamAfterOcr}`);
  check('体力抵扣默认仅勾选开拓力（300），不勾后备与燃料',
    doc.querySelector('[data-stam-opt="usePower"]').checked === true
    && doc.querySelector('[data-stam-opt="useReserved"]').checked === false
    && doc.querySelector('[data-stam-opt="useFuel"]').checked === false
    && stamSubDefault.includes('扣现有 300'), stamSubDefault);
  const resChk = doc.querySelector('[data-stam-opt="useReserved"]');
  resChk.checked = true;
  resChk.dispatchEvent(new window.Event('change'));
  check('勾选后备开拓力后抵扣额变为 953', doc.querySelector('[data-dash="stamina"] .ds').textContent.includes('扣现有 953'));
  const fuelChk = doc.querySelector('[data-stam-opt="useFuel"]');
  fuelChk.checked = true;
  fuelChk.dispatchEvent(new window.Event('change'));
  check('勾选燃料后抵扣额变为 3,413', doc.querySelector('[data-dash="stamina"] .ds').textContent.includes('扣现有 3,413'));
  doc.querySelector('#ocr-clear-btn').click();
  await new Promise(r => setTimeout(r, 30));
  check('清空 OCR 库存后恢复原始开拓力', doc.querySelector('[data-dash="stamina"] .dv').textContent === stamBeforeOcr);
  window.fetch = origFetch;
}

liveTests().then(() => traceTests()).then(() => {
  console.log(results.join('\n'));
  const failed = results.filter(r => r.startsWith('FAIL')).length;
  console.log(`\n${failed === 0 ? 'ALL PASS' : failed + ' FAILED'} (${results.length} checks)`);
  process.exit(failed === 0 ? 0 : 1);
});
