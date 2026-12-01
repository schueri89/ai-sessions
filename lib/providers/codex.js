'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const { resolveProject } = require('../project');
const { resolveMaxContext, COLD_SESSION_AGE_MS, shouldSkipColdStat, mapWithConcurrency } = require('../format');

let DatabaseSync = null;
try {
  DatabaseSync = require('node:sqlite').DatabaseSync;
} catch {
  DatabaseSync = null;
}

const ROLLOUT_TAIL_BYTES = 64 * 1024;
const BUSY_MAX_AGE_MS = 30 * 60 * 1000;
const WAITING_MAX_AGE_MS = 12 * 60 * 60 * 1000;

let cachedDb = null;
let lastDbMtime = 0;
const rolloutPathCache = new Map(); // `${sessionsDir}:${sessionId}` -> filePath
const rolloutTailCache = new Map(); // filePath -> { mtimeMs, size, result }

function codexDir() {
  return process.env.CODEX_CONFIG_DIR || path.join(os.homedir(), '.codex');
}

function sessionsDir() {
  return path.join(codexDir(), 'sessions');
}

function dbPath() {
  const dir = codexDir();
  try {
    if (fs.existsSync(dir)) {
      const files = fs.readdirSync(dir).filter((f) => /^state_\d+\.sqlite$/.test(f));
      if (files.length > 0) {
        files.sort((a, b) => {
          const vA = parseInt(a.replace(/\D/g, ''), 10) || 0;
          const vB = parseInt(b.replace(/\D/g, ''), 10) || 0;
          return vB - vA;
        });
        return path.join(dir, files[0]);
      }
    }
  } catch {}
  return path.join(dir, 'state_5.sqlite');
}

async function fileMtime(file) {
  try {
    return (await fsp.stat(file)).mtimeMs;
  } catch {
    return 0;
  }
}

async function existsAsync(file) {
  try {
    await fsp.access(file);
    return true;
  } catch {
    return false;
  }
}

