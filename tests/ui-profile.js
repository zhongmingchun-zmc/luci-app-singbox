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
 { id:'sub', name:'订阅配置', source:'subscription', updated:'2026-12-20 22:00:00', upload:1073741824, download:2147483648, total:10737418240, expire:futureTs, traffic_updated:'2026-12-20 22:00:00' },
 { id:'unlimited', name:'不限流量', source:'subscription', updated:'2026-12-20 21:00:00', upload:100, download:200, total:0, expire:0, traffic_updated:'2026-12-20 21:00:00' },
 { id:'missing', name:'无响应头', source:'subscription', updated:'', upload:null, download:null, total:null, expire:null, traffic_updated:'' },
 { id:'local', name:'本地配置', source:'local', updated:'2026-12-19 10:00:00', upload:null, download:null, total:null, expire:null, traffic_updated:'' },
 { id:'expired', name:'已过期订阅', source:'subscription', updated:'2026-12-18 09:00:00', upload:100, download:200, total:1000, expire:pastTs, traffic_updated:'2026-12-18 09:00:00' }
];

const instance = Object.create(exported);
instance.busy = false;
instance.state = { state:'running', selected:'sub', actual:'sub' };
instance.saved = { active_config:'sub', auto_update:'0', update_cron:'0 9,19 * * *', startup_delay:'10', boot:'1', score_enabled:'0' };
instance.profileSelect = { value:'sub', setOptions() {} };
instance.profileRows = mkEl('tbody');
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
 if (row.children.length !== 6) throw new Error('profile row should render 6 cells');
}
if (!source.includes("['名称','类型','剩余流量','到期时间','最近更新','操作']")) throw new Error('profile table headers missing traffic/expire columns');

const subName = cellByClass(subRow, 'singbox-profile-cell-name');
if (!textOf(subName).includes('订阅配置') || !textOf(subName).includes('链接')) throw new Error('profile name or mobile type value missing');
const mobileType = subName.children[1];
if (!String(mobileType.attrs.class || '').includes('singbox-profile-mobile-type') || !String(mobileType.children[0].attrs.class || '').includes('is-link')) throw new Error('mobile type badge should sit below profile name');
const subType = cellByClass(subRow, 'singbox-profile-cell-type');
if (subType.attrs['data-label'] !== '类型' || textOf(subType) !== '链接' || !String(subType.children[0].attrs.class).includes('is-link')) throw new Error('subscription type badge wrong');
const subTraffic = cellByClass(subRow, 'singbox-profile-cell-traffic');
if (subTraffic.attrs['data-label'] !== '剩余流量' || textOf(subTraffic) !== '7 GB') throw new Error('remaining traffic wrong: ' + textOf(subTraffic));
const subTrafficTitle = subTraffic.children[0].attrs.title || '';
if (!subTrafficTitle.includes('已用 3 GB') || !subTrafficTitle.includes('总量 10 GB') || !subTrafficTitle.includes('更新于 2026-12-20 22:00:00')) throw new Error('traffic tooltip wrong: ' + subTrafficTitle);
const subExpire = cellByClass(subRow, 'singbox-profile-cell-expire');
if (subExpire.attrs['data-label'] !== '到期时间' || textOf(subExpire) !== '2030-01-15') throw new Error('expire date wrong: ' + textOf(subExpire));
if (!String(subExpire.children[0].attrs.title || '').includes('剩余') || !String(subExpire.children[0].attrs.title || '').includes('天')) throw new Error('expire tooltip wrong: ' + subExpire.children[0].attrs.title);
const subUpdated = cellByClass(subRow, 'singbox-profile-cell-updated');
if (subUpdated.attrs['data-label'] !== '最近更新' || textOf(subUpdated) !== '2026-12-20 22:00:00') throw new Error('updated time wrong');

if (textOf(cellByClass(unlimitedRow, 'singbox-profile-cell-traffic')) !== '不限') throw new Error('unlimited traffic should render 不限');
if (textOf(cellByClass(unlimitedRow, 'singbox-profile-cell-expire')) !== '长期有效') throw new Error('zero expire should render 长期有效');

