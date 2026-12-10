'use strict';

// Ticket implementation via Copilot: full issue details incl. attachments, prompt building and the fixed JIRA write actions
// (questions, start, completion). Every URL is built from the credentials file and a validated key, never taken from outside.

const fs = require('fs');
const https = require('https');
const path = require('path');
const vscode = require('vscode');
const { getReleasesConfig, readCredentials, requestJson } = require('./jiraReleases');
const { resolveAccount, getMyIssuesConfig } = require('./jiraMyIssues');
const { adfToMarkdown, markdownToAdf } = require('./jiraAdf');

const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;
const FIELD_RE = /^[\w.-]+$/;
const BASE_FIELDS = ['summary', 'description', 'status', 'issuetype', 'priority', 'reporter', 'assignee', 'parent', 'subtasks', 'issuelinks', 'attachment', 'fixVersions', 'labels'];
const DEFAULT_FIELDS = {
  itContact: 'customfield_10054',
  businessContact: 'customfield_10060',
  reviewer: 'customfield_10056',
  testInstructions: 'customfield_10071',
  deployInstructions: 'customfield_10045'
};
const DEFAULT_STATUS_NAMES = {
  readyForDevelopment: 'Ready for Development',
  inDevelopment: 'In Development',
  codereview: 'Codereview',
  needsBugfix: 'Needs Bugfix'
};
const MAX_TOTAL_ATTACHMENT_BYTES = 50 * 1024 * 1024;
const MAX_TEXT_ATTACHMENT_CHARS = 20000;
const MAX_REDIRECTS = 3;
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp']);
const TEXT_EXT = new Set(['txt', 'md', 'csv', 'tsv', 'json', 'xml', 'html', 'htm', 'log', 'sql', 'cfm', 'cfc', 'cfml', 'js', 'ts', 'css', 'scss', 'ini', 'yml', 'yaml', 'properties', 'sh', 'ps1', 'bat', 'java', 'py', 'php']);
const FOOTER_PREFIX = '🤖 Mit GitHub Copilot erstellt, geprüft von ';
// Default content of empty rich text fields in our JIRA ("Please add") counts as empty.
const PLACEHOLDER_VALUES = new Set(['please add']);

function getIssueActionsConfig() {
  const rel = getReleasesConfig();
  const cfg = vscode.workspace.getConfiguration('sessionDashboard.myIssues');
  const fields = { ...DEFAULT_FIELDS, ...(cfg.get('fields', DEFAULT_FIELDS) || {}) };
  const statusNames = { ...DEFAULT_STATUS_NAMES, ...(cfg.get('statusNames', DEFAULT_STATUS_NAMES) || {}) };
  const extraFields = [].concat(cfg.get('extraFields', []) || []).map((s) => String(s || '').trim()).filter(Boolean);
  for (const id of [rel.developerField, ...Object.values(fields), ...extraFields]) {
    if (!FIELD_RE.test(String(id || ''))) throw new Error(`Ungültige JIRA-Feld-ID '${id}' (z. B. customfield_10054) in den Einstellungen von 'Vorgänge' bzw. 'sessionDashboard.releases.developerField'.`);
  }
  for (const [k, v] of Object.entries(statusNames)) {
    if (!String(v || '').trim()) throw new Error(`Statusname '${k}' fehlt in 'sessionDashboard.myIssues.statusNames'.`);
  }
  const projectMap = cfg.get('projectMap', {}) || {};
  return {
    user: getMyIssuesConfig().user,
    credentialsFile: rel.credentialsFile,
    projects: rel.projects,
    developerField: rel.developerField,
    fields,
    statusNames,
    statusChanges: Boolean(cfg.get('statusChanges', false)),
    extraFields,
    maxPromptComments: Math.max(0, Math.floor(Number(cfg.get('maxPromptComments', 20)))),
    maxAttachmentBytes: Math.max(1, Number(cfg.get('maxAttachmentMB', 10))) * 1024 * 1024,
    projectMap: typeof projectMap === 'object' && !Array.isArray(projectMap) ? projectMap : {},
    implementPrompt: String(cfg.get('implementPrompt', '') || '')
  };
}

