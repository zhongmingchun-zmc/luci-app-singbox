'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repo = path.resolve(__dirname, '..');
let exported = null;

function mkEl(tag, attrs, children) {
 const el = {
  tagName: String(tag).toUpperCase(),
  attrs: Object.assign({}, attrs || {}),
  children: [],
  style: {},
  textContent: '',
  disabled: false,
  value: '',
  appendChild(child) { this.children.push(child); return child; },
  replaceChildren(...items) { this.children = items; },
  setAttribute(key, value) { this.attrs[key] = value; },
  blur() {}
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
  if (typeof child === 'object') el.children.push(child);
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

const context = {
 view: { extend: obj => { exported = obj; return obj; } },
 rpc: { declare: () => async () => ({ ok: true }) },
 ui: { showModal() {}, hideModal() {}, showIndicator() {}, hideIndicator() {} },
 poll: { add() {}, remove() {} },
 uci: { load: async () => [], unload() {}, get: () => null },
 L: {},
 _: value => value,
 E: mkEl,
 document: {
  getElementById: () => null,
  head: mkEl('head'),
  body: mkEl('body'),
  createElementNS: (ns, tag) => mkEl(tag)
 },
 window: {
  confirm: () => true,
  location: { hostname: 'router' },
  localStorage: { getItem: () => null, setItem() {} }
 }
};
const source = fs.readFileSync(path.join(repo, 'luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js'), 'utf8');
vm.runInNewContext('(function(){\n' + source + '\n})()', context);

const future = new Date(2030, 0, 15, 12, 0, 0);
const futureTs = Math.floor(future.getTime() / 1000);
const past = new Date(2020, 0, 1, 12, 0, 0);
const pastTs = Math.floor(past.getTime() / 1000);
const profiles = [
 { id:'sub', name:'订阅配置', source:'subscription', updated:'2026-12-20 22:00:00', format:'JSON', size:4096, upload:1073741824, download:2147483648, total:10737418240, expire:futureTs, traffic_updated:'2026-12-20 22:00:00' },
 { id:'unlimited', name:'不限流量', source:'subscription', updated:'2026-12-20 21:00:00', format:'JSON', size:2048, upload:100, download:200, total:0, expire:0, traffic_updated:'2026-12-20 21:00:00' },
 { id:'missing', name:'无响应头', source:'subscription', updated:'', format:'JSON', size:1024, upload:null, download:null, total:null, expire:null, traffic_updated:'' },
 { id:'local', name:'本地配置', source:'local', updated:'2026-12-19 10:00:00', format:'YAML', size:1536, upload:null, download:null, total:null, expire:null, traffic_updated:'' },
 { id:'expired', name:'已过期订阅', source:'subscription', updated:'2026-12-18 09:00:00', format:'JSON', size:512, upload:100, download:200, total:1000, expire:pastTs, traffic_updated:'2026-12-18 09:00:00' }
];

const instance = Object.create(exported);
instance.busy = false;
instance.state = { state:'running', selected:'sub', actual:'sub' };
instance.saved = { active_config:'sub', auto_update:'0', update_cron:'0 9,19 * * *', startup_delay:'10', boot:'1', score_enabled:'0' };
instance.profileSelect = { value:'sub', setOptions() {} };
instance.profileRows = mkEl('tbody');
instance.profileStatusLine = mkEl('div');
instance.stateLine = mkEl('div');
instance.last = mkEl('p');
instance.startButton = mkEl('button');
instance.changedDraftFields = () => [];
instance.applyStateToControls = () => {};
instance.profileModal = () => {};
instance.call = () => {};

const cellByClass = (row, cls) => row.children.find(cell => String((cell.attrs || {}).class || '').split(' ').includes(cls));

instance.refresh({ ok:true, state:'running', selected:'sub', actual:'sub' }, { ok:true, profiles }, false);
if (instance.profileRows.children.length !== profiles.length) throw new Error('expected one profile row per profile');
const [subRow, unlimitedRow, missingRow, localRow, expiredRow] = instance.profileRows.children;
for (const row of instance.profileRows.children) {
 if (!String(row.attrs.class || '').includes('singbox-profile-row')) throw new Error('profile card row class missing');
 if (row.children.length !== 8) throw new Error('profile row should render 8 cells');
}
for (const label of ['来源类型', '文件类型', '文件大小', '流量', '到期时间', '最近更新']) {
 if (!source.includes("'" + label + "'")) throw new Error('profile table header missing: ' + label);
}
const statusText = textOf(instance.profileStatusLine);
if (!statusText.includes('配置：5（链接 4，本地 1）') || !statusText.includes('当前配置：订阅配置')) throw new Error('profile status line wrong: ' + statusText);

const trafficWrapOf = row => cellByClass(row, 'singbox-profile-cell-traffic').children[0];
const trafficTextOf = row => {
 const wrap = trafficWrapOf(row);
 const text = wrap.children.find(c => String((c.attrs || {}).class || '').includes('singbox-profile-traffic-text')) || wrap;
 return textOf(text);
};
const trafficRingOf = row => trafficWrapOf(row).children.find(c => String(c.tagName || '').toUpperCase() === 'SVG') || null;

const subName = cellByClass(subRow, 'singbox-profile-cell-name');
if (textOf(subName) !== '订阅配置') throw new Error('profile name wrong: ' + textOf(subName));
const subSource = cellByClass(subRow, 'singbox-profile-cell-source');
if (subSource.attrs['data-label'] !== '来源类型' || textOf(subSource) !== '链接' || !String(subSource.children[0].attrs.class).includes('is-link')) throw new Error('subscription source badge wrong');
if (textOf(cellByClass(subRow, 'singbox-profile-cell-format')) !== 'JSON') throw new Error('subscription format wrong');
if (textOf(cellByClass(subRow, 'singbox-profile-cell-size')) !== '4 KB') throw new Error('subscription size wrong');
const subTraffic = cellByClass(subRow, 'singbox-profile-cell-traffic');
if (subTraffic.attrs['data-label'] !== '流量' || trafficTextOf(subRow) !== '3 GB / 10 GB') throw new Error('traffic text wrong: ' + trafficTextOf(subRow));
const subTrafficTitle = trafficWrapOf(subRow).attrs.title || '';
if (!subTrafficTitle.includes('已用 3 GB') || !subTrafficTitle.includes('上传 1 GB') || !subTrafficTitle.includes('下载 2 GB') || !subTrafficTitle.includes('总量 10 GB') || !subTrafficTitle.includes('剩余 7 GB（70%）') || !subTrafficTitle.includes('更新于 2026-12-20 22:00:00')) throw new Error('traffic tooltip wrong: ' + subTrafficTitle);
const subRing = trafficRingOf(subRow);
if (!subRing || subRing.children[1].attrs.stroke !== '#2563eb' || textOf(subRing) !== '70%') throw new Error('traffic ring wrong');
const subExpire = cellByClass(subRow, 'singbox-profile-cell-expire');
if (subExpire.attrs['data-label'] !== '到期时间' || textOf(subExpire) !== '2030-01-15') throw new Error('expire date wrong: ' + textOf(subExpire));
if (!String(subExpire.children[0].attrs.title || '').includes('剩余') || !String(subExpire.children[0].attrs.title || '').includes('天')) throw new Error('expire tooltip wrong: ' + subExpire.children[0].attrs.title);
const subUpdated = cellByClass(subRow, 'singbox-profile-cell-updated');
if (subUpdated.attrs['data-label'] !== '最近更新' || textOf(subUpdated) !== '2026-12-20 22:00:00') throw new Error('updated time wrong');

if (trafficTextOf(unlimitedRow) !== '300 B / 不限') throw new Error('unlimited traffic should render 300 B / 不限');
if (textOf(cellByClass(unlimitedRow, 'singbox-profile-cell-expire')) !== '长期有效') throw new Error('zero expire should render 长期有效');

const missingTraffic = cellByClass(missingRow, 'singbox-profile-cell-traffic');
const missingExpire = cellByClass(missingRow, 'singbox-profile-cell-expire');
if (trafficTextOf(missingRow) !== '--' || !String(trafficWrapOf(missingRow).children[0].attrs.class || '').includes('is-empty')) throw new Error('missing traffic should render --');
if (textOf(missingExpire) !== '--' || !String(missingExpire.children[0].attrs.class).includes('is-empty')) throw new Error('missing expire should render --');

const localSource = cellByClass(localRow, 'singbox-profile-cell-source');
if (textOf(localSource) !== '本地文件' || String(localSource.children[0].attrs.class).includes('is-link')) throw new Error('local source badge wrong');
if (textOf(cellByClass(localRow, 'singbox-profile-cell-format')) !== 'YAML') throw new Error('local format wrong');
if (textOf(cellByClass(localRow, 'singbox-profile-cell-size')) !== '1.5 KB') throw new Error('local size wrong');
if (trafficTextOf(localRow) !== '--' || textOf(cellByClass(localRow, 'singbox-profile-cell-expire')) !== '--') throw new Error('local profile should not show subscription traffic');
const localActions = cellByClass(localRow, 'singbox-profile-cell-actions').children[0];
if (!localActions.children[2].disabled || localActions.children[3].disabled) throw new Error('local profile update should be disabled while delete stays available');
if (cellByClass(localRow, 'singbox-profile-cell-actions').attrs['data-label'] != null) throw new Error('mobile actions label should be hidden');
const subActions = cellByClass(subRow, 'singbox-profile-cell-actions').children[0];
if (subActions.children[2].disabled || !subActions.children[3].disabled) throw new Error('selected subscription should allow update and block delete');

const expiredExpire = cellByClass(expiredRow, 'singbox-profile-cell-expire');
if (textOf(expiredExpire) !== '2020-01-01' || !String(expiredExpire.children[0].attrs.class).includes('is-expired')) throw new Error('expired profile should be highlighted');
if (!String(expiredExpire.children[0].attrs.title || '').includes('已过期')) throw new Error('expired tooltip missing');

const colorProfiles = [
 { id:'c90', name:'剩余90%', source:'subscription', updated:'', format:'JSON', size:100, upload:50, download:50, total:1000, expire:0, traffic_updated:'2026-12-20 22:00:00' },
 { id:'c70', name:'剩余70%', source:'subscription', updated:'', format:'JSON', size:100, upload:150, download:150, total:1000, expire:0, traffic_updated:'2026-12-20 22:00:00' },
 { id:'c50', name:'剩余50%', source:'subscription', updated:'', format:'JSON', size:100, upload:250, download:250, total:1000, expire:0, traffic_updated:'2026-12-20 22:00:00' },
 { id:'c30', name:'剩余30%', source:'subscription', updated:'', format:'JSON', size:100, upload:350, download:350, total:1000, expire:0, traffic_updated:'2026-12-20 22:00:00' }
];
instance.refresh({ ok:true, state:'running', selected:'c90', actual:'c90' }, { ok:true, profiles:colorProfiles }, false);
const ringColors = colorProfiles.map((_, idx) => trafficRingOf(instance.profileRows.children[idx]).children[1].attrs.stroke);
if (ringColors.join(',') !== '#16a34a,#2563eb,#ca8a04,#dc2626') throw new Error('traffic ring colors wrong: ' + ringColors.join(','));

instance.refresh({ ok:true, state:'stopped', selected:'', actual:'' }, { ok:true, profiles:[] }, false);
if (instance.profileRows.children.length !== 1) throw new Error('empty profile state missing');
const emptyRow = instance.profileRows.children[0];
if (!String(emptyRow.attrs.class || '').includes('singbox-profile-empty') || textOf(emptyRow) !== '暂无配置') throw new Error('empty profile row wrong');
if (emptyRow.children[0].attrs.colspan !== 8) throw new Error('empty profile row colspan wrong');

if (!source.includes("buildListTable('singbox-profile-table'") || !source.includes("buildListTable('singbox-score-table'") || !source.includes('singbox-profile-panel')) throw new Error('profile list should reuse the score list component');
if (!source.includes("'.singbox-list-table{width:100% !important;min-width:960px;table-layout:fixed;margin:0}'")) throw new Error('shared list table should be widened on desktop');
if (!source.includes("['240px','72px','64px','72px','140px','136px','136px','192px']")) throw new Error('profile column widths missing');
if (!source.includes("width:1052px !important;min-width:0 !important;max-width:100% !important;table-layout:fixed")) throw new Error('profile table should use compact fixed width');
if (!source.includes("singbox-profile-panel', style:SCORE_PANEL_STYLE")) throw new Error('profile panel should match score panel height');
if (!source.includes("id:'singbox-profile-toolbar'") || !source.includes('singbox-profile-status-line')) throw new Error('profile toolbar/status alignment missing');
if (!source.includes('.singbox-profile-actions{display:flex;justify-content:center;gap:4px;flex-wrap:nowrap}') || !source.includes('.singbox-profile-actions .btn{flex:0 0 auto;margin:0 !important;padding-left:8px;padding-right:8px;white-space:nowrap}')) throw new Error('profile actions should stay on one line on desktop');
if (source.includes('#singbox-profile-table{width:760px') || source.includes('@media (max-width:960px) and (min-width:761px)')) throw new Error('legacy narrow profile table rules should be removed');
if (!source.includes('#singbox-profile-table tbody tr.singbox-profile-row{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));')) throw new Error('profile card grid css missing');
if (!source.includes('#singbox-profile-table .singbox-profile-actions{display:grid !important;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px !important;width:100%;margin:0}')) throw new Error('profile card 2x2 action grid missing');
if (!source.includes('#singbox-profile-table tbody tr.singbox-profile-row>td.singbox-profile-cell-actions{grid-column:9 / span 4;grid-row:1 / span 4;display:flex;flex-direction:column;justify-content:center;align-items:stretch}')) throw new Error('profile card actions should sit on the right and center vertically');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-traffic{grid-column:1 / span 8;grid-row:2;min-height:46px}')) throw new Error('mobile traffic row missing');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-source{grid-column:1 / span 3;grid-row:3;min-height:32px}')) throw new Error('mobile source field missing');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-format{grid-column:4 / span 2;grid-row:3;min-height:32px}')) throw new Error('mobile format field missing');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-size{grid-column:6 / span 3;grid-row:3;min-height:32px}')) throw new Error('mobile size field missing');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-expire{grid-column:1 / span 4;grid-row:4;min-height:32px}')) throw new Error('mobile expire field missing');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-updated{grid-column:5 / span 4;grid-row:4;min-height:32px;')) throw new Error('mobile updated field missing');
if (!source.includes(".singbox-profile-name{display:block;min-width:0;font-size:12px;line-height:1.4;")) throw new Error('profile card name should match score card font');
if (!source.includes('#singbox-profile-table tbody tr.singbox-profile-row>td[data-label]::before{content:attr(data-label);')) throw new Error('profile card field labels missing');
if (!source.includes('.singbox-profile-panel{height:auto !important;') || !source.includes('#singbox-profile-table-wrap{flex:0 0 auto !important;')) throw new Error('profile panel mobile height override missing');
if (!source.includes('#singbox-profile-table{display:block !important;width:100% !important;min-width:0 !important;')) throw new Error('profile card no-horizontal-scroll css missing');
if (!source.includes("modalField('链接', url)") || !source.includes("modalField('来源类型', source)")) throw new Error('profile modal labels missing');

console.log('UI profile tests passed');
