'use strict';

// Display texts shared by the tree view and the board.

const STATES = {
  waiting: { label: 'Wartet auf dich', icon: 'bell-dot', color: 'charts.orange' },
  busy: { label: 'Arbeitet', icon: 'loading~spin', color: 'charts.blue' },
  bookmarked: { label: 'Gemerkt', icon: 'pinned', color: 'charts.yellow' },
  idle: { label: 'Fertig', icon: 'pass', color: 'charts.green' },
  done: { label: 'Erledigt', icon: 'check-all', color: 'disabledForeground' }
};

const STATE_ORDER = ['waiting', 'busy', 'bookmarked', 'idle', 'done'];

const COLD_SESSION_AGE_MS = 24 * 60 * 60 * 1000;
const COLD_RESCAN_INTERVAL_MS = 30 * 1000;

function shouldSkipColdStat(cached, now = Date.now(), options = {}) {
  if (!cached || options.forceColdScan === true) return false;
  if (typeof cached.mtimeMs !== 'number' || typeof cached.checkedAt !== 'number') return false;
  return (now - cached.mtimeMs) > COLD_SESSION_AGE_MS && (now - cached.checkedAt) < COLD_RESCAN_INTERVAL_MS;
}

// Known values of the registry field "waitingFor"; unknown ones are shown verbatim.
const WAITING_REASONS = {
  'input needed': 'Eingabe nötig',
  'dialog open': 'Dialog offen',
  'sandbox request': 'Sandbox-Anfrage',
  'permission': 'Freigabe nötig'
};

function waitingReason(raw) {
  if (!raw) return '';
  return WAITING_REASONS[raw] || raw;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateTime(ms) {
  const d = new Date(ms);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())} Uhr`;
}

function formatLimitReset(ms, now = Date.now()) {
  if (!ms) return '';
  const d = new Date(ms);
  if (isNaN(d.getTime())) return '';
  const nowDate = now instanceof Date ? now : new Date(now);
  if (isNaN(nowDate.getTime())) return '';
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())} Uhr`;
  const sameDay = d.toDateString() === nowDate.toDateString();
  if (sameDay) {
    return time;
  }
  const days = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  return `${days[d.getDay()]} ${time}`;
}

function relativeTime(ms, now = Date.now()) {
  if (!ms) return '';
  const minutes = Math.floor((now - ms) / 60000);
  if (minutes < 1) return 'gerade eben';
  if (minutes < 60) return `seit ${minutes} Min.`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `seit ${hours} Std.`;
  return `seit ${formatDateTime(ms)}`;
}

function lastActive(ms, now = Date.now()) {
  if (!ms) return '';
  const minutes = Math.floor((now - ms) / 60000);
  if (minutes < 60) return `zuletzt aktiv vor ${Math.max(minutes, 1)} Min.`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `zuletzt aktiv vor ${hours} Std.`;
  return `zuletzt aktiv am ${formatDateTime(ms)}`;
}

// One-line summary under the title: reason (if waiting) and age of the current state.
function describe(session, now = Date.now()) {
  if (session.rateLimit) {
    const isPastReset = session.rateLimit.resetsAt && now >= session.rateLimit.resetsAt;
    if (isPastReset) {
      return '⚠️ Limit vorbei · Bereit zum Fortsetzen';
    }
    if (session.rateLimit.resetsAt) {
      return `⏳ Limit bis ${formatLimitReset(session.rateLimit.resetsAt, now)}`;
    }
    return '⏳ Session-Limit erreicht';
  }
  if (session.state === 'closed' || session.displayState === 'done') return lastActive(session.statusUpdatedAt, now);
  const parts = [];
  if (session.state === 'waiting') parts.push(waitingReason(session.waitingFor));
  if (session.rawStatus && session.rawStatus !== 'closed' && !STATES[session.rawStatus] && !session.rawStatus.startsWith('CASCADE_RUN_STATUS')) {
    parts.push(`Status: ${session.rawStatus}`);
  }
  parts.push(relativeTime(session.statusUpdatedAt, now));
  return parts.filter(Boolean).join(' · ');
}

function formatTokens(n) {
  if (!n || typeof n !== 'number') return '0';
  if (n >= 1000000) {
    const m = n / 1000000;
    return (m % 1 === 0 ? m.toFixed(0) : m.toFixed(1)) + 'M';
  }
  if (n >= 1000) {
    const k = n / 1000;
    return (k >= 100 ? Math.round(k) : (k % 1 === 0 ? k.toFixed(0) : k.toFixed(1))) + 'k';
  }
  return String(n);
}

const CLAUDE_AUTOCOMPACT_LIMIT = 400000;

