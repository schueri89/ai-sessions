'use strict';

const assert = require('assert');
const vm = require('vm');
const Module = require('module');

const origRequire = Module.prototype.require;
Module.prototype.require = function (id) {
  if (id === 'vscode') {
    return {
      Uri: { joinPath: () => ({}) },
      workspace: { getConfiguration: () => ({ get: () => '' }) },
      MarkdownString: class {
        constructor() { this.text = ''; }
        appendMarkdown(s) { this.text += s; }
        appendCodeblock(s) { this.text += s; }
      },
      TreeItem: class {},
      TreeItemCollapsibleState: { None: 0 },
      ThemeIcon: class {},
      ThemeColor: class {},
      EventEmitter: class { constructor() { this.event = () => {}; } fire() {} }
    };
  }
  return origRequire.apply(this, arguments);
};

const {
  CLAUDE_AUTOCOMPACT_LIMIT,
  resolveCompactLimit,
  resolveTokenLevel
} = require('../lib/format');
const { BoardPanel } = require('../lib/boardPanel');
const { getOfficeClientScript } = require('../lib/officeView');

console.log('Testing Claude 400k autocompact limit and token bar warning levels...');

// 1. resolveCompactLimit
assert.strictEqual(CLAUDE_AUTOCOMPACT_LIMIT, 400000);
assert.strictEqual(resolveCompactLimit('claude', 1000000), 400000, 'Claude 1M models use 400k autocompact limit');
assert.strictEqual(resolveCompactLimit('claude', 200000), null, 'Claude 200k models do not use 400k autocompact limit');
assert.strictEqual(resolveCompactLimit('antigravity', 1000000), null, 'Antigravity 1M keeps 1M scale');
assert.strictEqual(resolveCompactLimit('codex', 373000), null, 'Codex keeps its own maxContext');

// 2. resolveTokenLevel for Claude 1M (percentage stays against 1M, warning level scales against 400k)
const claudeLow = resolveTokenLevel({ context: 200000, maxContext: 1000000, percent: 20 }, 'claude');
assert.deepStrictEqual(claudeLow, { pct: 20, compactLimit: 400000, compactPct: 50, level: 'low' });

const claudeYellow = resolveTokenLevel({ context: 260000, maxContext: 1000000, percent: 26 }, 'claude');
assert.deepStrictEqual(claudeYellow, { pct: 26, compactLimit: 400000, compactPct: 65, level: 'medium' });

const claudeOrange = resolveTokenLevel({ context: 320000, maxContext: 1000000, percent: 32 }, 'claude');
assert.deepStrictEqual(claudeOrange, { pct: 32, compactLimit: 400000, compactPct: 80, level: 'orange' });

const claudeRed = resolveTokenLevel({ context: 367542, maxContext: 1000000, percent: 37 }, 'claude');
assert.deepStrictEqual(claudeRed, { pct: 37, compactLimit: 400000, compactPct: 92, level: 'high' });

// 3. Claude 200k and non-Claude 1M keep standard quota thresholds
const claude200k = resolveTokenLevel({ context: 150000, maxContext: 200000, percent: 75 }, 'claude', 75, 95);
assert.deepStrictEqual(claude200k, { pct: 75, compactLimit: null, compactPct: null, level: 'medium' });

const gemini37 = resolveTokenLevel({ context: 370000, maxContext: 1000000, percent: 37 }, 'antigravity', 75, 95);
assert.deepStrictEqual(gemini37, { pct: 37, compactLimit: null, compactPct: null, level: 'low' });

// 4. BoardPanel CSS & script checks
const boardHtml = new BoardPanel({}).html();
assert(boardHtml.includes('.token-fill.level-orange'), 'BoardPanel CSS must define .token-fill.level-orange');
assert(boardHtml.includes('.token-pct.level-orange'), 'BoardPanel CSS must define .token-pct.level-orange');
assert(boardHtml.includes('.token-compact-marker'), 'BoardPanel CSS must define .token-compact-marker');
assert(boardHtml.includes('Autocompact-Limit:'), 'BoardPanel tooltip must mention Autocompact-Limit');

// 5. OfficeView drawContextStack reacts to Claude 400k limit (orange at 320k, red at 360k+)
const drawOps = [];
const noop = () => {};
const makeEl = () => {
  const ctxObj = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: 'left',
    fillRect: (x, y, w, h) => drawOps.push({ op: 'rect', x, y, w, h, color: ctxObj.fillStyle }),
    strokeRect: noop, fillText: noop, beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop
  };
  return {
    style: {},
    classList: { contains: () => false, add: noop, remove: noop, toggle: noop },
    addEventListener: noop,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 796, height: 408 }),
    getContext: () => ctxObj,
    parentElement: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 796, height: 408 }) },
    innerHTML: '', value: 'all', width: 796, height: 408
  };
};
const els = new Map();
let nextRaf = null;
const sandbox = {
  vscode: { postMessage: noop },
  window: {},
  document: {
    hidden: false,
    body: { classList: { contains: () => false } },
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, makeEl());
      return els.get(id);
    },
    addEventListener: noop
  },
  getComputedStyle: () => ({ backgroundColor: 'rgb(30, 30, 30)', getPropertyValue: () => '' }),
  requestAnimationFrame: (cb) => { nextRaf = cb; return 1; },
  cancelAnimationFrame: () => { nextRaf = null; },
  Date, Intl, Math, Map, Set, Array, Number, String, Boolean
};
vm.runInNewContext(getOfficeClientScript({ isPopout: false }), sandbox);
const office = sandbox.window.__aiOffice;
office.setActive(true);
office.update({
  columns: [{
    state: 'busy',
    label: 'Arbeitet',
    sessions: [
      {
        sessionId: 'claude-orange',
        provider: 'claude',
        project: 'ai-sessions',
        title: 'Orange test',
        tokens: { context: 320000, maxContext: 1000000, percent: 32 },
        statusUpdatedAt: Date.now()
      },
      {
        sessionId: 'claude-red',
        provider: 'claude',
        project: 'ai-sessions',
        title: 'Red test',
        tokens: { context: 368000, maxContext: 1000000, percent: 37 },
        statusUpdatedAt: Date.now() - 1000
      }
    ]
  }]
});
if (nextRaf) nextRaf();
assert(drawOps.some((o) => o.op === 'rect' && o.color === '#F97316'), 'OfficeView stack must turn orange (#F97316) at 320k Claude tokens');
assert(drawOps.some((o) => o.op === 'rect' && o.color === '#EF4444'), 'OfficeView stack must turn red (#EF4444) at 368k Claude tokens');

console.log('✓ All Claude 400k autocompact limit tests passed.');
