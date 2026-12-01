'use strict';

const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const { resolveProject } = require('../project');
const { resolveMaxContext, shouldSkipColdStat, mapWithConcurrency } = require('../format');

let DatabaseSync = null;
try {
  DatabaseSync = require('node:sqlite').DatabaseSync;
} catch {
  DatabaseSync = null;
}

const sessionFileCache = new Map();
const workspacePathCache = new Map();

// chatSessions files total hundreds of MB; the parsed summaries are persisted so a cold start only re-reads changed chats.
const CHAT_CACHE_VERSION = 1;
let chatCacheFile = '';
let chatCacheLoaded = false;
let chatCacheLoadPromise = null;
let chatCacheDirty = false;
let chatCachePersistedCount = 0;
let chatCacheSaveChain = Promise.resolve();
let chatCacheSaveSeq = 0;

function setChatCacheFile(file) {
  chatCacheFile = file;
  chatCacheLoaded = false;
  chatCacheLoadPromise = null;
}

async function loadChatCache(detectionMode) {
  if (chatCacheLoaded) return;
  if (chatCacheLoadPromise) return chatCacheLoadPromise;
  chatCacheLoadPromise = (async () => {
    chatCacheLoaded = true;
    if (!chatCacheFile) return;
    let raw;
    try {
      raw = await fsp.readFile(chatCacheFile, 'utf8');
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        console.error('[session-dashboard] Copilot chat cache unreadable, rebuilding:', err);
      }
      return;
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      console.error('[session-dashboard] Copilot chat cache unreadable, rebuilding:', err);
      return;
    }
    if (!data || data.version !== CHAT_CACHE_VERSION || !data.entries) return;
    for (const [filePath, entry] of Object.entries(data.entries)) {
      if (sessionFileCache.has(filePath)) continue;
      const s = entry.session;
      // Project mapping depends on the current workspace and settings, not on the chat file.
      if (s) s.project = resolveProject({ cwd: s.cwd, title: s.title, lastPrompt: s.lastPrompt, detectionMode });
      sessionFileCache.set(filePath, { ...entry, checkedAt: 0 });
    }
    chatCachePersistedCount = Object.keys(data.entries).length;
  })();
  try {
    await chatCacheLoadPromise;
  } finally {
    chatCacheLoadPromise = null;
  }
}

function saveChatCache(seenFiles) {
  if (!chatCacheFile) return Promise.resolve();
  if (!chatCacheDirty && seenFiles.size === chatCachePersistedCount) return Promise.resolve();
  const entries = {};
  for (const filePath of seenFiles) {
    const entry = sessionFileCache.get(filePath);
    if (entry) entries[filePath] = entry;
  }
  const targetFile = chatCacheFile;
  const payload = JSON.stringify({ version: CHAT_CACHE_VERSION, entries });
  const entryCount = Object.keys(entries).length;
  chatCacheDirty = false;
  chatCachePersistedCount = entryCount;
  // Several VS Code windows share the file: serialize writes in-process and rename atomically via a temp file.
  chatCacheSaveChain = chatCacheSaveChain.then(async () => {
    const tmp = `${targetFile}.${process.pid}.${++chatCacheSaveSeq}.tmp`;
    try {
      await fsp.mkdir(path.dirname(targetFile), { recursive: true });
      await fsp.writeFile(tmp, payload);
      await fsp.rename(tmp, targetFile);
    } catch (err) {
      try { await fsp.unlink(tmp); } catch {}
      console.error('[session-dashboard] Copilot chat cache not saved:', err);
    }
  });
  return chatCacheSaveChain;
}
let cachedDb = null;
let lastDbMtime = 0;

