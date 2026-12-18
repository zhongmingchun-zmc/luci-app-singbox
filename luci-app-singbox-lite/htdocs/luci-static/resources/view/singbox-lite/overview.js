'use strict';
'require view';
'require rpc';
'require ui';
'require poll';

const methods = {};
for (const method of ['status', 'profiles', 'download', 'update', 'select', 'start', 'stop', 'restart', 'delete', 'settings', 'upload_begin', 'upload_chunk', 'upload_finish', 'upload_abort'])
	methods[method] = rpc.declare({ object: 'singbox-lite', method: method, params: method === 'download' ? ['id', 'name', 'url', 'replace'] : method === 'update' || method === 'delete' ? ['id'] : method === 'select' ? ['id', 'apply'] : method === 'settings' ? ['auto', 'times', 'delay', 'panel', 'boot'] : method === 'upload_chunk' ? ['token', 'data'] : method === 'upload_finish' ? ['token', 'id', 'name', 'replace'] : method === 'upload_abort' ? ['token'] : [] });

function notify(message, error) {
	ui.addNotification(null, E('p', {}, message), error ? 'error' : 'info');
}

function row(label, control) {
	return E('div', { 'class': 'cbi-value' }, [E('label', { 'class': 'cbi-value-title' }, label), E('div', { 'class': 'cbi-value-field' }, control)]);
}

function button(label, fn) {
	return E('button', { 'class': 'btn cbi-button', 'type': 'button', 'click': fn }, label);
}