function assertIssueKey(key, projects) {
  if (typeof key !== 'string' || !KEY_RE.test(key)) throw new Error(`Ungültiger JIRA-Vorgangsschlüssel: ${String(key).slice(0, 40)}`);
  const project = key.split('-')[0];
  if (projects && projects.length && !projects.includes(project)) {
    throw new Error(`Das JIRA-Projekt ${project} ist nicht freigegeben ('sessionDashboard.releases.projects').`);
  }
  return key;
}

function connect(cfg) {
  if (!cfg.credentialsFile) throw new Error("Keine JIRA-Zugangsdatei hinterlegt ('sessionDashboard.releases.credentialsFile').");
  return readCredentials(cfg.credentialsFile);
}

function issueApiUrl(conn, key, suffix = '') {
  return `${conn.baseUrl}/rest/api/3/issue/${encodeURIComponent(key)}${suffix}`;
}

function toUser(value) {
  const u = Array.isArray(value) ? value[0] : value;
  return u && u.accountId ? { accountId: String(u.accountId), displayName: String(u.displayName || u.accountId) } : null;
}

function fieldText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map(fieldText).filter(Boolean).join(', ');
  if (v.type === 'doc') return adfToMarkdown(v);
  return String(v.displayName || v.value || v.name || v.key || '').trim() || JSON.stringify(v);
}

function instructionText(v) {
  const text = fieldText(v);
  return PLACEHOLDER_VALUES.has(text.toLowerCase()) ? '' : text;
}

function normalizeIssueDetails(issue, comments, baseUrl, cfg) {
  const f = issue.fields || {};
  const names = issue.names || {};
  const key = String(issue.key || '');
  const status = f.status || {};
  return {
    key,
    url: `${baseUrl}/browse/${encodeURIComponent(key)}`,
    summary: String(f.summary || ''),
    status: String(status.name || ''),
    statusCategory: String((status.statusCategory && status.statusCategory.key) || 'new'),
    type: f.issuetype ? String(f.issuetype.name || '') : '',
    priority: f.priority ? String(f.priority.name || '') : '',
    assignee: toUser(f.assignee),
    roles: {
      reporter: toUser(f.reporter),
      itContact: toUser(f[cfg.fields.itContact]),
      businessContact: toUser(f[cfg.fields.businessContact]),
      developer: toUser(f[cfg.developerField]),
      reviewer: toUser(f[cfg.fields.reviewer])
    },
    description: adfToMarkdown(f.description),
    testInstructions: instructionText(f[cfg.fields.testInstructions]),
    deployInstructions: instructionText(f[cfg.fields.deployInstructions]),
    parent: f.parent ? { key: String(f.parent.key || ''), summary: String((f.parent.fields && f.parent.fields.summary) || '') } : null,
    subtasks: (f.subtasks || []).map((s) => ({
      key: String(s.key || ''),
      summary: String((s.fields && s.fields.summary) || ''),
      status: String((s.fields && s.fields.status && s.fields.status.name) || '')
    })),
    links: (f.issuelinks || []).map((l) => {
      const other = l.outwardIssue || l.inwardIssue;
      if (!other) return null;
      const type = l.type || {};
      return {
        relation: String((l.outwardIssue ? type.outward : type.inward) || type.name || ''),
        key: String(other.key || ''),
        summary: String((other.fields && other.fields.summary) || ''),
        status: String((other.fields && other.fields.status && other.fields.status.name) || '')
      };
    }).filter(Boolean),
    fixVersions: (f.fixVersions || []).map((v) => String((v && v.name) || '')).filter(Boolean),
    labels: (f.labels || []).map(String),
    attachments: (f.attachment || []).map((a) => ({
      id: String(a.id || ''),
      filename: String(a.filename || 'datei'),
      mimeType: String(a.mimeType || ''),
      size: Number(a.size) || 0,
      created: String(a.created || ''),
      author: String((a.author && a.author.displayName) || '')
    })),
    comments: comments.map((c) => ({
      id: String(c.id || ''),
      author: String((c.author && c.author.displayName) || 'Unbekannt'),
      created: String(c.created || ''),
      body: adfToMarkdown(c.body)
    })),
    extra: cfg.extraFields.map((id) => ({ id, name: String(names[id] || id), value: fieldText(f[id]) })).filter((x) => x.value)
  };
}

