'use strict';
'require view';
'require rpc';
'require ui';
'require poll';
'require uci';

const methods = {};
const params = { view: ['id'], edit: ['id','name','url'], log_write: ['level','message'], log_clear: ['kind'], download: ['id','name','url','replace'], update: ['id'], delete: ['id'], select: ['id','apply'], settings: ['auto','times','delay','panel','boot'], save: ['id','auto','times','delay','panel','boot'], upload_chunk: ['token','data'], upload_finish: ['token','id','name','replace','source','url'], upload_abort: ['token'] };
for (const method of ['status','profiles','view','edit','logs','log_write','log_clear','download','update','select','start','stop','restart','delete','settings','save','upload_begin','upload_chunk','upload_finish','upload_abort'])
 methods[method] = rpc.declare({ object: 'singbox', method, params: params[method] || [] });
const LEVELS = ['trace','debug','info','warn','error','fatal','panic'];
const LEVEL_RANK = Object.fromEntries(LEVELS.map((name, index) => [name, index]));
const DRAFT_FIELDS = [['active_config','启动配置'],['auto_update','启用定时更新'],['update_cron','Cron 表达式'],['startup_delay','启动延迟'],['boot','开机自启']];
const CLIENT_LEVEL_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \| (trace|debug|info|warn|error|fatal|panic) \|/i;
const CORE_LEVEL_RE = /^(?:[-+]\d{4}\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\s+)?(trace|debug|info|warn|error|fatal|panic)[\[\s]/i;
const btn = (label, click, cls) => E('button', { 'class':'btn cbi-button' + (cls ? ' ' + cls : ''), 'type':'button', click }, label);
const TAB_PANEL_STYLE = 'box-sizing:border-box;height:clamp(380px,60vh,510px);margin:1rem 0 0 0;padding:1.5rem clamp(2rem,10vw,12rem);display:flex;flex-direction:column;gap:.75rem;min-height:0;overflow:hidden';
const FORM_ROW_STYLE = 'display:flex;align-items:center;gap:16px;width:auto;min-height:42px;padding:0;line-height:normal;box-sizing:border-box';
const FORM_GRID_STYLE = 'display:grid;grid-template-columns:140px minmax(0,1fr);column-gap:16px;row-gap:6px;align-items:center;width:auto;padding:0;line-height:normal;box-sizing:border-box';
const FORM_LABEL_STYLE = 'float:none;display:block;width:140px;min-width:140px;padding:0;text-align:left;white-space:nowrap';
const FORM_FIELD_STYLE = 'display:block;flex:1;min-width:0';
const row = (label, field) => E('div', { 'class':'cbi-value', style:FORM_ROW_STYLE }, [E('label', { 'class':'cbi-value-title', style:FORM_LABEL_STYLE }, label), E('div', { 'class':'cbi-value-field', style:FORM_FIELD_STYLE }, field)]);
const modalField = (label, field) => E('div', { style:'display:flex;flex-direction:column;gap:6px;margin-bottom:16px;width:100%' }, [E('label', { style:'font-weight:600' }, label), field]);
const normalizeLevel = value => { const level = String(value || '').toLowerCase(); return level === 'warning' ? 'warn' : LEVELS.includes(level) ? level : 'info'; };
const rpcError = (result, fallback) => { const error = new Error(result && result.error || fallback); error.logged = Boolean(result && result.logged); return error; };
const pretty = data => JSON.stringify(typeof data === 'string' ? JSON.parse(data) : data, null, 2);
const parseContent = content => { if (typeof content !== 'string') return content || {}; try { return JSON.parse(content); } catch (_) { return {}; } };
const stripAnsi = line => line.replace(/\x1b\[[0-9;]*m/g, '').replace(/\[[0-9;]*m/g, '');
const ensureStyle = (id, css) => {
 if (document.getElementById(id)) return;
 const style = E('style', { id }); style.textContent = css; document.head.appendChild(style);
};
const VIEW_MODAL_CSS = '.modal.singbox-view-modal{box-sizing:border-box;width:min(960px,92vw,164vh);max-width:none;aspect-ratio:16/9;max-height:92vh;display:flex;flex-direction:column;flex-wrap:nowrap;align-items:stretch;overflow:hidden}'
 + '.modal.singbox-view-modal>h4{flex:0 0 auto;margin:0 0 12px 0;max-width:100%}'
 + '.modal.singbox-view-modal>div{flex:1 1 auto;min-height:0;margin:0;max-width:none}'
 + '@media (max-width:600px){.modal.singbox-view-modal{width:94vw;max-width:94vw;height:80vh;max-height:80vh;aspect-ratio:auto;margin:1rem auto}}';
const BUSY_CSS = '#singbox-busy-overlay{position:fixed;inset:0;z-index:2147483000;align-items:center;justify-content:center;background:rgba(243,245,248,.72);backdrop-filter:blur(1px)}'
 + '#singbox-busy-overlay .singbox-busy-box{display:flex;align-items:center;gap:12px;padding:16px 24px;border:1px solid #d8dee9;border-radius:10px;background:#fff;color:#2f3542;font-size:14px;box-shadow:0 8px 24px rgba(0,0,0,.16);font-family:inherit}'
 + '#singbox-busy-overlay .singbox-spinner{width:16px;height:16px;border:2px solid #d9e0f0;border-top-color:#5e72e4;border-radius:50%;animation:singbox-spin .8s linear infinite;flex:0 0 auto}'
 + '@keyframes singbox-spin{to{transform:rotate(360deg)}}';
const PROFILE_TABLE_CSS = '#singbox-profile-table{width:750px !important;table-layout:fixed}'
 + '#singbox-profile-table col:nth-child(1){width:100px}#singbox-profile-table col:nth-child(2){width:160px}'
 + '#singbox-profile-table col:nth-child(3){width:230px}#singbox-profile-table col:nth-child(4){width:260px}'
 + '@media (max-width:960px){#singbox-profile-table{width:100% !important;table-layout:auto}#singbox-profile-table col{width:auto !important}'
 + '#singbox-profile-table col:nth-child(1){width:22% !important}#singbox-profile-table col:nth-child(2){width:20% !important}'
 + '#singbox-profile-table col:nth-child(4){width:29% !important}'
 + '#singbox-profile-table th,#singbox-profile-table td{padding:8px 3px !important}'
 + '#singbox-profile-table td:last-child>div{gap:2px !important}'
 + '#singbox-profile-table td:last-child .btn{margin:2px 1px !important;padding:.3rem .3rem;font-size:.7rem}}';
const RESPONSIVE_CSS = PROFILE_TABLE_CSS
 + '.singbox-cron-label{grid-column:1;grid-row:1}.singbox-cron-input{grid-column:2;grid-row:1}.singbox-cron-result{grid-column:2;grid-row:2}'
 + '@media (max-width:600px){.singbox-cron-result{grid-column:1 / -1}#singbox-log-actions .btn{padding-left:.45rem;padding-right:.45rem}}';

return view.extend({
 load: () => Promise.all([methods.status(), methods.profiles(), uci.load('singbox').catch(() => [])]),
 render: function(data) {
  ensureStyle('singbox-responsive-style', RESPONSIVE_CSS);
  this.busy = false; this.state = data[0]; this.profiles = data[1].profiles || [];
  this.uciLoaded = Boolean(uci.get('singbox', 'main'));
  this.saved = null; this.autoDraftChecked = false; this.stateLine = E('div'); this.profileSelect = E('select', { 'class':'cbi-input-select', change: () => this.updateDraftIndicator() });
  this.profileSelect.style.cssText = 'width:260px;min-width:0;max-width:100%;margin:0';
  this.auto = E('input', { type:'checkbox', style:'margin:0;display:block', change: () => { this.autoDraftChecked = this.auto.checked; this.updateDraftIndicator(); } });
  this.times = E('input', { 'class':'cbi-input-text singbox-cron-input', type:'text', placeholder:'0 9,19 * * *', style:'width:260px;min-width:0;max-width:100%;margin:0', input: () => this.updateDraftIndicator() });
  this.boot = E('input', { type:'checkbox', style:'margin:0;display:block', change: () => this.updateDraftIndicator() }); this.boot.checked = true;
  this.delay = E('input', { 'class':'cbi-input-text', type:'number', min:0, max:300, style:'width:140px;min-width:0;max-width:100%;margin:0', input: () => this.updateDraftIndicator() }); this.delay.value = '10';
  this.last = E('p', { 'class':'singbox-cron-result', style:'margin:0;padding:0;font-size:13px;line-height:1.5;color:#525f7f' });
  this.profileRows = E('tbody', { style:'display:table-row-group' });
  const profileTable = E('table', { id:'singbox-profile-table', 'class':'table', style:'display:table;max-width:none;text-align:center;margin:0' }, [
   E('colgroup', {}, [E('col'), E('col'), E('col'), E('col')]),
   E('thead', {}, E('tr', {}, ['名称','类型','最近更新','操作'].map(x => E('th', { style:'text-align:center' }, x)))), this.profileRows
  ]);
  const table = E('div', { style:'flex:1 1 auto;min-height:0;overflow:auto' }, profileTable);
  this.logText = E('pre', { style:'box-sizing:border-box;width:100%;flex:1 1 auto;min-width:0;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;white-space:pre;background:#fff;color:#111827;border:1px solid #cbd5e1;border-radius:8px;padding:12px;margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:1.5' });
  this.clientLevel = E('select', { 'class':'cbi-input-select', change:() => this.renderLogs() }, LEVELS.map(x => E('option', { value:x }, x)));
  this.coreLevel = E('select', { 'class':'cbi-input-select', change:() => this.setCoreLevel() }, LEVELS.map(x => E('option', { value:x }, x)));
  this.clientLevel.value = 'info'; this.coreLevel.value = 'info'; this.coreLevel.disabled = true;
  this.logKind = 'client'; this.logData = { client:'', core:'' };
  const levelLabelStyle = 'display:inline-flex;align-items:center;gap:6px';
  this.clientLevelLabel = E('label', { style:levelLabelStyle }, ['客户端日志级别 ', this.clientLevel]);
  this.coreLevelLabel = E('label', { style:levelLabelStyle }, ['内核日志级别 ', this.coreLevel]);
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
  addProfile.style.cssText = 'margin:0;box-sizing:border-box;padding-left:0;padding-right:0';
  addProfile.style.setProperty('width', '100px', 'important');
  const cronRow = E('div', { 'class':'cbi-value', style:FORM_GRID_STYLE }, [
   E('label', { 'class':'cbi-value-title singbox-cron-label', style:FORM_LABEL_STYLE }, 'Cron 表达式'),
   this.times,
   this.last
  ]);
  this.tabs = {
   start: E('div', { 'class':'cbi-section', style:TAB_PANEL_STYLE }, [
    row('启动配置', this.profileSelect), row('启用定时更新', this.auto), cronRow
   ]),
   profiles: E('div', { 'class':'cbi-section', style:TAB_PANEL_STYLE }, [E('div', { style:'display:flex;align-items:center;flex:0 0 auto' }, [addProfile]), table]),
   boot: E('div', { 'class':'cbi-section', style:TAB_PANEL_STYLE }, [row('开机自启', this.boot), row('启动延迟（秒）', this.delay)]),
   logs: E('div', { 'class':'cbi-section', style:TAB_PANEL_STYLE }, [logTabs, logToolbar, this.logText])
  };
  this.tabButtons = {}; const tabBar = E('div', { 'class':'cbi-tabmenu', style:'display:flex;gap:8px;flex-wrap:wrap;margin:1rem 0 0 0' });
  for (const [key,label] of [['start','首页'],['profiles','配置管理'],['boot','开机自启'],['logs','日志']]) {
   const b = btn(label, () => this.showTab(key)); this.tabButtons[key] = b; tabBar.appendChild(b);
  }
  this.startButton = btn('启动', () => this.action('start')); this.startButton.style.cssText = 'margin:0;background:#2563eb;color:#fff;border-color:#2563eb';
  this.stopButton = btn('停止', () => this.action('stop')); this.stopButton.style.cssText = 'margin:0;background:#dc2626;color:#fff;border-color:#dc2626';
  this.restartButton = btn('重启', () => this.action('restart')); this.restartButton.style.cssText = 'margin:0;background:#222;color:#fff;border-color:#222';
  const panelButtonStyle = 'margin:0;flex:0 0 auto;white-space:nowrap';
  const officialButton = btn('打开官方面板', () => this.openPanel('official')); officialButton.style.cssText = panelButtonStyle;
  const clashButton = btn('打开 Clash 面板', () => this.openPanel('clash')); clashButton.style.cssText = panelButtonStyle;
  const panelActions = E('div', { style:'display:flex;gap:8px;flex-wrap:nowrap;align-items:center;flex:0 0 auto' }, [officialButton, clashButton]);
  const statusActions = E('div', { style:'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px' }, [
   this.startButton, this.stopButton, this.restartButton, panelActions
  ]);
  const statusSection = E('div', { 'class':'cbi-section' }, [
   E('h3', { style:'padding:1rem 1.1rem .75rem 1.1rem' }, '运行状态'),
   E('div', { style:'padding:0 1.1rem 1rem 1.1rem' }, [this.stateLine, statusActions])
  ]);
  const title = E('h2', { style:'display:flex;align-items:center;gap:8px' }, [
   E('img', { src:L.resource('view/singbox/icon.svg'), alt:'', 'aria-hidden':'true', style:'height:1em;width:auto;aspect-ratio:728 / 820;display:block;flex:0 0 auto' }),
   E('span', {}, 'SingBox')
  ]);
  const root = E('div', { 'class':'cbi-map' }, [title, statusSection, tabBar, ...Object.values(this.tabs)]);
  this.showTab('start'); this.selectLog('client'); this.refresh(data[0], data[1]);
  this._poller = () => Promise.all([methods.status(), methods.profiles()]).then(async values => {
   if (!root.isConnected) { ui.hideIndicator('singbox-changes'); poll.remove(this._poller); return; }
   if (this.busy) return;
   this.refresh(values[0], values[1], true);
   if (this.activeTab === 'logs') await this.loadLogs();
  }); poll.add(this._poller, 3);
  return root;
 },
 log: function(message, level) {
  const clean = String(message || '操作完成').slice(0,300);
  methods.log_write(normalizeLevel(level), clean).catch(() => {});
  if (this.activeTab === 'logs' && !this.busy) this.loadLogs();
 },
 showTab: function(key) {
  if (this.busy) return;
  this.activeTab = key;
  for (const name of Object.keys(this.tabs)) {
   const selected = name === key;
   this.tabs[name].style.display = selected ? 'flex' : 'none';
   this.tabButtons[name].style.fontWeight = selected ? '700' : '';
   this.tabButtons[name].style.borderBottom = selected ? '3px solid #111' : '3px solid transparent';
  }
  if (key === 'logs') { this.loadLogs(); this.loadCoreLevel(); }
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
  const r = await methods.log_clear(this.logKind);
  if (r && r.ok) { this.logData[this.logKind] = ''; this.renderLogs(); }
 },
 loadCoreLevel: async function() {
  if (!this.state.selected) { this.coreLevel.value = 'info'; this.coreLevel.disabled = true; this.renderLogs(); return; }
  try {
   const r = await methods.view(this.state.selected);
   if (r && r.ok) {
    const config = parseContent(r.content);
    this.coreLevel.value = normalizeLevel(config.log && config.log.level);
    this.coreLevel.disabled = false;
    this.renderLogs();
   }
  } catch (_) {}
 },
 setCoreLevel: async function() {
  if (!this.state.selected || this.busy) return;
  const level = normalizeLevel(this.coreLevel.value);
  this.setBusy(true);
  try {
   const r = await methods.view(this.state.selected); if (!r || !r.ok) throw rpcError(r, '读取配置失败');
   const config = parseContent(r.content); config.log = config.log || {}; config.log.level = level;
   await this.uploadText(JSON.stringify(config, null, 2), r.id, r.name, r.source, r.url, true);
   this.refresh(await methods.status(), await methods.profiles()); this.renderLogs();
  } catch (e) { if (!e.logged) this.log(e.message || String(e), 'error'); await this.loadCoreLevel(); } finally { this.setBusy(false); }
 },
 refresh: function(state, list, polling) {
  if (!state || !state.ok) return; this.state = state; this.profiles = list.profiles || [];
  const name = id => { const p = this.profiles.find(x => x.id === id); return p ? p.name : id ? '未知配置' : '无'; };
  const states = { missing_core:'未安装核心', unconfigured:'未配置', stopped:'未运行', delayed:'启动延迟中', running:'运行中' };
  this.stateLine.replaceChildren(...[
   E('div', {}, ['状态：', E('strong', { style:'color:' + (state.state === 'running' ? '#15803d' : '#dc2626') }, states[state.state] || '操作失败')]),
   E('div', {}, '核心：' + (state.version || '不可用').replace(/\bversion\s+/, '')),
   E('div', {}, '当前配置：' + name(state.selected)), E('div', {}, '实际运行：' + (state.state === 'running' ? name(state.actual) : '无')),
   E('div', {}, 'PID：' + (state.pid || '无'))]);
  const dirty = this.changedDraftFields().length > 0;
  const selected = (polling || dirty) ? this.profileSelect.value : state.selected;
  this.profileSelect.replaceChildren(E('option', { value:'' }, '请选择'), ...this.profiles.map(p => E('option', { value:p.id }, p.name)));
  this.profileSelect.value = (selected === '' || this.profiles.some(p => p.id === selected)) ? selected : (state.selected || '');
  this.profileRows.replaceChildren(...(this.profiles.length ? this.profiles.map(p => {
   const actions = E('div', { style:'display:flex;justify-content:center;gap:4px;flex-wrap:wrap' }, [
    btn('查看', () => this.profileModal(p, true)), btn('编辑', () => this.profileModal(p, false)),
    btn('更新', () => this.call('update', [p.id])), btn('删除', () => {
     if (!window.confirm('确定删除配置“' + p.name + '”？')) return;
     if (!window.confirm('再次确认删除“' + p.name + '”及其本地配置文件？')) return;
     this.call('delete', [p.id]);
    })]);
   actions.children[2].style.cssText = 'background:#0ea5e9;color:#fff;border-color:#0ea5e9';
   actions.children[3].style.cssText = 'background:#dc2626;color:#fff;border-color:#dc2626';
   actions.children[2].disabled = p.source !== 'subscription'; actions.children[3].disabled = p.id === state.selected || p.id === state.actual;
   return E('tr', {}, [E('td', { style:'text-align:center' }, p.name), E('td', { style:'text-align:center' }, p.source === 'subscription' ? '链接' : '本地文件'),
    E('td', { style:'text-align:center' }, p.updated || '--'), E('td', { style:'text-align:center' }, actions)]);
  }) : [E('tr', {}, E('td', { colspan:4, style:'text-align:center' }, '暂无配置'))]));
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
  this.saved = {
   active_config: value('active_config', selected),
   auto_update: value('auto_update', String(state.auto_update || '0')),
   update_cron: value('update_cron', String(state.cron || '0 9,19 * * *')),
   startup_delay: value('startup_delay', String(state.delay || '10')),
   boot: state.enabled ? '1' : '0'
  };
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
 call: async function(method, args) {
  if (this.busy) return null; this.setBusy(true);
  try { const result = await methods[method].apply(null, args || []); if (!result || !result.ok) throw rpcError(result, '操作失败');
   this.refresh(await methods.status(), await methods.profiles()); return result;
  } catch (e) { if (!e.logged) this.log(e.message || String(e), 'error'); return null; } finally { this.setBusy(false); }
 },
 action: function(method, confirm) { if (this.busy) return null; if (confirm && !window.confirm('此操作可能影响网络连接，确定继续？')) return; return this.call(method); },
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
  const urlField = modalField('订阅 URL', url);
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
  const source = E('select', { 'class':'cbi-input-select', style:inputStyle }, [E('option', { value:'subscription' }, '链接'), E('option', { value:'local' }, '本地文件')]);
  const file = E('input', { type:'file', accept:'.json,application/json', style:inputStyle });
  const fileField = modalField('本地 .json', file);
  const sync = () => { urlField.style.display = source.value === 'subscription' ? '' : 'none'; fileField.style.display = source.value === 'local' ? '' : 'none'; };
  source.addEventListener('change', sync); sync();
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
   } catch (e) { if (!e.logged) this.log(e.message || String(e), 'error'); }
   finally { this.setBusy(false); }
  }, 'cbi-button-add');
  ui.showModal('新增配置', [frame([modalField('类型', source), nameField, urlField, fileField, footer([close, add])])]);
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
   boot: this.boot.checked ? '1' : '0'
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
  if (key === 'auto_update' || key === 'boot') return value === '1' ? '启用' : '禁用';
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
   this.log('请检查五段 Cron 表达式与启动延迟', 'warn'); return null;
  }
  draft.startup_delay = String(delay);
  const changing = this.state.state === 'running' && this.state.actual !== draft.active_config;
  if (changing && !window.confirm('切换运行配置将重启 sing-box，确定继续？')) return null;
  this.setBusy(true);
  try {
   const result = await methods.save(draft.active_config, draft.auto_update, draft.update_cron, draft.startup_delay, this.state.panel_url || '', draft.boot);
   if (!result || !result.ok) throw rpcError(result, '保存失败');
   this.saved = draft; this.autoDraftChecked = draft.auto_update === '1'; this.updateDraftIndicator();
   uci.unload('singbox'); uci.load('singbox').catch(() => {});
   const values = await Promise.all([methods.status(), methods.profiles()]);
   this.refresh(values[0], values[1]);
   return result;
  } catch (e) { if (!e.logged) this.log(e.message || String(e), 'error'); return null; }
  finally { this.setBusy(false); }
 },
 handleSaveApply: null, handleReset: null,
 openPanel: function(kind) {
  if (this.busy) return;
  if (this.state.state !== 'running') { this.log('请先启动内核', 'warn'); return; }
  const panels = this.state.panels || {}; let host, port, scheme, path, secret;
  if (kind === 'official') { if (!panels.official_enabled) { this.log('当前配置未启用官方 API 面板', 'warn'); return; }
   host = String(panels.official_listen || '0.0.0.0'); port = String(panels.official_port || ''); scheme = panels.official_tls ? 'https' : 'http'; path = '/dashboard/';
   secret = String(panels.official_secret || '');
  } else { if (!panels.clash_enabled) { this.log('当前配置未启用 Clash 面板', 'warn'); return; }
   const match = String(panels.clash_controller || '').match(/^(\[[0-9a-fA-F:]+\]|[^:/]*):([0-9]+)$/); if (!match) { this.log('Clash 面板监听地址无效', 'warn'); return; }
   host = match[1] || '127.0.0.1'; port = match[2]; scheme = 'http'; path = '/ui/';
   secret = String(panels.clash_secret || ''); }
  if (host === '127.0.0.1' || host === '::1' || host === '[::1]') { this.log('面板仅监听路由器本机', 'warn'); return; }
  if (host === '0.0.0.0' || host === '::' || host === '[::]') host = window.location.hostname;
  if (!/^(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)$/.test(host) || !/^\d+$/.test(port) || +port < 1 || +port > 65535) { this.log('面板监听地址无效', 'warn'); return; }
  const query = new URLSearchParams({ hostname: host, port, protocol: scheme, [scheme]: '1' });
  if (secret) query.set('secret', secret);
  const params = query.toString();
  window.open(`${scheme}://${host}:${port}${path}?${params}${kind === 'clash' ? '#/?' + params : ''}`, '_blank', 'noopener,noreferrer');
 }
});