const missingTraffic = cellByClass(missingRow, 'singbox-profile-cell-traffic');
const missingExpire = cellByClass(missingRow, 'singbox-profile-cell-expire');
if (textOf(missingTraffic) !== '--' || !String(missingTraffic.children[0].attrs.class).includes('is-empty')) throw new Error('missing traffic should render --');
if (textOf(missingExpire) !== '--' || !String(missingExpire.children[0].attrs.class).includes('is-empty')) throw new Error('missing expire should render --');

const localType = cellByClass(localRow, 'singbox-profile-cell-type');
if (textOf(localType) !== '本地文件' || String(localType.children[0].attrs.class).includes('is-link')) throw new Error('local type badge wrong');
if (textOf(cellByClass(localRow, 'singbox-profile-cell-traffic')) !== '--' || textOf(cellByClass(localRow, 'singbox-profile-cell-expire')) !== '--') throw new Error('local profile should not show subscription traffic');
const localActions = cellByClass(localRow, 'singbox-profile-cell-actions').children[0];
if (!localActions.children[2].disabled || localActions.children[3].disabled) throw new Error('local profile update should be disabled while delete stays available');
if (cellByClass(localRow, 'singbox-profile-cell-actions').attrs['data-label'] != null) throw new Error('mobile actions label should be hidden');
const subActions = cellByClass(subRow, 'singbox-profile-cell-actions').children[0];
if (subActions.children[2].disabled || !subActions.children[3].disabled) throw new Error('selected subscription should allow update and block delete');

const expiredExpire = cellByClass(expiredRow, 'singbox-profile-cell-expire');
if (textOf(expiredExpire) !== '2020-01-01' || !String(expiredExpire.children[0].attrs.class).includes('is-expired')) throw new Error('expired profile should be highlighted');
if (!String(expiredExpire.children[0].attrs.title || '').includes('已过期')) throw new Error('expired tooltip missing');

instance.refresh({ ok:true, state:'stopped', selected:'', actual:'' }, { ok:true, profiles:[] }, false);
if (instance.profileRows.children.length !== 1) throw new Error('empty profile state missing');
const emptyRow = instance.profileRows.children[0];
if (!String(emptyRow.attrs.class || '').includes('singbox-profile-empty') || textOf(emptyRow) !== '暂无配置') throw new Error('empty profile row wrong');
if (emptyRow.children[0].attrs.colspan !== 6) throw new Error('empty profile row colspan wrong');

if (!source.includes("id:'singbox-profile-table-wrap'") || !source.includes('singbox-profile-panel')) throw new Error('profile panel mobile hooks missing');
if (!source.includes('#singbox-profile-table tbody tr.singbox-profile-row{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));')) throw new Error('profile card grid css missing');
if (!source.includes('#singbox-profile-table .singbox-profile-actions{display:grid !important;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px !important;width:100%;margin:0}')) throw new Error('profile card 2x2 action grid missing');
if (!source.includes('#singbox-profile-table tbody tr.singbox-profile-row>td.singbox-profile-cell-actions{grid-column:9 / span 4;grid-row:1 / span 3;display:flex;flex-direction:column;justify-content:center;align-items:stretch}')) throw new Error('profile card actions should sit on the right and center vertically');
if (!source.includes('#singbox-profile-table td.singbox-profile-cell-type{display:none !important}')) throw new Error('mobile type label column should be hidden');
if (!source.includes(".singbox-profile-mobile-type{display:flex;align-items:center;margin-top:4px;min-width:0}")) throw new Error('mobile type value should move below profile name');
if (!source.includes(".singbox-profile-name{display:block;min-width:0;font-size:12px;line-height:1.4;")) throw new Error('profile card name should match score card font');
if (!source.includes('#singbox-profile-table tbody tr.singbox-profile-row>td[data-label]::before{content:attr(data-label);')) throw new Error('profile card field labels missing');
if (!source.includes('.singbox-profile-panel{height:auto !important;') || !source.includes('#singbox-profile-table-wrap{flex:0 0 auto !important;')) throw new Error('profile panel mobile height override missing');
if (!source.includes('#singbox-profile-table{display:block !important;width:100% !important;min-width:0 !important;')) throw new Error('profile card no-horizontal-scroll css missing');

console.log('UI profile tests passed');
