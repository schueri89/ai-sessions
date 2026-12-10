'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Module = require('module');

// Stateful mock for vscode.workspace.getConfiguration
const configStore = new Map();
const defaultValues = new Map();

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
for (const cat of pkg.contributes.configuration) {
  for (const [fullKey, prop] of Object.entries(cat.properties || {})) {
    defaultValues.set(fullKey, prop.default);
  }
}

const origRequire = Module.prototype.require;
Module.prototype.require = function (id) {
  if (id === 'vscode') {
    return {
      ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
      Uri: { joinPath: () => ({}), file: (p) => ({ fsPath: p }) },
      window: {
        showOpenDialog: async () => null,
        showErrorMessage: () => {},
        showInformationMessage: () => {}
      },
      workspace: {
        getConfiguration: (section) => ({
          get: (key, fallback) => {
            const fullKey = `${section}.${key}`;
            if (configStore.has(fullKey)) return configStore.get(fullKey);
            if (defaultValues.has(fullKey)) return defaultValues.get(fullKey);
            return fallback;
          },
          inspect: (key) => {
            const fullKey = `${section}.${key}`;
            return {
              defaultValue: defaultValues.get(fullKey),
              globalValue: configStore.has(fullKey) ? configStore.get(fullKey) : undefined
            };
          },
          update: async (key, val) => {
            const fullKey = `${section}.${key}`;
            if (val === undefined) configStore.delete(fullKey);
            else configStore.set(fullKey, val);
          }
        })
      }
    };
  }
  return origRequire.apply(this, arguments);
};

const {
  SETTINGS_CATEGORIES,
  SETTING_META,
  TAB_DEFINITIONS,
  MATRIX_ROWS,
  PACKAGE_PROPERTIES,
  splitSettingKey,
  normalizeDefaultTab,
  resolveSettingsCategory,
  buildSettingsSnapshot,
  validateAndCoerceValue,
  updateSettingValue,
  resetSettingValue,
  getSettingsStyles,
  getSettingsHtml,
  getSettingsClientScript
} = require('../lib/settingsView');
const { BoardPanel } = require('../lib/boardPanel');

