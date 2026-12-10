'use strict';

const assert = require('assert');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { parseJsonlChatSession, applyCliEvent, newCliParseState, parseCliEvents, readJsonlSession } = require('../lib/providers/copilot');

console.log('Testing Copilot JSONL chat session parser (splice & retry handling)...');

// Test 1: Retry replaces index 0 instead of appending
const lines1 = [
  { kind: 0, v: { requests: [] } },
  { kind: 2, k: ['requests'], v: [{ requestId: 'a', message: { text: 'hi' }, response: [] }] },
  { kind: 1, k: ['requests', 0, 'modelState'], v: { value: 3, completedAt: 1 } },
  // Retry replaces index 0
  { kind: 2, k: ['requests'], i: 0, v: [{ requestId: 'b', message: { text: 'hi' }, modelState: { value: 0 }, response: [] }] },
  { kind: 2, k: ['requests', 0, 'response'], v: [{ value: 'p1' }, { value: 'p2' }, { value: 'p3' }] },
  // Response splice replaces from index 1
  { kind: 2, k: ['requests', 0, 'response'], i: 1, v: [{ value: 'p2b' }] },
  { kind: 1, k: ['requests', 0, 'modelState'], v: { value: 1, completedAt: 2 } }
].map((o) => JSON.stringify(o));

const res1 = parseJsonlChatSession(lines1);
assert(res1.sessionObj, 'sessionObj must exist');
assert.strictEqual(res1.sessionObj.requests.length, 1, 'retry must replace, not append');
assert.strictEqual(res1.sessionObj.requests[0].requestId, 'b');
assert.deepStrictEqual(res1.sessionObj.requests[0].modelState, { value: 1, completedAt: 2 });
assert.deepStrictEqual(res1.sessionObj.requests[0].response.map((r) => r.value), ['p1', 'p2b']);

// Test 2: Standard append without i
const lines2 = [
  { kind: 0, v: { requests: [] } },
  { kind: 2, k: ['requests'], v: [{ requestId: 'r1', message: { text: 'first' } }] },
  { kind: 2, k: ['requests'], v: [{ requestId: 'r2', message: { text: 'second' } }] }
].map((o) => JSON.stringify(o));

const res2 = parseJsonlChatSession(lines2);
assert.strictEqual(res2.sessionObj.requests.length, 2);
assert.strictEqual(res2.sessionObj.requests[0].requestId, 'r1');
assert.strictEqual(res2.sessionObj.requests[1].requestId, 'r2');

// Test 3: Multiple turns with retry on turn 2
const lines3 = [
  { kind: 0, v: { requests: [] } },
  { kind: 2, k: ['requests'], v: [{ requestId: 'r1', message: { text: 'first' }, modelState: { value: 1, completedAt: 10 } }] },
  { kind: 2, k: ['requests'], v: [{ requestId: 'r2_old', message: { text: 'second' }, modelState: { value: 3, completedAt: 20 } }] },
  // Retry replaces index 1
  { kind: 2, k: ['requests'], i: 1, v: [{ requestId: 'r2_new', message: { text: 'second retry' }, modelState: { value: 0 } }] },
  { kind: 1, k: ['requests', 1, 'modelState'], v: { value: 1, completedAt: 30 } }
].map((o) => JSON.stringify(o));

const res3 = parseJsonlChatSession(lines3);
assert.strictEqual(res3.sessionObj.requests.length, 2);
assert.strictEqual(res3.sessionObj.requests[0].requestId, 'r1');
assert.strictEqual(res3.sessionObj.requests[1].requestId, 'r2_new');
assert.strictEqual(res3.sessionObj.requests[1].modelState.value, 1);
assert.strictEqual(res3.sessionObj.requests[1].modelState.completedAt, 30);

console.log('✓ All Copilot JSONL splice parser tests passed successfully.');