function resolveCompactLimit(provider, maxContext) {
  if (provider === 'claude' && typeof maxContext === 'number' && maxContext > 400000) {
    return 400000;
  }
  return null;
}

// Evaluates warning color level for a session's token usage.
// Claude 1M models trigger autocompact around 400k tokens, so levels scale against that limit
// while preserving the raw percentage against maxContext for display.
function resolveTokenLevel(tokens, provider, warnThreshold = 75, errorThreshold = 95) {
  const pct = tokens && typeof tokens.percent === 'number' ? Math.min(100, Math.max(0, tokens.percent)) : 0;
  const maxContext = tokens && typeof tokens.maxContext === 'number' ? tokens.maxContext : 0;
  const compactLimit = (tokens && typeof tokens.compactLimit === 'number' && tokens.compactLimit > 0)
    ? tokens.compactLimit
    : resolveCompactLimit(provider, maxContext);
  if (compactLimit && tokens && typeof tokens.context === 'number') {
    const compactPct = Math.max(0, Math.round((tokens.context / compactLimit) * 100));
    let level = 'low';
    if (compactPct >= 90) level = 'high';
    else if (compactPct >= 80) level = 'orange';
    else if (compactPct >= 65) level = 'medium';
    return { pct, compactLimit, compactPct, level };
  }
  let level = 'low';
  if (pct >= errorThreshold) level = 'high';
  else if (pct >= warnThreshold) level = 'medium';
  return { pct, compactLimit: null, compactPct: null, level };
}

function resolveMaxContext(model) {
  if (!model) return 200000;
  const m = String(model).toLowerCase();
  if (m.includes('2m')) return 2000000;
  if (m.includes('gemini') || m.includes('antigravity')) return 1000000;
  if (
    m.includes('opus-5') ||
    m.includes('opus-4-8') || m.includes('opus-4.8') ||
    m.includes('opus-4-7') || m.includes('opus-4.7') ||
    m.includes('opus-4-6') || m.includes('opus-4.6') ||
    m.includes('sonnet-5') ||
    m.includes('sonnet-4-6') || m.includes('sonnet-4.6') ||
    m.includes('fable') ||
    m.includes('mythos') ||
    m.includes('1m')
  ) {
    return 1000000;
  }
  if (m.includes('gpt-6.1-sol') || m.includes('gpt-6.1')) return 373000;
  if (m.includes('gpt-6') || m.includes('gpt-5') || m.includes('codex')) return 272000;
  if (m.includes('gemma4') || m.includes('gemma-4') || m.includes('gemma')) return 128000;
  return 200000;
}

