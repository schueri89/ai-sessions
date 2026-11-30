'use strict';

// Aggregator for all session providers (Claude Code, Google Antigravity).

const fs = require('fs');
const path = require('path');
const claude = require('./providers/claude');
const antigravity = require('./providers/antigravity');
const copilot = require('./providers/copilot');
const codex = require('./providers/codex');
const cline = require('./providers/cline');
const { getQuotaSummary } = require('./quota');

const PROVIDERS = { claude, antigravity, copilot, codex, cline };
const PROVIDER_KEYS = ['claude', 'antigravity', 'copilot', 'codex', 'cline'];

async function readProviderSessions(provider, options = {}) {
  const mod = PROVIDERS[provider];
  if (!mod || typeof mod.readSessions !== 'function') return [];
  try {
    return await mod.readSessions(options);
  } catch (err) {
    console.error(`[session-dashboard] ${provider} readSessions failed:`, err);
    return [];
  }
}

async function readSessions(enabledProviders = {}, options = {}) {
  const tasks = [];
  for (const key of PROVIDER_KEYS) {
    if (enabledProviders[key] !== false) {
      tasks.push(readProviderSessions(key, options));
    }
  }
  const results = await Promise.all(tasks);
  return results.flat();
}

function watchEntries(enabledProviders = {}) {
  const claudeEnabled = enabledProviders.claude !== false;
  const agEnabled = enabledProviders.antigravity !== false;
  const cpEnabled = enabledProviders.copilot !== false;
  const cxEnabled = enabledProviders.codex !== false;
  const clEnabled = enabledProviders.cline !== false;

  const entries = [];
  const add = (provider, target, recursive = false) => {
    if (target) entries.push({ provider, target, recursive });
  };

  if (claudeEnabled) {
    try {
      add('claude', claude.sessionsDir());
    } catch {}
  }
  if (agEnabled) {
    try {
      add('antigravity', antigravity.dbPath());
      const agWal = path.join(antigravity.antigravityDir(), 'conversation_summaries.db-wal');
      if (fs.existsSync(agWal)) add('antigravity', agWal);
    } catch {}
  }
  if (cpEnabled) {
    try {
      add('copilot', copilot.dbPath());
      const cpWal = path.join(copilot.copilotDir(), 'session-store.db-wal');
      if (fs.existsSync(cpWal)) add('copilot', cpWal);
      add('copilot', copilot.cliDbPath());
      const cliDir = copilot.cliSessionStateDir();
      if (fs.existsSync(cliDir)) add('copilot', cliDir, true);
    } catch {}
  }
  if (cxEnabled) {
    try {
      const cPath = codex.dbPath();
      add('codex', cPath);
      const cxWal = cPath + '-wal';
      if (fs.existsSync(cxWal)) add('codex', cxWal);
      const sDir = codex.sessionsDir();
      if (fs.existsSync(sDir)) add('codex', sDir);
    } catch {}
  }
  if (clEnabled) {
    try {
      const clPath = cline.dbPath();
      add('cline', clPath);
      const clWal = clPath + '-wal';
      if (fs.existsSync(clWal)) add('cline', clWal);
      const sDir = cline.sessionsDir();
      if (fs.existsSync(sDir)) add('cline', sDir);
    } catch {}
  }
  return entries;
}

function watchTargets(enabledProviders = {}) {
  return watchEntries(enabledProviders).map((e) => e.target);
}

module.exports = {
  PROVIDER_KEYS,
  readProviderSessions,
  readSessions,
  watchEntries,
  watchTargets,
  getQuotaSummary,
  // Backward compatibility exports for Claude Code helpers (transcripts.js, history.js)
  claudeDir: claude.claudeDir,
  sessionsDir: claude.sessionsDir,
  antigravityDir: antigravity.antigravityDir,
  antigravityDbPath: antigravity.dbPath,
  copilotDir: copilot.copilotDir,
  copilotDbPath: copilot.dbPath,
  codexDir: codex.codexDir,
  codexDbPath: codex.dbPath,
  clineDir: cline.clineDir,
  clineDbPath: cline.dbPath
};