// Test 4: Copilot CLI (agent host) events.jsonl state machine
console.log('Testing Copilot CLI events parser...');
const cli = newCliParseState();
const feed = (type, data = {}) => applyCliEvent(cli, { type, data, timestamp: '2026-11-16T10:00:00.000Z' });
feed('session.start', { startTime: '2026-11-16T09:00:00.000Z', selectedModel: 'claude-opus-5.5', context: { cwd: '\\\\?\\UNC\\SRV\\share\\app' } });
assert.strictEqual(cli.contextCwd, '\\\\SRV\\share\\app', 'UNC long path prefix must be stripped');
feed('user.message', { content: 'Fix\r\nthe bug' });
assert.strictEqual(cli.lastPrompt, 'Fix the bug');
assert.strictEqual(cli.running, true);
feed('assistant.turn_start');
feed('assistant.message', { toolRequests: [{ name: 'powershell' }] });
feed('permission.requested', { requestId: 'p1', permissionRequest: { kind: 'shell' } });
assert.strictEqual(cli.pending.size, 1, 'open permission request must be pending');
feed('permission.completed', { requestId: 'p1' });
assert.strictEqual(cli.pending.size, 0);
feed('tool.execution_start', { toolCallId: 't1', toolName: 'ask_user', arguments: { message: '?' } });
assert.deepStrictEqual(Array.from(cli.pending.values()), ['user_input.requested'], 'open ask_user question must be pending');
feed('tool.execution_complete', { toolCallId: 't1', success: true });
assert.strictEqual(cli.pending.size, 0, 'answered ask_user question must no longer be pending');
feed('tool.execution_start', { toolCallId: 't2', toolName: 'powershell' });
assert.strictEqual(cli.pending.size, 0, 'regular tool executions are not pending input');
feed('assistant.turn_end');
assert.strictEqual(cli.running, true, 'turn with tool calls must keep the session running');
feed('assistant.turn_start');
feed('assistant.message', { content: 'Done', toolRequests: [] });
feed('assistant.turn_end');
assert.strictEqual(cli.running, false, 'final answer without tool calls must end the request');
feed('user.message', { content: 'next' });
feed('session.usage_record', { usage: { model: 'claude-opus-5.5', inputTokens: 900, outputTokens: 100, maxPromptTokens: 10000 } });
assert.deepStrictEqual(cli.tokens, { context: 1000, maxContext: 10000, percent: 10, model: 'claude-opus-5.5' });
feed('abort', { reason: 'user_initiated' });
assert.strictEqual(cli.running, false, 'abort must end the request');
console.log('✓ Copilot CLI events parser tests passed successfully.');