const BUSY_MAX_AGE_MS = 30 * 60 * 1000;
const WAITING_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function applyFreshness(session) {
  if (!session) return session;
  const age = Date.now() - (session.lastActivityAt || 0);

  if (session.liveState === 'needsInput' && age <= WAITING_MAX_AGE_MS) {
    return {
      ...session,
      state: 'waiting',
      rawStatus: 'waiting',
      waitingFor: session.waitingLabel || 'Rückfrage',
      activity: ''
    };
  }

  if (session.liveState === 'busy' && age <= BUSY_MAX_AGE_MS) {
    return {
      ...session,
      state: 'busy',
      rawStatus: 'busy',
      waitingFor: '',
      activity: 'Arbeitet…'
    };
  }

  if (session.hasPendingEdits) {
    return {
      ...session,
      state: 'waiting',
      rawStatus: 'waiting',
      waitingFor: 'Review/Freigabe',
      activity: ''
    };
  }

  return {
    ...session,
    state: 'idle',
    rawStatus: 'idle',
    waitingFor: '',
    activity: ''
  };
}

function codeUserDataDir() {
  if (process.platform === 'win32') {
    return process.env.APPDATA ? path.join(process.env.APPDATA, 'Code', 'User') : path.join(os.homedir(), 'AppData', 'Roaming', 'Code', 'User');
  } else if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Code', 'User');
  } else {
    return path.join(os.homedir(), '.config', 'Code', 'User');
  }
}

function copilotDir() {
  return path.join(codeUserDataDir(), 'globalStorage', 'github.copilot-chat');
}

function dbPath() {
  return path.join(copilotDir(), 'session-store.db');
}

function workspaceStorageDir() {
  return path.join(codeUserDataDir(), 'workspaceStorage');
}

// Session type "Copilot" in the VS Code chat picker runs the Copilot CLI agent host; it stores sessions here, not in workspaceStorage.
const CLI_SESSION_TYPE = 'agent-host-copilotcli';

function cliDir() {
  return path.join(os.homedir(), '.copilot');
}

function cliSessionStateDir() {
  return path.join(cliDir(), 'session-state');
}

function cliDbPath() {
  return path.join(cliDir(), 'session-store.db');
}

function agentHostDbPath() {
  return path.join(codeUserDataDir(), 'globalStorage', 'agent-host.db');
}

// The CLI session id is only the SDK backing; VS Code advertises the owning agent-host session (e.g. copilotcli:/<other-id>).
function resolveAgentHostSessionUri(sdkSessionId) {
  const db = new DatabaseSync(agentHostDbPath(), { readOnly: true });
  try {
    const row = db.prepare(
      "SELECT owner_session_uri FROM chats_v2 WHERE json_extract(provider_data, '$.sdkSessionId') = ? AND tombstoned = 0 ORDER BY ownership_revision DESC LIMIT 1"
    ).get(sdkSessionId);
    return row ? row.owner_session_uri : '';
  } finally {
    db.close();
  }
}

async function mtimeOf(file) {
  try {
    return (await fsp.stat(file)).mtimeMs;
  } catch {
    return 0;
  }
}

let agentHostTitles = null;
let agentHostTitlesMtime = 0;

// VS Code keeps the chat title shown in its session list (generated or renamed) in the agent-host chat metadata, keyed by the CLI session id.
async function readAgentHostTitles() {
  const file = agentHostDbPath();
  const [baseMtime, walMtime] = await Promise.all([mtimeOf(file), mtimeOf(file + '-wal')]);
  if (!baseMtime) return new Map();
  const mtime = Math.max(baseMtime, walMtime);
  if (agentHostTitles && mtime === agentHostTitlesMtime) return agentHostTitles;
  const titles = new Map();
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare(
      "SELECT json_extract(provider_data, '$.sdkSessionId') AS sdkSessionId, json_extract(metadata, '$.data.summary') AS title FROM chats_v2 WHERE tombstoned = 0 ORDER BY ownership_revision"
    ).all();
    for (const r of rows) {
      const title = cleanPrompt(r.title);
      if (r.sdkSessionId && title) titles.set(r.sdkSessionId, title);
    }
  } finally {
    db.close();
  }
  agentHostTitles = titles;
  agentHostTitlesMtime = mtime;
  return titles;
}

function decodeWorkspaceUri(uri) {
  if (!uri) return '';
  try {
    let p = uri.replace(/^file:\/\/\/?/, '');
    p = decodeURIComponent(p);
    return path.normalize(p);
  } catch {
    return uri;
  }
}