async function getDb() {
  if (!DatabaseSync) return null;
  const file = dbPath();
  const baseMtime = await fileMtime(file);
  if (!baseMtime) return null;
  try {
    const [walMtime, shmMtime] = await Promise.all([fileMtime(file + '-wal'), fileMtime(file + '-shm')]);
    const mtime = Math.max(baseMtime, walMtime, shmMtime);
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

function normalizePath(p) {
  if (!p || typeof p !== 'string') return '';
  return path.normalize(p.replace(/^\\\\\?\\/, ''));
}

function cleanPrompt(text) {
  if (!text || typeof text !== 'string') return '';
  let str = text;
  const reqIdx = str.indexOf('## My request:');
  if (reqIdx !== -1) {
    str = str.slice(reqIdx + '## My request:'.length);
  }
  return str.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function formatTool(name, payload) {
  if (!name) return '';
  const n = String(name).toLowerCase();
  if (n.includes('command') || n.includes('exec') || n.includes('bash')) {
    const cmd = payload?.cmd || payload?.command || payload?.CommandLine || '';
    const cleanCmd = String(cmd).trim().replace(/\s+/g, ' ');
    return '🛠️ ' + (cleanCmd ? (cleanCmd.length > 45 ? cleanCmd.slice(0, 43) + '…' : cleanCmd) : 'Befehl ausführen');
  }
  if (n.includes('read') || n.includes('view')) {
    const file = path.basename(payload?.path || payload?.file || payload?.AbsolutePath || '');
    return '📖 Liest ' + (file || 'Datei');
  }
  if (n.includes('patch') || n.includes('edit') || n.includes('write')) {
    const file = path.basename(payload?.path || payload?.file || payload?.TargetFile || '');
    return '✏️ Bearbeitet ' + (file || 'Datei');
  }
  return '🔧 ' + name;
}

function emptyRolloutTail() {
  return {
    lastPrompt: '',
    isComplete: true,
    isWaiting: false,
    waitingReason: '',
    activity: '',
    tokens: null,
    lastEventTime: 0
  };
}

async function readRolloutTail(filePath, options = {}) {
  if (!filePath) {
    return emptyRolloutTail();
  }

  const now = typeof options.now === 'number' ? options.now : Date.now();
  const cached = rolloutTailCache.get(filePath);
  if (shouldSkipColdStat(cached, now, options)) {
    return cached.result;
  }

  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    rolloutTailCache.delete(filePath);
    return emptyRolloutTail();
  }

  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    cached.checkedAt = now;
    return cached.result;
  }

  let handle = null;
  try {
    const readLen = Math.min(stat.size, ROLLOUT_TAIL_BYTES);
    const buf = Buffer.alloc(readLen);
    handle = await fsp.open(filePath, 'r');
    const { bytesRead } = await handle.read(buf, 0, readLen, stat.size - readLen);

    const lines = buf.subarray(0, bytesRead).toString('utf8').split('\n').filter(Boolean);
    let lastPrompt = '';
    let isComplete = true;
    let isWaiting = false;
    let waitingReason = '';
    let activity = '';
    let lastTokens = null;
    let lastEventTime = 0;
    let pendingTool = '';

    for (const l of lines) {
      let obj;
      try { obj = JSON.parse(l); } catch { continue; }

      // Skip passive UI events like thread_settings_applied that occur when simply viewing/opening the thread
      if (obj.type === 'event_msg' && obj.payload?.type === 'thread_settings_applied') {
        continue;
      }

      const ts = obj.timestamp ? Date.parse(obj.timestamp) : 0;
      if (ts > 0 && ts > lastEventTime) {
        lastEventTime = ts;
      }

      if (obj.type === 'event_msg') {
        const payload = obj.payload || {};
        if (payload.type === 'user_message' && payload.message) {
          lastPrompt = payload.message;
          isComplete = false;
          isWaiting = false;
          waitingReason = '';
        } else if (payload.type === 'task_started') {
          isComplete = false;
          isWaiting = false;
          waitingReason = '';
        } else if (payload.type === 'task_complete') {
          isComplete = true;
          isWaiting = false;
          waitingReason = '';
          activity = '';
          pendingTool = '';
        } else if (payload.type === 'exec_approval_request' || payload.type === 'apply_patch_approval_request') {
          isWaiting = true;
          waitingReason = 'Freigabe nötig';
        }
      } else if (obj.type === 'response_item') {
        const payload = obj.payload || {};
        if (payload.type === 'message' && payload.role === 'user' && Array.isArray(payload.content)) {
          for (const c of payload.content) {
            if ((c.type === 'input_text' || c.type === 'text') && c.text) {
              if (!c.text.startsWith('# AGENTS.md instructions') && !c.text.startsWith('<external_codex_apps_') && !c.text.startsWith('<environment_context>')) {
                lastPrompt = c.text;
                isComplete = false;
                isWaiting = false;
                waitingReason = '';
              }
            }
          }
        } else if (payload.type === 'custom_tool_call' || payload.type === 'function_call') {
          const tName = payload.name || payload.call?.name || 'tool';
          pendingTool = tName;
          activity = formatTool(tName, payload.arguments || payload.args || {});
          if (tName === 'request_user_input') {
            isWaiting = true;
            waitingReason = 'Rückfrage';
          }
        } else if (payload.type === 'custom_tool_call_output' || payload.type === 'function_call_output') {
          pendingTool = '';
        }
      } else if (obj.type === 'token_usage_record') {
        const u = obj.payload?.usage;
        if (u) {
          lastTokens = {
            inputTokens: u.input_tokens || 0,
            cachedInputTokens: u.cached_input_tokens || 0,
            outputTokens: u.output_tokens || 0,
            reasoningTokens: u.reasoning_output_tokens || 0,
            totalTokens: u.total_tokens || 0
          };
        }
      }
    }

    const result = {
      lastPrompt,
      isComplete,
      isWaiting,
      waitingReason,
      activity: pendingTool ? activity : '',
      tokens: lastTokens,
      lastEventTime
    };
    rolloutTailCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, checkedAt: now, result });
    return result;
  } catch {
    return emptyRolloutTail();
  } finally {
    if (handle !== null) {
      try { await handle.close(); } catch {}
    }
  }
}

async function collectRolloutFiles(root) {
  const found = [];
  try {
    const years = await fsp.readdir(root, { withFileTypes: true });
    for (const y of years) {
      if (!y.isDirectory()) continue;
      const yPath = path.join(root, y.name);
      const months = await fsp.readdir(yPath, { withFileTypes: true });
      for (const m of months) {
        if (!m.isDirectory()) continue;
        const mPath = path.join(yPath, m.name);
        const days = await fsp.readdir(mPath, { withFileTypes: true });
        for (const d of days) {
          if (!d.isDirectory()) continue;
          const dPath = path.join(mPath, d.name);
          const files = await fsp.readdir(dPath);
          for (const f of files) {
            if (f.endsWith('.jsonl')) {
              found.push({ name: f, fullPath: path.join(dPath, f) });
            }
          }
        }
      }
    }
  } catch {}
  return found;
}

