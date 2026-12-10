'use strict';

// Git steps of "✅ Abschließen": find the repositories with the branch {KEY}, push it and switch back to the branch the
// developer came from (HEAD reflog; origin/HEAD is unreliable, e.g. stale "master" where everybody works on "dev").
// Only the extension runs these commands (execFile, no shell); the key is validated before it is used as an argument.

const { execFile } = require('child_process');
const path = require('path');
const { mapWithConcurrency } = require('./format');

const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;
const REMOTE = 'origin';

function git(dir, args) {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', dir, ...args], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        err.gitMessage = String(stderr || err.message).trim();
        reject(err);
      } else {
        resolve(String(stdout).trim());
      }
    });
  });
}

function gitError(repo, action, err) {
  return new Error(`${repo.name}: ${action} fehlgeschlagen – ${err.gitMessage || err.message}`);
}

function parseNumstat(out) {
  const stats = { files: 0, added: 0, removed: 0 };
  for (const line of out.split('\n')) {
    const m = line.match(/^(\d+|-)\t(\d+|-)\t/);
    if (!m) continue;
    stats.files += 1;
    if (m[1] !== '-') stats.added += Number(m[1]);
    if (m[2] !== '-') stats.removed += Number(m[2]);
  }
  return stats;
}

async function hasBranch(dir, key) {
  try {
    await git(dir, ['show-ref', '--verify', '--quiet', `refs/heads/${key}`]);
    return true;
  } catch {
    // Exit 1 = branch missing, 128 = no Git repository: both simply mean "not affected".
    return false;
  }
}

// The branch the developer came from: latest "checkout: moving from <branch> to {KEY}" in the HEAD reflog.
async function sourceBranch(repo, key) {
  const log = await git(repo.dir, ['reflog', '--format=%gs', 'HEAD']);
  for (const line of log.split('\n')) {
    const m = line.match(/^checkout: moving from (\S+) to (\S+)$/);
    if (!m || m[2] !== key || m[1] === key) continue;
    try {
      await git(repo.dir, ['show-ref', '--verify', '--quiet', `refs/heads/${m[1]}`]);
      return m[1];
    } catch {
      // commit id or deleted branch: keep looking further back
    }
  }
  throw new Error(`${repo.name}: Ausgangs-Branch von ${key} nicht ermittelbar (kein Wechsel auf ${key} im Reflog). Bitte selbst zurückwechseln und pushen – es wurde nichts geändert.`);
}

async function inspectRepo(dir, key) {
  const top = path.resolve(await git(dir, ['rev-parse', '--show-toplevel']));
  const repo = { dir, top, name: path.basename(dir) };
  const current = await git(dir, ['branch', '--show-current']);
  const ahead = Number(await git(dir, ['rev-list', '--count', key, '--not', `--remotes=${REMOTE}`]));
  if (current !== key && !ahead) return null;
  const defaultBranch = await sourceBranch(repo, key);
  if (current === key) {
    const dirty = await git(dir, ['status', '--porcelain', '--untracked-files=no']);
    if (dirty) throw new Error(`${repo.name}: nicht committete Änderungen auf ${key}. Bitte erst committen oder verwerfen – es wurde nichts geändert.`);
  }
  const diff = parseNumstat(await git(dir, ['diff', '--numstat', `${defaultBranch}...${key}`]));
  return { ...repo, current, ahead, defaultBranch, diff, switchBack: current === key };
}

// Candidates: the ticket's project folder and all workspace folders (modules and globalservices are opened as folders).
async function findTicketRepos(key, dirs) {
  if (!KEY_RE.test(String(key))) throw new Error(`Ungültiger Vorgangsschlüssel für Git: ${String(key).slice(0, 40)}`);
  const unique = [...new Map(dirs.filter(Boolean).map((d) => [path.resolve(d).toLowerCase(), path.resolve(d)])).values()];
  const withBranch = (await mapWithConcurrency(unique, 8, async (dir) => ((await hasBranch(dir, key)) ? dir : null))).filter(Boolean);
  const repos = (await mapWithConcurrency(withBranch, 8, (dir) => inspectRepo(dir, key))).filter(Boolean);
  const seen = new Set();
  return repos.filter((r) => {
    const id = r.top.toLowerCase();
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

async function pushBranches(repos, key) {
  for (const repo of repos) {
    try {
      await git(repo.dir, ['push', '--set-upstream', REMOTE, `refs/heads/${key}:refs/heads/${key}`]);
    } catch (err) {
      throw gitError(repo, `Push von ${key}`, err);
    }
  }
}

async function switchToDefault(repos) {
  for (const repo of repos.filter((r) => r.switchBack)) {
    try {
      await git(repo.dir, ['checkout', repo.defaultBranch]);
    } catch (err) {
      throw gitError(repo, `Wechsel auf ${repo.defaultBranch}`, err);
    }
  }
}

function describeRepos(repos, key) {
  const names = repos.map((r) => (r.switchBack ? `${r.name} (danach → ${r.defaultBranch})` : r.name));
  return `Git: Branch ${key} pushen in ${names.join(', ')}`;
}

module.exports = { findTicketRepos, pushBranches, switchToDefault, describeRepos, parseNumstat };
