'use strict';
'require view';
'require rpc';
'require ui';
'require poll';
'require uci';

const methods = {};
const params = { view: ['id'], edit: ['id','name','url'], log_write: ['level','message'], log_clear: ['kind'], download: ['id','name','url','replace'], update: ['id'], delete: ['id'], select: ['id','apply'], settings: ['auto','times','delay','panel','boot'], save: ['id','auto','times','delay','panel','boot','score_enabled'], upload_chunk: ['token','data'], upload_finish: ['token','id','name','replace','source','url'], upload_abort: ['token'], score_data: ['range'], score_test_node: ['key'], score_save_settings: ['enabled','url','timeout','interval','threads','start_time','end_time'] };
for (const method of ['status','profiles','view','edit','logs','log_write','log_clear','download','update','update_restart','select','start','stop','restart','delete','settings','save','upload_begin','upload_chunk','upload_finish','upload_abort','score_status','score_data','score_run','score_test_node','score_sync','score_delete_missing','score_save_settings','direct'])
 methods[method] = rpc.declare({ object: 'singbox', method, params: params[method] || [] });
const LEVELS = ['trace','debug','info','warn','error','fatal','panic'];
const LEVEL_RANK = Object.fromEntries(LEVELS.map((name, index) => [name, index]));
const DRAFT_FIELDS = [['active_config','启动配置'],['auto_update','启用定时更新'],['update_cron','Cron 表达式'],['startup_delay','启动延迟'],['boot','开机自启'],['score_enabled','节点评分']];
const CLIENT_LEVEL_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \| (trace|debug|info|warn|error|fatal|panic) \|/i;
const CORE_LEVEL_RE = /^(?:[-+]\d{4}\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\s+)?(trace|debug|info|warn|error|fatal|panic)[\[\s]/i;
const btn = (label, click, cls) => E('button', { 'class':'btn cbi-button' + (cls ? ' ' + cls : ''), 'type':'button', click }, label);
const TAB_PANEL_STYLE = 'box-sizing:border-box;height:clamp(380px,60vh,510px);margin:1rem 0 0 0;padding:1.5rem clamp(2rem,10vw,12rem);display:flex;flex-direction:column;gap:.75rem;min-height:0;overflow:hidden';
const SCORE_PANEL_STYLE = TAB_PANEL_STYLE.replace('height:clamp(380px,60vh,510px)', 'height:clamp(500px,80vh,680px)') + ';align-items:stretch';
const FORM_ROW_STYLE = 'display:flex;align-items:center;gap:16px;width:auto;min-height:42px;padding:0;line-height:normal;box-sizing:border-box';
const FORM_GRID_STYLE = 'display:grid;grid-template-columns:140px minmax(0,1fr);column-gap:16px;row-gap:6px;align-items:center;width:auto;padding:0;line-height:normal;box-sizing:border-box';
const FORM_LABEL_STYLE = 'float:none;display:block;width:140px;min-width:140px;padding:0;text-align:left;white-space:nowrap';
const FORM_FIELD_STYLE = 'display:block;flex:1;min-width:0';
const row = (label, field) => E('div', { 'class':'cbi-value', style:FORM_ROW_STYLE }, [E('label', { 'class':'cbi-value-title', style:FORM_LABEL_STYLE }, label), E('div', { 'class':'cbi-value-field', style:FORM_FIELD_STYLE }, field)]);
const modalField = (label, field) => E('div', { style:'display:flex;flex-direction:column;gap:6px;margin-bottom:16px;width:100%' }, [E('label', { style:'font-weight:600' }, label), field]);
const normalizeLevel = value => { const level = String(value || '').toLowerCase(); return level === 'warning' ? 'warn' : LEVELS.includes(level) ? level : 'info'; };
const rpcError = (result, fallback) => { const error = new Error(result && result.error || fallback); error.logged = Boolean(result && result.logged); return error; };
const pretty = data => JSON.stringify(typeof data === 'string' ? JSON.parse(data) : data, null, 2);
const stripAnsi = line => line.replace(/\x1b\[[0-9;]*m/g, '').replace(/\[[0-9;]*m/g, '');
const ensureStyle = (id, css) => {
 if (document.getElementById(id)) return;
 const style = E('style', { id }); style.textContent = css; document.head.appendChild(style);
};
const SELECT_CSS = '.singbox-select{position:relative;display:inline-block;vertical-align:middle;box-sizing:border-box;min-width:0;max-width:100%}'
 + '.singbox-select-trigger{display:flex;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;width:100%;min-width:0;max-width:100%;margin:0;padding:.5rem .75rem;line-height:1.5rem;color:#8898aa;background:#fff;border:1px solid #dee2e6;border-radius:.25rem;font-family:inherit;font-size:inherit;text-align:left;white-space:nowrap;cursor:pointer;overflow:hidden}'
 + '.singbox-select-trigger:focus{outline:0;border-color:#5e72e4;box-shadow:0 3px 9px rgba(50,50,9,0),3px 4px 8px rgba(94,114,228,.1)}'
 + '.singbox-select-text{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 + '.singbox-select-arrow{flex:0 0 auto;font-size:12px;line-height:1;color:#8898aa}'
 + '.singbox-select-menu{position:fixed;z-index:2147483400;display:none;box-sizing:border-box;min-width:110px;max-height:min(280px,60vh);overflow-y:auto;-webkit-overflow-scrolling:touch;padding:4px 0;background:#fff;border:1px solid #dee2e6;border-radius:8px;box-shadow:0 10px 24px rgba(15,23,42,.18);font-family:inherit;font-size:14px;line-height:1.4;color:#374151}'
 + '.singbox-select-option{display:flex;align-items:center;justify-content:space-between;gap:12px;box-sizing:border-box;width:100%;margin:0;padding:10px 14px;border:0;border-radius:0;background:#fff;color:#374151;font-family:inherit;font-size:14px;line-height:1.4;text-align:left;white-space:nowrap;cursor:pointer}'
 + '.singbox-select-option:active{background:#eef2ff}'
 + '.singbox-select-option[aria-selected="true"]{background:#3b82f6;color:#fff}'
 + '.singbox-select-option[aria-selected="true"]:active{background:#2563eb}'
 + '.singbox-select-option-text{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 + '.singbox-select-check{flex:0 0 auto;font-weight:700}';
let activeSelect = null;
const createSelect = (options, opts) => {
 opts = opts || {};
 const wrap = E('div', { 'class':'singbox-select', 'data-singbox-select':opts.name || 'select' });
 if (opts.style) wrap.style.cssText = opts.style;
 const labelEl = E('span', { 'class':'singbox-select-text' });
 const arrowEl = E('span', { 'class':'singbox-select-arrow', 'aria-hidden':'true' }, '▾');
 const trigger = E('button', { type:'button', 'class':'singbox-select-trigger', 'aria-haspopup':'listbox', 'aria-expanded':'false', click: ev => {
  if (ev && ev.preventDefault) ev.preventDefault();
  toggleMenu();
 } }, [labelEl, arrowEl]);
 wrap.appendChild(trigger);
 let items = [];
 let current = '';
 let menu = null;
 let open = false;
 let docClickHandler = null;
 let keyHandler = null;
 let scrollHandler = null;
 const normalize = list => (list || []).map(item => {
  if (Array.isArray(item)) return { value:String(item[0] == null ? '' : item[0]), label:String(item[1] == null ? item[0] : item[1]) };
  if (typeof item === 'string') return { value:item, label:item };
  return { value:String(item.value == null ? '' : item.value), label:String(item.label == null ? item.value : item.label) };
 });
 const syncLabel = () => {
  const item = items.find(x => x.value === current);
  labelEl.textContent = item ? item.label : (opts.placeholder || '');
 };
 const removeListeners = () => {
  if (docClickHandler && document.removeEventListener) document.removeEventListener('click', docClickHandler, true);
  if (keyHandler && document.removeEventListener) document.removeEventListener('keydown', keyHandler, true);
  if (scrollHandler) {
   if (document.removeEventListener) document.removeEventListener('scroll', scrollHandler, true);
   if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('resize', scrollHandler);
  }
  docClickHandler = null; keyHandler = null; scrollHandler = null;
 };
 const close = () => {
  if (!open) return;
  open = false;
  if (menu) menu.style.display = 'none';
  trigger.setAttribute('aria-expanded', 'false');
  removeListeners();
  if (activeSelect === wrap) activeSelect = null;
 };
 const ensureMenu = () => {
  if (menu) return menu;
  menu = E('div', { 'class':'singbox-select-menu', role:'listbox' });
  if (typeof document !== 'undefined' && document.body && document.body.appendChild) document.body.appendChild(menu);
  return menu;
 };
 const renderMenu = () => {
  const listEl = ensureMenu();
  listEl.replaceChildren(...items.map(item => {
   const selected = item.value === current;
   return E('button', { type:'button', 'class':'singbox-select-option', role:'option', 'aria-selected':selected ? 'true' : 'false', click: ev => {
    if (ev && ev.preventDefault) ev.preventDefault();
    if (ev && ev.stopPropagation) ev.stopPropagation();
    setValue(item.value);
    close();
    const change = wrap.onChange || opts.onChange;
    if (typeof change === 'function') change(current);
   } }, [
    E('span', { 'class':'singbox-select-option-text' }, item.label),
    E('span', { 'class':'singbox-select-check' }, selected ? '✓' : '')
   ]);
  }));
 };
 const positionMenu = () => {
  if (!menu || typeof trigger.getBoundingClientRect !== 'function') return;
  const rect = trigger.getBoundingClientRect();
  const vw = (typeof window !== 'undefined' && window.innerWidth) || 360;
  const vh = (typeof window !== 'undefined' && window.innerHeight) || 640;
  const width = Math.max(rect.width, 110);
  menu.style.width = width + 'px';
  menu.style.display = 'block';
  menu.style.visibility = 'hidden';
  const menuHeight = Math.min(menu.scrollHeight || 240, 280, vh * 0.6);
  let top = rect.bottom + 4;
  if (top + menuHeight > vh - 8 && rect.top - menuHeight - 4 >= 8) top = rect.top - menuHeight - 4;
  top = Math.max(8, Math.min(top, vh - menuHeight - 8));
  const left = Math.max(8, Math.min(rect.left, vw - width - 8));
  menu.style.top = top + 'px';
  menu.style.left = left + 'px';
  menu.style.visibility = 'visible';
 };
 const openMenu = () => {
  if (activeSelect && activeSelect !== wrap) activeSelect.close();
  activeSelect = wrap;
  open = true;
  renderMenu();
  positionMenu();
  trigger.setAttribute('aria-expanded', 'true');
  docClickHandler = ev => {
   const target = ev && ev.target;
   if ((trigger.contains && trigger.contains(target)) || (menu && menu.contains && menu.contains(target))) return;
   close();
  };
  keyHandler = ev => {
   if (ev && ev.key === 'Escape') {
    if (ev.preventDefault) ev.preventDefault();
    close();
   }
  };
  scrollHandler = ev => {
   const target = ev && ev.target;
   if (menu && target && (target === menu || (menu.contains && menu.contains(target)))) return;
   close();
  };
  if (typeof document !== 'undefined' && document.addEventListener) {
   document.addEventListener('click', docClickHandler, true);
   document.addEventListener('keydown', keyHandler, true);
   document.addEventListener('scroll', scrollHandler, true);
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
   window.addEventListener('resize', scrollHandler);
   window.addEventListener('scroll', scrollHandler, true);
  }
 };
 const toggleMenu = () => { if (open) close(); else openMenu(); };
 const setValue = v => {
  current = v == null ? '' : String(v);
  syncLabel();
  if (open) renderMenu();
 };
 Object.defineProperty(wrap, 'value', { get: () => current, set: setValue, configurable: true });
 wrap.style.cssText = opts.style || '';
 wrap.setOptions = list => {
  items = normalize(list);
  wrap.options = items.slice();
  syncLabel();
  if (open) renderMenu();
 };
 wrap.close = close;
 wrap.trigger = trigger;
 wrap.label = labelEl;
 wrap.setOptions(options || []);
 return wrap;
};
const SCORE_RANGES = [[3600,'1小时'],[21600,'6小时'],[86400,'24小时'],[604800,'7天'],[2592000,'30天']];
const SCORE_SETTINGS_INTERVALS = [[15,'15 秒'],[30,'30 秒'],[60,'1 分钟'],[300,'5 分钟'],[600,'10 分钟'],[900,'15 分钟'],[1800,'30 分钟'],[3600,'60 分钟']];
const SCORE_DEFAULTS = { url:'http://www.gstatic.com/generate_204', timeout_ms:2000, interval_sec:60, threads:1, start_time:'19:00', end_time:'23:00' };
const LIST_TABLE_CSS = '.singbox-list-table{width:100% !important;min-width:960px;table-layout:fixed;margin:0}'
 + '.singbox-list-table th,.singbox-list-table td{padding:7px 6px !important;vertical-align:middle !important;text-align:center}'
 + '.singbox-list-table thead th{white-space:nowrap;color:#374151}'
 + '.singbox-list-table-wrap{width:100%;overflow-y:scroll !important;scrollbar-gutter:stable;-webkit-overflow-scrolling:touch;box-sizing:border-box}';
const buildListTable = (id, widths, headRow, tbody, opts) => {
 opts = opts || {};
 const table = E('table', { id, 'class':'table singbox-list-table', style:opts.tableStyle || 'display:table;margin:0' }, [
  E('colgroup', {}, widths.map(w => E('col', { style:'width:' + w }))),
  E('thead', {}, headRow),
  tbody
 ]);
 const wrap = E('div', { id:id + '-wrap', 'class':'singbox-list-table-wrap', style:opts.wrapStyle || '' }, table);
 return { wrap, table };
};
const SCORE_DATA_REFRESH_MS = 15000;
const SCORE_BEST_COUNT = 3;
const SCORE_BEST_MIN_ROUNDS = 3;
const SCORE_BEST_MIN_PROBES = 9;
const SCORE_BEST_BADGE_KEY = 'singbox-score-best-badge';
const validScoreUrl = value => /^https?:\/\/[^\s/?#\u0000-\u001f\u007f]+(?:[/?#][^\s\u0000-\u001f\u007f]*)?$/.test(String(value || '').trim());
const TAB_STORAGE_KEY = 'singbox-active-tab';
const scoreRangeLabel = range => (SCORE_RANGES.find(x => Number(x[0]) === Number(range)) || [0, range + ' 秒'])[1];
const scoreIntervalSec = st => {
 const sec = Number(st && st.interval_sec);
 if (sec > 0) return sec;
 const min = Number(st && st.interval_min);
 return min > 0 ? min * 60 : SCORE_DEFAULTS.interval_sec;
};
const scoreIntervalLabel = sec => (SCORE_SETTINGS_INTERVALS.find(x => Number(x[0]) === Number(sec)) || [0, (Number(sec) || SCORE_DEFAULTS.interval_sec) + ' 秒'])[1];
const scoreWindowLabel = st => {
 const start = String((st && st.start_time) || SCORE_DEFAULTS.start_time);
 const end = String((st && st.end_time) || SCORE_DEFAULTS.end_time);
 return start === end ? '全天' : start + '–' + end;
};
const fmtEpoch = ts => {
 if (!ts) return '--';
 const d = new Date(Number(ts) * 1000), p = v => String(v).padStart(2, '0');
 return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
};
const fmtShortTime = ts => {
 const d = new Date(Number(ts) * 1000), p = v => String(v).padStart(2, '0');
 return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
};
const fmtTrafficBytes = bytes => {
 const value = Number(bytes);
 if (!isFinite(value) || value < 0) return '--';
 if (value === 0) return '0 B';
 const units = ['B','KB','MB','GB','TB','PB'];
 let n = value, i = 0;
 while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
 const text = i === 0 ? String(Math.round(n)) : String(Number(n.toFixed(2)));
 return text + ' ' + units[i];
};
const fmtDirectRate = bytes => {
 const value = Number(bytes);
 if (bytes == null || !isFinite(value) || value < 0) return '--';
 return fmtTrafficBytes(value) + '/s';
};
const fmtDirectDuration = seconds => {
 const value = Number(seconds);
 if (seconds == null || !isFinite(value) || value < 0) return '--';
 const sec = Math.floor(value);
 if (sec < 60) return sec + ' 秒';
 if (sec < 3600) return Math.floor(sec / 60) + ' 分 ' + (sec % 60) + ' 秒';
 if (sec < 86400) return Math.floor(sec / 3600) + ' 时 ' + Math.floor(sec % 3600 / 60) + ' 分';
 return Math.floor(sec / 86400) + ' 天 ' + Math.floor(sec % 86400 / 3600) + ' 时';
};
const DIRECT_COLUMNS = [
 { key:'device', label:'设备名称', align:'left' },
 { key:'src', label:'设备 IP', align:'left' },
 { key:'domain', label:'目标域名', align:'left' },
 { key:'dst', label:'目标IP', align:'left' },
 { key:'proto', label:'类型', align:'center' },
 { key:'down_rate', label:'下载速度', align:'center' },
 { key:'up_rate', label:'上传速度', align:'center' },
 { key:'download', label:'下载量', align:'center' },
 { key:'upload', label:'上传量', align:'center' },
 { key:'duration', label:'连接时间', align:'center' }
];
const DIRECT_MOBILE_SORTS = [['down_rate','下载速度'],['up_rate','上传速度'],['download','下载量'],['duration','连接时间']];
const DIRECT_TABLE_CSS = '#singbox-direct-table{width:100% !important;min-width:780px;table-layout:fixed;margin:0}'
 + '#singbox-direct-table th,#singbox-direct-table td{padding:7px 6px !important;vertical-align:middle !important;text-align:center}'
 + '#singbox-direct-table th:nth-child(-n+4),#singbox-direct-table td:nth-child(-n+4){text-align:left}'
 + '#singbox-direct-table thead th{position:sticky;top:0;z-index:5;background:#fff;box-shadow:inset 0 -1px 0 #e5e7eb;white-space:nowrap;color:#374151;line-height:1.15;cursor:pointer;user-select:none}'
 + '#singbox-direct-table thead th:hover{color:#2563eb}'
 + '#singbox-direct-table thead th>span.singbox-score-sort-wrap{position:relative;display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;line-height:1}'
 + '#singbox-direct-table-wrap{overflow-y:scroll !important;scrollbar-gutter:stable;-webkit-overflow-scrolling:touch}'
 + '#singbox-direct-table tbody tr.singbox-direct-row:hover{background:#fff}'
 + '#singbox-direct-table tbody tr.singbox-direct-row{-webkit-tap-highlight-color:transparent}'
 + '.singbox-direct-device-line{display:flex;flex-direction:column;justify-content:center;gap:1px;min-width:0;min-height:33px;text-align:left}'
 + '.singbox-direct-device-name{display:block;min-width:0;font-size:12px;font-weight:600;line-height:1.35;color:#111827;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
 + '.singbox-direct-device-ip{display:block;min-width:0;font-size:11px;line-height:1.35;color:#6b7280;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
 + '#singbox-direct-table td.singbox-direct-cell-device .singbox-direct-device-ip{display:none}'
 + '.singbox-direct-domain{display:block;min-width:0;font-size:12px;color:#374151;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left}'
 + '.singbox-direct-ip{display:inline-block;max-width:100%;font-size:11.5px;color:#374151;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
 + '.singbox-direct-domain.is-empty,.singbox-direct-ip.is-empty{color:#9ca3af;font-family:inherit}'
 + '.singbox-direct-proto{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-width:30px;height:20px;padding:0 4px;border-radius:10px;background:#eef2ff;color:#3730a3;font-size:10px;font-weight:700;line-height:20px;white-space:nowrap;font-family:inherit}'
 + '.singbox-direct-proto.is-udp{background:#ecfeff;color:#0e7490}'
 + '.singbox-direct-proto.is-icmp{background:#f3f4f6;color:#4b5563}'
 + '.singbox-direct-rate{font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}'
 + '.singbox-direct-rate.is-down{color:#2563eb}'
 + '.singbox-direct-rate.is-up{color:#7c3aed}'
 + '.singbox-direct-bytes{font-size:12px;color:#4b5563;font-variant-numeric:tabular-nums;white-space:nowrap}'
 + '.singbox-direct-duration{font-size:12px;color:#374151;font-variant-numeric:tabular-nums;white-space:nowrap}'
 + '#singbox-direct-table tbody tr.singbox-direct-empty{background:#fff}'
 + '#singbox-direct-table tbody tr.singbox-direct-empty>td{padding:18px 8px !important;text-align:center !important;color:#6b7280}'
 + '.singbox-direct-live-dot{display:inline-block;box-sizing:border-box;width:8px;height:8px;border-radius:50%;background:#16a34a;box-shadow:0 0 0 3px rgba(22,163,74,.14);flex:0 0 auto}'
 + '#singbox-direct-toolbar .singbox-score-filter-btns>.btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:38px;min-height:38px;padding:0 13px;margin:0;font-size:12.8px;line-height:1;white-space:nowrap;flex:0 0 auto}'
 + '.singbox-direct-toolbar-hint{font-size:12px;line-height:1.4;color:#6b7280}'
 + '@media (max-width:760px){'
 + '.singbox-direct-panel{height:auto !important;min-height:0 !important;max-height:none !important;padding:12px !important;gap:10px !important;overflow:visible !important}'
 + '#singbox-direct-table-wrap{flex:0 0 auto !important;min-height:0;overflow:visible !important}'
 + '#singbox-direct-table{display:block !important;width:100% !important;min-width:0 !important;table-layout:auto;border-collapse:separate;border-spacing:0}'
 + '#singbox-direct-table colgroup,#singbox-direct-table thead{display:none}'
 + '#singbox-direct-table tbody{display:flex !important;flex-direction:column;gap:10px}'
 + '#singbox-direct-table tbody tr.singbox-direct-row{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:9px 6px;box-sizing:border-box;padding:12px;border:1px solid #e5e7eb;border-radius:12px;background:#fff;box-shadow:0 1px 3px rgba(15,23,42,.06)}'
 + '#singbox-direct-table tbody tr.singbox-direct-row:hover{background:#fff}'
 + '#singbox-direct-table tbody tr.singbox-direct-row>td{display:block;box-sizing:border-box;min-width:0;padding:0 !important;border:0;text-align:left !important;vertical-align:top !important;font-size:12px;line-height:16px}'
 + '#singbox-direct-table tbody tr.singbox-direct-row>td[data-label]::before{content:attr(data-label);display:block;height:12px;margin-bottom:4px;font-size:10px;font-weight:400;line-height:12px;color:#6b7280;white-space:nowrap}'
 + '#singbox-direct-table td.singbox-direct-cell-device{grid-column:1 / span 6;grid-row:1}'
 + '#singbox-direct-table td.singbox-direct-cell-device::before{display:none !important}'
 + '#singbox-direct-table td.singbox-direct-cell-device .singbox-direct-device-line{min-height:0;justify-content:flex-start}'
 + '#singbox-direct-table td.singbox-direct-cell-device .singbox-direct-device-ip{display:block}'
 + '#singbox-direct-table td.singbox-direct-cell-src{display:none !important}'
 + '#singbox-direct-table td.singbox-direct-cell-proto{grid-column:7 / span 3;grid-row:1}'
 + '#singbox-direct-table td.singbox-direct-cell-duration{grid-column:10 / span 3;grid-row:1}'
 + '#singbox-direct-table td.singbox-direct-cell-domain{grid-column:1 / span 6;grid-row:2}'
 + '#singbox-direct-table td.singbox-direct-cell-dst{grid-column:1 / span 6;grid-row:3}'
 + '#singbox-direct-table td.singbox-direct-cell-down-rate{grid-column:7 / span 3;grid-row:2}'
 + '#singbox-direct-table td.singbox-direct-cell-download{grid-column:7 / span 3;grid-row:3}'
 + '#singbox-direct-table td.singbox-direct-cell-up-rate{grid-column:10 / span 3;grid-row:2}'
 + '#singbox-direct-table td.singbox-direct-cell-upload{grid-column:10 / span 3;grid-row:3}'
 + '#singbox-direct-table td.singbox-direct-cell-device .singbox-direct-device-name{font-size:12px;font-weight:600;line-height:1.4;color:#111827}'
 + '#singbox-direct-table td.singbox-direct-cell-duration .singbox-direct-duration{font-size:12px;line-height:16.5px;letter-spacing:.5px}'
 + '#singbox-direct-table td.singbox-direct-cell-duration::before{height:16.8px;line-height:16.8px;margin-bottom:4px}'
 + '#singbox-direct-table td.singbox-direct-cell-domain .singbox-direct-domain{font-size:12px;font-weight:600;line-height:16px;color:#111827}'
 + '#singbox-direct-table td.singbox-direct-cell-dst .singbox-direct-ip{font-size:11px;line-height:16px;color:#525f7f}'
 + '#singbox-direct-table td.singbox-direct-cell-download .singbox-direct-bytes,#singbox-direct-table td.singbox-direct-cell-upload .singbox-direct-bytes{font-size:11px;line-height:16px;white-space:nowrap}'
 + '#singbox-direct-table tbody tr.singbox-direct-empty{display:block;padding:18px 8px;border:1px dashed #d1d5db;border-radius:10px;background:#f9fafb;text-align:center;color:#6b7280}'
 + '#singbox-direct-table tbody tr.singbox-direct-empty>td{display:block;padding:0 !important;text-align:center !important}'
 + '.singbox-direct-toolbar{flex-direction:column !important;align-items:stretch !important;gap:8px !important;padding:10px !important}'
 + '.singbox-direct-toolbar .singbox-score-toolbar-left,.singbox-direct-toolbar .singbox-score-toolbar-actions{width:100%;flex:1 1 auto !important;margin-left:0 !important}'
 + '.singbox-direct-toolbar .singbox-score-toolbar-left{flex-direction:column;align-items:stretch;gap:5px !important}'
 + '.singbox-direct-toolbar .singbox-score-toolbar-actions{justify-content:flex-end}'
 + '.singbox-direct-toolbar .singbox-score-filter-hint{width:100%;margin-left:0}'
 + '.singbox-direct-toolbar-hint{white-space:normal}'
 + '}';
const trafficRemainingColor = percent => {
 const value = Number(percent);
 if (!isFinite(value)) return '#94a3b8';
 if (value >= 80) return '#16a34a';
 if (value >= 60) return '#2563eb';
 if (value >= 40) return '#ca8a04';
 return '#dc2626';
};
const profileFormatText = profile => {
 const value = String(profile && profile.format || '').trim().toUpperCase();
 return value || '--';
};
const profileSizeText = profile => {
 if (!profile || profile.size == null || profile.size === '') return '--';
 const size = Number(profile && profile.size);
 if (!isFinite(size) || size < 0) return '--';
 if (size === 0) return '0 KB';
 const kb = size / 1024;
 const text = kb >= 10 ? String(Math.round(kb)) : String(Number(kb.toFixed(1)));
 return text + ' KB';
};
const profileMobileMetaItem = (label, value, extraClass) => E('div', { 'class':'singbox-profile-mobile-meta-item' + (extraClass ? ' ' + extraClass : '') }, [
 E('span', { 'class':'singbox-profile-mobile-meta-label' }, label),
 E('span', { 'class':'singbox-profile-mobile-meta-value' }, value)
]);
const profileTrafficInfo = profile => {
 const isSubscription = Boolean(profile && profile.source === 'subscription');
 const hasInfo = isSubscription && Boolean(profile.traffic_updated || profile.upload != null || profile.download != null || profile.total != null || profile.expire != null);
 if (!hasInfo) return { text:'-', title:isSubscription ? '尚未获取到订阅流量信息，请点击「更新」' : '本地文件无订阅流量信息', empty:true };
 const total = profile.total == null || profile.total === '' ? null : Number(profile.total);
 const hasUsed = profile.upload != null || profile.download != null;
 const upload = Math.max(0, Number(profile.upload) || 0);
 const download = Math.max(0, Number(profile.download) || 0);
 const used = upload + download;
 if (total == null || !isFinite(total) || total < 0) {
  if (!hasUsed) return { text:'-', title:'订阅响应未提供可用流量信息', empty:true, percent:null };
  return { text:fmtTrafficBytes(used) + ' / --', title:'已用 ' + fmtTrafficBytes(used) + '，总量未知', empty:false, muted:true, percent:null };
 }
 if (total === 0) return { text:(hasUsed ? fmtTrafficBytes(used) : '--') + ' / 不限', title:(hasUsed ? '已用 ' + fmtTrafficBytes(used) + '，' : '') + '订阅未设置流量上限', empty:false, percent:null };
 if (!hasUsed) return { text:'- / ' + fmtTrafficBytes(total), title:'已用流量未知，总量 ' + fmtTrafficBytes(total), empty:false, muted:true, percent:null };
 const remaining = Math.max(0, total - used);
 const percent = total > 0 ? Math.max(0, Math.min(100, remaining / total * 100)) : null;
 const color = trafficRemainingColor(percent);
 const detail = [
  '已用 ' + fmtTrafficBytes(used) + '（上传 ' + fmtTrafficBytes(upload) + '，下载 ' + fmtTrafficBytes(download) + '）',
  '总量 ' + fmtTrafficBytes(total),
  '剩余 ' + fmtTrafficBytes(remaining) + '（' + Math.round(percent) + '%）'
 ];
 if (profile.traffic_updated) detail.push('更新于 ' + profile.traffic_updated);
 return { text:fmtTrafficBytes(used) + ' / ' + fmtTrafficBytes(total), title:detail.join('，'), empty:false, percent, color, remaining, used, total };
};
const profileExpireInfo = profile => {
 if (!profile || profile.source !== 'subscription') return { text:'--', title:'本地文件无到期时间', empty:true, expired:false };
 if (profile.expire == null || profile.expire === '') return { text:'--', title:'尚未获取到订阅到期时间，请点击「更新」', empty:true, expired:false };
 const expire = Number(profile.expire);
 if (!isFinite(expire) || expire < 0) return { text:'--', title:'', empty:true, expired:false };
 if (expire === 0) return { text:'长期有效', title:'订阅未设置到期时间', empty:false, expired:false };
 const date = new Date(expire * 1000);
 if (isNaN(date.getTime())) return { text:'--', title:'', empty:true, expired:false };
 const p = v => String(v).padStart(2, '0');
 const day = date.getFullYear() + '-' + p(date.getMonth() + 1) + '-' + p(date.getDate());
 const full = day + ' ' + p(date.getHours()) + ':' + p(date.getMinutes());
 const now = Date.now(), expireMs = expire * 1000;
 const expired = expireMs < now;
 const days = Math.ceil(Math.abs(expireMs - now) / 86400000);
 const state = expired ? (days <= 1 ? '已过期' : '已过期 ' + days + ' 天') : ('剩余 ' + Math.max(0, days) + ' 天');
 return { text:day, title:'到期时间 ' + full + '（' + state + '）', empty:false, expired };
};
const starText = n => {
 const v = Math.max(0, Math.min(5, Number(n) || 0));
 return '★'.repeat(v) + '☆'.repeat(5 - v);
};
const svgEl = (tag, attrs) => {
 const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
 for (const key in (attrs || {})) el.setAttribute(key, attrs[key]);
 return el;
};
const buildTrafficRing = info => {
 if (!info || info.percent == null) return null;
 const percent = Math.max(0, Math.min(100, Number(info.percent) || 0));
 const size = 26, stroke = 3.5, radius = (size - stroke) / 2, center = size / 2;
 const circumference = 2 * Math.PI * radius;
 const color = info.color || trafficRemainingColor(percent);
 const svg = svgEl('svg', { viewBox:'0 0 ' + size + ' ' + size, width:String(size), height:String(size), 'class':'singbox-traffic-ring', 'aria-hidden':'true', style:'display:block;flex:0 0 auto' });
 svg.appendChild(svgEl('circle', { cx:center, cy:center, r:radius, fill:'none', stroke:'#e5e7eb', 'stroke-width':stroke }));
 svg.appendChild(svgEl('circle', {
  cx:center, cy:center, r:radius, fill:'none', stroke:color, 'stroke-width':stroke,
  'stroke-dasharray':circumference.toFixed(2),
  'stroke-dashoffset':(circumference * (1 - percent / 100)).toFixed(2),
  'stroke-linecap':'round',
  transform:'rotate(-90 ' + center + ' ' + center + ')'
 }));
 const label = svgEl('text', { x:center, y:center + 2.8, 'text-anchor':'middle', 'font-size':'7.5', 'font-weight':'700', fill:color });
 label.textContent = Math.round(percent) + '%';
 svg.appendChild(label);
 return svg;
};
const buildLatencySvg = (node, range, anchor, width, height, compact) => {
 const series = Array.isArray(node && node.series) ? node.series : [];
 if (!series.length) return null;
 const svg = svgEl('svg', compact
  ? { viewBox:'0 0 ' + width + ' ' + height, width:String(width), height:String(height), style:'display:block;overflow:visible;flex:0 0 auto' }
  : { viewBox:'0 0 ' + width + ' ' + height, style:'display:block;width:100%;height:auto' });
 const end = Number(anchor) || Math.floor(Date.now() / 1000);
 const start = end - Number(range || 86400);
 const vals = series.map(p => p && p[1]).filter(v => v != null && isFinite(v));
 const padL = compact ? 1 : 34, padR = compact ? 1 : 8, padT = compact ? 3 : 8, padB = compact ? 3 : 20;
 const iw = width - padL - padR, ih = height - padT - padB;
 const yMax = Math.max(10, vals.length ? Math.max.apply(null, vals) * 1.15 : 100);
 const xOf = ts => padL + Math.max(0, Math.min(1, (Number(ts) - start) / Math.max(1, end - start))) * iw;
 const yOf = v => padT + ih - Math.max(0, Math.min(1, Number(v) / yMax)) * ih;
 if (!compact) {
  for (const frac of [0, 0.5, 1]) {
   const y = padT + ih * (1 - frac);
   svg.appendChild(svgEl('line', { x1:padL, y1:y, x2:padL + iw, y2:y, stroke:'#e5e7eb', 'stroke-width':1 }));
   const label = svgEl('text', { x:padL - 4, y:y + 3, 'text-anchor':'end', 'font-size':10, fill:'#6b7280' });
   label.textContent = String(Math.round(yMax * frac));
   svg.appendChild(label);
  }
  const t1 = svgEl('text', { x:padL, y:height - 4, 'font-size':10, fill:'#6b7280' });
  t1.textContent = fmtShortTime(start);
  svg.appendChild(t1);
  const t2 = svgEl('text', { x:width - padR, y:height - 4, 'text-anchor':'end', 'font-size':10, fill:'#6b7280' });
  t2.textContent = fmtShortTime(end);
  svg.appendChild(t2);
 }
 const segments = [];
 let seg = [];
 const fails = [];
 for (const p of series) {
  if (!p || !p[0]) continue;
  const avg = p[1], av = Number(p[2]);
  if (avg == null || !isFinite(avg)) {
   if (seg.length) { segments.push(seg); seg = []; }
  } else {
   seg.push([xOf(p[0]), yOf(avg)]);
  }
  if (av < 100) fails.push([xOf(p[0]), (avg != null && isFinite(avg)) ? yOf(avg) : padT + ih]);
 }
 if (seg.length) segments.push(seg);
 for (const points of segments) {
  if (points.length === 1) {
   svg.appendChild(svgEl('circle', { cx:points[0][0].toFixed(1), cy:points[0][1].toFixed(1), r:compact ? 1.8 : 3, fill:'#2563eb' }));
  } else {
   let d = 'M' + points[0][0].toFixed(1) + ' ' + points[0][1].toFixed(1);
   for (let i = 1; i < points.length; i++) d += ' L' + points[i][0].toFixed(1) + ' ' + points[i][1].toFixed(1);
   svg.appendChild(svgEl('path', { d, fill:'none', stroke:'#2563eb', 'stroke-width':compact ? 1.5 : 2, 'stroke-linejoin':'round', 'stroke-linecap':'round' }));
  }
 }
 for (const point of fails) {
  svg.appendChild(svgEl('circle', { cx:point[0].toFixed(1), cy:point[1].toFixed(1), r:compact ? 1.8 : 3, fill:'#dc2626' }));
 }
 return svg;
};
const delayColor = ms => {
 const v = Number(ms);
 if (!isFinite(v)) return '#9ca3af';
 if (v < 200) return '#16a34a';
 if (v < 500) return '#2563eb';
 if (v < 800) return '#ca8a04';
 return '#dc2626';
};
const scoreColor = score => {
 const v = Number(score);
 if (score == null || !isFinite(v)) return '#6b7280';
 if (v >= 90) return '#16a34a';
 if (v >= 70) return '#2563eb';
 if (v >= 60) return '#ca8a04';
 return '#dc2626';
};
const makeCrossIcon = size => {
 const svg = svgEl('svg', { viewBox:'0 0 12 12', width:String(size || 11), height:String(size || 11), style:'display:block;flex:0 0 auto' });
 svg.appendChild(svgEl('line', { x1:2.5, y1:2.5, x2:9.5, y2:9.5, stroke:'#dc2626', 'stroke-width':2, 'stroke-linecap':'round' }));
 svg.appendChild(svgEl('line', { x1:9.5, y1:2.5, x2:2.5, y2:9.5, stroke:'#dc2626', 'stroke-width':2, 'stroke-linecap':'round' }));
 return svg;
};
const toastIcon = type => {
 const svg = svgEl('svg', { viewBox:'0 0 20 20', width:'18', height:'18', 'aria-hidden':'true', style:'display:block' });
 svg.appendChild(svgEl('circle', { cx:10, cy:10, r:8, fill:'none', stroke:'currentColor', 'stroke-width':1.6 }));
 if (type === 'error') {
  svg.appendChild(svgEl('path', { d:'M7 7l6 6M13 7l-6 6', fill:'none', stroke:'currentColor', 'stroke-width':1.8, 'stroke-linecap':'round' }));
 } else {
  svg.appendChild(svgEl('path', { d:'M6.2 10.2l2.5 2.6 5.1-5.6', fill:'none', stroke:'currentColor', 'stroke-width':1.8, 'stroke-linecap':'round', 'stroke-linejoin':'round' }));
 }
 return svg;
};
const buildCurrentDelayEl = node => {
 if (!node) return E('span', { style:'color:#9ca3af;line-height:1' }, '—');
 if (node.testing) return E('span', { 'class':'singbox-score-cur singbox-score-testing', title:'测速中' }, E('span', { 'class':'singbox-score-spinner', 'aria-label':'测速中' }));
 if (!node.current_ts) return E('span', { style:'color:#9ca3af;line-height:1' }, '—');
 if (!node.current_ok) {
  return E('span', { 'class':'singbox-score-cur singbox-score-cross', title:'最近测速 ' + fmtEpoch(node.current_ts) + '，超时 ' + (node.current_to || 0) + ' 次，快速失败 ' + (node.current_ff || 0) + ' 次' }, makeCrossIcon(11));
 }
 const color = delayColor(node.current);
 return E('span', { 'class':'singbox-score-cur', title:'最近测速 ' + fmtEpoch(node.current_ts) + '，3 次中成功 ' + (node.current_ok || 0) + ' 次' }, [
  E('span', { 'class':'singbox-score-delay', style:'color:' + color }, node.current + 'ms'),
  E('span', { 'class':'singbox-score-dot', style:'background:' + color })
 ]);
};
const SCORE_COLUMNS = [
 { key:'config_name', label:'配置名称', align:'left' },
 { key:'name', label:'节点', align:'left' },
 { key:'type', label:'协议类型', align:'center' },
 { key:'stars', label:'推荐程度', align:'center' },
 { key:'score', label:'综合评分', align:'center' },
 { key:'availability', label:'可用率', align:'center' },
 { key:'current', label:'最新测速延迟', align:'center' },
 { key:'avg', label:'周期平均', align:'center' },
 { key:'current_ts', label:'测速时间', align:'center' }
];
const SCORE_MOBILE_SORTS = [['stars','推荐程度'],['score','综合评分'],['availability','可用率'],['current','最新延迟']];
const SCORE_TABLE_CSS = '#singbox-score-table{width:100% !important;min-width:960px;table-layout:fixed;margin:0}'
 + '#singbox-score-table th,#singbox-score-table td{padding:7px 6px !important;vertical-align:middle !important;text-align:center}'
 + '#singbox-score-table th:nth-child(1),#singbox-score-table td:nth-child(1){text-align:left}'
 + '#singbox-score-table th:nth-child(2),#singbox-score-table td:nth-child(2){text-align:left}'
 + '#singbox-score-table thead th>span.singbox-score-sort-wrap{position:relative;display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;line-height:1}'
 + '#singbox-score-table thead th{position:sticky;top:0;z-index:5;background:#fff;box-shadow:inset 0 -1px 0 #e5e7eb;cursor:pointer;user-select:none;white-space:nowrap;color:#374151}'
 + '#singbox-score-table thead th:hover{color:#2563eb}'
 + '#singbox-score-table tbody tr.singbox-score-row{cursor:pointer}'
 + '#singbox-score-table tbody tr.singbox-score-row:hover{background:#fff}'
 + '#singbox-score-table tbody tr.singbox-score-row{-webkit-tap-highlight-color:transparent}'
 + '#singbox-score-table tbody tr.singbox-score-missing{background:#f3f4f6;color:#6b7280}'
 + '#singbox-score-table tbody tr.singbox-score-missing:hover{background:#eef0f3}'
 + '#singbox-score-table-wrap{overflow-y:scroll !important;scrollbar-gutter:stable}'
 + '.singbox-score-stars{color:#f59e0b;letter-spacing:1px;white-space:nowrap;font-size:13px}'
 + '.singbox-score-name{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;overflow-wrap:normal;line-height:1.35}'
 + '.singbox-score-name-line{display:flex;align-items:center;gap:4px;flex-wrap:nowrap;min-width:0}'
 + '.singbox-score-node-meta{display:flex;align-items:center;gap:6px;min-width:0;margin-top:1px;font-size:11px;line-height:1.5;color:#6b7280;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:nowrap}'
 + '.singbox-score-server{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
 + '.singbox-score-missing-badge{display:inline-block;flex:0 0 auto;font-size:11px;line-height:18px;padding:0 6px;border-radius:9px;background:#fef3c7;color:#92400e;white-space:nowrap}'
 + '.singbox-score-cur{display:inline-flex;align-items:center;justify-content:center;gap:4px;line-height:1;vertical-align:middle;min-width:0}'
 + '.singbox-score-delay{font-weight:600;line-height:1;font-variant-numeric:tabular-nums}'
 + '.singbox-score-dot{display:inline-block;width:7px;height:7px;border-radius:50%;flex:0 0 auto}'
 + '.singbox-score-cross{line-height:1}'
 + '.singbox-score-spinner{display:inline-block;box-sizing:border-box;width:14px;height:14px;border:2px solid #cbd5e1;border-top-color:#2563eb;border-radius:50%;animation:singbox-score-spin .7s linear infinite;vertical-align:middle}'
 + '@keyframes singbox-score-spin{to{transform:rotate(360deg)}}'
 + '.singbox-score-filter-btn:focus,.singbox-score-filter-btn:focus-visible,.singbox-score-filter-btn:active{outline:none !important;box-shadow:none !important;transform:none !important}'
 + '.singbox-score-sort{position:absolute;left:calc(100% + 3px);top:50%;transform:translateY(-50%);display:inline-block;width:10px;font-size:10px;color:#9ca3af;line-height:1;text-align:left}'
 + '.singbox-score-switch{position:relative;display:inline-flex;align-items:center;gap:8px;font-size:13px;color:#374151;margin:0;white-space:nowrap;cursor:pointer;user-select:none;line-height:1;font-weight:500}'
 + '.singbox-score-switch input{position:absolute;opacity:0;width:0;height:0;margin:0}'
 + '.singbox-score-switch-track{position:relative;display:inline-block;width:36px;height:20px;border-radius:10px;background:#cbd5e1;transition:background .15s ease;flex:0 0 auto}'
 + '.singbox-score-switch-track:after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .15s ease}'
 + '.singbox-score-switch input:checked+.singbox-score-switch-track{background:#2563eb}'
 + '.singbox-score-switch input:checked+.singbox-score-switch-track:after{transform:translateX(16px)}'
 + '.singbox-score-switch input:disabled+.singbox-score-switch-track{opacity:.55}'
 + '.singbox-score-switch input:focus-visible+.singbox-score-switch-track{box-shadow:0 0 0 3px rgba(37,99,235,.25)}'
 + '.singbox-score-divider{display:inline-block;width:1px;height:20px;background:#e5e7eb;flex:0 0 auto}'
 + '.singbox-score-clean-wrap{position:relative;display:inline-flex;align-items:center}'
 + '.singbox-score-clean-wrap .singbox-score-clean-btn{transition:filter .12s ease,box-shadow .12s ease}'
 + '.singbox-score-clean-wrap:hover .singbox-score-clean-btn:not(:disabled){filter:brightness(.9);box-shadow:0 2px 6px rgba(220,38,38,.28)}'
 + '.singbox-score-clean-tip{position:absolute;right:-4px;top:calc(100% + 6px);background:#111827;color:#fff;font-size:12px;line-height:1.3;padding:5px 8px;border-radius:6px;white-space:nowrap;z-index:30;display:none;pointer-events:none;box-shadow:0 4px 12px rgba(0,0,0,.18)}'
 + '.singbox-score-clean-wrap:hover .singbox-score-clean-tip,.singbox-score-clean-wrap:focus-within .singbox-score-clean-tip{display:block}'
 + '.singbox-score-clean-q{position:absolute;top:-6px;right:-6px;width:16px;height:16px;border-radius:50%;background:#fff;border:1px solid #d1d5db;color:#6b7280;font-size:11px;font-weight:700;line-height:14px;text-align:center;display:none;z-index:31;pointer-events:none;box-sizing:border-box;font-family:inherit}'
 + '.singbox-score-clean-wrap:hover .singbox-score-clean-q,.singbox-score-clean-wrap:focus-within .singbox-score-clean-q{display:block}'
 + '.singbox-score-cur svg{flex:0 0 auto}'
 + '.singbox-score-detail-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px 14px;font-size:13px}'
 + '.singbox-score-detail-grid>div{min-width:0;overflow-wrap:anywhere}'
 + '.singbox-score-mobile-sort{display:none}'
 + '.singbox-score-best-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;margin:0;line-height:1.2;white-space:nowrap;flex:0 0 auto}'
 + '#singbox-score-toolbar .singbox-score-filter-btns>.btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:38px;min-height:38px;padding:0 13px;margin:0;font-size:12.8px;line-height:1;white-space:nowrap;flex:0 0 auto}'
 + '#singbox-score-toolbar .singbox-score-best-pc{width:105px !important;background:linear-gradient(135deg,#fff3b0 0%,#f7c948 55%,#e9a90c 100%) !important;border:1px solid #e0a008 !important;color:#6b3f00 !important;font-weight:600;box-shadow:0 1px 2px rgba(180,120,0,.18),inset 0 1px 0 rgba(255,255,255,.6)}'
 + '#singbox-score-toolbar .singbox-score-best-pc:hover,#singbox-score-toolbar .singbox-score-best-pc:focus{background:linear-gradient(135deg,#fff7cc 0%,#f9d35e 55%,#ecb21a 100%) !important;color:#6b3f00 !important;box-shadow:0 2px 5px rgba(180,120,0,.22),inset 0 1px 0 rgba(255,255,255,.65)}'
 + '.singbox-score-best-btn svg{pointer-events:none}'
 + '.singbox-score-best-mobile{display:none}'
 + '.singbox-score-best-toggle{display:inline-flex;align-items:center;gap:6px;margin:0;min-height:38px;font-size:12px;line-height:1;color:#6b7280;white-space:nowrap;cursor:pointer;user-select:none;flex:0 0 auto}'
 + '.singbox-score-best-toggle[data-disabled="1"]{color:#9ca3af;cursor:not-allowed}'
 + '.singbox-score-best-toggle>input{position:static !important;top:auto !important;right:auto !important;width:16px !important;height:16px !important;margin:0 !important;padding:0 !important;accent-color:#f59e0b;cursor:pointer;flex:0 0 auto;vertical-align:middle}'
 + '.singbox-score-best-toggle>input:disabled{cursor:not-allowed}'
 + '.singbox-score-best-toggle-mobile{display:none}'
 + '.singbox-score-best-badge{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;box-sizing:border-box;height:16px;padding:0 5px;border-radius:8px;border:1px solid #e0a008;background:linear-gradient(135deg,#fff3b0 0%,#f7c948 55%,#e9a90c 100%);color:#6b3f00;font-size:11px;font-weight:700;line-height:14px;letter-spacing:.3px;white-space:nowrap;box-shadow:0 1px 2px rgba(180,120,0,.22),inset 0 1px 0 rgba(255,255,255,.65);text-shadow:0 1px 0 rgba(255,255,255,.35)}'
 + '@media (max-width:760px){'
 + '.singbox-score-detail-grid{grid-template-columns:repeat(2,minmax(0,1fr))}'
 + '.singbox-score-panel{height:auto !important;min-height:0 !important;max-height:none !important;padding:12px !important;gap:10px !important;overflow:visible !important}'
 + '#singbox-score-table-wrap{flex:0 0 auto !important;min-height:0;overflow:visible !important}'
 + '#singbox-score-table{display:block !important;width:100% !important;min-width:0 !important;table-layout:auto;border-collapse:separate;border-spacing:0}'
 + '#singbox-score-table colgroup,#singbox-score-table thead{display:none}'
 + '#singbox-score-table tbody{display:flex !important;flex-direction:column;gap:10px}'
 + '#singbox-score-table tbody tr.singbox-score-row{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:9px 6px;box-sizing:border-box;padding:12px;border:1px solid #e5e7eb;border-radius:12px;background:#fff;box-shadow:0 1px 3px rgba(15,23,42,.06);cursor:pointer}'
 + '#singbox-score-table tbody tr.singbox-score-row:hover{background:#fff}'
 + '#singbox-score-table tbody tr.singbox-score-missing{background:#f3f4f6}'
 + '#singbox-score-table tbody tr.singbox-score-missing:hover{background:#eef0f3}'
 + '#singbox-score-table tbody tr.singbox-score-row>td{display:block;box-sizing:border-box;min-width:0;padding:0 !important;border:0;text-align:left !important;vertical-align:top !important;font-size:12px;line-height:16px}'
 + '#singbox-score-table tbody tr.singbox-score-row>td[data-label]::before{content:attr(data-label);display:block;height:12px;margin-bottom:4px;font-size:10px;font-weight:400;line-height:12px;color:#6b7280;white-space:nowrap}'
 + '#singbox-score-table td.singbox-score-cell-name{grid-column:1 / span 9;grid-row:1}'
 + '#singbox-score-table td.singbox-score-cell-name .singbox-score-name-line{flex-wrap:nowrap;min-width:0}'
 + '#singbox-score-table td.singbox-score-cell-name .singbox-score-name{display:block;flex:1 1 auto;min-width:0;font-size:12px;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;overflow-wrap:normal}'
 + '#singbox-score-table td.singbox-score-cell-name .singbox-score-node-meta{max-width:100%;margin-top:4px}'
 + '#singbox-score-table tbody tr.singbox-score-row>td.singbox-score-cell-stars{grid-column:10 / span 3;grid-row:1;display:flex;flex-direction:column;align-items:flex-start;justify-content:flex-start;text-align:left !important}'
 + '#singbox-score-table tbody tr.singbox-score-row>td.singbox-score-cell-stars::before{height:16.8px;line-height:16.8px;margin-bottom:4px}'
 + '#singbox-score-table tbody tr.singbox-score-row>td.singbox-score-cell-stars .singbox-score-stars{display:block;line-height:16.5px;font-size:12px;letter-spacing:.5px}'
 + '#singbox-score-table td.singbox-score-cell-score{grid-column:1 / span 3;grid-row:2}'
 + '#singbox-score-table td.singbox-score-cell-availability{grid-column:4 / span 3;grid-row:2}'
 + '#singbox-score-table td.singbox-score-cell-current{grid-column:7 / span 3;grid-row:2}'
 + '#singbox-score-table td.singbox-score-cell-avg{grid-column:10 / span 3;grid-row:2}'
 + '#singbox-score-table td.singbox-score-cell-type{grid-column:1 / span 3;grid-row:3}'
 + '#singbox-score-table td.singbox-score-cell-config{grid-column:4 / span 3;grid-row:3}'
 + '#singbox-score-table td.singbox-score-cell-time{grid-column:7 / span 6;grid-row:3;font-size:11px !important;line-height:16px !important;white-space:nowrap !important}'
 + '#singbox-score-table tbody tr.singbox-score-empty{display:block;padding:18px 8px;border:1px dashed #d1d5db;border-radius:10px;background:#f9fafb;text-align:center;color:#6b7280}'
 + '#singbox-score-table tbody tr.singbox-score-empty>td{display:block;padding:0 !important;text-align:center !important}'
 + '.singbox-score-panel .singbox-score-toolbar{flex-direction:column !important;align-items:stretch !important;gap:8px !important;padding:10px !important}'
 + '.singbox-score-toolbar-left,.singbox-score-toolbar-actions{flex:1 1 auto !important;width:100%;min-width:0;margin-left:0 !important;gap:8px !important}'
 + '.singbox-score-toolbar-left{flex-direction:column;align-items:stretch}'
 + '.singbox-score-toolbar-left>.singbox-score-divider{display:none}'
 + '#singbox-score-toolbar .singbox-score-switch{flex-direction:row-reverse;align-self:flex-start;align-items:center;min-height:42px;line-height:1.5}'
 + '#singbox-score-toolbar .singbox-score-range-row{display:flex !important;align-items:center;justify-content:flex-start;gap:6px !important;width:100%;min-width:0;min-height:42px;line-height:1.5}'
 + '#singbox-score-toolbar .singbox-score-range-row>select{flex:0 0 auto}'
 + '.singbox-score-toolbar-left>.singbox-score-filter-row{display:flex !important;flex:0 0 auto;flex-wrap:wrap;align-items:center;gap:6px !important;width:100%;min-width:0;min-height:42px;white-space:normal !important}'
 + '.singbox-score-toolbar-left>.singbox-score-filter-row>input{flex:1 1 56px;width:auto !important;min-width:0;max-width:100% !important}'
 + '.singbox-score-filter-row>.singbox-score-filter-btns{display:grid !important;grid-template-columns:repeat(2,minmax(0,1fr));align-items:center;gap:8px !important;width:112px;flex:0 0 auto;margin-left:auto;white-space:nowrap}'
 + '.singbox-score-filter-row>.singbox-score-filter-btns>.btn{width:100% !important;min-width:0;padding:0 4px !important}'
 + '.singbox-score-filter-row>.singbox-score-filter-btns>.btn{flex:0 0 auto}'
 + '.singbox-score-toolbar-left>.singbox-score-filter-hint{flex:0 0 auto;width:100%;margin-left:0}'
 + '.singbox-score-toolbar-actions{flex-wrap:wrap;align-items:center;justify-content:flex-end}'
 + '.singbox-score-toolbar-actions .btn,.singbox-score-toolbar-actions .singbox-score-clean-wrap{flex:0 0 auto}'
 + '.singbox-score-status-line{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:0}'
 + '.singbox-score-status-line .singbox-score-status-item{display:block;width:auto !important;max-width:100%;white-space:normal !important;overflow:visible !important;text-overflow:clip !important;line-height:1.45}'
 + '.singbox-score-status-line .singbox-score-status-sep{display:none}'
 + '.singbox-score-mobile-sort{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;width:100%;box-sizing:border-box}'
 + '.singbox-score-mobile-sort .singbox-score-mobile-sort-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;width:100%;min-width:0;margin:0 !important;padding:.35rem .15rem !important;font-size:clamp(10px,3vw,12px);line-height:1.2;white-space:nowrap}'
 + '.singbox-score-mobile-sort .singbox-score-mobile-sort-btn[data-active="1"]{color:#2563eb;border-color:#2563eb;background:#eff6ff}'
 + '.singbox-score-mobile-sort .singbox-score-mobile-sort-arrow{position:absolute;right:4px;top:50%;transform:translateY(-50%);display:inline-block;width:6px;font-size:8px;line-height:1;text-align:center}'
 + '.singbox-score-best-pc{display:none !important}'
 + '.singbox-score-best-mobile{display:inline-flex !important;align-items:center;justify-content:center;flex:0 0 auto;box-sizing:border-box;width:90px;height:42px;min-height:42px;margin:0;padding:0;font-size:12px;line-height:1;white-space:nowrap}'
 + '#singbox-score-toolbar .singbox-score-best-mobile{box-sizing:border-box !important;width:90px !important;height:42px !important;min-height:42px !important;padding:0 !important;margin:0 !important;font-size:12px !important;line-height:1 !important;white-space:nowrap !important}'
 + '#singbox-score-toolbar .singbox-score-range-row>.singbox-select{flex:1 1 0;min-width:0;width:auto !important;max-width:100%}'
 + '#singbox-score-toolbar .singbox-score-range-row>.singbox-select>.singbox-select-trigger{box-sizing:border-box;height:42px;min-height:42px}'
 + '#singbox-score-table td.singbox-score-cell-name .singbox-score-best-badge{flex:0 0 auto;height:16px;padding:0 5px;font-size:10px;line-height:14px}'
 + '.singbox-score-toolbar-left>.singbox-score-filter-row>.singbox-score-best-toggle{display:none !important}'
 + '.singbox-score-best-toggle-mobile{display:inline-flex !important;align-items:center;justify-content:center;box-sizing:border-box;flex:0 0 auto;width:16px;min-width:16px;height:42px;min-height:42px;padding:0;margin:0;font-size:12px;line-height:1}'
 + '}';
const SCORE_NARROW_CSS = '@media (max-width:360px){'
 + '#singbox-score-table tbody tr.singbox-score-row{gap:8px 5px;padding:9px 10px}'
 + '#singbox-score-table td.singbox-score-cell-time{font-size:10px !important}'
 + '#singbox-score-table tbody tr.singbox-score-row>td.singbox-score-cell-stars .singbox-score-stars{font-size:10px;letter-spacing:.2px}'
 + '.singbox-score-mobile-sort .singbox-score-mobile-sort-arrow{right:2px;width:5px;font-size:7px}'
 + '}';
const TAB_NARROW_CSS = '@media (max-width:360px){'
 + '#singbox-tab-bar .singbox-tab-btn{padding-left:0 !important;padding-right:0 !important;font-size:10px !important}'
 + '}';
const SCORE_ACTION_GRID_CSS = '@media (min-width:375px) and (max-width:760px){'
 + '.singbox-score-toolbar-actions{display:grid !important;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto auto;align-items:center;justify-content:normal}'
 + '}';
const SCORE_MODAL_CSS = '.modal.singbox-score-modal{box-sizing:border-box;width:min(880px,92vw);max-width:none;max-height:92vh;overflow:auto;display:flex;flex-direction:column}'
 + '.modal.singbox-score-modal>h4{flex:0 0 auto;margin:0 0 12px 0;max-width:100%}'
 + '@media (max-width:600px){.modal.singbox-score-modal{width:94vw;max-width:94vw;max-height:88vh}}';
const VIEW_MODAL_CSS = '.modal.singbox-view-modal{box-sizing:border-box;width:min(960px,92vw,164vh);max-width:none;aspect-ratio:16/9;max-height:92vh;display:flex;flex-direction:column;flex-wrap:nowrap;align-items:stretch;overflow:hidden}'
 + '.modal.singbox-view-modal>h4{flex:0 0 auto;margin:0 0 12px 0;max-width:100%}'
 + '.modal.singbox-view-modal>div{flex:1 1 auto;min-height:0;margin:0;max-width:none}'
 + '@media (max-width:600px){.modal.singbox-view-modal{width:94vw;max-width:94vw;height:80vh;max-height:80vh;aspect-ratio:auto;margin:1rem auto}}';
const BUSY_CSS = '#singbox-busy-overlay{position:fixed;inset:0;z-index:2147483000;align-items:center;justify-content:center;background:rgba(243,245,248,.72);backdrop-filter:blur(1px)}'
 + '#singbox-busy-overlay .singbox-busy-box{display:flex;align-items:center;gap:12px;padding:16px 24px;border:1px solid #d8dee9;border-radius:10px;background:#fff;color:#2f3542;font-size:14px;box-shadow:0 8px 24px rgba(0,0,0,.16);font-family:inherit}'
 + '#singbox-busy-overlay .singbox-spinner{width:16px;height:16px;border:2px solid #d9e0f0;border-top-color:#5e72e4;border-radius:50%;animation:singbox-spin .8s linear infinite;flex:0 0 auto}'
 + '@keyframes singbox-spin{to{transform:rotate(360deg)}}';
const TOAST_CSS = '#singbox-toast-wrap{position:fixed;left:0;right:0;top:34vh;transform:translateY(-50%);z-index:2147483600;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:8px;padding:0 12px;box-sizing:border-box;pointer-events:none}'
 + '.singbox-toast{display:inline-flex;align-items:center;gap:8px;box-sizing:border-box;max-width:min(520px,calc(100vw - 24px));padding:8px 14px 8px 10px;border-radius:10px;background:#fff;color:#1f2937;border:1px solid #e5e7eb;box-shadow:0 8px 22px rgba(15,23,42,.16);font-size:13px;line-height:1.35;animation:singbox-toast-in .18s ease-out;font-family:inherit}'
 + '.singbox-toast.singbox-toast-success{border-color:#bbf7d0}'
 + '.singbox-toast.singbox-toast-error{border-color:#fecaca;color:#991b1b}'
 + '.singbox-toast-icon{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:18px;height:18px}'
 + '.singbox-toast-success .singbox-toast-icon{color:#16a34a}'
 + '.singbox-toast-error .singbox-toast-icon{color:#dc2626}'
 + '.singbox-toast-text{min-width:0;overflow-wrap:anywhere}'
 + '@keyframes singbox-toast-in{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:translateY(0)}}';
const PROFILE_TABLE_CSS = '#singbox-profile-table{width:100% !important;min-width:0 !important;max-width:100% !important;table-layout:fixed}'
 + '#singbox-profile-table-wrap{overflow-x:hidden !important}'
 + '#singbox-profile-table th,#singbox-profile-table td{padding:7px 2px !important;vertical-align:middle !important}'
 + '#singbox-profile-table thead th{line-height:1.15;white-space:nowrap}'
 + '.singbox-profile-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;overflow-wrap:normal;line-height:1.35}'
 + '.singbox-profile-toolbar-hint{font-size:12px;line-height:1.4;color:#6b7280;min-width:0}'
 + '.singbox-profile-type-badge,.singbox-profile-format{box-sizing:border-box;height:18px;min-height:18px;padding:0 5px;font-size:10px;line-height:17px;font-weight:500;font-family:inherit;border-radius:9px;vertical-align:middle}'
 + '.singbox-profile-type-badge{display:inline-flex;align-items:center;justify-content:center;border:1px solid #e5e7eb;background:#f3f4f6;color:#4b5563;white-space:nowrap}'
 + '.singbox-profile-type-badge.is-link{border-color:#bfdbfe;background:#eff6ff;color:#1d4ed8}'
 + '.singbox-profile-format{display:inline-flex;align-items:center;justify-content:center;background:#eef2ff;border:1px solid #c7d2fe;color:#4338ca;white-space:nowrap}'
 + '.singbox-profile-format.is-empty{background:#f3f4f6;border-color:#e5e7eb;color:#9ca3af}'
 + '.singbox-profile-size,.singbox-profile-traffic-text{font-size:12px;color:#374151;white-space:nowrap;font-variant-numeric:tabular-nums}'
 + '.singbox-profile-traffic-text{min-width:0;overflow:hidden;text-overflow:ellipsis}'
 + '.singbox-profile-size.is-empty,.singbox-profile-traffic-text.is-empty{color:#9ca3af}'
 + '.singbox-profile-traffic{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-width:0;max-width:100%}'
 + '.singbox-profile-traffic .singbox-traffic-ring{width:24px;height:24px;flex:0 0 24px}'
 + '.singbox-profile-metric{font-size:12px;color:#374151;white-space:nowrap;font-variant-numeric:tabular-nums}'
 + '.singbox-profile-metric.is-empty{color:#9ca3af}'
 + '.singbox-profile-metric.is-expired{color:#dc2626;font-weight:600}'
 + '.singbox-profile-mobile-expire-label{display:none}'
 + '.singbox-profile-expire-inline,.singbox-profile-cell-mobile-traffic,.singbox-profile-cell-mobile-remaining{display:none}'
 + '.singbox-profile-updated{display:inline-block;max-width:100%;font-size:12px;color:#525f7f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;vertical-align:middle}'
 + '.singbox-profile-updated.is-empty{color:#9ca3af}'
 + '.singbox-profile-actions{display:flex;justify-content:center;gap:4px;flex-wrap:nowrap}'
 + '.singbox-profile-actions .btn{flex:0 0 auto;margin:0 !important;padding-left:4px;padding-right:4px;font-size:12px;line-height:1.2;white-space:nowrap}'
 + '.singbox-profile-cell-mobile-meta{display:none}'
 + '.singbox-profile-cell-mobile-nodes{display:none}'
 + '#singbox-profile-table tbody tr.singbox-profile-empty>td{padding:18px 8px !important;color:#6b7280;text-align:center !important}'
 + '@media (min-width:761px){#singbox-profile-table td.singbox-profile-cell-updated .singbox-profile-updated{white-space:normal;overflow:visible;text-overflow:clip;line-height:1.25}}'
 + '@media (max-width:760px){'
 + '.singbox-profile-panel{height:auto !important;min-height:0 !important;max-height:none !important;padding:12px !important;gap:10px !important;overflow:visible !important}'
 + '.singbox-profile-panel .singbox-score-toolbar{flex-direction:column !important;align-items:stretch !important;gap:8px !important;padding:10px !important}'
 + '.singbox-profile-panel .singbox-score-toolbar-left{flex-direction:column;align-items:stretch;gap:8px}'
 + '.singbox-profile-panel .singbox-profile-toolbar-hint{width:100%;white-space:normal;text-align:center}'
 + '#singbox-profile-table-wrap{flex:0 0 auto !important;min-height:0;overflow:visible !important}'
 + '#singbox-profile-table{display:block !important;width:100% !important;min-width:0 !important;max-width:100% !important;table-layout:auto;border-collapse:separate;border-spacing:0}'
 + '#singbox-profile-table colgroup,#singbox-profile-table thead{display:none}'
 + '#singbox-profile-table tbody{display:flex !important;flex-direction:column;gap:10px}'
 + '#singbox-profile-table tbody tr.singbox-profile-row{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:6px;box-sizing:border-box;padding:12px;border:1px solid #e5e7eb;border-radius:12px;background:#fff;box-shadow:0 1px 3px rgba(15,23,42,.06)}'
 + '#singbox-profile-table tbody tr.singbox-profile-row{-webkit-tap-highlight-color:transparent}'
 + '#singbox-profile-table tbody tr.singbox-profile-row>td{display:block;box-sizing:border-box;min-width:0;padding:0 !important;border:0;text-align:left !important;vertical-align:top !important;font-size:12px;line-height:16px}'
 + '#singbox-profile-table tbody tr.singbox-profile-row>td[data-label]::before{content:attr(data-label);display:block;height:12px;margin-bottom:4px;font-size:10px;font-weight:400;line-height:12px;color:#6b7280;white-space:nowrap}'
 + '#singbox-profile-table td.singbox-profile-cell-name{grid-column:1 / span 8;grid-row:1;min-height:48px}'
 + '#singbox-profile-table td.singbox-profile-cell-name .singbox-profile-name{display:block;min-width:0;font-size:12px;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;overflow-wrap:normal}'
 + '#singbox-profile-table td.singbox-profile-cell-name .singbox-profile-expire-inline{display:block;margin-top:2px;font-size:12px;line-height:16px;color:#525f7f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
 + '#singbox-profile-table td.singbox-profile-cell-name .singbox-profile-expire-inline.is-expired{color:#dc2626;font-weight:600}'
 + '#singbox-profile-table td.singbox-profile-cell-traffic,#singbox-profile-table td.singbox-profile-cell-expire{display:none !important}'
 + '#singbox-profile-table td.singbox-profile-cell-mobile-traffic{grid-column:1 / span 4;grid-row:2;min-height:44px}'
 + '#singbox-profile-table td.singbox-profile-cell-mobile-remaining{grid-column:6 / span 4;grid-row:2;min-height:44px}'
 + '#singbox-profile-table .singbox-profile-mobile-traffic-text{display:block;font-size:12px;line-height:16px;color:#374151;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
 + '#singbox-profile-table .singbox-profile-mobile-traffic-text.is-empty{color:#9ca3af}'
 + '#singbox-profile-table .singbox-profile-mobile-remaining{display:flex;align-items:center;gap:6px;min-width:0}'
 + '#singbox-profile-table .singbox-profile-mobile-remaining-text{font-size:12px;line-height:16px;white-space:nowrap;font-variant-numeric:tabular-nums}'
 + '#singbox-profile-table td.singbox-profile-cell-source,#singbox-profile-table td.singbox-profile-cell-format,#singbox-profile-table td.singbox-profile-cell-size,#singbox-profile-table td.singbox-profile-cell-updated{display:none !important}'
 + '#singbox-profile-table td.singbox-profile-cell-nodes{display:none !important}'
 + '#singbox-profile-table tbody tr.singbox-profile-row.is-local>td.singbox-profile-cell-mobile-traffic,#singbox-profile-table tbody tr.singbox-profile-row.is-local>td.singbox-profile-cell-mobile-remaining,#singbox-profile-table tbody tr.singbox-profile-row.is-local .singbox-profile-expire-inline{display:none !important}'
 + '#singbox-profile-table tbody tr.singbox-profile-row.is-local>td.singbox-profile-cell-mobile-meta{grid-column:1 / span 8;grid-row:2}'
 + '#singbox-profile-table tbody tr.singbox-profile-row.is-local>td.singbox-profile-cell-actions{grid-row:1 / span 2}'
 + '#singbox-profile-table tbody tr.singbox-profile-row.is-local td.singbox-profile-cell-name{min-height:52px}'
 + '#singbox-profile-table .singbox-profile-type-badge,#singbox-profile-table .singbox-profile-format{box-sizing:border-box;height:18px;min-height:18px;padding:0 4px;font-size:10px;line-height:17px;font-weight:500;font-family:inherit;border-radius:9px}'
 + '#singbox-profile-table .singbox-profile-size{font-size:12px}'
 + '#singbox-profile-table td.singbox-profile-cell-mobile-meta{display:block !important;position:relative;z-index:2;grid-column:1 / -1;grid-row:3;min-height:32px;text-align:left !important}'
 + '#singbox-profile-table td.singbox-profile-cell-mobile-nodes{display:block !important;position:relative;z-index:3;grid-column:9 / span 4;grid-row:1;align-self:start;text-align:right !important;padding:0 !important}'
 + '#singbox-profile-table .singbox-profile-mobile-nodes-label{font-size:10px;line-height:16px;color:#6b7280;white-space:nowrap}'
 + '#singbox-profile-table .singbox-profile-mobile-nodes-value{font-size:12px;line-height:16px;color:#374151;white-space:nowrap;font-variant-numeric:tabular-nums}'
 + '#singbox-profile-table .singbox-profile-mobile-meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) minmax(0,2.2fr);align-items:start;column-gap:8px;width:100%}'
 + '#singbox-profile-table .singbox-profile-mobile-meta-item{display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-width:0;text-align:left}'
 + '#singbox-profile-table .singbox-profile-mobile-meta-label{display:block;font-size:10px;line-height:12px;color:#6b7280;white-space:nowrap}'
 + '#singbox-profile-table .singbox-profile-mobile-meta-value{display:flex;align-items:center;min-width:0;max-width:100%;font-size:12px;line-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
 + '#singbox-profile-table .singbox-profile-mobile-meta-item.is-updated{text-align:right}'
 + '#singbox-profile-table .singbox-profile-mobile-meta-item.is-updated .singbox-profile-mobile-meta-label{text-align:right}'
 + '#singbox-profile-table .singbox-profile-mobile-meta-item.is-updated .singbox-profile-mobile-meta-value{display:block;font-size:12px;line-height:16px;text-align:right;white-space:nowrap;overflow:visible;text-overflow:clip;font-variant-numeric:tabular-nums}'
 + '#singbox-profile-table .singbox-profile-mobile-meta-item.is-updated .singbox-profile-updated{display:inline;max-width:none;font-size:12px;line-height:16px;overflow:visible;text-overflow:clip}'
 + '#singbox-profile-table tbody tr.singbox-profile-row>td.singbox-profile-cell-actions{grid-column:9 / span 4;grid-row:1 / span 3;display:flex;flex-direction:column;justify-content:center;align-items:stretch}'
 + '#singbox-profile-table .singbox-profile-actions{display:grid !important;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:auto auto;align-content:center;align-items:center;gap:6px !important;width:100%;height:100%;margin:0}'
 + '#singbox-profile-table .singbox-profile-actions .btn{width:100%;min-width:0;margin:0 !important;padding:.3rem .15rem;font-size:12px;line-height:1.2}'
 + '#singbox-profile-table tbody tr.singbox-profile-empty{display:block;padding:18px 8px;border:1px dashed #d1d5db;border-radius:10px;background:#f9fafb;text-align:center;color:#6b7280}'
 + '#singbox-profile-table tbody tr.singbox-profile-empty>td{display:block;padding:0 !important;text-align:center !important}'
 + '}'
 + '@media (max-width:360px){'
 + '#singbox-profile-table tbody tr.singbox-profile-row{gap:5px;padding:9px 10px}'
 + '#singbox-profile-table .singbox-profile-mobile-meta-item.is-updated .singbox-profile-mobile-meta-value{font-size:10px}'
 + '#singbox-profile-table .singbox-profile-type-badge,#singbox-profile-table .singbox-profile-format{box-sizing:border-box;height:17px;min-height:17px;padding:0 3px;font-size:9px;line-height:16px;border-radius:8px}'
 + '#singbox-profile-table .singbox-profile-size{font-size:9px}'
 + '#singbox-profile-table .singbox-profile-mobile-meta-label{font-size:9px}'
 + '#singbox-profile-table .singbox-profile-actions{gap:5px !important}'
 + '#singbox-profile-table .singbox-profile-actions .btn{padding:.26rem .1rem;font-size:11px}'
 + '}';
const RESPONSIVE_CSS = PROFILE_TABLE_CSS
 + '.singbox-cron-label{grid-column:1;grid-row:1}.singbox-cron-input{grid-column:2;grid-row:1}.singbox-cron-result{grid-column:2;grid-row:2}'
 + '#singbox-tab-bar{box-sizing:border-box}'
 + '#singbox-tab-bar .singbox-tab-btn{box-sizing:border-box;margin:0 !important;white-space:nowrap}'
 + '@media (max-width:760px){'
 + '#singbox-tab-bar{display:grid !important;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px !important;margin-top:10px !important;padding-left:12px !important;padding-right:12px !important}'
 + '#singbox-tab-bar .singbox-tab-btn{width:100%;min-width:0;margin:0 !important;padding:.3rem .05rem !important;font-size:clamp(10px,2.9vw,12px) !important;line-height:1.2;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
 + '.singbox-tab-panel{padding:12px !important}'
 + '}'
 + '@media (max-width:600px){.singbox-cron-result{grid-column:1 / -1}#singbox-log-actions .btn{padding-left:.45rem;padding-right:.45rem}}';

return view.extend({
 load: () => Promise.all([methods.status(), methods.profiles(), uci.load('singbox').catch(() => [])]),
 render: function(data) {
  ensureStyle('singbox-list-style', LIST_TABLE_CSS);
  ensureStyle('singbox-responsive-style', RESPONSIVE_CSS);
  ensureStyle('singbox-tab-narrow-style', TAB_NARROW_CSS);
  ensureStyle('singbox-select-style', SELECT_CSS);
  ensureStyle('singbox-score-style', SCORE_TABLE_CSS);
  ensureStyle('singbox-score-narrow-style', SCORE_NARROW_CSS);
  ensureStyle('singbox-score-action-grid-style', SCORE_ACTION_GRID_CSS);
  ensureStyle('singbox-score-modal-style', SCORE_MODAL_CSS);
  ensureStyle('singbox-direct-style', DIRECT_TABLE_CSS);
  this.busy = false; this.state = data[0]; this.profiles = data[1].profiles || [];
  this.uciLoaded = Boolean(uci.get('singbox', 'main'));
  this.scoreStatus = null; this.scoreData = null; this.scoreDataRange = 0; this.scoreDataLoadedAt = 0; this.scoreLoading = false;
  this.scorePolling = false; this.scoreActionBusy = false; this.scoreNotice = null; this.scorePendingAt = 0; this.scoreInitializing = false;
  this.scoreReloadPending = false; this.scoreLoadingPromise = null;
  this.scoreLive = {}; this.scoreActive = new Set(); this.scorePending = {}; this.scoreRunPendingAt = 0; this.scoreFastUntil = 0; this.scoreTestInFlight = {};
  this.scoreSortKey = null; this.scoreSortDir = 0; this.scoreHeadCells = {};
  this.scoreFilterQuery = '';
  this.directSortKey = null; this.directSortDir = 0; this.directHeadCells = {}; this.directMobileSortBtns = {};
  this.directFilterQuery = '';
  this.scoreBestView = false; this.scoreBestBtn = null; this.scoreBestBtnMobile = null;
  this.scoreBestBadgeToggle = null; this.scoreBestBadgeToggleLabel = null;
  this.scoreBestBadgeToggleMobile = null; this.scoreBestBadgeToggleLabelMobile = null;
  try { this.scoreShowBestBadge = Boolean(window.localStorage && window.localStorage.getItem(SCORE_BEST_BADGE_KEY) === '1'); } catch (_) { this.scoreShowBestBadge = false; }
  this.directPolling = false; this.directData = null; this.directSamples = {}; this.directRates = {};
  this.saved = null; this.autoDraftChecked = false; this.stateLine = E('div'); this.profileSelect = createSelect([], { name:'profile', placeholder:'请选择', onChange:() => this.updateDraftIndicator() });
  this.profileSelect.style.cssText = 'width:260px;min-width:0;max-width:100%;margin:0';
  this.auto = E('input', { type:'checkbox', style:'margin:0;display:block', change: () => { this.autoDraftChecked = this.auto.checked; this.updateDraftIndicator(); } });
  this.times = E('input', { 'class':'cbi-input-text singbox-cron-input', type:'text', placeholder:'0 9,19 * * *', style:'width:260px;min-width:0;max-width:100%;margin:0', input: () => this.updateDraftIndicator() });
  this.boot = E('input', { type:'checkbox', style:'margin:0;display:block', change: () => this.updateDraftIndicator() }); this.boot.checked = true;
  this.delay = E('input', { 'class':'cbi-input-text', type:'number', min:0, max:300, style:'width:140px;min-width:0;max-width:100%;margin:0', input: () => this.updateDraftIndicator() }); this.delay.value = '10';
  this.last = E('p', { 'class':'singbox-cron-result', style:'margin:0;padding:0;font-size:13px;line-height:1.5;color:#525f7f' });
  this.profileRows = E('tbody', { style:'display:table-row-group' });
  this.profileStatusLine = E('div', { 'class':'singbox-score-status-line singbox-profile-status-line', style:'font-size:13px;color:#525f7f;line-height:1.5;flex:0 0 auto;min-height:20px' });
  const profileHeadRow = E('tr', {}, [['名称','left'],['来源类型','center'],['文件类型','center'],['文件大小','center'],['节点数量','center'],['流量','center'],['到期时间','center'],['最近更新','center'],['操作','center']].map(([label,align]) => E('th', { style:'text-align:' + align }, label)));
  const profileColumnWidths = ['10%','7.5%','7.5%','7.5%','7.5%','16%','9%','17%','18%'];
  const profileList = buildListTable('singbox-profile-table', profileColumnWidths, profileHeadRow, this.profileRows, {
   tableStyle:'display:table;margin:0',
   wrapStyle:'flex:1 1 auto;min-height:0'
  });
  const table = profileList.wrap;
  this.logText = E('pre', { style:'box-sizing:border-box;width:100%;flex:1 1 auto;min-width:0;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;white-space:pre;background:#fff;color:#111827;border:1px solid #cbd5e1;border-radius:8px;padding:12px;margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:1.5' });
  this.clientLevel = createSelect(LEVELS, { name:'client-level', style:'min-width:84px', onChange:() => this.renderLogs() });
  this.coreLevel = createSelect(LEVELS, { name:'core-level', style:'min-width:84px', onChange:() => this.renderLogs() });
  this.clientLevel.value = 'info'; this.coreLevel.value = 'info';
  this.logKind = 'client'; this.logData = { client:'', core:'' };
  const levelLabelStyle = 'display:inline-flex;align-items:center;gap:6px';
  this.clientLevelLabel = E('span', { style:levelLabelStyle }, ['客户端日志级别 ', this.clientLevel]);
  this.coreLevelLabel = E('span', { style:levelLabelStyle }, ['内核日志级别 ', this.coreLevel]);
  this.logButtons = { client:btn('客户端日志', () => this.selectLog('client')), core:btn('内核日志', () => this.selectLog('core')) };
  for (const b of Object.values(this.logButtons)) b.style.margin = '0';
  const logTabs = E('div', { style:'display:flex;gap:8px;flex:0 0 auto' }, Object.values(this.logButtons));
  const logActionStyle = 'margin:0;flex:0 0 auto;white-space:nowrap';
  const scrollTop = btn('滚动到顶部', () => this.logText.scrollTop = 0); scrollTop.style.cssText = logActionStyle;
  const scrollBottom = btn('滚动到底部', () => this.logText.scrollTop = this.logText.scrollHeight); scrollBottom.style.cssText = logActionStyle;
  const clearLog = btn('清空日志', () => this.clearLog()); clearLog.style.cssText = logActionStyle;
  const logLevelGroup = E('div', { style:'display:flex;align-items:center;gap:8px;flex-wrap:nowrap;flex:0 0 auto' }, [this.clientLevelLabel, this.coreLevelLabel]);
  const logActionGroup = E('div', { id:'singbox-log-actions', style:'display:flex;align-items:center;gap:4px;flex-wrap:nowrap;flex:0 0 auto' }, [scrollTop, scrollBottom, clearLog]);
  const logToolbar = E('div', { style:'display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:0 0 auto' }, [logLevelGroup, logActionGroup]);
  const addProfile = btn('新增配置', () => this.profileModal(), 'cbi-button-save');
  addProfile.style.cssText = 'margin:0;box-sizing:border-box;padding-left:0;padding-right:0;height:38px;min-height:38px;line-height:1';
  addProfile.style.setProperty('width', '100px', 'important');
  const profileToolbar = E('div', { id:'singbox-profile-toolbar', 'class':'singbox-score-toolbar', style:'display:flex;align-items:center;gap:10px 12px;flex-wrap:wrap;flex:0 0 auto;width:100%;min-height:56px;box-sizing:border-box;padding:8px 10px;border:1px solid #e5e7eb;border-radius:10px;background:#f8fafc' }, [
   E('div', { 'class':'singbox-score-toolbar-left', style:'display:flex;align-items:center;gap:10px;flex-wrap:wrap;flex:1 1 auto;min-width:0' }, [
    addProfile,
    E('span', { 'class':'singbox-profile-toolbar-hint' }, '订阅更新时同步刷新流量、到期时间与文件信息')
   ])
  ]);
  const cronRow = E('div', { 'class':'cbi-value', style:FORM_GRID_STYLE }, [
   E('label', { 'class':'cbi-value-title singbox-cron-label', style:FORM_LABEL_STYLE }, 'Cron 表达式'),
   this.times,
   this.last
  ]);
  this.scoreRange = createSelect(SCORE_RANGES, { name:'score-range', onChange:() => { this.scoreNotice = null; this.loadScoreData(true); } });
  this.scoreRange.style.cssText = 'width:120px;min-width:0;margin:0';
  this.scoreRange.value = '86400';
  this.scoreStatusLine = E('div', { 'class':'singbox-score-status-line', style:'font-size:13px;color:#525f7f;line-height:1.5;flex:0 0 auto;min-height:20px' });
  this.scoreTbody = E('tbody', { style:'display:table-row-group' });
  this.scoreHeadCells = {};
  const scoreHeadRow = E('tr', {}, SCORE_COLUMNS.map(col => {
   const arrow = E('span', { 'class':'singbox-score-sort' }, '');
   const th = E('th', { style:'text-align:' + col.align, title:'点击排序：降序 → 升序 → 恢复默认', click: () => this.toggleScoreSort(col.key) }, [
    E('span', { 'class':'singbox-score-sort-wrap' }, [E('span', { 'class':'singbox-score-sort-label' }, col.label), arrow])
   ]);
   this.scoreHeadCells[col.key] = { th, arrow };
   return th;
  }));
  const scoreList = buildListTable('singbox-score-table', ['12%','18%','8%','9%','8%','8%','12%','9%','16%'], scoreHeadRow, this.scoreTbody, {
   wrapStyle:'flex:1 1 auto;min-height:0'
  });
  this.scoreTable = scoreList.table;
  this.scoreMobileSortBtns = {};
  const scoreMobileSortBar = E('div', { id:'singbox-score-mobile-sort', 'class':'singbox-score-mobile-sort' }, SCORE_MOBILE_SORTS.map(([key,label]) => {
   const arrow = E('span', { 'class':'singbox-score-mobile-sort-arrow' }, '');
   const b = btn([E('span', {}, label), arrow], () => this.toggleScoreSort(key), 'singbox-score-mobile-sort-btn');
   b.setAttribute('title', '点击排序：降序 → 升序 → 恢复默认');
   this.scoreMobileSortBtns[key] = { btn:b, arrow };
   return b;
  }));
  this.scoreTableWrap = scoreList.wrap;
  this.scoreRunBtn = btn('立即测速', () => this.scoreRun()); this.scoreRunBtn.style.cssText = 'margin:0;background:#2563eb;color:#fff;border-color:#2563eb';
  this.scoreSyncBtn = btn('同步节点', () => this.scoreSync()); this.scoreSyncBtn.style.cssText = 'margin:0';
  const scoreClean = this.buildScoreCleanButton();
  this.scoreDeleteBtn = scoreClean.button;
  this.scoreSettingsBtn = btn('设置', () => this.openScoreSettings()); this.scoreSettingsBtn.style.cssText = 'margin:0';
  this.scoreMasterToggle = E('input', { type:'checkbox', style:'position:absolute;opacity:0;width:0;height:0;margin:0', change: () => this.updateDraftIndicator() });
  const scoreMasterLabel = E('label', { 'class':'singbox-score-switch', title:'修改后请点击页面右下角保存按钮' }, [
   this.scoreMasterToggle,
   E('span', { 'class':'singbox-score-switch-track', 'aria-hidden':'true' }),
   E('span', {}, '节点评分')
  ]);
  this.scoreFilterInput = E('input', { 'class':'cbi-input-text', type:'text', placeholder:'搜索节点名称', style:'width:140px;min-width:0;max-width:100%;margin:0', keydown: ev => { if (ev && ev.key === 'Enter') { if (ev.preventDefault) ev.preventDefault(); this.applyScoreFilter(); } } });
  this.scoreFilterInput.value = '';
  this.scoreFilterBtn = btn('过滤', () => { this.applyScoreFilter(); if (this.scoreFilterBtn && this.scoreFilterBtn.blur) this.scoreFilterBtn.blur(); }, 'singbox-score-filter-btn'); this.scoreFilterBtn.style.margin = '0';
  this.scoreFilterResetBtn = btn('重置', () => { this.resetScoreFilter(); if (this.scoreFilterResetBtn && this.scoreFilterResetBtn.blur) this.scoreFilterResetBtn.blur(); }, 'singbox-score-filter-btn'); this.scoreFilterResetBtn.style.margin = '0';
  this.scoreBestBtn = btn('查看最佳节点', () => this.toggleScoreBestView(), 'singbox-score-best-btn singbox-score-best-pc'); this.scoreBestBtn.style.margin = '0';
  this.scoreBestBtnMobile = btn('查看最佳节点', () => this.toggleScoreBestView(), 'singbox-score-best-btn singbox-score-best-mobile'); this.scoreBestBtnMobile.style.margin = '0';
  this.scoreBestBadgeToggle = E('input', { type:'checkbox', 'aria-label':'始终显示「最佳」徽章', style:'margin:0;width:16px;height:16px;accent-color:#f59e0b;cursor:pointer;flex:0 0 auto', change: () => this.onScoreBestBadgeChange(Boolean(this.scoreBestBadgeToggle && this.scoreBestBadgeToggle.checked)) });
  this.scoreBestBadgeToggle.checked = Boolean(this.scoreShowBestBadge);
  this.scoreBestBadgeToggleLabel = E('label', { 'class':'singbox-score-best-toggle', title:'勾选后，始终在节点评分列表显示「最佳」徽章' }, [this.scoreBestBadgeToggle, E('span', { 'class':'singbox-score-best-toggle-text' }, '始终显示「最佳」徽章')]);
  this.scoreBestBadgeToggleMobile = E('input', { type:'checkbox', 'aria-label':'始终显示「最佳」徽章', style:'margin:0;width:16px;height:16px;accent-color:#f59e0b;cursor:pointer;flex:0 0 auto', change: () => this.onScoreBestBadgeChange(Boolean(this.scoreBestBadgeToggleMobile && this.scoreBestBadgeToggleMobile.checked)) });
  this.scoreBestBadgeToggleMobile.checked = Boolean(this.scoreShowBestBadge);
  this.scoreBestBadgeToggleLabelMobile = E('label', { 'class':'singbox-score-best-toggle singbox-score-best-toggle-mobile', title:'始终显示「最佳」徽章' }, [this.scoreBestBadgeToggleMobile]);
  const scoreFilterBtns = E('span', { 'class':'singbox-score-filter-btns', style:'display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;white-space:nowrap' }, [this.scoreFilterBtn, this.scoreFilterResetBtn, this.scoreBestBtn]);
  this.scoreFilterHint = E('span', { style:'font-size:12px;color:#6b7280;white-space:nowrap;margin-left:2px' });
  const scoreLeftGroup = E('div', { 'class':'singbox-score-toolbar-left', style:'display:flex;align-items:center;gap:10px;flex-wrap:wrap;flex:1 1 auto;min-width:0' }, [
   scoreMasterLabel,
   E('span', { 'class':'singbox-score-divider' }),
   E('span', { 'class':'singbox-score-range-row', style:'display:inline-flex;align-items:center;gap:6px;font-size:13px;color:#525f7f;white-space:nowrap' }, [
    E('span', {}, '统计范围'), this.scoreRange, this.scoreBestBtnMobile, this.scoreBestBadgeToggleLabelMobile
   ]),
   E('span', { 'class':'singbox-score-divider' }),
   E('span', { 'class':'singbox-score-filter-row', style:'display:inline-flex;align-items:center;gap:6px;font-size:13px;color:#525f7f;white-space:nowrap' }, [
    E('span', {}, '节点过滤'), this.scoreFilterInput, scoreFilterBtns, this.scoreBestBadgeToggleLabel
   ]),
   this.scoreFilterHint
  ]);
  const scoreActionGroup = E('div', { 'class':'singbox-score-toolbar-actions', style:'display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:0 0 auto;margin-left:auto' }, [
   this.scoreRunBtn, this.scoreSyncBtn, scoreClean.wrap, this.scoreSettingsBtn
  ]);
  const scoreToolbar = E('div', { id:'singbox-score-toolbar', 'class':'singbox-score-toolbar', style:'display:flex;align-items:center;gap:10px 12px;flex-wrap:wrap;flex:0 0 auto;width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #e5e7eb;border-radius:10px;background:#f8fafc' }, [
   scoreLeftGroup, scoreActionGroup
  ]);
  this.updateScoreBestControls();
  this.directStatusLine = E('div', { 'class':'singbox-score-status-line singbox-direct-status-line', style:'font-size:13px;color:#525f7f;line-height:1.5;flex:0 0 auto;min-height:20px' });
  this.directTbody = E('tbody', { style:'display:table-row-group' });
  this.directHeadCells = {};
  const directHeadRow = E('tr', {}, DIRECT_COLUMNS.map(col => {
   const arrow = E('span', { 'class':'singbox-score-sort' }, '');
   const th = E('th', { style:'text-align:' + col.align, title:'点击排序：降序 → 升序 → 恢复默认', click: () => this.toggleDirectSort(col.key) }, [
    E('span', { 'class':'singbox-score-sort-wrap' }, [E('span', {}, col.label), arrow])
   ]);
   this.directHeadCells[col.key] = { th, arrow };
   return th;
  }));
  const directList = buildListTable('singbox-direct-table', ['11%','12%','15%','14%','6%','9%','9%','8%','8%','8%'], directHeadRow, this.directTbody, {
   wrapStyle:'flex:1 1 auto;min-height:0'
  });
  this.directTableWrap = directList.wrap;
  this.directMobileSortBtns = {};
  const directMobileSortBar = E('div', { id:'singbox-direct-mobile-sort', 'class':'singbox-score-mobile-sort' }, DIRECT_MOBILE_SORTS.map(([key,label]) => {
   const arrow = E('span', { 'class':'singbox-score-mobile-sort-arrow' }, '');
   const b = btn([E('span', {}, label), arrow], () => this.toggleDirectSort(key), 'singbox-score-mobile-sort-btn');
   b.setAttribute('title', '点击排序：降序 → 升序 → 恢复默认');
   this.directMobileSortBtns[key] = { btn:b, arrow };
   return b;
  }));
  this.directFilterInput = E('input', { 'class':'cbi-input-text', type:'text', placeholder:'搜索域名或 IP', style:'width:170px;min-width:0;max-width:100%;margin:0', keydown: ev => { if (ev && ev.key === 'Enter') { if (ev.preventDefault) ev.preventDefault(); this.applyDirectFilter(); } } });
  this.directFilterInput.value = '';
  this.directFilterBtn = btn('过滤', () => { this.applyDirectFilter(); if (this.directFilterBtn && this.directFilterBtn.blur) this.directFilterBtn.blur(); }, 'singbox-score-filter-btn'); this.directFilterBtn.style.margin = '0';
  this.directFilterResetBtn = btn('重置', () => { this.resetDirectFilter(); if (this.directFilterResetBtn && this.directFilterResetBtn.blur) this.directFilterResetBtn.blur(); }, 'singbox-score-filter-btn'); this.directFilterResetBtn.style.margin = '0';
  const directFilterBtns = E('span', { 'class':'singbox-score-filter-btns', style:'display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;white-space:nowrap' }, [this.directFilterBtn, this.directFilterResetBtn]);
  this.directFilterHint = E('span', { 'class':'singbox-score-filter-hint', style:'font-size:12px;color:#6b7280;white-space:nowrap;margin-left:2px' });
  this.directRefreshBtn = btn('刷新', () => this.pollDirect(true));
  this.directRefreshBtn.style.cssText = 'margin:0;flex:0 0 auto;white-space:nowrap';
  const directToolbar = E('div', { id:'singbox-direct-toolbar', 'class':'singbox-score-toolbar singbox-direct-toolbar', style:'display:flex;align-items:center;gap:10px 12px;flex-wrap:wrap;flex:0 0 auto;width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #e5e7eb;border-radius:10px;background:#f8fafc' }, [
   E('div', { 'class':'singbox-score-toolbar-left', style:'display:flex;align-items:center;gap:10px;flex-wrap:wrap;flex:1 1 auto;min-width:0' }, [
    E('span', { style:'display:inline-flex;align-items:center;gap:7px;font-size:13px;font-weight:600;color:#374151;white-space:nowrap' }, [
     E('span', { 'class':'singbox-direct-live-dot' }),
     E('span', {}, '系统直连')
    ]),
    E('span', { 'class':'singbox-score-filter-row', style:'display:inline-flex;align-items:center;gap:6px;font-size:13px;color:#525f7f;white-space:nowrap' }, [
     E('span', {}, '连接过滤'), this.directFilterInput, directFilterBtns
    ]),
    this.directFilterHint,
    E('span', { 'class':'singbox-direct-toolbar-hint' }, '仅显示未进入 sing-box TUN 的转发连接（新连接生效）；UDP 不区分 QUIC')
   ]),
   E('div', { 'class':'singbox-score-toolbar-actions', style:'display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:0 0 auto;margin-left:auto' }, [this.directRefreshBtn])
  ]);
  this.tabs = {
   start: E('div', { 'class':'cbi-section singbox-tab-panel', style:TAB_PANEL_STYLE }, [
    row('启动配置', this.profileSelect), row('启用定时更新', this.auto), cronRow
   ]),
   profiles: E('div', { 'class':'cbi-section singbox-tab-panel singbox-profile-panel', style:SCORE_PANEL_STYLE }, [profileToolbar, this.profileStatusLine, table]),
   score: E('div', { 'class':'cbi-section singbox-tab-panel singbox-score-panel', style:SCORE_PANEL_STYLE }, [scoreToolbar, this.scoreStatusLine, scoreMobileSortBar, this.scoreTableWrap]),
   direct: E('div', { 'class':'cbi-section singbox-tab-panel singbox-score-panel singbox-direct-panel', style:SCORE_PANEL_STYLE }, [directToolbar, this.directStatusLine, directMobileSortBar, this.directTableWrap]),
   boot: E('div', { 'class':'cbi-section singbox-tab-panel', style:TAB_PANEL_STYLE }, [row('开机自启', this.boot), row('启动延迟（秒）', this.delay)]),
   logs: E('div', { 'class':'cbi-section singbox-tab-panel', style:TAB_PANEL_STYLE }, [logTabs, logToolbar, this.logText])
  };
  this.tabButtons = {}; const tabBar = E('div', { id:'singbox-tab-bar', 'class':'cbi-tabmenu', style:'display:flex;gap:8px;flex-wrap:wrap;margin:1rem 0 0 0;padding-left:clamp(2rem,10vw,12rem)' });
  for (const [key,label] of [['start','首页'],['profiles','配置管理'],['score','节点评分'],['direct','系统直连'],['boot','开机自启'],['logs','日志']]) {
   const b = btn(label, () => this.showTab(key), 'singbox-tab-btn'); this.tabButtons[key] = b; tabBar.appendChild(b);
  }
  this.startButton = btn('启动', () => this.action('start')); this.startButton.style.cssText = 'margin:0;background:#2563eb;color:#fff;border-color:#2563eb';
  this.stopButton = btn('停止', () => this.action('stop')); this.stopButton.style.cssText = 'margin:0;background:#dc2626;color:#fff;border-color:#dc2626';
  this.restartButton = btn('重启', () => this.action('restart')); this.restartButton.style.cssText = 'margin:0;background:#222;color:#fff;border-color:#222';
  this.updateRestartButton = btn('更新配置并重启', () => this.updateRestart()); this.updateRestartButton.style.cssText = 'margin:0;background:#0ea5e9;color:#fff;border-color:#0ea5e9';
  const panelButtonStyle = 'margin:0;flex:0 0 auto;white-space:nowrap';
  const officialButton = btn('打开官方面板', () => this.openPanel('official')); officialButton.style.cssText = panelButtonStyle;
  const clashButton = btn('打开 Clash 面板', () => this.openPanel('clash')); clashButton.style.cssText = panelButtonStyle;
  const panelActions = E('div', { style:'display:flex;gap:8px;flex-wrap:nowrap;align-items:center;flex:0 0 auto' }, [officialButton, clashButton]);
  const statusActions = E('div', { style:'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px' }, [
   this.startButton, this.stopButton, this.restartButton, this.updateRestartButton, panelActions
  ]);
  const statusSection = E('div', { 'class':'cbi-section' }, [
   E('h3', { style:'padding:1rem 1.1rem .75rem 1.1rem' }, '仪表盘'),
   E('div', { style:'padding:0 1.1rem 1rem 1.1rem' }, [this.stateLine, statusActions])
  ]);
  const title = E('h2', { style:'display:flex;align-items:center;gap:8px' }, [
   E('img', { src:L.resource('view/singbox/icon.svg'), alt:'', 'aria-hidden':'true', style:'height:1em;width:auto;aspect-ratio:728 / 820;display:block;flex:0 0 auto' }),
   E('span', {}, 'SingBox')
  ]);
  const root = E('div', { 'class':'cbi-map' }, [title, statusSection, tabBar, ...Object.values(this.tabs)]);
  this.showTab(this.loadSavedTab()); this.selectLog('client'); this.refresh(data[0], data[1]);
  this.syncScoreControlWidth();
  if (typeof ResizeObserver !== 'undefined' && this.scoreFilterInput) {
   if (this._scoreWidthObserver) this._scoreWidthObserver.disconnect();
   this._scoreWidthObserver = new ResizeObserver(() => this.syncScoreControlWidth());
   this._scoreWidthObserver.observe(this.scoreFilterInput);
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
   if (!this._scoreResizeHandler) this._scoreResizeHandler = () => this.syncScoreControlWidth();
   window.addEventListener('resize', this._scoreResizeHandler);
  }
  this._poller = () => Promise.all([methods.status(), methods.profiles()]).then(async values => {
   if (!root.isConnected) {
    ui.hideIndicator('singbox-changes'); poll.remove(this._poller);
    if (this._directPoller) poll.remove(this._directPoller);
    if (this._scoreWidthObserver) this._scoreWidthObserver.disconnect();
    if (typeof window !== 'undefined' && window.removeEventListener && this._scoreResizeHandler) window.removeEventListener('resize', this._scoreResizeHandler);
    return;
   }
   if (this.busy) return;
   this.refresh(values[0], values[1], true);
   if (this.activeTab === 'logs') await this.loadLogs();
   if (this.activeTab === 'score') await this.pollScore();
  }); poll.add(this._poller, 3);
  this._scorePoller = () => {
   if (!root.isConnected) { poll.remove(this._scorePoller); return; }
   if (this.busy || this.activeTab !== 'score') return;
   if (this.scoreNeedsFastPoll()) return this.pollScore();
  };
  poll.add(this._scorePoller, 1);
  this._directPoller = () => {
   if (!root.isConnected) { poll.remove(this._directPoller); return; }
   if (this.busy || this.activeTab !== 'direct') return;
   return this.pollDirect();
  };
  poll.add(this._directPoller, 2);
  return root;
 },
 log: function(message, level) {
  const clean = String(message || '操作完成').slice(0,300);
  methods.log_write(normalizeLevel(level), clean).catch(() => {});
  if (this.activeTab === 'logs' && !this.busy) this.loadLogs();
 },
 loadSavedTab: function() {
  try {
   const saved = window.localStorage && window.localStorage.getItem(TAB_STORAGE_KEY);
   if (saved && this.tabs && this.tabs[saved]) return saved;
  } catch (_) {}
  return 'start';
 },
 showTab: function(key) {
  if (this.busy) return;
  if (!this.tabs || !this.tabs[key]) key = 'start';
  this.activeTab = key;
  try { if (window.localStorage) window.localStorage.setItem(TAB_STORAGE_KEY, key); } catch (_) {}
  for (const name of Object.keys(this.tabs)) {
   const selected = name === key;
   this.tabs[name].style.display = selected ? 'flex' : 'none';
   this.tabButtons[name].style.fontWeight = selected ? '700' : '';
   this.tabButtons[name].style.borderBottom = selected ? '3px solid #111' : '3px solid transparent';
  }
  if (key === 'logs') this.loadLogs();
  if (key === 'score') { this.initScore(); this.syncScoreControlWidth(); }
  if (key === 'direct') this.initDirect();
 },
 syncScoreControlWidth: function() {
  if (!this.scoreRange || !this.scoreRange.style || !this.scoreFilterInput || typeof this.scoreFilterInput.getBoundingClientRect !== 'function') return;
  if (typeof window !== 'undefined' && Number(window.innerWidth) > 760) { this.scoreRange.style.width = ''; return; }
  const width = this.scoreFilterInput.getBoundingClientRect().width;
  if (width > 0) this.scoreRange.style.width = width.toFixed(1) + 'px';
 },
 initDirect: function() {
  if (!this.directStatusLine) return;
  this.pollDirect(true);
 },
 directFlowId: function(flow) {
  if (!flow) return '';
  if (flow.id != null && flow.id !== '') return String(flow.id);
  return [flow.proto || '', flow.src || '', flow.src_port || '', flow.dst || '', flow.dst_port || ''].join('|');
 },
 ingestDirectData: function(data) {
  const flows = Array.isArray(data && data.flows) ? data.flows : [];
  const now = Number(data && data.now) || Math.floor(Date.now() / 1000);
  const accounting = !(data && data.accounting === false);
  const samples = {}, rates = {}, seen = new Set();
  for (const flow of flows) {
   const id = this.directFlowId(flow);
   if (!id) continue;
   seen.add(id);
   const up = Math.max(0, Number(flow.upload_bytes) || 0);
   const down = Math.max(0, Number(flow.download_bytes) || 0);
   const prev = this.directSamples && this.directSamples[id];
   let rate = { up:null, down:null };
   const elapsed = prev ? now - Number(prev.at || 0) : 0;
   if (accounting && prev && elapsed > 0 && elapsed <= 30) {
    rate = {
     up:Math.max(0, up - Number(prev.up || 0)) / elapsed,
     down:Math.max(0, down - Number(prev.down || 0)) / elapsed
    };
   }
   rates[id] = rate;
   samples[id] = { at:now, up, down };
  }
  for (const id in (this.directRates || {})) if (!seen.has(id)) delete this.directRates[id];
  this.directSamples = samples;
  this.directRates = rates;
  this.directData = data;
 },
 pollDirect: function() {
  if (this.directPolling) return Promise.resolve();
  if (this.activeTab !== 'direct') return Promise.resolve();
  this.directPolling = true;
  return methods.direct().then(data => {
   if (!data || !data.ok) throw rpcError(data, '读取系统直连失败');
   if (this.activeTab !== 'direct') return;
   this.ingestDirectData(data);
   this.renderDirectStatus(data);
   this.renderDirectTable();
  }).catch(error => {
   if (this.activeTab !== 'direct' || !this.directStatusLine) return;
   const message = error && error.message ? error.message : '读取系统直连失败';
   this.directStatusLine.replaceChildren(E('span', { 'class':'singbox-score-status-item', style:'color:#dc2626;font-weight:600' }, '系统直连：' + message));
  }).finally(() => { this.directPolling = false; });
 },
 renderDirectStatus: function(data) {
  if (!this.directStatusLine) return;
  data = data || {};
  if (!data.ok) {
   this.directStatusLine.replaceChildren(E('span', { 'class':'singbox-score-status-item', style:'color:#dc2626;font-weight:600' }, '系统直连：' + (data.error || '不可用')));
   return;
  }
  const flows = Array.isArray(data.flows) ? data.flows : [];
  const shown = flows.length;
  const total = Math.max(shown, Number(data.total_flows) || 0);
  const domains = flows.filter(flow => String(flow && flow.domain || '').trim()).length;
  const parts = [];
  const part = (text, style) => E('span', { 'class':'singbox-score-status-item', style }, text);
  parts.push(part('实时直连：观察中', 'color:#15803d;font-weight:600'));
  parts.push(part('连接：' + total + (data.truncated || total > shown ? '（显示前 ' + shown + ' 条）' : ' 条')));
  if (shown) parts.push(part('域名关联：' + domains + '/' + shown));
  parts.push(part(data.dns ? 'DNS 监听：已开启' : 'DNS 监听：未开启', data.dns ? '' : 'color:#ca8a04;font-weight:600'));
  if (data.accounting === false) parts.push(part('流量统计：未开启 conntrack 计数', 'color:#ca8a04;font-weight:600'));
  if (!shown) parts.push(part('当前无直连连接', 'color:#6b7280'));
  const line = [];
  parts.forEach((item, index) => {
   if (index) line.push(E('span', { 'class':'singbox-score-status-sep' }, ' ｜ '));
   line.push(item);
  });
  this.directStatusLine.replaceChildren(...line);
 },
 buildDirectCells: function(item, accounting) {
  const { flow, src, dst, domain, deviceName, rate, firstSeen, duration } = item;
  const dport = String(flow.dst_port || '');
  const proto = String(flow.proto || '').toLowerCase();
  const target = dst;
  const targetTitle = dst + (dport && dport !== '0' ? ':' + dport : '');
  const deviceCell = E('td', { 'class':'singbox-direct-cell-device', 'data-label':'设备名称', title:deviceName ? deviceName + '（' + src + '）' : src }, E('div', { 'class':'singbox-direct-device-line' }, [
   E('span', { 'class':'singbox-direct-device-name' }, deviceName || '-'),
   E('span', { 'class':'singbox-direct-device-ip' }, src)
  ]));
  const srcCell = E('td', { 'class':'singbox-direct-cell-src', 'data-label':'设备 IP', title:src }, E('span', { 'class':'singbox-direct-ip' + (src ? '' : ' is-empty') }, src || '--'));
  const domainCell = E('td', { 'class':'singbox-direct-cell-domain', 'data-label':'目标域名', title:domain || '未捕获到该连接的 DNS 解析或 TLS SNI；可能使用 ECH、IP 直连，或连接在监听启动前已建立' }, E('span', { 'class':'singbox-direct-domain' + (domain ? '' : ' is-empty') }, domain || '--'));
  const dstCell = E('td', { 'class':'singbox-direct-cell-dst', 'data-label':'目标IP', title:targetTitle }, E('span', { 'class':'singbox-direct-ip' + (target ? '' : ' is-empty') }, target || '--'));
  const protoCell = E('td', { 'class':'singbox-direct-cell-proto', 'data-label':'类型' }, E('span', { 'class':'singbox-direct-proto' + (proto === 'udp' ? ' is-udp' : proto === 'icmp' ? ' is-icmp' : '') }, proto ? proto.toUpperCase() : '--'));
  const downRateCell = E('td', { 'class':'singbox-direct-cell-down-rate', 'data-label':'下载速度' }, E('span', { 'class':'singbox-direct-rate is-down' }, accounting ? fmtDirectRate(rate.down) : '--'));
  const upRateCell = E('td', { 'class':'singbox-direct-cell-up-rate', 'data-label':'上传速度' }, E('span', { 'class':'singbox-direct-rate is-up' }, accounting ? fmtDirectRate(rate.up) : '--'));
  const downloadCell = E('td', { 'class':'singbox-direct-cell-download', 'data-label':'下载量' }, E('span', { 'class':'singbox-direct-bytes' }, accounting ? fmtTrafficBytes(flow.download_bytes) : '--'));
  const uploadCell = E('td', { 'class':'singbox-direct-cell-upload', 'data-label':'上传量' }, E('span', { 'class':'singbox-direct-bytes' }, accounting ? fmtTrafficBytes(flow.upload_bytes) : '--'));
  const durationCell = E('td', { 'class':'singbox-direct-cell-duration', 'data-label':'连接时间', title:firstSeen ? '连接开始于 ' + fmtEpoch(firstSeen) : '' }, E('span', { 'class':'singbox-direct-duration' }, duration == null ? '--' : fmtDirectDuration(duration)));
  return [deviceCell, srcCell, domainCell, dstCell, protoCell, downRateCell, upRateCell, downloadCell, uploadCell, durationCell];
 },
 directRowSignature: function(item, accounting) {
  const { flow, src, dst, domain, deviceName, rate, firstSeen, duration } = item;
  return [
   src, dst, domain, deviceName, String(flow.dst_port || ''), String(flow.proto || '').toLowerCase(),
   accounting ? fmtDirectRate(rate.down) : '--', accounting ? fmtDirectRate(rate.up) : '--',
   accounting ? fmtTrafficBytes(flow.download_bytes) : '--', accounting ? fmtTrafficBytes(flow.upload_bytes) : '--',
   firstSeen, duration == null ? '--' : fmtDirectDuration(duration)
  ].join('\u0001');
 },
 renderDirectTable: function() {
  if (!this.directTbody) return;
  this.updateDirectSortIndicators();
  const data = this.directData || {};
  const allFlows = Array.isArray(data.flows) ? data.flows : [];
  const now = Number(data.now) || Math.floor(Date.now() / 1000);
  const accounting = data.accounting !== false;
  const rawQuery = String(this.directFilterQuery || '').trim();
  const query = rawQuery.toLowerCase();
  let items = allFlows.map(flow => {
   const id = this.directFlowId(flow);
   const src = String(flow.src || '');
   const dst = String(flow.dst || '');
   const domain = String(flow.domain || '').trim();
   const deviceName = String(flow.device || '').trim();
   const firstSeen = Number(flow.first_seen) || 0;
   return {
    flow, id, src, dst, domain, deviceName, firstSeen,
    rate: this.directRates && this.directRates[id] || {},
    duration: firstSeen > 0 && now >= firstSeen ? now - firstSeen : null
   };
  });
  if (query) items = items.filter(item => item.domain.toLowerCase().includes(query) || item.dst.toLowerCase().includes(query));
  items = this.sortDirectItems(items, accounting);
  if (this.directFilterHint) this.directFilterHint.textContent = query ? '匹配 ' + items.length + ' 条连接' : '';
  const tbody = this.directTbody;
  const rows = this.directRows || (this.directRows = new Map());
  // 服务端偶发返回空快照（conntrack 标记被重置）时保留上一帧，连续两次为空才显示空态
  if (!items.length && !query && rows.size) {
   this.directEmptyStreak = (this.directEmptyStreak || 0) + 1;
   if (this.directEmptyStreak < 2) return;
  } else {
   this.directEmptyStreak = 0;
  }
  if (this.directEmptyRow) {
   if (this.directEmptyRow.parentNode) this.directEmptyRow.parentNode.removeChild(this.directEmptyRow);
   this.directEmptyRow = null;
  }
  if (!items.length) {
   for (const row of rows.values()) if (row.parentNode) row.parentNode.removeChild(row);
   rows.clear();
   const message = query
    ? '没有匹配「' + rawQuery + '」的连接'
    : (data.dns === false
     ? '暂无系统直连连接；DNS 监听尚未就绪，域名可能暂时显示为 --'
     : '暂无系统直连连接，新的非 TUN 转发连接会自动显示');
   this.directEmptyRow = E('tr', { 'class':'singbox-direct-empty' }, E('td', { colspan:10, style:'text-align:center;color:#6b7280' }, message));
   tbody.appendChild(this.directEmptyRow);
   return;
  }
  // 按 id 复用行元素：只更新内容变化的行，不整体清空重建，避免列表闪烁与滚动位置丢失
  const next = [];
  const seen = new Set();
  for (const item of items) {
   const signature = this.directRowSignature(item, accounting);
   let row = rows.get(item.id);
   if (!row) {
    row = E('tr', { 'class':'singbox-direct-row' }, this.buildDirectCells(item, accounting));
    row.singboxSignature = signature;
    rows.set(item.id, row);
   } else if (row.singboxSignature !== signature) {
    row.replaceChildren(...this.buildDirectCells(item, accounting));
    row.singboxSignature = signature;
   }
   next.push(row);
   seen.add(item.id);
  }
  for (const [id, row] of Array.from(rows.entries())) {
   if (seen.has(id)) continue;
   if (row.parentNode) row.parentNode.removeChild(row);
   rows.delete(id);
  }
  for (let index = 0; index < next.length; index++) {
   const current = tbody.children[index];
   if (current === next[index]) continue;
   tbody.insertBefore(next[index], current || null);
  }
  while (tbody.children.length > next.length) tbody.removeChild(tbody.lastChild);
 },
 sortDirectItems: function(items, accounting) {
  const key = this.directSortKey;
  const dir = Number(this.directSortDir) || 0;
  if (!key || !dir) {
   return items.slice().sort((a, b) => {
    const totalA = (Number(a.flow.download_bytes) || 0) + (Number(a.flow.upload_bytes) || 0);
    const totalB = (Number(b.flow.download_bytes) || 0) + (Number(b.flow.upload_bytes) || 0);
    return totalB - totalA;
   });
  }
  const valueOf = item => {
   switch (key) {
    case 'device': return item.deviceName || item.src || '';
    case 'src': return item.src;
    case 'domain': return item.domain;
    case 'dst': return item.dst;
    case 'proto': return String(item.flow.proto || '').toLowerCase();
    case 'down_rate': return accounting ? Number(item.rate.down) || 0 : null;
    case 'up_rate': return accounting ? Number(item.rate.up) || 0 : null;
    case 'download': return accounting ? Number(item.flow.download_bytes) || 0 : null;
    case 'upload': return accounting ? Number(item.flow.upload_bytes) || 0 : null;
    case 'duration': return item.duration == null ? null : Number(item.duration);
    default: return null;
   }
  };
  return items.map((item, index) => ({ item, index, value: valueOf(item) })).sort((a, b) => {
   if (a.value == null && b.value == null) return a.index - b.index;
   if (a.value == null) return 1;
   if (b.value == null) return -1;
   const cmp = typeof a.value === 'string' || typeof b.value === 'string'
    ? String(a.value).localeCompare(String(b.value), 'zh-Hans-CN')
    : a.value - b.value;
   if (cmp === 0) return a.index - b.index;
   return dir * cmp;
  }).map(entry => entry.item);
 },
 toggleDirectSort: function(key) {
  if (this.directSortKey !== key) {
   this.directSortKey = key; this.directSortDir = -1;
  } else if (this.directSortDir === -1) {
   this.directSortDir = 1;
  } else {
   this.directSortKey = null; this.directSortDir = 0;
  }
  this.renderDirectTable();
 },
 updateDirectSortIndicators: function() {
  const activeKey = this.directSortKey;
  const dir = Number(this.directSortDir) || 0;
  for (const key in (this.directHeadCells || {})) {
   const cell = this.directHeadCells[key];
   if (!cell || !cell.arrow) continue;
   const active = activeKey === key && dir !== 0;
   cell.arrow.textContent = active ? (dir === -1 ? '▼' : '▲') : '';
   cell.arrow.style.color = active ? '#2563eb' : '#9ca3af';
   if (cell.th && cell.th.setAttribute) cell.th.setAttribute('aria-sort', active ? (dir === -1 ? 'descending' : 'ascending') : 'none');
  }
  for (const key in (this.directMobileSortBtns || {})) {
   const cell = this.directMobileSortBtns[key];
   if (!cell || !cell.arrow) continue;
   const active = activeKey === key && dir !== 0;
   cell.arrow.textContent = active ? (dir === -1 ? '▼' : '▲') : '';
   if (cell.btn && cell.btn.setAttribute) {
    cell.btn.setAttribute('data-active', active ? '1' : '0');
    cell.btn.setAttribute('aria-pressed', active ? 'true' : 'false');
   }
  }
 },
 applyDirectFilter: function() {
  this.directFilterQuery = this.directFilterInput ? String(this.directFilterInput.value || '').trim() : '';
  this.renderDirectTable();
 },
 resetDirectFilter: function() {
  this.directFilterQuery = '';
  if (this.directFilterInput) this.directFilterInput.value = '';
  this.renderDirectTable();
 },
 selectLog: function(kind) {
  if (this.busy) return;
  this.logKind = kind;
  for (const name of Object.keys(this.logButtons)) {
   const selected = name === kind;
   this.logButtons[name].style.fontWeight = selected ? '700' : '';
   this.logButtons[name].style.borderBottom = selected ? '3px solid #111' : '3px solid transparent';
  }
  this.clientLevelLabel.style.display = kind === 'client' ? '' : 'none';
  this.coreLevelLabel.style.display = kind === 'core' ? '' : 'none';
  this.renderLogs();
 },
 loadLogs: async function() {
  try { const r = await methods.logs(); if (r && r.ok) { this.logData = { client:r.client || '', core:r.core || '' }; this.renderLogs(); } } catch (_) {}
 },
 renderLogs: function() {
  const isCore = this.logKind === 'core';
  const threshold = LEVEL_RANK[normalizeLevel(isCore ? this.coreLevel.value : this.clientLevel.value)];
  let current = LEVEL_RANK.info;
  const lines = [];
  for (const raw of (this.logData[this.logKind] || '').split('\n')) {
   const line = stripAnsi(raw);
   let rank;
   if (isCore) {
    const match = line.match(CORE_LEVEL_RE);
    if (match) current = LEVEL_RANK[match[1].toLowerCase()];
    rank = current;
   } else {
    const match = line.match(CLIENT_LEVEL_RE);
    rank = match ? LEVEL_RANK[match[1].toLowerCase()] : LEVEL_RANK.info;
   }
   if (rank >= threshold) lines.push(line);
  }
  const next = lines.join('\n');
  if (next === this.logText.textContent) return;
  const atBottom = this.logText.scrollTop + this.logText.clientHeight >= this.logText.scrollHeight - 24;
  const scrollTop = this.logText.scrollTop;
  this.logText.textContent = next;
  this.logText.scrollTop = atBottom ? this.logText.scrollHeight : scrollTop;
 },
 clearLog: async function() {
  if (this.busy) return;
  try {
   const r = await methods.log_clear(this.logKind);
   if (!r || !r.ok) throw rpcError(r, '清空日志失败');
   this.logData[this.logKind] = ''; this.renderLogs();
   this.showToast('清空成功', 'success');
  } catch (e) {
   if (!e.logged) this.log(e.message || String(e), 'error');
   this.showToast(e.message || '清空日志失败', 'error');
  }
 },
 renderProfileStatus: function() {
  if (!this.profileStatusLine) return;
  const list = this.profiles || [];
  const links = list.filter(p => p.source === 'subscription').length;
  const currentId = String((this.state && this.state.selected) || '');
  const current = list.find(p => p.id === currentId);
  const parts = [
   '配置：' + list.length + '（链接 ' + links + '，本地 ' + (list.length - links) + '）',
   '当前配置：' + (current ? current.name : '无')
  ];
  const line = [];
  parts.forEach((text, idx) => {
   if (idx) line.push(E('span', { 'class':'singbox-score-status-sep' }, ' ｜ '));
   line.push(E('span', { 'class':'singbox-score-status-item' }, text));
  });
  this.profileStatusLine.replaceChildren(...line);
 },
 refresh: function(state, list, polling) {
  if (!state || !state.ok) return; this.state = state; this.profiles = list.profiles || [];
  this.renderProfileStatus();
  const name = id => { const p = this.profiles.find(x => x.id === id); return p ? p.name : id ? '未知配置' : '无'; };
  const states = { missing_core:'未安装核心', unconfigured:'未配置', stopped:'未运行', delayed:'启动延迟中', running:'运行中' };
  this.stateLine.replaceChildren(...[
   E('div', {}, ['状态：', E('strong', { style:'color:' + (state.state === 'running' ? '#15803d' : '#dc2626') }, states[state.state] || '操作失败')]),
   E('div', {}, '核心：' + (state.version || '不可用').replace(/\bversion\s+/, '')),
   E('div', {}, '当前配置：' + name(state.selected)), E('div', {}, '实际运行：' + (state.state === 'running' ? name(state.actual) : '无')),
   E('div', {}, 'PID：' + (state.pid || '无'))]);
  const dirty = this.changedDraftFields().length > 0;
  const selected = (polling || dirty) ? this.profileSelect.value : state.selected;
  const profileOptions = [['', '请选择'], ...this.profiles.map(p => [p.id, p.name])];
  if (this.profileSelect && this.profileSelect.setOptions) this.profileSelect.setOptions(profileOptions);
  else if (this.profileSelect && this.profileSelect.replaceChildren) this.profileSelect.replaceChildren(E('option', { value:'' }, '请选择'), ...this.profiles.map(p => E('option', { value:p.id }, p.name)));
  this.profileSelect.value = (selected === '' || this.profiles.some(p => p.id === selected)) ? selected : (state.selected || '');
  this.profileRows.replaceChildren(...(this.profiles.length ? this.profiles.map(p => {
   const isSub = p.source === 'subscription';
   const traffic = profileTrafficInfo(p);
   const expire = profileExpireInfo(p);
   const actions = E('div', { 'class':'singbox-profile-actions' }, [
    btn('查看', () => this.profileModal(p, true)), btn('编辑', () => this.profileModal(p, false)),
    btn('更新', () => this.call('update', [p.id])), btn('删除', () => {
     if (!window.confirm('确定删除配置“' + p.name + '”？')) return;
     if (!window.confirm('再次确认删除“' + p.name + '”及其本地配置文件？')) return;
     this.call('delete', [p.id]);
    })]);
   actions.children[2].style.cssText = 'background:#0ea5e9;color:#fff;border-color:#0ea5e9';
   actions.children[3].style.cssText = 'background:#dc2626;color:#fff;border-color:#dc2626';
   actions.children[2].disabled = !isSub; actions.children[3].disabled = p.id === state.selected || p.id === state.actual;
   const typeBadge = isSub ? '链接' : '本地文件';
   const typeClass = 'singbox-profile-type-badge' + (isSub ? ' is-link' : '');
   const formatText = profileFormatText(p);
   const sizeText = profileSizeText(p);
   const nodesText = String(Number(p.nodes) || 0);
   const trafficRing = isSub ? buildTrafficRing(traffic) : null;
   const trafficPercentText = traffic.percent == null ? '-' : Math.round(traffic.percent) + '%';
   const mobileTraffic = E('td', { 'class':'singbox-profile-cell-mobile-traffic', 'data-label':'流量信息' }, E('span', { 'class':'singbox-profile-mobile-traffic-text' + (traffic.empty || traffic.muted ? ' is-empty' : '') }, traffic.text));
   const mobileRemaining = E('td', { 'class':'singbox-profile-cell-mobile-remaining', 'data-label':'剩余率' }, E('span', { 'class':'singbox-profile-mobile-remaining', title:traffic.title }, [
    trafficRing,
    E('span', { 'class':'singbox-profile-mobile-remaining-text', style:traffic.color ? 'color:' + traffic.color : '' }, trafficPercentText)
   ].filter(Boolean)));
   const mobileMeta = E('td', { 'class':'singbox-profile-cell-mobile-meta' }, E('div', { 'class':'singbox-profile-mobile-meta' }, [
    profileMobileMetaItem('来源类型', E('span', { 'class':typeClass }, typeBadge)),
    profileMobileMetaItem('文件类型', E('span', { 'class':'singbox-profile-format' + (formatText === '--' ? ' is-empty' : '') }, formatText)),
    profileMobileMetaItem('文件大小', E('span', { 'class':'singbox-profile-size' + (sizeText === '--' ? ' is-empty' : '') }, sizeText)),
    profileMobileMetaItem('最近更新', E('span', { 'class':'singbox-profile-updated' + (p.updated ? '' : ' is-empty') }, p.updated || '-'), 'is-updated')
   ]));
   const mobileNodes = E('td', { 'class':'singbox-profile-cell-mobile-nodes' }, [
    E('span', { 'class':'singbox-profile-mobile-nodes-label' }, '节点数量: '),
    E('span', { 'class':'singbox-profile-mobile-nodes-value' }, nodesText)
   ]);
   return E('tr', { 'class':'singbox-profile-row' + (isSub ? '' : ' is-local') }, [
    E('td', { 'class':'singbox-profile-cell-name', style:'text-align:left' }, [
     E('span', { 'class':'singbox-profile-name', title:p.name }, p.name),
     isSub ? E('span', { 'class':'singbox-profile-expire-inline' + (expire.empty ? ' is-empty' : '') + (expire.expired ? ' is-expired' : ''), title:expire.title }, expire.empty ? '-' : expire.text) : null
    ].filter(Boolean)),
    E('td', { 'class':'singbox-profile-cell-source', 'data-label':'来源类型', style:'text-align:center' }, E('span', { 'class':typeClass }, typeBadge)),
    E('td', { 'class':'singbox-profile-cell-format', 'data-label':'文件类型', style:'text-align:center' }, E('span', { 'class':'singbox-profile-format' + (formatText === '--' ? ' is-empty' : '') }, formatText)),
    E('td', { 'class':'singbox-profile-cell-size', 'data-label':'文件大小', style:'text-align:center' }, E('span', { 'class':'singbox-profile-size' + (sizeText === '--' ? ' is-empty' : '') }, sizeText)),
    E('td', { 'class':'singbox-profile-cell-nodes', 'data-label':'节点数量', style:'text-align:center' }, E('span', { 'class':'singbox-profile-nodes' }, nodesText)),
    E('td', { 'class':'singbox-profile-cell-traffic', 'data-label':'流量', style:'text-align:center' }, isSub ? E('span', { 'class':'singbox-profile-traffic', title:traffic.title }, [
     E('span', { 'class':'singbox-profile-traffic-text' + (traffic.empty || traffic.muted ? ' is-empty' : '') }, traffic.text),
     trafficRing
    ].filter(Boolean)) : null),
    E('td', { 'class':'singbox-profile-cell-expire', 'data-label':'到期时间', style:'text-align:center' }, isSub ? [
     E('span', { 'class':'singbox-profile-mobile-expire-label' }, '到期时间'),
     E('span', { 'class':'singbox-profile-metric' + (expire.empty ? ' is-empty' : '') + (expire.expired ? ' is-expired' : ''), title:expire.title }, expire.empty ? '-' : expire.text)
    ] : null),
    E('td', { 'class':'singbox-profile-cell-updated', 'data-label':'最近更新', style:'text-align:center' }, E('span', { 'class':'singbox-profile-updated' + (p.updated ? '' : ' is-empty') }, p.updated || '--')),
    mobileTraffic,
    mobileRemaining,
    mobileMeta,
    mobileNodes,
    E('td', { 'class':'singbox-profile-cell-actions', style:'text-align:center' }, actions)
   ]);
  }) : [E('tr', { 'class':'singbox-profile-empty' }, E('td', { colspan:9, style:'text-align:center' }, '暂无配置'))]));
  const lastValue = String(state.last || '');
  const lastMatch = lastValue.match(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})(?: \| (.*))?$/);
  if (lastMatch) {
   this.last.replaceChildren(E('span', {}, '最近结果：'), E('span', { style:'white-space:nowrap' }, lastMatch[1]), E('span', {}, lastMatch[2] ? ' | ' + lastMatch[2] : ''));
  } else {
   this.last.textContent = '最近结果：' + (lastValue || '--');
  }
  if (!dirty) this.applyStateToControls(state, !this.saved);
  this.startButton.disabled = this.busy || state.state === 'missing_core';
 },
 applyStateToControls: function(state, useUci) {
  const value = (option, fallback) => {
   if (!useUci || !this.uciLoaded) return fallback;
   const current = uci.get('singbox', 'main', option);
   return current == null || current === '' ? fallback : String(current);
  };
  const selected = String(state.selected || '');
  const scoreRaw = (useUci && this.uciLoaded) ? uci.get('singbox', 'score', 'enabled') : null;
  const scoreFallback = (this.saved && this.saved.score_enabled != null)
   ? String(this.saved.score_enabled)
   : (this.scoreStatus && Number(this.scoreStatus.enabled) === 1 ? '1' : '0');
  const scoreEnabled = (scoreRaw === '1' || scoreRaw === 1 || scoreRaw === true)
   ? '1'
   : ((scoreRaw === '0' || scoreRaw === 0 || scoreRaw === false) ? '0' : scoreFallback);
  this.saved = {
   active_config: value('active_config', selected),
   auto_update: value('auto_update', String(state.auto_update || '0')),
   update_cron: value('update_cron', String(state.cron || '0 9,19 * * *')),
   startup_delay: value('startup_delay', String(state.delay || '10')),
   boot: state.enabled ? '1' : '0',
   score_enabled: scoreEnabled
  };
  if (this.scoreMasterToggle) this.scoreMasterToggle.checked = scoreEnabled === '1';
  this.profileSelect.value = this.profiles.some(p => p.id === this.saved.active_config) ? this.saved.active_config : '';
  const selectedProfile = this.profiles.find(p => p.id === this.saved.active_config);
  if (!selectedProfile || selectedProfile.source !== 'subscription') this.saved.auto_update = '0';
  this.autoDraftChecked = this.saved.auto_update === '1';
  this.syncAutoUpdateState();
  this.times.value = this.saved.update_cron;
  this.boot.checked = this.saved.boot === '1';
  this.delay.value = this.saved.startup_delay;
  this.updateDraftIndicator();
 },
 selectedProfile: function() {
  const fallback = this.saved && this.saved.active_config ? String(this.saved.active_config) : '';
  const id = (this.profileSelect && this.profileSelect.value) || fallback;
  return this.profiles.find(p => p.id === id) || null;
 },
 syncAutoUpdateState: function() {
  const profile = this.selectedProfile();
  const linkSelected = Boolean(profile && profile.source === 'subscription');
  this.auto.disabled = !linkSelected;
  this.auto.checked = linkSelected && Boolean(this.autoDraftChecked);
 },
 ensureBusyOverlay: function() {
  if (this.busyOverlay && this.busyOverlay.isConnected) return;
  ensureStyle('singbox-busy-style', BUSY_CSS);
  let overlay = document.getElementById('singbox-busy-overlay');
  if (!overlay) {
   overlay = E('div', { id:'singbox-busy-overlay', tabindex:'-1', 'aria-live':'polite' }, [
    E('div', { 'class':'singbox-busy-box' }, [E('span', { 'class':'singbox-spinner' }), E('span', {}, '操作进行中，请稍候…')])
   ]);
   document.body.appendChild(overlay);
  }
  overlay.style.display = 'none';
  this.busyOverlay = overlay;
 },
 setBusy: function(value) {
  if (value) {
   if (this.busy) return;
   this.busy = true;
   this.ensureBusyOverlay();
   this._inertTargets = [];
   if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
   for (const el of Array.from(document.body.children)) {
    if (el === this.busyOverlay || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
    this._inertTargets.push([el, el.inert]);
    el.inert = true;
   }
   this.busyOverlay.style.display = 'flex';
   if (this.busyOverlay.focus) this.busyOverlay.focus();
  } else {
   if (!this.busy) return;
   this.busy = false;
   for (const [el, inert] of this._inertTargets || []) el.inert = inert;
   this._inertTargets = [];
   if (this.busyOverlay) { this.busyOverlay.style.display = 'none'; if (this.busyOverlay.blur) this.busyOverlay.blur(); }
   if (this.startButton) this.startButton.disabled = this.state.state === 'missing_core';
  }
 },
 ensureToastWrap: function() {
  if (typeof document === 'undefined' || !document.body || typeof document.body.appendChild !== 'function') return null;
  ensureStyle('singbox-toast-style', TOAST_CSS);
  let wrap = document.getElementById('singbox-toast-wrap');
  if (!wrap) {
   wrap = E('div', { id:'singbox-toast-wrap', role:'status', 'aria-live':'polite' });
   document.body.appendChild(wrap);
  }
  return wrap;
 },
 showToast: function(message, type) {
  const text = String(message || '').slice(0, 240);
  const kind = type === 'error' ? 'error' : 'success';
  this.lastToast = { message:text, type:kind };
  const wrap = this.ensureToastWrap();
  if (!wrap) return null;
  const item = E('div', { 'class':'singbox-toast singbox-toast-' + kind }, [
   E('span', { 'class':'singbox-toast-icon' }, toastIcon(kind)),
   E('span', { 'class':'singbox-toast-text' }, text)
  ]);
  wrap.appendChild(item);
  if (typeof setTimeout === 'function') {
   setTimeout(() => {
    item.style.opacity = '0';
    item.style.transform = 'translateY(-6px)';
    item.style.transition = 'opacity .18s ease,transform .18s ease';
    setTimeout(() => { if (item.parentNode && item.parentNode.removeChild) item.parentNode.removeChild(item); }, 200);
   }, 2400);
  }
  return item;
 },
 call: async function(method, args) {
  if (this.busy) return null; this.setBusy(true);
  try { const result = await methods[method].apply(null, args || []); if (!result || !result.ok) throw rpcError(result, '操作失败');
   this.refresh(await methods.status(), await methods.profiles());
   const labels = { start:'启动成功', stop:'停止成功', restart:'重启成功', update:'更新成功', delete:'删除成功', edit:'保存成功' };
   this.showToast(labels[method] || '操作成功', 'success');
   return result;
  } catch (e) {
   if (!e.logged) this.log(e.message || String(e), 'error');
   this.showToast(e.message || '操作失败', 'error');
   return null;
  } finally { this.setBusy(false); }
 },
 action: function(method, confirm) { if (this.busy) return null; if (confirm && !window.confirm('此操作可能影响网络连接，确定继续？')) return; return this.call(method); },
 updateRestart: async function() {
  if (this.busy) return null;
  const selectedId = String((this.state && this.state.selected) || '');
  const profile = (this.profiles || []).find(p => p.id === selectedId);
  if (profile && profile.source === 'local') {
   this.showToast('当前配置为本地文件，无法更新配置并重启', 'error');
   return null;
  }
  this.setBusy(true);
  try {
   const result = await methods.update_restart();
   if (!result || !result.ok) throw rpcError(result, '更新配置文件失败');
   this.refresh(await methods.status(), await methods.profiles());
   this.showToast('更新配置文件并重启内核成功', 'success');
   return result;
  } catch (e) {
   if (!e.logged) this.log(e.message || '更新配置文件失败', 'error');
   this.showToast(e.message || '更新配置文件失败', 'error');
   return null;
  } finally { this.setBusy(false); }
 },
 uploadText: async function(text, id, name, source, url, replace) {
  text = String(text).replace(/[\r\n]+$/, '');
  if (new TextEncoder().encode(text).length > 10485760) throw new Error('配置超过 10 MiB');
  let token; try {
   let r = await methods.upload_begin(); if (!r || !r.ok) throw rpcError(r, '上传失败'); token = r.token;
   let offset = 0;
   while (offset < text.length) {
    let end = Math.min(offset + 8192, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    while (end > offset && (text[end - 1] === '\n' || text[end - 1] === '\r')) end--;
    if (end === offset) {
     end = Math.min(offset + 8192, text.length);
     while (end < text.length && (text[end - 1] === '\n' || text[end - 1] === '\r')) end++;
    }
    if (end === offset) break;
    r = await methods.upload_chunk(token, text.slice(offset, end)); if (!r || !r.ok) throw rpcError(r, '上传失败');
    offset = end;
   }
   r = await methods.upload_finish(token, id || '', name, replace ? 1 : 0, source, url || '');
   if (!r || !r.ok) throw rpcError(r, '保存失败'); token = null; return r;
  } finally { if (token) await methods.upload_abort(token); }
 },
 profileModal: async function(profile, readOnly) {
  if (this.busy) return;
  let detail = null;
  if (profile) {
   detail = await methods.view(profile.id);
   if (!detail || !detail.ok) { this.log(detail && detail.error || '读取配置失败', 'error'); return; }
  }
  const close = btn('关闭', () => { if (!this.busy) ui.hideModal(); });
  const footer = buttons => E('div', { style:'display:flex;justify-content:flex-end;gap:8px;margin-top:18px' }, buttons);
  const frame = children => E('div', { style:'width:100%;max-width:760px;box-sizing:border-box' }, children);
  if (readOnly) {
   const content = typeof detail.content === 'string' ? detail.content : '';
   const pre = E('pre', { style:'box-sizing:border-box;width:100%;flex:1 1 auto;min-height:0;overflow:auto;white-space:pre;tab-size:2;background:#fff;color:#111827;border:1px solid #cbd5e1;border-radius:8px;padding:16px;margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:1.5' });
   pre.textContent = content;
   const foot = footer([close]); foot.style.marginTop = '0';
   const body = E('div', { style:'display:flex;flex-direction:column;gap:12px;width:100%;box-sizing:border-box' }, [pre, foot]);
   ensureStyle('singbox-view-modal-style', VIEW_MODAL_CSS);
   ui.showModal('查看配置', [body], 'singbox-view-modal');
   return;
  }
  const inputStyle = 'box-sizing:border-box;width:100%;max-width:none';
  const name = E('input', { 'class':'cbi-input-text', type:'text', maxlength:120, value:detail ? detail.name : '', style:inputStyle });
  const url = E('input', { 'class':'cbi-input-text', type:'text', maxlength:2048, value:detail ? detail.url : '', placeholder:'http:// 或 https://', style:inputStyle });
  const nameField = modalField('名称（必填）', name);
  const urlField = modalField('链接', url);
  if (detail) {
   const save = btn('保存', async () => {
    const title = name.value.trim(), link = url.value.trim();
    if (!title) { name.style.borderColor = '#dc2626'; name.focus(); return; }
    if (detail.source === 'subscription' && !/^https?:\/\/.+/.test(link)) { url.style.borderColor = '#dc2626'; url.focus(); return; }
    const r = await this.call('edit', [detail.id, title, detail.source === 'subscription' ? link : '']);
    if (r) ui.hideModal();
   }, 'cbi-button-save');
   ui.showModal('编辑配置', [frame([nameField, ...(detail.source === 'subscription' ? [urlField] : []), footer([close, save])])]);
   return;
  }
  const source = createSelect([['subscription', '链接'], ['local', '本地文件']], { name:'profile-source' });
  source.style.cssText = 'box-sizing:border-box;width:100%;max-width:none;margin:0';
  source.value = 'subscription';
  const file = E('input', { type:'file', accept:'.json,application/json', style:inputStyle });
  const fileField = modalField('本地 .json', file);
  const sync = () => { urlField.style.display = source.value === 'subscription' ? '' : 'none'; fileField.style.display = source.value === 'local' ? '' : 'none'; };
  source.onChange = sync; sync();
  const add = btn('添加', async () => {
   if (this.busy) return;
   const title = name.value.trim();
   if (!title) { name.style.borderColor = '#dc2626'; name.focus(); return; }
   const replace = this.profiles.some(p => p.name === title);
   if (replace && !window.confirm('同名配置已存在，确定替换？')) return;
   const isSubscription = source.value === 'subscription';
   const link = url.value.trim();
   if (isSubscription && !/^https?:\/\/.+/.test(link)) { url.style.borderColor = '#dc2626'; url.focus(); return; }
   if (!isSubscription && !file.files[0]) { file.style.borderColor = '#dc2626'; file.focus(); return; }
   this.setBusy(true);
   try {
    let r;
    if (isSubscription) {
     r = await methods.download('', title, link, replace ? 1 : 0);
    } else {
     const content = await file.files[0].text();
     pretty(content);
     r = await this.uploadText(content, '', title, 'local', '', replace);
    }
    if (!r || !r.ok) throw rpcError(r, '保存失败');
    ui.hideModal(); this.refresh(await methods.status(), await methods.profiles());
    this.showToast('添加成功', 'success');
   } catch (e) {
    if (!e.logged) this.log(e.message || String(e), 'error');
    this.showToast(e.message || '添加失败', 'error');
   }
   finally { this.setBusy(false); }
  }, 'cbi-button-add');
  ui.showModal('新增配置', [frame([modalField('来源类型', source), nameField, urlField, fileField, footer([close, add])])]);
 },
 readDraft: function() {
  const saved = this.saved || {};
  const selectedId = this.profileSelect.value || String(saved.active_config || '');
  const profile = this.profiles.find(p => p.id === selectedId);
  const linkSelected = Boolean(profile && profile.source === 'subscription');
  return {
   active_config: selectedId,
   auto_update: linkSelected && this.auto.checked ? '1' : '0',
   update_cron: this.times.value.trim(),
   startup_delay: String(this.delay.value).trim(),
   boot: this.boot.checked ? '1' : '0',
   score_enabled: this.scoreMasterToggle ? (this.scoreMasterToggle.checked ? '1' : '0') : String(saved.score_enabled || '0')
  };
 },
 changedDraftFields: function() {
  if (!this.saved) return [];
  const draft = this.readDraft();
  return DRAFT_FIELDS.filter(([key]) => draft[key] !== this.saved[key]).map(([key, label]) => ({
   key, label, before: this.saved[key], after: draft[key]
  }));
 },
 draftValueLabel: function(key, value) {
  if (key === 'auto_update' || key === 'boot' || key === 'score_enabled') return value === '1' ? '启用' : '禁用';
  if (key === 'active_config') {
   const profile = this.profiles.find(p => p.id === value);
   return profile ? profile.name : (value || '未选择');
  }
  return value || '（空）';
 },
 updateDraftIndicator: function() {
  this.syncAutoUpdateState();
  const changed = this.changedDraftFields();
  if (!changed.length) { ui.hideIndicator('singbox-changes'); return; }
  ui.showIndicator('singbox-changes', _('Unsaved Changes') + ': ' + changed.length, () => this.showDraftChanges());
 },
 resetDraft: function() {
  if (!this.saved) return;
  this.profileSelect.value = this.saved.active_config || '';
  this.autoDraftChecked = this.saved.auto_update === '1';
  this.syncAutoUpdateState();
  this.times.value = this.saved.update_cron;
  this.boot.checked = this.saved.boot === '1';
  this.delay.value = this.saved.startup_delay;
  if (this.scoreMasterToggle) this.scoreMasterToggle.checked = this.saved.score_enabled === '1';
  this.updateDraftIndicator();
 },
 showDraftChanges: function() {
  const changed = this.changedDraftFields();
  if (!changed.length) return;
  const close = btn('关闭', () => ui.hideModal());
  const discard = btn('放弃更改', () => { this.resetDraft(); ui.hideModal(); }, 'cbi-button-reset');
  const save = btn('保存', async () => { const result = await this.handleSave(); if (result) ui.hideModal(); }, 'cbi-button-save');
  const rows = changed.map(item => E('div', { style:'padding:8px 0;border-bottom:1px solid #e5e7eb' }, [
   E('strong', {}, item.label + '：'), this.draftValueLabel(item.key, item.before), ' → ', this.draftValueLabel(item.key, item.after)
  ]));
  ui.showModal(_('Unsaved Changes'), [
   E('div', { style:'max-height:50vh;overflow:auto' }, rows),
   E('div', { style:'display:flex;justify-content:flex-end;gap:8px;margin-top:16px' }, [close, discard, save])
  ]);
 },
 handleSave: async function() {
  if (this.busy || !this.saved) return null;
  const draft = this.readDraft();
  const delay = Number(draft.startup_delay);
  if (!/^[\d*\/,-]+(?: +[\d*\/,-]+){4}$/.test(draft.update_cron) || !Number.isInteger(delay) || delay < 0 || delay > 300) {
   this.log('请检查五段 Cron 表达式与启动延迟', 'warn');
   this.showToast('请检查五段 Cron 表达式与启动延迟', 'error');
   return null;
  }
  draft.startup_delay = String(delay);
  const changing = this.state.state === 'running' && this.state.actual !== draft.active_config;
  if (changing && !window.confirm('切换运行配置将重启 sing-box，确定继续？')) return null;
  const prevScoreEnabled = this.saved ? String(this.saved.score_enabled || '0') : '0';
  this.setBusy(true);
  try {
   const result = await methods.save(draft.active_config, draft.auto_update, draft.update_cron, draft.startup_delay, this.state.panel_url || '', draft.boot, draft.score_enabled);
   if (!result || !result.ok) throw rpcError(result, '保存失败');
   this.saved = draft; this.autoDraftChecked = draft.auto_update === '1'; this.updateDraftIndicator();
   uci.unload('singbox'); uci.load('singbox').catch(() => {});
   const values = await Promise.all([methods.status(), methods.profiles()]);
   this.refresh(values[0], values[1]);
   const scoreStatus = await methods.score_status().catch(() => null);
   if (scoreStatus && scoreStatus.ok) {
    this.scoreStatus = scoreStatus; this.renderScoreStatus(scoreStatus);
    if (prevScoreEnabled !== '1' && draft.score_enabled === '1' && scoreStatus.available) {
     try { await methods.score_sync(); } catch (_) {}
     const refreshed = await methods.score_status().catch(() => null);
     if (refreshed && refreshed.ok) { this.scoreStatus = refreshed; this.renderScoreStatus(refreshed); }
     await this.loadScoreData(true);
    }
   }
   this.showToast('保存成功', 'success');
   return result;
  } catch (e) {
   if (!e.logged) this.log(e.message || String(e), 'error');
   this.showToast(e.message || '保存失败', 'error');
   return null;
  }
  finally { this.setBusy(false); }
 },
 handleSaveApply: null, handleReset: null,
 initScore: function() {
  this.pollScore();
  if (!this.scoreInitializing) {
   this.scoreInitializing = true;
   this.loadScoreData(true).finally(() => { this.scoreInitializing = false; });
  }
 },
 scoreBestCount: function(data) {
  const value = Number(data && data.best_count);
  return value > 0 ? Math.round(value) : SCORE_BEST_COUNT;
 },
 scoreBestMinRounds: function(data) {
  const value = Number(data && data.best_min_rounds);
  return value > 0 ? Math.round(value) : SCORE_BEST_MIN_ROUNDS;
 },
 scoreBestMinProbes: function(data) {
  const value = Number(data && data.best_min_probes);
  return value > 0 ? Math.round(value) : SCORE_BEST_MIN_PROBES;
 },
 isScoreBestReady: function(data) {
  data = data || this.scoreData || {};
  const flag = data.best_ready;
  if (flag === true || flag === 1 || flag === 'true' || flag === '1') return true;
  if (flag === false || flag === 0 || flag === 'false' || flag === '0') return false;
  const nodes = Array.isArray(data.nodes) ? data.nodes : [];
  return nodes.filter(node => Number(node && node.best) === 1 && Number(node && node.best_rank) > 0).length >= this.scoreBestCount(data);
 },
 getScoreBestKeys: function(data) {
  data = data || this.scoreData || {};
  if (!this.isScoreBestReady(data)) return [];
  const count = this.scoreBestCount(data);
  const keys = [];
  if (Array.isArray(data.best_keys)) {
   for (const item of data.best_keys) {
    if (item == null || item === '') continue;
    const key = String(item);
    if (!keys.includes(key)) keys.push(key);
   }
  }
  if (keys.length) return keys.slice(0, count);
  const nodes = (Array.isArray(data.nodes) ? data.nodes : []).filter(node => Number(node && node.best) === 1 && Number(node && node.best_rank) > 0);
  nodes.sort((a, b) => Number(a.best_rank || 999) - Number(b.best_rank || 999));
  return nodes.slice(0, count).map(node => String(node.key == null ? '' : node.key));
 },
 getScoreBestNodes: function(allNodes) {
  const data = this.scoreData || {};
  const keys = this.getScoreBestKeys(data);
  if (!keys.length) return [];
  const nodes = Array.isArray(allNodes) ? allNodes : ((Array.isArray(data.nodes) ? data.nodes : []).map(node => this.mergeScoreNode(node)));
  const byKey = {};
  for (const node of nodes) {
   const key = String(node && node.key != null ? node.key : '');
   if (key && !Object.prototype.hasOwnProperty.call(byKey, key)) byKey[key] = node;
  }
  const result = [];
  for (const key of keys) if (Object.prototype.hasOwnProperty.call(byKey, key)) result.push(byKey[key]);
  return result;
 },
 updateScoreBestControls: function() {
  const data = this.scoreData || {};
  const ready = this.isScoreBestReady(data);
  const view = Boolean(this.scoreBestView);
  const label = view ? '返回原始节点评分列表' : '查看最佳节点列表';
  for (const button of [this.scoreBestBtn, this.scoreBestBtnMobile]) {
   if (!button) continue;
   if (button.setAttribute) {
    button.setAttribute('title', label);
    button.setAttribute('aria-label', label);
    button.setAttribute('data-best-view', view ? '1' : '0');
   }
   if (typeof button.replaceChildren === 'function') {
    button.replaceChildren(view ? '返回节点列表' : '查看最佳节点');
   }
  }
  for (const toggle of [this.scoreBestBadgeToggle, this.scoreBestBadgeToggleMobile]) {
   if (!toggle) continue;
   toggle.disabled = !ready;
   toggle.checked = Boolean(this.scoreShowBestBadge);
  }
  const toggleTitle = ready
   ? '勾选后，始终在节点评分列表显示「最佳」徽章'
   : ('测速样本不足，至少需要 ' + this.scoreBestCount(data) + ' 个节点各完成 ' + this.scoreBestMinRounds(data) + ' 轮测速后可勾选');
  for (const label of [this.scoreBestBadgeToggleLabel, this.scoreBestBadgeToggleLabelMobile]) {
   if (!label) continue;
   label.title = toggleTitle;
   if (label.setAttribute) label.setAttribute('data-disabled', ready ? '0' : '1');
  }
 },
 onScoreBestBadgeChange: function(checked) {
  this.scoreShowBestBadge = Boolean(checked);
  try { if (window.localStorage) window.localStorage.setItem(SCORE_BEST_BADGE_KEY, this.scoreShowBestBadge ? '1' : '0'); } catch (_) {}
  this.updateScoreBestControls();
  this.renderScoreTable();
 },
 toggleScoreBestView: function() {
  if (this.scoreBestView) {
   this.scoreBestView = false;
   this.updateScoreBestControls();
   this.renderScoreTable();
   this.showToast('已恢复默认列表', 'success');
   return;
  }
  const data = this.scoreData || {};
  const bestNodes = this.getScoreBestNodes();
  if (!this.isScoreBestReady(data) || bestNodes.length < this.scoreBestCount(data)) {
   this.showToast('测速样本不足：至少需要 ' + this.scoreBestCount(data) + ' 个节点各完成 ' + this.scoreBestMinRounds(data) + ' 轮（' + this.scoreBestMinProbes(data) + ' 次探测）测速', 'error');
   return;
  }
  this.scoreBestView = true;
  this.updateScoreBestControls();
  this.renderScoreTable();
  this.showToast('已切换到最佳节点列表，再次点击返回原始节点评分列表', 'success');
 },
 setScoreNotice: function(text, isError) {
  this.scoreNotice = { text:String(text || ''), error:Boolean(isError) };
  if (this.scoreStatus) this.renderScoreStatus(this.scoreStatus);
  else if (this.scoreStatusLine) this.scoreStatusLine.textContent = this.scoreNotice.text;
 },
 renderScoreStatus: function(st) {
  st = st || {};
  const enabled = Number(st.enabled) === 1;
  const parts = [];
  const part = (children, style) => E('span', { 'class':'singbox-score-status-item', style }, children);
  const slotStyle = 'display:inline-block;width:17em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;vertical-align:bottom;font-variant-numeric:tabular-nums';
  if (!st.available) {
   parts.push(part(st.message || '暂无状态', 'color:#dc2626;font-weight:600'));
  } else if (!enabled) {
   parts.push(part('节点评分：已关闭', 'color:#6b7280;font-weight:600'));
   if (Number(st.total_nodes) > 0) parts.push(part('节点：' + (st.total_nodes || 0) + '（内核中 ' + (st.present_nodes || 0) + '，失效 ' + (st.missing_nodes || 0) + '）'));
  } else {
   if (st.running) {
    const done = Math.max(0, Number(st.done) || 0);
    const total = Math.max(0, Number(st.total) || 0);
    const progress = total > 0 ? ' (' + Math.min(done, total) + '/' + total + ')' : '';
    parts.push(part('测速中' + progress, slotStyle + ';color:#2563eb;font-weight:600'));
   }
   else if (st.error) {
    const errorPart = E('span', { 'class':'singbox-score-status-item', style:slotStyle + ';color:#dc2626', title:st.error }, '上次错误：' + st.error);
    parts.push(errorPart);
   }
   else parts.push(part('上次测速：' + fmtEpoch(st.last_round), slotStyle));
   parts.push(part('节点：' + (st.total_nodes || 0) + '（内核中 ' + (st.present_nodes || 0) + '，失效 ' + (st.missing_nodes || 0) + '）'));
   const outsideWindow = st.in_window === false || st.in_window === 0 || st.in_window === '0';
   parts.push(part('测速时间：' + scoreWindowLabel(st) + ' · 测速频率：每 ' + scoreIntervalLabel(scoreIntervalSec(st)) + '（' + (Number(st.threads) || SCORE_DEFAULTS.threads) + ' 线程）' + (outsideWindow ? '（当前时段外）' : '')));
  }
  if (this.scoreNotice) parts.push(part(this.scoreNotice.text, this.scoreNotice.error ? 'color:#dc2626;font-weight:600' : 'color:#15803d;font-weight:600'));
  const line = [];
  parts.forEach((item, idx) => { if (idx) line.push(E('span', { 'class':'singbox-score-status-sep' }, ' ｜ ')); line.push(item); });
  if (this.scoreStatusLine) this.scoreStatusLine.replaceChildren(...line);
  const nowMs = Date.now();
  const runPending = Boolean(this.scoreRunPendingAt && (nowMs - this.scoreRunPendingAt) < 5000);
  const off = !enabled;
  if (this.scoreMasterToggle) {
   this.scoreMasterToggle.disabled = Boolean(this.scoreActionBusy);
   if (!this.hasScoreEnabledDraft()) {
    this.scoreMasterToggle.checked = enabled;
    if (this.saved && this.saved.score_enabled != null) this.saved.score_enabled = enabled ? '1' : '0';
   }
  }
  if (this.scoreRunBtn) this.scoreRunBtn.disabled = Boolean(this.scoreActionBusy || !st.available || runPending || off);
  if (this.scoreSyncBtn) this.scoreSyncBtn.disabled = Boolean(this.scoreActionBusy || !st.available || st.running || runPending || off);
  if (this.scoreDeleteBtn) this.scoreDeleteBtn.disabled = Boolean(this.scoreActionBusy || !(Number(st.missing_nodes) > 0) || off);
  if (this.scoreSettingsBtn) this.scoreSettingsBtn.disabled = Boolean(this.scoreActionBusy);
 },
 hasScoreEnabledDraft: function() {
  if (!this.saved || this.saved.score_enabled == null || !this.scoreMasterToggle) return false;
  return (this.scoreMasterToggle.checked ? '1' : '0') !== String(this.saved.score_enabled);
 },
 scoreNeedsFastPoll: function() {
  const nowMs = Date.now();
  if (this.scoreRunPendingAt && nowMs - this.scoreRunPendingAt < 5000) return true;
  if (this.scoreFastUntil && this.scoreFastUntil > nowMs) return true;
  if (this.scorePending && Object.keys(this.scorePending).length) return true;
  if (this.scoreActive && this.scoreActive.size) return true;
  return Boolean(this.scoreStatus && this.scoreStatus.running);
 },
 isScoreTesting: function(nodeKey) {
  const key = String(nodeKey || '');
  if (!key) return false;
  if (this.scorePending && Object.prototype.hasOwnProperty.call(this.scorePending, key)) return true;
  return Boolean(this.scoreActive && this.scoreActive.has(key));
 },
 ingestScoreLive: function(list) {
  let changed = false;
  if (!this.scoreLive) this.scoreLive = {};
  for (const item of (Array.isArray(list) ? list : [])) {
   if (!Array.isArray(item) || item.length < 6) continue;
   const key = String(item[0] || '');
   const ts = Number(item[5]) || 0;
   if (!key || !ts) continue;
   const ok = Number(item[1]) || 0;
   const med = Number(item[2]);
   const entry = {
    ok, current:(ok > 0 && isFinite(med) && med >= 0) ? med : null,
    ff:Number(item[3]) || 0, to:Number(item[4]) || 0, ts
   };
   const old = this.scoreLive[key];
   if (!old || ts > Number(old.ts || 0)) { this.scoreLive[key] = entry; changed = true; }
  }
  return changed;
 },
 mergeScoreNode: function(node) {
  let merged = node;
  if (!node.present) return merged;
  const nodeKey = String(node.key == null ? '' : node.key);
  const live = this.scoreLive && this.scoreLive[nodeKey];
  if (live && Number(live.ts) > Number(node.current_ts || 0)) {
   merged = Object.assign({}, merged, {
    current:live.current, current_ok:live.ok, current_ff:live.ff, current_to:live.to, current_ts:live.ts
   });
  }
  if (this.isScoreTesting(nodeKey)) merged = Object.assign({}, merged, { testing:true });
  return merged;
 },
 scheduleScorePoll: function(delay) {
  if (typeof setTimeout !== 'function') return;
  setTimeout(() => { if (this.activeTab === 'score' && !this.busy) this.pollScore(); }, delay || 300);
 },
 pollScore: function() {
  if (this.scorePolling) return Promise.resolve();
  this.scorePolling = true;
  return methods.score_status().then(st => {
   if (!st || !st.ok) return;
   const prev = this.scoreStatus || {};
   const nowMs = Date.now();
   this.scoreStatus = st;
   const liveChanged = this.ingestScoreLive(st.live);
   const nextActive = new Set((Array.isArray(st.active) ? st.active : []).map(x => String(x || '')).filter(Boolean));
   const prevActive = this.scoreActive instanceof Set ? this.scoreActive : new Set();
   const prevActiveEmpty = prevActive.size === 0;
   const activeChanged = nextActive.size !== prevActive.size || Array.from(nextActive).some(x => !prevActive.has(x));
   this.scoreActive = nextActive;
   if (!this.scorePending) this.scorePending = {};
   let pendingChanged = false, pendingResolved = false;
   for (const nodeKey of Object.keys(this.scorePending)) {
    const pending = this.scorePending[nodeKey] || {};
    const live = this.scoreLive && this.scoreLive[nodeKey];
    if (live && Number(live.ts) > Number(pending.prevTs || 0)) {
     delete this.scorePending[nodeKey]; pendingChanged = true; pendingResolved = true; continue;
    }
    if (!nextActive.has(nodeKey) && nowMs - Number(pending.at || 0) > 1200) {
     if (!pending.reloaded || nowMs - Number(pending.reloadedAt || 0) > 1500) {
      pending.reloaded = true; pending.reloadedAt = nowMs; pendingResolved = true;
     }
    }
    if (nowMs - Number(pending.at || 0) > 15000) { delete this.scorePending[nodeKey]; pendingChanged = true; }
   }
   if (st.running) this.scoreRunPendingAt = 0;
   else if (this.scoreRunPendingAt && nowMs - this.scoreRunPendingAt > 5000) this.scoreRunPendingAt = 0;
   const running = Boolean(st.running);
   const prevRound = Number(this.scoreLastRound || 0);
   const roundChanged = Number(st.last_round || 0) !== prevRound;
   const prevCounts = prev.total_nodes == null ? null : [Number(prev.total_nodes || 0), Number(prev.present_nodes || 0), Number(prev.missing_nodes || 0)].join('/');
   const nextCounts = [Number(st.total_nodes || 0), Number(st.present_nodes || 0), Number(st.missing_nodes || 0)].join('/');
   const countsChanged = prevCounts !== null && prevCounts !== nextCounts;
   if ((prev.running && !st.running) || roundChanged) {
    if (this.scoreNotice && this.scoreNotice.text === '已启动测速') this.scoreNotice = null;
   }
   this.renderScoreStatus(st);
   if (activeChanged || liveChanged || pendingChanged || Boolean(prev.running) !== running) this.renderScoreTable();
   if (running || nextActive.size || Object.keys(this.scorePending).length) {
    this.scoreFastUntil = Math.max(Number(this.scoreFastUntil || 0), nowMs + 3000);
   }
   let needReload = false;
   if (prev.running && !st.running) needReload = true;
   if (roundChanged || countsChanged) needReload = true;
   if (pendingResolved) needReload = true;
   if (!running && !prevActiveEmpty && nextActive.size === 0) needReload = true;
   if (needReload && st.available) return this.loadScoreData(true);
   const loadedAt = Number(this.scoreDataLoadedAt || 0);
   if (st.available && (!this.scoreData || (loadedAt > 0 && nowMs - loadedAt >= SCORE_DATA_REFRESH_MS))) {
    return this.loadScoreData(true);
   }
  }).catch(() => {}).finally(() => { this.scorePolling = false; });
 },
 loadScoreData: function(force) {
  const range = Number(this.scoreRange && this.scoreRange.value) || 86400;
  if (this.scoreLoading) {
   if (force) this.scoreReloadPending = true;
   return this.scoreLoadingPromise || Promise.resolve();
  }
  if (!force && this.scoreData && this.scoreDataRange === range) return Promise.resolve();
  this.scoreLoading = true;
  this.scoreReloadPending = false;
  const pending = methods.score_data(range).then(d => {
   if (!d || !d.ok) throw new Error(d && d.error || '加载节点评分失败');
   this.scoreData = d; this.scoreDataRange = range; this.scoreLastRound = Number(d.last_round || 0);
   this.scoreDataLoadedAt = Date.now();
   if (this.scorePending) {
    const nodes = Array.isArray(d.nodes) ? d.nodes : [];
    for (const nodeKey of Object.keys(this.scorePending)) {
     const pending = this.scorePending[nodeKey] || {};
     const node = nodes.find(item => String(item.key == null ? '' : item.key) === nodeKey);
     if (node && Number(node.current_ts || 0) > Number(pending.prevTs || 0)) delete this.scorePending[nodeKey];
    }
   }
   this.renderScoreTable();
  }).catch(e => { this.scoreDataLoadedAt = Date.now(); this.setScoreNotice(e.message || String(e), true); }).finally(() => {
   this.scoreLoading = false; this.scoreLoadingPromise = null;
  });
  this.scoreLoadingPromise = pending;
  return pending.then(() => {
   if (this.scoreReloadPending) { this.scoreReloadPending = false; return this.loadScoreData(true); }
  });
 },
 renderScoreTable: function() {
  if (!this.scoreTbody) return;
  this.updateScoreSortIndicators();
  this.updateScoreBestControls();
  const data = this.scoreData || {};
  const allNodes = (Array.isArray(data.nodes) ? data.nodes : []).map(node => this.mergeScoreNode(node));
  const bestView = Boolean(this.scoreBestView);
  const bestReady = this.isScoreBestReady(data);
  const bestKeys = this.getScoreBestKeys(data);
  const baseNodes = bestView ? this.getScoreBestNodes(allNodes) : allNodes;
  const rawQuery = String(this.scoreFilterQuery || '').trim();
  const query = rawQuery.toLowerCase();
  const filtered = query ? baseNodes.filter(node => String(node.name || '').toLowerCase().includes(query)) : baseNodes;
  let nodes = this.sortScoreNodes(filtered);
  if (bestView && !(this.scoreSortKey && Number(this.scoreSortDir))) {
   const rankOf = node => {
    const key = String(node && node.key != null ? node.key : '');
    const idx = bestKeys.indexOf(key);
    if (idx >= 0) return idx;
    const rank = Number(node && node.best_rank);
    return rank > 0 ? bestKeys.length + rank : 9999;
   };
   nodes = filtered.slice().sort((a, b) => rankOf(a) - rankOf(b));
  }
  if (this.scoreFilterHint) {
   if (query) this.scoreFilterHint.textContent = '匹配 ' + filtered.length + ' 个节点';
   else if (bestView && bestReady && nodes.length) this.scoreFilterHint.textContent = '共 ' + nodes.length + ' 个最佳节点';
   else this.scoreFilterHint.textContent = '';
  }
  this.scoreTbody.replaceChildren();
  if (!nodes.length) {
   let message;
   if (bestView) {
    message = !bestReady
     ? ('最佳节点样本不足：至少需要 ' + this.scoreBestCount(data) + ' 个节点各完成 ' + this.scoreBestMinRounds(data) + ' 轮（' + this.scoreBestMinProbes(data) + ' 次探测）测速')
     : (rawQuery ? ('没有匹配「' + rawQuery + '」的节点') : '暂无最佳节点');
   } else {
    message = !allNodes.length ? '暂无节点数据，请点击「立即测速」或「同步节点」' : ('没有匹配「' + rawQuery + '」的节点');
   }
   this.scoreTbody.appendChild(E('tr', { 'class':'singbox-score-empty' }, E('td', { colspan:9, 'class':'singbox-score-empty-cell', style:'text-align:center;color:#6b7280;padding:18px 8px !important' }, message)));
   return;
  }
  for (const node of nodes) {
   const missing = !node.present;
   const st = this.scoreStatus || {};
   const canTrigger = Boolean(node.present && Number(st.enabled) === 1 && st.available);
   const serverText = node.server ? (node.server + (node.port && String(node.port) !== '0' ? ':' + node.port : '')) : '';
   const nodeKey = String(node.key == null ? '' : node.key);
   const bestIndex = bestKeys.indexOf(nodeKey);
   const isBest = bestReady && (bestIndex >= 0 || Number(node.best) === 1);
   const showBestBadge = isBest && (bestView || Boolean(this.scoreShowBestBadge));
   const bestRank = Number(node.best_rank) > 0 ? Number(node.best_rank) : (bestIndex >= 0 ? bestIndex + 1 : 0);
   const bestBadge = showBestBadge
    ? E('span', { 'class':'singbox-score-best-badge', title:bestRank > 0 ? ('最佳节点第 ' + bestRank + ' 名') : '最佳节点' }, '最佳')
    : null;
   const nameCell = E('td', { 'class':'singbox-score-cell-name' }, [
    E('div', { 'class':'singbox-score-name-line' }, [
     E('span', { 'class':'singbox-score-name', title:node.name, style:'font-weight:600;' + (missing ? 'color:#6b7280' : '') }, node.name),
     bestBadge
    ].filter(Boolean)),
    (serverText || missing) ? E('div', { 'class':'singbox-score-node-meta', title:serverText }, [
     serverText ? E('span', { 'class':'singbox-score-server' }, serverText) : null,
     missing ? E('span', { 'class':'singbox-score-missing-badge' }, '节点已失效') : null
    ].filter(Boolean)) : null
   ].filter(Boolean));
   const typeCell = E('td', { 'class':'singbox-score-cell-type', 'data-label':'协议', style:'font-size:12px;color:#525f7f;overflow-wrap:anywhere;' + (missing ? 'color:#6b7280' : '') }, node.type || '—');
   const starsCell = E('td', { 'class':'singbox-score-cell-stars', 'data-label':'推荐程度' }, node.score == null ? '—' : E('span', { 'class':'singbox-score-stars' }, starText(node.stars)));
   const configCell = E('td', { 'class':'singbox-score-cell-config', 'data-label':'配置', style:'font-size:12px;color:#374151;overflow-wrap:anywhere;' + (missing ? 'color:#6b7280' : '') }, node.config_name || '—');
   const scoreCell = E('td', { 'class':'singbox-score-cell-score', 'data-label':'综合评分', style:'font-weight:600;' + (node.score == null ? 'color:#6b7280;' : 'color:' + scoreColor(node.score) + ';') }, node.score == null ? '—' : String(node.score));
   const availCell = E('td', { 'class':'singbox-score-cell-availability', 'data-label':'可用率' }, node.availability == null ? '—' : E('span', { title:(node.ok_probes || 0) + '/' + (node.probes || 0) + ' 次成功，' + (node.rounds || 0) + ' 轮样本' }, Number(node.availability).toFixed(1) + '%'));
   const curCell = E('td', {
    'class':'singbox-score-cell-current', 'data-label':'最新延迟',
    style:canTrigger ? 'cursor:pointer' : '',
    title:node.testing ? '测速中' : (canTrigger ? '点击测速该节点' : ''),
    click: ev => {
     if (!canTrigger) return;
     if (ev && ev.stopPropagation) ev.stopPropagation();
     this.scoreTestNode(node, ev);
    }
   }, buildCurrentDelayEl(node));
   const avgCell = E('td', { 'class':'singbox-score-cell-avg', 'data-label':'周期平均', title:(node.rounds || 0) + ' 轮样本' }, node.avg == null ? '—' : Math.round(node.avg) + 'ms');
   const timeCell = E('td', { 'class':'singbox-score-cell-time', 'data-label':'测速时间', style:'font-size:12px;color:#525f7f;white-space:nowrap;font-variant-numeric:tabular-nums' }, node.current_ts ? fmtEpoch(node.current_ts) : '—');
   this.scoreTbody.appendChild(E('tr', { 'class':'singbox-score-row' + (missing ? ' singbox-score-missing' : ''), click: () => this.openScoreNode(node) }, [configCell, nameCell, typeCell, starsCell, scoreCell, availCell, curCell, avgCell, timeCell]));
  }
 },
 applyScoreFilter: function() {
  this.scoreFilterQuery = this.scoreFilterInput ? String(this.scoreFilterInput.value || '').trim() : '';
  this.renderScoreTable();
 },
 resetScoreFilter: function() {
  this.scoreFilterQuery = '';
  if (this.scoreFilterInput) this.scoreFilterInput.value = '';
  this.renderScoreTable();
 },
 toggleScoreSort: function(key) {
  if (this.scoreSortKey !== key) {
   this.scoreSortKey = key; this.scoreSortDir = -1;
  } else if (this.scoreSortDir === -1) {
   this.scoreSortDir = 1;
  } else {
   this.scoreSortKey = null; this.scoreSortDir = 0;
  }
  this.renderScoreTable();
 },
 updateScoreSortIndicators: function() {
  if (!this.scoreHeadCells) return;
  for (const key in this.scoreHeadCells) {
   const cell = this.scoreHeadCells[key];
   if (!cell || !cell.arrow) continue;
   const active = this.scoreSortKey === key && Number(this.scoreSortDir) !== 0;
   cell.arrow.textContent = active ? (Number(this.scoreSortDir) === -1 ? '▼' : '▲') : '';
   cell.arrow.style.color = active ? '#2563eb' : '#9ca3af';
   if (cell.th && cell.th.setAttribute) cell.th.setAttribute('aria-sort', active ? (Number(this.scoreSortDir) === -1 ? 'descending' : 'ascending') : 'none');
  }
  if (this.scoreMobileSortBtns) {
   for (const key in this.scoreMobileSortBtns) {
    const cell = this.scoreMobileSortBtns[key];
    if (!cell || !cell.arrow) continue;
    const active = this.scoreSortKey === key && Number(this.scoreSortDir) !== 0;
    cell.arrow.textContent = active ? (Number(this.scoreSortDir) === -1 ? '▼' : '▲') : '';
    if (cell.btn && cell.btn.setAttribute) {
     cell.btn.setAttribute('data-active', active ? '1' : '0');
     cell.btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
   }
  }
 },
 sortScoreNodes: function(nodes) {
  const key = this.scoreSortKey, dir = Number(this.scoreSortDir) || 0;
  if (!key || !dir) return nodes;
  const valueOf = node => {
   if (!node) return null;
   if (key === 'name') return String(node.name || '');
   if (key === 'type') return String(node.type || '');
   if (key === 'config_name') return String(node.config_name || '');
   if (key === 'stars') return Number(node.stars || 0);
   if (key === 'score') return node.score == null ? null : Number(node.score);
   if (key === 'availability') return node.availability == null ? null : Number(node.availability);
   if (key === 'current') return (!node.current_ts || !node.current_ok || node.current == null) ? null : Number(node.current);
   if (key === 'avg') return node.avg == null ? null : Number(node.avg);
   if (key === 'current_ts') return node.current_ts ? Number(node.current_ts) : null;
   return null;
  };
  return nodes.map((node, index) => ({ node, index, value: valueOf(node) })).sort((a, b) => {
   if (a.value == null && b.value == null) return a.index - b.index;
   if (a.value == null) return 1;
   if (b.value == null) return -1;
   let cmp = (key === 'name' || key === 'type' || key === 'config_name') ? String(a.value).localeCompare(String(b.value), 'zh-Hans-CN') : a.value - b.value;
   if (cmp === 0) return a.index - b.index;
   return dir * cmp;
  }).map(item => item.node);
 },
 openScoreNode: function(node) {
  const range = Number(this.scoreData && this.scoreData.range) || Number(this.scoreRange && this.scoreRange.value) || 86400;
  const anchor = Number(this.scoreData && this.scoreData.generated_at) || Math.floor(Date.now() / 1000);
  const scoreDisplay = node.score == null ? '—' : E('span', { style:'color:' + scoreColor(node.score) + ';font-weight:700' }, node.score + ' 分');
  const items = [
   ['综合评分', scoreDisplay],
   ['推荐程度', node.score == null ? '—' : starText(node.stars)],
   ['可用率', node.availability == null ? '—' : Number(node.availability).toFixed(1) + '%（' + (node.ok_probes || 0) + '/' + (node.probes || 0) + ' 次成功）'],
   ['最新测速延迟', buildCurrentDelayEl(node)],
   ['周期平均', node.avg == null ? '—' : Math.round(node.avg) + 'ms（' + (node.rounds || 0) + ' 轮样本）'],
   ['配置名称', node.config_name || '—'],
   ['服务器', node.server ? (node.server + (node.port && String(node.port) !== '0' ? ':' + node.port : '')) : '—'],
   ['测速时间', node.current_ts ? fmtEpoch(node.current_ts) : '—']
  ];
  const grid = E('div', { 'class':'singbox-score-detail-grid' }, items.map(([label, value]) => E('div', {}, [
   E('div', { style:'font-size:11px;color:#6b7280' }, label),
   E('div', { style:'font-weight:600;margin-top:2px' }, value)
  ])));
  const chart = buildLatencySvg(node, range, anchor, 640, 240, false);
  const chartBox = E('div', { style:'border:1px solid #e5e7eb;border-radius:8px;padding:10px;background:#fff;min-height:120px' }, chart || E('div', { style:'color:#6b7280;font-size:13px;padding:30px 0;text-align:center' }, '暂无延迟曲线数据'));
  const close = btn('关闭', () => ui.hideModal());
  const content = E('div', { style:'display:flex;flex-direction:column;gap:12px;width:100%;min-width:0' }, [
   E('div', { style:'font-weight:700;font-size:14px;overflow-wrap:anywhere' }, node.name),
   !node.present ? E('div', { style:'padding:8px 10px;border-radius:8px;background:#fef3c7;color:#92400e;font-size:13px' }, '节点已失效，当前不在内核中，无法继续测速；以下为历史评分和曲线。') : null,
   grid,
   E('div', { style:'font-size:12px;color:#6b7280' }, '延迟曲线（最近 ' + scoreRangeLabel(range) + '，红点为存在失败的采样点）'),
   chartBox
  ].filter(Boolean));
  ui.showModal('节点详情', [content, E('div', { style:'display:flex;justify-content:flex-end;margin-top:14px' }, close)], 'singbox-score-modal');
 },
 buildScoreThreadsStepper: function(value) {
  const initial = Math.max(1, Math.min(4, Math.round(Number(value)) || SCORE_DEFAULTS.threads));
  let current = initial;
  let minus, plus;
  const sync = next => {
   current = Math.max(1, Math.min(4, Math.round(Number(next)) || current || 2));
   input.value = String(current);
   minus.disabled = current <= 1;
   plus.disabled = current >= 4;
  };
  const input = E('input', {
   'class':'cbi-input-text', type:'number', min:1, max:4, step:1,
   style:'width:56px;min-width:0;margin:0;text-align:center;padding-left:4px;padding-right:4px',
   change: () => sync(input.value),
   input: () => {
    const v = Math.round(Number(input.value));
    if (v >= 1 && v <= 4) {
     current = v;
     minus.disabled = v <= 1;
     plus.disabled = v >= 4;
    }
   }
  });
  input.value = String(initial);
  minus = btn('−', () => sync(current - 1));
  plus = btn('+', () => sync(current + 1));
  for (const b of [minus, plus]) b.style.cssText = 'margin:0;width:32px;min-width:32px;padding:.3rem 0;line-height:1.2;font-weight:700';
  sync(initial);
  const el = E('div', { style:'display:inline-flex;align-items:center;gap:6px' }, [
   minus, input, plus,
   E('span', { style:'font-size:12px;color:#6b7280' }, '线程（1–4，默认 1）')
  ]);
  return { el, input, minus, plus, setValue: v => sync(v), getValue: () => Math.max(1, Math.min(4, Math.round(Number(input.value)) || current || 2)) };
 },
 openScoreSettings: function() {
  const st = this.scoreStatus || {};
  const savedEnabled = (this.saved && this.saved.score_enabled != null) ? String(this.saved.score_enabled) : (Number(st.enabled) === 1 ? '1' : '0');
  const enabledValue = savedEnabled === '1' ? 1 : 0;
 const initialUrl = st.url || SCORE_DEFAULTS.url;
  const url = E('input', { 'class':'cbi-input-text', type:'text', style:'width:100%;min-width:0;margin:0' });
  url.value = initialUrl;
  const timeout = E('input', { 'class':'cbi-input-text', type:'number', min:500, max:30000, step:100, style:'width:150px;margin:0' });
  timeout.value = String(st.timeout_ms || SCORE_DEFAULTS.timeout_ms);
  const interval = createSelect(SCORE_SETTINGS_INTERVALS, { name:'score-interval' });
  interval.style.cssText = 'width:150px;min-width:0;margin:0';
  interval.value = String(scoreIntervalSec(st));
  const startTime = E('input', { 'class':'cbi-input-text', type:'time', style:'box-sizing:border-box;width:130px;max-width:calc(50% - 14px);min-width:0;margin:0' });
  startTime.value = String(st.start_time || SCORE_DEFAULTS.start_time);
  const endTime = E('input', { 'class':'cbi-input-text', type:'time', style:'box-sizing:border-box;width:130px;max-width:calc(50% - 14px);min-width:0;margin:0' });
  endTime.value = String(st.end_time || SCORE_DEFAULTS.end_time);
  const threads = this.buildScoreThreadsStepper(st.threads || SCORE_DEFAULTS.threads);
  const err = E('div', { style:'color:#dc2626;font-size:13px;min-height:18px' });
  const restore = btn('重置', () => {
   url.value = SCORE_DEFAULTS.url;
   timeout.value = String(SCORE_DEFAULTS.timeout_ms);
   interval.value = String(SCORE_DEFAULTS.interval_sec);
   startTime.value = SCORE_DEFAULTS.start_time;
   endTime.value = SCORE_DEFAULTS.end_time;
   threads.setValue(SCORE_DEFAULTS.threads);
   err.textContent = '';
  });
  restore.style.cssText = 'margin:0;margin-right:auto';
  const cancel = btn('取消', () => ui.hideModal());
  cancel.style.cssText = 'margin:0';
  const save = btn('保存', async () => {
   const u = url.value.trim(), t = Number(timeout.value), iv = Number(interval.value), th = threads.getValue();
   const sv = String(startTime.value || '').trim(), ev = String(endTime.value || '').trim();
   const fail = msg => { err.textContent = msg; this.showToast(msg, 'error'); };
   if (!validScoreUrl(u)) { fail('请输入有效的链接（支持 http:// 或 https://）'); return; }
   if (!Number.isInteger(t) || t < 500 || t > 30000) { fail('超时必须是 500–30000 之间的整数（毫秒）'); return; }
   if (!SCORE_SETTINGS_INTERVALS.some(([v]) => Number(v) === iv)) { fail('测速频率无效'); return; }
   if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(sv) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(ev)) { fail('测速时间格式无效，应为 HH:MM'); return; }
   save.disabled = true;
   try {
    const r = await methods.score_save_settings(enabledValue, u, t, iv, th, sv, ev);
    if (!r || !r.ok) throw new Error(r && r.error || '保存失败');
    ui.hideModal();
    this.showToast(u !== initialUrl ? '测速 URL 已保存，需重启 SingBox 后生效' : '保存成功', 'success');
    const s = await methods.score_status();
    if (s && s.ok) { this.scoreStatus = s; this.renderScoreStatus(s); }
   } catch (e) {
    const msg = e.message || String(e);
    err.textContent = msg;
    this.showToast(msg, 'error');
   }
   finally { save.disabled = false; }
  }, 'cbi-button-save');
  save.style.cssText = 'margin:0';
  ui.showModal('评分设置', [
   E('div', { style:'display:flex;flex-direction:column;gap:12px;min-width:min(520px,80vw)' }, [
    modalField('测速 URL', url),
    modalField('单次超时（毫秒，500–30000）', timeout),
    modalField('测速时间（开始 / 结束）', E('div', { style:'display:flex;align-items:center;gap:8px' }, [startTime, E('span', { style:'color:#6b7280' }, '至'), endTime])),
    modalField('测速频率', interval),
    modalField('并发测速线程数', threads.el),
    err
   ]),
   E('div', { style:'display:flex;align-items:center;gap:8px;margin-top:14px' }, [restore, cancel, save])
  ]);
 },
 scoreRun: async function() {
  const st = this.scoreStatus || {};
  const nowMs = Date.now();
  if (this.scoreActionBusy) return;
  if (!st.available || Number(st.enabled) !== 1) return;
  if (st.running || (this.scoreRunPendingAt && nowMs - this.scoreRunPendingAt < 5000)) {
   this.showToast('测速正在进行中，请稍后再试', 'error');
   return;
  }
  this.scoreActionBusy = true; this.scoreNotice = null; this.renderScoreStatus(st);
  try {
   const r = await methods.score_run();
   if (!r || !r.ok) {
    const message = String(r && r.error || '启动测速失败');
    if (message.includes('测速正在进行中')) { this.showToast('测速正在进行中，请稍后再试', 'error'); return; }
    this.showToast(message, 'error'); return;
   }
   this.scoreRunPendingAt = Date.now();
   this.scoreFastUntil = Date.now() + 5000;
   this.showToast('已开始测速', 'success');
   this.scheduleScorePoll(200);
  } catch (e) {
   const message = String(e && e.message || e);
   if (message.includes('测速正在进行中')) this.showToast('测速正在进行中，请稍后再试', 'error');
   else this.showToast(message, 'error');
  }
  finally { this.scoreActionBusy = false; if (this.scoreStatus) this.renderScoreStatus(this.scoreStatus); }
 },
 scoreTestNode: async function(node, ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  if (!node || !node.present || node.testing) return;
  const st = this.scoreStatus || {};
  if (Number(st.enabled) !== 1 || !st.available) return;
  const nodeKey = String(node.key == null ? '' : node.key);
  if (!nodeKey || this.isScoreTesting(nodeKey)) return;
  if (!this.scorePending) this.scorePending = {};
  if (!this.scoreTestInFlight) this.scoreTestInFlight = {};
  if (this.scoreTestInFlight[nodeKey]) return;
  this.scorePending[nodeKey] = { prevTs:Number(node.current_ts) || 0, at:Date.now() };
  this.scoreTestInFlight[nodeKey] = true;
  this.scoreFastUntil = Date.now() + 15000;
  this.renderScoreTable();
  try {
   const r = await methods.score_test_node(nodeKey);
   if (!r || !r.ok) {
    delete this.scorePending[nodeKey];
    this.renderScoreTable();
    this.showToast(r && r.error || '单节点测速失败', 'error');
    return;
   }
   if (r.started) this.showToast('已开始测速', 'success');
   this.scheduleScorePoll(200);
  } catch (e) {
   delete this.scorePending[nodeKey];
   this.renderScoreTable();
   this.showToast(e && e.message || String(e), 'error');
  } finally { delete this.scoreTestInFlight[nodeKey]; }
 },
 scoreSync: async function() {
  if (this.scoreActionBusy) return;
  this.scoreActionBusy = true; this.scoreNotice = null; this.renderScoreStatus(this.scoreStatus || {});
  try {
   const r = await methods.score_sync();
   if (!r || !r.ok) throw new Error(r && r.error || '同步节点失败');
   this.scoreActionBusy = false;
   this.showToast('同步成功', 'success');
   const st = await methods.score_status();
   if (st && st.ok) { this.scoreStatus = st; this.renderScoreStatus(st); }
   await this.loadScoreData(true);
  } catch (e) { this.showToast(e.message || String(e), 'error'); }
  finally { this.scoreActionBusy = false; if (this.scoreStatus) this.renderScoreStatus(this.scoreStatus); }
 },
 buildScoreCleanButton: function() {
  const button = btn('清理', () => this.scoreDeleteMissing(), 'singbox-score-clean-btn');
  button.style.cssText = 'margin:0;background:#dc2626;color:#fff;border-color:#dc2626';
  const q = E('span', { 'class':'singbox-score-clean-q', 'aria-hidden':'true' }, '?');
  const tip = E('span', { 'class':'singbox-score-clean-tip', role:'tooltip' }, '清理已失效的节点评分');
  const wrap = E('span', { 'class':'singbox-score-clean-wrap' }, [button, q, tip]);
  return { wrap, button, q, tip };
 },
 scoreDeleteMissing: async function() {
  if (this.scoreActionBusy) return;
  const missing = ((this.scoreData && this.scoreData.nodes) || []).filter(x => !x.present).length || Number((this.scoreStatus && this.scoreStatus.missing_nodes) || 0);
  if (!missing) { this.showToast('没有已失效的节点', 'success'); return; }
  this.scoreActionBusy = true; this.scoreNotice = null; this.renderScoreStatus(this.scoreStatus || {});
  try {
   const r = await methods.score_delete_missing();
   if (!r || !r.ok) throw new Error(r && r.error || '清理失败');
   this.scoreActionBusy = false;
   this.showToast('已清理 ' + (r.deleted || 0) + ' 个已失效的节点', 'success');
   const st = await methods.score_status();
   if (st && st.ok) { this.scoreStatus = st; this.renderScoreStatus(st); }
   await this.loadScoreData(true);
  } catch (e) { this.showToast(e.message || String(e), 'error'); }
  finally { this.scoreActionBusy = false; if (this.scoreStatus) this.renderScoreStatus(this.scoreStatus); }
 },
 openPanel: function(kind) {
  if (this.busy) return;
  const warn = message => { this.log(message, 'warn'); this.showToast(message, 'error'); };
  if (this.state.state !== 'running') { warn('请先启动内核'); return; }
  const panels = this.state.panels || {}; let host, port, scheme, path, secret;
  if (kind === 'official') { if (!panels.official_enabled) { warn('当前配置未启用官方 API 面板'); return; }
   host = String(panels.official_listen || '0.0.0.0'); port = String(panels.official_port || ''); scheme = panels.official_tls ? 'https' : 'http'; path = '/dashboard/';
   secret = String(panels.official_secret || '');
  } else { if (!panels.clash_enabled) { warn('当前配置未启用 Clash 面板'); return; }
   const match = String(panels.clash_controller || '').match(/^(\[[0-9a-fA-F:]+\]|[^:/]*):([0-9]+)$/); if (!match) { warn('Clash 面板监听地址无效'); return; }
   host = match[1] || '127.0.0.1'; port = match[2]; scheme = 'http'; path = '/ui/';
   secret = String(panels.clash_secret || ''); }
  if (host === '127.0.0.1' || host === '::1' || host === '[::1]') { warn('面板仅监听路由器本机'); return; }
  if (host === '0.0.0.0' || host === '::' || host === '[::]') host = window.location.hostname;
  if (!/^(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)$/.test(host) || !/^\d+$/.test(port) || +port < 1 || +port > 65535) { warn('面板监听地址无效'); return; }
  const query = new URLSearchParams({ hostname: host, port, protocol: scheme, [scheme]: '1' });
  if (secret) query.set('secret', secret);
  const params = query.toString();
  window.open(`${scheme}://${host}:${port}${path}?${params}${kind === 'clash' ? '#/?' + params : ''}`, '_blank', 'noopener,noreferrer');
 }
});