function cleanPrompt(text) {
  if (!text) return '';
  return text.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

async function getDb() {
  if (!DatabaseSync) return null;
  const file = dbPath();
  const mtime = await mtimeOf(file);
  if (!mtime) return null;
  try {
    if (!cachedDb || mtime !== lastDbMtime) {
      if (cachedDb) {
        try { cachedDb.close(); } catch {}
      }
      cachedDb = new DatabaseSync(file, { readOnly: true });
      lastDbMtime = mtime;
    }
    return cachedDb;
  } catch {
    return null;
  }
}

async function getWorkspacePath(hash, wsFolder) {
  if (workspacePathCache.has(hash)) {
    return workspacePathCache.get(hash);
  }
  const wsFile = path.join(wsFolder, 'workspace.json');
  let wsPath = '';
  try {
    const json = JSON.parse(await fsp.readFile(wsFile, 'utf8'));
    wsPath = decodeWorkspaceUri(json.folder || json.workspace || '');
  } catch {}
  workspacePathCache.set(hash, wsPath);
  return wsPath;
}
function parseJsonlChatSession(lines) {
  let sessionObj = null;
  let customTitle = '';
  for (const line of lines) {
    try {
      const p = JSON.parse(line);
      if (p.kind === 0 && p.v) {
        sessionObj = p.v;
      } else if (p.kind === 1 && p.k) {
        if (p.k.length === 1 && p.k[0] === 'customTitle') {
          customTitle = p.v;
        } else if (p.k[0] === 'requests' && typeof p.k[1] === 'number' && sessionObj?.requests?.[p.k[1]]) {
          const req = sessionObj.requests[p.k[1]];
          if (p.k.length === 3) {
            req[p.k[2]] = p.v;
          }
        }
      } else if (p.kind === 2 && p.k) {
        // Splice semantics: if p.i is set, items from index i on are replaced (e.g. resent request or streamed response chunk).
        const splice = (arr) => {
          const base = (typeof p.i === 'number' && p.i >= 0) ? arr.slice(0, p.i) : arr;
          return p.v !== undefined ? base.concat(p.v) : base;
        };
        if (p.k.length === 1 && p.k[0] === 'requests' && sessionObj) {
          sessionObj.requests = splice(sessionObj.requests || []);
        } else if (p.k[0] === 'requests' && typeof p.k[1] === 'number' && p.k[2] === 'response' && sessionObj?.requests?.[p.k[1]]) {
          const req = sessionObj.requests[p.k[1]];
          req.response = splice(req.response || []);
        }
      }
    } catch {}
  }
  return { sessionObj, customTitle };
}

async function readJsonlSession(filePath, sessionId, wsPath, options = {}) {
  try {
    const now = typeof options.now === 'number' ? options.now : Date.now();
    const cached = sessionFileCache.get(filePath);
    if (shouldSkipColdStat(cached, now, options)) {
      return applyFreshness(cached.session);
    }
    const st = await fsp.stat(filePath);
    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
      cached.checkedAt = now;
      return applyFreshness(cached.session);
    }
    // Empty chats are cached too: opening the file is the expensive part, not its size.
    const skip = () => {
      sessionFileCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, checkedAt: now, session: null });
      chatCacheDirty = true;
      return null;
    };

    const content = await fsp.readFile(filePath, 'utf8');
    const lines = content.split('\n').filter(Boolean);
    if (lines.length === 0) return skip();

    const { sessionObj, customTitle } = parseJsonlChatSession(lines);
    if (!sessionObj) return skip();

    const requests = sessionObj.requests || [];
    const isPending = (sessionObj.pendingRequests && sessionObj.pendingRequests.length > 0);

    // Filter empty sessions (e.g. simply switched to Copilot chat pane without interaction)
    if (requests.length === 0 && !isPending) {
      return skip();
    }

    let lastPrompt = '';
    for (let i = requests.length - 1; i >= 0; i--) {
      const t = requests[i]?.message?.text;
      if (t && cleanPrompt(t)) {
        lastPrompt = cleanPrompt(t);
        break;
      }
    }

    // If there is no prompt, no custom title, and no pending work, skip empty session
    if (!lastPrompt && !customTitle && !sessionObj.customTitle && !isPending) {
      return skip();
    }

    const lastReq = requests.length > 0 ? requests[requests.length - 1] : null;
    const title = customTitle || sessionObj.customTitle || (lastPrompt ? lastPrompt.slice(0, 50) : 'Copilot Chat');
    const cwd = wsPath || '';
    const project = resolveProject({ cwd, title, lastPrompt, detectionMode: options.detectionMode || 'auto' });

    // Determine potential live state:
    // modelState.value: 0=pending, 1=completed, 2=cancelled, 3=failed, 4=needsInput
    const isNeedsInput = Boolean(
      lastReq &&
      lastReq.modelState &&
      lastReq.modelState.value === 4 &&
      lastReq.modelState.completedAt === undefined
    );

    const isRunning = !isNeedsInput && Boolean(
      isPending || (lastReq && lastReq.modelState && lastReq.modelState.completedAt === undefined)
    );

    let liveState = '';
    if (isNeedsInput) {
      liveState = 'needsInput';
    } else if (isRunning) {
      liveState = 'busy';
    }

    const hasPendingEdits = sessionObj.hasPendingEdits === true;

    const startedAt = sessionObj.creationDate || st.birthtimeMs || st.mtimeMs;
    const statusUpdatedAt = lastReq?.modelState?.completedAt || st.mtimeMs;

    // Tokens & Model if available from last request metadata
    let tokens = null;
    let model = 'copilot';
    for (let i = requests.length - 1; i >= 0; i--) {
      const req = requests[i];
      const meta = req.result?.metadata;
      if (!model || model === 'copilot') {
        if (meta?.resolvedModel) model = meta.resolvedModel;
        else if (req.modelId) model = req.modelId;
      }
      if (!tokens && (meta?.promptTokens !== undefined || meta?.outputTokens !== undefined)) {
        const promptTok = Number(meta.promptTokens) || 0;
        const outTok = Number(meta.outputTokens) || 0;
        const total = promptTok + outTok;
        const maxCtx = resolveMaxContext(model);
        tokens = {
          context: total,
          maxContext: maxCtx,
          percent: maxCtx > 0 ? Math.round((total / maxCtx) * 100) : 0
        };
      }
      if (tokens && model !== 'copilot') break;
    }

    const session = {
      provider: 'copilot',
      sessionId,
      pid: 0,
      cwd,
      project,
      registryName: sessionObj.responderUsername || 'GitHub Copilot',
      rawStatus: 'idle',
      waitingFor: '',
      state: 'idle',
      startedAt,
      statusUpdatedAt,
      title,
      lastPrompt,
      activity: '',
      workspaces: cwd ? [cwd] : [],
      rateLimit: null,
      tokens,
      filePath,
      liveState,
      lastActivityAt: st.mtimeMs,
      hasPendingEdits
    };

    sessionFileCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, checkedAt: now, session });
    chatCacheDirty = true;
    return applyFreshness(session);
  } catch {
    return null;
  }
}

