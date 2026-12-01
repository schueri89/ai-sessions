'use strict';

// Provider for Claude Code sessions (~/.claude/sessions/<pid>.json and ~/.claude/projects/*/*.jsonl).

const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { readTranscriptInfo, prune: pruneTranscripts } = require('../transcripts');
const { scanHistory } = require('../history');
const { resolveProject } = require('../project');
const { mapWithConcurrency } = require('../format');

function claudeDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

function sessionsDir() {
  return path.join(claudeDir(), 'sessions');
}

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

function toState(raw) {
  if (raw.waitingFor || raw.status === 'waiting') return 'waiting';
  if (raw.status === 'busy') return 'busy';
  return 'idle';
}

async function readEntry(file) {
  let raw;
  try {
    raw = JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch {
    return null;
  }
  if (!raw || typeof raw.sessionId !== 'string') return null;
  if (raw.spare === true || raw.parkedJobId !== undefined) return null;
  if (raw.kind !== undefined && raw.kind !== 'interactive') return null;
  if (!isAlive(raw.pid)) return null;
  return {
    sessionId: raw.sessionId,
    pid: raw.pid,
    cwd: typeof raw.cwd === 'string' ? raw.cwd : '',
    registryName: typeof raw.name === 'string' ? raw.name : '',
    rawStatus: typeof raw.status === 'string' ? raw.status : '',
    waitingFor: typeof raw.waitingFor === 'string' ? raw.waitingFor : '',
    state: toState(raw),
    startedAt: Number(raw.startedAt) || 0,
    statusUpdatedAt: Number(raw.statusUpdatedAt) || Number(raw.updatedAt) || 0
  };
}

async function readLiveSessions(options = {}) {
  const dir = sessionsDir();
  let files;
  try {
    files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  const entries = await mapWithConcurrency(files, 8, (f) => readEntry(path.join(dir, f)));
  const bySession = new Map();
  for (const entry of entries) {
    if (!entry) continue;
    const known = bySession.get(entry.sessionId);
    if (!known || entry.statusUpdatedAt > known.statusUpdatedAt) bySession.set(entry.sessionId, entry);
  }

  const live = [...bySession.values()];
  pruneTranscripts(new Set(live.map((s) => s.sessionId)));

  const sessions = await mapWithConcurrency(live, 8, async (s) => {
    const info = await readTranscriptInfo(s.sessionId);
    // Filter out empty idle sessions (e.g. freshly opened terminal sitting idle without any prompt)
    if (s.state === 'idle' && !info.lastPrompt && !info.title) {
      return null;
    }
    const title = info.title || s.registryName || s.sessionId.slice(0, 8);
    const project = resolveProject({
      cwd: s.cwd,
      title,
      lastPrompt: info.lastPrompt,
      hintProject: info.project,
      detectionMode: options.detectionMode || 'auto'
    });
    return {
      provider: 'claude',
      sessionId: s.sessionId,
      pid: s.pid,
      cwd: s.cwd,
      project,
      registryName: s.registryName,
      rawStatus: s.rawStatus,
      waitingFor: s.waitingFor,
      state: s.state,
      startedAt: info.startedAt || s.startedAt,
      statusUpdatedAt: s.state === 'busy' || s.state === 'waiting'
        ? s.statusUpdatedAt
        : (info.lastActivity || s.statusUpdatedAt),
      title,
      lastPrompt: info.lastPrompt,
      rateLimit: info.rateLimit || null,
      tokens: info.tokens || null,
      totalCostUSD: typeof info.totalCostUSD === 'number' ? info.totalCostUSD : null,
      totalLinesAdded: typeof info.totalLinesAdded === 'number' ? info.totalLinesAdded : null,
      totalLinesRemoved: typeof info.totalLinesRemoved === 'number' ? info.totalLinesRemoved : null,
      activity: s.state === 'busy' ? (info.activity || 'Arbeitet…') : ''
    };
  });
  return sessions.filter(Boolean);
}

// Returns both live running sessions and historical/closed sessions.
async function readSessions(options = {}) {
  const [live, hist] = await Promise.all([
    readLiveSessions(options),
    scanHistory(options).catch(() => null)
  ]);
  const liveIds = new Set(live.map((s) => s.sessionId));
  const historyEntries = hist && hist.ok ? hist.entries : [];

  const closed = historyEntries
    .filter((h) => !liveIds.has(h.sessionId))
    .filter((h) => h.lastPrompt || h.title)
    .map((h) => ({
      provider: 'claude',
      sessionId: h.sessionId,
      pid: 0,
      cwd: h.cwd || h.entrypoint || '',
      project: h.project || resolveProject({ cwd: h.cwd || h.entrypoint || '', title: h.title, lastPrompt: h.lastPrompt, detectionMode: options.detectionMode || 'auto' }),
      registryName: h.title,
      rawStatus: 'closed',
      waitingFor: '',
      state: 'idle',
      startedAt: h.startedAt || 0,
      statusUpdatedAt: h.lastActivity,
      title: h.title,
      lastPrompt: h.lastPrompt,
      rateLimit: h.rateLimit || null,
      tokens: h.tokens || null,
      totalCostUSD: typeof h.totalCostUSD === 'number' ? h.totalCostUSD : null,
      totalLinesAdded: typeof h.totalLinesAdded === 'number' ? h.totalLinesAdded : null,
      totalLinesRemoved: typeof h.totalLinesRemoved === 'number' ? h.totalLinesRemoved : null
    }));

  return [...live, ...closed];
}

module.exports = {
  claudeDir,
  sessionsDir,
  readLiveSessions,
  readSessions
};