async function fetchAllComments(conn, key) {
  const out = [];
  for (;;) {
    const qs = new URLSearchParams([['startAt', String(out.length)], ['maxResults', '100'], ['orderBy', 'created']]);
    const page = await requestJson(`${issueApiUrl(conn, key, '/comment')}?${qs}`, conn.authString);
    const batch = page.comments || [];
    out.push(...batch);
    if (!batch.length || out.length >= Number(page.total || 0)) return out;
  }
}

async function fetchIssueDetails(key, cfg, conn) {
  assertIssueKey(key, cfg.projects);
  const ids = [...new Set([...BASE_FIELDS, cfg.developerField, ...Object.values(cfg.fields), ...cfg.extraFields])];
  const qs = new URLSearchParams([['fields', ids.join(',')], ['expand', 'names']]);
  const issue = await requestJson(`${issueApiUrl(conn, key)}?${qs}`, conn.authString);
  const comments = await fetchAllComments(conn, key);
  return normalizeIssueDetails(issue, comments, conn.baseUrl, cfg);
}

// The JIRA account of the credentials file writes the comments (sender); it may be a technical account.
async function fetchMyself(conn) {
  const me = toUser(await requestJson(`${conn.baseUrl}/rest/api/3/myself`, conn.authString));
  if (!me) throw new Error('JIRA liefert keinen Benutzer zum Auth-String (/myself).');
  return me;
}

// The developer working in VS Code ("me" for roles, assignment and footer) is the user from 'sessionDashboard.myIssues.user'.
async function fetchDeveloperAccount(conn, cfg) {
  if (!cfg.user) throw new Error("Kein JIRA-Benutzer hinterlegt. Bitte deine E-Mail-Adresse oder Account-ID in 'sessionDashboard.myIssues.user' eintragen.");
  return resolveAccount(conn.baseUrl, conn.authString, cfg.user);
}

async function getTransitions(conn, key) {
  const data = await requestJson(issueApiUrl(conn, key, '/transitions'), conn.authString);
  return (data.transitions || []).map((t) => ({ id: String(t.id), name: String(t.name || ''), to: String((t.to && t.to.name) || '') }));
}

// --- Attachments ---------------------------------------------------------------------------------------------------

function attachmentKind(a) {
  const ext = path.extname(a.filename).slice(1).toLowerCase();
  if (IMAGE_EXT.has(ext)) return 'image';
  if (TEXT_EXT.has(ext) || /^text\//.test(a.mimeType)) return 'text';
  return 'other';
}

// Attachment names come from third parties: no path separators, no control characters, always prefixed with the id.
function safeFileName(id, filename) {
  const base = String(filename || 'datei').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\.{2,}/g, '_').slice(0, 120);
  return `${id}-${base}`;
}

// JIRA redirects attachment downloads to the Atlassian media host; the login is only ever sent to the JIRA origin itself.
function isAllowedDownloadUrl(url, jiraOrigin) {
  return url.protocol === 'https:' && (url.origin === jiraOrigin || /(^|\.)atlassian\.(com|net)$/.test(url.hostname));
}

