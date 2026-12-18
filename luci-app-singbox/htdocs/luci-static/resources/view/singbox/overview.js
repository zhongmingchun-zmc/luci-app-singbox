'use strict';
'require view';
'require rpc';
'require ui';
'require poll';

const methods = {};
const params = { view: ['id'], log_write: ['message'], log_clear: ['kind'], download: ['id','name','url','replace'], update: ['id'], delete: ['id'], select: ['id','apply'], settings: ['auto','times','delay','panel','boot'], upload_chunk: ['token','data'], upload_finish: ['token','id','name','replace','source','url'], upload_abort: ['token'] };
for (const method of ['status','profiles','view','logs','log_write','log_clear','download','update','select','start','stop','restart','delete','settings','upload_begin','upload_chunk','upload_finish','upload_abort'])
 methods[method] = rpc.declare({ object: 'singbox', method, params: params[method] || [] });
const btn = (label, click) => E('button', { 'class':'btn cbi-button', 'type':'button', click }, label);
const row = (label, field) => E('div', { 'class':'cbi-value' }, [E('label', { 'class':'cbi-value-title' }, label), E('div', { 'class':'cbi-value-field' }, field)]);
const decode = data => new TextDecoder().decode(Uint8Array.from(atob(data || ''), ch => ch.charCodeAt(0)));
const pretty = data => JSON.stringify(JSON.parse(data), null, 2);