function friendlyModel(m) {
  if (!m) return '';
  const lower = m.toLowerCase();
  if (lower.includes('gpt-6.1-sol')) return 'GPT-6.1-Sol';
  if (lower.includes('gpt-6-astra')) return 'GPT-6-Astra';
  if (lower.includes('gpt-6-sol')) return 'GPT-6-Sol';
  if (lower.includes('gpt-6-luna')) return 'GPT-6-Luna';
  if (lower.includes('gpt-5.6-terra')) return 'GPT-5.6-Terra';
  if (lower.includes('gpt-5.6-sol')) return 'GPT-5.6-Sol';
  if (lower.includes('gpt-5.6-luna')) return 'GPT-5.6-Luna';
  if (lower.includes('gpt-5.5')) return 'GPT-5.5';
  if (lower.includes('codex-auto-review')) return 'Codex Auto Review';
  if (lower.includes('opus-5-5') || lower.includes('opus-5.5')) return 'Opus 5.5';
  if (lower.includes('opus-5') || lower.includes('opus-5.')) return 'Opus 5';
  if (lower.includes('opus-4-8') || lower.includes('opus-4.8')) return 'Opus 4.8';
  if (lower.includes('opus-4-7') || lower.includes('opus-4.7')) return 'Opus 4.7';
  if (lower.includes('opus-4-6') || lower.includes('opus-4.6')) return 'Opus 4.6';
  if (lower.includes('opus-4-5') || lower.includes('opus-4.5')) return 'Opus 4.5';
  if (lower.includes('opus')) return 'Opus';
  if (lower.includes('sonnet-5-5') || lower.includes('sonnet-5.5')) return 'Sonnet 5.5';
  if (lower.includes('sonnet-5') || lower.includes('sonnet-5.')) return 'Sonnet 5';
  if (lower.includes('sonnet-4-6') || lower.includes('sonnet-4.6')) return 'Sonnet 4.6';
  if (lower.includes('sonnet-4-5') || lower.includes('sonnet-4.5')) return 'Sonnet 4.5';
  if (lower.includes('sonnet-3-7') || lower.includes('3.7-sonnet')) return 'Sonnet 3.7';
  if (lower.includes('sonnet-3-5') || lower.includes('3.5-sonnet') || lower.includes('sonnet-20241022')) return 'Sonnet 3.5';
  if (lower.includes('sonnet')) return 'Sonnet';
  if (lower.includes('haiku-4-5') || lower.includes('haiku-4.5')) return 'Haiku 4.5';
  if (lower.includes('haiku-3-5') || lower.includes('haiku-3.5')) return 'Haiku 3.5';
  if (lower.includes('haiku')) return 'Haiku';
  if (lower.includes('fable-5-1') || lower.includes('fable-5.1')) return 'Fable 5.1';
  if (lower.includes('fable')) return 'Fable';
  if (lower.includes('mythos')) return 'Mythos';
  if (lower.includes('gemini-2.0-pro') || lower.includes('gemini-2-pro')) return 'Gemini 2.0 Pro';
  if (lower.includes('gemini-2.0-flash') || lower.includes('gemini-2-flash')) return 'Gemini 2.0 Flash';
  if (lower.includes('gemini-1.5-pro')) return 'Gemini 1.5 Pro';
  if (lower.includes('argon')) return 'Gemini 4 Argon';
  if (lower.includes('gemini')) return 'Gemini';
  if (lower.includes('gpt-4o-mini')) return 'GPT-4o mini';
  if (lower.includes('gpt-4o')) return 'GPT-4o';
  if (lower.includes('o3-mini')) return 'o3-mini';
  if (lower.includes('o1')) return 'o1';
  if (lower.includes('copilot') || lower.includes('oswe')) return 'Copilot';
  if (lower.includes('gemma4:26b') || lower.includes('gemma-4-26b')) return 'Gemma 4 26B';
  if (lower.includes('gemma4') || lower.includes('gemma-4')) return 'Gemma 4';
  if (lower.includes('gemma')) return 'Gemma';
  if (lower.includes('llama-3') || lower.includes('llama3')) return 'Llama 3';
  if (lower.includes('qwen')) return 'Qwen';
  if (lower.includes('deepseek')) return 'DeepSeek';
  if (lower.includes('mistral')) return 'Mistral';
  return m.replace(/^claude-/, '');
}

function buildSessionColumns(model, now = Date.now()) {
  const visible = typeof model.visibleSessions === 'function' ? model.visibleSessions() : [];
  const detectionMode = typeof model.getProjectDetectionMode === 'function' ? model.getProjectDetectionMode() : 'auto';
  const fallbackProject = detectionMode === 'auto' ? 'ROOT' : 'Nicht zugewiesen';

  return STATE_ORDER.map((state) => ({
    state,
    label: STATES[state].label,
    sessions: visible
      .filter((s) => s.displayState === state)
      .map((s) => ({
        sessionId: s.sessionId,
        provider: s.provider || 'claude',
        project: s.project || fallbackProject,
        autoProject: s.autoProject || s.project || fallbackProject,
        isProjectOverridden: Boolean(s.isProjectOverridden),
        ticket: s.ticket || null,
        isBookmarked: Boolean(s.isBookmarked),
        rateLimit: s.rateLimit || null,
        tokens: s.tokens || null,
        totalCostUSD: typeof s.totalCostUSD === 'number' ? s.totalCostUSD : null,
        totalLinesAdded: typeof s.totalLinesAdded === 'number' ? s.totalLinesAdded : null,
        totalLinesRemoved: typeof s.totalLinesRemoved === 'number' ? s.totalLinesRemoved : null,
        title: s.title,
        detail: describe(s, now),
        state: s.state || '',
        displayState: s.displayState || state,
        rawStatus: s.rawStatus || '',
        waitingFor: s.waitingFor || '',
        lastPrompt: s.lastPrompt,
        cwd: s.cwd || '',
        activity: s.activity || '',
        statusUpdatedAt: typeof s.statusUpdatedAt === 'number' ? s.statusUpdatedAt : 0
      }))
  }));
}

async function mapWithConcurrency(items, limit, worker) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const results = new Array(items.length);
  let next = 0;
  const count = Math.min(Math.max(1, limit), items.length);
  await Promise.all(Array.from({ length: count }, async () => {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await worker(items[idx], idx);
    }
  }));
  return results;
}

module.exports = { STATES, STATE_ORDER, COLD_SESSION_AGE_MS, COLD_RESCAN_INTERVAL_MS, CLAUDE_AUTOCOMPACT_LIMIT, shouldSkipColdStat, mapWithConcurrency, waitingReason, formatDateTime, formatTime, formatLimitReset, relativeTime, describe, formatTokens, friendlyModel, resolveMaxContext, resolveCompactLimit, resolveTokenLevel, buildSessionColumns };