const cliParseCache = new Map();
const CLI_HEAD_BYTES = 64 * 1024;
const CLI_SCAN_CHUNK = 256 * 1024;
const CLI_USER_MESSAGE = Buffer.from('\n{"type":"user.message"');
const CLI_MODEL_EVENTS = [Buffer.from('\n{"type":"session.model_change"'), Buffer.from('\n{"type":"session.resume"')];

function newCliParseState() {
  return {
    offset: 0,
    startedAt: 0,
    lastEventAt: 0,
    contextCwd: '',
    lastPrompt: '',
    model: '',
    tokens: null,
    running: false,
    finalAnswer: false,
    pending: new Map()
  };
}

function normalizeCliCwd(cwd) {
  if (!cwd) return '';
  return cwd.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '');
}

function applyCliEvent(state, e) {
  const data = e.data || {};
  const ts = e.timestamp ? Date.parse(e.timestamp) : 0;
  if (ts) state.lastEventAt = ts;

  switch (e.type) {
    case 'session.start':
      state.startedAt = Date.parse(data.startTime) || ts;
      state.model = data.selectedModel || state.model;
      state.contextCwd = normalizeCliCwd(data.context?.cwd);
      return;
    case 'session.resume':
      state.model = data.selectedModel || state.model;
      return;
    case 'session.model_change':
      state.model = data.newModel || state.model;
      return;
    case 'user.message': {
      const prompt = cleanPrompt(data.content);
      if (prompt) state.lastPrompt = prompt;
      state.running = true;
      state.finalAnswer = false;
      state.pending.clear();
      return;
    }
    case 'assistant.turn_start':
      state.running = true;
      state.finalAnswer = false;
      return;
    case 'assistant.message':
      state.finalAnswer = !(Array.isArray(data.toolRequests) && data.toolRequests.length > 0);
      return;
    case 'assistant.turn_end':
      if (state.finalAnswer) state.running = false;
      return;
    case 'session.task_complete':
    case 'abort':
    case 'session.shutdown':
      state.running = false;
      state.pending.clear();
      return;
    case 'session.usage_record': {
      const u = data.usage || {};
      const total = (Number(u.inputTokens) || 0) + (Number(u.outputTokens) || 0);
      const model = u.model || state.model;
      const maxCtx = Number(u.maxPromptTokens) || resolveMaxContext(model);
      state.tokens = { context: total, maxContext: maxCtx, percent: maxCtx > 0 ? Math.round((total / maxCtx) * 100) : 0, model };
      return;
    }
    // ask_user writes no *.requested event; the question stays open until its tool execution completes.
    case 'tool.execution_start':
      if (data.toolName === 'ask_user' && data.toolCallId) state.pending.set(data.toolCallId, 'user_input.requested');
      return;
    case 'tool.execution_complete':
      if (data.toolCallId) state.pending.delete(data.toolCallId);
      return;
    default:
      // permission.requested, external_tool.requested, … stay open until the matching *.completed arrives.
      if (data.requestId && e.type.endsWith('.requested')) state.pending.set(data.requestId, e.type);
      else if (data.requestId && e.type.endsWith('.completed')) state.pending.delete(data.requestId);
  }
}