return view.extend({
 load: () => Promise.all([methods.status(), methods.profiles()]),
 render: function(data) {
  this.busy = false; this.state = data[0]; this.profiles = data[1].profiles || [];
  this.stateLine = E('div'); this.profileSelect = E('select', { 'class':'cbi-input-select' });
  this.auto = E('input', { type:'checkbox' }); this.times = E('input', { 'class':'cbi-input-text', type:'text', placeholder:'0 9,19 * * *' });
  this.boot = E('input', { type:'checkbox' }); this.delay = E('input', { 'class':'cbi-input-text', type:'number', min:0, max:300 }); this.last = E('p');
  this.profileRows = E('tbody');
  const table = E('div', { style:'overflow-x:auto' }, E('table', { 'class':'table', style:'width:100%;table-layout:fixed;text-align:center' }, [
   E('thead', {}, E('tr', {}, ['名称','类型','最近更新','操作'].map(x => E('th', { style:'text-align:center' }, x)))), this.profileRows
  ]));
  this.logText = E('pre', { style:'height:360px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;background:#1e1e1e;color:#ddd;padding:12px' });
  this.logLevel = E('select', { 'class':'cbi-input-select', change:() => this.renderLogs() }, ['全部','trace','debug','info','warn','error','fatal','panic'].map(x => E('option', { value:x }, x)));
  this.coreLevel = E('select', { 'class':'cbi-input-select', change:() => this.setCoreLevel() }, ['trace','debug','info','warn','error','fatal','panic'].map(x => E('option', { value:x }, x)));
  this.logLevel.value = '全部'; this.logKind = 'client'; this.logData = { client:'', core:'' };
  const logTabs = E('div', { style:'display:flex;gap:8px;margin-bottom:12px' }, [btn('客户端日志', () => this.selectLog('client')), btn('内核日志', () => this.selectLog('core'))]);
  this.tabs = {
   start: E('div', { 'class':'cbi-section' }, [row('启动配置', this.profileSelect), row('启用定时更新', this.auto), row('Cron 表达式', E('div', {}, [this.times, this.last]))]),
   profiles: E('div', { 'class':'cbi-section' }, [btn('新增配置', () => this.profileModal()), table]),
   boot: E('div', { 'class':'cbi-section' }, [row('开机自启', this.boot), row('启动延迟（秒）', this.delay)]),
   logs: E('div', { 'class':'cbi-section' }, [logTabs, E('div', { style:'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px' }, [
    E('label', {}, ['内核日志级别 ', this.coreLevel]), E('label', {}, ['显示级别 ', this.logLevel]), btn('滚动到顶部', () => this.logText.scrollTop = 0), btn('滚动到底部', () => this.logText.scrollTop = this.logText.scrollHeight), btn('清空日志', () => this.clearLog())
   ]), this.logText])
  };
  this.tabButtons = {}; const tabBar = E('div', { 'class':'cbi-tabmenu', style:'display:flex;gap:8px;flex-wrap:wrap;margin:1rem 0' });
  for (const [key,label] of [['start','启动'],['profiles','配置管理'],['boot','开机自启'],['logs','日志']]) {
   const b = btn(label, () => this.showTab(key)); this.tabButtons[key] = b; tabBar.appendChild(b);
  }
  this.startButton = btn('启动', () => this.action('start')); this.startButton.style.cssText = 'background:#2563eb;color:#fff;border-color:#2563eb';
  this.stopButton = btn('停止', () => this.action('stop')); this.stopButton.style.cssText = 'background:#dc2626;color:#fff;border-color:#dc2626';
  this.restartButton = btn('重启', () => this.action('restart', true)); this.restartButton.style.cssText = 'background:#222;color:#fff;border-color:#222';
  const root = E('div', { 'class':'cbi-map' }, [E('h2', 'SingBox'), E('div', { 'class':'cbi-section' }, [E('h3','运行状态'), this.stateLine,
   this.startButton, this.stopButton, this.restartButton, btn('打开官方面板', () => this.openPanel('official')), btn('打开 Clash 面板', () => this.openPanel('clash'))]),
   tabBar, ...Object.values(this.tabs)]);
  this.showTab('start'); this.refresh(data[0], data[1]);
  this._poller = () => Promise.all([methods.status(), methods.profiles()]).then(async values => {
   if (!root.isConnected) { poll.remove(this._poller); return; }
   if (!this.busy) this.refresh(values[0], values[1], true);
   if (this.activeTab === 'logs') await this.loadLogs();
  }); poll.add(this._poller, 3);
  return root;
 },
 log: function(message) {
  const clean = String(message || '操作完成').slice(0,300);
  methods.log_write(clean).catch(() => {});
  if (this.activeTab === 'logs') this.loadLogs();
 },
 showTab: function(key) {
  this.activeTab = key;
  for (const name of Object.keys(this.tabs)) { this.tabs[name].style.display = name === key ? '' : 'none'; this.tabButtons[name].style.fontWeight = name === key ? '700' : ''; }
  if (key === 'logs') { this.loadLogs(); this.loadCoreLevel(); }
 },
 selectLog: function(kind) { this.logKind = kind; this.renderLogs(); },
 loadLogs: async function() {
  try { const r = await methods.logs(); if (r && r.ok) { this.logData = { client:decode(r.client), core:decode(r.core) }; this.renderLogs(); } } catch (_) {}
 },
 renderLogs: function() {
  const lines = (this.logData[this.logKind] || '').split('\n'); const level = this.logKind === 'core' ? this.logLevel.value : '全部';
  this.logText.textContent = lines.filter(line => level === '全部' || new RegExp('(?:^|[\\s\\[|])' + level + '(?:[\\s\\]|:])','i').test(line)).join('\n');
  this.logLevel.disabled = this.logKind !== 'core';
 },
 clearLog: async function() { const r = await methods.log_clear(this.logKind); if (r && r.ok) { this.logData[this.logKind] = ''; this.renderLogs(); } },
 loadCoreLevel: async function() {
  if (!this.state.selected) { this.coreLevel.disabled = true; return; }
  try { const r = await methods.view(this.state.selected); if (r && r.ok) { const config = JSON.parse(decode(r.content)); this.coreLevel.value = (config.log && config.log.level) || 'info'; this.coreLevel.disabled = false; } } catch (_) {}
 },
 setCoreLevel: async function() {
  if (!this.state.selected || this.busy) return;
  this.setBusy(true);
  try {
   const r = await methods.view(this.state.selected); if (!r || !r.ok) throw new Error(r && r.error || '读取配置失败');
   const config = JSON.parse(decode(r.content)); config.log = config.log || {}; config.log.level = this.coreLevel.value;
   const saved = await this.uploadText(JSON.stringify(config, null, 2), r.id, r.name, r.source, r.url, true);
   this.log(saved.message || '内核日志级别已保存'); this.refresh(await methods.status(), await methods.profiles());
  } catch (e) { this.log(e.message || String(e)); } finally { this.setBusy(false); }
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
  const selected = polling ? this.profileSelect.value : state.selected;
  this.profileSelect.replaceChildren(E('option', { value:'' }, '请选择'), ...this.profiles.map(p => E('option', { value:p.id }, p.name))); this.profileSelect.value = selected || '';
  this.profileRows.replaceChildren(...(this.profiles.length ? this.profiles.map(p => {
   const actions = E('div', { style:'display:flex;justify-content:center;gap:4px;flex-wrap:wrap' }, [
    btn('查看', () => this.profileModal(p, true)), btn('编辑', () => this.profileModal(p, false)),
    btn('更新', () => this.call('update', [p.id])), btn('删除', () => { if (window.confirm('确定删除配置？')) this.call('delete', [p.id]); })]);
   actions.children[2].disabled = p.source !== 'subscription'; actions.children[3].disabled = p.id === state.selected || p.id === state.actual;
   return E('tr', {}, [E('td', { style:'text-align:center' }, p.name), E('td', { style:'text-align:center' }, p.source === 'subscription' ? '订阅链接' : '本地导入'),
    E('td', { style:'text-align:center' }, p.updated || '--'), E('td', { style:'text-align:center' }, actions)]);
  }) : [E('tr', {}, E('td', { colspan:4, style:'text-align:center' }, '暂无配置'))]));
  this.last.textContent = '最近结果：' + (state.last || '--');
  if (!polling) { this.auto.checked = state.auto_update === '1'; this.times.value = state.cron || '0 9,19 * * *'; this.boot.checked = state.enabled === 1; this.delay.value = state.delay || '10'; }
  this.startButton.disabled = this.busy || state.state === 'missing_core';
 },
 setBusy: function(value) { this.busy = value; this.startButton.disabled = value; },
 call: async function(method, args) {
  if (this.busy) return null; this.setBusy(true);
  try { const result = await methods[method].apply(null, args || []); if (!result || !result.ok) throw new Error(result && result.error || '操作失败');
   this.log(result.message); this.refresh(await methods.status(), await methods.profiles()); return result;
  } catch (e) { this.log(e.message || String(e)); return null; } finally { this.setBusy(false); }
 },
 action: function(method, confirm) { if (confirm && !window.confirm('此操作可能影响网络连接，确定继续？')) return; return this.call(method); },
 select: function() {
  const id = this.profileSelect.value; if (!id) { this.log('请先选择配置'); return null; }
  const changing = this.state.state === 'running' && this.state.actual !== id;
  if (changing && !window.confirm('切换运行配置将重启 sing-box，确定继续？')) return null;
  return this.call('select', [id, changing ? 1 : 0]);
 },
 uploadText: async function(text, id, name, source, url, replace) {
  const bytes = new TextEncoder().encode(text); if (bytes.length > 10485760) throw new Error('配置超过 10 MiB');
  let token; try {
   let r = await methods.upload_begin(); if (!r || !r.ok) throw new Error(r && r.error || '上传失败'); token = r.token;
   for (let offset = 0; offset < bytes.length; offset += 32768) {
    let binary = ''; for (const b of bytes.slice(offset, offset + 32768)) binary += String.fromCharCode(b);
    r = await methods.upload_chunk(token, btoa(binary)); if (!r || !r.ok) throw new Error(r && r.error || '上传失败');
   }
   r = await methods.upload_finish(token, id || '', name, replace ? 1 : 0, source, url || '');
   if (!r || !r.ok) throw new Error(r && r.error || '保存失败'); token = null; return r;
  } finally { if (token) await methods.upload_abort(token); }
 },
 profileModal: async function(profile, readOnly) {
  let detail = null; if (profile) { detail = await methods.view(profile.id); if (!detail || !detail.ok) { this.log(detail && detail.error || '读取配置失败'); return; } }
  const source = E('select', { 'class':'cbi-input-select' }, [E('option', { value:'subscription' }, '订阅链接'), E('option', { value:'local' }, '本地导入')]);
  source.value = detail ? detail.source : 'subscription'; source.disabled = !!profile;
  const name = E('input', { 'class':'cbi-input-text', type:'text', maxlength:120, value:detail ? detail.name : '' });
  const url = E('input', { 'class':'cbi-input-text', type:'password', maxlength:2048, value:detail ? detail.url : '', placeholder:'http:// 或 https://' });
  const file = E('input', { type:'file', accept:'.json,application/json' });
  const editor = E('textarea', { 'class':'cbi-input-textarea', style:'width:100%;min-height:360px;font-family:monospace;tab-size:2', spellcheck:'false' });
  if (detail) { try { editor.value = pretty(decode(detail.content)); } catch (_) { editor.value = decode(detail.content); } }
  const urlRow = row('订阅 URL', url), fileRow = row('本地 .json', file), editorRow = row('JSON 配置', editor);
  const sync = () => { urlRow.style.display = source.value === 'subscription' ? '' : 'none'; fileRow.style.display = !detail && source.value === 'local' ? '' : 'none'; editorRow.style.display = detail ? '' : 'none'; };
  source.addEventListener('change', sync); sync();
  if (readOnly) { source.disabled = true; name.readOnly = true; url.readOnly = true; editor.readOnly = true; }
  const controls = [btn('格式化 JSON', () => { try { editor.value = pretty(editor.value); } catch (_) { this.log('JSON 格式错误'); } }),
   btn('关闭', () => ui.hideModal())];
  if (!readOnly) controls.push(btn(detail ? '保存' : '添加', async () => {
   const title = name.value.trim(); if (!title) { name.style.borderColor = '#dc2626'; this.log('请填写名称'); return; }
   try {
    let r;
    if (!detail && source.value === 'subscription') {
     if (!/^https?:\/\//.test(url.value.trim())) throw new Error('请填写 HTTP/HTTPS 订阅 URL');
     const replace = this.profiles.some(p => p.name === title); if (replace && !window.confirm('同名配置已存在，确定替换？')) return;
     r = await methods.download('', title, url.value.trim(), replace ? 1 : 0);
    } else {
     let content = editor.value;
     if (!detail) { if (!file.files[0]) throw new Error('请选择 .json 文件'); content = await file.files[0].text(); }
     pretty(content);
     r = await this.uploadText(content, detail ? detail.id : '', title, source.value, url.value.trim(), !!detail || this.profiles.some(p => p.name === title));
    }
    if (!r || !r.ok) throw new Error(r && r.error || '保存失败');
    this.log(r.message || '配置已保存'); ui.hideModal(); this.refresh(await methods.status(), await methods.profiles());
   } catch (e) { this.log(e.message || String(e)); }
  }));
  ui.showModal(readOnly ? '查看配置' : detail ? '编辑配置' : '新增配置', [row('类型', source), row('名称（必填）', name), urlRow, fileRow, editorRow,
   E('div', { 'class':'right', style:'display:flex;justify-content:flex-end;gap:8px;margin-top:12px' }, controls)]);
 },
 saveSettings: function() {
  const times = this.times.value.trim(), delay = Number(this.delay.value);
  if (!/^[\d*\/,-]+(?: +[\d*\/,-]+){4}$/.test(times) || !Number.isInteger(delay) || delay < 0 || delay > 300) { this.log('请检查五段 Cron 表达式与启动延迟'); return null; }
  return this.call('settings', [this.auto.checked ? 1 : 0, times, delay, this.state.panel_url || '', this.boot.checked ? 1 : 0]);
 },
 handleSave: async function() { if (this.profileSelect.value && this.profileSelect.value !== this.state.selected) { if (!await this.select()) return; } return this.saveSettings(); },
 handleSaveApply: null, handleReset: null,
 openPanel: function(kind) {
  if (this.state.state !== 'running') { this.log('请先启动内核'); return; }
  const panels = this.state.panels || {}; let host, port, scheme, path;
  if (kind === 'official') { if (!panels.official_enabled) { this.log('当前配置未启用官方 API 面板'); return; }
   host = panels.official_listen; port = String(panels.official_port || ''); scheme = panels.official_tls ? 'https' : 'http'; path = '/dashboard/';
  } else { if (!panels.clash_enabled) { this.log('当前配置未启用 Clash 面板'); return; }
   const match = String(panels.clash_controller || '').match(/^(\[[0-9a-fA-F:]+\]|[^:/]+):([0-9]+)$/); if (!match) { this.log('Clash 面板监听地址无效'); return; }
   host = match[1]; port = match[2]; scheme = 'http'; path = '/ui/'; }
  if (host === '127.0.0.1' || host === '::1' || host === '[::1]') { this.log('面板仅监听路由器本机'); return; }
  if (host === '0.0.0.0' || host === '::' || host === '[::]') host = window.location.hostname;
  if (!/^(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)$/.test(host) || !/^\d+$/.test(port) || +port < 1 || +port > 65535) { this.log('面板监听地址无效'); return; }
  window.open(`${scheme}://${host}:${port}${path}`, '_blank', 'noopener,noreferrer');
 }
});