(async () => {
  // Test 5: Cold start seeds at the last prompt and matches a full parse
  console.log('Testing Copilot CLI cold-start seeding...');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aisx-copilot-'));
  const evFile = path.join(tmpDir, 'events.jsonl');
  const ev = (type, data) => JSON.stringify({ type, data, timestamp: '2026-11-24T10:00:00.000Z' }) + '\n';
  const padding = ev('tool.execution_complete', { output: 'x'.repeat(300 * 1024) });
  fs.writeFileSync(evFile, [
    ev('session.start', { startTime: '2026-11-24T09:00:00.000Z', selectedModel: 'claude-opus-5.5', context: { cwd: 'C:\\repo' } }),
    ev('user.message', { content: 'first' }),
    ev('session.usage_record', { usage: { model: 'claude-opus-5.5', inputTokens: 10, outputTokens: 1, maxPromptTokens: 100 } }),
    padding,
    ev('assistant.message', { content: 'ok', toolRequests: [] }),
    ev('assistant.turn_end'),
    ev('session.model_change', { newModel: 'claude-sonnet-5.5' }),
    ev('user.message', { content: 'second' }),
    ev('permission.requested', { requestId: 'r1' }),
    padding
  ].join(''));
  const seeded = await parseCliEvents(evFile, fs.statSync(evFile).size);
  assert(seeded.offset > 300 * 1024, 'cold start must skip everything before the last prompt');
  assert.strictEqual(seeded.startedAt, Date.parse('2026-11-24T09:00:00.000Z'), 'start time comes from session.start');
  assert.strictEqual(seeded.contextCwd, 'C:\\repo');
  assert.strictEqual(seeded.model, 'claude-sonnet-5.5', 'model switch before the last prompt must be applied');
  assert.strictEqual(seeded.lastPrompt, 'second');
  assert.strictEqual(seeded.running, true);
  assert.strictEqual(seeded.pending.size, 1, 'open permission after the last prompt must be pending');
  fs.appendFileSync(evFile, ev('permission.completed', { requestId: 'r1' }) + ev('assistant.message', { content: 'done', toolRequests: [] }) + ev('assistant.turn_end'));
  const appended = await parseCliEvents(evFile, fs.statSync(evFile).size);
  assert.strictEqual(appended.pending.size, 0, 'appended events are parsed incrementally');
  assert.strictEqual(appended.running, false);
  console.log('✓ Copilot CLI cold-start seeding tests passed successfully.');

  // Test 6: Empty chat files are cached and not re-read while unchanged
  console.log('Testing Copilot empty-chat cache...');
  const emptyChat = path.join(tmpDir, 'empty.jsonl');
  fs.writeFileSync(emptyChat, JSON.stringify({ kind: 0, v: { requests: [] } }) + '\n');
  const realReadFile = fsp.readFile;
  let reads = 0;
  fsp.readFile = async (...args) => { if (args[0] === emptyChat) reads++; return realReadFile.apply(fsp, args); };
  try {
    assert.strictEqual(await readJsonlSession(emptyChat, 'empty', ''), null);
    assert.strictEqual(await readJsonlSession(emptyChat, 'empty', ''), null);
    assert.strictEqual(reads, 1, 'unchanged empty chat must not be read again');
    fs.appendFileSync(emptyChat, JSON.stringify({ kind: 2, k: ['requests'], v: [{ requestId: 'q', message: { text: 'hello' } }] }) + '\n');
    const grown = await readJsonlSession(emptyChat, 'empty', '');
    assert.strictEqual(reads, 2, 'changed chat must be read again');
    assert(grown && grown.lastPrompt === 'hello', 'chat with a prompt must appear after it changed');
  } finally {
    fsp.readFile = realReadFile;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  console.log('✓ Copilot empty-chat cache tests passed successfully.');

  // Test 7: Parsed chats are persisted, so a fresh start does not re-read unchanged chat files
  console.log('Testing Copilot persistent chat cache...');
  const cacheRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aisx-chatcache-'));
  const csDir = path.join(cacheRoot, 'Code', 'User', 'workspaceStorage', 'h1', 'chatSessions');
  fs.mkdirSync(csDir, { recursive: true });
  const chatFile = path.join(csDir, 'c1.jsonl');
  const cacheFile = path.join(cacheRoot, 'cache.json');
  fs.writeFileSync(chatFile, [
    { kind: 0, v: { requests: [] } },
    { kind: 2, k: ['requests'], v: [{ requestId: 'r1', message: { text: 'persist me' }, modelState: { value: 1, completedAt: 1 } }] }
  ].map((o) => JSON.stringify(o)).join('\n') + '\n');
  const envBackup = { APPDATA: process.env.APPDATA, USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME };
  process.env.APPDATA = cacheRoot;
  process.env.USERPROFILE = cacheRoot;
  process.env.HOME = cacheRoot;
  const providerPath = require.resolve('../lib/providers/copilot');
  const freshProvider = () => {
    delete require.cache[providerPath];
    const p = require(providerPath);
    p.setChatCacheFile(cacheFile);
    return p;
  };
  let chatReads = 0;
  fsp.readFile = async (...args) => { if (args[0] === chatFile) chatReads++; return realReadFile.apply(fsp, args); };
  try {
    const first = await freshProvider().readSessions({});
    assert.strictEqual(first.length, 1);
    assert.strictEqual(chatReads, 1);
    assert(fs.existsSync(cacheFile), 'cache file must be written');

    const restarted = freshProvider();
    const second = await restarted.readSessions({});
    assert.strictEqual(chatReads, 1, 'unchanged chat must come from the persisted cache after a restart');
    assert.strictEqual(second[0].lastPrompt, 'persist me');

    fs.appendFileSync(chatFile, JSON.stringify({ kind: 2, k: ['requests'], v: [{ requestId: 'r2', message: { text: 'changed' } }] }) + '\n');
    const third = await restarted.readSessions({});
    assert.strictEqual(chatReads, 2, 'changed chat must be read again');
    assert.strictEqual(third[0].lastPrompt, 'changed');

    fs.rmSync(chatFile);
    await restarted.readSessions({});
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(cacheFile, 'utf8')).entries, {}, 'deleted chats must be dropped from the cache');
    console.log('✓ Copilot persistent chat cache tests passed successfully.');
  } finally {
    fsp.readFile = realReadFile;
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(cacheRoot, { recursive: true, force: true });
  }

  // Test 8: Analytics include Copilot CLI / agent-host sessions from ~/.copilot/session-state
  console.log('Testing Copilot CLI analytics...');
  const cliRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aisx-clianalytics-'));
  const sessDir = path.join(cliRoot, '.copilot', 'session-state', 'cli-1');
  fs.mkdirSync(sessDir, { recursive: true });
  fs.writeFileSync(path.join(sessDir, 'workspace.yaml'), 'id: cli-1\ncwd: C:\\work\\demo\nname: Demo\n');
  const eventsFile = path.join(sessDir, 'events.jsonl');
  const iso = (offsetMs) => new Date(Date.now() - offsetMs).toISOString();
  const usage = (ts, id, reasoning) => ({
    type: 'session.usage_record', timestamp: ts,
    data: { usage: { accounting: { usageId: id }, model: 'claude-opus-5.5', inputTokens: 1000, cacheReadTokens: 700, cacheWriteTokens: 200, outputTokens: 50, reasoningTokens: reasoning } }
  });
  fs.writeFileSync(eventsFile, [
    { type: 'session.start', timestamp: iso(60000), data: { selectedModel: 'claude-opus-5.5', context: { cwd: 'C:\\work\\demo' } } },
    { type: 'user.message', timestamp: iso(59000), data: { content: 'do it' } },
    usage(iso(58000), 'u1', 10),
    { type: 'tool.execution_start', timestamp: iso(57000), data: { toolName: 'powershell', toolCallId: 't1' } },
    { type: 'permission.requested', timestamp: iso(57000), data: { requestId: 'p1', permissionRequest: { kind: 'shell', toolCallId: 't1', fullCommandText: 'git status' } } },
    { type: 'permission.completed', timestamp: iso(56000), data: { requestId: 'p1', result: { kind: 'approved' }, decisionSource: 'human_response' } }
  ].map((o) => JSON.stringify(o)).join('\n') + '\n');
  const cliEnvBackup = { APPDATA: process.env.APPDATA, USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME };
  process.env.APPDATA = cliRoot;
  process.env.USERPROFILE = cliRoot;
  process.env.HOME = cliRoot;
  const analyticsPath = require.resolve('../lib/analytics');
  delete require.cache[analyticsPath];
  const realNow = Date.now;
  try {
    const analytics = require(analyticsPath);
    const today = analytics.getAllAnalytics().copilot.today;
    assert.strictEqual(today.summary.turnsCount, 1);
    assert.strictEqual(today.summary.inputTokens, 100, 'cached tokens must be split off the input');
    assert.strictEqual(today.summary.cacheReadTokens, 700);
    assert.strictEqual(today.summary.cacheWriteTokens, 200);
    assert.strictEqual(today.summary.outputTokens, 50);
    assert(today.summary.estimatedCost > 0);
    assert.strictEqual(today.tools.totalCalls, 1);
    assert.strictEqual(today.approvals.manual, 1);

    // Appended events are picked up incrementally once the bundle cache has expired.
    fs.appendFileSync(eventsFile, JSON.stringify(usage(iso(1000), 'u2', 0)) + '\n');
    Date.now = () => realNow() + 60000;
    assert.strictEqual(analytics.getAllAnalytics().copilot.today.summary.turnsCount, 2);
    console.log('✓ Copilot CLI analytics tests passed successfully.');
  } finally {
    Date.now = realNow;
    delete require.cache[analyticsPath];
    for (const [k, v] of Object.entries(cliEnvBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(cliRoot, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});