// First line = session.start (start time, model, cwd); the turn state only depends on events since the last prompt.
async function seedCliState(handle, size) {
  const state = newCliParseState();
  const head = Buffer.alloc(Math.min(size, CLI_HEAD_BYTES));
  const { bytesRead: headRead } = await handle.read(head, 0, head.length, 0);
  const headSlice = headRead < head.length ? head.subarray(0, headRead) : head;
  const nl = headSlice.indexOf(0x0a);
  if (nl > 0) {
    try {
      const first = JSON.parse(headSlice.toString('utf8', 0, nl));
      if (first.type === 'session.start') applyCliEvent(state, first);
    } catch {}
  }
  // Scan backwards; chunks overlap by the marker length so a marker on a chunk border is still found.
  let pos = size;
  while (pos > 0) {
    const start = Math.max(0, pos - CLI_SCAN_CHUNK);
    const buf = Buffer.alloc(Math.min(size, pos + CLI_USER_MESSAGE.length) - start);
    const { bytesRead } = await handle.read(buf, 0, buf.length, start);
    const chunk = bytesRead < buf.length ? buf.subarray(0, bytesRead) : buf;
    const idx = chunk.lastIndexOf(CLI_USER_MESSAGE);
    if (idx >= 0) {
      // A model switch is logged right before the prompt it applies to.
      const modelIdx = Math.max(...CLI_MODEL_EVENTS.map((m) => chunk.lastIndexOf(m, idx)));
      if (modelIdx >= 0) {
        const lineEnd = chunk.indexOf(0x0a, modelIdx + 1);
        try { applyCliEvent(state, JSON.parse(chunk.toString('utf8', modelIdx + 1, lineEnd))); } catch {}
      }
      state.offset = start + idx + 1;
      return state;
    }
    pos = start;
  }
  return state;
}

