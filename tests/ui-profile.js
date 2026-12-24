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
 { id:'sub', name:'订阅配置', source:'subscription', updated:'2026-12-20 22:00:00', format:'JSON', size:4096, nodes:140, upload:1073741824, download:2147483648, total:10737418240, expire:futureTs, traffic_updated:'2026-12-20 22:00:00' },
 { id:'unlimited', name:'不限流量', source:'subscription', updated:'2026-12-20 21:00:00', format:'JSON', size:2048, nodes:12, upload:100, download:200, total:0, expire:0, traffic_updated:'2026-12-20 21:00:00' },
 { id:'missing', name:'无响应头', source:'subscription', updated:'', format:'JSON', size:1024, nodes:3, upload:null, download:null, total:null, expire:null, traffic_updated:'' },
 { id:'local', name:'本地配置', source:'local', updated:'2026-12-19 10:00:00', format:'YAML', size:1536, nodes:7, upload:null, download:null, total:null, expire:null, traffic_updated:'' },
 { id:'expired', name:'已过期订阅', source:'subscription', updated:'2026-12-18 09:00:00', format:'JSON', size:512, nodes:9, upload:100, download:200, total:1000, expire:pastTs, traffic_updated:'2026-12-18 09:00:00' }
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
 if (row.children.length !== 13) throw new Error('profile row should render 13 cells');
}
for (const label of ['来源类型', '文件类型', '文件大小', '节点数量', '流量', '到期时间', '最近更新']) {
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
if (textOf(subName.children[0]) !== '订阅配置') throw new Error('profile name wrong: ' + textOf(subName.children[0]));
const subExpireInline = subName.children[1];
if (!String(subExpireInline.attrs.class || '').includes('singbox-profile-expire-inline') || textOf(subExpireInline) !== '2030-01-15') throw new Error('expire should sit below profile name without a label');
const subSource = cellByClass(subRow, 'singbox-profile-cell-source');
if (subSource.attrs['data-label'] !== '来源类型' || textOf(subSource) !== '链接' || !String(subSource.children[0].attrs.class).includes('is-link')) throw new Error('subscription source badge wrong');
if (textOf(cellByClass(subRow, 'singbox-profile-cell-format')) !== 'JSON') throw new Error('subscription format wrong');
if (textOf(cellByClass(subRow, 'singbox-profile-cell-size')) !== '4 KB') throw new Error('subscription size wrong');
if (textOf(cellByClass(subRow, 'singbox-profile-cell-nodes')) !== '140') throw new Error('subscription node count wrong');
if (textOf(cellByClass(subRow, 'singbox-profile-cell-mobile-nodes')) !== '节点数量: 140') throw new Error('mobile node count wrong');
const subTraffic = cellByClass(subRow, 'singbox-profile-cell-traffic');
if (subTraffic.attrs['data-label'] !== '流量' || trafficTextOf(subRow) !== '3 GB / 10 GB') throw new Error('traffic text wrong: ' + trafficTextOf(subRow));
const subTrafficTitle = trafficWrapOf(subRow).attrs.title || '';
if (!subTrafficTitle.includes('已用 3 GB') || !subTrafficTitle.includes('上传 1 GB') || !subTrafficTitle.includes('下载 2 GB') || !subTrafficTitle.includes('总量 10 GB') || !subTrafficTitle.includes('剩余 7 GB（70%）') || !subTrafficTitle.includes('更新于 2026-12-20 22:00:00')) throw new Error('traffic tooltip wrong: ' + subTrafficTitle);
const subRing = trafficRingOf(subRow);
if (!subRing || subRing.children[1].attrs.stroke !== '#2563eb' || textOf(subRing) !== '70%') throw new Error('traffic ring wrong');
const subMobileTraffic = cellByClass(subRow, 'singbox-profile-cell-mobile-traffic');
if (subMobileTraffic.attrs['data-label'] !== '流量信息' || textOf(subMobileTraffic) !== '3 GB / 10 GB') throw new Error('mobile traffic info field wrong');
const subMobileRemaining = cellByClass(subRow, 'singbox-profile-cell-mobile-remaining');
if (subMobileRemaining.attrs['data-label'] !== '剩余率' || !textOf(subMobileRemaining).includes('70%')) throw new Error('mobile remaining rate field wrong');
const subExpire = cellByClass(subRow, 'singbox-profile-cell-expire');
const subExpireMetric = subExpire.children[1];
if (subExpire.attrs['data-label'] !== '到期时间' || textOf(subExpireMetric) !== '2030-01-15') throw new Error('expire date wrong: ' + textOf(subExpireMetric));
if (!String(subExpireMetric.attrs.title || '').includes('剩余') || !String(subExpireMetric.attrs.title || '').includes('天')) throw new Error('expire tooltip wrong: ' + subExpireMetric.attrs.title);
const subUpdated = cellByClass(subRow, 'singbox-profile-cell-updated');
if (subUpdated.attrs['data-label'] !== '最近更新' || textOf(subUpdated) !== '2026-12-20 22:00:00') throw new Error('updated time wrong');

if (trafficTextOf(unlimitedRow) !== '300 B / 不限') throw new Error('unlimited traffic should render 300 B / 不限');
if (textOf(cellByClass(unlimitedRow, 'singbox-profile-cell-expire').children[1]) !== '长期有效') throw new Error('zero expire should render 长期有效');
if (textOf(cellByClass(unlimitedRow, 'singbox-profile-cell-name').children[1]) !== '长期有效') throw new Error('unlimited expire should render under name');

const missingTraffic = cellByClass(missingRow, 'singbox-profile-cell-traffic');
const missingExpire = cellByClass(missingRow, 'singbox-profile-cell-expire');
if (trafficTextOf(missingRow) !== '-' || !String(trafficWrapOf(missingRow).children[0].attrs.class || '').includes('is-empty')) throw new Error('missing traffic should render -');
if (textOf(missingExpire.children[1]) !== '-' || !String(missingExpire.children[1].attrs.class).includes('is-empty')) throw new Error('missing expire should render -');
if (textOf(cellByClass(missingRow, 'singbox-profile-cell-name').children[1]) !== '-') throw new Error('missing expire should render - under name');

const localSource = cellByClass(localRow, 'singbox-profile-cell-source');
if (textOf(localSource) !== '本地文件' || String(localSource.children[0].attrs.class).includes('is-link')) throw new Error('local source badge wrong');
if (textOf(cellByClass(localRow, 'singbox-profile-cell-format')) !== 'YAML') throw new Error('local format wrong');
if (textOf(cellByClass(localRow, 'singbox-profile-cell-size')) !== '1.5 KB') throw new Error('local size wrong');
if (!String(localRow.attrs.class || '').includes('is-local')) throw new Error('local profile row class missing');
if (textOf(cellByClass(localRow, 'singbox-profile-cell-traffic')) !== '' || textOf(cellByClass(localRow, 'singbox-profile-cell-expire')) !== '') throw new Error('local profile must not render traffic/expire fields');
if (cellByClass(localRow, 'singbox-profile-cell-name').children.length !== 1) throw new Error('local profile should not show expire under name');
if (textOf(cellByClass(localRow, 'singbox-profile-cell-nodes')) !== '7' || textOf(cellByClass(localRow, 'singbox-profile-cell-mobile-nodes')) !== '节点数量: 7') throw new Error('local node count wrong');

const mobileMeta = cellByClass(subRow, 'singbox-profile-cell-mobile-meta');
const mobileMetaGrid = mobileMeta && mobileMeta.children[0];
if (!mobileMetaGrid || String(mobileMetaGrid.attrs.class || '').split(' ').includes('singbox-profile-mobile-meta') === false) throw new Error('mobile meta footer missing');
if (mobileMetaGrid.children.length !== 4) throw new Error('mobile meta footer should contain 4 fields');
if (!String(mobileMetaGrid.children[3].attrs.class || '').includes('is-updated') || !textOf(mobileMetaGrid.children[3]).includes('2026-12-20 22:00:00')) throw new Error('mobile updated field missing');
if (!textOf(mobileMetaGrid.children[0]).includes('来源类型') || !textOf(mobileMetaGrid.children[0]).includes('链接')) throw new Error('mobile source meta wrong');
if (!textOf(mobileMetaGrid.children[1]).includes('JSON') || !textOf(mobileMetaGrid.children[2]).includes('4 KB')) throw new Error('mobile file meta wrong');
const localActions = cellByClass(localRow, 'singbox-profile-cell-actions').children[0];
if (!localActions.children[2].disabled || localActions.children[3].disabled) throw new Error('local profile update should be disabled while delete stays available');
if (cellByClass(localRow, 'singbox-profile-cell-actions').attrs['data-label'] != null) throw new Error('mobile actions label should be hidden');
const subActions = cellByClass(subRow, 'singbox-profile-cell-actions').children[0];
if (subActions.children[2].disabled || !subActions.children[3].disabled) throw new Error('selected subscription should allow update and block delete');

const expiredExpire = cellByClass(expiredRow, 'singbox-profile-cell-expire');
if (textOf(expiredExpire.children[1]) !== '2020-01-01' || !String(expiredExpire.children[1].attrs.class).includes('is-expired')) throw new Error('expired profile should be highlighted');
if (!String(cellByClass(expiredRow, 'singbox-profile-cell-name').children[1].attrs.class || '').includes('is-expired')) throw new Error('expired inline expire should be highlighted');
if (!String(expiredExpire.children[1].attrs.title || '').includes('已过期')) throw new Error('expired tooltip missing');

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
if (emptyRow.children[0].attrs.colspan !== 9) throw new Error('empty profile row colspan wrong');

if (!source.includes("buildListTable('singbox-profile-table'") || !source.includes("buildListTable('singbox-score-table'") || !source.includes('singbox-profile-panel')) throw new Error('profile list should reuse the score list component');
if (!source.includes("'.singbox-list-table{width:100% !important;min-width:960px;table-layout:fixed;margin:0}'")) throw new Error('shared list table should be widened on desktop');
if (!source.includes("const profileColumnWidths = ['10%','7.5%','7.5%','7.5%','7.5%','16%','9%','17%','18%']")) throw new Error('profile columns should reserve width for traffic and updated time');
if (!source.includes('#singbox-profile-table{width:100% !important;min-width:0 !important;max-width:100% !important;table-layout:fixed}') || !source.includes('#singbox-profile-table-wrap{overflow-x:hidden !important}')) throw new Error('profile table should fit without horizontal scrolling');
if (!source.includes('.singbox-profile-updated{display:inline-block;max-width:100%;font-size:12px;color:#525f7f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;') || !source.includes('@media (min-width:761px){#singbox-profile-table td.singbox-profile-cell-updated .singbox-profile-updated{white-space:normal;overflow:visible;text-overflow:clip;line-height:1.25}}')) throw new Error('mobile updated time must stay single-line; desktop may wrap separately');
if (!source.includes('#singbox-profile-table thead th{line-height:1.15;white-space:nowrap}') || source.includes('#singbox-profile-table thead th{font-size:') || source.includes('#singbox-score-table thead th{font-size:')) throw new Error('profile and score table headers should share the inherited font size');
if (!source.includes("singbox-profile-panel', style:SCORE_PANEL_STYLE")) throw new Error('profile panel should match score panel height');
if (!source.includes("id:'singbox-profile-toolbar'") || !source.includes('singbox-profile-status-line')) throw new Error('profile toolbar/status alignment missing');
if (!source.includes('.singbox-profile-actions{display:flex;justify-content:center;gap:4px;flex-wrap:nowrap}') || !source.includes('.singbox-profile-actions .btn{flex:0 0 auto;margin:0 !important;padding-left:4px;padding-right:4px;font-size:12px;line-height:1.2;white-space:nowrap}')) throw new Error('profile actions should stay on one line on desktop');
if (source.includes('#singbox-profile-table{width:760px') || source.includes('@media (max-width:960px) and (min-width:761px)')) throw new Error('legacy narrow profile table rules should be removed');
if (!source.includes('#singbox-profile-table tbody tr.singbox-profile-row{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));')) throw new Error('profile card grid css missing');
if (!source.includes('#singbox-profile-table .singbox-profile-actions{display:grid !important;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:auto auto;align-content:center;align-items:center;gap:6px !important;width:100%;height:100%;margin:0}')) throw new Error('profile card 2x2 action grid missing');
if (!source.includes('#singbox-profile-table tbody tr.singbox-profile-row>td.singbox-profile-cell-actions{grid-column:9 / span 4;grid-row:1 / span 3;display:flex;flex-direction:column;justify-content:center;align-items:stretch}')) throw new Error('profile card actions should center across the card');
if (!source.includes('#singbox-profile-table tbody tr.singbox-profile-row.is-local>td.singbox-profile-cell-mobile-traffic,#singbox-profile-table tbody tr.singbox-profile-row.is-local>td.singbox-profile-cell-mobile-remaining,#singbox-profile-table tbody tr.singbox-profile-row.is-local .singbox-profile-expire-inline{display:none !important}')) throw new Error('local card traffic/expire fields should be hidden');
if (!source.includes('#singbox-profile-table tbody tr.singbox-profile-row.is-local>td.singbox-profile-cell-mobile-meta{grid-column:1 / span 8;grid-row:2}')) throw new Error('local card footer should move up');
if (!source.includes('#singbox-profile-table tbody tr.singbox-profile-row.is-local>td.singbox-profile-cell-actions{grid-row:1 / span 2}')) throw new Error('local card actions should resize');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-name{grid-column:1 / span 8;grid-row:1;min-height:48px}')) throw new Error('mobile name row height missing');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-name .singbox-profile-expire-inline{display:block;margin-top:2px;font-size:12px;line-height:16px;color:#525f7f;')) throw new Error('expire under name missing');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-traffic,#singbox-profile-table td.singbox-profile-cell-expire{display:none !important}')) throw new Error('desktop traffic/expire cells should hide on mobile');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-mobile-traffic{grid-column:1 / span 4;grid-row:2;min-height:44px}')) throw new Error('mobile traffic info field missing');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-mobile-remaining{grid-column:6 / span 4;grid-row:2;min-height:44px}')) throw new Error('mobile remaining rate field missing');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-mobile-nodes{display:block !important;position:relative;z-index:3;grid-column:9 / span 4;grid-row:1;align-self:start;text-align:right !important;padding:0 !important}')) throw new Error('mobile node count missing');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-source,#singbox-profile-table td.singbox-profile-cell-format,#singbox-profile-table td.singbox-profile-cell-size,#singbox-profile-table td.singbox-profile-cell-updated{display:none !important}')) throw new Error('mobile individual footer cells should be hidden');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-nodes{display:none !important}')) throw new Error('desktop node column should hide on mobile');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-mobile-meta{display:block !important;position:relative;z-index:2;grid-column:1 / -1;grid-row:3;min-height:32px;text-align:left !important}')) throw new Error('mobile meta footer missing');
if (!source.includes('#singbox-profile-table .singbox-profile-mobile-meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) minmax(0,2.2fr);align-items:start;column-gap:8px;width:100%}')) throw new Error('mobile meta footer should reserve width for the updated time');
if (!source.includes('.singbox-profile-mobile-meta-item.is-updated{text-align:right}')) throw new Error('mobile updated field should align right');
if (!source.includes('.singbox-profile-mobile-meta-item.is-updated .singbox-profile-updated{display:inline;max-width:none;font-size:12px;line-height:16px;overflow:visible;text-overflow:clip}')) throw new Error('mobile updated time must not be ellipsized');
if (!source.includes('.singbox-profile-panel .singbox-profile-toolbar-hint{width:100%;white-space:normal;text-align:center}')) throw new Error('mobile toolbar hint should be centered');
if (!source.includes('.singbox-profile-type-badge,.singbox-profile-format{box-sizing:border-box;height:18px;min-height:18px;padding:0 5px;font-size:10px;line-height:17px;font-weight:500;font-family:inherit;border-radius:9px;vertical-align:middle}')) throw new Error('source/format badges should share typography');
if (!source.includes('#singbox-profile-table .singbox-profile-type-badge,#singbox-profile-table .singbox-profile-format{box-sizing:border-box;height:18px;min-height:18px;padding:0 4px;font-size:10px;line-height:17px;')) throw new Error('mobile source/format badges should share size');
if (!source.includes('.singbox-profile-mobile-traffic-text{display:block;font-size:12px;') || !source.includes('.singbox-profile-mobile-remaining-text{font-size:12px;')) throw new Error('mobile traffic/remaining values should match footer values');
if (!source.includes('.singbox-profile-mobile-meta-value{display:flex;align-items:center;min-width:0;max-width:100%;font-size:12px;')) throw new Error('mobile footer values should use the unified font');
if (!source.includes('.singbox-profile-mobile-nodes-label{font-size:10px;') || !source.includes('.singbox-profile-mobile-nodes-value{font-size:12px;')) throw new Error('node count label/value typography missing');
if (!source.includes(".singbox-profile-name{display:block;min-width:0;font-size:12px;line-height:1.4;")) throw new Error('profile card name should match score card font');
if (!source.includes('#singbox-profile-table tbody tr.singbox-profile-row>td[data-label]::before{content:attr(data-label);')) throw new Error('profile card field labels missing');
if (!source.includes('.singbox-profile-panel{height:auto !important;') || !source.includes('#singbox-profile-table-wrap{flex:0 0 auto !important;')) throw new Error('profile panel mobile height override missing');
if (!source.includes('#singbox-profile-table{display:block !important;width:100% !important;min-width:0 !important;')) throw new Error('profile card no-horizontal-scroll css missing');
if (!source.includes("modalField('链接', url)") || !source.includes("modalField('来源类型', source)")) throw new Error('profile modal labels missing');

console.log('UI profile tests passed');
