'use strict';

// Hand-off between the Copilot chat and JIRA via files: "🚀 Umsetzen" writes the full ticket to vorgang.md, Copilot answers
// with ergebnis.json (questions or completion), and only the extension writes to JIRA after the user confirmed the preview.
// MCP and extension tools are not available to the Copilot harness here (company policy ChatMCP = none).

const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const actions = require('./jiraIssueActions');

const STARTED_KEY = 'sessionDashboard.jira.startedTickets';
const RESULT_FILE = 'ergebnis.json';
const TICKET_FILE = 'vorgang.md';
const MAX_QUESTIONS = 20;
const MAX_TEXT = 20000;
const TYPE_LABELS = { questions: 'Rückfrage', completion: 'Abschluss' };

function ticketPaths(storageRoot, key) {
  const dir = path.join(storageRoot, 'jira', key);
  return { dir, attachmentsDir: path.join(dir, 'anhaenge'), ticketFile: path.join(dir, TICKET_FILE), resultFile: path.join(dir, RESULT_FILE) };
}

function getStartedTickets(globalState) {
  return { ...(globalState.get(STARTED_KEY, {}) || {}) };
}

async function markStarted(globalState, key, info) {
  const all = getStartedTickets(globalState);
  all[key] = { ...info, startedAt: Date.now() };
  await globalState.update(STARTED_KEY, all);
}

async function clearStarted(globalState, key) {
  const all = getStartedTickets(globalState);
  delete all[key];
  await globalState.update(STARTED_KEY, all);
}

function stringList(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) throw new Error(`'${label}' muss eine Liste von Texten sein.`);
  if (value.length > MAX_QUESTIONS) throw new Error(`'${label}' enthält mehr als ${MAX_QUESTIONS} Einträge.`);
  return value;
}

function text(value, label, required) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string') throw new Error(`'${label}' muss ein Text sein.`);
  if (value.length > MAX_TEXT) throw new Error(`'${label}' ist länger als ${MAX_TEXT} Zeichen.`);
  return value;
}

// Strict validation: the file is written by the model, so only known fields with the right types are accepted.
function parseResult(raw, key) {
  let data;
  try {
    data = JSON.parse(String(raw).replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new Error(`${RESULT_FILE} ist kein gültiges JSON: ${err.message}`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${RESULT_FILE} muss ein JSON-Objekt sein.`);
  if (data.key !== key) throw new Error(`${RESULT_FILE} gehört zu „${data.key}“, erwartet wurde ${key}.`);
  if (data.type === 'questions') {
    return {
      type: 'questions',
      businessQuestions: stringList(data.businessQuestions, 'businessQuestions'),
      technicalQuestions: stringList(data.technicalQuestions, 'technicalQuestions')
    };
  }
  if (data.type === 'completion') {
    return {
      type: 'completion',
      summary: text(data.summary, 'summary', true),
      testInstructions: text(data.testInstructions, 'testInstructions', true),
      deployInstructions: text(data.deployInstructions, 'deployInstructions', false),
      branch: text(data.branch, 'branch', true),
      commits: stringList(data.commits, 'commits')
    };
  }
  throw new Error(`Unbekannter Ergebnistyp „${data.type}“ in ${RESULT_FILE} (erlaubt: questions, completion).`);
}

function readResult(storageRoot, key) {
  return parseResult(fs.readFileSync(ticketPaths(storageRoot, key).resultFile, 'utf8'), key);
}

// Pending results of started tickets for the "Vorgänge" tab: { KEY: 'questions' | 'completion' | 'invalid' }.
function listPendingResults(storageRoot, started) {
  const out = {};
  for (const key of Object.keys(started)) {
    if (!fs.existsSync(ticketPaths(storageRoot, key).resultFile)) continue;
    try {
      out[key] = readResult(storageRoot, key).type;
    } catch {
      out[key] = 'invalid';
    }
  }
  return out;
}

function archiveResult(storageRoot, key, suffix) {
  const { dir, resultFile } = ticketPaths(storageRoot, key);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.renameSync(resultFile, path.join(dir, `ergebnis-${suffix}-${stamp}.json`));
}

function buildPlan(ctx, result, ticket) {
  const plan = result.type === 'questions'
    ? actions.planAskQuestions(ctx.details, ctx.me, result)
    : actions.planCompleteImplementation(ctx.details, ctx.me, result, ctx.cfg, ctx.transitions, { isRework: ticket.mode === 'rework' });
  if (ctx.sender.accountId !== ctx.me.accountId) plan.sender = ctx.sender.displayName;
  return plan;
}

// Returns 'sent', 'discarded' or 'cancelled'. Throws on invalid files or JIRA errors (shown by the caller).
async function sendResult(storageRoot, globalState, key, { loadContext = actions.loadIssueContext } = {}) {
  const ticket = getStartedTickets(globalState)[key];
  if (!ticket) throw new Error(`${key} wurde nicht über „🚀 Umsetzen“ gestartet – Ergebnisse werden nur für gestartete Vorgänge gesendet.`);
  const result = readResult(storageRoot, key);
  if (ticket.questionsOnly && result.type !== 'questions') {
    throw new Error(`${key} war beim Start noch nicht freigegeben – erlaubt ist nur eine Rückfrage, kein Abschluss.`);
  }
  const ctx = await loadContext(key, { withTransitions: result.type === 'completion' });
  const plan = buildPlan(ctx, result, ticket);
  const choice = await vscode.window.showWarningMessage(`${TYPE_LABELS[result.type]} zu ${key} an JIRA senden?`, { modal: true, detail: actions.formatPlanText(plan) }, 'Senden', 'Ergebnis verwerfen');
  if (choice === 'Ergebnis verwerfen') {
    archiveResult(storageRoot, key, 'verworfen');
    return 'discarded';
  }
  if (choice !== 'Senden') return 'cancelled';
  const done = await actions.executePlan(plan, ctx.conn, ctx.me);
  archiveResult(storageRoot, key, 'gesendet');
  await clearStarted(globalState, key);
  vscode.window.showInformationMessage(`${key}: ${done.join(', ')}.`, 'In JIRA öffnen').then((c) => {
    if (c) vscode.env.openExternal(vscode.Uri.parse(plan.url));
  });
  return 'sent';
}

module.exports = {
  RESULT_FILE,
  TYPE_LABELS,
  ticketPaths,
  getStartedTickets,
  markStarted,
  clearStarted,
  parseResult,
  readResult,
  listPendingResults,
  sendResult
};