// Find rollout file on disk if stored path doesn't match
async function resolveRolloutPath(storedPath, sessionId, scanCache) {
  if (storedPath && await existsAsync(storedPath)) {
    return storedPath;
  }
  const root = sessionsDir();
  const cacheKey = root + ':' + sessionId;
  const cached = rolloutPathCache.get(cacheKey);
  if (cached && await existsAsync(cached)) {
    return cached;
  }
  rolloutPathCache.delete(cacheKey);

  let files;
  if (scanCache) {
    if (!scanCache.promise) {
      scanCache.promise = collectRolloutFiles(root);
    }
    files = await scanCache.promise;
  } else {
    files = await collectRolloutFiles(root);
  }

  const suffix = `${sessionId}.jsonl`;
  const match = files.find((entry) => entry.name.endsWith(suffix));
  if (match) {
    rolloutPathCache.set(cacheKey, match.fullPath);
    return match.fullPath;
  }
  return '';
}

async function readSessions(options = {}) {
  const db = await getDb();
  if (!db) return [];

  let rows = [];
  try {
    rows = db.prepare(`
      SELECT id, rollout_path, cwd, title, tokens_used, model, created_at_ms, updated_at_ms, first_user_message, archived
      FROM threads
      WHERE archived = 0
      ORDER BY updated_at_ms DESC
    `).all();
  } catch {
    return [];
  }

  const now = typeof options.now === 'number' ? options.now : Date.now();
  const scanCache = { promise: null };

  const built = await mapWithConcurrency(rows, 8, async (r) => {
    const sessionId = r.id;
    if (!sessionId) return null;

    const cwd = normalizePath(r.cwd);
    const rolloutFile = await resolveRolloutPath(r.rollout_path, sessionId, scanCache);
    const dbUpdatedAt = Number(r.updated_at_ms) || 0;
    const dbIsRecent = dbUpdatedAt > 0 && (now - dbUpdatedAt) <= COLD_SESSION_AGE_MS;
    const rolloutTail = await readRolloutTail(rolloutFile, dbIsRecent ? { ...options, now, forceColdScan: true } : { ...options, now });

    const startedAt = Number(r.created_at_ms) || now;
    const updatedAt = rolloutTail.lastEventTime || startedAt;
    const age = now - updatedAt;

    let state = 'idle';
    let waitingFor = '';
    let activity = '';

    if (rolloutTail.isWaiting && age <= WAITING_MAX_AGE_MS) {
      state = 'waiting';
      waitingFor = rolloutTail.waitingReason || 'Freigabe nötig';
    } else if (!rolloutTail.isComplete && age <= BUSY_MAX_AGE_MS) {
      state = 'busy';
      activity = rolloutTail.activity || 'Arbeitet…';
    } else {
      state = 'idle';
    }

    const rawPrompt = rolloutTail.lastPrompt || r.first_user_message || '';
    const lastPrompt = cleanPrompt(rawPrompt);
    const title = r.title || cleanPrompt(r.first_user_message) || sessionId.slice(0, 8);

    const project = resolveProject({
      cwd,
      title,
      lastPrompt,
      workspaces: cwd ? [cwd] : [],
      detectionMode: options.detectionMode || 'auto'
    });

    const modelName = r.model || 'gpt-6.1-sol';
    const maxContext = resolveMaxContext(modelName);
    let tokens = null;

    if (rolloutTail.tokens) {
      const rawInp = rolloutTail.tokens.inputTokens || 0;
      const cached = rolloutTail.tokens.cachedInputTokens || 0;
      const netInp = Math.max(0, rawInp - cached);
      const out = rolloutTail.tokens.outputTokens || 0;
      const context = rawInp || (netInp + cached);
      const totalInput = netInp + cached;
      const cacheHitRate = totalInput > 0 ? Math.round((cached / totalInput) * 100) : 0;
      tokens = {
        context,
        maxContext,
        percent: Math.min(100, Math.round((context / maxContext) * 100)),
        inputTokens: netInp,
        cacheCreationTokens: 0,
        cacheReadTokens: cached,
        outputTokens: out,
        cacheHitRate,
        model: modelName
      };
    } else if (r.tokens_used) {
      const used = Number(r.tokens_used) || 0;
      tokens = {
        context: used,
        maxContext,
        percent: Math.min(100, Math.round((used / maxContext) * 100)),
        inputTokens: used,
        cacheCreationTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        cacheHitRate: null,
        model: modelName
      };
    }

    return {
      provider: 'codex',
      sessionId,
      pid: 0,
      cwd,
      project,
      registryName: 'OpenAI Codex',
      rawStatus: state,
      waitingFor,
      state,
      startedAt,
      statusUpdatedAt: updatedAt,
      title,
      lastPrompt,
      activity,
      workspaces: cwd ? [cwd] : [],
      rateLimit: null,
      tokens,
      rolloutPath: rolloutFile
    };
  });

  return built.filter(Boolean);
}

module.exports = {
  codexDir,
  sessionsDir,
  dbPath,
  readRolloutTail,
  readSessions
};