return view.extend({
	load: function() { return Promise.all([methods.status(), methods.profiles()]); },
	render: function(data) {
		this.busy = false;
		this.state = data[0];
		this.profiles = data[1].profiles || [];
		this.stateLine = E('p');
		this.profileSelect = E('select', { 'class': 'cbi-input-select' });
		this.profileRows = E('tbody');
		this.profileTable = E('div', { 'style': 'overflow-x:auto' }, E('table', { 'class': 'table' }, [
			E('thead', {}, E('tr', {}, [E('th', '名称'), E('th', '类型'), E('th', '最近更新'), E('th', '操作')])),
			this.profileRows
		]));
		this.rowActions = [];
		this.name = E('input', { 'class': 'cbi-input-text', 'type': 'text', 'maxlength': 120, 'required': true, 'placeholder': '必填', 'input': () => this.markName() });
		this.url = E('input', { 'class': 'cbi-input-text', 'type': 'password', 'maxlength': 2048, 'placeholder': 'http:// 或 https://' });
		this.file = E('input', { 'type': 'file', 'accept': '.json,application/json', 'style': 'display:none', 'change': () => {
			if (this.file.files[0]) {
				this.name.value = this.file.files[0].name.replace(/\.json$/i, '');
				this.markName();
				this.upload();
			}
		} });
		this.auto = E('input', { 'type': 'checkbox' });
		this.times = E('input', { 'class': 'cbi-input-text', 'type': 'text', 'placeholder': '0 9,19 * * *' });
		this.boot = E('input', { 'type': 'checkbox' });
		this.delay = E('input', { 'class': 'cbi-input-text', 'type': 'number', 'min': 0, 'max': 300 });
		this.last = E('p');
		this.startButton = button('启动', () => this.action('start'));
		this.startButton.style.cssText = 'background:#2563eb;color:#fff;border-color:#2563eb';
		this.stopButton = button('停止', () => this.action('stop'));
		this.stopButton.style.cssText = 'background:#dc2626;color:#fff;border-color:#dc2626';
		this.restartButton = button('重启', () => this.action('restart', [], true));
		this.restartButton.style.cssText = 'background:#222;color:#fff;border-color:#222';
		this.downloadButton = button('点击下载', () => this.download());
		this.importButton = button('上传配置', () => this.file.click());
		this.tabPanels = {
			start: E('div', { 'class': 'cbi-section', 'id': 'sbl-tab-start', 'role': 'tabpanel' }, [
				row('启动配置', E('div', { 'style': 'display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap' }, [this.profileSelect, this.importButton, this.file]))]),
			profiles: E('div', { 'class': 'cbi-section', 'id': 'sbl-tab-profiles', 'role': 'tabpanel' }, [
				row('名称（必填）', this.name),
				row('订阅 URL', E('div', { 'style': 'display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap' }, [this.url, this.downloadButton])),
				row('启用定时更新', this.auto),
				row('Cron 表达式', E('div', {}, [this.times, this.last])),
				this.profileTable]),
			boot: E('div', { 'class': 'cbi-section', 'id': 'sbl-tab-boot', 'role': 'tabpanel' }, [
				E('h3', '开机自启'), row('开机自启', this.boot),
				row('启动延迟（秒）', this.delay)])
		};
		this.tabButtons = {};
		const tabs = E('div', { 'class': 'cbi-tabmenu', 'role': 'tablist', 'style': 'display:flex;flex-wrap:wrap;gap:0.5rem;margin:1rem 0;' });
		for (const [key, label] of [['start', '启动'], ['profiles', '配置管理'], ['boot', '开机自启']]) {
			const tab = E('button', { 'class': 'cbi-button', 'type': 'button', 'role': 'tab',
				'aria-controls': 'sbl-tab-' + key, 'click': () => this.showTab(key) }, label);
			this.tabButtons[key] = tab;
			tabs.appendChild(tab);
		}
		const root = E('div', { 'class': 'cbi-map' }, [
			E('h2', 'SingBox'),
			E('div', { 'class': 'cbi-section' }, [E('h3', '运行状态'), this.stateLine,
				this.startButton, this.stopButton, this.restartButton,
				button('打开官方面板', () => this.openPanel('official')),
				button('打开 Clash 面板', () => this.openPanel('clash'))]),
			tabs, this.tabPanels.start, this.tabPanels.profiles, this.tabPanels.boot
		]);
		this.buttons = root.querySelectorAll('button.btn');
		this.markName();
		this.showTab('start');
		this.refresh(data[0], data[1]);
		this._poller = () => Promise.all([methods.status(), methods.profiles()]).then(v => {
			if (!root.isConnected) { poll.remove(this._poller); return; }
			if (!this.busy) this.refresh(v[0], v[1], true);
		});
		poll.add(this._poller, 3);
		return root;
	},
	showTab: function(active) {
		for (const key of Object.keys(this.tabPanels)) {
			const selected = key === active;
			this.tabPanels[key].hidden = !selected;
			this.tabPanels[key].style.display = selected ? '' : 'none';
			this.tabButtons[key].setAttribute('aria-selected', selected ? 'true' : 'false');
			this.tabButtons[key].style.fontWeight = selected ? '700' : '';
			this.tabButtons[key].style.borderBottom = selected ? '3px solid currentColor' : '';
		}
	},
	markName: function() {
		const missing = !this.name.value.trim();
		this.name.style.borderColor = missing ? '#d9534f' : '';
		this.name.setAttribute('aria-invalid', missing ? 'true' : 'false');
		return !missing;
	},
	refresh: function(state, list, polling) {
		if (!state || !state.ok) return;
		this.state = state;
		this.profiles = list.profiles || [];
		const states = { missing_core: '未安装核心', unconfigured: '未配置', stopped: '未运行', delayed: '启动延迟中', running: '运行中' };
		const profileName = id => {
			if (!id) return '无';
			const match = this.profiles.find(p => p.id === id);
			return match ? match.name : '未知配置';
		};
		const stateColor = state.state === 'running' ? '#15803d' : '#dc2626';
		this.stateLine.replaceChildren(
			E('div', {}, ['状态：', E('strong', { 'style': 'color:' + stateColor }, states[state.state] || '操作失败')]),
			E('div', {}, '核心：' + (state.version || '不可用').replace(/\bversion\s+/, '')),
			E('div', {}, '当前配置：' + profileName(state.selected)),
			E('div', {}, '实际运行：' + (state.state === 'running' ? profileName(state.actual) : '无')),
			E('div', {}, 'PID：' + (state.pid || '无')));
		const selected = polling ? this.profileSelect.value : state.selected;
		this.profileSelect.replaceChildren(E('option', { 'value': '' }, '请选择'));
		for (const p of this.profiles) this.profileSelect.appendChild(E('option', { 'value': p.id }, p.name));
		this.profileSelect.value = selected || '';
		this.rowActions = [];
		const rows = this.profiles.map(p => {
			const update = button('更新', () => this.call('update', [p.id]));
			const remove = button('删除', () => {
				if (window.confirm(`确定删除配置“${p.name}”？`)) this.call('delete', [p.id]);
			});
			this.rowActions.push({ id: p.id, source: p.source, update: update, remove: remove });
			return E('tr', {}, [E('td', p.name), E('td', p.source === 'subscription' ? '订阅链接' : '本地导入'),
				E('td', p.updated || '--'), E('td', {}, [update, ' ', remove])]);
		});
		this.profileRows.replaceChildren(...(rows.length ? rows : [E('tr', {}, E('td', { 'colspan': 4 }, '暂无配置'))]));
		this.last.textContent = '最近结果：' + (state.last || '--');
		this.updateButtons();
		if (!polling) {
			this.auto.checked = state.auto_update === '1';
			this.times.value = state.cron || '0 9,19 * * *';
			this.boot.checked = state.enabled === 1;
			this.delay.value = state.delay || '10';
		}
	},
	updateButtons: function() {
		for (const element of this.buttons || []) element.disabled = this.busy;
		if (this.state && this.state.state === 'missing_core')
			for (const element of [this.startButton, this.downloadButton, this.importButton]) element.disabled = true;
		for (const row of this.rowActions || []) {
			row.update.disabled = this.busy || row.source !== 'subscription' || this.state.state === 'missing_core';
			row.remove.disabled = this.busy || row.id === this.state.selected || (this.state.state === 'running' && row.id === this.state.actual);
		}
	},
	setBusy: function(value) { this.busy = value; this.updateButtons(); },
	call: async function(method, args) {
		if (this.busy) return null;
		this.setBusy(true);
		try {
			const result = await methods[method].apply(null, args || []);
			if (!result || !result.ok) throw new Error(result && result.error || '操作失败');
			notify(result.message || '操作完成');
			this.refresh(await methods.status(), await methods.profiles());
			return result;
		} catch (e) { notify(e.message || String(e), true); return null; }
		finally { this.setBusy(false); }
	},
	action: function(method, args, confirm) {
		if (confirm && !window.confirm('此操作可能影响网络连接，确定继续？')) return;
		return this.call(method, args);
	},
	select: function() {
		const id = this.profileSelect.value;
		if (!id) return notify('请先选择配置', true);
		const runningChange = this.state.state === 'running' && this.state.actual !== id;
		if (runningChange && !window.confirm('切换运行配置将重启 sing-box，确定继续？')) return;
		return this.call('select', [id, runningChange ? 1 : 0]);
	},
	download: function() {
		const name = this.name.value.trim(), url = this.url.value.trim();
		if (!this.markName()) return notify('请填写名称', true);
		if (!url) return notify('请填写订阅 URL', true);
		const replace = this.profiles.some(p => p.name === name);
		if (replace && !window.confirm('同名配置已存在，确定替换？')) return;
		return this.call('download', ['', name, url, replace ? 1 : 0]);
	},
	upload: async function() {
		const name = this.name.value.trim(), file = this.file.files[0];
		if (!this.markName()) return notify('请填写名称', true);
		if (!file || !file.name.toLowerCase().endsWith('.json')) return notify('请选择 .json 文件', true);
		if (file.size > 10485760) return notify('配置超过 10 MiB', true);
		const replace = this.profiles.some(p => p.name === name);
		if (replace && !window.confirm('同名配置已存在，确定替换？')) return;
		this.setBusy(true);
		let token;
		try {
			let result = await methods.upload_begin();
			if (!result || !result.ok) throw new Error(result && result.error || '上传失败');
			token = result.token;
			for (let offset = 0; offset < file.size; offset += 32768) {
				const bytes = new Uint8Array(await file.slice(offset, offset + 32768).arrayBuffer());
				let binary = '';
				for (const byte of bytes) binary += String.fromCharCode(byte);
				result = await methods.upload_chunk(token, btoa(binary));
				if (!result || !result.ok) throw new Error(result && result.error || '上传失败');
			}
			result = await methods.upload_finish(token, '', name, replace ? 1 : 0);
			if (!result || !result.ok) throw new Error(result && result.error || '导入失败');
			token = null;
			notify('导入成功');
			this.refresh(await methods.status(), await methods.profiles());
		} catch (e) { notify(e.message || String(e), true); }
		finally { if (token) await methods.upload_abort(token); this.file.value = ''; this.setBusy(false); }
	},
	saveSettings: function() {
		const times = this.times.value.trim(), delay = Number(this.delay.value), panel = this.state.panel_url || '';
		if (!/^[\d*\/,-]+(?: +[\d*\/,-]+){4}$/.test(times) || !Number.isInteger(delay) || delay < 0 || delay > 300) return notify('请检查五段 Cron 表达式与启动延迟', true);
		return this.call('settings', [this.auto.checked ? 1 : 0, times, delay, panel, this.boot.checked ? 1 : 0]);
	},
	handleSave: async function() {
		if (this.profileSelect.value && this.profileSelect.value !== this.state.selected) {
			if (!await this.select()) return;
		}
		return this.saveSettings();
	},
	handleSaveApply: null,
	handleReset: null,
	openPanel: function(kind) {
		if (this.state.state !== 'running') return notify('请先启动内核', true);
		const panels = this.state.panels || {};
		let host, port, scheme, path;
		if (kind === 'official') {
			if (!panels.official_enabled) return notify('当前配置未启用官方 API 面板', true);
			host = panels.official_listen;
			port = String(panels.official_port || '');
			scheme = panels.official_tls ? 'https' : 'http';
			path = '/dashboard/';
		} else {
			if (!panels.clash_enabled) return notify('当前配置未启用 Clash 面板', true);
			const address = String(panels.clash_controller || '');
			const match = address.match(/^(\[[0-9a-fA-F:]+\]|[^:/]+):([0-9]+)$/);
			if (!match) return notify('Clash 面板监听地址无效', true);
			host = match[1]; port = match[2]; scheme = 'http'; path = '/ui/';
		}
		if (host === '127.0.0.1' || host === '::1' || host === '[::1]')
			return notify('面板仅监听路由器本机；请在配置中改为可信 LAN 监听地址', true);
		if (host === '0.0.0.0' || host === '::' || host === '[::]') host = window.location.hostname;
		if (!/^(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)$/.test(host) || !/^\d+$/.test(port) || +port < 1 || +port > 65535)
			return notify('面板监听地址无效', true);
		window.open(`${scheme}://${host}:${port}${path}`, '_blank', 'noopener,noreferrer');
	}
});