async function runTests() {
  console.log('Testing lib/settingsView.js & BoardPanel settings integration...');

  // 1. 100% coverage of all package.json properties
  const pkgKeys = Object.keys(PACKAGE_PROPERTIES);
  const metaKeys = Object.keys(SETTING_META);
  for (const k of pkgKeys) {
    assert(SETTING_META[k], `Missing SETTING_META entry for ${k}`);
  }
  for (const k of metaKeys) {
    assert(PACKAGE_PROPERTIES[k], `Stale SETTING_META entry ${k} not in package.json`);
  }
  assert.strictEqual(pkgKeys.length, 103, 'Expected 103 package.json properties');
  assert.strictEqual(SETTINGS_CATEGORIES.length, 8, 'Expected 8 settings categories');

  // 2. Matrix rows reference valid package properties
  for (const row of MATRIX_ROWS) {
    if (row.toastKey) assert(PACKAGE_PROPERTIES[row.toastKey], `Invalid toastKey ${row.toastKey}`);
    if (row.progressKey) assert(PACKAGE_PROPERTIES[row.progressKey], `Invalid progressKey ${row.progressKey}`);
    assert(PACKAGE_PROPERTIES[row.soundEnabledKey], `Invalid soundEnabledKey ${row.soundEnabledKey}`);
    assert(PACKAGE_PROPERTIES[row.soundKey], `Invalid soundKey ${row.soundKey}`);
    if (row.soundFailedKey) assert(PACKAGE_PROPERTIES[row.soundFailedKey], `Invalid soundFailedKey ${row.soundFailedKey}`);
    if (row.extraKey) assert(PACKAGE_PROPERTIES[row.extraKey], `Invalid extraKey ${row.extraKey}`);
  }
  console.log('✓ All 103 properties and sound matrix references verified');

  // 3. Normalization & category mapping
  assert.strictEqual(normalizeDefaultTab('sessions'), 'board');
  assert.strictEqual(normalizeDefaultTab(''), 'board');
  assert.strictEqual(normalizeDefaultTab('tasks'), 'tasks');
  assert.strictEqual(resolveSettingsCategory('board'), 'tabs');
  assert.strictEqual(resolveSettingsCategory('office'), 'tabs');
  assert.strictEqual(resolveSettingsCategory('deploys'), 'jenkins');
  assert.strictEqual(resolveSettingsCategory('releases'), 'jira');
  assert.strictEqual(resolveSettingsCategory('myIssues'), 'jira');
  assert.strictEqual(resolveSettingsCategory('tasks'), 'automation');
  assert.strictEqual(resolveSettingsCategory('audits'), 'automation');
  assert.strictEqual(resolveSettingsCategory('logs'), 'automation');
  assert.strictEqual(resolveSettingsCategory('sound'), 'notifications');
  assert.deepStrictEqual(splitSettingKey('sessionDashboard.autoRefresh'), { section: 'sessionDashboard', key: 'autoRefresh' });
  assert.deepStrictEqual(splitSettingKey('sessionDashboard.sound.taskCompleted.sound'), { section: 'sessionDashboard.sound.taskCompleted', key: 'sound' });
  console.log('✓ Normalization, splitSettingKey & category resolution verified');

  // 4. Validation & persistence
  assert.strictEqual(validateAndCoerceValue('sessionDashboard.board.columnCardLimit', '35'), 35);
  assert.throws(() => validateAndCoerceValue('sessionDashboard.board.columnCardLimit', 2), /mindestens 5/);
  assert.throws(() => validateAndCoerceValue('sessionDashboard.history.pageSize', 99), /Ungültiger Wert/);
  assert.throws(() => validateAndCoerceValue('sessionDashboard.jenkins.baseUrl', 'http://insecure.local'), /Format/);
  assert.strictEqual(validateAndCoerceValue('sessionDashboard.jenkins.baseUrl', ' https://jenkins.local '), 'https://jenkins.local');
  assert.deepStrictEqual(
    validateAndCoerceValue('sessionDashboard.projectNamePrefixes', [' de-e-hoi- ', '', 'app-']),
    ['de-e-hoi-', 'app-']
  );

  await updateSettingValue('sessionDashboard.audits.enabled', false);
  assert.strictEqual(configStore.get('sessionDashboard.audits.enabled'), false);
  await resetSettingValue('sessionDashboard.audits.enabled');
  assert.strictEqual(configStore.has('sessionDashboard.audits.enabled'), false);
  console.log('✓ Validation, updateSettingValue & resetSettingValue verified');

  // 5. Snapshot & tab prerequisite detection
  await updateSettingValue('sessionDashboard.jenkins.enabled', true);
  const snapSetup = await buildSettingsSnapshot({ secrets: { get: async () => '' } });
  const jenkinsTab = snapSetup.tabs.find((t) => t.id === 'jenkins');
  assert.strictEqual(jenkinsTab.enabled, true);
  assert.strictEqual(jenkinsTab.status, 'setup');
  assert.strictEqual(jenkinsTab.warning, 'Jenkins-URL fehlt');

  await updateSettingValue('sessionDashboard.jenkins.baseUrl', 'https://jenkins.example.com');
  await updateSettingValue('sessionDashboard.jenkins.user', 'bot');
  const snapReady = await buildSettingsSnapshot({ secrets: { get: async () => 'secret-token' } });
  const jenkinsTabReady = snapReady.tabs.find((t) => t.id === 'jenkins');
  assert.strictEqual(jenkinsTabReady.status, 'active');
  assert.strictEqual(snapReady.jenkinsTokenStored, true);
  assert.strictEqual(snapReady.tabs.length, TAB_DEFINITIONS.length);
  console.log('✓ Snapshot & tab setup warnings verified');

  // 6. BoardPanel integration & live update payload (including auditsEnabled & logsEnabled)
  const posted = [];
  const panel = new BoardPanel({
    isInitialLoaded: true,
    providerFilter: 'all',
    projectFilter: 'all',
    counts: () => ({ all: 0 }),
    sessions: [],
    quota: null,
    context: { secrets: { get: async () => '' }, globalState: { get: () => false } }
  });
  panel.panel = {
    visible: true,
    webview: { postMessage: (msg) => posted.push(msg) }
  };
  panel.update();
  const renderMsg = posted.find((m) => m.type === 'render');
  assert(renderMsg, 'BoardPanel.update() must post render message');
  assert.strictEqual(typeof renderMsg.auditsEnabled, 'boolean', 'render payload must include auditsEnabled');
  assert.strictEqual(typeof renderMsg.logsEnabled, 'boolean', 'render payload must include logsEnabled');
  assert.strictEqual(renderMsg.defaultTab, 'board', 'sessions defaultTab must normalize to board');

  // Verify config change methods do not throw (fixed this.render -> this.update)
  panel.onJenkinsConfigChanged();
  panel.onReleasesConfigChanged();
  panel.onMyIssuesConfigChanged();
  console.log('✓ BoardPanel live tab sync & config handlers verified');

  // 7. HTML & client script sandbox execution
  const html = panel.html();
  assert(html.includes('id="btn-tabs-popover"'), 'Tab popover button missing');
  assert(html.includes('id="tabs-popover"'), 'Tab popover missing');
  assert(html.includes('id="settings-view"'), 'Settings view container missing');
  assert(html.includes('id="settings-search-input"'), 'Settings search input missing');
  assert(getSettingsStyles().includes('.settings-view'), 'Settings styles missing');
  assert(getSettingsHtml().includes('id="settings-nav"'), 'Settings nav missing');

  const elements = new Map();
  const makeEl = (tag) => {
    const el = {
      tagName: tag.toUpperCase(),
      style: {},
      className: '',
      value: '',
      textContent: '',
      children: [],
      attributes: {},
      classList: {
        _set: new Set(),
        toggle(c, force) {
          if (force === undefined) {
            if (this._set.has(c)) this._set.delete(c); else this._set.add(c);
          } else if (force) this._set.add(c); else this._set.delete(c);
        },
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        contains(c) { return this._set.has(c); }
      },
      set innerHTML(v) { this._innerHTML = v; this.children = []; },
      get innerHTML() { return this._innerHTML || ''; },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k]; },
      append(...nodes) { this.children.push(...nodes); },
      addEventListener() {},
      contains() { return false; },
      querySelector() { return null; }
    };
    return el;
  };
  const doc = {
    activeElement: null,
    createElement: makeEl,
    createTextNode: (t) => ({ textContent: t }),
    addEventListener() {},
    getElementById: (id) => {
      if (!elements.has(id)) elements.set(id, makeEl('div'));
      return elements.get(id);
    }
  };
  const sandbox = {
    document: doc,
    vscode: { postMessage() {} },
    escapeHtml: (s) => String(s || ''),
    setViewMode: () => {},
    currentViewMode: 'board',
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(getSettingsClientScript(), sandbox);
  sandbox.settingsSnapshot = snapReady;
  sandbox.updateTabsPopoverUI(snapReady.tabs);
  assert.strictEqual(elements.get('tabs-popover-count').textContent, '5');
  for (const cat of SETTINGS_CATEGORIES) {
    sandbox.activeSettingsCategory = cat.id;
    sandbox.renderSettingsView();
  }
  console.log('✓ Settings client script rendered all 8 categories cleanly in sandbox');
  console.log('All settingsView checks passed successfully!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