function fetchBinary(url, conn, maxBytes, hops = 0) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const jiraOrigin = new URL(conn.baseUrl).origin;
    const headers = { Accept: '*/*' };
    if (target.origin === jiraOrigin) headers.Authorization = `Basic ${conn.authString}`;
    const req = https.request(target, { method: 'GET', headers, timeout: 60000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
        res.resume();
        const next = new URL(String(res.headers.location || ''), target);
        if (hops >= MAX_REDIRECTS) {
          reject(new Error(`Zu viele Weiterleitungen beim Laden eines Anhangs (${target.pathname}).`));
        } else if (!isAllowedDownloadUrl(next, jiraOrigin)) {
          reject(new Error(`Weiterleitung auf nicht erlaubten Host ${next.host} beim Laden eines Anhangs abgelehnt.`));
        } else {
          resolve(fetchBinary(next.href, conn, maxBytes, hops + 1));
        }
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Anhang nicht ladbar (HTTP ${res.statusCode}, ${target.pathname}).`));
        return;
      }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) res.destroy(new Error(`Anhang größer als ${formatSize(maxBytes)} (${target.pathname}).`));
        else chunks.push(c);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Zeitüberschreitung beim Laden eines Anhangs.')));
    req.on('error', reject);
    req.end();
  });
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

async function downloadAttachments(details, targetDir, conn, { maxFileBytes, maxTotalBytes = MAX_TOTAL_ATTACHMENT_BYTES, onProgress } = {}) {
  const dir = path.resolve(targetDir);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const out = [];
  let total = 0;
  for (const [i, a] of details.attachments.entries()) {
    if (!/^\d+$/.test(a.id)) throw new Error(`Ungültige Anhang-ID von JIRA: ${a.id}`);
    if (onProgress) onProgress(i + 1, details.attachments.length, a.filename);
    const kind = attachmentKind(a);
    if (a.size > maxFileBytes) {
      out.push({ ...a, kind, skipped: `größer als ${formatSize(maxFileBytes)}` });
      continue;
    }
    if (total + a.size > maxTotalBytes) {
      out.push({ ...a, kind, skipped: `Gesamtgrenze von ${formatSize(maxTotalBytes)} erreicht` });
      continue;
    }
    const file = path.join(dir, safeFileName(a.id, a.filename));
    if (path.dirname(file) !== dir) throw new Error(`Unzulässiger Anhang-Dateiname: ${a.filename}`);
    const data = await fetchBinary(`${conn.baseUrl}/rest/api/3/attachment/content/${a.id}`, conn, maxFileBytes);
    fs.writeFileSync(file, data);
    total += data.length;
    const entry = { ...a, kind, path: file };
    if (kind === 'text') {
      const text = data.toString('utf8').replace(/^\uFEFF/, '');
      entry.text = text.slice(0, MAX_TEXT_ATTACHMENT_CHARS);
      entry.truncated = text.length > MAX_TEXT_ATTACHMENT_CHARS;
    }
    out.push(entry);
  }
  return out;
}

// --- Prompt --------------------------------------------------------------------------------------------------------

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatDate(d) {
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function codeFence(text, lang = '') {
  const fence = '`'.repeat(Math.max(3, ...(String(text).match(/`+/g) || []).map((s) => s.length + 1)));
  return `${fence}${lang}\n${text}\n${fence}`;
}

// Third-party text must not be able to close (or fake) the ticket block.
function escapeTicketTags(text) {
  return String(text).replace(/<(\/?)jira-ticket/gi, '&lt;$1jira-ticket');
}

function renderAttachment(a) {
  const meta = `${a.filename} (${formatSize(a.size)}${a.mimeType ? ', ' + a.mimeType : ''})`;
  if (a.skipped) return `- ⚠️ ${meta} – nicht geladen: ${a.skipped}`;
  if (!a.path) return `- 📎 ${meta} – nicht heruntergeladen`;
  if (a.kind === 'image') return `- 🖼️ ${meta} – als Bild an den Chat angehängt; Datei: \`${a.path}\``;
  if (a.kind === 'text') {
    return `- 📄 ${meta} – Inhalt${a.truncated ? ` (gekürzt auf ${MAX_TEXT_ATTACHMENT_CHARS.toLocaleString('de-DE')} Zeichen)` : ''}; Datei: \`${a.path}\`\n\n` +
      codeFence(a.text, path.extname(a.filename).slice(1).toLowerCase());
  }
  return `- 📎 ${meta} – nicht automatisch gelesen, bei Bedarf selbst öffnen: \`${a.path}\``;
}

function renderTicketBlock(details, attachments, { maxComments = Infinity, fullTicketFile = '' } = {}) {
  const r = details.roles;
  const name = (u) => (u ? u.displayName : '–');
  const out = [
    `# ${details.key}: ${details.summary}`,
    '',
    `- Typ: ${details.type || '–'} · Status: ${details.status || '–'} · Priorität: ${details.priority || '–'}`,
    `- Autor: ${name(r.reporter)} · IT-Ansprechpartner: ${name(r.itContact)} · Fachabteilung-Ansprechpartner: ${name(r.businessContact)}`,
    `- Entwickler: ${name(r.developer)} · Codereviewer/in: ${name(r.reviewer)} · Zugewiesen: ${name(details.assignee)}`
  ];
  if (details.fixVersions.length) out.push(`- Lösungsversionen: ${details.fixVersions.join(', ')}`);
  if (details.labels.length) out.push(`- Labels: ${details.labels.join(', ')}`);
  if (details.parent) out.push(`- Übergeordnet: ${details.parent.key} „${details.parent.summary}“`);
  out.push('', '## Beschreibung', '', details.description || '_(keine Beschreibung)_');
  if (details.subtasks.length) {
    out.push('', '## Unteraufgaben', '', ...details.subtasks.map((s) => `- ${s.key} „${s.summary}“ (${s.status})`));
  }
  if (details.links.length) {
    out.push('', '## Verknüpfte Vorgänge', '', ...details.links.map((l) => `- ${l.relation}: ${l.key} „${l.summary}“ (${l.status})`));
  }
  if (details.testInstructions) out.push('', '## Bisherige Test-Anweisung', '', details.testInstructions);
  if (details.deployInstructions) out.push('', '## Bisherige Deploy-Anweisung', '', details.deployInstructions);
  for (const x of details.extra) out.push('', `## ${x.name}`, '', x.value);

  const all = details.comments;
  const shown = all.length > maxComments ? all.slice(all.length - maxComments) : all;
  out.push('', `## Kommentare (${all.length}, älteste zuerst)`);
  if (shown.length < all.length) {
    out.push('', `_${all.length - shown.length} ältere Kommentare ausgelassen – der vollständige Vorgang mit allen Kommentaren steht in \`${fullTicketFile}\`._`);
  }
  if (!all.length) out.push('', '_(keine Kommentare)_');
  for (const c of shown) out.push('', `### ${c.author} – ${formatDateTime(c.created)}`, '', c.body || '_(leer)_');

  const list = attachments || details.attachments;
  out.push('', `## Anhänge (${list.length})`, '');
  out.push(list.length ? list.map(renderAttachment).join('\n') : '_(keine Anhänge)_');
  return `<jira-ticket key="${details.key}">\n${escapeTicketTags(out.join('\n'))}\n</jira-ticket>`;
}

function buildImplementPrompt(template, details, attachments, { projectDir, mode, maxComments, resultFile, ticketFile }) {
  const tpl = String(template || '').trim();
  if (!tpl) throw new Error("Kein Umsetzungs-Prompt hinterlegt ('sessionDashboard.myIssues.implementPrompt').");
  if (!tpl.includes('{resultFile}')) throw new Error("Der Umsetzungs-Prompt muss den Platzhalter {resultFile} enthalten ('sessionDashboard.myIssues.implementPrompt').");
  const values = {
    key: details.key,
    title: escapeTicketTags(details.summary.replace(/\s+/g, ' ').trim()),
    url: details.url,
    status: details.status,
    projectDir,
    resultFile,
    ticketFile,
    mode: { rework: 'Nacharbeit', questionsOnly: 'Nur Vollständigkeitsprüfung (Vorgang ist noch nicht freigegeben – keine Umsetzung, höchstens Rückfragen)' }[mode] || 'Neu-Umsetzung'
  };
  // Single pass per template part: text inserted from the ticket is never scanned for placeholders again.
  const fill = (part) => part.replace(/\{(key|title|url|status|projectDir|mode|resultFile|ticketFile)\}/g, (_, k) => values[k]);
  const block = renderTicketBlock(details, attachments, { maxComments, fullTicketFile: ticketFile });
  const parts = tpl.split('{ticket}').map(fill);
  return parts.length > 1 ? parts.join(block) : `${parts[0]}\n\n${block}`;
}

// --- Write actions -------------------------------------------------------------------------------------------------

function sameStatus(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function findTransitionTo(transitions, statusName) {
  const t = transitions.find((x) => sameStatus(x.to, statusName));
  if (!t) {
    const targets = [...new Set(transitions.map((x) => x.to))].join(', ') || 'keine';
    throw new Error(`Der Status „${statusName}“ ist vom aktuellen Status aus nicht erreichbar. Mögliche Ziele: ${targets}.`);
  }
  return t;
}

// Recipients come from the issue's role fields only; me is not mentioned (except entries marked `always`), duplicates are merged.
function collectMentions(entries, me) {
  const map = new Map();
  for (const { user, role, always } of entries) {
    if (!user || (!always && me && user.accountId === me.accountId)) continue;
    if (!map.has(user.accountId)) map.set(user.accountId, { ...user, roles: [] });
    map.get(user.accountId).roles.push(role);
  }
  return [...map.values()];
}

function newPlan(action, title, details) {
  return { action, title, key: details.key, url: details.url, summary: details.summary, sender: '', mentions: [], comment: '', fieldUpdates: [], assignTo: null, transitions: [], warnings: [], info: [] };
}

function cleanList(list, label) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new Error(`'${label}' muss eine Liste sein.`);
  return list.map((q) => String(q || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function requireText(value, label) {
  const text = String(value || '').trim();
  if (!text) throw new Error(`'${label}' darf nicht leer sein.`);
  return text;
}

function planAskQuestions(details, me, input) {
  const business = cleanList(input.businessQuestions, 'businessQuestions');
  const technical = cleanList(input.technicalQuestions, 'technicalQuestions');
  if (!business.length && !technical.length) throw new Error('Keine Fragen übergeben (businessQuestions/technicalQuestions).');
  const plan = newPlan('askQuestions', `Rückfrage zu ${details.key}`, details);
  const { roles } = details;
  if (!roles.itContact) plan.warnings.push('Kein IT-Ansprechpartner im Vorgang eingetragen.');
  const entries = [{ user: roles.itContact, role: 'IT-Ansprechpartner' }];
  if (business.length) {
    if (roles.businessContact) {
      entries.push({ user: roles.businessContact, role: 'Fachabteilung-Ansprechpartner' });
    } else {
      entries.push({ user: roles.reporter, role: 'Autor' });
      plan.warnings.push('Kein Fachabteilung-Ansprechpartner eingetragen – fachliche Fragen gehen an den Autor.');
    }
  }
  plan.mentions = collectMentions(entries, me);
  if (!plan.mentions.length) plan.warnings.push('Niemand wird per Erwähnung benachrichtigt.');
  const numbered = (qs) => qs.map((q, i) => `${i + 1}. ${q}`).join('\n');
  const parts = [`Zur Umsetzung von ${details.key} fehlen noch folgende Informationen:`];
  if (business.length) parts.push('## Fachliche Fragen', numbered(business));
  if (technical.length) parts.push('## Technische Fragen', numbered(technical));
  parts.push('Bitte direkt hier im Vorgang antworten. Danke!');
  plan.comment = parts.join('\n\n');
  return plan;
}

// Path to Codereview: directly if JIRA offers it, otherwise via In Development (e.g. from Ready for Development).
// Follow-up steps carry no id; executePlan looks them up after the previous step.
function codereviewPath(status, transitions, names) {
  const direct = transitions.find((t) => sameStatus(t.to, names.codereview));
  if (direct) return [{ ...direct, from: status }];
  const viaDev = transitions.find((t) => sameStatus(t.to, names.inDevelopment));
  if (!viaDev) findTransitionTo(transitions, names.codereview);
  return [{ ...viaDev, from: status }, { id: null, name: '', to: names.codereview, from: viaDev.to }];
}

function mergeFieldUpdate(plan, label, fieldId, oldValue, newValue, isRework) {
  let value = newValue;
  if (oldValue) {
    if (isRework) {
      value = `${oldValue}\n\n---\n\n**Nacharbeit vom ${formatDate(new Date())}:**\n\n${newValue}`;
      if (/\[(Bild\/Anhang|nicht darstellbar)/.test(oldValue)) plan.warnings.push(`${label}: Bilder bzw. Sonderelemente im bisherigen Inhalt bleiben nur als Platzhalter erhalten.`);
    } else {
      plan.warnings.push(`${label} ist bereits befüllt und wird überschrieben.`);
    }
  }
  plan.fieldUpdates.push({ label, fieldId, oldValue, newValue: value });
}

// Without a Codereviewer/in the developer of the issue does the review.
function resolveReviewer(roles) {
  if (roles.reviewer) return { user: roles.reviewer, role: 'Codereviewer/in', fallback: false };
  if (roles.developer) return { user: roles.developer, role: 'Entwickler', fallback: true };
  return null;
}

function planCompleteImplementation(details, me, input, cfg, transitions, { isRework = false, analysis = '' } = {}) {
  const summary = requireText(input.summary, 'summary');
  const testInstructions = requireText(input.testInstructions, 'testInstructions');
  const branch = requireText(input.branch, 'branch');
  const commits = cleanList(input.commits, 'commits');
  if (!commits.length) throw new Error("'commits' muss mindestens einen Commit enthalten.");
  const deployInstructions = String(input.deployInstructions || '').trim();
  const { roles } = details;
  const review = resolveReviewer(roles);
  if (!review) {
    throw new Error(`Im Vorgang ${details.key} ist weder eine Codereviewer/in noch ein Entwickler eingetragen. Bitte eines der Felder pflegen – es wurde nichts geändert.`);
  }
  const reviewer = review.user;
  const plan = newPlan('completeImplementation', `Umsetzung von ${details.key} abschließen`, details);
  if (review.fallback) plan.warnings.push(`Keine Codereviewer/in eingetragen – das Codereview geht an den Entwickler ${reviewer.displayName}.`);
  if (reviewer.accountId === me.accountId) plan.warnings.push(`Selbst-Review: Du bist selbst als ${review.role} für das Codereview eingetragen.`);
  if (!roles.itContact) plan.warnings.push('Kein IT-Ansprechpartner im Vorgang eingetragen.');
  // The comment is written by the JIRA account of the credentials file, so the reviewer is mentioned even if it is me.
  plan.mentions = collectMentions([{ user: reviewer, role: review.role, always: true }, { user: roles.itContact, role: 'IT-Ansprechpartner' }], me);

  mergeFieldUpdate(plan, 'Test-Anweisung', cfg.fields.testInstructions, details.testInstructions, testInstructions, isRework);
  if (deployInstructions) mergeFieldUpdate(plan, 'Deploy-Anweisung', cfg.fields.deployInstructions, details.deployInstructions, deployInstructions, isRework);

  if (cfg.statusChanges) {
    if (!sameStatus(details.status, cfg.statusNames.codereview)) plan.transitions = codereviewPath(details.status, transitions, cfg.statusNames);
    if (!details.assignee || details.assignee.accountId !== reviewer.accountId) plan.assignTo = { ...reviewer, from: details.assignee };
  } else {
    plan.info.push("Status und Zuweisung bleiben unverändert ('sessionDashboard.myIssues.statusChanges' ist aus).");
  }

  const reviewBy = `${reviewer.displayName} (${review.fallback ? 'Entwickler, da keine Codereviewer/in eingetragen ist' : review.role})`;
  const parts = [
    isRework ? `Nacharbeit abgeschlossen – bitte erneut um Codereview durch ${reviewBy}.` : `Umsetzung abgeschlossen – bitte um Codereview durch ${reviewBy}.`,
    '## Zusammenfassung',
    summary,
    '## Branch & Commits',
    [`- Branch: \`${branch}\``, ...commits.map((c) => `- \`${c}\``)].join('\n'),
    '## Test',
    'Die Test-Anweisung steht im Feld „Test-Anweisung“.' + (deployInstructions ? ' Zusätzlich gibt es eine Deploy-Anweisung im Feld „Deploy-Anweisung“.' : '')
  ];
  if (analysis) parts.push('## KI-Analyse', analysis);
  plan.comment = parts.join('\n\n');
  return plan;
}

function isPlanEmpty(plan) {
  return !plan.comment && !plan.fieldUpdates.length && !plan.assignTo && !plan.transitions.length;
}

function planLines(plan) {
  const lines = [`Vorgang: ${plan.key} – ${plan.summary}`];
  if (plan.sender) lines.push(`Geschrieben als: ${plan.sender} (JIRA-Zugang aus der Zugangsdatei)`);
  if (plan.mentions.length) lines.push(`Benachrichtigt: ${plan.mentions.map((m) => `@${m.displayName} (${m.roles.join(', ')})`).join(', ')}`);
  if (plan.transitions.length) lines.push(`Status: ${[plan.transitions[0].from, ...plan.transitions.map((t) => t.to)].join(' → ')}`);
  if (plan.assignTo) lines.push(`Zuweisung: ${plan.assignTo.from ? plan.assignTo.from.displayName : 'niemand'} → ${plan.assignTo.displayName}`);
  for (const u of plan.fieldUpdates) lines.push(`Feld „${u.label}“: ${u.oldValue ? 'bisheriger Inhalt wird ersetzt/ergänzt' : 'wird neu befüllt'}`);
  for (const w of plan.warnings) lines.push(`⚠️ ${w}`);
  for (const i of plan.info) lines.push(`ℹ️ ${i}`);
  return lines;
}

function formatPlanText(plan) {
  const out = planLines(plan);
  for (const u of plan.fieldUpdates) out.push('', `Neuer Inhalt „${u.label}“:`, u.newValue);
  if (plan.comment) out.push('', 'Kommentar:', plan.comment);
  return out.join('\n');
}

// Fixed order: fields -> assignee -> status -> comment, so the comment only appears when everything else worked.
async function executePlan(plan, conn, me) {
  const done = [];
  const step = async (label, fn) => {
    try {
      await fn();
    } catch (err) {
      const state = done.length ? `bereits ausgeführt: ${done.join(', ')}` : 'es wurde nichts geändert';
      throw new Error(`${plan.key}: ${label} fehlgeschlagen (${state}). ${(err && err.message) || err}`);
    }
    done.push(label);
  };
  const auth = conn.authString;
  if (plan.fieldUpdates.length) {
    const fields = Object.fromEntries(plan.fieldUpdates.map((u) => [u.fieldId, markdownToAdf(u.newValue)]));
    await step(plan.fieldUpdates.map((u) => `Feld „${u.label}“`).join(' und ') + ' setzen', () => requestJson(issueApiUrl(conn, plan.key), auth, { method: 'PUT', body: { fields } }));
  }
  if (plan.assignTo) {
    await step(`Zuweisung an ${plan.assignTo.displayName}`, () => requestJson(issueApiUrl(conn, plan.key, '/assignee'), auth, { method: 'PUT', body: { accountId: plan.assignTo.accountId } }));
  }
  for (const t of plan.transitions) {
    await step(`Status → ${t.to}`, async () => {
      const id = t.id || findTransitionTo(await getTransitions(conn, plan.key), t.to).id;
      await requestJson(issueApiUrl(conn, plan.key, '/transitions'), auth, { method: 'POST', body: { transition: { id } } });
    });
  }
  if (plan.comment) {
    const body = markdownToAdf(plan.comment, { mentions: plan.mentions, footer: FOOTER_PREFIX + me.displayName });
    await step('Kommentar schreiben', () => requestJson(issueApiUrl(conn, plan.key, '/comment'), auth, { method: 'POST', body: { body } }));
  }
  return done;
}

// "🚀 Umsetzen" moves the issue to In Development as soon as Copilot starts; returns false if it is already there.
async function moveToInDevelopment(conn, details, cfg) {
  const target = cfg.statusNames.inDevelopment;
  if (sameStatus(details.status, target)) return false;
  const t = findTransitionTo(await getTransitions(conn, details.key), target);
  await requestJson(issueApiUrl(conn, details.key, '/transitions'), conn.authString, { method: 'POST', body: { transition: { id: t.id } } });
  return true;
}

// Fresh JIRA data for building a plan right before it is shown and executed.
async function loadIssueContext(key, { withTransitions = false } = {}) {
  const cfg = getIssueActionsConfig();
  assertIssueKey(key, cfg.projects);
  const conn = connect(cfg);
  const [details, me, sender] = await Promise.all([fetchIssueDetails(key, cfg, conn), fetchDeveloperAccount(conn, cfg), fetchMyself(conn)]);
  const transitions = withTransitions && cfg.statusChanges ? await getTransitions(conn, key) : [];
  return { cfg, conn, details, me, sender, transitions };
}

module.exports = {
  DEFAULT_FIELDS,
  DEFAULT_STATUS_NAMES,
  FOOTER_PREFIX,
  getIssueActionsConfig,
  assertIssueKey,
  connect,
  fetchIssueDetails,
  fetchMyself,
  fetchDeveloperAccount,
  getTransitions,
  normalizeIssueDetails,
  attachmentKind,
  safeFileName,
  downloadAttachments,
  renderTicketBlock,
  buildImplementPrompt,
  sameStatus,
  findTransitionTo,
  planAskQuestions,
  planCompleteImplementation,
  isPlanEmpty,
  formatPlanText,
  executePlan,
  moveToInDevelopment,
  loadIssueContext
};