// events.jsonl grows to tens of MB and is append-only, so only the bytes since the last read are parsed.
async function parseCliEvents(filePath, size) {
  let state = cliParseCache.get(filePath);
  if (!state || size < state.offset) {
    const handle = await fsp.open(filePath, 'r');
    try {
      state = await seedCliState(handle, size);
    } finally {
      await handle.close();
    }
  }
  if (size > state.offset) {
    const handle = await fsp.open(filePath, 'r');
    let buf;
    try {
      const raw = Buffer.alloc(size - state.offset);
      const { bytesRead } = await handle.read(raw, 0, raw.length, state.offset);
      buf = bytesRead < raw.length ? raw.subarray(0, bytesRead) : raw;
    } finally {
      await handle.close();
    }
    const end = buf.lastIndexOf(0x0a);
    if (end >= 0) {
      for (const line of buf.subarray(0, end).toString('utf8').split('\n')) {
        if (!line.trim()) continue;
        let e;
        try { e = JSON.parse(line); } catch { continue; }
        applyCliEvent(state, e);
      }
      state.offset += end + 1;
    }
  }
  cliParseCache.set(filePath, state);
  return state;
}

async function readCliWorkspaceCwd(sessionDir) {
  const file = path.join(sessionDir, 'workspace.yaml');
  try {
    const m = (await fsp.readFile(file, 'utf8')).match(/^cwd:\s*(.+?)\s*$/m);
    return m ? m[1].replace(/^(['"])(.*)\1$/, '$2') : '';
  } catch {
    return '';
  }
}

async function readCliSession(sessionDir, sessionId, options = {}, chatTitle = '') {
  const filePath = path.join(sessionDir, 'events.jsonl');
  const now = typeof options.now === 'number' ? options.now : Date.now();
  const cached = sessionFileCache.get(filePath);
  if (cached && cached.chatTitle === chatTitle && shouldSkipColdStat(cached, now, options)) {
    return applyFreshness(cached.session);
  }
  let st;
  try {
    st = await fsp.stat(filePath);
  } catch {
    return null;
  }
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size && cached.chatTitle === chatTitle) {
    cached.checkedAt = now;
    return applyFreshness(cached.session);
  }

  const [state, yamlCwd] = await Promise.all([
    parseCliEvents(filePath, st.size),
    readCliWorkspaceCwd(sessionDir)
  ]);
  if (!state.lastPrompt) return null;

  const cwd = yamlCwd || state.contextCwd;
  const title = chatTitle || state.lastPrompt.slice(0, 50);
  const project = resolveProject({ cwd, title, lastPrompt: state.lastPrompt, detectionMode: options.detectionMode || 'auto' });

  const pendingTypes = Array.from(state.pending.values());
  let liveState = '';
  let waitingLabel = '';
  if (state.running && pendingTypes.length > 0) {
    liveState = 'needsInput';
    waitingLabel = pendingTypes.every((t) => t === 'permission.requested') ? 'Freigabe' : 'Rückfrage';
  } else if (state.running) {
    liveState = 'busy';
  }

  const session = {
    provider: 'copilot',
    sessionType: CLI_SESSION_TYPE,
    sessionId,
    pid: 0,
    cwd,
    project,
    registryName: 'GitHub Copilot CLI',
    rawStatus: 'idle',
    waitingFor: '',
    state: 'idle',
    startedAt: state.startedAt || st.birthtimeMs,
    statusUpdatedAt: state.lastEventAt || st.mtimeMs,
    title,
    lastPrompt: state.lastPrompt,
    activity: '',
    workspaces: cwd ? [cwd] : [],
    rateLimit: null,
    tokens: state.tokens,
    model: state.model,
    filePath,
    liveState,
    waitingLabel,
    lastActivityAt: st.mtimeMs,
    hasPendingEdits: false
  };

  sessionFileCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, checkedAt: now, chatTitle, session });
  return applyFreshness(session);
}

