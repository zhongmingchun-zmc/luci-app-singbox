'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repo = path.resolve(__dirname, '..');
let lastIndicator = null;
let hiddenIndicator = null;
let saveArgs = null;
let exported = null;

const rpc = {
  declare: ({ method }) => async (...args) => {
    if (method === 'save') {
      saveArgs = args;
      return { ok: true };
    }
    if (method === 'status') {
      return { ok: true, state: 'running', actual: 'b', selected: 'b', auto_update: '1', cron: '*/5 * * * *', delay: '25', enabled: 0, panel_url: 'http://panel/' };
    }
    if (method === 'profiles') return { ok: true, profiles: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] };
    return { ok: true };
  }
};
const uci = { load: async () => [], unload() {}, get: () => null };
const ui = {
  showIndicator(id, label) { lastIndicator = [id, label]; },
  hideIndicator(id) { hiddenIndicator = id; },
  showModal() {},
  hideModal() {}
};
const context = {
  view: { extend: obj => { exported = obj; return obj; } },
  rpc,
  ui,
  poll: { add() {}, remove() {} },
  uci,
  L: {},
  _: value => value,
  E: () => ({}),
  document: { getElementById: () => null },
  window: { confirm: () => true }
};
const source = fs.readFileSync(path.join(repo, 'luci-app-singbox/htdocs/luci-static/resources/view/singbox/overview.js'), 'utf8');
vm.runInNewContext('(function(){\n' + source + '\n})()', context);

const instance = Object.create(exported);
instance.busy = false;
instance.saved = { active_config: 'a', auto_update: '0', update_cron: '0 9,19 * * *', startup_delay: '10', boot: '1', score_enabled: '0' };
instance.profiles = [
  { id: 'a', name: 'A', source: 'subscription' },
  { id: 'b', name: 'B', source: 'subscription' },
  { id: 'c', name: 'C', source: 'local' }
];
instance.state = { state: 'running', actual: 'a', panel_url: 'http://panel/' };
instance.profileSelect = { value: 'b' };
instance.auto = { checked: true };
instance.autoDraftChecked = true;
instance.times = { value: '*/5 * * * *' };
instance.boot = { checked: false };
instance.delay = { value: '25' };
instance.scoreMasterToggle = { checked: false };
instance.setBusy = () => {};
instance.refresh = () => {};
instance.log = () => {};

instance.updateDraftIndicator();
if (!lastIndicator || lastIndicator[0] !== 'singbox-changes' || lastIndicator[1] !== 'Unsaved Changes: 5') {
  throw new Error('unexpected draft indicator: ' + JSON.stringify(lastIndicator));
}

instance.times.value = 'bad cron';
saveArgs = null;
const invalidResult = instance.handleSave();

Promise.resolve(invalidResult).then(result => {
  if (result !== null || saveArgs !== null) throw new Error('invalid draft should not be saved');
  instance.times.value = '*/5 * * * *';
  return instance.handleSave();
}).then(result => {
  if (!result || !result.ok) throw new Error('save failed');
  const expected = ['b', '1', '*/5 * * * *', '25', 'http://panel/', '0', '0'];
  if (JSON.stringify(saveArgs) !== JSON.stringify(expected)) throw new Error('unexpected save args: ' + JSON.stringify(saveArgs));
  if (hiddenIndicator !== 'singbox-changes') throw new Error('indicator was not cleared');
  if (instance.saved.active_config !== 'b' || instance.saved.boot !== '0') throw new Error('saved baseline was not updated');
  instance.profileSelect.value = 'c';
  instance.updateDraftIndicator();
  if (!instance.auto.disabled || instance.auto.checked) throw new Error('local profile must disable auto update');
  if (instance.readDraft().auto_update !== '0') throw new Error('local profile must save auto_update=0');
  instance.profileSelect.value = 'b';
  instance.updateDraftIndicator();
  if (instance.auto.disabled || !instance.auto.checked) throw new Error('link profile must allow auto update');
  instance.scoreMasterToggle.checked = true;
  instance.updateDraftIndicator();
  if (!lastIndicator || lastIndicator[1] !== 'Unsaved Changes: 1') throw new Error('score switch draft indicator wrong: ' + JSON.stringify(lastIndicator));
  const scoreChanged = instance.changedDraftFields();
  if (scoreChanged.length !== 1 || scoreChanged[0].key !== 'score_enabled' || scoreChanged[0].before !== '0' || scoreChanged[0].after !== '1') {
    throw new Error('score switch draft fields wrong: ' + JSON.stringify(scoreChanged));
  }
  instance.saved.score_enabled = '1';
  instance.updateDraftIndicator();
  if (hiddenIndicator !== 'singbox-changes') throw new Error('score switch indicator was not cleared');
  console.log('UI draft tests passed');
}).catch(err => {
  console.error(err);
  process.exit(1);
});
