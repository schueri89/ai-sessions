'use strict';

// Hand-off between the Copilot chat and JIRA via files: "🚀 Umsetzen" writes the full ticket to vorgang.md, Copilot answers
// with ergebnis.json (questions or completion), and only the extension writes to JIRA after the user confirmed the preview.
// MCP and extension tools are not available to the Copilot harness here (company policy ChatMCP = none).

const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const actions = require('./jiraIssueActions');
const jiraGit = require('./jiraGit');
const { collectSessionStats, formatSessionReport } = require('./jiraSessionReport');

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

function buildPlan(ctx, result, ticket, analysis) {
  const plan = result.type === 'questions'
    ? actions.planAskQuestions(ctx.details, ctx.me, result)
    : actions.planCompleteImplementation(ctx.details, ctx.me, result, ctx.cfg, ctx.transitions, { isRework: ticket.mode === 'rework', analysis });
  if (ctx.sender.accountId !== ctx.me.accountId) plan.sender = ctx.sender.displayName;
  return plan;
}

// Completion: repositories with the branch {KEY} (project folder and all workspace folders) plus the "KI-Analyse".
async function prepareCompletion(key, ticket, gitOps, sessionStats) {
  const dirs = [ticket.projectDir, ...(vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath)];
  const repos = await gitOps.findTicketRepos(key, dirs);
  if (!repos.length) {
    throw new Error(`Kein Repository mit nicht gepushten Commits auf dem Branch ${key} gefunden (Projektordner und Workspace-Ordner geprüft) – es wurde nichts geändert.`);
  }
  const stats = sessionStats(key, ticket.startedAt);
  const analysis = formatSessionReport(stats, { startedAt: ticket.startedAt, endedAt: Date.now(), repos });
  return { repos, stats, analysis };
}

// Returns 'sent', 'discarded' or 'cancelled'. Throws on invalid files, Git or JIRA errors (shown by the caller).
async function sendResult(storageRoot, globalState, key, { loadContext = actions.loadIssueContext, gitOps = jiraGit, sessionStats = collectSessionStats } = {}) {
  const ticket = getStartedTickets(globalState)[key];
  if (!ticket) throw new Error(`${key} wurde nicht über „🚀 Umsetzen“ gestartet – Ergebnisse werden nur für gestartete Vorgänge gesendet.`);
  const result = readResult(storageRoot, key);
  if (ticket.questionsOnly && result.type !== 'questions') {
    throw new Error(`${key} war beim Start noch nicht freigegeben – erlaubt ist nur eine Rückfrage, kein Abschluss.`);
  }
  const ctx = await loadContext(key, { withTransitions: result.type === 'completion' });
  const completion = result.type === 'completion' ? await prepareCompletion(key, ticket, gitOps, sessionStats) : null;
  const plan = buildPlan(ctx, result, ticket, completion ? completion.analysis : '');
  if (completion) {
    plan.info.push(gitOps.describeRepos(completion.repos, key));
    if (!completion.stats.sessions) plan.warnings.push(`Keine Copilot-Session zu ${key} seit dem Start gefunden – die KI-Analyse enthält nur die Arbeitszeit.`);
  }
  const choice = await vscode.window.showWarningMessage(`${TYPE_LABELS[result.type]} zu ${key} an JIRA senden?`, { modal: true, detail: actions.formatPlanText(plan) }, 'Senden', 'Ergebnis verwerfen');
  if (choice === 'Ergebnis verwerfen') {
    archiveResult(storageRoot, key, 'verworfen');
    return 'discarded';
  }
  if (choice !== 'Senden') return 'cancelled';
  // Push first so the branch named in the comment exists; switch back only after JIRA, so a retry still finds the repositories.
  if (completion) await gitOps.pushBranches(completion.repos, key);
  const done = await actions.executePlan(plan, ctx.conn, ctx.me);
  archiveResult(storageRoot, key, 'gesendet');
  await clearStarted(globalState, key);
  if (completion) {
    try {
      await gitOps.switchToDefault(completion.repos);
    } catch (err) {
      throw new Error(`JIRA ist aktualisiert und ${key} gepusht, aber ${err.message}`);
    }
    done.push(`Branch ${key} gepusht (${completion.repos.map((r) => r.name).join(', ')})`);
  }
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
