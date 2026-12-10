'use strict';

// "KI-Analyse" for the completion comment: evaluates the Copilot sessions (Agent Host, ~/.copilot/session-state) that
// "🚀 Umsetzen" opened for a ticket since its start – working time, active AI time, model, requests, tokens and changes.

const fs = require('fs');
const path = require('path');

const HEAD_BYTES = 2 * 1024 * 1024;
const START_TOLERANCE_MS = 60 * 1000;
// Same constant as NANO_AIU_PER_AIU in the Copilot SDK: usage records carry nano AI units, 1 AI credit = 1 AIU.
const NANO_AIU_PER_CREDIT = 1e9;

function defaultRoot() {
  return require('./providers/copilot').cliSessionStateDir();
}

function readHead(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    return buf.subarray(0, fs.readSync(fd, buf, 0, HEAD_BYTES, 0)).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

// A ticket session starts with the implementation prompt, which contains the <jira-ticket key="…"> block.
function isTicketSession(file, key, sinceMs) {
  const line = readHead(file).split('\n').find((l) => l.startsWith('{"type":"user.message"'));
  if (!line || !line.includes(`jira-ticket key=\\"${key}\\"`)) return false;
  const ts = Date.parse((line.match(/"timestamp":"([^"]+)"/) || [])[1] || '');
  return ts >= sinceMs - START_TOLERANCE_MS;
}

function findTicketSessions(key, sinceMs, root = defaultRoot()) {
  if (!fs.existsSync(root)) return [];
  const out = [];
  for (const d of fs.readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const file = path.join(root, d.name, 'events.jsonl');
    if (!fs.existsSync(file) || fs.statSync(file).mtimeMs < sinceMs) continue;
    if (isTicketSession(file, key, sinceMs)) out.push({ id: d.name, file });
  }
  return out;
}

function emptyStats() {
  return {
    sessions: 0, prompts: 0, apiCalls: 0, tools: 0, approvals: 0, manualApprovals: 0, premiumRequests: 0, nanoAiu: 0, activeMs: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, models: []
  };
}

function applyEvent(stats, e, turnStarts) {
  const data = e.data || {};
  const ts = Date.parse(e.timestamp || '');
  switch (e.type) {
    case 'user.message':
      stats.prompts += 1;
      return;
    case 'session.usage_record': {
      const u = data.usage || {};
      const cacheRead = Number(u.cacheReadTokens) || 0;
      const cacheWrite = Number(u.cacheWriteTokens) || 0;
      stats.apiCalls += 1;
      // inputTokens includes the cached part.
      stats.tokens.input += Math.max(0, (Number(u.inputTokens) || 0) - cacheRead - cacheWrite);
      stats.tokens.output += Number(u.outputTokens) || 0;
      stats.tokens.cacheRead += cacheRead;
      stats.tokens.cacheWrite += cacheWrite;
      // Premium requests are billed per user prompt; agent follow-up calls are free.
      if (u.initiator === 'user') stats.premiumRequests += Number(u.cost) || 0;
      // AI credits are billed per call (agent follow-ups included).
      stats.nanoAiu += Number(u.copilotUsage && u.copilotUsage.totalNanoAiu) || 0;
      const model = String(u.modelDisplayName || u.model || '');
      if (model && !stats.models.includes(model)) stats.models.push(model);
      return;
    }
    case 'tool.execution_start':
      stats.tools += 1;
      return;
    case 'permission.requested':
      stats.approvals += 1;
      return;
    case 'permission.completed':
      if (data.decisionSource === 'human_response') stats.manualApprovals += 1;
      return;
    case 'assistant.turn_start':
      if (ts) turnStarts.set(String(data.turnId), ts);
      return;
    case 'assistant.turn_end': {
      const start = turnStarts.get(String(data.turnId));
      if (start && ts >= start) stats.activeMs += ts - start;
      turnStarts.delete(String(data.turnId));
      return;
    }
  }
}

function collectSessionStats(key, sinceMs, root = defaultRoot()) {
  const stats = emptyStats();
  for (const s of findTicketSessions(key, sinceMs, root)) {
    stats.sessions += 1;
    const turnStarts = new Map();
    for (const line of fs.readFileSync(s.file, 'utf8').split('\n')) {
      if (!line.startsWith('{"type":"')) continue;
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        continue; // the last line may still be written
      }
      applyEvent(stats, e, turnStarts);
    }
  }
  return stats;
}

function num(n) {
  return Math.round(n).toLocaleString('de-DE');
}

function formatDuration(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} Min.`;
  const h = Math.floor(min / 60);
  return `${h} Std. ${min % 60} Min.`;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatStamp(ms) {
  const d = new Date(ms);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatSessionReport(stats, { startedAt, endedAt, repos = [] }) {
  const lines = [`- Arbeitszeit: ${formatDuration(endedAt - startedAt)} (${formatStamp(startedAt)} – ${formatStamp(endedAt)}, vom Start bis zum Abschluss)`];
  if (!stats.sessions) {
    lines.push('- Copilot-Session: nicht gefunden – keine Angaben zu KI-Zeit und Tokens');
  } else {
    const t = stats.tokens;
    lines.push(
      `- KI aktiv: ${formatDuration(stats.activeMs)} in ${stats.sessions} Copilot-Session${stats.sessions === 1 ? '' : 's'}`,
      `- Modell: ${stats.models.join(', ') || 'unbekannt'}`,
      `- Anfragen: ${num(stats.prompts)} Prompt${stats.prompts === 1 ? '' : 's'}, ${num(stats.apiCalls)} Modellaufrufe, ${num(stats.tools)} Tool-Aufrufe, ${num(stats.approvals)} Freigaben (davon ${num(stats.manualApprovals)} manuell)`,
      `- Tokens: ${num(t.input + t.output + t.cacheRead + t.cacheWrite)} gesamt – Eingabe ${num(t.input)}, Ausgabe ${num(t.output)}, Cache gelesen ${num(t.cacheRead)}, Cache geschrieben ${num(t.cacheWrite)}`,
      `- AI-Credits: ${(stats.nanoAiu / NANO_AIU_PER_CREDIT).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      `- Premium-Requests: ${num(stats.premiumRequests)}`
    );
  }
  if (repos.length) {
    lines.push(`- Änderungen: ${repos.map((r) => `${r.name}: ${r.diff.files} Datei${r.diff.files === 1 ? '' : 'en'}, +${num(r.diff.added)} / −${num(r.diff.removed)}`).join(' · ')}`);
  }
  return lines.join('\n');
}

module.exports = { findTicketSessions, collectSessionStats, formatSessionReport, formatDuration };