async function readCliSessions(options = {}) {
  const root = cliSessionStateDir();
  let entries;
  try {
    entries = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const titles = await readAgentHostTitles();
  const dirs = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'));
  const results = await mapWithConcurrency(dirs, 8, (entry) =>
    readCliSession(path.join(root, entry.name), entry.name, options, titles.get(entry.name) || '')
  );
  return results.filter(Boolean);
}

async function readSessions(options = {}) {
  const sessionMap = new Map();

  // 1. Scan SQLite session-store.db if available
  const db = await getDb();
  if (db) {
    try {
      const rows = db.prepare('SELECT * FROM sessions ORDER BY updated_at DESC').all();
      for (const r of rows) {
        if (!r.id) continue;
        const summary = r.summary ? cleanPrompt(r.summary) : '';
        if (!summary) continue; // Skip empty sessions in SQLite
        const sessionId = r.id;
        const cwd = r.cwd || '';
        const title = summary.slice(0, 60);
        const lastPrompt = summary;
        const project = resolveProject({ cwd, title, lastPrompt, detectionMode: options.detectionMode || 'auto' });
        const updatedAt = r.updated_at ? new Date(r.updated_at).getTime() : 0;
        const createdAt = r.created_at ? new Date(r.created_at).getTime() : updatedAt;

        sessionMap.set(sessionId, {
          provider: 'copilot',
          sessionId,
          pid: 0,
          cwd,
          project,
          registryName: r.agent_name || 'GitHub Copilot',
          rawStatus: 'idle',
          waitingFor: '',
          state: 'idle',
          startedAt: createdAt,
          statusUpdatedAt: updatedAt,
          title,
          lastPrompt,
          activity: '',
          workspaces: cwd ? [cwd] : [],
          rateLimit: null,
          tokens: null
        });
      }
    } catch {}
  }

  // 2. Scan workspaceStorage for real-time and rich chat sessions
  const wsDir = workspaceStorageDir();
  if (!chatCacheLoaded) await loadChatCache(options.detectionMode || 'auto');
  const seenChatFiles = new Set();
  try {
    const hashes = await fsp.readdir(wsDir);
    const parsedPerWs = await mapWithConcurrency(hashes, 8, async (h) => {
      const wsFolder = path.join(wsDir, h);
      const csDir = path.join(wsFolder, 'chatSessions');
      let files;
      try {
        files = await fsp.readdir(csDir);
      } catch {
        return [];
      }
      const jsonlFiles = files.filter((f) => f.endsWith('.jsonl'));
      if (jsonlFiles.length === 0) return [];
      const wsPath = await getWorkspacePath(h, wsFolder);
      return mapWithConcurrency(jsonlFiles, 8, async (f) => {
        const sessionId = path.basename(f, '.jsonl');
        const filePath = path.join(csDir, f);
        seenChatFiles.add(filePath);
        const parsedSession = await readJsonlSession(filePath, sessionId, wsPath, options);
        return { sessionId, parsedSession };
      });
    });

    for (const wsResults of parsedPerWs) {
      for (const { sessionId, parsedSession } of wsResults) {
        if (!parsedSession) continue;
        // Overwrite or merge with SQLite entry
        const existing = sessionMap.get(sessionId);
        if (existing) {
          sessionMap.set(sessionId, {
            ...existing,
            ...parsedSession,
            cwd: parsedSession.cwd || existing.cwd,
            project: parsedSession.project || existing.project,
            lastPrompt: parsedSession.lastPrompt || existing.lastPrompt,
            title: parsedSession.title || existing.title
          });
        } else {
          sessionMap.set(sessionId, parsedSession);
        }
      }
    }
    await saveChatCache(seenChatFiles);
  } catch {}

  for (const s of await readCliSessions(options)) sessionMap.set(s.sessionId, s);

  return Array.from(sessionMap.values());
}

module.exports = {
  copilotDir,
  dbPath,
  cliDbPath,
  cliSessionStateDir,
  resolveAgentHostSessionUri,
  CLI_SESSION_TYPE,
  applyCliEvent,
  newCliParseState,
  parseCliEvents,
  workspaceStorageDir,
  parseJsonlChatSession,
  readSessions,
  readJsonlSession,
  setChatCacheFile,
  applyFreshness,
  BUSY_MAX_AGE_MS,
  WAITING_MAX_AGE_MS
};
