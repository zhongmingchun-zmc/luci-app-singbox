'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repo = path.resolve(__dirname, '..');
let exported = null;
let modal = null;
const storage = {};
const rpcHandlers = {};
const domById = {};

function mkEl(tag, attrs, children) {
  const el = {
    tagName: String(tag).toUpperCase(),
    attrs: Object.assign({}, attrs || {}),
    children: [],
    style: {},
    textContent: '',
    disabled: false,
    value: '',
    parentNode: null,
    appendChild(child) { if (child && typeof child === 'object') child.parentNode = this; this.children.push(child); return child; },
    insertBefore(child, ref) {
      if (child && typeof child === 'object') child.parentNode = this;
      const index = ref ? this.children.indexOf(ref) : -1;
      if (index < 0) this.children.push(child); else this.children.splice(index, 0, child);
      return child;
    },
    removeChild(child) {
      const index = this.children.indexOf(child);
      if (index >= 0) this.children.splice(index, 1);
      if (child && typeof child === 'object') child.parentNode = null;
      return child;
    },
    replaceChildren(...items) {
      this.children = [];
      for (const item of items) {
        if (item && typeof item === 'object') item.parentNode = this;
        this.children.push(item);
      }
    },
    get lastChild() { return this.children[this.children.length - 1] || null; },
    setAttribute(key, value) { this.attrs[key] = value; },
    blur() { this.blurred = true; }
  };
  if (attrs && typeof attrs.style === 'string') {
    el.style.cssText = attrs.style;
    for (const part of attrs.style.split(';')) {
      const idx = part.indexOf(':');
      if (idx > 0) el.style[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
    }
  }
  const list = Array.isArray(children) ? children : (children == null ? [] : [children]);
  for (const child of list) {
    if (child == null) continue;
    if (typeof child === 'object') { child.parentNode = el; el.children.push(child); }
    else el.children.push({ text: String(child) });
  }
  return el;
}

function textOf(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (node.text != null) return node.text;
  if (node.textContent) return node.textContent;
  return (node.children || []).map(textOf).join('');
}

function* walk(node) {
  if (!node) return;
  yield node;
  for (const child of (node.children || [])) yield* walk(child);
}
const findCustomSelect = (root, name) => [...walk(root)].find(node => node.attrs && node.attrs['data-singbox-select'] === name);

const headEl = mkEl('head');
const bodyEl = mkEl('body');
const baseAppend = bodyEl.appendChild;
bodyEl.appendChild = function(child) {
  baseAppend.call(this, child);
  if (child && child.attrs && child.attrs.id) domById[child.attrs.id] = child;
  return child;
};

const context = {
  view: { extend: obj => { exported = obj; return obj; } },
  rpc: { declare: ({ method }) => async (...args) => (rpcHandlers[method] ? rpcHandlers[method](...args) : { ok: true }) },
  ui: { showModal(title, content, className) { modal = { title, content, className }; }, hideModal() {}, showIndicator() {}, hideIndicator() {} },
  poll: { add() {}, remove() {} },
  uci: { load: async () => [], unload() {}, get: () => null },
  L: {},
  _: value => value,
  E: mkEl,
  document: {
    getElementById: id => domById[id] || null,
    head: headEl,
    body: bodyEl,
    createElementNS: (ns, tag) => mkEl(tag)
  },
  window: {
    confirm: () => true,
    location: { hostname: 'router' },
    localStorage: {
      getItem(key) { return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null; },
      setItem(key, value) { storage[key] = String(value); }
    }
  }
};
const source = fs.readFileSync(path.join(repo, 'luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js'), 'utf8');
vm.runInNewContext('(function(){\n' + source + '\n})()', context);

const now = Math.floor(Date.now() / 1000);
const base = now - now % 86400;
const normal = {
  key: 'uuid-a', uuid: 'uuid-a', server: '10.0.0.1', port: '443', name: 'Node-A', type: 'vless', config_name: '测试配置', present: 1,
  current: 150, current_ok: 3, current_ff: 0, current_to: 0, current_ts: now,
  availability: 100, avg: 150, rounds: 4, probes: 12, ok_probes: 12, score: 98, stars: 5,
  series: [[base + 900, 140, 100], [base + 1800, 150, 100], [base + 2700, null, 0], [base + 3600, 160, 100]]
};
const missing = {
  key: 'uuid-b', uuid: 'uuid-b', server: '10.0.0.2', port: '443', name: 'Node-B', type: 'trojan', config_name: '测试配置', present: 0,
  current: 300, current_ok: 1, current_ff: 1, current_to: 1, current_ts: now - 600,
  availability: 66.7, avg: 300, rounds: 1, probes: 3, ok_probes: 2, score: 73, stars: 3,
  series: [[base + 900, 300, 67]]
};
const failed = {
  key: 'uuid-c', uuid: 'uuid-c', server: '10.0.0.3', port: '443', name: 'Node-F', type: 'vless', config_name: '测试配置', present: 1,
  current: null, current_ok: 0, current_ff: 1, current_to: 2, current_ts: now,
  availability: 0, avg: null, rounds: 1, probes: 3, ok_probes: 0, score: 0, stars: 0,
  series: [[base + 900, null, 0]]
};
const instance = Object.create(exported);
instance.scoreRange = { value: '86400' };
instance.scoreStatusLine = mkEl('div');
instance.scoreTbody = mkEl('tbody');
instance.scoreRunBtn = mkEl('button');
instance.scoreSyncBtn = mkEl('button');
instance.scoreDeleteBtn = mkEl('button');
instance.scoreSettingsBtn = mkEl('button');
instance.scoreMasterToggle = mkEl('input');
instance.scoreActionBusy = false;
instance.scoreNotice = null;
instance.scoreLive = {};
instance.scoreActive = new Set();
instance.scorePending = {};
instance.scoreTestInFlight = {};
instance.scoreRunPendingAt = 0;
instance.scoreFastUntil = 0;
instance.scoreDataRange = 86400;
instance.scoreLastRound = now;
instance.scoreSortKey = null;
instance.scoreSortDir = 0;
instance.scoreHeadCells = {};
for (const key of ['name', 'config_name', 'stars', 'score', 'availability', 'current', 'avg', 'current_ts']) {
  instance.scoreHeadCells[key] = { th: mkEl('th'), arrow: mkEl('span') };
}
instance.scoreMobileSortBtns = {};
for (const key of ['stars', 'score', 'availability', 'current']) {
  instance.scoreMobileSortBtns[key] = { btn: mkEl('button'), arrow: mkEl('span') };
}
instance.scoreFilterInput = mkEl('input');
instance.scoreFilterHint = mkEl('span');
instance.scoreFilterQuery = '';
instance.scoreData = { ok: true, generated_at: now, range: 86400, bucket: 900, last_round: now, nodes: [normal, missing, failed] };
instance.renderScoreTable();

if (instance.scoreTbody.children.length !== 3) throw new Error('expected 3 score rows');
const [rowA, rowB, rowC] = instance.scoreTbody.children;
if (!String(rowA.attrs.class).includes('singbox-score-row')) throw new Error('row class missing');
if (!String(rowB.attrs.class).includes('singbox-score-missing')) throw new Error('missing row not greyed');
if (!textOf(rowB).includes('节点已失效')) throw new Error('missing badge missing');
const metaB = [...walk(rowB)].find(node => String((node.attrs || {}).class || '') === 'singbox-score-node-meta');
if (!metaB || !textOf(metaB).includes('10.0.0.2:443') || !textOf(metaB).includes('节点已失效')) throw new Error('missing badge should be inline with server:port');
if (!textOf(source).includes('最新测速延迟')) throw new Error('latest latency column label missing');
if (!source.includes('const createSelect =') || !source.includes('.singbox-select-menu{position:fixed;')) throw new Error('custom select popup missing');
if (!source.includes("'更新配置并重启'") || !source.includes('methods.update_restart')) throw new Error('update-restart dashboard control missing');
if (!source.includes('singbox-score-spinner') || !source.includes('singbox-score-filter-btn:focus')) throw new Error('spinner or filter button css missing');
if (!source.includes('#singbox-score-table th,#singbox-score-table td{padding:7px 6px !important;vertical-align:middle !important;text-align:center}') || !source.includes("'class':'singbox-score-sort-wrap'") || !source.includes('.singbox-score-sort{position:absolute;left:calc(100% + 3px);')) throw new Error('score column headers and values should share the same center line');
if (!source.includes('#singbox-score-table thead th{position:sticky;top:0;z-index:5;background:#fff;box-shadow:inset 0 -1px 0 #e5e7eb;cursor:pointer;')) throw new Error('score table header should stay sticky and clickable');
if (!source.includes('#singbox-toast-wrap{position:fixed;left:0;right:0;top:34vh;transform:translateY(-50%);') || source.includes('#singbox-toast-wrap{position:fixed;inset:0;')) throw new Error('toast should sit at the tab row height');
if (!source.includes("'仪表盘'") || source.includes("'运行状态'")) throw new Error('dashboard heading wrong');
if (!source.includes('padding-left:clamp(2rem,10vw,12rem)')) throw new Error('tab bar should align with panel content');
if (!source.includes("{ key:'type', label:'协议类型', align:'center' }")) throw new Error('protocol type column missing');
if (!textOf(rowA).includes('★★★★★') || !textOf(rowA).includes('98')) throw new Error('stars/score missing: ' + textOf(rowA));
if (!textOf(rowA).includes('150ms') || !textOf(rowA).includes('100.0%')) throw new Error('latency/availability missing: ' + textOf(rowA));
if (!textOf(rowA).includes('vless') || !textOf(rowB).includes('trojan')) throw new Error('protocol type cell missing');
if (!textOf(rowA).includes('测试配置')) throw new Error('config name missing: ' + textOf(rowA));
if (!String(rowA.children[0].attrs.class || '').includes('singbox-score-cell-config') || !textOf(rowA.children[0]).includes('测试配置')) throw new Error('config name should be the first score column');
if (!String(rowA.children[1].attrs.class || '').includes('singbox-score-cell-name') || !textOf(rowA.children[1]).includes('Node-A')) throw new Error('node name should be the second score column');
if (source.includes('别名数量') || source.includes('aliases') || source.includes('.singbox-score-badge{')) throw new Error('alias feature should be removed');
if ([...walk(rowA)].some(node => String((node.attrs || {}).class || '').includes('singbox-score-badge'))) throw new Error('alias badge should not render');
const scoreColorOf = row => {
  const cell = [...walk(row)].find(node => String((node.attrs || {}).class || '').includes('singbox-score-cell-score'));
  return cell ? cell.style.color : '';
};
if (scoreColorOf(rowA) !== '#16a34a' || scoreColorOf(rowB) !== '#2563eb' || scoreColorOf(rowC) !== '#dc2626') throw new Error('score colors wrong: ' + [scoreColorOf(rowA), scoreColorOf(rowB), scoreColorOf(rowC)].join(','));
const mobileLabels = rowA.children.map(cell => cell.attrs['data-label'] || '');
if (mobileLabels.join(',') !== '配置,,协议,推荐程度,综合评分,可用率,最新延迟,周期平均,测速时间') throw new Error('mobile card labels missing: ' + mobileLabels.join(','));
if (!source.includes('grid-template-columns:repeat(12,minmax(0,1fr))') || !source.includes('grid-template-columns:repeat(6,minmax(0,1fr))')) throw new Error('mobile card/tab grid css missing');
if (!source.includes('text-overflow:ellipsis;white-space:nowrap;overflow-wrap:normal') || !source.includes('font-size:12px;line-height:1.4')) throw new Error('mobile node name should be compact and ellipsis-truncated');
if (!source.includes('.singbox-score-name{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;overflow-wrap:normal;line-height:1.35}') || !source.includes('.singbox-score-name-line{display:flex;align-items:center;gap:4px;flex-wrap:nowrap;min-width:0}')) throw new Error('score name should stay single-line to keep row height stable');
if (!source.includes('.singbox-score-best-badge{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;box-sizing:border-box;height:16px;padding:0 5px;border-radius:8px;') || !source.includes('font-size:11px;font-weight:700;line-height:14px;')) throw new Error('best badge height should match score text line to keep row height stable');
if (!source.includes('#singbox-score-table-wrap{overflow-y:scroll !important;scrollbar-gutter:stable}')) throw new Error('score table should reserve scrollbar gutter to avoid horizontal shift');
if (!source.includes("'class':'singbox-score-filter-btns'") || !source.includes('white-space:nowrap !important}')) throw new Error('mobile filter buttons and time single-line css missing');
if (!source.includes('.singbox-score-status-line .singbox-score-status-sep{display:none}') || !source.includes('.singbox-score-status-line{display:flex;flex-direction:column')) throw new Error('mobile status line should stack each phrase');
if (!source.includes("const SCORE_MOBILE_SORTS = [['stars','推荐程度'],['score','综合评分'],['availability','可用率'],['current','最新延迟']]") || !source.includes("'class':'singbox-score-mobile-sort'")) throw new Error('mobile sort bar missing');
if (!source.includes("singbox-score-cell-config{grid-column:4 / span 3;grid-row:3}") || !source.includes("singbox-score-cell-availability{grid-column:4 / span 3;grid-row:2}")) throw new Error('mobile config field should align with availability column');
if (!source.includes('singbox-score-cell-stars{grid-column:10 / span 3;grid-row:1;display:flex;flex-direction:column;align-items:flex-start;')) throw new Error('mobile rating should align with average column');
if (!source.includes('justify-content:center;width:100%;min-width:0;margin:0 !important') || !source.includes('.singbox-score-mobile-sort-arrow{position:absolute')) throw new Error('mobile sort button text should stay centered');
if (!source.includes('#singbox-score-toolbar .singbox-score-switch{flex-direction:row-reverse;align-self:flex-start;align-items:center;min-height:42px;line-height:1.5}')) throw new Error('mobile switch should sit right of its label');
if (!source.includes('#singbox-score-toolbar .singbox-score-range-row{display:flex !important;align-items:center;justify-content:flex-start;gap:6px !important;width:100%;min-width:0;min-height:42px;line-height:1.5}')) throw new Error('mobile range row should align left with filter input');
if (!source.includes('.singbox-score-toolbar-left>.singbox-score-filter-row>input{flex:1 1 56px;width:auto !important;min-width:0;max-width:100% !important}') || !source.includes('.singbox-score-filter-row>.singbox-score-filter-btns{display:grid !important;grid-template-columns:repeat(2,minmax(0,1fr));align-items:center;gap:8px !important;width:112px;') || !source.includes('.singbox-score-filter-row>.singbox-score-filter-btns>.btn{width:100% !important;min-width:0;padding:0 4px !important}')) throw new Error('mobile filter buttons should align as a right-side pair');
if (!source.includes('grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto auto') || !source.includes('justify-content:flex-end')) throw new Error('mobile action buttons should keep cleanup/settings right-aligned');
const fmtTime = ts => {
  const d = new Date(ts * 1000), p = v => String(v).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
};
if (!textOf(rowA).includes(fmtTime(now))) throw new Error('test time column missing: ' + textOf(rowA));
if (!textOf(rowB).includes(fmtTime(now - 600))) throw new Error('missing node test time wrong: ' + textOf(rowB));
const dotA = [...walk(rowA)].find(node => String((node.attrs || {}).class || '').includes('singbox-score-dot'));
if (!dotA || dotA.style.background !== '#16a34a') throw new Error('green dot missing: ' + JSON.stringify(dotA && dotA.style));
const dotB = [...walk(rowB)].find(node => String((node.attrs || {}).class || '').includes('singbox-score-dot'));
if (!dotB || dotB.style.background !== '#2563eb') throw new Error('blue dot missing: ' + JSON.stringify(dotB && dotB.style));
if ([...walk(rowA)].some(node => node.tagName === 'SVG')) throw new Error('table should not render sparkline svg');
const crossSvgs = [...walk(rowC)].filter(node => node.tagName === 'SVG');
if (crossSvgs.length !== 1 || crossSvgs[0].children.length !== 2) throw new Error('red cross icon missing');
const failText = textOf(rowC);
if (failText.includes('失败') || failText.includes('超时')) throw new Error('failure row should not show text: ' + failText);

const rowName = row => (textOf(row).includes('Node-A') ? 'Node-A' : textOf(row).includes('Node-B') ? 'Node-B' : textOf(row).includes('Node-F') ? 'Node-F' : '?');
const rowNames = () => instance.scoreTbody.children.map(rowName).join(',');
if (rowNames() !== 'Node-A,Node-B,Node-F') throw new Error('kernel order not preserved: ' + rowNames());

instance.toggleScoreSort('score');
if (rowNames() !== 'Node-A,Node-B,Node-F') throw new Error('score desc order wrong: ' + rowNames());
if (instance.scoreHeadCells.score.arrow.textContent !== '▼' || instance.scoreHeadCells.score.th.attrs['aria-sort'] !== 'descending') throw new Error('desc indicator wrong');
if (instance.scoreMobileSortBtns.score.arrow.textContent !== '▼' || instance.scoreMobileSortBtns.score.btn.attrs['data-active'] !== '1') throw new Error('mobile desc indicator wrong');
instance.toggleScoreSort('score');
if (rowNames() !== 'Node-F,Node-B,Node-A') throw new Error('score asc order wrong: ' + rowNames());
if (instance.scoreHeadCells.score.arrow.textContent !== '▲') throw new Error('asc indicator wrong');
if (instance.scoreMobileSortBtns.score.arrow.textContent !== '▲') throw new Error('mobile asc indicator wrong');
instance.toggleScoreSort('score');
if (rowNames() !== 'Node-A,Node-B,Node-F') throw new Error('score restore order wrong: ' + rowNames());
if (instance.scoreHeadCells.score.arrow.textContent !== '') throw new Error('reset indicator wrong');
if (instance.scoreMobileSortBtns.score.arrow.textContent !== '' || instance.scoreMobileSortBtns.score.btn.attrs['data-active'] !== '0') throw new Error('mobile reset indicator wrong');

instance.toggleScoreSort('current');
if (rowNames() !== 'Node-B,Node-A,Node-F') throw new Error('current desc order wrong: ' + rowNames());
instance.toggleScoreSort('current');
if (rowNames() !== 'Node-A,Node-B,Node-F') throw new Error('current asc order wrong: ' + rowNames());
instance.toggleScoreSort('current');

instance.toggleScoreSort('name');
if (rowNames() !== 'Node-F,Node-B,Node-A') throw new Error('name desc order wrong: ' + rowNames());
instance.toggleScoreSort('name');
if (rowNames() !== 'Node-A,Node-B,Node-F') throw new Error('name asc order wrong: ' + rowNames());
instance.toggleScoreSort('name');

const originalScoreData = instance.scoreData;
instance.scoreData = Object.assign({}, instance.scoreData, {
  nodes: instance.scoreData.nodes.map((node, index) => Object.assign({}, node, {
    config_name: ['Zeta', 'Alpha', 'Mid'][index]
  }))
});
instance.renderScoreTable();
instance.toggleScoreSort('config_name');
if (rowNames() !== 'Node-A,Node-F,Node-B') throw new Error('config_name desc order wrong: ' + rowNames());
instance.toggleScoreSort('config_name');
if (rowNames() !== 'Node-B,Node-F,Node-A') throw new Error('config_name asc order wrong: ' + rowNames());
instance.toggleScoreSort('config_name');
instance.scoreData = originalScoreData;
instance.renderScoreTable();

instance.toggleScoreSort('current_ts');
if (rowNames() !== 'Node-A,Node-F,Node-B') throw new Error('time desc order wrong: ' + rowNames());
instance.toggleScoreSort('current_ts');
if (rowNames() !== 'Node-B,Node-A,Node-F') throw new Error('time asc order wrong: ' + rowNames());
instance.toggleScoreSort('current_ts');

instance.scoreFilterInput.value = 'NODE-B';
instance.applyScoreFilter();
if (instance.scoreTbody.children.length !== 1 || !textOf(instance.scoreTbody.children[0]).includes('Node-B')) throw new Error('filter failed');
if (!textOf(instance.scoreFilterHint).includes('1')) throw new Error('filter hint missing');
instance.resetScoreFilter();
if (instance.scoreTbody.children.length !== 3 || instance.scoreFilterInput.value !== '') throw new Error('filter reset failed');
instance.scoreFilterInput.value = '不存在的节点';
instance.applyScoreFilter();
if (!textOf(instance.scoreTbody).includes('没有匹配')) throw new Error('filter empty message missing');
instance.resetScoreFilter();
if (!source.includes("ev.key === 'Enter'")) throw new Error('filter enter key handler missing');
if (!source.includes('this.scoreFilterBtn.blur') || !source.includes('this.scoreFilterResetBtn.blur')) throw new Error('filter buttons should blur after click');

{
  const savedRange = instance.scoreRange;
  const savedInput = instance.scoreFilterInput;
  instance.scoreRange = { value: '86400', style: {} };
  instance.scoreFilterInput = { style: {}, getBoundingClientRect: () => ({ width: 134.6 }) };
  context.window.innerWidth = 402;
  instance.syncScoreControlWidth();
  if (instance.scoreRange.style.width !== '134.6px') throw new Error('mobile range select width should match filter input: ' + instance.scoreRange.style.width);
  context.window.innerWidth = 1100;
  instance.syncScoreControlWidth();
  if (instance.scoreRange.style.width !== '') throw new Error('desktop range select width should reset');
  delete context.window.innerWidth;
  instance.scoreRange = savedRange;
  instance.scoreFilterInput = savedInput;
}

const colorCases = [[199, '#16a34a'], [200, '#2563eb'], [499, '#2563eb'], [500, '#ca8a04'], [799, '#ca8a04'], [800, '#dc2626']];
instance.scoreData = {
  ok: true, generated_at: now, range: 86400, bucket: 900, last_round: now,
  nodes: colorCases.map(([ms], index) => Object.assign({}, normal, { key: 'u' + index, uuid: 'u' + index, name: 'N-' + ms, current: ms, current_ok: 3 }))
};
instance.renderScoreTable();
colorCases.forEach(([ms, color], index) => {
  const dot = [...walk(instance.scoreTbody.children[index])].find(node => String((node.attrs || {}).class || '').includes('singbox-score-dot'));
  if (!dot || dot.style.background !== color) throw new Error('color threshold wrong for ' + ms + ': ' + JSON.stringify(dot && dot.style));
});
instance.scoreData = { ok: true, generated_at: now, range: 86400, bucket: 900, last_round: now, nodes: [normal, missing, failed] };
instance.renderScoreTable();

const scoreCases = [[100, '#16a34a'], [90, '#16a34a'], [89, '#2563eb'], [70, '#2563eb'], [69, '#ca8a04'], [60, '#ca8a04'], [59, '#dc2626'], [0, '#dc2626']];
instance.scoreData = {
  ok: true, generated_at: now, range: 86400, bucket: 900, last_round: now,
  nodes: scoreCases.map(([score], index) => Object.assign({}, normal, { key: 's' + index, uuid: 's' + index, name: 'S-' + score, score, stars: 4 }))
};
instance.renderScoreTable();
scoreCases.forEach(([score, color], index) => {
  const actual = scoreColorOf(instance.scoreTbody.children[index]);
  if (actual !== color) throw new Error('score threshold color wrong for ' + score + ': ' + actual);
});
instance.scoreData = { ok: true, generated_at: now, range: 86400, bucket: 900, last_round: now, nodes: [normal, missing, failed] };
instance.renderScoreTable();

instance.renderScoreStatus({
  ok: true, available: true, running: 0, done: 0, total: 0, error: '', last_round: now,
  enabled: 1, url: 'http://www.gstatic.com/generate_204', timeout_ms: 2000, interval_sec: 60, threads: 2,
  total_nodes: 2, present_nodes: 1, missing_nodes: 1
});
if (instance.scoreRunBtn.disabled) throw new Error('run button should be enabled');
if (instance.scoreDeleteBtn.disabled) throw new Error('delete missing should be enabled when missing > 0');
if (!instance.scoreMasterToggle.checked) throw new Error('master toggle should be checked when enabled');
const statusText = textOf(instance.scoreStatusLine);
if (!statusText.includes('内核中 1') || !statusText.includes('失效 1') || statusText.includes('缺失') || !statusText.includes('每 1 分钟') || !statusText.includes('2 线程')) throw new Error('status text wrong: ' + statusText);
if (!statusText.includes('测速时间：19:00–23:00') || !statusText.includes('测速频率：每 1 分钟')) throw new Error('score schedule text wrong: ' + statusText);
const normalSlot = instance.scoreStatusLine.children[0];
if (!normalSlot || !String(normalSlot.style.width).includes('17em')) throw new Error('status time slot width missing');
if (instance.scoreStatusLine.children.length !== 5 || instance.scoreStatusLine.children[0].attrs.class !== 'singbox-score-status-item' || instance.scoreStatusLine.children[1].attrs.class !== 'singbox-score-status-sep') throw new Error('status line phrase/separator structure wrong');
instance.renderScoreStatus({ ok: true, available: true, running: 0, enabled: 1, interval_sec: 60, threads: 2, start_time: '19:00', end_time: '23:00', in_window: false, total_nodes: 0, present_nodes: 0, missing_nodes: 0 });
if (!textOf(instance.scoreStatusLine).includes('当前时段外')) throw new Error('outside-window status hint missing');

instance.renderScoreStatus({
  ok: true, available: true, running: 1, done: 3, total: 10, error: '', last_round: now,
  enabled: 1, interval_sec: 15, threads: 2, total_nodes: 2, present_nodes: 1, missing_nodes: 1
});
const runningText = textOf(instance.scoreStatusLine);
if (!runningText.startsWith('测速中 (3/10)')) throw new Error('running status should show done/total progress: ' + runningText);
if (runningText.includes('上次测速') || runningText.includes('测速正在进行中')) throw new Error('running status should replace last time without trailing text: ' + runningText);
if (!runningText.includes('每 15 秒（2 线程）')) throw new Error('15s interval label wrong: ' + runningText);
const runningSlot = instance.scoreStatusLine.children[0];
if (!runningSlot || runningSlot.style.width !== normalSlot.style.width) throw new Error('running slot width should match normal slot');
if (instance.scoreRunBtn.disabled) throw new Error('run button should stay clickable while running');
if (instance.scoreDeleteBtn.disabled) throw new Error('cleanup should stay enabled while running');

instance.renderScoreStatus({
  ok: true, available: true, running: 0, error: '', last_round: now,
  enabled: 1, interval_sec: 30, threads: 3, total_nodes: 2, present_nodes: 1, missing_nodes: 1
});
if (!textOf(instance.scoreStatusLine).includes('每 30 秒（3 线程）')) throw new Error('30s interval label wrong');

instance.renderScoreStatus({ ok: true, available: true, running: 0, enabled: 0, interval_sec: 60, threads: 2, total_nodes: 2, present_nodes: 1, missing_nodes: 1 });
if (instance.scoreMasterToggle.checked) throw new Error('master toggle should be unchecked when disabled');
if (!instance.scoreRunBtn.disabled || !instance.scoreSyncBtn.disabled || !instance.scoreDeleteBtn.disabled) throw new Error('actions should be disabled when master switch is off');
if (instance.scoreSettingsBtn.disabled) throw new Error('settings should stay enabled when master switch is off');
if (!textOf(instance.scoreStatusLine).includes('节点评分：已关闭')) throw new Error('disabled status text missing');

instance.renderScoreStatus({ ok: true, available: false, message: '内核未运行', running: 0, missing_nodes: 0 });
if (!instance.scoreRunBtn.disabled) throw new Error('run button should be disabled when unavailable');
if (!instance.scoreSyncBtn.disabled) throw new Error('sync button should be disabled when unavailable');
if (!textOf(instance.scoreStatusLine).includes('内核未运行')) throw new Error('unavailable message missing');

modal = null;
instance.scoreData = { ok: true, generated_at: now, range: 86400, bucket: 900, last_round: now, nodes: [normal, missing] };
instance.openScoreNode(normal);
if (!modal || modal.title !== '节点详情') throw new Error('node modal not opened');
if (modal.className !== 'singbox-score-modal') throw new Error('score modal class missing');
if (![...walk(modal.content[0])].some(node => node.tagName === 'SVG')) throw new Error('detail chart missing');

modal = null;
instance.openScoreNode(missing);
if (!modal || !textOf(modal.content[0]).includes('节点已失效')) throw new Error('missing detail note absent');
const missingChart = [...walk(modal.content[0])].find(node => node.tagName === 'SVG' && node.attrs.viewBox === '0 0 640 240');
const missingRedDots = missingChart ? [...walk(missingChart)].filter(node => node.tagName === 'CIRCLE' && node.attrs.fill === '#dc2626') : [];
const missingBlueDots = missingChart ? [...walk(missingChart)].filter(node => node.tagName === 'CIRCLE' && node.attrs.fill === '#2563eb') : [];
if (!missingRedDots.length || !missingBlueDots.length || missingRedDots[0].attrs.cx !== missingBlueDots[0].attrs.cx || missingRedDots[0].attrs.cy !== missingBlueDots[0].attrs.cy) throw new Error('partial failure dot should sit on curve point');

modal = null;
instance.openScoreNode(failed);
if (!modal || ![...walk(modal.content[0])].some(node => node.tagName === 'SVG')) throw new Error('failed detail cross/chart missing');
const failedGrid = [...walk(modal.content[0])].find(node => (node.attrs || {}).class === 'singbox-score-detail-grid');
if (!failedGrid || textOf(failedGrid).includes('失败') || textOf(failedGrid).includes('超时')) throw new Error('failed detail should not show failure text');
const failedChart = [...walk(modal.content[0])].find(node => node.tagName === 'SVG' && node.attrs.viewBox === '0 0 640 240');
const failedRedDots = failedChart ? [...walk(failedChart)].filter(node => node.tagName === 'CIRCLE' && node.attrs.fill === '#dc2626') : [];
const failedRedLines = failedChart ? [...walk(failedChart)].filter(node => node.tagName === 'LINE' && node.attrs.stroke === '#dc2626') : [];
if (!failedRedDots.length || failedRedLines.length) throw new Error('failed chart should use red dots inside the plot');
if (!textOf(modal.content[0]).includes('红点')) throw new Error('failed marker legend missing');

modal = null;
instance.scoreStatus = { enabled: 1, available: true, url: 'https://example.com/x', timeout_ms: 9000, interval_sec: 900, threads: 4, start_time: '19:00', end_time: '23:00' };
instance.openScoreSettings();
if (!modal || modal.title !== '评分设置') throw new Error('settings modal not opened');
if (!textOf(modal.content[0]).includes('测速频率') || !textOf(modal.content[0]).includes('测速时间')) throw new Error('settings fields missing');
if (!textOf(modal.content[0]).includes('并发测速线程数')) throw new Error('threads setting missing');
if (!textOf(modal.content[0]).includes('默认 1')) throw new Error('threads default hint should be 1');
if (textOf(modal.content[0]).includes('默认 URL')) throw new Error('default hint text should be removed');
if (textOf(modal.content[0]).includes('仅支持 https')) throw new Error('settings url label should not restrict to https');
if (textOf(modal.content[1]).includes('启用定时测速')) throw new Error('enable checkbox should be removed from modal');
const footer = modal.content[1];
if (footer.children.length !== 3 || textOf(footer.children[0]) !== '重置' || textOf(footer.children[1]) !== '取消' || textOf(footer.children[2]) !== '保存') throw new Error('settings footer buttons wrong');
if (!String(footer.children[2].attrs.class || '').includes('cbi-button-save')) throw new Error('save button should use luci save style');
for (const b of footer.children) {
  if (String(b.style.cssText || '').includes('height:') || String(b.style.cssText || '').includes('font-size:')) throw new Error('settings buttons should not override luci size/font');
}
const modalSelect = findCustomSelect(modal.content[0], 'score-interval');
if (!modalSelect || modalSelect.value !== '900') throw new Error('interval select initial value wrong: ' + (modalSelect && modalSelect.value));
const optionValues = (modalSelect.options || []).map(item => String(item.value));
if (!optionValues.includes('15') || !optionValues.includes('30')) throw new Error('15s/30s interval options missing');
const modalInputs = [...walk(modal.content[0])].filter(node => node.tagName === 'INPUT');
if (modalInputs[0].value !== 'https://example.com/x' || modalInputs[1].value !== '9000' || modalInputs[2].value !== '19:00' || modalInputs[3].value !== '23:00' || modalInputs[4].value !== '4') throw new Error('settings initial values wrong');
footer.children[0].attrs.click();
if (modalInputs[0].value !== 'http://www.gstatic.com/generate_204' || modalInputs[1].value !== '2000' || modalInputs[2].value !== '19:00' || modalInputs[3].value !== '23:00' || modalInputs[4].value !== '1') throw new Error('restore defaults failed');
if (modalSelect.value !== '60') throw new Error('restore default interval failed');

const stepper = instance.buildScoreThreadsStepper(2);
if (stepper.getValue() !== 2 || stepper.minus.disabled || stepper.plus.disabled) throw new Error('stepper initial state wrong');
stepper.plus.attrs.click();
if (stepper.getValue() !== 3) throw new Error('stepper plus failed');
stepper.plus.attrs.click();
if (stepper.getValue() !== 4 || !stepper.plus.disabled) throw new Error('stepper max bound wrong');
stepper.plus.attrs.click();
if (stepper.getValue() !== 4) throw new Error('stepper exceeded max');
stepper.minus.attrs.click();
stepper.minus.attrs.click();
stepper.minus.attrs.click();
if (stepper.getValue() !== 1 || !stepper.minus.disabled) throw new Error('stepper min bound wrong');
if (instance.buildScoreThreadsStepper(9).getValue() !== 4) throw new Error('stepper upper clamp wrong');

const clean = instance.buildScoreCleanButton();
if (textOf(clean.button) !== '清理') throw new Error('clean button label wrong');
if (textOf(clean.tip) !== '清理已失效的节点评分') throw new Error('clean tooltip wrong');
if (textOf(clean.q) !== '?') throw new Error('clean question icon missing');
if (!String(clean.wrap.attrs.class).includes('singbox-score-clean-wrap')) throw new Error('clean wrappper class missing');

instance.busy = false;
instance.tabs = { start: mkEl('div'), score: mkEl('div'), boot: mkEl('div'), logs: mkEl('div') };
instance.tabButtons = { start: mkEl('button'), score: mkEl('button'), boot: mkEl('button'), logs: mkEl('button') };
instance.loadLogs = () => {};
instance.initScore = () => {};
instance.showTab('boot');
if (instance.activeTab !== 'boot' || instance.loadSavedTab() !== 'boot') throw new Error('tab persistence store failed');
instance.showTab('score');
if (instance.activeTab !== 'score' || instance.loadSavedTab() !== 'score') throw new Error('tab persistence score failed');
storage['singbox-active-tab'] = 'unknown';
if (instance.loadSavedTab() !== 'start') throw new Error('invalid saved tab should fallback to start');

// System direct tab: 9 columns, rate deltas, duration, and mobile cards.
if (!source.includes("['direct','系统直连']") || !source.includes("buildListTable('singbox-direct-table'") || !source.includes("'系统直连'")) throw new Error('direct tab/table missing');
if (!source.includes("const DIRECT_COLUMNS = [") || !source.includes("{ key:'down_rate', label:'下载速度'") || !source.includes("{ key:'duration', label:'连接时间'")) throw new Error('direct columns missing');
if (!source.includes('#singbox-direct-table{width:100% !important;min-width:780px;table-layout:fixed;margin:0}') || !source.includes('#singbox-direct-table tbody tr.singbox-direct-row{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));')) throw new Error('direct desktop/mobile table css missing');
if (!source.includes("this.directStatusLine = E('div'") || !source.includes("poll.add(this._directPoller, 2)")) throw new Error('direct status or 2s polling missing');
instance.directStatusLine = mkEl('div');
instance.directTbody = mkEl('tbody');
instance.directSamples = {};
instance.directRates = {};
instance.activeTab = 'direct';
const directFlow = {
  id:'tcp|192.168.100.23|53001|93.184.216.34|443', proto:'tcp', src:'192.168.100.23', src_port:'53001',
  dst:'93.184.216.34', dst_port:'443', device:'phone', domain:'api.example.cn',
  upload_bytes:1000, download_bytes:2000, first_seen:now - 60
};
const directData1 = { ok:true, now, accounting:true, dns:true, total_flows:1, shown_flows:1, truncated:false, flows:[directFlow] };
instance.ingestDirectData(directData1);
instance.renderDirectStatus(directData1);
instance.renderDirectTable();
if (instance.directTbody.children.length !== 1) throw new Error('direct row missing');
const directRow = instance.directTbody.children[0];
if (!String(directRow.attrs.class).includes('singbox-direct-row')) throw new Error('direct row class missing');
if (!textOf(directRow).includes('phone') || !textOf(directRow).includes('192.168.100.23') || !textOf(directRow).includes('api.example.cn')) throw new Error('direct device/domain missing: ' + textOf(directRow));
if (!textOf(directRow).includes('93.184.216.34') || !textOf(directRow).includes('TCP')) throw new Error('direct target/proto missing');
if (!textOf(directRow).includes('1.95 KB') || !textOf(directRow).includes('1 分 0 秒')) throw new Error('direct volume/duration wrong: ' + textOf(directRow));
if (![...walk(directRow)].filter(node => node.tagName === 'TD').every(node => node.attrs['data-label'])) throw new Error('direct mobile data-label missing');
const directData2 = Object.assign({}, directData1, {
 now:now + 2,
 flows:[Object.assign({}, directFlow, { upload_bytes:3048, download_bytes:6096 })]
});
instance.ingestDirectData(directData2);
instance.renderDirectTable();
if (instance.directTbody.children.length !== 1) throw new Error('direct rows should be reconciled in place');
const directRow2 = instance.directTbody.children[0];
if (directRow2 !== directRow) throw new Error('direct row element should be reused across renders');
if (!textOf(directRow2).includes('1 KB/s') || !textOf(directRow2).includes('2 KB/s')) throw new Error('direct rate delta wrong: ' + textOf(directRow2));
if (instance.directRates[directFlow.id].down !== 2048) throw new Error('direct down rate math wrong');
instance.directData = { ok:true, now, accounting:true, dns:true, flows:[] };
instance.renderDirectTable();
if (instance.directTbody.children.length !== 1 || !String(instance.directTbody.children[0].attrs.class).includes('singbox-direct-row')) throw new Error('transient empty snapshot should keep previous rows');
instance.renderDirectTable();
if (instance.directTbody.children.length !== 1 || !String(instance.directTbody.children[0].attrs.class).includes('singbox-direct-empty')) throw new Error('direct empty row missing after two empty snapshots');

// Best-node list: toggle, back arrow, toast, voting threshold, and optional badges in the default list.
if (!source.includes("'singbox-score-best-btn singbox-score-best-pc'") || !source.includes("'singbox-score-best-btn singbox-score-best-mobile'")) throw new Error('best node buttons missing');
if (!source.includes("E('span', {}, '统计范围'), this.scoreRange, this.scoreBestBtnMobile, this.scoreBestBadgeToggleLabelMobile")) throw new Error('mobile best button and checkbox should sit right of statistics range');
if (!source.includes("[this.scoreFilterBtn, this.scoreFilterResetBtn, this.scoreBestBtn]")) throw new Error('desktop best button should sit right of filter and reset');
if (!source.includes("'class':'singbox-score-best-toggle'") || !source.includes('始终显示「最佳」徽章') || source.includes('默认列表显示「最佳」徽章')) throw new Error('best badge checkbox label wrong');
if (!source.includes("this.scoreBestBadgeToggleLabelMobile = E('label', { 'class':'singbox-score-best-toggle singbox-score-best-toggle-mobile', title:'始终显示「最佳」徽章' }, [this.scoreBestBadgeToggleMobile])") || !source.includes("E('span', { 'class':'singbox-score-best-toggle-text' }, '始终显示「最佳」徽章')")) throw new Error('mobile badge checkbox should hide the label text');
if (!source.includes('linear-gradient(135deg,#fff3b0 0%,#f7c948 55%,#e9a90c 100%)') || !source.includes('.singbox-score-best-badge{')) throw new Error('golden best badge css missing');
if (!source.includes('.singbox-score-best-mobile{display:none}') || !source.includes('.singbox-score-best-pc{display:none !important}') || !source.includes('.singbox-score-best-mobile{display:inline-flex !important;')) throw new Error('responsive best button css missing');
if (!source.includes('#singbox-score-toolbar .singbox-score-best-pc{width:105px !important;background:linear-gradient(135deg,#fff3b0 0%,#f7c948 55%,#e9a90c 100%) !important;') || source.includes('singbox-score-best-pc[data-best-view="1"]') || source.includes('.singbox-score-best-btn[data-best-view="1"]')) throw new Error('desktop best button should stay gold before and after toggle');
if (!source.includes("button.replaceChildren(view ? '返回节点列表' : '查看最佳节点');") || source.includes('makeBackArrowIcon')) throw new Error('best button should only change its text');
if (!source.includes('#singbox-score-toolbar .singbox-score-filter-btns>.btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:38px;min-height:38px;padding:0 13px;margin:0;font-size:12.8px;line-height:1;white-space:nowrap;flex:0 0 auto}')) throw new Error('filter and best buttons should share height and padding');
if (!source.includes('.singbox-score-best-toggle>input{position:static !important;top:auto !important;right:auto !important;width:16px !important;height:16px !important;margin:0 !important;')) throw new Error('best checkbox should not inherit Argon label input offset');
if (!source.includes('#singbox-score-toolbar .singbox-score-range-row>.singbox-select{flex:1 1 0;min-width:0;width:auto !important;max-width:100%}') || !source.includes('.singbox-score-best-toggle-mobile{display:inline-flex !important;align-items:center;justify-content:center;box-sizing:border-box;flex:0 0 auto;width:16px;min-width:16px;height:42px;min-height:42px;padding:0;margin:0;')) throw new Error('mobile best checkbox should sit right of best button and align right edge');
if (!source.includes("#singbox-score-toolbar .singbox-score-best-mobile{box-sizing:border-box !important;width:90px !important;height:42px !important;min-height:42px !important;padding:0 !important;") || !(90 + 6 + 16 === 112)) throw new Error('mobile best button and filter group should share the same right-side width');
if (!source.includes('.singbox-score-toolbar-left>.singbox-score-filter-row>.singbox-score-best-toggle{display:none !important}') || !source.includes('.singbox-score-best-toggle-mobile{display:none}')) throw new Error('desktop/mobile best checkboxes should toggle visibility');

{
 const savedScoreData = instance.scoreData;
 const bestA = Object.assign({}, normal, { key:'uuid-a', uuid:'uuid-a', name:'Best-A', score:100, stars:5, best:1, best_rank:1 });
 const bestB = Object.assign({}, normal, { key:'uuid-b', uuid:'uuid-b', server:'10.0.0.2', name:'Best-B', score:95, stars:5, current:180, best:1, best_rank:2 });
 const bestC = Object.assign({}, normal, { key:'uuid-c', uuid:'uuid-c', server:'10.0.0.3', name:'Best-C', score:91, stars:5, current:210, best:1, best_rank:3 });
 const otherD = Object.assign({}, normal, { key:'uuid-d', uuid:'uuid-d', server:'10.0.0.4', name:'Other-D', score:80, stars:4, current:300, best:0, best_rank:0 });
 const bestData = { ok:true, generated_at:now, range:86400, bucket:900, last_round:now, best_ready:true, best_count:3, best_min_rounds:3, best_min_probes:9, best_keys:['uuid-a','uuid-b','uuid-c'], nodes:[otherD, bestC, bestA, bestB] };
 instance.scoreBestBtn = mkEl('button');
 instance.scoreBestBtnMobile = mkEl('button');
 instance.scoreBestBadgeToggle = mkEl('input');
 instance.scoreBestBadgeToggleLabel = mkEl('label');
 instance.scoreBestBadgeToggleMobile = mkEl('input');
 instance.scoreBestBadgeToggleLabelMobile = mkEl('label');
 instance.scoreBestView = false;
 instance.scoreShowBestBadge = false;
 instance.scoreData = bestData;
 const bestRowNames = () => instance.scoreTbody.children.map(row => {
  const nameEl = [...walk(row)].find(node => String((node.attrs || {}).class || '') === 'singbox-score-name');
  return nameEl ? textOf(nameEl) : '';
 }).join(',');
 const rowBadges = row => [...walk(row)].filter(node => String((node.attrs || {}).class || '') === 'singbox-score-best-badge');
 const tableBadgeCount = () => instance.scoreTbody.children.reduce((sum, row) => sum + rowBadges(row).length, 0);
 instance.renderScoreTable();
 if (bestRowNames() !== 'Other-D,Best-C,Best-A,Best-B') throw new Error('default best test order wrong: ' + bestRowNames());
 if (tableBadgeCount() !== 0) throw new Error('best badges should be hidden by default');
 if (instance.scoreBestBtn.attrs['data-best-view'] !== '0' || textOf(instance.scoreBestBtn) !== '查看最佳节点') throw new Error('best button default state wrong');
 if (instance.scoreBestBadgeToggle.disabled) throw new Error('badge checkbox should be enabled when best nodes are ready');

 instance.toggleScoreBestView();
 if (!instance.scoreBestView) throw new Error('best view should activate');
 if (!instance.lastToast || instance.lastToast.type !== 'success' || instance.lastToast.message !== '已切换到最佳节点列表，再次点击返回原始节点评分列表') throw new Error('enter best view toast wrong: ' + JSON.stringify(instance.lastToast));
 if (bestRowNames() !== 'Best-A,Best-B,Best-C') throw new Error('best view should show top 3 in rank order: ' + bestRowNames());
 if (tableBadgeCount() !== 3) throw new Error('best view should show badge on all three rows');
 instance.scoreTbody.children.forEach((row, index) => {
  const badges = rowBadges(row);
  if (badges.length !== 1 || textOf(badges[0]) !== '最佳' || !String(badges[0].attrs.title || '').includes('最佳节点第 ' + (index + 1) + ' 名')) throw new Error('best badge wrong: ' + JSON.stringify(badges));
 });
 if (!textOf(instance.scoreFilterHint).includes('共 3 个最佳节点')) throw new Error('best view hint wrong: ' + textOf(instance.scoreFilterHint));
 for (const button of [instance.scoreBestBtn, instance.scoreBestBtnMobile]) {
  if (button.attrs['data-best-view'] !== '1' || button.attrs['aria-label'] !== '返回原始节点评分列表') throw new Error('best button back state attrs wrong');
  if (textOf(button) !== '返回节点列表') throw new Error('best button should only change text in best view');
  if ([...walk(button)].some(node => node.tagName === 'SVG')) throw new Error('best button should not render back arrow icon');
 }

 instance.scoreFilterInput.value = 'Best-B';
 instance.applyScoreFilter();
 if (bestRowNames() !== 'Best-B' || !textOf(instance.scoreFilterHint).includes('匹配 1 个节点')) throw new Error('best view filtering failed: ' + bestRowNames());
 instance.resetScoreFilter();

 instance.toggleScoreBestView();
 if (instance.scoreBestView) throw new Error('best view should deactivate');
 if (!instance.lastToast || instance.lastToast.type !== 'success' || instance.lastToast.message !== '已恢复默认列表') throw new Error('leave best view toast wrong: ' + JSON.stringify(instance.lastToast));
 if (bestRowNames() !== 'Other-D,Best-C,Best-A,Best-B') throw new Error('default list not restored: ' + bestRowNames());
 if (tableBadgeCount() !== 0) throw new Error('default list badges should stay hidden when unchecked');
 for (const button of [instance.scoreBestBtn, instance.scoreBestBtnMobile]) {
  if (button.attrs['data-best-view'] !== '0' || textOf(button) !== '查看最佳节点' || button.attrs['aria-label'] !== '查看最佳节点列表') throw new Error('best button default label not restored');
  if ([...walk(button)].some(node => node.tagName === 'SVG')) throw new Error('best button should stay text-only after leaving best view');
 }

 instance.scoreBestBadgeToggle.checked = true;
 instance.onScoreBestBadgeChange(true);
 if (!instance.scoreShowBestBadge || !instance.scoreBestBadgeToggle.checked || !instance.scoreBestBadgeToggleMobile.checked) throw new Error('badge checkbox state not stored');
 if (bestRowNames() !== 'Other-D,Best-C,Best-A,Best-B' || tableBadgeCount() !== 3) throw new Error('checked badge should appear only on three best nodes in default list');
 instance.scoreTbody.children.forEach(row => {
  const name = textOf([...walk(row)].find(node => String((node.attrs || {}).class || '') === 'singbox-score-name'));
  const count = rowBadges(row).length;
  if ((name === 'Other-D' && count !== 0) || (name !== 'Other-D' && count !== 1)) throw new Error('default best badge placement wrong for ' + name);
 });
 instance.onScoreBestBadgeChange(false);
 if (instance.scoreShowBestBadge || tableBadgeCount() !== 0) throw new Error('unchecking badge toggle should hide badges');

 instance.scoreData = { ok:true, generated_at:now, range:86400, bucket:900, last_round:now, best_ready:false, best_count:3, best_min_rounds:3, best_min_probes:9, best_keys:[], nodes:[normal, missing, failed] };
 instance.renderScoreTable();
 if (!instance.scoreBestBadgeToggle.disabled || !instance.scoreBestBadgeToggleMobile.disabled || instance.scoreBestBadgeToggleLabel.attrs['data-disabled'] !== '1' || instance.scoreBestBadgeToggleLabelMobile.attrs['data-disabled'] !== '1') throw new Error('badge checkbox should disable when samples are insufficient');
 instance.toggleScoreBestView();
 if (instance.scoreBestView) throw new Error('best view should not open with insufficient samples');
 if (!instance.lastToast || instance.lastToast.type !== 'error' || !instance.lastToast.message.includes('样本不足') || !instance.lastToast.message.includes('3 轮')) throw new Error('insufficient sample toast wrong: ' + JSON.stringify(instance.lastToast));
 if (bestRowNames() !== 'Node-A,Node-B,Node-F') throw new Error('insufficient sample click changed default list');

 instance.scoreBestView = true;
 instance.renderScoreTable();
 if (!textOf(instance.scoreTbody).includes('最佳节点样本不足')) throw new Error('best view insufficient message missing: ' + textOf(instance.scoreTbody));
 // Force a final verification table with old best-view left reset by the previous rendering.
 instance.lastToast = null;
 instance.toggleScoreBestView();
 if (instance.scoreBestView || !instance.lastToast || instance.lastToast.message !== '已恢复默认列表') throw new Error('empty best view should still allow returning');

 instance.scoreBestBtn = null;
 instance.scoreBestBtnMobile = null;
 instance.scoreBestBadgeToggle = null;
 instance.scoreBestBadgeToggleLabel = null;
 instance.scoreBestBadgeToggleMobile = null;
 instance.scoreBestBadgeToggleLabelMobile = null;
 instance.scoreBestView = false;
 instance.scoreShowBestBadge = false;
 instance.scoreData = savedScoreData;
 instance.renderScoreTable();
}

async function runAsyncTests() {
  const toast = instance.showToast('更新成功', 'success');
  if (!instance.lastToast || instance.lastToast.message !== '更新成功' || instance.lastToast.type !== 'success') throw new Error('toast state missing');
  if (!toast || !String(toast.attrs.class || '').includes('singbox-toast-success') || !textOf(toast).includes('更新成功')) throw new Error('toast element wrong');
  const toastSvgs = [...walk(toast)].filter(node => node.tagName === 'SVG');
  if (toastSvgs.length !== 1 || toastSvgs[0].children.length !== 2) throw new Error('toast success icon missing');
  const errorToast = instance.showToast('更新失败', 'error');
  if (!String(errorToast.attrs.class || '').includes('singbox-toast-error')) throw new Error('error toast class missing');
  const wrap = domById['singbox-toast-wrap'];
  if (!wrap || wrap.children.length < 2) throw new Error('toast container missing');

  instance.refresh = () => {};
  instance.log = () => {};
  instance.busy = false;
  rpcHandlers.update = async () => ({ ok: true });
  rpcHandlers.status = async () => ({ ok: true });
  rpcHandlers.profiles = async () => ({ ok: true, profiles: [] });
  const updated = await instance.call('update', ['cfg']);
  if (!updated || !updated.ok) throw new Error('call update failed');
  if (instance.lastToast.message !== '更新成功' || instance.lastToast.type !== 'success') throw new Error('update toast wrong: ' + JSON.stringify(instance.lastToast));
  rpcHandlers.update = async () => ({ ok: false, error: '更新失败' });
  instance.busy = false;
  const failedUpdate = await instance.call('update', ['cfg']);
  if (failedUpdate !== null) throw new Error('failed call should return null');
  if (instance.lastToast.message !== '更新失败' || instance.lastToast.type !== 'error') throw new Error('update error toast wrong');

  instance.logData = { client: 'line\n', core: '' };
  instance.logKind = 'client';
  instance.logText = mkEl('pre');
  instance.clientLevel = { value: 'info' };
  instance.coreLevel = { value: 'info' };
  instance.busy = false;
  rpcHandlers.log_clear = async () => ({ ok: true });
  await instance.clearLog();
  if (instance.lastToast.message !== '清空成功' || instance.lastToast.type !== 'success') throw new Error('clear log toast wrong');
  rpcHandlers.log_clear = async () => ({ ok: false, error: '清空失败' });
  await instance.clearLog();
  if (instance.lastToast.message !== '清空失败' || instance.lastToast.type !== 'error') throw new Error('clear log error toast wrong');

  instance.scoreStatus = { ok: true, available: true, enabled: 1, running: 0, last_round: now, interval_sec: 60, threads: 2, total_nodes: 3, present_nodes: 2, missing_nodes: 1, active: [], live: [] };
  instance.scoreData = { ok: true, generated_at: now, range: 86400, bucket: 900, last_round: now, nodes: [normal, missing, failed] };
  instance.scoreDataRange = 86400;
  instance.scoreRange = { value: '86400' };
  instance.scoreLastRound = now;
  instance.scoreLive = {};
  instance.scoreActive = new Set();
  instance.scorePending = {};
  instance.scoreTestInFlight = {};
  instance.scoreActionBusy = false;
  instance.scoreSortKey = null;
  instance.scoreSortDir = 0;
  instance.scoreFilterQuery = '';
  instance.scoreTbody = mkEl('tbody');
  instance.renderScoreTable();

  instance.scoreLive = { 'uuid-a': { ok: 3, current: 888, ff: 0, to: 0, ts: now + 5 } };
  instance.renderScoreTable();
  if (!textOf(instance.scoreTbody.children[0]).includes('888ms')) throw new Error('live latency override missing');
  instance.scoreLive = {};
  instance.scoreActive = new Set(['uuid-a']);
  instance.renderScoreTable();
  if (![...walk(instance.scoreTbody.children[0])].some(node => String((node.attrs || {}).class || '').includes('singbox-score-spinner'))) throw new Error('active node spinner missing');
  if (textOf(instance.scoreTbody.children[0].children[6]).includes('150ms')) throw new Error('spinner should replace latency');
  instance.scoreActive = new Set();

  const testNodeCalls = [];
  rpcHandlers.score_test_node = async key => { testNodeCalls.push(key); return { ok: true, started: true }; };
  instance.renderScoreTable();
  const curCell = instance.scoreTbody.children[0].children[6];
  let stopped = false;
  curCell.attrs.click({ stopPropagation: () => { stopped = true; } });
  await new Promise(resolve => setImmediate(resolve));
  if (!stopped) throw new Error('latency click should stop row propagation');
  if (testNodeCalls.join(',') !== 'uuid-a') throw new Error('single node test not requested: ' + testNodeCalls.join(','));
  if (!instance.scorePending['uuid-a']) throw new Error('single node pending missing');
  if (![...walk(instance.scoreTbody.children[0])].some(node => String((node.attrs || {}).class || '').includes('singbox-score-spinner'))) throw new Error('pending node spinner missing');
  if (instance.lastToast.message !== '已开始测速' || instance.lastToast.type !== 'success') throw new Error('single node test toast wrong');

  const updatedNormal = Object.assign({}, normal, { current: 210, current_ts: now + 10, availability: 66.7, avg: 300, rounds: 5, probes: 15, ok_probes: 10, score: 76, stars: 3 });
  rpcHandlers.score_status = async () => ({ ok: true, available: true, enabled: 1, running: 0, last_round: now, interval_sec: 60, threads: 2, total_nodes: 3, present_nodes: 2, missing_nodes: 1, active: [], live: [['uuid-a', 3, 210, 0, 0, now + 10]] });
  rpcHandlers.score_data = async () => ({ ok: true, generated_at: now + 10, range: 86400, bucket: 900, last_round: now + 10, nodes: [updatedNormal, missing, failed] });
  await instance.pollScore();
  if (instance.scorePending['uuid-a']) throw new Error('pending should resolve after live update');
  if (!textOf(instance.scoreTbody.children[0]).includes('210ms')) throw new Error('latency not updated after test');
  if (textOf(instance.scoreTbody.children[0].children[4]) !== '76' || !textOf(instance.scoreTbody.children[0].children[5]).includes('66.7%') || !textOf(instance.scoreTbody.children[0].children[7]).includes('300ms')) throw new Error('single node test should refresh score reference columns');
  if ([...walk(instance.scoreTbody.children[0])].some(node => String((node.attrs || {}).class || '').includes('singbox-score-spinner'))) throw new Error('spinner should clear after test');

  {
    const savedData = instance.scoreData;
    const savedLive = instance.scoreLive;
    const savedActive = instance.scoreActive;
    const oldCfg = Object.assign({}, normal, { key: 'old', server: '10.0.0.9', present: 0, config_id: 'cfgA' });
    const newCfg = Object.assign({}, normal, { key: 'new', server: '10.0.0.9', present: 1, config_id: 'cfgB', current: null, current_ts: 0, current_ok: 0 });
    instance.scoreData = { ok: true, generated_at: now, range: 86400, bucket: 900, last_round: now, nodes: [oldCfg, newCfg] };
    instance.scoreLive = { old: { ok: 3, current: 111, ff: 0, to: 0, ts: now + 100 } };
    instance.scoreActive = new Set(['old']);
    instance.renderScoreTable();
    if (textOf(instance.scoreTbody.children[0]).includes('111ms') || [...walk(instance.scoreTbody.children[0])].some(node => String((node.attrs || {}).class || '').includes('singbox-score-spinner'))) throw new Error('inactive config row must not receive live or testing state');
    if (textOf(instance.scoreTbody.children[1]).includes('111ms')) throw new Error('live result leaked across configs');
    instance.scoreActive = new Set();
    instance.scoreLive['new'] = { ok: 3, current: 222, ff: 0, to: 0, ts: now + 200 };
    instance.renderScoreTable();
    if (textOf(instance.scoreTbody.children[0]).includes('222ms') || !textOf(instance.scoreTbody.children[1]).includes('222ms')) throw new Error('config-scoped live result mismatch');
    instance.scoreData = savedData;
    instance.scoreLive = savedLive;
    instance.scoreActive = savedActive;
    instance.renderScoreTable();
  }

  {
    let staleCalls = 0;
    const staleNode = Object.assign({}, normal, { current: 222, current_ts: now + 20, score: 88, stars: 5 });
    const staleStatus = { ok: true, available: true, enabled: 1, running: 0, last_round: now, interval_sec: 60, threads: 2, total_nodes: 3, present_nodes: 2, missing_nodes: 1, active: [], live: [] };
    rpcHandlers.score_status = async () => staleStatus;
    rpcHandlers.score_data = async () => { staleCalls++; return { ok: true, generated_at: now + 20, range: 86400, bucket: 900, last_round: now, nodes: [staleNode, missing, failed] }; };
    instance.scoreStatus = staleStatus;
    instance.scoreLastRound = now;
    instance.scoreData = { ok: true, generated_at: now, range: 86400, bucket: 900, last_round: now, nodes: [normal, missing, failed] };
    instance.scoreDataRange = 86400;
    instance.scoreDataLoadedAt = Date.now() - 20000;
    instance.scorePending = {};
    instance.scoreActive = new Set();
    await instance.pollScore();
    if (staleCalls !== 1) throw new Error('stale score data should reload: ' + staleCalls);
    if (!textOf(instance.scoreTbody.children[0]).includes('222ms')) throw new Error('stale score data not refreshed: ' + textOf(instance.scoreTbody.children[0]));
  }

  let runCalls = 0;
  rpcHandlers.score_run = async () => { runCalls++; return { ok: true, started: true }; };
  instance.scoreStatus = { ok: true, available: true, enabled: 1, running: 1, last_round: now, interval_sec: 60, threads: 2, total_nodes: 3, present_nodes: 2, missing_nodes: 1, active: [], live: [] };
  instance.scoreActionBusy = false;
  instance.scoreRunPendingAt = 0;
  await instance.scoreRun();
  if (runCalls !== 0) throw new Error('run should be ignored while running');
  if (!instance.lastToast || !instance.lastToast.message.includes('测速正在进行中') || instance.lastToast.type !== 'error') throw new Error('clicking run while running should toast');
  instance.scoreStatus.running = 0;
  rpcHandlers.score_run = async () => ({ ok: false, error: '测速正在进行中' });
  instance.lastToast = null;
  await instance.scoreRun();
  if (!instance.lastToast || !instance.lastToast.message.includes('测速正在进行中') || instance.lastToast.type !== 'error') throw new Error('run conflict should toast');
  if (instance.scoreRunPendingAt) throw new Error('run conflict should not set pending');
  rpcHandlers.score_run = async () => ({ ok: true, started: true });
  await instance.scoreRun();
  if (!instance.lastToast || instance.lastToast.message !== '已开始测速' || instance.lastToast.type !== 'success') throw new Error('run start toast wrong');
  if (!instance.scoreRunPendingAt) throw new Error('run pending timestamp missing');
  instance.scoreRunPendingAt = 0;

  let confirmCalled = false;
  const prevConfirm = context.window.confirm;
  context.window.confirm = () => { confirmCalled = true; return true; };
  let deleteRunCalls = 0;
  rpcHandlers.score_run = async () => { deleteRunCalls++; return { ok: true, started: true }; };
  rpcHandlers.score_delete_missing = async () => ({ ok: true, deleted: 1 });
  rpcHandlers.score_status = async () => ({ ok: true, available: true, enabled: 1, running: 1, last_round: now, interval_sec: 60, threads: 2, total_nodes: 1, present_nodes: 1, missing_nodes: 0, active: [], live: [] });
  rpcHandlers.score_data = async () => ({ ok: true, generated_at: now, range: 86400, bucket: 900, last_round: now, nodes: [normal] });
  instance.scoreStatus = { ok: true, available: true, enabled: 1, running: 1, last_round: now, interval_sec: 60, threads: 2, total_nodes: 2, present_nodes: 1, missing_nodes: 1, active: [], live: [] };
  instance.scoreData = { ok: true, generated_at: now, range: 86400, bucket: 900, last_round: now, nodes: [normal, missing] };
  instance.scoreLastRound = now;
  instance.scoreActionBusy = false;
  await instance.scoreDeleteMissing();
  context.window.confirm = prevConfirm;
  if (confirmCalled) throw new Error('cleanup should not ask for confirmation');
  if (deleteRunCalls !== 0) throw new Error('cleanup should not trigger speed test');
  if (!instance.lastToast || !instance.lastToast.message.includes('已清理 1') || instance.lastToast.type !== 'success') throw new Error('cleanup toast wrong: ' + JSON.stringify(instance.lastToast));
  if (!instance.scoreData.nodes || instance.scoreData.nodes.length !== 1) throw new Error('cleanup did not reload data');

  let savedArgs = null;
  modal = null;
  instance.scoreStatus = { ok: true, available: true, enabled: 1, url: 'https://example.com/x', timeout_ms: 9000, interval_sec: 900, threads: 4, start_time: '19:00', end_time: '23:00', total_nodes: 1, present_nodes: 1, missing_nodes: 0 };
  instance.openScoreSettings();
  const settingsSelect = findCustomSelect(modal.content[0], 'score-interval');
  settingsSelect.value = '15';
  const settingsInputs = [...walk(modal.content[0])].filter(node => node.tagName === 'INPUT');
  rpcHandlers.score_save_settings = async (...args) => { savedArgs = args; return { ok: true }; };
  rpcHandlers.score_status = async () => ({ ok: true, available: true, enabled: 1, url: 'http://example.com/204', timeout_ms: 9000, interval_sec: 15, threads: 4, start_time: '19:00', end_time: '23:00', total_nodes: 1, present_nodes: 1, missing_nodes: 0 });
  settingsInputs[0].value = 'not-a-url';
  modal.content[1].children[2].attrs.click();
  await new Promise(resolve => setImmediate(resolve));
  if (savedArgs) throw new Error('invalid settings url should be rejected');
  if (!instance.lastToast || instance.lastToast.type !== 'error') throw new Error('invalid url toast missing');
  settingsInputs[0].value = 'http://example.com/204';
  settingsInputs[2].value = '25:00';
  modal.content[1].children[2].attrs.click();
  await new Promise(resolve => setImmediate(resolve));
  if (savedArgs) throw new Error('invalid settings time should be rejected');
  if (!instance.lastToast || instance.lastToast.type !== 'error') throw new Error('invalid time toast missing');
  settingsInputs[2].value = '19:00';
  modal.content[1].children[2].attrs.click();
  await new Promise(resolve => setImmediate(resolve));
  if (!savedArgs || savedArgs[1] !== 'http://example.com/204' || savedArgs[3] !== 15 || savedArgs[5] !== '19:00' || savedArgs[6] !== '23:00') throw new Error('settings should accept http url and save interval seconds/time window: ' + JSON.stringify(savedArgs));
  if (instance.lastToast.message !== '测速 URL 已保存，需重启 SingBox 后生效' || instance.lastToast.type !== 'success') throw new Error('settings url change toast wrong');
  modal = null;
  instance.openScoreSettings();
  modal.content[1].children[2].attrs.click();
  await new Promise(resolve => setImmediate(resolve));
  if (instance.lastToast.message !== '保存成功' || instance.lastToast.type !== 'success') throw new Error('settings unchanged save toast wrong');

  instance.saved = { active_config: 'cfg', auto_update: '0', update_cron: '0 9 * * *', startup_delay: '10', boot: '1', score_enabled: '0' };
  instance.profileSelect = { value: 'cfg' };
  instance.profiles = [{ id: 'cfg', name: '测试', source: 'local' }];
  instance.auto = { checked: false };
  instance.times = { value: '0 9 * * *' };
  instance.delay = { value: '10' };
  instance.boot = { checked: true };
  instance.scoreMasterToggle = { checked: false };
  instance.state = { state: 'stopped', actual: 'cfg' };
  instance.refresh = () => {};
  instance.setBusy = () => {};
  instance.updateDraftIndicator = () => {};
  instance.busy = false;
  rpcHandlers.save = async () => ({ ok: true });
  rpcHandlers.status = async () => ({ ok: true });
  rpcHandlers.profiles = async () => ({ ok: true, profiles: [] });
  rpcHandlers.score_status = async () => ({ ok: true, available: true, enabled: 0, interval_sec: 60, threads: 2, total_nodes: 0, present_nodes: 0, missing_nodes: 0 });
  rpcHandlers.score_data = async () => ({ ok: true, generated_at: now, range: 86400, bucket: 900, last_round: 0, nodes: [] });
  const savedResult = await instance.handleSave();
  if (!savedResult || !savedResult.ok || instance.lastToast.message !== '保存成功' || instance.lastToast.type !== 'success') throw new Error('save toast wrong');

  let updateRestartCalls = 0;
  instance.busy = false;
  instance.state = { ok: true, state: 'running', selected: 'cfg', actual: 'cfg' };
  instance.profiles = [{ id: 'cfg', name: '测试', source: 'local' }];
  rpcHandlers.update_restart = async () => { updateRestartCalls++; return { ok: false, error: '当前配置为本地文件，无法更新配置并重启' }; };
  const localRestart = await instance.updateRestart();
  if (localRestart !== null || updateRestartCalls !== 0 || !instance.lastToast || instance.lastToast.type !== 'error' || !instance.lastToast.message.includes('本地文件')) throw new Error('local config update-restart should be rejected');
  instance.busy = false;
  instance.profiles = [{ id: 'cfg', name: '测试', source: 'subscription', url: 'https://example.invalid/sub' }];
  rpcHandlers.status = async () => ({ ok: true, state: 'running', selected: 'cfg', actual: 'cfg', enabled: 1 });
  rpcHandlers.profiles = async () => ({ ok: true, profiles: instance.profiles });
  rpcHandlers.update_restart = async () => { updateRestartCalls++; return { ok: true }; };
  const okRestart = await instance.updateRestart();
  if (!okRestart || !okRestart.ok || updateRestartCalls !== 1 || instance.lastToast.message !== '更新配置文件并重启内核成功' || instance.lastToast.type !== 'success') throw new Error('update-restart success toast wrong: ' + JSON.stringify(instance.lastToast));
  instance.busy = false;
  rpcHandlers.update_restart = async () => { updateRestartCalls++; return { ok: false, error: '更新配置文件失败' }; };
  const failRestart = await instance.updateRestart();
  if (failRestart !== null || updateRestartCalls !== 2 || instance.lastToast.message !== '更新配置文件失败' || instance.lastToast.type !== 'error') throw new Error('update-restart failure toast wrong');
}

runAsyncTests().then(() => {
  console.log('UI score tests passed');
}).catch(error => {
  console.error(error && error.stack || error);
  process.exit(1);
});
