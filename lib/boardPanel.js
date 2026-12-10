'use strict';

// Board view in an editor tab: one column per state, one card per session.

const vscode = require('vscode');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FORMATS, buildApprovalExport } = require('./approvalExport');
const { version } = require('../package.json');
const { STATES, STATE_ORDER, describe, buildSessionColumns, resolveCompactLimit, resolveTokenLevel } = require('./format');
const { getProjectNamePrefixes, shortenProjectName } = require('./project');
const { CARD_ICONS, getOfficeStyles, getOfficeHtml, getOfficeClientScript } = require('./officeView');
const {
  normalizeDefaultTab, resolveSettingsCategory, buildSettingsSnapshot,
  updateSettingValue, resetSettingValue, browsePathForSetting,
  testJenkinsConnection, testJiraConnection,
  getSettingsStyles, getSettingsHtml, getSettingsClientScript
} = require('./settingsView');
const { getAllAnalytics, getSessionHistoryList } = require('./analytics');
const { fetchJenkinsJobs, fetchPipelineRuns, startPipeline, triggerPipelineStep, rerunPipelineStep, isJenkinsUrl } = require('./jenkins');
const { fetchReleases, fetchReleaseIssues, isJiraReleaseUrl } = require('./jiraReleases');
const { fetchMyIssues, isMyIssuesUrl } = require('./jiraMyIssues');
const {
  DEFAULT_STATUS_NAMES, getIssueActionsConfig, assertIssueKey, connect: connectJira, fetchIssueDetails, fetchDeveloperAccount,
  downloadAttachments, buildImplementPrompt, renderTicketBlock, sameStatus, moveToInDevelopment
} = require('./jiraIssueActions');
const { RESULT_FILE, TYPE_LABELS, ticketPaths, getStartedTickets, markStarted, readResult, listPendingResults, sendResult } = require('./jiraHandoff');

const JENKINS_FAVORITES_KEY = 'sessionDashboard.jenkins.favoritePipelines';
const JENKINS_OTHERS_COLLAPSED_KEY = 'sessionDashboard.jenkins.othersCollapsed';

function getViewModes() {
  const jenkinsEnabled = Boolean(vscode.workspace.getConfiguration('sessionDashboard.jenkins').get('enabled', false));
  const releasesEnabled = Boolean(vscode.workspace.getConfiguration('sessionDashboard.releases').get('enabled', false));
  const myIssuesEnabled = Boolean(vscode.workspace.getConfiguration('sessionDashboard.myIssues').get('enabled', false));
  const tasksEnabled = Boolean(vscode.workspace.getConfiguration('sessionDashboard.tasks').get('enabled', true));
  const auditsEnabled = Boolean(vscode.workspace.getConfiguration('sessionDashboard.audits').get('enabled', true));
  const logsEnabled = Boolean(vscode.workspace.getConfiguration('sessionDashboard.logs').get('enabled', true));
  const modes = ['board', 'office', 'analyse', 'history'];
  if (jenkinsEnabled) modes.push('jenkins');
  if (releasesEnabled) modes.push('releases');
  if (myIssuesEnabled) modes.push('myIssues');
  if (tasksEnabled) modes.push('tasks');
  if (auditsEnabled) modes.push('audits');
  if (logsEnabled) modes.push('logs');
  return modes;
}

function getDefaultTab() {
  const configured = normalizeDefaultTab(vscode.workspace.getConfiguration('sessionDashboard').get('defaultTab', 'sessions'));
  return getViewModes().includes(configured) ? configured : 'board';
}

const ICONS = {
  ...CARD_ICONS,
  search: '<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001c.03.04.062.078.098.115l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85a1.007 1.007 0 0 0-.115-.1zM12 6.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z"/></svg>',
  check: '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0z"/></svg>',
  undo: '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8 3a5 5 0 1 0 4.546 2.914.5.5 0 0 1 .908-.417A6 6 0 1 1 8 2v1z"/><path d="M8 4.5V1l3.5 2.5L8 4.5z"/></svg>',
  details: '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M16 8s-3-5.5-8-5.5S0 8 0 8s3 5.5 8 5.5S16 8 16 8zM1.173 8a13.133 13.133 0 0 1 1.66-2.043C4.12 4.668 5.88 3.5 8 3.5c2.12 0 3.879 1.168 5.168 2.457A13.133 13.133 0 0 1 14.828 8c-.058.087-.122.183-.195.288-.335.48-.83 1.12-1.465 1.755C11.879 11.332 10.119 12.5 8 12.5c-2.12 0-3.879-1.168-5.168-2.457A13.134 13.134 0 0 1 1.172 8z"/><path d="M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM7 8a1 1 0 1 1 2 0 1 1 0 0 1-2 0z"/></svg>',
  chat: '<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M14 1H2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2v3.5l4-3.5h6a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1zm0 9H7.59L5 12.27V10H2V2h12v8z"/></svg>',
  copy: '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M4 4v9h9V4H4zm1-1h7a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm-3 2v8a2 2 0 0 0 2 2h7v-1H4a1 1 0 0 1-1-1V5H2z"/></svg>'
};

function isBoardTab(tab) {
  if (!tab || !tab.input) return false;
  const viewType = tab.input.viewType;
  if (typeof viewType === 'string' && (viewType === 'sessionDashboard.board' || viewType.endsWith('sessionDashboard.board'))) {
    return true;
  }
  if (tab.label === 'AI Sessions' && typeof viewType === 'string') {
    return true;
  }
  return false;
}

class BoardPanel {
  constructor(model) {
    this.model = model;
    this.panel = null;
    this.pendingUpdate = false;
    this.pendingCompletedIds = [];
    this.onVisibilityChange = null;
    this.pendingSearch = '';
    this.viewMode = getDefaultTab();
    this.analyseFilter = 'all';
    this.analyseScope = 'today';
    this.jenkinsRequestSeq = 0;
    this.jenkinsWatcher = null;
    this.jenkinsData = null;
    this.releasesRequestSeq = 0;
    this.releasesWatcher = null;
    this.myIssuesRequestSeq = 0;
    this.tasksManager = null;
    this.auditManager = null;
    this.updateChecker = null;
    this.activeLogName = 'backup-sync.log';
    this.logLiveTimer = null;
    this.lastLogWatchKey = '';
    this.pendingSettingsCategory = '';
  }

  attach(panel) {
    this.panel = panel;
    this.panel.iconPath = vscode.Uri.joinPath(this.model.extensionUri, 'resources', 'icon.svg');
    this.panel.webview.options = { enableScripts: true };
    this.panel.webview.html = this.html();
    this.panel.webview.onDidReceiveMessage((msg) => {
      if (msg && msg.action === 'logError') {
        vscode.window.showErrorMessage(`[Dashboard Error] ${msg.message} (Zeile ${msg.lineno || '?'})`);
        console.error('[Dashboard Error]', msg);
        return;
      }
      if (msg && msg.action === 'ready') {
        this.update();
        this.sendAppUpdate();
        this.sendSettingsState();
        if (this.pendingSettingsCategory) {
          this.panel.webview.postMessage({ type: 'openSettings', category: this.pendingSettingsCategory });
          this.pendingSettingsCategory = '';
        }
        if (this.viewMode === 'logs') {
          this.sendLogs(this.activeLogName);
          this.startLogLivePolling();
        }
        return;
      }
      if (msg && msg.action === 'openAppUpdate') {
        if (this.updateChecker) this.updateChecker.openFromDashboard();
        return;
      }
      if (msg && msg.action === 'openOfficePopout') {
        vscode.commands.executeCommand('sessionDashboard.openOffice');
        return;
      }
      if (msg && msg.action === 'openSettings') {
        this.openSettings(msg.target);
        return;
      }
      if (msg && msg.action === 'requestSettings') {
        this.sendSettingsState();
        return;
      }
      if (msg && msg.action === 'updateSetting') {
        updateSettingValue(msg.key, msg.value)
          .then(() => {
            this.update();
            this.sendSettingsState();
            if (this.panel) this.panel.webview.postMessage({ type: 'settingsFeedback', ok: true, message: '✓ Gespeichert' });
          })
          .catch((err) => {
            const message = (err && err.message) || String(err);
            if (this.panel) this.panel.webview.postMessage({ type: 'settingsFeedback', ok: false, message });
          });
        return;
      }
      if (msg && msg.action === 'resetSetting') {
        resetSettingValue(msg.key)
          .then(() => {
            this.update();
            this.sendSettingsState();
            if (this.panel) this.panel.webview.postMessage({ type: 'settingsFeedback', ok: true, message: '↺ Zurückgesetzt' });
          })
          .catch((err) => {
            const message = (err && err.message) || String(err);
            if (this.panel) this.panel.webview.postMessage({ type: 'settingsFeedback', ok: false, message });
          });
        return;
      }
      if (msg && msg.action === 'browseSettingPath') {
        browsePathForSetting({ fullKey: msg.key, mapKey: msg.mapKey, mode: msg.mode })
          .then((res) => {
            if (!res) return;
            this.update();
            this.sendSettingsState();
            if (this.panel) this.panel.webview.postMessage({ type: 'settingsFeedback', ok: true, message: '✓ Pfad übernommen' });
          })
          .catch((err) => {
            const message = (err && err.message) || String(err);
            if (this.panel) this.panel.webview.postMessage({ type: 'settingsFeedback', ok: false, message });
          });
        return;
      }
      if (msg && msg.action === 'previewSoundValue') {
        if (this.model && this.model.soundNotifier && typeof msg.sound === 'string' && msg.sound !== 'none') {
          this.model.soundNotifier.previewSound(msg.sound);
        }
        return;
      }
      if (msg && msg.action === 'testJenkinsConnection') {
        const secrets = this.model && this.model.context && this.model.context.secrets;
        testJenkinsConnection(secrets)
          .then((result) => {
            if (this.panel) this.panel.webview.postMessage({ type: 'jenkinsTestResult', result });
          })
          .catch((err) => {
            if (this.panel) this.panel.webview.postMessage({ type: 'jenkinsTestResult', result: { ok: false, message: (err && err.message) || String(err) } });
          });
        return;
      }
      if (msg && msg.action === 'testJiraConnection') {
        testJiraConnection()
          .then((result) => {
            if (this.panel) this.panel.webview.postMessage({ type: 'jiraTestResult', result });
          })
          .catch((err) => {
            if (this.panel) this.panel.webview.postMessage({ type: 'jiraTestResult', result: { ok: false, message: (err && err.message) || String(err) } });
          });
        return;
      }
      if (msg && msg.action === 'checkForUpdatesNow') {
        if (this.updateChecker) this.updateChecker.check(true);
        return;
      }
      if (msg && msg.action === 'openSettingsJson') {
        vscode.commands.executeCommand('workbench.action.openSettingsJson');
        return;
      }
      if (msg && msg.action === 'openVscodeSettingsUi') {
        vscode.commands.executeCommand('workbench.action.openSettings', '@ext:schueri.ai-sessions');
        return;
      }
      if (msg && msg.action === 'updateHistoryPageSize') {
        const sz = Number(msg.pageSize);
        if (sz > 0) {
          vscode.workspace.getConfiguration('sessionDashboard.history').update('pageSize', sz, vscode.ConfigurationTarget.Global);
        }
        return;
      }
      if (msg && msg.action === 'requestAnalytics') {
        this.sendAnalytics();
        return;
      }
      if (msg && msg.action === 'requestHistory') {
        this.sendHistory();
        return;
      }
      if (msg && msg.action === 'requestTasks') {
        this.sendTasks();
        return;
      }
      if (msg && msg.action === 'requestAudits') {
        this.sendAudits();
        return;
      }
      if (msg && msg.action === 'runProjectAudit') {
        if (this.auditManager) {
          this.auditManager.runAudit(msg.project, msg.mode, msg.diff || 'unstaged', msg.model || 'gemma4:e4b');
        }
        return;
      }
      if (msg && msg.action === 'cancelAudit') {
        if (this.auditManager) {
          this.auditManager.cancelAudit(msg.project, msg.mode || null);
        }
        return;
      }
      if (msg && msg.action === 'runWorkspaceGuards') {
        if (this.auditManager) {
          this.auditManager.runWorkspaceGuards();
        }
        return;
      }
      if (msg && msg.action === 'openAuditReport') {
        if (this.auditManager) {
          this.auditManager.openReport(msg.reportPath);
        }
        return;
      }
      if (msg && msg.action === 'deleteAuditReport') {
        if (this.auditManager) {
          this.auditManager.deleteReport(msg.project, msg.reportPath).then(() => {
            this.sendAudits();
          });
        }
        return;
      }
      if (msg && msg.action === 'dispatchAuditPrompt') {
        if (this.auditManager) {
          this.auditManager.dispatchAuditPrompt(msg.provider, msg.project, msg.reportPath);
        }
        return;
      }
      if (msg && msg.action === 'markAuditReviewed') {
        if (this.auditManager) {
          this.auditManager.markProjectReviewed(msg.project, msg.reviewType || 'all');
          this.sendAudits();
        }
        return;
      }
      if (msg && msg.action === 'toggleDailyAudit') {
        if (this.auditManager) {
          this.auditManager.toggleDailyAudit(msg.project, msg.enabled);
          this.sendAudits();
        }
        return;
      }
      if (msg && msg.action === 'setAllDailyAudits') {
        if (this.auditManager) {
          this.auditManager.setAllDailyAudits(msg.enabled);
          this.sendAudits();
        }
        return;
      }
      if (msg && msg.action === 'addAuditDismissal') {
        if (this.auditManager) {
          this.auditManager.addDismissal(msg.project, msg.dismissal);
          this.sendAudits();
        }
        return;
      }
      if (msg && msg.action === 'removeAuditDismissal') {
        if (this.auditManager) {
          this.auditManager.removeDismissal(msg.project, msg.dismissalId);
          this.sendAudits();
        }
        return;
      }
      if (msg && msg.action === 'promptAddAuditDismissal') {
        if (this.auditManager) {
          this.promptAddDismissal(msg.project, msg.defaultType || 'all', msg.defaultTitle, msg.defaultFile);
        }
        return;
      }
      if (msg && msg.action === 'registerScheduledTask') {
        if (this.auditManager) {
          this.auditManager.registerScheduledTask();
          this.sendAudits();
        }
        return;
      }
      if (msg && msg.action === 'requestLogs') {
        this.activeLogName = msg.logName || this.activeLogName;
        this.sendLogs(this.activeLogName, true);
        if (this.viewMode === 'logs') {
          this.startLogLivePolling();
        }
        return;
      }
      if (msg && msg.action === 'runScheduledTask') {
        if (this.tasksLogManager) {
          this.activeLogName = msg.logName || this.activeLogName;
          this.tasksLogManager.runTask(msg.taskName);
          this.sendLogs(this.activeLogName);
          if (this.viewMode === 'logs') {
            this.startLogLivePolling();
          }
        }
        return;
      }
      if (msg && msg.action === 'openLogInEditor') {
        if (this.tasksLogManager) {
          this.tasksLogManager.openLogInEditor(msg.logName);
        }
        return;
      }
      if (msg && msg.action === 'clearLog') {
        if (this.tasksLogManager) {
          this.activeLogName = msg.logName || this.activeLogName;
          this.tasksLogManager.clearLog(msg.logName);
          this.sendLogs(this.activeLogName);
        }
        return;
      }
      if (msg && msg.action === 'refreshTasks') {
        if (this.tasksManager) {
          this.tasksManager.refresh();
          this.sendTasks();
        }
        return;
      }
      if (msg && msg.action === 'executeTask') {
        vscode.commands.executeCommand('sessionDashboard.runProjectTask', msg.taskId);
        return;
      }
      if (msg && msg.action === 'toggleTaskFavorite') {
        if (this.tasksManager && typeof this.tasksManager.toggleFavorite === 'function') {
          this.tasksManager.toggleFavorite(msg.taskId);
          this.sendTasks();
        }
        return;
      }
      if (msg && msg.action === 'setTasksFavCollapsed') {
        if (this.model && this.model.context && this.model.context.globalState) {
          this.model.context.globalState.update('sessionDashboard.tasksFavCollapsed', Boolean(msg.collapsed));
        }
        return;
      }
      if (msg && msg.action === 'setViewMode') {
        this.viewMode = msg.mode === 'settings'
          ? 'settings'
          : (getViewModes().includes(msg.mode) ? msg.mode : 'board');
        if (this.viewMode !== 'logs') {
          this.stopLogLivePolling();
        }
        if (this.viewMode === 'analyse') {
          this.sendAnalytics();
        } else if (this.viewMode === 'history') {
          this.sendHistory();
        } else if (this.viewMode === 'tasks') {
          this.sendTasks();
        } else if (this.viewMode === 'audits') {
          this.sendAudits();
        } else if (this.viewMode === 'logs') {
          this.sendLogs(this.activeLogName);
          this.startLogLivePolling();
        } else if (this.viewMode === 'releases') {
          this.sendReleases();
        } else if (this.viewMode === 'myIssues') {
          this.sendMyIssues();
        }
        return;
      }
      if (msg && msg.action === 'requestJenkins') {
        this.sendJenkins();
        return;
      }
      if (msg && msg.action === 'requestJenkinsRuns') {
        this.sendJenkinsRuns(msg.key);
        return;
      }
      if (msg && msg.action === 'jenkinsStartPipeline') {
        const secrets = this.model.context && this.model.context.secrets;
        this.runJenkinsAction(msg.key, (p, jobs) => startPipeline(secrets, p, jobs));
        return;
      }
      if (msg && msg.action === 'jenkinsTriggerStep') {
        const secrets = this.model.context && this.model.context.secrets;
        this.runJenkinsAction(msg.key, (p, jobs) => triggerPipelineStep(secrets, p, jobs, {
          jobUrl: msg.jobUrl,
          parentUrl: msg.parentUrl,
          parentNumber: msg.parentNumber
        }));
        return;
      }
      if (msg && msg.action === 'jenkinsRerunStep') {
        const secrets = this.model.context && this.model.context.secrets;
        this.runJenkinsAction(msg.key, (p, jobs) => rerunPipelineStep(secrets, p, jobs, {
          jobUrl: msg.jobUrl,
          buildNumber: msg.buildNumber
        }));
        return;
      }
      if (msg && msg.action === 'jenkinsSetCredentials') {
        Promise.resolve(vscode.commands.executeCommand('sessionDashboard.jenkinsSetCredentials'))
          .then((changed) => {
            if (changed) {
              this.sendJenkins();
              this.sendSettingsState();
            }
          });
        return;
      }
      if (msg && msg.action === 'jenkinsToggleFavorite') {
        if (typeof msg.key === 'string' && msg.key) {
          const gs = this.model.context.globalState;
          const favs = new Set(gs.get(JENKINS_FAVORITES_KEY, []));
          if (favs.has(msg.key)) favs.delete(msg.key);
          else favs.add(msg.key);
          gs.update(JENKINS_FAVORITES_KEY, [...favs]);
        }
        return;
      }
      if (msg && msg.action === 'setJenkinsOthersCollapsed') {
        this.model.context.globalState.update(JENKINS_OTHERS_COLLAPSED_KEY, Boolean(msg.collapsed));
        return;
      }
      if (msg && msg.action === 'jenkinsOpenUrl') {
        if (typeof msg.url === 'string' && isJenkinsUrl(msg.url)) {
          vscode.env.openExternal(vscode.Uri.parse(msg.url));
        }
        return;
      }
      if (msg && msg.action === 'requestReleases') {
        this.sendReleases();
        return;
      }
      if (msg && msg.action === 'releasesOpenUrl') {
        if (typeof msg.url === 'string' && isJiraReleaseUrl(msg.url)) {
          vscode.env.openExternal(vscode.Uri.parse(msg.url));
        }
        return;
      }
      if (msg && msg.action === 'requestReleaseIssues') {
        this.sendReleaseIssues(msg.versionId);
        return;
      }
      if (msg && msg.action === 'releaseIssueReview') {
        this.startIssueReview(msg.key, msg.summary, msg.url);
        return;
      }
      if (msg && msg.action === 'openReleasesSettings') {
        this.openSettings('releases');
        return;
      }
      if (msg && msg.action === 'requestMyIssues') {
        this.sendMyIssues();
        return;
      }
      if (msg && msg.action === 'myIssuesOpenUrl') {
        if (typeof msg.url === 'string' && isMyIssuesUrl(msg.url)) {
          vscode.env.openExternal(vscode.Uri.parse(msg.url));
        }
        return;
      }
      if (msg && msg.action === 'myIssueImplement') {
        this.startIssueImplementation(msg.key);
        return;
      }
      if (msg && msg.action === 'myIssueSendResult') {
        this.sendIssueResult(msg.key);
        return;
      }
      if (msg && msg.action === 'exportApprovalCommands') {
        this.exportApprovalCommands(msg.rows);
        return;
      }
      if (msg && msg.action === 'setAnalyseFilter') {
        this.analyseFilter = msg.filter || 'all';
        return;
      }
      if (msg && msg.action === 'setAnalyseScope') {
        this.analyseScope = msg.scope || 'today';
        return;
      }
      if (msg && msg.action === 'setFilter') {
        this.model.setFilter(msg.filter).then(() => {
          this.update();
          vscode.commands.executeCommand('sessionDashboard.syncViews');
        });
        return;
      }
      if (msg && msg.action === 'setProjectFilter') {
        this.model.setProjectFilter(msg.filter).then(() => {
          this.update();
          vscode.commands.executeCommand('sessionDashboard.syncViews');
        });
        return;
      }
      if (msg && msg.action === 'toggleSound') {
        vscode.commands.executeCommand('sessionDashboard.toggleSound');
        return;
      }
      if (msg && msg.action === 'toggleAutoRefresh') {
        vscode.commands.executeCommand('sessionDashboard.toggleAutoRefresh');
        return;
      }
      if (msg && msg.action === 'toggleBookmark') {
        vscode.commands.executeCommand('sessionDashboard.toggleBookmark', msg.sessionId);
        return;
      }
      if (msg && msg.action === 'unbookmark') {
        vscode.commands.executeCommand('sessionDashboard.unbookmark', msg.sessionId);
        return;
      }
      if (msg && msg.action === 'unbookmarkAll') {
        vscode.commands.executeCommand('sessionDashboard.unbookmarkAll');
        return;
      }
      if (msg && msg.action === 'markAllDone') {
        vscode.commands.executeCommand('sessionDashboard.markAllDone', msg.sessionIds);
        return;
      }
      if (msg && msg.action === 'showDebugLog') {
        vscode.commands.executeCommand('sessionDashboard.showDebugLog');
        return;
      }
      if (msg && msg.action === 'copilotSignIn') {
        vscode.commands.executeCommand('sessionDashboard.copilotSignIn');
        return;
      }
      if (!msg || typeof msg.sessionId !== 'string') return;
      if (msg.action === 'open') {
        vscode.commands.executeCommand('sessionDashboard.open', { sessionId: msg.sessionId, provider: msg.provider });
        return;
      }
      if (msg.action === 'viewTranscript') {
        vscode.commands.executeCommand('sessionDashboard.viewTranscript', { sessionId: msg.sessionId, provider: msg.provider });
        return;
      }
      if (msg.action === 'markDone') {
        vscode.commands.executeCommand('sessionDashboard.markDone', msg.sessionId);
        return;
      }
      if (msg.action === 'unmarkDone') {
        vscode.commands.executeCommand('sessionDashboard.unmarkDone', msg.sessionId);
        return;
      }
      if (msg.action === 'assignTicket') {
        vscode.commands.executeCommand('sessionDashboard.assignTicket', msg.sessionId);
        return;
      }
      if (msg.action === 'openJira') {
        vscode.commands.executeCommand('sessionDashboard.openJira', msg.sessionId);
        return;
      }
      if (msg.action === 'removeTicket') {
        vscode.commands.executeCommand('sessionDashboard.removeTicket', msg.sessionId);
        return;
      }
      if (msg.action === 'assignProject') {
        vscode.commands.executeCommand('sessionDashboard.assignProject', msg.sessionId);
        return;
      }
      if (msg.action === 'removeProjectOverride') {
        vscode.commands.executeCommand('sessionDashboard.removeProjectOverride', msg.sessionId);
        return;
      }
    });
    if (typeof this.panel.onDidChangeViewState === 'function') {
      this.panel.onDidChangeViewState((e) => {
        const visible = Boolean(e && e.webviewPanel && e.webviewPanel.visible);
        if (visible) {
          if (this.pendingUpdate) {
            const ids = this.pendingCompletedIds;
            this.pendingUpdate = false;
            this.pendingCompletedIds = [];
            this.update(ids);
          }
          if (this.viewMode === 'logs') {
            this.pollActiveLogContent();
            this.startLogLivePolling();
          }
        } else {
          this.stopLogLivePolling();
        }
        try {
          this.panel.webview.postMessage({ type: 'panelVisibility', visible });
        } catch {}
        if (typeof this.onVisibilityChange === 'function') {
          this.onVisibilityChange(visible);
        }
      });
    }
    this.panel.onDidDispose(() => {
      this.stopLogLivePolling();
      this.pendingUpdate = false;
      this.pendingCompletedIds = [];
      this.panel = null;
    });
  }

  isVisible() {
    return Boolean(this.panel && this.panel.visible !== false);
  }

  async exportApprovalCommands(rows) {
    try {
      if (!Array.isArray(rows) || rows.length === 0) {
        vscode.window.showInformationMessage('Keine Befehle zum Exportieren.');
        return;
      }
      const pick = await vscode.window.showQuickPick(
        Object.entries(FORMATS).map(([key, f]) => ({ label: f.label, key })),
        { placeHolder: 'Export-Format für die freigegebenen Befehle' }
      );
      if (!pick) return;
      const ext = FORMATS[pick.key].ext;
      const stamp = new Date().toISOString().slice(0, 10);
      const target = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(path.join(os.homedir(), 'Downloads', 'copilot-freigaben-' + stamp + '.' + ext)),
        filters: { [FORMATS[pick.key].label]: [ext] },
        saveLabel: 'Exportieren'
      });
      if (!target) return;
      const content = buildApprovalExport(pick.key, rows, this.analyseScope);
      await vscode.workspace.fs.writeFile(target, Buffer.from(content, 'utf8'));
      const open = await vscode.window.showInformationMessage('Export gespeichert: ' + target.fsPath, 'Öffnen');
      if (open) await vscode.commands.executeCommand('vscode.open', target);
    } catch (err) {
      vscode.window.showErrorMessage('Export fehlgeschlagen: ' + ((err && err.message) || err));
    }
  }

  async closeDuplicateTabs() {
    try {
      if (!vscode.window.tabGroups || !vscode.window.tabGroups.all) return;
      const boardTabs = [];
      for (const group of vscode.window.tabGroups.all) {
        for (const tab of group.tabs) {
          if (isBoardTab(tab)) {
            boardTabs.push(tab);
          }
        }
      }
      if (boardTabs.length > 1) {
        const keepTab = boardTabs.find((t) => t.isActive) || boardTabs[0];
        const duplicates = boardTabs.filter((t) => t !== keepTab);
        if (duplicates.length > 0) {
          await vscode.window.tabGroups.close(duplicates);
        }
      }
    } catch {
      // Non-critical
    }
  }

  async closeAllBoardTabs() {
    try {
      if (!vscode.window.tabGroups || !vscode.window.tabGroups.all) return;
      const toClose = [];
      for (const group of vscode.window.tabGroups.all) {
        for (const tab of group.tabs) {
          if (isBoardTab(tab)) {
            toClose.push(tab);
          }
        }
      }
      if (toClose.length > 0) {
        await vscode.window.tabGroups.close(toClose);
      }
    } catch {
      // Non-critical
    }
  }

  ensurePinned() {
    const config = vscode.workspace.getConfiguration('sessionDashboard');
    if (!config.get('autoPinTab', true)) return;

    setTimeout(async () => {
      try {
        if (vscode.window.tabGroups && vscode.window.tabGroups.all) {
          for (const group of vscode.window.tabGroups.all) {
            for (const tab of group.tabs) {
              if (isBoardTab(tab)) {
                if (tab.isPinned) return;
              }
            }
          }
        }
        await vscode.commands.executeCommand('workbench.action.pinEditor');
      } catch {
        // Non-critical if pinning fails
      }
    }, 150);
  }

  async openSettings(target) {
    const category = resolveSettingsCategory(target);
    if (this.panel) {
      this.panel.reveal();
      this.viewMode = 'settings';
      this.panel.webview.postMessage({ type: 'openSettings', category });
      await this.sendSettingsState();
      return;
    }
    this.pendingSettingsCategory = category;
    await this.show(undefined, 'settings');
  }

  async sendSettingsState() {
    if (!this.panel) return;
    const secrets = this.model && this.model.context && this.model.context.secrets;
    const snapshot = await buildSettingsSnapshot({ secrets });
    if (!this.panel) return;
    this.panel.webview.postMessage({ type: 'settingsData', data: snapshot });
  }

  async show(query, viewMode = null) {
    const targetMode = viewMode || (query ? 'board' : getDefaultTab());
    this.viewMode = targetMode === 'settings'
      ? 'settings'
      : (getViewModes().includes(targetMode) ? targetMode : 'board');
    if (typeof query === 'string') {
      this.pendingSearch = query;
    }
    if (this.panel) {
      this.panel.reveal();
      if (this.pendingSearch) {
        this.panel.webview.postMessage({ type: 'setSearch', query: this.pendingSearch });
        this.pendingSearch = '';
      }
      this.panel.webview.postMessage({ type: 'setViewMode', mode: this.viewMode });
      if (this.viewMode !== 'logs') {
        this.stopLogLivePolling();
      }
      if (this.viewMode === 'analyse') {
        this.sendAnalytics();
      } else if (this.viewMode === 'history') {
        this.sendHistory();
      } else if (this.viewMode === 'tasks') {
        this.sendTasks();
      } else if (this.viewMode === 'audits') {
        this.sendAudits();
      } else if (this.viewMode === 'logs') {
        this.sendLogs(this.activeLogName);
        this.startLogLivePolling();
      }
      this.ensurePinned();
      await this.closeDuplicateTabs();
      return;
    }

    let targetViewColumn = vscode.ViewColumn.Active;
    if (vscode.window.tabGroups && vscode.window.tabGroups.all) {
      for (const group of vscode.window.tabGroups.all) {
        if (group.tabs.some(isBoardTab)) {
          targetViewColumn = group.viewColumn || vscode.ViewColumn.Active;
          break;
        }
      }
    }

    await this.closeAllBoardTabs();

    const panel = vscode.window.createWebviewPanel(
      'sessionDashboard.board',
      'AI Sessions',
      targetViewColumn,
      { enableScripts: true, retainContextWhenHidden: true }
    );
    this.attach(panel);
    this.ensurePinned();
  }

  sendAnalytics() {
    if (!this.panel) return;
    let analytics = null;
    try {
      analytics = getAllAnalytics();
    } catch (err) {
      console.error('[SessionDashboard] Error calculating analytics:', err);
    }
    this.panel.webview.postMessage({
      type: 'analyticsData',
      analytics
    });
  }

  async sendJenkins() {
    if (!this.panel) return;
    const seq = ++this.jenkinsRequestSeq;
    this.panel.webview.postMessage({ type: 'jenkinsLoading' });
    let data;
    try {
      data = this.jenkinsWatcher ? await this.jenkinsWatcher.refresh() : await fetchJenkinsJobs(this.model.context && this.model.context.secrets);
    } catch (err) {
      data = { state: 'error', message: (err && err.message) || String(err) };
    }
    if (!this.panel || seq !== this.jenkinsRequestSeq) return;
    this.postJenkinsData(data);
  }

  postJenkinsData(data) {
    this.jenkinsData = data;
    if (!this.panel) return;
    if (data.state === 'ok') {
      data.favorites = this.model.context.globalState.get(JENKINS_FAVORITES_KEY, []);
      data.othersCollapsed = Boolean(this.model.context.globalState.get(JENKINS_OTHERS_COLLAPSED_KEY, false));
    }
    this.panel.webview.postMessage({ type: 'jenkinsData', data });
  }

  findJenkinsPipeline(key) {
    const d = this.jenkinsData;
    if (!d || d.state !== 'ok' || typeof key !== 'string') return null;
    return (d.pipelines || []).find((p) => `${p.source}:${p.name}` === key) || null;
  }

  async sendJenkinsRuns(key) {
    if (!this.panel) return;
    const pipeline = this.findJenkinsPipeline(key);
    let payload;
    if (!pipeline) {
      payload = { error: 'Pipeline nicht (mehr) vorhanden – bitte Deploys aktualisieren.' };
    } else {
      try {
        payload = { data: await fetchPipelineRuns(this.model.context && this.model.context.secrets, pipeline, this.jenkinsData.jobs) };
      } catch (err) {
        payload = { error: (err && err.message) || String(err) };
      }
    }
    if (!this.panel) return;
    this.panel.webview.postMessage({ type: 'jenkinsRuns', key, ...payload });
  }

  async runJenkinsAction(key, action) {
    const pipeline = this.findJenkinsPipeline(key);
    if (!pipeline) {
      vscode.window.showErrorMessage('[🚀 Jenkins] Pipeline nicht (mehr) vorhanden – bitte Deploys aktualisieren.');
      return;
    }
    let triggered;
    try {
      triggered = await action(pipeline, this.jenkinsData.jobs);
    } catch (err) {
      vscode.window.showErrorMessage(`[🚀 Jenkins] ${(err && err.message) || err}`);
      return;
    }
    if (!triggered) return;
    if (this.jenkinsWatcher) this.jenkinsWatcher.nudge();
    if (this.panel) this.panel.webview.postMessage({ type: 'jenkinsTriggered', key });
  }

  onJenkinsConfigChanged() {
    if (!this.panel) return;
    this.update();
    if (this.viewMode === 'jenkins') {
      this.sendJenkins();
    } else {
      this.panel.webview.postMessage({ type: 'jenkinsData', data: null });
    }
  }

  async sendReleases() {
    if (!this.panel) return;
    const seq = ++this.releasesRequestSeq;
    this.panel.webview.postMessage({ type: 'releasesLoading' });
    const data = this.releasesWatcher ? await this.releasesWatcher.refresh() : await fetchReleases();
    if (!this.panel || seq !== this.releasesRequestSeq) return;
    this.postReleasesData(data);
  }

  postReleasesData(data) {
    if (!this.panel) return;
    this.panel.webview.postMessage({ type: 'releasesData', data });
  }

  async sendReleaseIssues(versionId) {
    if (!this.panel) return;
    const data = await fetchReleaseIssues(versionId);
    if (!this.panel) return;
    this.panel.webview.postMessage({ type: 'releaseIssuesData', versionId, data });
  }

  async startIssueReview(key, summary, url) {
    if (typeof key !== 'string' || !/^[A-Z][A-Z0-9_]*-\d+$/.test(key) || typeof url !== 'string' || !(isJiraReleaseUrl(url) || isMyIssuesUrl(url))) return;
    const title = String(summary || '').replace(/\s+/g, ' ').trim();
    const template = String(vscode.workspace.getConfiguration('sessionDashboard.releases').get('reviewPrompt', '') || '').trim();
    if (!template) {
      vscode.window.showErrorMessage("Kein Review-Prompt hinterlegt ('sessionDashboard.releases.reviewPrompt').");
      return;
    }
    const prompt = template.split('{key}').join(key).split('{title}').join(title).split('{url}').join(url);
    await vscode.commands.executeCommand('workbench.action.chat.open');
    await vscode.commands.executeCommand('workbench.action.chat.newChat');
    await vscode.commands.executeCommand('workbench.action.chat.open', { query: prompt, mode: 'agent' });
  }

  async startIssueImplementation(key) {
    if (this.issueImplementationRunning) {
      vscode.window.showWarningMessage('Es wird gerade schon ein JIRA-Vorgang für Copilot vorbereitet. Bitte kurz warten.');
      return;
    }
    this.issueImplementationRunning = true;
    try {
      await this.prepareIssueImplementation(key);
    } catch (err) {
      vscode.window.showErrorMessage(`🚀 Umsetzen ${typeof key === 'string' ? key : ''}: ${(err && err.message) || err}`);
    } finally {
      this.issueImplementationRunning = false;
    }
  }

  async prepareIssueImplementation(key) {
    const cfg = getIssueActionsConfig();
    assertIssueKey(key, cfg.projects);
    const conn = connectJira(cfg);
    const files = ticketPaths(this.jiraStorageRoot(), key);
    const { details, me, attachments } = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Lade ${key} aus JIRA` },
      async (progress) => {
        const [loaded, myself] = await Promise.all([fetchIssueDetails(key, cfg, conn), fetchDeveloperAccount(conn, cfg)]);
        const downloaded = await downloadAttachments(loaded, files.attachmentsDir, conn, {
          maxFileBytes: cfg.maxAttachmentBytes,
          onProgress: (i, n, name) => progress.report({ message: `Anhang ${i} von ${n}: ${name}` })
        });
        return { details: loaded, me: myself, attachments: downloaded };
      }
    );

    const s = cfg.statusNames;
    let mode = 'new';
    if (sameStatus(details.status, s.needsBugfix)) {
      mode = 'rework';
    } else if (details.statusCategory === 'new') {
      const choice = await vscode.window.showWarningMessage(
        `${key} steht auf „${details.status}“ und ist noch nicht für die Entwicklung freigegeben.`,
        { modal: true, detail: 'Copilot prüft dann nur die Vollständigkeit und darf höchstens Rückfragen stellen – Status, Felder und Code bleiben unverändert.' },
        'Nur Vollständigkeit prüfen'
      );
      if (!choice) return;
      mode = 'questionsOnly';
    } else if (!sameStatus(details.status, s.readyForDevelopment) && !sameStatus(details.status, s.inDevelopment)) {
      throw new Error(`Der Vorgang steht auf „${details.status}“. Umsetzen ist nur in „${s.readyForDevelopment}“, „${s.inDevelopment}“ oder „${s.needsBugfix}“ möglich.`);
    }
    const developer = details.roles.developer;
    if (!developer || developer.accountId !== me.accountId) {
      const choice = await vscode.window.showWarningMessage(
        developer ? `Entwickler von ${key} ist ${developer.displayName}, nicht du.` : `In ${key} ist kein Entwickler eingetragen.`,
        { modal: true },
        'Trotzdem starten'
      );
      if (!choice) return;
    }
    const projectDir = await this.resolveIssueProjectDir(key, cfg);
    if (!projectDir) return;

    if (fs.existsSync(files.resultFile)) {
      const choice = await vscode.window.showWarningMessage(
        `Für ${key} liegt noch ein nicht gesendetes Copilot-Ergebnis vor.`,
        { modal: true, detail: 'Beim Neustart wird es verworfen (archiviert).' },
        'Verwerfen und neu starten'
      );
      if (!choice) return;
      fs.renameSync(files.resultFile, path.join(files.dir, `ergebnis-verworfen-${new Date().toISOString().replace(/[:.]/g, '-')}.json`));
    }
    // Not-yet-approved issues (questions only) keep their status.
    if (mode !== 'questionsOnly' && await moveToInDevelopment(conn, details, cfg)) {
      vscode.window.showInformationMessage(`${key}: Status „${details.status}“ → „${cfg.statusNames.inDevelopment}“.`);
      details.status = cfg.statusNames.inDevelopment;
      this.sendMyIssues();
    }
    fs.writeFileSync(files.ticketFile, renderTicketBlock(details, attachments) + '\n');
    const prompt = buildImplementPrompt(cfg.implementPrompt, details, attachments, {
      projectDir, mode, maxComments: cfg.maxPromptComments, resultFile: files.resultFile, ticketFile: files.ticketFile
    });
    await markStarted(this.model.context.globalState, key, { mode, questionsOnly: mode === 'questionsOnly', projectDir });
    this.postMyIssuesPending();
    const images = attachments.filter((a) => a.kind === 'image' && a.path).map((a) => vscode.Uri.file(a.path));
    await vscode.commands.executeCommand('workbench.action.chat.open');
    await vscode.commands.executeCommand('workbench.action.chat.newChat');
    await vscode.commands.executeCommand('workbench.action.chat.open', { query: prompt, mode: 'agent', attachFiles: images });
  }

  jiraStorageRoot() {
    return this.model.context.globalStorageUri.fsPath;
  }

  async sendIssueResult(key) {
    if (this.issueResultSending) return;
    this.issueResultSending = true;
    try {
      const outcome = await sendResult(this.jiraStorageRoot(), this.model.context.globalState, key);
      if (outcome !== 'cancelled' && this.viewMode === 'myIssues') this.sendMyIssues();
      else this.postMyIssuesPending();
    } catch (err) {
      vscode.window.showErrorMessage(`${typeof key === 'string' ? key : ''}: ${(err && err.message) || err}`);
      this.postMyIssuesPending();
    } finally {
      this.issueResultSending = false;
    }
  }

  pendingIssueResults() {
    return listPendingResults(this.jiraStorageRoot(), getStartedTickets(this.model.context.globalState));
  }

  postMyIssuesPending() {
    if (!this.panel) return;
    this.panel.webview.postMessage({ type: 'myIssuesPending', data: this.pendingIssueResults() });
  }

  // Copilot writes ergebnis.json into globalStorage/jira/<KEY>/; the user gets a notification with a direct send button.
  watchIssueResults() {
    const base = vscode.Uri.file(path.join(this.jiraStorageRoot(), 'jira'));
    fs.mkdirSync(base.fsPath, { recursive: true });
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(base, `*/${RESULT_FILE}`));
    const timers = new Map();
    const onResult = (uri) => {
      const key = path.basename(path.dirname(uri.fsPath));
      clearTimeout(timers.get(key));
      timers.set(key, setTimeout(() => {
        timers.delete(key);
        this.postMyIssuesPending();
        if (!getStartedTickets(this.model.context.globalState)[key] || !fs.existsSync(uri.fsPath)) return;
        let label;
        try {
          label = TYPE_LABELS[readResult(this.jiraStorageRoot(), key).type];
        } catch (err) {
          vscode.window.showErrorMessage(`Copilot-Ergebnis für ${key} ist ungültig: ${err.message}`);
          return;
        }
        vscode.window.showInformationMessage(`Copilot hat eine ${label} für ${key} vorbereitet.`, 'Prüfen & senden').then((c) => {
          if (c) this.sendIssueResult(key);
        });
      }, 800));
    };
    watcher.onDidCreate(onResult);
    watcher.onDidChange(onResult);
    return watcher;
  }

  async resolveIssueProjectDir(key, cfg) {
    const project = key.split('-')[0];
    const mapped = cfg.projectMap[project];
    if (mapped) {
      const dir = String(mapped);
      if (!fs.existsSync(dir)) throw new Error(`Der Ordner aus 'sessionDashboard.myIssues.projectMap' für ${project} existiert nicht: ${dir}`);
      return dir;
    }
    const folders = vscode.workspace.workspaceFolders || [];
    if (!folders.length) throw new Error("Kein Workspace-Ordner geöffnet. Bitte das Projekt öffnen oder 'sessionDashboard.myIssues.projectMap' pflegen.");
    if (folders.length === 1) return folders[0].uri.fsPath;
    const pick = await vscode.window.showQuickPick(
      folders.map((f) => ({ label: f.name, description: f.uri.fsPath, dir: f.uri.fsPath })),
      { title: `Projektordner für ${key}`, placeHolder: `In welchem Projekt soll Copilot ${key} umsetzen?` }
    );
    return pick ? pick.dir : null;
  }

  sendAppUpdate() {
    if (!this.panel || !this.updateChecker) return;
    this.panel.webview.postMessage({ type: 'appUpdate', data: this.updateChecker.dashboardInfo() });
  }

  onReleasesConfigChanged() {
    if (!this.panel) return;
    this.update();
    if (this.viewMode === 'releases') {
      this.sendReleases();
    } else {
      this.panel.webview.postMessage({ type: 'releasesData', data: null });
    }
  }

  async sendMyIssues() {
    if (!this.panel) return;
    const seq = ++this.myIssuesRequestSeq;
    this.panel.webview.postMessage({ type: 'myIssuesLoading' });
    const data = await fetchMyIssues();
    if (!this.panel || seq !== this.myIssuesRequestSeq) return;
    if (data.state === 'ok') {
      const names = { ...DEFAULT_STATUS_NAMES, ...(vscode.workspace.getConfiguration('sessionDashboard.myIssues').get('statusNames') || {}) };
      data.needsBugfixStatus = String(names.needsBugfix || '');
      data.pending = this.pendingIssueResults();
    }
    this.panel.webview.postMessage({ type: 'myIssuesData', data });
  }

  onMyIssuesConfigChanged() {
    if (!this.panel) return;
    this.update();
    if (this.viewMode === 'myIssues') {
      this.sendMyIssues();
    } else {
      this.panel.webview.postMessage({ type: 'myIssuesData', data: null });
    }
  }

  sendHistory() {
    if (!this.panel) return;
    let history = null;
    try {
      history = getSessionHistoryList(this.model.sessions);
    } catch (err) {
      console.error('[SessionDashboard] Error calculating session history:', err);
    }
    this.panel.webview.postMessage({
      type: 'historyData',
      history
    });
  }

  sendTasks() {
    if (!this.panel) return;
    const tasks = this.tasksManager ? this.tasksManager.getAllTasks() : [];
    const projects = this.tasksManager ? this.tasksManager.getProjects() : [];
    this.panel.webview.postMessage({
      type: 'tasksData',
      tasks,
      projects
    });
  }

  sendAudits() {
    if (!this.panel) return;
    if (this.auditManager) {
      this.auditManager.reconcileRunningProcesses();
    }
    const data = this.auditManager ? this.auditManager.getAuditOverview() : { workspaceGuards: null, scheduledTask: null, projects: [] };
    this.panel.webview.postMessage({
      type: 'auditsData',
      audits: data.projects || [],
      dailyActiveCount: data.dailyActiveCount || 0,
      workspaceGuards: data.workspaceGuards || null,
      scheduledTask: data.scheduledTask || null,
      availableModels: data.availableModels || ['qwen3-coder:30b', 'gemma4:e4b', 'gemma4:26b'],
      defaultModel: data.defaultModel || 'qwen3-coder:30b'
    });
  }

  async promptAddDismissal(project, defaultType = 'all', defaultTitle = '', defaultFile = '') {
    if (!vscode || !vscode.window || !this.auditManager) return;
    const title = await vscode.window.showInputBox({
      title: `Befund für „${project}“ ignorieren (Dismissal Memory)`,
      prompt: 'Kurztitel des Befunds (z. B. "Open Redirect in auth-port.ts" oder "Host-Header-Spoofing")',
      value: defaultTitle || '',
      ignoreFocusOut: true,
      validateInput: (v) => (!v || !v.trim() ? 'Bitte einen Titel eingeben.' : null)
    });
    if (!title) return;

    const file = await vscode.window.showInputBox({
      title: `Befund für „${project}“ ignorieren`,
      prompt: 'Betroffene Datei oder Dateipfad (optional, z. B. "src/auth.ts" oder leer lassen)',
      value: defaultFile || '',
      ignoreFocusOut: true
    });
    if (file === undefined) return;

    const reason = await vscode.window.showInputBox({
      title: `Befund für „${project}“ ignorieren`,
      prompt: 'Begründung / Warum False Positive oder gewolltes Design?',
      value: 'False Positive: Durch Caddy / Framework serverseitig abgesichert',
      ignoreFocusOut: true,
      validateInput: (v) => (!v || !v.trim() ? 'Bitte eine Begründung eingeben.' : null)
    });
    if (!reason) return;

    this.auditManager.addDismissal(project, {
      title: title.trim(),
      file: (file || '').trim(),
      reason: reason.trim(),
      type: defaultType || 'all'
    });
    this.sendAudits();
  }

  buildLogWatchKey(statOrLog) {
    if (!statOrLog) return '';
    return `${statOrLog.name || ''}:${Boolean(statOrLog.exists)}:${statOrLog.mtimeMs || 0}:${statOrLog.sizeBytes || 0}`;
  }

  isAutoRefreshEnabled() {
    return vscode.workspace.getConfiguration('sessionDashboard').get('autoRefresh', true) !== false;
  }

  onAutoRefreshChanged(enabled) {
    if (!this.panel) return;
    if (enabled && this.viewMode === 'logs' && this.panel.visible !== false) {
      this.pollActiveLogContent();
      this.startLogLivePolling();
    } else if (!enabled) {
      this.stopLogLivePolling();
    }
    this.panel.webview.postMessage({ type: 'autoRefreshChanged', autoRefreshEnabled: Boolean(enabled) });
  }

  startLogLivePolling() {
    if (this.logLiveTimer || !this.panel || this.panel.visible === false || this.viewMode !== 'logs' || !this.tasksLogManager || !this.isAutoRefreshEnabled()) {
      return;
    }
    this.logLiveTimer = setInterval(() => {
      this.pollActiveLogContent();
    }, 1500);
  }

  stopLogLivePolling() {
    if (this.logLiveTimer) {
      clearInterval(this.logLiveTimer);
      this.logLiveTimer = null;
    }
  }

  pollActiveLogContent() {
    if (!this.panel || this.panel.visible === false || this.viewMode !== 'logs' || !this.tasksLogManager) {
      return false;
    }
    const targetLog = this.activeLogName || 'backup-sync.log';
    const stat = typeof this.tasksLogManager.getLogStat === 'function'
      ? this.tasksLogManager.getLogStat(targetLog)
      : null;
    const key = this.buildLogWatchKey(stat);
    if (stat && key === this.lastLogWatchKey) {
      return false;
    }
    const logDetails = this.tasksLogManager.getLogContent(targetLog);
    this.lastLogWatchKey = this.buildLogWatchKey(logDetails);
    this.panel.webview.postMessage({
      type: 'logContentUpdate',
      activeLog: logDetails
    });
    return true;
  }

  sendLogs(activeLogName, forceRefresh = false) {
    if (!this.panel) return;
    const targetLog = activeLogName || this.activeLogName || 'backup-sync.log';
    this.activeLogName = targetLog;
    const data = this.tasksLogManager ? this.tasksLogManager.getOverview(forceRefresh) : { tasks: [], logs: [], failedTasksCount: 0, logErrorsCount: 0, hasFailure: false };
    const logDetails = this.tasksLogManager ? this.tasksLogManager.getLogContent(targetLog) : { name: targetLog, content: '', exists: false };
    this.lastLogWatchKey = this.buildLogWatchKey(logDetails);
    this.panel.webview.postMessage({
      type: 'logsData',
      tasks: data.tasks || [],
      logs: data.logs || [],
      failedTasksCount: data.failedTasksCount || 0,
      logErrorsCount: data.logErrorsCount || 0,
      hasFailure: data.hasFailure || false,
      activeLog: logDetails
    });
  }

  sendLogsBadge(failedTasksCount) {
    if (!this.panel || this.panel.visible === false) return;
    this.panel.webview.postMessage({
      type: 'logsBadge',
      failedTasksCount: Number(failedTasksCount) || 0
    });
  }

  update(justCompletedSessionIds = []) {
    if (!this.panel) return;
    if (this.panel.visible === false) {
      this.pendingUpdate = true;
      if (Array.isArray(justCompletedSessionIds) && justCompletedSessionIds.length > 0) {
        this.pendingCompletedIds = [...new Set([...this.pendingCompletedIds, ...justCompletedSessionIds])];
      }
      return;
    }
    this.pendingUpdate = false;
    this.pendingCompletedIds = [];
    const now = Date.now();
    const columns = buildSessionColumns(this.model, now);
    const initialSearch = this.pendingSearch;
    this.pendingSearch = '';

    let analytics = null;
    if (this.viewMode === 'analyse') {
      try {
        analytics = getAllAnalytics();
      } catch (err) {
        console.error('[SessionDashboard] Error calculating analytics:', err);
      }
    }
    let history = null;
    if (this.viewMode === 'history') {
      try {
        history = getSessionHistoryList(this.model.sessions);
      } catch (err) {
        console.error('[SessionDashboard] Error calculating session history:', err);
      }
    }

    this.panel.webview.postMessage({
      type: 'render',
      isLoaded: Boolean(this.model.isInitialLoaded),
      filter: this.model.providerFilter,
      projectFilter: this.model.projectFilter,
      counts: this.model.counts(),
      quota: this.model.quota,
      enabledProviders: this.model.getEnabledProviders ? this.model.getEnabledProviders() : { claude: true, antigravity: true, copilot: true, codex: true, cline: true },
      initialSearch,
      columns,
      viewMode: this.viewMode,
      analyseFilter: this.analyseFilter,
      analyseScope: this.analyseScope,
      analytics,
      history,
      soundEnabled: vscode.workspace.getConfiguration('sessionDashboard.sound').get('enabled', true),
      autoRefreshEnabled: this.isAutoRefreshEnabled(),
      jenkinsEnabled: Boolean(vscode.workspace.getConfiguration('sessionDashboard.jenkins').get('enabled', false)),
      releasesEnabled: Boolean(vscode.workspace.getConfiguration('sessionDashboard.releases').get('enabled', false)),
      myIssuesEnabled: Boolean(vscode.workspace.getConfiguration('sessionDashboard.myIssues').get('enabled', false)),
      tasksEnabled: Boolean(vscode.workspace.getConfiguration('sessionDashboard.tasks').get('enabled', true)),
      auditsEnabled: Boolean(vscode.workspace.getConfiguration('sessionDashboard.audits').get('enabled', true)),
      logsEnabled: Boolean(vscode.workspace.getConfiguration('sessionDashboard.logs').get('enabled', true)),
      jiraEnabled: Boolean(vscode.workspace.getConfiguration('sessionDashboard').get('jiraBaseUrl', '').trim()),
      projectPrefixes: getProjectNamePrefixes(),
      officeLocation: String(vscode.workspace.getConfiguration('sessionDashboard.office').get('location', 'Frankfurt') ?? 'Frankfurt').trim(),
      tasks: this.tasksManager ? this.tasksManager.getAllTasks() : [],
      tasksProjects: this.tasksManager ? this.tasksManager.getProjects() : [],
      onlyTopLevelDefault: Boolean(vscode.workspace.getConfiguration('sessionDashboard.tasks').get('onlyTopLevelDefault', true)),
      showLastPrompt: Boolean(vscode.workspace.getConfiguration('sessionDashboard').get('showLastPrompt', false)),
      quotaWarningThreshold: Number(vscode.workspace.getConfiguration('sessionDashboard').get('quotaWarningThreshold', 75)) || 75,
      quotaErrorThreshold: Number(vscode.workspace.getConfiguration('sessionDashboard').get('quotaErrorThreshold', 95)) || 95,
      columnCardLimit: Number(vscode.workspace.getConfiguration('sessionDashboard.board').get('columnCardLimit', 20)) || 20,
      historyPageSize: Number(vscode.workspace.getConfiguration('sessionDashboard.history').get('pageSize', 25)) || 25,
      defaultTab: normalizeDefaultTab(vscode.workspace.getConfiguration('sessionDashboard').get('defaultTab', 'sessions')),
      justCompletedSessionIds: Array.isArray(justCompletedSessionIds) ? justCompletedSessionIds : [],
      logsBadgeCount: this.tasksLogManager ? this.tasksLogManager.getFailedCount() : 0
    });
  }

  html() {
    const jenkinsEnabled = Boolean(vscode.workspace.getConfiguration('sessionDashboard.jenkins').get('enabled', false));
    const releasesEnabled = Boolean(vscode.workspace.getConfiguration('sessionDashboard.releases').get('enabled', false));
    const myIssuesEnabled = Boolean(vscode.workspace.getConfiguration('sessionDashboard.myIssues').get('enabled', false));
    const tasksEnabled = Boolean(vscode.workspace.getConfiguration('sessionDashboard.tasks').get('enabled', true));
    const auditsEnabled = Boolean(vscode.workspace.getConfiguration('sessionDashboard.audits').get('enabled', true));
    const logsEnabled = Boolean(vscode.workspace.getConfiguration('sessionDashboard.logs').get('enabled', true));
    const jiraBaseUrl = vscode.workspace.getConfiguration('sessionDashboard').get('jiraBaseUrl', '');
    const jiraEnabled = Boolean(jiraBaseUrl && jiraBaseUrl.trim());
    const projectPrefixesJson = JSON.stringify(getProjectNamePrefixes()).replace(/</g, '\\u003c');
    const officeLocationJson = JSON.stringify(String(vscode.workspace.getConfiguration('sessionDashboard.office').get('location', 'Frankfurt') ?? 'Frankfurt').trim()).replace(/</g, '\\u003c');
    const onlyTopLevelDefault = Boolean(vscode.workspace.getConfiguration('sessionDashboard.tasks').get('onlyTopLevelDefault', true));
    const showLastPrompt = Boolean(vscode.workspace.getConfiguration('sessionDashboard').get('showLastPrompt', false));
    const quotaWarningThreshold = Number(vscode.workspace.getConfiguration('sessionDashboard').get('quotaWarningThreshold', 75)) || 75;
    const quotaErrorThreshold = Number(vscode.workspace.getConfiguration('sessionDashboard').get('quotaErrorThreshold', 95)) || 95;
    const columnCardLimit = Number(vscode.workspace.getConfiguration('sessionDashboard.board').get('columnCardLimit', 20)) || 20;
    const historyPageSize = Number(vscode.workspace.getConfiguration('sessionDashboard.history').get('pageSize', 25)) || 25;
    const defaultTab = normalizeDefaultTab(vscode.workspace.getConfiguration('sessionDashboard').get('defaultTab', 'sessions'));
    const tasksFavCollapsed = Boolean(this.model?.context?.globalState?.get('sessionDashboard.tasksFavCollapsed', false));
    const nonce = crypto.randomBytes(16).toString('base64');
    const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'nonce-${nonce}';`;
    return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
  body {
    font-family: var(--vscode-font-family);
    color: var(--vscode-foreground);
    padding: 14px;
    font-size: 13px;
    line-height: 1.4;
    box-sizing: border-box;
  }
  #dashboard-loader {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 70px 20px;
    gap: 16px;
    color: var(--vscode-descriptionForeground);
  }
  #dashboard-loader.hidden {
    display: none !important;
  }
  .loader-spinner {
    width: 32px;
    height: 32px;
    border: 3px solid rgba(128, 128, 128, 0.2);
    border-top-color: var(--vscode-progressBar-background, #007acc);
    border-radius: 50%;
    animation: dashboard-spin 0.8s linear infinite;
  }
  @keyframes dashboard-spin {
    to { transform: rotate(360deg); }
  }
  .loader-text {
    font-size: 13.5px;
    font-weight: 500;
    color: var(--vscode-foreground);
    opacity: 0.85;
  }
  .board {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 14px;
    align-items: stretch;
  }
  .column h2 {
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin: 0 0 10px;
    padding: 10px 0 8px 0;
    opacity: 0.95;
    font-weight: 600;
    position: sticky;
    top: 0;
    z-index: 10;
    background: var(--vscode-editor-background);
  }
  .column h2 .dot {
    display: inline-block;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    margin-right: 6px;
  }
  .waiting .dot { background: var(--vscode-charts-orange); }
  .busy .dot { background: var(--vscode-charts-blue); }
  .bookmarked .dot { background: var(--vscode-charts-yellow, #e5c07b); }
  .idle .dot { background: var(--vscode-charts-green); }
  .done .dot { background: var(--vscode-disabledForeground); }
  .card {
    background: var(--vscode-editorWidget-background);
    border: 1px solid var(--vscode-widget-border, transparent);
    border-left: 3px solid transparent;
    border-radius: 5px;
    padding: 10px 12px;
    margin-bottom: 10px;
    cursor: pointer;
  }
  .card:hover { background: var(--vscode-list-hoverBackground); }
  .waiting .card { border-left-color: var(--vscode-charts-orange); }
  .busy .card { border-left-color: var(--vscode-charts-blue); }
  .bookmarked .card { border-left-color: var(--vscode-charts-yellow, #e5c07b); }
  .idle .card { border-left-color: var(--vscode-charts-green); }
  .done .card { opacity: 0.6; }
  @keyframes cardCompletedGlow {
    0% {
      transform: scale(1);
      border-color: var(--vscode-charts-green, #4ec9b0);
      box-shadow: 0 0 0 0 rgba(78, 201, 176, 0.7);
    }
    18% {
      transform: scale(1.02);
      border-color: var(--vscode-charts-green, #4ec9b0);
      box-shadow: 0 0 18px 3px rgba(78, 201, 176, 0.65);
      background: var(--vscode-list-activeSelectionBackground, var(--vscode-editorWidget-background));
    }
    45% {
      transform: scale(1.01);
      box-shadow: 0 0 12px 2px rgba(78, 201, 176, 0.45);
    }
    100% {
      transform: scale(1);
      border-color: var(--vscode-widget-border, transparent);
      box-shadow: 0 0 0 0 transparent;
    }
  }
  .card.just-completed {
    animation: cardCompletedGlow 2.8s ease-out forwards;
    z-index: 2;
    position: relative;
  }
  @media (prefers-reduced-motion: reduce) {
    .card.just-completed {
      animation: none;
      border-color: var(--vscode-charts-green, #4ec9b0);
      box-shadow: 0 0 10px 1px rgba(78, 201, 176, 0.5);
    }
  }
  .load-more-wrap {
    margin-top: 10px;
    margin-bottom: 12px;
    text-align: center;
  }
  .load-more-btn {
    width: 100%;
    padding: 8px 12px;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    border-radius: 4px;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.3));
    background: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.15));
    color: var(--vscode-button-secondaryForeground, inherit);
    transition: all 0.15s ease;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
  }
  .load-more-btn:hover {
    background: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.25));
    border-color: var(--vscode-focusBorder, #007acc);
  }
  .mark-all-btn {
    float: right;
    font-size: 11.5px;
    padding: 2px 7px;
    text-transform: none;
    letter-spacing: normal;
    font-weight: normal;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .mark-all-btn svg {
    width: 11px;
    height: 11px;
    display: block;
    flex-shrink: 0;
  }
  .card-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 8px;
    margin-bottom: 4px;
  }
  .title {
    font-weight: 600;
    font-size: 13.5px;
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
    line-height: 1.4;
  }
  .header-badges {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
    margin-top: -1px;
  }
  .pin-btn {
    background: transparent;
    border: none;
    padding: 3px 5px;
    border-radius: 3px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    line-height: 1;
    color: var(--vscode-descriptionForeground);
    opacity: 0.35;
    transition: all 0.15s ease;
  }
  .card:hover .pin-btn { opacity: 0.75; }
  .pin-btn:hover { opacity: 1; background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.2)); }
  .pin-btn.active { opacity: 1; color: var(--vscode-charts-yellow, #e5c07b); }
  .pin-btn svg { width: 14px; height: 14px; display: block; }
  .provider-icon {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 4px;
    line-height: 1;
  }
  .provider-icon svg { width: 15px; height: 15px; display: block; }
  .provider-icon.claude { color: #ff9e79; background: rgba(242, 101, 34, 0.18); border: 1px solid rgba(255, 158, 121, 0.35); }
  .provider-icon.antigravity { color: #70a9ff; background: rgba(66, 133, 244, 0.18); border: 1px solid rgba(112, 169, 255, 0.35); }
  .provider-icon.copilot { color: #34d399; background: rgba(16, 185, 129, 0.18); border: 1px solid rgba(52, 211, 153, 0.35); }
  .provider-icon.codex { color: #10a37f; background: rgba(16, 163, 127, 0.18); border: 1px solid rgba(16, 163, 127, 0.35); }
  .provider-icon.cline { color: #388bfd; background: rgba(56, 139, 253, 0.18); border: 1px solid rgba(56, 139, 253, 0.35); }
  .detail { font-size: 12.5px; opacity: 0.8; }
  .prompt {
    font-size: 12.5px;
    opacity: 0.8;
    margin-top: 6px;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
    line-height: 1.4;
  }
  .actions { margin-top: 8px; display: flex; justify-content: flex-end; gap: 6px; align-items: center; }
  .actions button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    line-height: 1.2;
  }
  .actions button svg {
    width: 12px;
    height: 12px;
    display: block;
    flex-shrink: 0;
  }
  button {
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    border: none;
    border-radius: 3px;
    padding: 3px 9px;
    cursor: pointer;
    font-size: 12.5px;
  }
  button:hover { background: var(--vscode-button-secondaryHoverBackground); }
  .empty { font-size: 12.5px; opacity: 0.55; font-style: italic; }
  .toolbar {
    display: flex;
    flex-direction: column;
  }
  #board-controls-wrap {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-bottom: 16px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
  }
  .toolbar-main {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    width: 100%;
  }
  .filter-group { display: flex; gap: 8px; align-items: center; }
  .filter-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 12px;
    border-radius: 4px;
    font-size: 13.5px;
    font-weight: 500;
    cursor: pointer;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    transition: all 0.15s ease;
  }
  .filter-btn:hover { background: var(--vscode-button-secondaryHoverBackground); }
  .filter-btn svg { width: 15px; height: 15px; display: block; }
  .filter-btn .count { opacity: 0.8; font-size: 12.5px; margin-left: 3px; font-weight: 600; }
  .filter-btn.active { font-weight: 600; border-color: transparent; }
  .filter-btn.active[data-filter="all"] { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  .filter-btn.active.filter-claude { background: rgba(242, 101, 34, 0.25); color: #ff9e79; border-color: rgba(255, 158, 121, 0.5); }
  .filter-btn.active.filter-antigravity { background: rgba(66, 133, 244, 0.25); color: #70a9ff; border-color: rgba(112, 169, 255, 0.5); }
  .filter-btn.active.filter-copilot { background: rgba(16, 185, 129, 0.25); color: #34d399; border-color: rgba(52, 211, 153, 0.5); }
  .filter-btn.active.filter-codex { background: rgba(16, 163, 127, 0.25); color: #10a37f; border-color: rgba(16, 163, 127, 0.5); }
  .filter-btn.active.filter-cline { background: rgba(56, 139, 253, 0.25); color: #388bfd; border-color: rgba(56, 139, 253, 0.5); }
  .project-chips-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; width: 100%; padding-top: 4px; }
  .project-chips-label { font-size: 12.5px; opacity: 0.75; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 700; margin-right: 4px; }
  .project-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12.5px;
    padding: 3px 10px;
    border-radius: 12px;
    cursor: pointer;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    background: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.1));
    color: var(--vscode-button-secondaryForeground, inherit);
    transition: all 0.15s ease;
  }
  .project-chip:hover { background: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.2)); }
  .project-chip.active { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border-color: transparent; font-weight: 600; }
  .project-chip .count { opacity: 0.8; font-size: 12px; font-weight: 600; }
  .project-chip-more {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    padding: 3px 9px;
    border-radius: 12px;
    cursor: pointer;
    border: 1px dashed var(--vscode-widget-border, rgba(128, 128, 128, 0.4));
    background: transparent;
    color: var(--vscode-textLink-foreground, #3794ff);
    transition: all 0.15s ease;
    font-weight: 500;
  }
  .project-chip-more:hover {
    background: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.2));
    border-style: solid;
  }
  .card-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin: 4px 0 5px; }
  .project-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12.5px;
    padding: 2px 8px;
    border-radius: 4px;
    font-weight: 500;
    line-height: 1.35;
    background: var(--vscode-badge-background, rgba(128, 128, 128, 0.2));
    color: var(--vscode-badge-foreground);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.3));
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .project-badge:hover { filter: brightness(1.2); border-color: var(--vscode-focusBorder, #007acc); }
  .project-badge.unassigned { border-style: dashed; opacity: 0.9; }
  .project-chip.unassigned { border-style: dashed; }
  .project-edit-btn {
    background: transparent;
    border: none;
    cursor: pointer;
    font-size: 11px;
    padding: 1px 3px;
    border-radius: 3px;
    opacity: 0.6;
    transition: opacity 0.15s, background-color 0.15s;
    line-height: 1;
    display: inline-flex;
    align-items: center;
  }
  .project-edit-btn:hover {
    opacity: 1;
    background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.2));
  }
  .hist-detail-project-section {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 12px;
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.15));
  }
  .session-subnav {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-left: auto;
  }
  .session-subnav-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 12px;
    border-radius: 4px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    transition: all 0.15s ease;
  }
  .session-subnav-btn:hover {
    background: var(--vscode-button-secondaryHoverBackground);
  }
  .session-subnav-btn.active {
    font-weight: 600;
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border-color: transparent;
  }
  .search-row {
    display: flex;
    align-items: center;
    width: 100%;
    margin-top: 2px;
  }
  .search-row .search-group {
    justify-content: flex-start;
    max-width: 440px;
    min-width: 240px;
    flex: 0 1 440px;
    margin-left: 0;
  }
  .search-group { display: flex; align-items: center; gap: 8px; flex: 1; max-width: 440px; min-width: 240px; justify-content: flex-end; }
  .search-box { position: relative; display: flex; align-items: center; width: 100%; }
  .search-icon {
    position: absolute;
    left: 10px;
    top: 50%;
    transform: translateY(-50%);
    pointer-events: none;
    display: flex;
    align-items: center;
    color: var(--vscode-descriptionForeground, rgba(128, 128, 128, 0.7));
    opacity: 0.8;
    z-index: 1;
  }
  .search-icon svg { width: 14px; height: 14px; display: block; }
  #search-input, .search-input {
    width: 100%;
    height: 28px;
    padding: 4px 28px 4px 34px;
    border-radius: 4px;
    font-size: 13px;
    background: transparent !important;
    color: var(--vscode-foreground) !important;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.35));
    outline: none;
    box-sizing: border-box;
    font-family: inherit;
    transition: all 0.15s ease;
  }
  #search-input:focus, .search-input:focus { border-color: var(--vscode-focusBorder, #007acc); background: rgba(128, 128, 128, 0.08) !important; }
  #search-input::placeholder, .search-input::placeholder { color: var(--vscode-descriptionForeground, rgba(128, 128, 128, 0.6)); opacity: 0.8; }
  .search-clear-btn {
    position: absolute;
    right: 6px;
    background: transparent;
    border: none;
    color: var(--vscode-descriptionForeground, rgba(128, 128, 128, 0.7));
    cursor: pointer;
    padding: 2px 4px;
    font-size: 13px;
    line-height: 1;
    border-radius: 2px;
    z-index: 2;
  }
  .search-clear-btn:hover { color: var(--vscode-foreground); background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.2)); }
  .search-kbd {
    position: absolute;
    right: 8px;
    top: 50%;
    transform: translateY(-50%);
    font-family: inherit;
    font-size: 11px;
    line-height: 14px;
    padding: 1px 5px;
    border-radius: 3px;
    background: var(--vscode-editor-background, rgba(128, 128, 128, 0.15));
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.3));
    color: var(--vscode-descriptionForeground, rgba(128, 128, 128, 0.7));
    pointer-events: none;
    user-select: none;
    z-index: 1;
    transition: opacity 0.15s ease;
  }
  #search-input:focus ~ .search-kbd,
  .search-box.has-query .search-kbd {
    display: none;
  }
  .search-status {
    font-size: 12px;
    opacity: 0.9;
    white-space: nowrap;
    padding: 2px 8px;
    border-radius: 3px;
    background: var(--vscode-badge-background, rgba(128, 128, 128, 0.2));
    color: var(--vscode-badge-foreground);
  }
  .search-status.no-matches { background: rgba(229, 192, 123, 0.2); color: #e5c07b; }
  .search-highlight { background: rgba(234, 92, 0, 0.4); color: inherit; border-radius: 2px; padding: 0 1px; font-style: normal; }
  .search-empty-banner {
    grid-column: 1 / -1;
    padding: 32px 16px;
    text-align: center;
    border: 1px dashed var(--vscode-widget-border, rgba(128, 128, 128, 0.3));
    border-radius: 6px;
    margin: 12px 0;
  }
  .search-empty-title { font-size: 1.1em; font-weight: 600; margin-bottom: 6px; }
  .search-empty-text { font-size: 13px; opacity: 0.7; margin-bottom: 12px; }
  .card.rate-limited { border-color: rgba(229, 192, 123, 0.45); }
  .card.rate-limited .detail { color: #e5c07b; opacity: 1; font-weight: 500; }
  .rate-limit-badge {
    display: inline-flex;
    align-items: center;
    font-size: 12px;
    padding: 2px 6px;
    border-radius: 3px;
    font-weight: 600;
    line-height: 1.25;
    background: rgba(229, 192, 123, 0.2);
    color: #e5c07b;
    border: 1px solid rgba(229, 192, 123, 0.4);
  }
  .activity {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    margin-top: 6px;
    padding: 3px 8px;
    border-radius: 4px;
    overflow: hidden;
    line-height: 1.35;
    background: rgba(112, 169, 255, 0.1);
    color: var(--vscode-charts-blue, #70a9ff);
    border: 1px solid rgba(112, 169, 255, 0.25);
  }
  .activity-pulse {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--vscode-charts-blue, #70a9ff);
    flex-shrink: 0;
    box-shadow: 0 0 6px var(--vscode-charts-blue, #70a9ff);
    animation: act-pulse 1.8s ease-in-out infinite;
  }
  @keyframes act-pulse {
    0% { opacity: 0.35; transform: scale(0.85); }
    50% { opacity: 1; transform: scale(1.2); }
    100% { opacity: 0.35; transform: scale(0.85); }
  }
  .activity-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; font-weight: 500; }
  .token-bar {
    margin: 6px 0 2px;
    padding: 4px 6px;
    border-radius: 4px;
    background: rgba(128, 128, 128, 0.08);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.18));
    cursor: default;
    transition: background 0.15s ease;
  }
  .token-bar:hover { background: rgba(128, 128, 128, 0.14); }
  .token-track {
    position: relative;
    width: 100%;
    height: 5px;
    border-radius: 2.5px;
    background: rgba(128, 128, 128, 0.2);
    overflow: hidden;
    margin-bottom: 4px;
  }
  .token-compact-marker {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--vscode-charts-yellow, #e5c07b);
    opacity: 0.9;
    z-index: 2;
    transform: translateX(-1px);
    pointer-events: none;
  }
  .token-fill { height: 100%; border-radius: 2.5px; transition: width 0.3s ease; }
  .token-fill.level-low { background: var(--vscode-charts-blue, #70a9ff); }
  .token-fill.level-medium { background: var(--vscode-charts-yellow, #e5c07b); }
  .token-fill.level-orange { background: var(--vscode-charts-orange, #e6934b); }
  .token-fill.level-high { background: var(--vscode-charts-red, #f48771); }
  .token-meta { display: flex; align-items: center; justify-content: space-between; font-size: 12px; line-height: 1.25; flex-wrap: wrap; gap: 4px; }
  .token-stats { display: inline-flex; align-items: center; gap: 4px; }
  .token-pct { font-weight: 600; font-size: 12px; }
  .token-pct.level-low { color: var(--vscode-charts-blue, #70a9ff); }
  .token-pct.level-medium { color: var(--vscode-charts-yellow, #e5c07b); }
  .token-pct.level-orange { color: var(--vscode-charts-orange, #e6934b); }
  .token-pct.level-high { color: var(--vscode-charts-red, #f48771); }
  .token-counts { opacity: 0.8; }
  .token-badges { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-left: auto; }
  .token-cache-badge {
    color: #98c379;
    font-weight: 600;
    font-size: 11px;
    padding: 1px 5px;
    border-radius: 3px;
    background: rgba(152, 195, 121, 0.12);
    border: 1px solid rgba(152, 195, 121, 0.25);
    display: inline-flex;
    align-items: center;
  }
  .token-cache-badge.high {
    background: rgba(152, 195, 121, 0.18);
    border-color: rgba(152, 195, 121, 0.45);
  }
  .token-model-badge {
    opacity: 0.9;
    font-size: 12px;
    font-weight: 500;
    padding: 1px 6px;
    border-radius: 3px;
    background: rgba(128, 128, 128, 0.15);
  }
  .token-cost-badge {
    color: #4ec9b0;
    font-weight: 600;
    font-size: 11.5px;
    padding: 1px 6px;
    border-radius: 3px;
    background: rgba(78, 201, 176, 0.12);
    border: 1px solid rgba(78, 201, 176, 0.25);
  }
  .token-cost-badge.standalone {
    margin-left: 0;
    font-size: 11px;
    padding: 1px 5px;
  }
  .token-diff-badge {
    font-size: 11px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-weight: 600;
    padding: 1px 5px;
    border-radius: 3px;
    background: rgba(128, 128, 128, 0.12);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
    white-space: nowrap;
    line-height: 1.2;
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .token-diff-badge.standalone {
    margin-left: 0;
  }
  .token-diff-badge .added { color: #89ca78; }
  .token-diff-badge .removed { color: #ef596f; }
  .quota-strip { display: flex; flex-wrap: wrap; gap: 10px; width: 100%; padding-top: 6px; }
  .quota-card {
    flex: 1;
    min-width: 280px;
    background: rgba(128, 128, 128, 0.06);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
    border-radius: 6px;
    padding: 8px 12px;
  }
  .quota-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
  .quota-provider { display: inline-flex; align-items: center; gap: 6px; font-size: 13.5px; font-weight: 600; }
  .quota-provider svg { width: 15px; height: 15px; display: block; }
  .quota-provider.claude { color: #ff9e79; }
  .quota-provider.antigravity { color: #70a9ff; }
  .quota-provider.copilot { color: var(--vscode-charts-purple, #b180d7); }
  .quota-provider.codex { color: #10a37f; }
  .quota-provider.cline { color: #388bfd; }
  .quota-status-pill { font-size: 12px; padding: 2px 8px; border-radius: 10px; font-weight: 600; }
  .quota-status-pill.status-ok { background: rgba(78, 201, 176, 0.15); color: #4ec9b0; border: 1px solid rgba(78, 201, 176, 0.3); }
  .quota-status-pill.status-warn { background: rgba(229, 192, 123, 0.2); color: #e5c07b; border: 1px solid rgba(229, 192, 123, 0.4); }
  .quota-status-pill.status-danger { background: rgba(244, 135, 113, 0.2); color: #f48771; border: 1px solid rgba(244, 135, 113, 0.4); }
  .quota-meters { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .quota-meter { display: flex; flex-direction: column; gap: 3px; }
  .quota-meter-label { display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; opacity: 0.9; }
  .quota-val { font-weight: 700; font-size: 13.5px; }
  .quota-val.level-low { color: var(--vscode-charts-blue, #70a9ff); }
  .quota-val.level-medium { color: var(--vscode-charts-yellow, #e5c07b); }
  .quota-val.level-high { color: var(--vscode-charts-red, #f48771); }
  .quota-progress-track { width: 100%; height: 6px; border-radius: 3px; background: rgba(128, 128, 128, 0.2); overflow: hidden; margin: 3px 0 2px; }
  .quota-progress-fill { height: 100%; border-radius: 3px; transition: width 0.3s ease; }
  .quota-progress-fill.level-low { background: var(--vscode-charts-blue, #70a9ff); }
  .quota-progress-fill.level-medium { background: var(--vscode-charts-yellow, #e5c07b); }
  .quota-progress-fill.level-high { background: var(--vscode-charts-red, #f48771); }
  .quota-sub { font-size: 12px; opacity: 0.75; font-family: var(--vscode-editor-font-family, monospace); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  /* Mode Switcher Bar */
  .view-mode-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 12px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
  }
  .mode-tabs {
    display: inline-flex;
    background: rgba(128, 128, 128, 0.1);
    border-radius: 6px;
    padding: 3px;
    gap: 3px;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
  }
  .mode-tab-btn {
    background: transparent;
    border: none;
    padding: 6px 12px;
    border-radius: 4px;
    font-size: 13px;
    font-weight: 600;
    color: var(--vscode-foreground);
    cursor: pointer;
    transition: all 0.15s ease;
    opacity: 0.8;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .mode-tab-btn:hover { opacity: 1; background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.15)); }
  .mode-tab-btn.active { opacity: 1; font-weight: 600; background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  .mode-tab-btn:disabled, .mode-tab-btn.disabled { opacity: 0.6; cursor: not-allowed; }
  .mode-tab-btn:disabled:hover, .mode-tab-btn.disabled:hover { background: transparent; opacity: 0.6; }
  .coming-soon-badge { font-size: 11px; padding: 2px 7px; border-radius: 10px; background: rgba(128, 128, 128, 0.25); color: inherit; font-weight: 600; line-height: 1.2; letter-spacing: 0.2px; }
  .toolbar-actions { display: inline-flex; align-items: center; gap: 8px; }
  .sound-toggle-btn {
    background: rgba(128, 128, 128, 0.12);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    border-radius: 4px;
    padding: 6px 11px;
    font-size: 14px;
    cursor: pointer;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: all 0.15s ease;
  }
  .sound-toggle-btn:hover { background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.2)); }
  .sound-toggle-btn.active { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border-color: transparent; }
  .sound-toggle-btn.muted { opacity: 0.7; background: rgba(255, 0, 0, 0.1); border-color: rgba(255, 0, 0, 0.3); }
  .sound-toggle-btn.app-update-btn { font-size: 12.5px; font-weight: 700; gap: 5px; color: var(--vscode-errorForeground, #f14c4c); background: color-mix(in srgb, var(--vscode-errorForeground, #f14c4c) 14%, transparent); border-color: color-mix(in srgb, var(--vscode-errorForeground, #f14c4c) 60%, transparent); animation: badgePulse 2s infinite; }
  .sound-toggle-btn.app-update-btn:hover { background: color-mix(in srgb, var(--vscode-errorForeground, #f14c4c) 26%, transparent); }

  /* Analyse View Styles */
  .analyse-view { display: flex; flex-direction: column; gap: 16px; width: 100%; }
  .analyse-loader {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 70px 20px;
    gap: 16px;
    color: var(--vscode-descriptionForeground);
  }
  .analyse-content {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 100%;
  }
  .analyse-toolbar {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-bottom: 16px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
  }
  .analyse-secondary-row {
    display: flex;
    align-items: center;
    width: 100%;
    margin-top: 2px;
  }
  .analyse-filters { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .analyse-filter-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13.5px;
    padding: 5px 12px;
    border-radius: 4px;
    cursor: pointer;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    transition: all 0.15s ease;
    font-weight: 500;
  }
  .analyse-filter-btn:hover { background: var(--vscode-button-secondaryHoverBackground); }
  .analyse-filter-btn svg { width: 15px; height: 15px; display: block; }
  .analyse-filter-btn.active { font-weight: 600; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border-color: transparent; }
  .analyse-filter-btn.active.filter-claude { background: rgba(242, 101, 34, 0.25); color: #ff9e79; border-color: rgba(255, 158, 121, 0.5); }
  .analyse-filter-btn.active.filter-antigravity { background: rgba(66, 133, 244, 0.25); color: #70a9ff; border-color: rgba(112, 169, 255, 0.5); }
  .analyse-filter-btn.active.filter-copilot { background: rgba(16, 185, 129, 0.25); color: #34d399; border-color: rgba(52, 211, 153, 0.5); }
  .analyse-filter-btn.active.filter-codex { background: rgba(16, 163, 127, 0.25); color: #10a37f; border-color: rgba(16, 163, 127, 0.5); }
  .analyse-filter-btn.active.filter-cline { background: rgba(56, 139, 253, 0.25); color: #388bfd; border-color: rgba(56, 139, 253, 0.5); }
  .analyse-scope-tabs { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .analyse-scope-label { font-size: 12.5px; opacity: 0.8; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 700; margin-right: 2px; }
  .analyse-scope-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    padding: 5px 12px;
    border-radius: 4px;
    cursor: pointer;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    transition: all 0.15s ease;
    font-weight: 500;
  }
  .analyse-scope-btn:hover { background: var(--vscode-button-secondaryHoverBackground); }
  .analyse-scope-btn.active { font-weight: 600; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border-color: transparent; }

  /* KPI Grid */
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; }
  .kpi-card {
    background: var(--vscode-editorWidget-background);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
    border-radius: 6px;
    padding: 14px 16px;
    transition: border-color 0.15s ease;
  }
  .kpi-card:hover { border-color: var(--vscode-focusBorder, rgba(128, 128, 128, 0.4)); }
  .kpi-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    font-weight: 600;
    opacity: 0.85;
    margin-bottom: 6px;
  }
  .kpi-tag { font-size: 11.5px; padding: 2px 7px; border-radius: 3px; font-weight: 600; text-transform: none; }
  .kpi-tag.blue { background: rgba(112, 169, 255, 0.2); color: #70a9ff; }
  .kpi-tag.amber { background: rgba(229, 192, 123, 0.2); color: #e5c07b; }
  .kpi-tag.green { background: rgba(78, 201, 176, 0.2); color: #4ec9b0; }
  .kpi-value {
    font-size: 26px;
    font-weight: 700;
    line-height: 1.2;
    margin-bottom: 10px;
    font-family: var(--vscode-editor-font-family, monospace);
    letter-spacing: -0.02em;
  }
  .kpi-value.green { color: #4ec9b0; }
  .kpi-rows { display: flex; flex-direction: column; gap: 5px; font-size: 13px; opacity: 0.9; }
  .kpi-row { display: flex; justify-content: space-between; align-items: center; }
  .kpi-num { font-family: var(--vscode-editor-font-family, monospace); font-weight: 600; font-size: 13px; }
  .kpi-num.green { color: #4ec9b0; }
  .kpi-sub-note { opacity: 0.65; font-size: 12px; }

  /* Hourly / Daily Chart */
  .chart-card {
    background: var(--vscode-editorWidget-background);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
    border-radius: 6px;
    padding: 14px 16px;
    position: relative;
  }
  .chart-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 12px;
    flex-wrap: wrap;
    gap: 10px;
  }
  .chart-title { font-weight: 600; font-size: 14px; display: flex; align-items: center; gap: 8px; }
  .chart-title-icon { display: inline-flex; align-items: center; }
  .chart-actions { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
  .chart-toggle-group {
    display: inline-flex;
    border-radius: 4px;
    background: rgba(128, 128, 128, 0.12);
    padding: 2px;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    gap: 2px;
  }
  .chart-toggle-btn {
    font-size: 12.5px;
    padding: 3px 10px;
    border: none;
    background: transparent;
    color: var(--vscode-foreground);
    cursor: pointer;
    border-radius: 3px;
    font-weight: 500;
    transition: all 0.15s ease;
  }
  .chart-toggle-btn.active {
    background: var(--vscode-button-background, #0e639c);
    color: var(--vscode-button-foreground, #fff);
    font-weight: 600;
  }
  .chart-legend { display: flex; gap: 12px; font-size: 12.5px; align-items: center; }
  .legend-item { display: inline-flex; align-items: center; gap: 5px; }
  .legend-dot { width: 10px; height: 10px; border-radius: 2px; }
  .chart-svg-wrap { width: 100%; height: 130px; position: relative; box-sizing: border-box; overflow: hidden; }
  .chart-svg-wrap svg { width: 100%; height: 100%; display: block; overflow: hidden; }
  .chart-x-axis {
    display: flex;
    justify-content: space-between;
    width: 100%;
    height: 20px;
    margin-top: 6px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 12px;
    color: var(--vscode-descriptionForeground, rgba(255, 255, 255, 0.7));
  }
  .bar-group { cursor: pointer; }
  .bar-group:hover rect { filter: brightness(1.25); }

  /* Details Grid (Models & Tools) */
  .details-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; }
  .detail-card {
    background: var(--vscode-editorWidget-background);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
    border-radius: 6px;
    padding: 14px 16px;
    overflow: hidden;
  }
  .full-card {
    background: var(--vscode-editorWidget-background);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
    border-radius: 6px;
    padding: 14px 16px;
    overflow: hidden;
  }
  .detail-card-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
  .detail-card-title { font-weight: 700; font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; opacity: 0.85; }
  .detail-card-sub { font-size: 12px; opacity: 0.7; }
  .model-list { display: flex; flex-direction: column; gap: 10px; }
  .model-row { display: flex; flex-direction: column; gap: 4px; font-size: 13.5px; }
  .model-meta { display: flex; justify-content: space-between; align-items: center; }
  .model-name { font-weight: 600; font-size: 13.5px; display: inline-flex; align-items: center; gap: 6px; }
  .prov-badge { display: inline-flex; align-items: center; }
  .prov-badge svg { width: 14px; height: 14px; }
  .model-stat { opacity: 0.9; font-family: var(--vscode-editor-font-family, monospace); font-size: 12.5px; }
  .model-bar-track { width: 100%; height: 7px; border-radius: 3.5px; background: rgba(128, 128, 128, 0.2); overflow: hidden; margin-top: 3px; }
  .model-bar-fill { height: 100%; border-radius: 3.5px; transition: width 0.25s ease; }
  .model-bar-fill.claude { background-color: #f26522; }
  .model-bar-fill.antigravity { background-color: #4285f4; }
  .model-bar-fill.copilot { background-color: #10b981; }
  .model-bar-fill.codex { background-color: #10a37f; }
  .model-bar-fill.cline { background-color: #388bfd; }

  /* Tool & Content Distribution */
  .tool-content-wrap { display: flex; flex-direction: column; gap: 14px; }
  .tool-list { display: flex; flex-direction: column; gap: 9px; }
  .tool-row { display: flex; flex-direction: column; gap: 4px; font-size: 13.5px; }
  .tool-meta { display: flex; justify-content: space-between; align-items: center; }
  .tool-name { font-weight: 600; font-size: 13px; display: inline-flex; align-items: center; gap: 6px; }
  .tool-stat { opacity: 0.9; font-family: var(--vscode-editor-font-family, monospace); font-size: 12.5px; }
  .tool-bar-track { width: 100%; height: 7px; border-radius: 3.5px; background: rgba(128, 128, 128, 0.2); overflow: hidden; margin-top: 2px; }
  .tool-bar-fill { height: 100%; border-radius: 3.5px; transition: width 0.25s ease; }
  .cmd-actions { display: inline-flex; align-items: center; gap: 8px; }
  .cmd-rule-btn {
    font-size: 11.5px;
    padding: 1px 8px;
    border-radius: 10px;
    cursor: pointer;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    background: transparent;
    color: var(--vscode-textLink-foreground, #3794ff);
  }
  .cmd-rule-btn:hover:not(:disabled) { background: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.2)); }
  .cmd-rule-btn:disabled { opacity: 0.4; cursor: default; }
  .cmd-subs { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
  .cmd-sub {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11.5px;
    padding: 1px 7px;
    border-radius: 10px;
    cursor: pointer;
    border: 1px solid #10b981;
    background: rgba(16, 185, 129, 0.15);
    color: inherit;
  }
  .cmd-sub.off { border-color: var(--vscode-widget-border, rgba(128, 128, 128, 0.25)); background: transparent; opacity: 0.6; }
  .cmd-sub .count { opacity: 0.75; margin-left: 4px; }
  .cmd-sub-more { font-size: 11.5px; opacity: 0.6; padding: 1px 4px; cursor: help; }

  .token-comp-wrap {
    margin-top: 6px;
    padding-top: 12px;
    border-top: 1px dashed var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .token-comp-header { display: flex; justify-content: space-between; align-items: center; }
  .token-comp-title { font-size: 12.5px; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 700; opacity: 0.85; }
  .token-comp-sub { font-size: 12.5px; opacity: 0.75; font-family: var(--vscode-editor-font-family, monospace); }
  .token-comp-track {
    width: 100%;
    height: 12px;
    border-radius: 6px;
    background: rgba(128, 128, 128, 0.18);
    display: flex;
    overflow: hidden;
  }
  .token-comp-seg { height: 100%; transition: width 0.25s ease; }
  .token-comp-legend { display: flex; flex-wrap: wrap; gap: 8px 14px; font-size: 12.5px; margin-top: 2px; }
  .token-comp-item { display: inline-flex; align-items: center; gap: 5px; opacity: 0.9; }
  .token-comp-dot { width: 9px; height: 9px; border-radius: 2px; flex-shrink: 0; }

  /* Project Table */
  .proj-table-wrap { overflow-x: auto; }
  .proj-table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .proj-table th {
    text-align: left;
    padding: 8px 12px;
    opacity: 0.8;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    font-weight: 600;
    font-size: 12.5px;
    position: sticky;
    top: 0;
    background: var(--vscode-editorWidget-background);
    z-index: 1;
  }
  .proj-table td { padding: 8px 12px; border-bottom: 1px solid rgba(128, 128, 128, 0.08); font-size: 13px; }
  .proj-table tr:hover td { background: var(--vscode-list-hoverBackground); }
  .font-mono { font-family: var(--vscode-editor-font-family, monospace); }

  /* History View Styles */
  .history-view {
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: 100%;
  }
  .jenkins-status.running { animation: jenkins-pulse 1.2s ease-in-out infinite; }
  @keyframes jenkins-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
  .jenkins-message { text-align: center; }
  .jenkins-message .history-filter-group { justify-content: center; flex-wrap: wrap; }
  .jenkins-result-failure { color: var(--vscode-errorForeground); }
  .jenkins-footer { align-self: flex-end; opacity: 0.6; }
  .history-table tr.jenkins-step td:nth-child(2) { padding-left: 30px; }
  .history-table tr.jenkins-section td { font-weight: 600; background: var(--vscode-sideBar-background, rgba(128, 128, 128, 0.08)); }
  .history-table tr.jenkins-section .tasks-section-count { margin-left: 6px; }
  .history-table tr.jenkins-section-toggle { cursor: pointer; user-select: none; }
  .history-table tr.jenkins-section-running td { box-shadow: inset 3px 0 0 var(--vscode-charts-blue, #3794ff); background: color-mix(in srgb, var(--vscode-charts-blue, #3794ff) 14%, var(--vscode-editor-background)); }
  .history-table tr.jenkins-section-fav td { box-shadow: inset 3px 0 0 var(--vscode-charts-yellow, #cca700); }
  .history-filter-btn.jenkins-btn-start { --jb-c: var(--vscode-charts-green, #388a34); }
  .history-filter-btn.jenkins-btn-open { --jb-c: var(--vscode-charts-blue, #3794ff); }
  .history-filter-btn.jenkins-btn-start, .history-filter-btn.jenkins-btn-open { background: color-mix(in srgb, var(--jb-c) 22%, var(--vscode-button-secondaryBackground)); border-color: color-mix(in srgb, var(--jb-c) 60%, transparent); }
  .history-filter-btn.jenkins-btn-start:hover, .history-filter-btn.jenkins-btn-open:hover { background: color-mix(in srgb, var(--jb-c) 40%, var(--vscode-button-secondaryBackground)); }
  .history-filter-btn.jenkins-btn-start + .history-filter-btn { margin-left: 6px; }
  .history-table tr.jenkins-section .col-title-expand { margin-right: 8px; }
  .jenkins-step-no { margin-left: 4px; font-size: 11px; font-weight: 700; padding: 0 5px; border-radius: 8px; background: color-mix(in srgb, var(--vscode-charts-blue, #3794ff) 25%, transparent); }
  .col-title-main .task-star-btn { font-size: 14px; margin-right: 4px; }
  .jenkins-active-job { margin: 3px 0 0 44px; max-width: 360px; font-size: 11px; }
  .jenkins-active-line { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0.85; }
  .jenkins-live-progress { --jp-c: var(--vscode-charts-blue, #3794ff); }
  .jenkins-branch { font-size: 11px; opacity: 0.75; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 260px; }
  .jenkins-last-head { display: flex; align-items: center; gap: 6px; min-width: 0; white-space: nowrap; }
  .jenkins-last-head .jenkins-step-no { margin-left: 0; }
  .jenkins-last-times { font-size: 11px; opacity: 0.75; white-space: nowrap; }
  .history-table tr.jenkins-pipeline-detail > td, .history-table tr.jenkins-pipeline-detail:hover > td { padding: 4px 12px 14px 30px; background: transparent; cursor: default; }
  /* width 0 + min-width 100%: the graph scrolls inside the cell instead of widening the table. */
  .jp-wrap { display: flex; flex-direction: column; gap: 8px; width: 0; min-width: 100%; padding-bottom: 4px; }
  .jp-toolbar { display: flex; align-items: center; gap: 8px; font-size: 12px; }
  .jp-toolbar .jp-hint { flex: 1; }
  .jp-hint { font-size: 12px; opacity: 0.75; }
  .jp-grid { display: grid; gap: 6px; padding-top: 8px; border-top: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25)); }
  .jp-head { align-self: stretch; }
  .jp-child { position: relative; }
  .jp-child::before { content: '↳'; position: absolute; left: -13px; top: 6px; opacity: 0.6; }
  .jp-empty { border: 1px dashed var(--vscode-widget-border, rgba(128, 128, 128, 0.25)); border-radius: 4px; opacity: 0.4; }
  .jp-box, .jp-run-label { --jp-c: var(--vscode-widget-border, rgba(128, 128, 128, 0.5)); flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; padding: 6px 8px; font-size: 12px; border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.35)); border-left: 4px solid var(--jp-c); border-radius: 4px; background: color-mix(in srgb, var(--jp-c) 14%, var(--vscode-editor-background)); }
  .jp-run-label { min-width: 0; }
  .jp-box-title { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .jp-link { cursor: pointer; }
  .jp-link:hover { text-decoration: underline; }
  .jp-line { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0.9; }
  .jp-muted { opacity: 0.7; font-style: italic; }
  .jp-actions { display: flex; gap: 4px; justify-content: flex-end; margin-top: auto; padding-top: 4px; }
  .jp-actions .history-filter-btn { padding: 1px 6px; font-size: 11px; }
  .jp-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 22px; padding: 0; border: 1px solid transparent; border-radius: 4px; background: transparent; color: var(--vscode-foreground); cursor: pointer; }
  .jp-icon-btn:hover { background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.2)); border-color: var(--vscode-widget-border, rgba(128, 128, 128, 0.35)); }
  .jp-icon-btn:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
  .jp-progress { height: 4px; margin-top: 2px; border-radius: 2px; overflow: hidden; background: rgba(128, 128, 128, 0.25); }
  .jp-progress > span { display: block; height: 100%; background: var(--jp-c); }
  .jp-success { --jp-c: var(--vscode-testing-iconPassed, #73c991); }
  .jp-failed { --jp-c: var(--vscode-testing-iconFailed, #f14c4c); }
  .jp-unstable { --jp-c: var(--vscode-charts-orange, #d18616); }
  .jp-running { --jp-c: var(--vscode-charts-yellow, #cca700); }
  .jp-running .jp-box-title { animation: jenkins-pulse 1.2s ease-in-out infinite; }
  .jp-queued, .jp-pending, .jp-manual { --jp-c: var(--vscode-charts-blue, #3794ff); }
  .jp-aborted, .jp-notbuilt, .jp-skipped, .jp-unknown { --jp-c: var(--vscode-disabledForeground, #888); }
  .jp-skipped, .jp-unknown, .jp-pending { border-style: dashed; }
  .release-progress-wrap { display: flex; align-items: center; gap: 8px; }
  .release-progress { display: flex; width: 110px; height: 6px; border-radius: 3px; overflow: hidden; background: rgba(128, 128, 128, 0.2); }
  .release-progress-done { background: var(--vscode-charts-green, #4ec9b0); }
  .release-progress-inprogress { background: var(--vscode-charts-blue, #70a9ff); }
  .release-progress-text { font-size: 12px; opacity: 0.8; white-space: nowrap; }
  .history-table tr.release-week td { font-size: 12px; font-weight: 600; opacity: 0.85; padding-top: 10px; }
  .history-table tr.release-week.is-current td { color: var(--vscode-textLink-foreground); opacity: 1; }
  .history-table tr.release-week .tasks-section-count { margin-left: 6px; }
  .history-table tr.release-issues-detail > td { padding: 6px 12px 12px 30px; }
  .history-table .release-issues-table th { position: static; }
  .history-table .release-issues-table td { padding: 5px 10px; }
  .release-issue-status { display: inline-block; padding: 1px 8px; border-radius: 10px; font-size: 11px; font-weight: 600; white-space: nowrap; background: color-mix(in srgb, var(--ri-c) 25%, transparent); }
  .release-issue-status.is-toDo { --ri-c: var(--vscode-descriptionForeground, #888888); }
  .release-issue-status.is-inProgress { --ri-c: var(--vscode-charts-blue, #3794ff); }
  .release-issue-status.is-done { --ri-c: var(--vscode-charts-green, #388a34); }
  .release-issue-assignee { margin-top: 3px; font-size: 11px; opacity: 0.75; white-space: nowrap; }
  .release-issue-actions { display: flex; gap: 6px; flex-wrap: wrap; }
  .release-issue-key { font-weight: 600; margin-right: 8px; }
  .history-table tr.mi-section td { --mi-c: var(--vscode-descriptionForeground, #888888); box-shadow: inset 3px 0 0 var(--mi-c); }
  .history-table tr.mi-section.mi-inProgress td { --mi-c: var(--vscode-charts-blue, #3794ff); }
  .history-table tr.mi-section.mi-done td { --mi-c: var(--vscode-charts-green, #388a34); }
  .history-table tr.mi-section .col-title-expand { margin-right: 8px; }
  .history-table tr.mi-section .tasks-section-count { margin-left: 6px; }
  .mi-dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; background: var(--mi-c); }
  .mi-issue-title { font-weight: 600; }
  .mi-issue-sub { font-size: 11px; opacity: 0.65; margin-top: 2px; }
  .mi-chips { display: flex; flex-wrap: wrap; gap: 4px; }
  .mi-chip { font-size: 11px; padding: 1px 7px; border-radius: 10px; white-space: nowrap; background: rgba(128, 128, 128, 0.18); }
  .mi-chip.is-role { background: color-mix(in srgb, var(--vscode-charts-blue, #3794ff) 22%, transparent); }
  .mi-icon { width: 16px; height: 16px; vertical-align: -3px; margin-right: 6px; flex-shrink: 0; }
  .mi-nowrap { white-space: nowrap; }
  .mi-actions { display: flex; gap: 6px; flex-wrap: nowrap; }
  .history-loader {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 70px 20px;
    gap: 16px;
    color: var(--vscode-descriptionForeground);
  }
  .history-content {
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: 100%;
  }
  .history-toolbar {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-bottom: 16px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
  }
  .history-secondary-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    width: 100%;
    margin-top: 2px;
  }
  .history-search-group {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: 1;
    max-width: 440px;
    min-width: 240px;
  }
  .history-filters-inline {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
  }
  .history-filter-group {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .history-label {
    font-size: 11.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    opacity: 0.75;
  }
  .history-provider-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 12px;
    border-radius: 4px;
    font-size: 13.5px;
    font-weight: 500;
    cursor: pointer;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    transition: all 0.15s ease;
  }
  .history-provider-btn:hover { background: var(--vscode-button-secondaryHoverBackground); }
  .history-provider-btn svg { width: 15px; height: 15px; display: block; }
  .history-provider-btn.active {
    font-weight: 600;
    border-color: transparent;
  }
  .history-provider-btn.active[data-provider="all"] {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
  }
  .history-provider-btn.active.filter-claude { background: rgba(242, 101, 34, 0.25); color: #ff9e79; border-color: rgba(255, 158, 121, 0.5); }
  .history-provider-btn.active.filter-antigravity { background: rgba(66, 133, 244, 0.25); color: #70a9ff; border-color: rgba(112, 169, 255, 0.5); }
  .history-provider-btn.active.filter-copilot { background: rgba(16, 185, 129, 0.25); color: #34d399; border-color: rgba(52, 211, 153, 0.5); }
  .history-provider-btn.active.filter-codex { background: rgba(16, 163, 127, 0.25); color: #10a37f; border-color: rgba(16, 163, 127, 0.5); }
  .history-provider-btn.active.filter-cline { background: rgba(56, 139, 253, 0.25); color: #388bfd; border-color: rgba(56, 139, 253, 0.5); }

  .history-filter-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    border-radius: 4px;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    transition: all 0.15s ease;
  }
  .history-filter-btn:hover { background: var(--vscode-button-secondaryHoverBackground); }
  .history-filter-btn.active {
    font-weight: 600;
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border-color: transparent;
  }
  .history-select {
    background: var(--vscode-dropdown-background);
    color: var(--vscode-dropdown-foreground);
    border: 1px solid var(--vscode-dropdown-border, var(--vscode-widget-border, rgba(128, 128, 128, 0.3)));
    border-radius: 4px;
    padding: 3px 8px;
    font-size: 12.5px;
    height: 28px;
    outline: none;
    cursor: pointer;
    max-width: 180px;
  }
  .history-search-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .history-search-box {
    display: flex;
    align-items: center;
    position: relative;
    flex: 1;
    max-width: 500px;
  }
  .history-search-box .search-icon {
    position: absolute;
    left: 10px;
    top: 50%;
    transform: translateY(-50%);
    pointer-events: none;
    display: flex;
    align-items: center;
    color: var(--vscode-descriptionForeground, rgba(128, 128, 128, 0.7));
    opacity: 0.8;
    z-index: 1;
  }
  .history-search-box .search-icon svg { width: 14px; height: 14px; display: block; }
  .history-search-box .search-input {
    width: 100%;
    height: 28px;
    padding: 4px 28px 4px 34px !important;
    border-radius: 4px;
    font-size: 12.5px;
    background: var(--vscode-input-background) !important;
    color: var(--vscode-input-foreground) !important;
    border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.3)) !important;
    outline: none;
    box-sizing: border-box;
    font-family: inherit;
    transition: all 0.15s ease;
  }
  .history-search-box .search-input:focus {
    border-color: var(--vscode-focusBorder) !important;
  }
  .history-search-box .search-clear-btn {
    position: absolute;
    right: 6px;
    top: 50%;
    transform: translateY(-50%);
    background: transparent;
    border: none;
    color: var(--vscode-descriptionForeground, rgba(128, 128, 128, 0.7));
    cursor: pointer;
    padding: 2px 4px;
    font-size: 13px;
    line-height: 1;
    border-radius: 2px;
    z-index: 2;
  }
  .history-search-box .search-clear-btn:hover {
    color: var(--vscode-foreground);
    background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.2));
  }
  .history-count-badge {
    font-size: 12px;
    opacity: 0.8;
    white-space: nowrap;
    font-weight: 500;
  }

  .history-table-wrap {
    width: 100%;
    overflow-x: auto;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
    border-radius: 6px;
    background: var(--vscode-editor-background);
  }
  .history-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
    line-height: 1.4;
    text-align: left;
  }
  .history-table th {
    background: var(--vscode-sideBar-background, rgba(128, 128, 128, 0.08));
    padding: 8px 10px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
    font-weight: 600;
    font-size: 12px;
    color: var(--vscode-foreground);
    white-space: nowrap;
    position: sticky;
    top: 0;
    z-index: 2;
    user-select: none;
  }
  .history-table th.sortable { cursor: pointer; }
  .history-table th.sortable:hover { background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.15)); }
  .history-table th .sort-icon { display: inline-block; width: 12px; margin-left: 3px; font-size: 10px; opacity: 0.8; }
  .history-table th.text-center, .history-table td.text-center { text-align: center; }
  .history-table th.text-right, .history-table td.text-right { text-align: right; }
  .history-table td {
    padding: 8px 10px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.08));
    vertical-align: middle;
  }
  .history-table tr.history-row {
    cursor: pointer;
    transition: background 0.1s ease;
  }
  .history-table tr.history-row:hover td {
    background: var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.08));
  }
  .history-table tr.history-row.expanded td {
    background: var(--vscode-list-activeSelectionBackground, rgba(128, 128, 128, 0.1));
  }
  .history-detail-row {
    background: var(--vscode-editorWidget-background, rgba(0, 0, 0, 0.15));
  }
  .history-detail-row td {
    padding: 12px 16px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
  }
  .col-title-wrap {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-width: 320px;
  }
  .col-title-main {
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .col-title-expand {
    font-size: 10px;
    opacity: 0.6;
    transition: transform 0.15s ease;
    display: inline-block;
  }
  .col-title-sub {
    font-size: 11px;
    opacity: 0.65;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .col-provider-model {
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
  .col-model-name {
    font-size: 11.5px;
    opacity: 0.8;
  }
  .status-badge {
    display: inline-block;
    padding: 2px 7px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  .status-badge.status-waiting { background: rgba(229, 192, 123, 0.18); color: var(--vscode-charts-orange, #e5c07b); border: 1px solid rgba(229, 192, 123, 0.4); }
  .status-badge.status-busy { background: rgba(97, 175, 239, 0.18); color: var(--vscode-charts-blue, #61afef); border: 1px solid rgba(97, 175, 239, 0.4); }
  .status-badge.status-bookmarked { background: rgba(198, 120, 221, 0.18); color: #c678dd; border: 1px solid rgba(198, 120, 221, 0.4); }
  .status-badge.status-idle { background: rgba(152, 195, 121, 0.18); color: var(--vscode-charts-green, #98c379); border: 1px solid rgba(152, 195, 121, 0.4); }
  .status-badge.status-done { background: rgba(128, 128, 128, 0.18); color: var(--vscode-disabledForeground, #888); border: 1px solid rgba(128, 128, 128, 0.3); }

  .history-actions-cell {
    white-space: nowrap;
    text-align: left;
  }
  .col-action-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: none;
    border: 1px solid transparent;
    border-radius: 4px;
    cursor: pointer;
    width: 24px;
    height: 24px;
    padding: 0;
    font-size: 13.5px;
    line-height: 1;
    opacity: 0.9;
    transition: all 0.15s ease;
  }
  .col-action-btn svg {
    display: block;
    pointer-events: none;
  }
  .col-action-btn:hover {
    opacity: 1;
    background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.2));
    border-color: var(--vscode-widget-border, rgba(128, 128, 128, 0.3));
  }
  .col-action-btn.jira-btn {
    color: #2684ff;
  }
  .col-action-btn.jira-btn.jira-inactive {
    color: inherit;
    opacity: 0.6;
  }
  .col-action-btn.jira-btn.jira-inactive:hover {
    opacity: 1;
    color: #2684ff;
  }
  .col-action-btn.jira-btn.jira-active {
    color: #2684ff;
    opacity: 0.95;
    background: rgba(38, 132, 255, 0.12);
    border-color: rgba(38, 132, 255, 0.3);
  }
  .col-jira-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 4px;
    background: rgba(38, 132, 255, 0.12);
    color: #4c9aff;
    border: 1px solid rgba(38, 132, 255, 0.3);
    cursor: pointer;
    white-space: nowrap;
    vertical-align: middle;
    transition: background 0.15s, border-color 0.15s;
  }
  .col-jira-pill:hover {
    background: rgba(38, 132, 255, 0.25);
    border-color: #2684ff;
  }
  .col-jira-pill svg {
    display: block;
    pointer-events: none;
  }
  .hist-detail-jira-section {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 6px 10px;
    background: rgba(38, 132, 255, 0.08);
    border: 1px solid rgba(38, 132, 255, 0.2);
    border-radius: 5px;
    font-size: 12px;
  }
  .hist-jira-btn-sm {
    background: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.2));
    color: var(--vscode-button-secondaryForeground, inherit);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.3));
    padding: 2px 7px;
    font-size: 11px;
    border-radius: 4px;
    cursor: pointer;
    transition: background 0.15s;
  }
  .hist-jira-btn-sm:hover {
    background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.35));
  }
  .card-jira-pill {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 10px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-weight: 600;
    padding: 1px 5px;
    border-radius: 3px;
    background: rgba(38, 132, 255, 0.15);
    color: #4c9aff;
    border: 1px solid rgba(38, 132, 255, 0.3);
    cursor: pointer;
    vertical-align: middle;
  }
  .card-jira-pill:hover {
    background: rgba(38, 132, 255, 0.25);
  }
  .card-jira-pill svg {
    display: block;
    pointer-events: none;
  }
  .card-jira-add-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 10px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-weight: 500;
    padding: 1px 5px;
    border-radius: 3px;
    background: transparent;
    color: var(--vscode-descriptionForeground, rgba(128, 128, 128, 0.8));
    border: 1px dashed var(--vscode-widget-border, rgba(128, 128, 128, 0.3));
    cursor: pointer;
    vertical-align: middle;
    transition: all 0.15s ease;
    line-height: 1.2;
    opacity: 0.7;
  }
  .card-jira-add-btn:hover {
    opacity: 1;
    background: rgba(38, 132, 255, 0.15);
    color: #4c9aff;
    border-color: rgba(38, 132, 255, 0.4);
    border-style: solid;
  }
  .card-jira-add-btn svg {
    display: block;
    pointer-events: none;
  }
  .history-pagination {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    padding: 12px 16px;
    border-top: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.15));
  }
  .history-pagination-left, .history-pagination-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .history-page-btn {
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    border-radius: 4px;
    cursor: pointer;
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 500;
  }
  .history-page-btn:hover:not(:disabled) { background: var(--vscode-button-secondaryHoverBackground); }
  .history-page-btn:disabled { opacity: 0.35; cursor: default; }
  .history-page-info { font-size: 12px; font-weight: 600; opacity: 0.9; padding: 0 4px; }
  .history-page-summary { font-size: 11.5px; opacity: 0.75; }
  .history-page-size-select {
    background: var(--vscode-dropdown-background);
    color: var(--vscode-dropdown-foreground);
    border: 1px solid var(--vscode-dropdown-border, rgba(128, 128, 128, 0.25));
    border-radius: 4px;
    padding: 3px 6px;
    font-size: 11.5px;
    cursor: pointer;
  }
  .diff-tag {
    font-size: 11.5px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-weight: 600;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .diff-tag.added { color: #89ca78; }
  .diff-tag.removed { color: #ef596f; }
  .diff-tag.zero { opacity: 0.55; }
  .diff-tag.na { opacity: 0.45; font-style: normal; }

  /* Detail Card inside Row */
  .hist-detail-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .hist-detail-prompt-box {
    background: rgba(128, 128, 128, 0.08);
    border-left: 3px solid var(--vscode-button-background);
    padding: 8px 12px;
    border-radius: 0 4px 4px 0;
    font-size: 12px;
    line-height: 1.45;
    max-height: 100px;
    overflow-y: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .hist-detail-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
    gap: 8px;
  }
  .hist-detail-chip {
    background: rgba(128, 128, 128, 0.06);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.15));
    border-radius: 4px;
    padding: 6px 10px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .hist-detail-label { font-size: 11px; opacity: 0.7; }
  .hist-detail-val { font-size: 13px; font-weight: 600; font-family: monospace; }
  .hist-tools-wrap { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .hist-tool-pill {
    background: rgba(128, 128, 128, 0.12);
    border-radius: 4px;
    padding: 2px 8px;
    font-size: 11.5px;
    font-weight: 500;
  }
  .hist-detail-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 11.5px;
    opacity: 0.75;
    padding-top: 6px;
    border-top: 1px dashed rgba(128, 128, 128, 0.15);
  }
  .hist-copy-link {
    cursor: pointer;
    text-decoration: underline;
    opacity: 0.9;
  }
  .hist-copy-link:hover { opacity: 1; color: var(--vscode-textLink-foreground, #3794ff); }

  /* Dashboard Footer */
  .dashboard-footer {
    margin-top: 40px;
    padding: 16px 0 12px;
    border-top: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.18));
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 11.5px;
    color: var(--vscode-descriptionForeground, rgba(128, 128, 128, 0.7));
    user-select: none;
  }
  .dashboard-footer a {
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;
    opacity: 0.85;
  }
  .dashboard-footer a:hover {
    color: var(--vscode-textLink-foreground, #3794ff);
    opacity: 1;
  }
  .dashboard-footer .footer-sep {
    opacity: 0.5;
  }
  /* Tasks View */
  .tasks-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    overflow-y: auto;
    padding: 16px 24px;
    gap: 16px;
    box-sizing: border-box;
  }
  .tasks-toolbar {
    display: flex;
    flex-direction: column;
    gap: 12px;
    background: var(--vscode-editor-background);
    padding: 12px 16px;
    border-radius: 6px;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
  }
  .tasks-toolbar-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
  }
  .tasks-filter-group {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }
  .tasks-actions-right {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-left: auto;
  }
  .tasks-toggle-label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    cursor: pointer;
    user-select: none;
    color: var(--vscode-foreground);
    opacity: 0.9;
  }
  .tasks-toggle-label input[type="checkbox"] {
    cursor: pointer;
    margin: 0;
  }
  .tasks-search-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .tasks-content {
    display: flex;
    flex-direction: column;
    gap: 16px;
    flex: 1;
    min-height: 0;
  }
  .tasks-section-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
    flex-wrap: wrap;
    gap: 8px;
  }
  .tasks-section-header.tasks-fav-toggle {
    cursor: pointer;
    user-select: none;
    padding: 4px 6px;
    border-radius: 4px;
    transition: background 0.15s ease;
  }
  .tasks-section-header.tasks-fav-toggle:hover {
    background: var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.08));
  }
  .tasks-fav-chevron {
    font-size: 11px;
    display: inline-block;
    opacity: 0.7;
    width: 14px;
    text-align: center;
  }
  .tasks-section-title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--vscode-foreground);
  }
  .tasks-section-count {
    font-size: 11px;
    padding: 1px 7px;
    border-radius: 10px;
    background: rgba(245, 158, 11, 0.2);
    color: #fbbf24;
    font-weight: 600;
  }
  .tasks-section-hint {
    font-size: 11.5px;
    color: var(--vscode-descriptionForeground);
    opacity: 0.85;
  }
  .tasks-favorites-section {
    display: flex;
    flex-direction: column;
  }
  .tasks-fav-table-wrap {
    width: 100%;
    overflow-x: auto;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    border-radius: 6px;
    background: var(--vscode-editor-background);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
  }
  .tasks-fav-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
    line-height: 1.4;
    text-align: left;
  }
  .tasks-fav-table th {
    background: var(--vscode-sideBar-background, rgba(128, 128, 128, 0.08));
    padding: 8px 12px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
    font-weight: 600;
    font-size: 11.5px;
    text-transform: uppercase;
    letter-spacing: 0.3px;
    color: var(--vscode-foreground);
    opacity: 0.85;
    user-select: none;
    box-sizing: border-box;
  }
  .tasks-fav-table th.col-star,
  .tasks-fav-table td.col-star {
    width: 36px;
    min-width: 36px;
    max-width: 36px;
    text-align: center;
    padding: 8px 4px;
    box-sizing: border-box;
  }
  .tasks-fav-table th.col-project,
  .tasks-fav-table td.col-project {
    width: 130px;
    white-space: nowrap;
    box-sizing: border-box;
  }
  .tasks-fav-table th.col-task,
  .tasks-fav-table td.col-task {
    width: 100%;
    box-sizing: border-box;
  }
  .tasks-fav-table th.col-status,
  .tasks-fav-table td.col-status {
    width: 1%;
    white-space: nowrap;
    text-align: right;
    box-sizing: border-box;
  }
  .tasks-fav-table td.col-status .task-status-wrap {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    white-space: nowrap;
    gap: 6px;
  }
  .tasks-fav-table th.col-lastrun,
  .tasks-fav-table td.col-lastrun {
    width: 1%;
    white-space: nowrap;
    text-align: right;
    box-sizing: border-box;
    font-size: 12px;
    opacity: 0.85;
  }
  .task-lastrun-inline {
    font-size: 11px;
    opacity: 0.75;
    margin-left: 4px;
  }
  .tasks-fav-table th.col-action,
  .tasks-fav-table td.col-action {
    width: 1%;
    white-space: nowrap;
    text-align: right;
    box-sizing: border-box;
  }
  .tasks-fav-table td {
    padding: 8px 12px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.08));
    vertical-align: middle;
    box-sizing: border-box;
  }
  .tasks-fav-table tr:last-child td {
    border-bottom: none;
  }
  .tasks-fav-table tr.tasks-fav-row:hover td {
    background: var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.06));
  }
  .task-star-btn {
    background: none;
    border: none;
    cursor: pointer;
    font-size: 16px;
    padding: 2px 4px;
    line-height: 1;
    border-radius: 3px;
    color: var(--vscode-descriptionForeground);
    opacity: 0.6;
    transition: opacity 0.15s ease, color 0.15s ease, transform 0.1s ease;
  }
  .task-star-btn:hover {
    opacity: 1;
    color: #fbbf24;
    transform: scale(1.18);
  }
  .task-star-btn.is-fav {
    opacity: 1;
    color: #fbbf24;
  }
  .task-card-star-btn {
    position: absolute;
    top: 10px;
    right: 10px;
    background: none;
    border: none;
    cursor: pointer;
    font-size: 16px;
    padding: 3px 6px;
    line-height: 1;
    border-radius: 4px;
    color: var(--vscode-descriptionForeground);
    opacity: 0.45;
    transition: opacity 0.15s ease, color 0.15s ease, transform 0.1s ease;
    z-index: 2;
  }
  .task-card:hover .task-card-star-btn {
    opacity: 0.85;
  }
  .task-card-star-btn:hover {
    opacity: 1 !important;
    color: #fbbf24 !important;
    transform: scale(1.2);
  }
  .task-card-star-btn.is-fav {
    opacity: 1;
    color: #fbbf24;
  }
  .task-card.is-favorite {
    border-color: rgba(245, 158, 11, 0.4);
    box-shadow: 0 1px 6px rgba(245, 158, 11, 0.1);
  }
  .tasks-favorites-hint-banner {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    border-radius: 6px;
    background: rgba(245, 158, 11, 0.08);
    border: 1px dashed rgba(245, 158, 11, 0.3);
    font-size: 12px;
    color: var(--vscode-foreground);
  }
  .hint-star {
    font-size: 16px;
    color: #fbbf24;
  }
  .hint-star-sample {
    font-size: 14px;
    color: #fbbf24;
  }
  .task-fav-name {
    font-size: 13px;
    font-weight: 600;
    color: var(--vscode-foreground);
    line-height: 1.3;
  }
  .task-fav-detail {
    font-size: 11.5px;
    color: var(--vscode-descriptionForeground);
    margin-top: 2px;
    line-height: 1.3;
  }
  .task-fav-meta {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-top: 3px;
  }
  .tasks-all-section {
    display: flex;
    flex-direction: column;
    flex: 1;
  }
  .tasks-grid-wrap {
    flex: 1;
    min-height: 0;
  }
  .tasks-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    gap: 14px;
  }
  .task-card {
    background: var(--vscode-editor-background);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    border-radius: 6px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    transition: transform 0.1s ease, border-color 0.15s ease, box-shadow 0.15s ease;
    position: relative;
  }
  .task-card:hover {
    border-color: var(--vscode-focusBorder, #007acc);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
  }
  .task-card-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }
  .task-card-title-wrap {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .task-title {
    font-size: 14px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--vscode-foreground);
    word-break: break-word;
  }
  .task-detail {
    font-size: 12px;
    color: var(--vscode-descriptionForeground, rgba(128, 128, 128, 0.8));
    line-height: 1.4;
    word-break: break-word;
  }
  .task-meta-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }
  .task-pill {
    font-size: 11px;
    padding: 2px 6px;
    border-radius: 3px;
    font-weight: 500;
    background: var(--vscode-badge-background, rgba(128, 128, 128, 0.2));
    color: var(--vscode-badge-foreground);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
  }
  .task-pill.build-pill {
    background: rgba(59, 130, 246, 0.15);
    color: #60a5fa;
    border-color: rgba(59, 130, 246, 0.3);
  }
  .task-pill.default-pill {
    background: rgba(16, 185, 129, 0.15);
    color: #34d399;
    border-color: rgba(16, 185, 129, 0.3);
  }
  .task-pill.deps-pill {
    background: rgba(245, 158, 11, 0.15);
    color: #fbbf24;
    border-color: rgba(245, 158, 11, 0.3);
  }
  .task-card-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: auto;
    padding-top: 10px;
    border-top: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.15));
  }
  .task-status-wrap {
    font-size: 11.5px;
    line-height: 1.3;
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--vscode-descriptionForeground);
    min-width: 0;
  }
  .task-status-wrap.running {
    color: #60a5fa;
    font-weight: 500;
  }
  .task-status-wrap.success {
    color: #34d399;
  }
  .task-status-wrap.error {
    color: #f87171;
  }
  .task-run-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 500;
    padding: 5px 12px;
    border-radius: 4px;
    background: var(--vscode-button-background, #007acc);
    color: var(--vscode-button-foreground, #ffffff);
    border: none;
    cursor: pointer;
    transition: background-color 0.15s ease, opacity 0.15s ease;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .task-run-btn:hover:not(:disabled) {
    background: var(--vscode-button-hoverBackground, #0062a3);
  }
  .task-run-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  .task-run-btn.is-running {
    background: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.2));
    color: var(--vscode-foreground);
  }
  .task-spinner-sm {
    width: 12px;
    height: 12px;
    box-sizing: border-box;
    border: 2px solid rgba(128, 128, 128, 0.3);
    border-top-color: currentColor;
    border-radius: 50%;
    animation: dashboard-spin 0.8s linear infinite;
    display: inline-block;
    vertical-align: -1px;
    flex-shrink: 0;
  }
  .tasks-empty-state {
    padding: 40px 20px;
    text-align: center;
    color: var(--vscode-descriptionForeground);
    font-size: 13px;
  }
  /* Audits View Styles */
  .audits-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    overflow-y: auto;
    padding: 16px 24px;
    gap: 16px;
    box-sizing: border-box;
  }
  .audits-toolbar {
    display: flex;
    flex-direction: column;
    background: var(--vscode-editor-background);
    padding: 12px 16px;
    border-radius: 6px;
    border: 1px solid var(--vscode-widget-border, #3c3c3c);
    gap: 12px;
  }
  .audits-toolbar-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
  }
  .audits-toolbar-subrow {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
    padding-top: 4px;
    border-top: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.12));
  }
  .audits-filter-chips {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .audits-filter-chip {
    background: var(--vscode-sideBar-background, rgba(0, 0, 0, 0.2));
    color: var(--vscode-descriptionForeground);
    border: 1px solid var(--vscode-widget-border, #3c3c3c);
    border-radius: 14px;
    padding: 3px 10px;
    font-size: 11.5px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    transition: all 0.12s ease;
  }
  .audits-filter-chip:hover {
    background: var(--vscode-toolbar-hoverBackground, rgba(90, 93, 94, 0.2));
    color: var(--vscode-foreground);
  }
  .audits-filter-chip.active {
    background: var(--vscode-button-secondaryBackground, #3a3d41);
    color: var(--vscode-button-secondaryForeground, #ffffff);
    border-color: var(--vscode-focusBorder, #007fd4);
    font-weight: 600;
  }
  .audits-filter-chip .chip-count {
    background: rgba(128, 128, 128, 0.2);
    padding: 1px 6px;
    border-radius: 10px;
    font-size: 10px;
    font-weight: 500;
  }
  .audits-search-input {
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, #3c3c3c);
    padding: 6px 12px;
    border-radius: 4px;
    font-size: 13px;
    min-width: 250px;
    outline: none;
  }
  .audits-stats-text {
    font-size: 12px;
    color: var(--vscode-descriptionForeground);
  }
  .audit-scope-bar {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    margin-top: 2px;
  }
  .audit-scope-label {
    color: var(--vscode-descriptionForeground);
    font-size: 11px;
    margin-right: 2px;
  }
  .audit-scope-pill {
    background: transparent;
    border: 1px solid var(--vscode-widget-border, #3c3c3c);
    color: var(--vscode-descriptionForeground);
    padding: 2px 7px;
    border-radius: 10px;
    cursor: pointer;
    font-size: 11px;
    line-height: 1.2;
    transition: all 0.1s ease;
  }
  .audit-scope-pill:hover:not(:disabled) {
    color: var(--vscode-foreground);
    background: var(--vscode-toolbar-hoverBackground, rgba(90, 93, 94, 0.2));
  }
  .audit-scope-pill.active {
    background: var(--vscode-button-secondaryBackground, #3a3d41);
    color: var(--vscode-foreground);
    border-color: var(--vscode-focusBorder, #007fd4);
    font-weight: 500;
  }
  .audit-scope-pill:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .audits-table-wrap {
    width: 100%;
    overflow-x: auto;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    border-radius: 6px;
    background: var(--vscode-editor-background);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
  }
  .audits-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
    line-height: 1.4;
    text-align: left;
  }
  .audits-table th {
    background: var(--vscode-sideBar-background, rgba(128, 128, 128, 0.08));
    padding: 8px 12px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
    font-weight: 600;
    font-size: 11.5px;
    text-transform: uppercase;
    letter-spacing: 0.3px;
    color: var(--vscode-foreground);
    opacity: 0.85;
    user-select: none;
    box-sizing: border-box;
    white-space: nowrap;
  }
  .audits-table th:hover {
    opacity: 1;
  }
  .audits-table th .sort-icon {
    font-size: 10px;
    opacity: 0.6;
    margin-left: 3px;
  }
  .audits-table td {
    padding: 8px 12px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.08));
    vertical-align: middle;
    box-sizing: border-box;
  }
  .audits-table tr.audit-row {
    cursor: pointer;
    transition: background 0.1s ease;
  }
  .audits-table tr.audit-row:hover td {
    background: var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.06));
  }
  .audits-table tr.audit-row.status-passed {
    border-left: 3px solid #4caf50;
  }
  .audits-table tr.audit-row.status-warning {
    border-left: 3px solid #ff9800;
  }
  .audits-table tr.audit-row.status-error {
    border-left: 3px solid #f44336;
  }
  .audits-table tr.audit-row.status-never {
    border-left: 3px solid transparent;
  }
  .audits-table tr.audit-row.running {
    border-left: 3px solid #2196f3;
    animation: audit-pulse 1.5s infinite;
  }
  .audits-table td.col-expand {
    width: 32px;
    min-width: 32px;
    max-width: 32px;
    text-align: center;
    padding: 8px 4px;
    color: var(--vscode-descriptionForeground);
  }
  .audits-table td.col-daily,
  .audits-table th.col-daily {
    width: 38px;
    min-width: 38px;
    max-width: 38px;
    text-align: center;
    padding: 8px 2px;
  }
  .audit-daily-btn {
    background: none;
    border: 1px solid transparent;
    border-radius: 4px;
    padding: 2px 4px;
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
    opacity: 0.35;
    filter: grayscale(1);
    transition: all 0.15s ease;
  }
  .audit-daily-btn:hover {
    opacity: 0.9;
    filter: grayscale(0.2);
    background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.15));
  }
  .audit-daily-btn.active {
    opacity: 1;
    filter: grayscale(0);
    background: rgba(76, 175, 80, 0.18);
    border-color: rgba(76, 175, 80, 0.45);
    box-shadow: 0 0 6px rgba(76, 175, 80, 0.25);
  }
  .audit-expand-icon {
    font-size: 10px;
    display: inline-block;
    transition: transform 0.15s ease;
  }
  .audits-table td.col-project {
    white-space: nowrap;
    font-weight: 600;
    font-size: 13px;
  }
  .audits-table td.col-cr,
  .audits-table td.col-sec,
  .audits-table td.col-perf {
    white-space: nowrap;
    width: 1%;
    vertical-align: middle;
  }
  .audits-table td.col-review {
    white-space: nowrap;
    width: 1%;
  }
  .audits-table td.col-summary {
    max-width: 320px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--vscode-descriptionForeground);
  }
  .audits-table td.col-actions {
    white-space: nowrap;
    text-align: right;
    width: 1%;
  }
  .audit-row-actions {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }
  .audits-table tr.audit-detail-row td {
    background: var(--vscode-sideBar-background, rgba(0, 0, 0, 0.18));
    padding: 12px 16px 14px 44px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.18));
  }
  .audit-detail-content {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .audit-detail-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
    gap: 12px;
  }
  .audit-detail-card {
    background: var(--vscode-editor-background);
    padding: 10px 14px;
    border-radius: 4px;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.15));
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .audit-detail-card-title {
    font-size: 12px;
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .audit-detail-summary {
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
    padding: 8px 12px;
    border-radius: 4px;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.15));
  }
  .audit-detail-meta {
    font-size: 11.5px;
    color: var(--vscode-descriptionForeground);
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
    align-items: center;
  }
  .audit-detail-actions {
    display: flex;
    gap: 8px;
    align-items: center;
    margin-top: 4px;
    flex-wrap: wrap;
  }
  @keyframes audit-pulse {
    0% { opacity: 1; }
    50% { opacity: 0.65; }
    100% { opacity: 1; }
  }
  .audit-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    line-height: 1.2;
    padding: 2px 8px;
    border-radius: 10px;
    font-weight: 500;
    vertical-align: middle;
  }
  .badge-passed { background: rgba(76, 175, 80, 0.15); color: #81c784; }
  .badge-warning { background: rgba(255, 152, 0, 0.15); color: #ffb74d; }
  .badge-error { background: rgba(244, 67, 54, 0.15); color: #e57373; }
  .badge-never { background: rgba(158, 158, 158, 0.15); color: #9e9e9e; }
  .badge-running { background: rgba(33, 150, 243, 0.15); color: #64b5f6; }
  .badge-pending { background: rgba(255, 152, 0, 0.2); color: #ffb74d; }
  .badge-reviewed { background: rgba(76, 175, 80, 0.2); color: #81c784; }
  .audit-btn {
    background: var(--vscode-button-secondaryBackground, #3a3d41);
    color: var(--vscode-button-secondaryForeground, #ffffff);
    border: 1px solid var(--vscode-widget-border, transparent);
    padding: 5px 10px;
    border-radius: 4px;
    font-size: 12px;
    cursor: pointer;
    transition: background 0.1s ease;
  }
  .audit-btn:hover:not(:disabled) {
    background: var(--vscode-button-secondaryHoverBackground, #45494e);
  }
  .audit-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .audit-btn.btn-review {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
  }
  .audit-btn.btn-review:hover:not(:disabled) {
    background: var(--vscode-button-hoverBackground);
  }
  .audit-btn.btn-all {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    font-weight: 500;
  }
  .audit-btn.btn-all:hover:not(:disabled) {
    background: var(--vscode-button-hoverBackground);
  }
  .audit-btn.btn-ack {
    background: #2e7d32;
    color: #ffffff;
    font-weight: 500;
  }
  .audit-btn.btn-ack:hover:not(:disabled) {
    background: #388e3c;
  }
  .audit-btn.btn-dispatch {
    background: #0288d1;
    color: #ffffff;
    font-weight: 500;
  }
  .audit-btn.btn-dispatch:hover:not(:disabled) {
    background: #039be5;
  }
  .audit-btn.btn-delete {
    background: #c62828;
    color: #ffffff;
    font-weight: 500;
  }
  .audit-btn.btn-delete:hover:not(:disabled) {
    background: #d32f2f;
  }
  .audit-btn.btn-cancel {
    background: rgba(239, 83, 80, 0.15);
    color: #ef5350;
    border-color: rgba(239, 83, 80, 0.4);
    font-weight: 500;
  }
  .audit-btn.btn-cancel:hover:not(:disabled) {
    background: #c62828;
    color: #ffffff;
  }
  .audit-btn.btn-dismiss {
    background: rgba(255, 193, 7, 0.15);
    color: #ffd54f;
    border-color: rgba(255, 193, 7, 0.35);
    font-weight: 500;
  }
  .audit-btn.btn-dismiss:hover:not(:disabled) {
    background: rgba(255, 193, 7, 0.28);
    color: #ffe082;
  }
  .audit-progress-bar {
    width: 100%;
    height: 3px;
    background: rgba(128, 128, 128, 0.2);
    border-radius: 2px;
    overflow: hidden;
    position: relative;
    margin-top: 4px;
  }
  .audit-progress-bar-fill {
    height: 100%;
    width: 60%;
    background: linear-gradient(90deg, #1976d2, #64b5f6, #1976d2);
    background-size: 200% 100%;
    animation: audit-shimmer 1.4s ease-in-out infinite;
    border-radius: 2px;
  }
  @keyframes audit-shimmer {
    0% { transform: translateX(-100%); }
    50% { transform: translateX(50%); width: 75%; }
    100% { transform: translateX(200%); }
  }
  .audit-live-duration {
    font-weight: 600;
    color: #64b5f6;
  }
  .audits-content {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 100%;
  }
  .audits-empty-state {
    padding: 40px 20px;
    text-align: center;
    color: var(--vscode-descriptionForeground);
    font-size: 13px;
  }
  .workspace-guards-banner {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: var(--vscode-editor-background);
    padding: 12px 16px;
    border-radius: 6px;
    border: 1px solid var(--vscode-widget-border, #3c3c3c);
    border-left: 4px solid var(--vscode-charts-blue, #2196f3);
    gap: 16px;
    flex-wrap: wrap;
  }
  .guards-banner-left {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .guards-banner-title {
    font-weight: 600;
    font-size: 13px;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .guards-banner-desc {
    font-size: 12px;
    color: var(--vscode-descriptionForeground);
  }
  .guards-banner-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .scheduled-task-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 12px;
    border: 1px solid var(--vscode-widget-border, #3c3c3c);
    background: var(--vscode-sideBar-background, rgba(0, 0, 0, 0.2));
    color: var(--vscode-foreground);
    font-weight: normal;
  }
  .scheduled-task-chip.task-active {
    border-color: rgba(76, 175, 80, 0.4);
    color: #81c784;
    background: rgba(76, 175, 80, 0.08);
  }
  .scheduled-task-chip.task-inactive {
    border-color: rgba(255, 152, 0, 0.4);
    color: #ffb74d;
    background: rgba(255, 152, 0, 0.08);
  }
  .audit-btn-link {
    background: none;
    border: none;
    color: var(--vscode-textLink-foreground, #3794ff);
    text-decoration: underline;
    cursor: pointer;
    font-size: 11px;
    padding: 0;
    margin-left: 6px;
  }
  .audit-btn-link:hover {
    color: var(--vscode-textLink-activeForeground, #3794ff);
  }

  /* Logs View Styles */
  .logs-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    overflow-y: auto;
    padding: 16px 24px;
    gap: 16px;
    box-sizing: border-box;
  }
  .logs-section-title {
    font-size: 13px;
    font-weight: 600;
    margin-bottom: 8px;
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--vscode-foreground);
  }
  .logs-tasks-card {
    background: var(--vscode-editor-background);
    border: 1px solid var(--vscode-widget-border, #3c3c3c);
    border-radius: 6px;
    padding: 14px 16px;
  }
  .logs-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
  }
  .logs-table th {
    text-align: left;
    padding: 8px 10px;
    font-weight: 600;
    color: var(--vscode-descriptionForeground);
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.2));
  }
  .logs-table td {
    padding: 9px 10px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.1));
    vertical-align: middle;
  }
  .logs-status-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 12px;
    font-weight: 600;
  }
  .logs-status-pill.success {
    background: rgba(76, 175, 80, 0.15);
    color: #81c784;
    border: 1px solid rgba(76, 175, 80, 0.3);
  }
  .logs-status-pill.never {
    background: rgba(158, 158, 158, 0.15);
    color: #9e9e9e;
    border: 1px solid rgba(158, 158, 158, 0.3);
  }
  .logs-status-pill.running {
    background: rgba(33, 150, 243, 0.15);
    color: #64b5f6;
    border: 1px solid rgba(33, 150, 243, 0.3);
  }
  .logs-status-pill.failed {
    background: rgba(244, 67, 54, 0.18);
    color: #ef5350;
    border: 1px solid rgba(244, 67, 54, 0.4);
    font-weight: bold;
  }
  .logs-error-badge {
    background: #e53935;
    color: #ffffff;
    font-size: 11px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 10px;
    line-height: 1.2;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    animation: badgePulse 2s infinite;
  }
  @keyframes badgePulse {
    0% { transform: scale(1); box-shadow: 0 0 0 0 rgba(229, 57, 53, 0.7); }
    70% { transform: scale(1.05); box-shadow: 0 0 0 4px rgba(229, 57, 53, 0); }
    100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(229, 57, 53, 0); }
  }
  .logs-viewer-card {
    background: var(--vscode-editor-background);
    border: 1px solid var(--vscode-widget-border, #3c3c3c);
    border-radius: 6px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .logs-viewer-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
  }
  .log-pills-wrap {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .log-pill-btn {
    background: var(--vscode-input-background, rgba(0,0,0,0.2));
    border: 1px solid var(--vscode-widget-border, #3c3c3c);
    color: var(--vscode-foreground);
    padding: 6px 12px;
    border-radius: 4px;
    font-size: 12px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    transition: all 0.15s ease;
  }
  .log-pill-btn:hover {
    background: var(--vscode-toolbar-hoverBackground, rgba(128,128,128,0.15));
  }
  .log-pill-btn.active {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border-color: var(--vscode-focusBorder, #007acc);
    font-weight: 600;
  }
  .log-pill-badge {
    background: rgba(244, 67, 54, 0.25);
    color: #ef5350;
    font-size: 10.5px;
    padding: 1px 5px;
    border-radius: 8px;
    font-weight: bold;
  }
  .log-meta-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 11.5px;
    color: var(--vscode-descriptionForeground);
    padding: 4px 2px;
    flex-wrap: wrap;
    gap: 8px;
  }
  .log-console-container {
    background: #181818;
    color: #cccccc;
    border: 1px solid var(--vscode-widget-border, #333);
    border-radius: 5px;
    padding: 12px 14px;
    font-family: Consolas, 'Courier New', monospace;
    font-size: 12px;
    line-height: 1.5;
    max-height: 480px;
    overflow-y: auto;
    white-space: pre-wrap;
    word-break: break-all;
    user-select: text;
  }
  .log-line-err {
    color: #f48771;
    background: rgba(244, 67, 54, 0.1);
    font-weight: 600;
    display: block;
    margin: 1px 0;
    padding: 0 4px;
    border-radius: 2px;
  }
  .log-line-warn {
    color: #cca700;
    font-weight: 500;
    display: block;
    margin: 1px 0;
  }
  .log-line-ok {
    color: #89d185;
    display: block;
    margin: 1px 0;
  }
  .log-line-hdr {
    color: #4fc1ff;
    font-weight: bold;
    display: block;
    margin: 4px 0 2px 0;
  }
  ${getOfficeStyles()}
  ${getSettingsStyles()}
</style>
</head>
<body>
<header class="toolbar">
  <div class="view-mode-bar">
    <div style="display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap;">
      <div class="mode-tabs">
        <button class="mode-tab-btn active" id="btn-mode-board" title="AI Sessions (Board, Analyse, Historie)">
          💬 Sessions
        </button>
        <button class="mode-tab-btn" id="btn-mode-jenkins" title="Jenkins Deploy-Jobs"${jenkinsEnabled ? '' : ' style="display: none;"'}>
          🚀 Deploys
        </button>
        <button class="mode-tab-btn" id="btn-mode-releases" title="JIRA-Lösungsversionen"${releasesEnabled ? '' : ' style="display: none;"'}>
          🏷️ Releases
        </button>
        <button class="mode-tab-btn" id="btn-mode-myissues" title="Eigene JIRA-Vorgänge nach Status"${myIssuesEnabled ? '' : ' style="display: none;"'}>
          📋 Vorgänge
        </button>
        <button class="mode-tab-btn" id="btn-mode-tasks" title="Projekt-Tasks & Build-Aktionen"${tasksEnabled ? '' : ' style="display: none;"'}>
          ⚡ Tasks
        </button>
        <button class="mode-tab-btn" id="btn-mode-audits" title="Lokale KI-Audits (Code-Review & Security)"${auditsEnabled ? '' : ' style="display: none;"'}>
          🛡️ Audits
        </button>
        <button class="mode-tab-btn" id="btn-mode-logs" title="Windows Tasks & Backup-Logs"${logsEnabled ? '' : ' style="display: none;"'}>
          📜 Logs <span class="logs-error-badge" id="logs-tab-badge" style="display: none;">0</span>
        </button>
      </div>
      <div class="tabs-popover-wrap" id="tabs-popover-wrap">
        <button class="tabs-popover-btn" id="btn-tabs-popover" title="Aktive Tabs steuern">
          🎛️ <span class="tabs-popover-count" id="tabs-popover-count">${1 + [jenkinsEnabled, releasesEnabled, myIssuesEnabled, tasksEnabled, auditsEnabled, logsEnabled].filter(Boolean).length}</span>
        </button>
        <div class="tabs-popover" id="tabs-popover">
          <div class="tabs-popover-header">
            <span>Aktive Dashboard-Tabs</span>
            <span style="font-weight:400; color:var(--vscode-descriptionForeground);">💬 Sessions immer an</span>
          </div>
          <div class="tabs-popover-list" id="tabs-popover-list"></div>
          <div class="tabs-popover-footer">
            <button type="button" class="settings-btn" id="tabs-popover-open-settings" style="width:100%; justify-content:center;">⚙️ Tabs & Startseite einrichten…</button>
          </div>
        </div>
      </div>
    </div>
    <div class="toolbar-actions">
      <button class="sound-toggle-btn app-update-btn" id="btn-app-update" style="display: none;">❗ Update</button>
      <button class="sound-toggle-btn" id="btn-auto-refresh-toggle" title="Auto-Refresh aktiv (Klicken zum Pausieren)">🔄</button>
      <button class="sound-toggle-btn" id="btn-settings" title="AI Sessions Einstellungen öffnen">⚙️</button>
      <button class="sound-toggle-btn" id="btn-debug-log" title="Debug-Log öffnen (Ereignisse & Navigation)">🐞</button>
      <button class="sound-toggle-btn" id="btn-sound-toggle" title="Sounds aktiv (Klicken zum Stummschalten)">🔊</button>
    </div>
  </div>

  <div id="board-controls-wrap">
    <div class="toolbar-main">
      <div class="filter-group">
        <button class="filter-btn active" data-filter="all" id="btn-all">
          Alle <span class="count" id="count-all">…</span>
        </button>
        <button class="filter-btn filter-claude" data-filter="claude" id="btn-claude">
          ${ICONS.claude} Claude Code <span class="count" id="count-claude">…</span>
        </button>
        <button class="filter-btn filter-antigravity" data-filter="antigravity" id="btn-antigravity">
          ${ICONS.antigravity} Antigravity <span class="count" id="count-antigravity">…</span>
        </button>
        <button class="filter-btn filter-copilot" data-filter="copilot" id="btn-copilot">
          ${ICONS.copilot} Copilot <span class="count" id="count-copilot">…</span>
        </button>
        <button class="filter-btn filter-codex" data-filter="codex" id="btn-codex">
          ${ICONS.codex} Codex <span class="count" id="count-codex">…</span>
        </button>
        <button class="filter-btn filter-cline" data-filter="cline" id="btn-cline">
          ${ICONS.cline} Cline <span class="count" id="count-cline">…</span>
        </button>
      </div>
      <div class="session-subnav">
        <button class="session-subnav-btn active" data-submode="board" id="subtab-board" title="Operatives Session-Board">
          📊 Board
        </button>
        <button class="session-subnav-btn" data-submode="office" id="subtab-office" title="Virtuelles Entwicklerbüro">
          🏢 Büro
        </button>
        <button class="session-subnav-btn" data-submode="analyse" id="subtab-analyse" title="Token- & Verbrauchsanalyse Heute">
          📈 Analyse
        </button>
        <button class="session-subnav-btn" data-submode="history" id="subtab-history" title="Tabellarische Historie aller Sessions">
          📋 Historie
        </button>
      </div>
    </div>
    <div class="search-row" id="board-search-row">
      <div class="search-group">
        <div class="search-box" id="search-box-wrap">
          <span class="search-icon">${ICONS.search}</span>
          <input type="text" class="search-input" id="search-input" placeholder="Sessions suchen (Titel, Prompt, ID, Projekt)..." autocomplete="off" spellcheck="false">
          <kbd class="search-kbd" id="search-kbd" title="Taste / drücken zum Suchen">/</kbd>
          <button class="search-clear-btn" id="search-clear" title="Suche leeren" style="display: none;">✕</button>
        </div>
        <span class="search-status" id="search-status" style="display: none;"></span>
      </div>
    </div>
    <div class="project-chips-row" id="project-chips" style="display: none;"></div>
    <div class="quota-strip" id="quota-strip" style="display: none;"></div>
  </div>
</header>

<div id="dashboard-loader">
  <div class="loader-spinner"></div>
  <div class="loader-text">Lade Sessions & Quotas...</div>
</div>

<div class="board" id="board"></div>

<div class="office-view" id="office-view" style="display: none;">
  ${getOfficeHtml({ isPopout: false })}
</div>

<div class="analyse-view" id="analyse-view" style="display: none;">
  <div class="analyse-toolbar">
    <div class="toolbar-main">
      <div class="filter-group">
        <button class="analyse-filter-btn active" data-filter="all" id="af-all">Alle</button>
        <button class="analyse-filter-btn filter-claude" data-filter="claude" id="af-claude">${ICONS.claude} Claude Code</button>
        <button class="analyse-filter-btn filter-antigravity" data-filter="antigravity" id="af-antigravity">${ICONS.antigravity} Antigravity</button>
        <button class="analyse-filter-btn filter-copilot" data-filter="copilot" id="af-copilot">${ICONS.copilot} Copilot</button>
        <button class="analyse-filter-btn filter-codex" data-filter="codex" id="af-codex">${ICONS.codex} Codex</button>
        <button class="analyse-filter-btn filter-cline" data-filter="cline" id="af-cline">${ICONS.cline} Cline</button>
      </div>
      <div class="session-subnav">
        <button class="session-subnav-btn" data-submode="board" title="Operatives Session-Board">📊 Board</button>
        <button class="session-subnav-btn" data-submode="office" title="Virtuelles Entwicklerbüro">🏢 Büro</button>
        <button class="session-subnav-btn active" data-submode="analyse" title="Token- & Verbrauchsanalyse Heute">📈 Analyse</button>
        <button class="session-subnav-btn" data-submode="history" title="Tabellarische Historie aller Sessions">📋 Historie</button>
      </div>
    </div>
    <div class="analyse-secondary-row">
      <div class="analyse-scope-tabs">
        <span class="analyse-scope-label">Zeitraum:</span>
        <button class="analyse-scope-btn active" data-scope="today" id="as-today">Heute</button>
        <button class="analyse-scope-btn" data-scope="7d" id="as-7d">7 Tage</button>
        <button class="analyse-scope-btn" data-scope="30d" id="as-30d">30 Tage</button>
      </div>
    </div>
  </div>

  <div id="analyse-loader" class="analyse-loader" style="display: none;">
    <div class="loader-spinner"></div>
    <div class="loader-text">Lade Token- & Verbrauchsanalysen...</div>
  </div>

  <div id="analyse-content" class="analyse-content">

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-header">
        <span id="kpi-total-tokens-title">Gesamt-Tokens Heute</span>
        <span class="kpi-tag blue">Aktiv</span>
      </div>
      <div class="kpi-value" id="kpi-total-tokens">0</div>
      <div class="kpi-rows">
        <div class="kpi-row"><span>Input:</span><span id="kpi-input-tokens" class="kpi-num">0</span></div>
        <div class="kpi-row"><span>Output / Thinking:</span><span id="kpi-output-tokens" class="kpi-num">0</span></div>
        <div class="kpi-row"><span>Cache Read:</span><span id="kpi-cache-tokens" class="kpi-num green">0</span></div>
      </div>
    </div>

    <div class="kpi-card">
      <div class="kpi-header">
        <span>Geschätzte Kosten</span>
        <span class="kpi-tag amber">API-Basis</span>
      </div>
      <div class="kpi-value green" id="kpi-cost">$0.00</div>
      <div class="kpi-rows">
        <div class="kpi-row"><span>Claude Code:</span><span id="kpi-claude-cost" class="kpi-num">$0.00</span></div>
        <div class="kpi-row"><span>Antigravity:</span><span id="kpi-agy-cost" class="kpi-num">$0.00</span></div>
        <div class="kpi-row"><span>Copilot:</span><span id="kpi-copilot-cost" class="kpi-num">$0.00</span></div>
        <div class="kpi-row"><span>Codex:</span><span id="kpi-codex-cost" class="kpi-num">$0.00</span></div>
        <div class="kpi-row"><span>Cline:</span><span id="kpi-cline-cost" class="kpi-num">$0.00</span></div>
        <div class="kpi-row" style="opacity: 0.6; font-size: 0.9em;"><span>Keine offizielle Rechnung</span></div>
      </div>
    </div>

    <div class="kpi-card">
      <div class="kpi-header">
        <span>Cache Hit-Rate</span>
        <span class="kpi-tag green">Effizient</span>
      </div>
      <div class="kpi-value" id="kpi-cache-rate">0%</div>
      <div class="kpi-rows">
        <div class="kpi-row"><span>Cache-Reads:</span><span id="kpi-cache-reads" class="kpi-num">0</span></div>
        <div class="kpi-row"><span>Cache-Writes:</span><span id="kpi-cache-writes" class="kpi-num">0</span></div>
        <div class="kpi-row" style="opacity: 0.6; font-size: 0.9em;"><span>Prompt Caching aktiv</span></div>
      </div>
    </div>

    <div class="kpi-card">
      <div class="kpi-header">
        <span>Arbeitszeit & Turns</span>
        <span class="kpi-tag" id="kpi-sessions-count">0 Sessions</span>
      </div>
      <div class="kpi-value" id="kpi-active-time">0 Min.</div>
      <div class="kpi-rows">
        <div class="kpi-row"><span>Dialog-Turns:</span><span id="kpi-turns-count" class="kpi-num">0</span></div>
        <div class="kpi-row"><span id="kpi-sessions-label">Sessions heute:</span><span id="kpi-sessions-val" class="kpi-num">0</span></div>
        <div class="kpi-row" style="opacity: 0.6; font-size: 0.9em;"><span id="kpi-netto-note">Geschätzte Netto-Zeit</span></div>
      </div>
    </div>
  </div>

  <div class="chart-card">
    <div class="chart-header">
      <div class="chart-title">
        <span class="chart-title-icon"><svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M1 14h14v1H0V0h1v14zm2-2h2V6H3v6zm4 0h2V2H7v10zm4 0h2V9h-2v3z"/></svg></span>
        <span id="chart-title-text">Stündlicher Verlauf Heute (00:00 – 23:00 Uhr)</span>
      </div>
      <div class="chart-actions">
        <div class="chart-toggle-group">
          <button class="chart-toggle-btn active" id="btn-chart-mode-all" title="Gesamtes Tokenvolumen inkl. Cache-Reads anzeigen">Inkl. Cache</button>
          <button class="chart-toggle-btn" id="btn-chart-mode-net" title="Nur neue Tokens (Input + Output) anzeigen">Nur Input & Output</button>
        </div>
        <div class="chart-legend">
          <span class="legend-item"><span class="legend-dot" style="background: var(--vscode-charts-blue, #70a9ff);"></span> Input</span>
          <span class="legend-item"><span class="legend-dot" style="background: #f26522;"></span> Output / Thinking</span>
          <span class="legend-item" id="legend-cache-dot"><span class="legend-dot" style="background: #10b981;"></span> Cache Read</span>
        </div>
      </div>
    </div>
    <div class="chart-svg-wrap" id="chart-svg-container"></div>
    <div class="chart-x-axis" id="chart-x-axis"></div>
  </div>

  <div class="details-grid">
    <div class="detail-card">
      <div class="detail-card-header">
        <span class="detail-card-title">Modelle & Provider</span>
        <span class="detail-card-sub" id="model-count-label">Heute</span>
      </div>
      <div class="model-list" id="model-list"></div>
    </div>
    <div class="detail-card">
      <div class="detail-card-header">
        <span class="detail-card-title">Tool- & Content-Verteilung</span>
        <span class="detail-card-sub" id="tools-count-label">Heute</span>
      </div>
      <div class="tool-content-wrap">
        <div class="tool-list" id="tool-list"></div>
        <div class="token-comp-wrap">
          <div class="token-comp-header">
            <span class="token-comp-title">Token-Zusammensetzung</span>
            <span class="token-comp-sub" id="token-comp-total">0 Tokens</span>
          </div>
          <div class="token-comp-track" id="token-comp-track"></div>
          <div class="token-comp-legend" id="token-comp-legend"></div>
        </div>
      </div>
    </div>
  </div>

  <div class="full-card" id="approvals-card">
    <div class="detail-card-header">
      <span class="detail-card-title">Freigaben (Approve) · GitHub Copilot</span>
      <span class="detail-card-sub" id="approvals-sub">Heute</span>
    </div>
    <div class="token-comp-track" id="approvals-track"></div>
    <div class="token-comp-legend" id="approvals-legend"></div>
    <div class="details-grid" style="margin-top: 14px;">
      <div>
        <div class="token-comp-header" style="margin-bottom: 8px;"><span class="token-comp-title">Manuell erlaubte Tools</span></div>
        <div class="tool-list" id="approvals-tools"></div>
      </div>
      <div>
        <div class="token-comp-header" style="margin-bottom: 8px;"><span class="token-comp-title" title="Häufige Befehle sind Kandidaten für eine dauerhafte Freigabe (chat.tools.terminal.autoApprove). Verkettete Befehle (;, &&, ||) werden einzeln gezählt. Unterbefehle anklicken, um sie in die kopierte Regel aufzunehmen oder auszuschließen.">Manuell erlaubte Terminal-Befehle</span><button class="cmd-rule-btn" id="approvals-export-btn" title="Alle manuell erlaubten Befehle (inkl. Unterbefehle, ungekürzt) als CSV/Markdown/JSON für die Whitelist-Prüfung exportieren">Exportieren</button></div>
        <div class="tool-list" id="approvals-commands"></div>
      </div>
    </div>
    <div class="token-comp-header" style="margin-top: 14px; margin-bottom: 6px;"><span class="token-comp-title" id="approvals-timeline-title">Manuelle Freigaben im Verlauf</span></div>
    <div id="approvals-timeline" style="display: flex; align-items: flex-end; gap: 2px; height: 48px;"></div>
  </div>

  <div class="full-card">
    <div class="detail-card-header">
      <span class="detail-card-title" id="proj-card-title">Projekt-Verbrauch Heute</span>
      <span class="detail-card-sub" id="proj-count-label">Heute</span>
    </div>
    <div class="proj-table-wrap">
      <table class="proj-table">
        <thead>
          <tr>
            <th>Projekt</th>
            <th>Sessions</th>
            <th>Turns</th>
            <th title="Manuell per Klick erlaubte Tool-Aufrufe (nur GitHub Copilot)">Freigaben</th>
            <th>Tokens</th>
            <th>Kosten</th>
          </tr>
        </thead>
        <tbody id="proj-table-body"></tbody>
      </table>
    </div>
  </div>
  </div>
</div>

<div class="history-view" id="history-view" style="display: none;">
  <div class="history-loader" id="history-loader">
    <div class="loader-spinner"></div>
    <div class="loader-text">Lade Session-Historie aller Anbieter…</div>
  </div>
  <div class="history-content" id="history-content" style="display: none;">
    <div class="history-toolbar">
      <div class="toolbar-main">
        <div class="filter-group">
          <button class="history-provider-btn active" data-provider="all" id="hp-all">Alle</button>
          <button class="history-provider-btn filter-claude" data-provider="claude" id="hp-claude">${ICONS.claude} Claude Code</button>
          <button class="history-provider-btn filter-antigravity" data-provider="antigravity" id="hp-antigravity">${ICONS.antigravity} Antigravity</button>
          <button class="history-provider-btn filter-copilot" data-provider="copilot" id="hp-copilot">${ICONS.copilot} Copilot</button>
          <button class="history-provider-btn filter-codex" data-provider="codex" id="hp-codex">${ICONS.codex} Codex</button>
          <button class="history-provider-btn filter-cline" data-provider="cline" id="hp-cline">${ICONS.cline} Cline</button>
        </div>
        <div class="session-subnav">
          <button class="session-subnav-btn" data-submode="board" title="Operatives Session-Board">📊 Board</button>
          <button class="session-subnav-btn" data-submode="office" title="Virtuelles Entwicklerbüro">🏢 Büro</button>
          <button class="session-subnav-btn" data-submode="analyse" title="Token- & Verbrauchsanalyse Heute">📈 Analyse</button>
          <button class="session-subnav-btn active" data-submode="history" title="Tabellarische Historie aller Sessions">📋 Historie</button>
        </div>
      </div>
      <div class="history-secondary-row">
        <div class="history-search-group">
          <div class="history-search-box">
            <span class="search-icon">${ICONS.search}</span>
            <input type="text" class="search-input" id="history-search-input" placeholder="Sessions durchsuchen (Titel, Prompt, ID, Projekt)..." autocomplete="off" spellcheck="false">
            <button class="search-clear-btn" id="history-search-clear" title="Suche leeren" style="display: none;">✕</button>
          </div>
          <div class="history-count-badge" id="history-count-badge">0 Sessions</div>
        </div>
        <div class="history-filters-inline">
          <div class="history-filter-group">
            <span class="history-label">Zeitraum:</span>
            <button class="history-filter-btn active" data-range="all" id="hr-all">Alle</button>
            <button class="history-filter-btn" data-range="today" id="hr-today">Heute</button>
            <button class="history-filter-btn" data-range="7d" id="hr-7d">7 Tage</button>
            <button class="history-filter-btn" data-range="30d" id="hr-30d">30 Tage</button>
          </div>
          <div class="history-filter-group">
            <span class="history-label">Status:</span>
            <select class="history-select" id="history-status-select">
              <option value="all">Alle Status</option>
              <option value="waiting">Wartet auf dich</option>
              <option value="busy">Arbeitet</option>
              <option value="bookmarked">Gemerkt</option>
              <option value="idle">Fertig</option>
              <option value="done">Erledigt</option>
            </select>
          </div>
          <div class="history-filter-group">
            <span class="history-label">Projekt:</span>
            <select class="history-select" id="history-project-select">
              <option value="all">Alle Projekte</option>
            </select>
          </div>
        </div>
      </div>
    </div>

    <div class="history-table-wrap">
      <table class="history-table">
        <thead>
          <tr>
            <th class="sortable" data-sort="time" title="Klicken zum Sortieren">Zeit <span class="sort-icon" id="si-time">▼</span></th>
            <th class="sortable" data-sort="title" title="Klicken zum Sortieren">Session & Titel <span class="sort-icon" id="si-title"></span></th>
            <th class="sortable" data-sort="project" title="Klicken zum Sortieren">Projekt <span class="sort-icon" id="si-project"></span></th>
            <th class="sortable" data-sort="model" title="Klicken zum Sortieren">Anbieter / Modell <span class="sort-icon" id="si-model"></span></th>
            <th class="sortable text-center" data-sort="status" title="Klicken zum Sortieren">Status <span class="sort-icon" id="si-status"></span></th>
            <th class="sortable text-right" data-sort="cost" title="Klicken zum Sortieren">Kosten <span class="sort-icon" id="si-cost"></span></th>
            <th class="sortable text-right" data-sort="tokens" title="Klicken zum Sortieren">Tokens <span class="sort-icon" id="si-tokens"></span></th>
            <th class="sortable text-right" data-sort="cache" title="Klicken zum Sortieren">Cache <span class="sort-icon" id="si-cache"></span></th>
            <th class="sortable text-right" data-sort="diff" title="Klicken zum Sortieren">Diff <span class="sort-icon" id="si-diff"></span></th>
            <th class="sortable text-right" data-sort="turns" title="Klicken zum Sortieren">Turns <span class="sort-icon" id="si-turns"></span></th>
            <th class="sortable text-right" data-sort="duration" title="Klicken zum Sortieren">Dauer <span class="sort-icon" id="si-duration"></span></th>
            <th style="min-width: 130px; text-align: left;">Aktionen</th>
          </tr>
        </thead>
        <tbody id="history-table-body">
        </tbody>
      </table>
    </div>
    <div class="history-pagination" id="history-pagination" style="display: none;">
      <div class="history-pagination-left">
        <button class="history-page-btn" id="history-first-page" title="Erste Seite">«</button>
        <button class="history-page-btn" id="history-prev-page" title="Vorherige Seite">‹</button>
        <span class="history-page-info" id="history-page-info">Seite 1 von 1</span>
        <button class="history-page-btn" id="history-next-page" title="Nächste Seite">›</button>
        <button class="history-page-btn" id="history-last-page" title="Letzte Seite">»</button>
      </div>
      <div class="history-pagination-right">
        <span class="history-page-summary" id="history-page-summary"></span>
        <select class="history-page-size-select" id="history-page-size" title="Einträge pro Seite">
          <option value="25">25 pro Seite</option>
          <option value="50">50 pro Seite</option>
          <option value="100">100 pro Seite</option>
        </select>
      </div>
    </div>
  </div>
</div>

<div class="history-view" id="jenkins-view" style="display: none;">
  <div class="history-loader" id="jenkins-loader">
    <div class="loader-spinner"></div>
    <div class="loader-text">Lade Jenkins-Jobs…</div>
  </div>
  <div class="history-loader jenkins-message" id="jenkins-message" style="display: none;"></div>
  <div class="history-content" id="jenkins-content" style="display: none;">
    <div class="history-toolbar">
      <div class="history-filters-row">
        <div class="history-filter-group">
          <span class="history-label">Gruppierung:</span>
          <button class="history-filter-btn active" data-jgroup="pipelines" title="Jenkins-Views und Upstream/Downstream-Ketten">Pipelines</button>
          <button class="history-filter-btn" data-jgroup="jobs">Einzelne Jobs</button>
        </div>
        <div class="history-filter-group">
          <span class="history-label">Anzeige:</span>
          <button class="history-filter-btn active" data-jfilter="deploy" id="jf-deploy" title="Pipelines: nur solche mit mindestens einem Deploy-Job">Nur Deploy</button>
          <button class="history-filter-btn" data-jfilter="all" id="jf-all">Alle</button>
        </div>
        <div class="history-filter-group">
          <button class="history-filter-btn" id="jenkins-refresh" title="Jobliste neu laden">⟳ Aktualisieren</button>
          <button class="history-filter-btn" id="jenkins-credentials" title="Jenkins-Benutzer und API-Token hinterlegen">🔑 Zugangsdaten</button>
          <button class="history-filter-btn" id="jenkins-open" title="Jenkins im Browser öffnen">↗ Jenkins öffnen</button>
          <button class="history-filter-btn" id="jenkins-settings" title="Deploy-Einstellungen öffnen">⚙️ Einstellungen</button>
        </div>
      </div>
      <div class="history-search-row">
        <div class="history-search-box">
          <span class="search-icon">${ICONS.search}</span>
          <input type="text" class="search-input" id="jenkins-search-input" placeholder="Jobs durchsuchen (Name, Ordner, Beschreibung)..." autocomplete="off" spellcheck="false">
          <button class="search-clear-btn" id="jenkins-search-clear" title="Suche leeren" style="display: none;">✕</button>
        </div>
        <div class="history-count-badge" id="jenkins-count-badge">0 Jobs</div>
      </div>
    </div>
    <div class="history-table-wrap">
      <table class="history-table">
        <thead>
          <tr>
            <th class="text-center">Status</th>
            <th>Job</th>
            <th id="jenkins-col-scope">Ordner</th>
            <th>Letzter Build</th>
            <th class="text-right">Dauer</th>
            <th style="text-align: left;">Aktionen</th>
          </tr>
        </thead>
        <tbody id="jenkins-table-body"></tbody>
      </table>
    </div>
    <div class="history-count-badge jenkins-footer" id="jenkins-fetched-at"></div>
  </div>
</div>

<div class="history-view" id="releases-view" style="display: none;">
  <div class="history-loader" id="releases-loader">
    <div class="loader-spinner"></div>
    <div class="loader-text">Lade JIRA-Releases…</div>
  </div>
  <div class="history-loader jenkins-message" id="releases-message" style="display: none;"></div>
  <div class="history-content" id="releases-content" style="display: none;">
    <div class="history-toolbar">
      <div class="history-search-row">
        <div class="history-search-box">
          <span class="search-icon">${ICONS.search}</span>
          <input type="text" class="search-input" id="releases-search-input" placeholder="Releases durchsuchen (Version, Projekt)..." autocomplete="off" spellcheck="false">
          <button class="search-clear-btn" id="releases-search-clear" title="Suche leeren" style="display: none;">✕</button>
        </div>
        <button class="history-filter-btn" id="releases-refresh" title="Releases neu laden">⟳ Aktualisieren</button>
        <button class="history-filter-btn" id="releases-settings" title="Releases-Einstellungen öffnen">⚙️ Einstellungen</button>
        <div class="history-count-badge" id="releases-count-badge">0 Releases</div>
      </div>
    </div>
    <div class="history-table-wrap">
      <table class="history-table">
        <thead>
          <tr>
            <th class="text-center">Status</th>
            <th>Version</th>
            <th>Projekt</th>
            <th>Start</th>
            <th>Release</th>
            <th id="releases-col-progress">Fortschritt</th>
            <th style="text-align: left;">Aktionen</th>
          </tr>
        </thead>
        <tbody id="releases-table-body"></tbody>
      </table>
    </div>
    <div class="history-count-badge jenkins-footer" id="releases-fetched-at"></div>
  </div>
</div>

<div class="history-view" id="myissues-view" style="display: none;">
  <div class="history-loader" id="myissues-loader">
    <div class="loader-spinner"></div>
    <div class="loader-text">Lade JIRA-Vorgänge…</div>
  </div>
  <div class="history-loader jenkins-message" id="myissues-message" style="display: none;"></div>
  <div class="history-content" id="myissues-content" style="display: none;">
    <div class="history-toolbar">
      <div class="history-search-row">
        <div class="history-search-box">
          <span class="search-icon">${ICONS.search}</span>
          <input type="text" class="search-input" id="myissues-search-input" placeholder="Vorgänge durchsuchen (Nummer, Titel, Projekt, Version)..." autocomplete="off" spellcheck="false">
          <button class="search-clear-btn" id="myissues-search-clear" title="Suche leeren" style="display: none;">✕</button>
        </div>
        <button class="history-filter-btn" id="myissues-refresh" title="Vorgänge neu laden">⟳ Aktualisieren</button>
        <button class="history-filter-btn" id="myissues-settings" title="Einstellungen für Vorgänge öffnen">⚙️ Einstellungen</button>
        <div class="history-count-badge" id="myissues-count-badge">0 Vorgänge</div>
      </div>
    </div>
    <div class="history-table-wrap">
      <table class="history-table">
        <thead>
          <tr>
            <th>Vorgang</th>
            <th>Prio</th>
            <th title="Fälligkeit der Entwicklung">Fälligkeit</th>
            <th>Lösungsversion</th>
            <th style="text-align: left;">Aktionen</th>
          </tr>
        </thead>
        <tbody id="myissues-table-body"></tbody>
      </table>
    </div>
    <div class="history-count-badge jenkins-footer" id="myissues-fetched-at"></div>
  </div>
</div>

<div class="tasks-view" id="tasks-view" style="display: none;">
  <!-- Favorites Section (Table) - Immer ganz oben -->
  <div class="tasks-favorites-section" id="tasks-favorites-section" style="display: none;">
    <div class="tasks-section-header tasks-fav-toggle" id="tasks-fav-header" title="Favoriten ein-/ausklappen">
      <div class="tasks-section-title">
        <span class="tasks-fav-chevron" id="tasks-fav-chevron">${tasksFavCollapsed ? '▶' : '▼'}</span>
        <span class="hint-star">⭐</span>
        <span>Favoriten</span>
        <span class="tasks-section-count" id="tasks-fav-count">0</span>
      </div>
      <div class="tasks-section-hint" id="tasks-fav-hint">1-Klick-Schnellzugriff für deine wichtigsten Tasks</div>
    </div>
    <div class="tasks-fav-table-wrap" id="tasks-fav-table-wrap"${tasksFavCollapsed ? ' style="display: none;"' : ''}>
      <table class="tasks-fav-table">
        <thead>
          <tr>
            <th class="col-star">★</th>
            <th class="col-project">Projekt</th>
            <th class="col-task">Task</th>
            <th class="col-status">Status</th>
            <th class="col-lastrun">Zuletzt gelaufen</th>
            <th class="col-action">Aktion</th>
          </tr>
        </thead>
        <tbody id="tasks-fav-tbody"></tbody>
      </table>
    </div>
  </div>

  <!-- Empty Favorites Hint on Startseite -->
  <div class="tasks-favorites-hint-banner" id="tasks-fav-empty-hint" style="display: none;">
    <span class="hint-star">⭐</span>
    <span class="hint-text"><strong>Tipp:</strong> Markiere deine wichtigsten Tasks mit dem Stern <span class="hint-star-sample">☆</span>, um sie hier oben im Favoriten-Schnellzugriff zu bündeln.</span>
  </div>

  <!-- Filter- und Such-Toolbar -->
  <div class="tasks-toolbar">
    <div class="tasks-toolbar-top">
      <div class="tasks-filter-group" id="tasks-project-chips"></div>
      <div class="tasks-actions-right">
        <label class="tasks-toggle-label" title="Nur übergeordnete Tasks / Workflows anzeigen">
          <input type="checkbox" id="tasks-toggle-toplevel"${onlyTopLevelDefault ? ' checked' : ''}>
          <span>Nur Haupt-Tasks</span>
        </label>
        <button class="history-filter-btn" id="tasks-refresh" title="Tasks neu einlesen">⟳ Aktualisieren</button>
        <button class="history-filter-btn" id="tasks-settings" title="Tasks-Einstellungen öffnen">⚙️ Einstellungen</button>
      </div>
    </div>
    <div class="tasks-search-row">
      <div class="history-search-box">
        <span class="search-icon">${ICONS.search}</span>
        <input type="text" class="search-input" id="tasks-search-input" placeholder="Tasks durchsuchen (Name, Detail, Befehl)..." autocomplete="off" spellcheck="false">
        <button class="search-clear-btn" id="tasks-search-clear" title="Suche leeren" style="display: none;">✕</button>
      </div>
      <div class="history-count-badge" id="tasks-count-badge">0 Tasks</div>
    </div>
  </div>

  <div class="tasks-content" id="tasks-content">
    <!-- Tasks Grid Section -->
    <div class="tasks-all-section" id="tasks-all-section">
      <div class="tasks-section-header" id="tasks-all-header">
        <div class="tasks-section-title">
          <span id="tasks-all-title-text">Alle weiteren Tasks</span>
        </div>
      </div>
      <div class="tasks-grid-wrap">
        <div class="tasks-grid" id="tasks-grid"></div>
        <div class="tasks-empty-state" id="tasks-empty" style="display: none;">
          Keine passenden Tasks gefunden.
        </div>
      </div>
    </div>
  </div>
</div>

<div class="audits-view" id="audits-view" style="display: none;">
  <div class="history-loader" id="audits-loader" style="display: none;">
    <div class="loader-spinner"></div>
    <div class="loader-text">Lade Audit-Berichte &amp; Workspace-Status...</div>
  </div>

  <div class="audits-content" id="audits-content">
  <!-- Workspace Guards Banner -->
  <div class="workspace-guards-banner" id="workspace-guards-banner"></div>

  <!-- Audits Toolbar -->
  <div class="audits-toolbar">
    <div class="audits-toolbar-row">
      <div class="audits-filter-chips" id="audits-filter-chips">
        <button type="button" class="audits-filter-chip active" data-filter="all" id="af-all">Alle <span class="chip-count" id="af-count-all">0</span></button>
        <button type="button" class="audits-filter-chip" data-filter="daily" id="af-daily" title="Nur für das nächtliche Daily Audit aktivierte Projekte anzeigen">📅 Daily <span class="chip-count" id="af-count-daily">0</span></button>
        <button type="button" class="audits-filter-chip" data-filter="errors" id="af-errors">🚨 Befunde <span class="chip-count" id="af-count-errors">0</span></button>
        <button type="button" class="audits-filter-chip" data-filter="running" id="af-running">⏳ Läuft <span class="chip-count" id="af-count-running">0</span></button>
        <button type="button" class="audits-filter-chip" data-filter="pending" id="af-pending">⚠️ Offen <span class="chip-count" id="af-count-pending">0</span></button>
        <button type="button" class="audits-filter-chip" data-filter="reviewed" id="af-reviewed">✓ Quittiert <span class="chip-count" id="af-count-reviewed">0</span></button>
        <button type="button" class="audits-filter-chip" data-filter="passed" id="af-passed">✅ Bestanden <span class="chip-count" id="af-count-passed">0</span></button>
        <button type="button" class="audits-filter-chip" data-filter="never" id="af-never">⚪ Noch kein Audit <span class="chip-count" id="af-count-never">0</span></button>
      </div>

      <div style="display: flex; gap: 8px; align-items: center;">
        <button class="history-filter-btn" id="audits-refresh" title="Audit-Berichte aktualisieren">⟳ Aktualisieren</button>
        <button class="history-filter-btn" id="audits-settings" title="Audits-Einstellungen öffnen">⚙️ Einstellungen</button>
      </div>
    </div>

    <div class="audits-toolbar-subrow">
      <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
        <input type="text" class="audits-search-input" id="audits-search-input" placeholder="Projekt oder Befund suchen..." autocomplete="off" spellcheck="false">
        <div class="audits-scope-toggle" style="display: inline-flex; align-items: center; gap: 4px; background: var(--vscode-sideBar-background, rgba(0, 0, 0, 0.2)); padding: 3px 6px; border-radius: 4px; border: 1px solid var(--vscode-widget-border, #3c3c3c); font-size: 12px;">
          <span style="color: var(--vscode-descriptionForeground); margin-right: 2px;">Voreinstellung:</span>
          <button type="button" class="history-filter-btn active" id="audits-scope-diff-btn" title="Nur geänderte Dateien (uncommitted Diff)">⚡ Diff (Änderungen)</button>
          <button type="button" class="history-filter-btn" id="audits-scope-full-btn" title="Vollständiger Projekt-Scan aller Dateien (monatlich / initial)">🌐 Komplett (Projekt-Scan)</button>
        </div>
        <div class="audits-model-toggle" style="display: inline-flex; align-items: center; gap: 4px; background: var(--vscode-sideBar-background, rgba(0, 0, 0, 0.2)); padding: 3px 6px; border-radius: 4px; border: 1px solid var(--vscode-widget-border, #3c3c3c); font-size: 12px;">
          <span style="color: var(--vscode-descriptionForeground); margin-right: 2px;">🤖 Modell:</span>
          <select id="audits-model-select" style="background: var(--vscode-dropdown-background, #252526); color: var(--vscode-dropdown-foreground, #cccccc); border: 1px solid var(--vscode-dropdown-border, #3c3c3c); border-radius: 3px; padding: 2px 6px; font-size: 12px; cursor: pointer; outline: none;">
            <option value="qwen3-coder:30b" selected>qwen3-coder:30b (Standard)</option>
            <option value="gemma4:e4b">gemma4:e4b (Schnell)</option>
            <option value="gemma4:26b">gemma4:26b</option>
          </select>
        </div>
      </div>
      <span class="audits-stats-text" id="audits-stats-text"></span>
    </div>
  </div>

  <!-- Audits Table -->
  <div class="audits-table-wrap" id="audits-table-wrap">
    <table class="audits-table" id="audits-table">
      <thead>
        <tr>
          <th class="col-expand" style="width: 32px;"></th>
          <th class="col-daily" id="th-audits-daily" style="width: 38px; text-align: center; cursor: pointer;" title="Nach Daily-Audit Status sortieren / Aktivierte Projekte zuerst">Daily <span class="sort-icon" id="sort-icon-daily">⇕</span></th>
          <th class="col-project" id="th-audits-project" style="cursor: pointer;" title="Nach Projektname sortieren">Projekt <span class="sort-icon" id="sort-icon-project">⇕</span></th>
          <th class="col-cr" id="th-audits-cr" style="cursor: pointer;" title="Nach Code-Review-Ergebnis sortieren">Code-Review <span class="sort-icon" id="sort-icon-cr">⇕</span></th>
          <th class="col-sec" id="th-audits-sec" style="cursor: pointer;" title="Nach Security-Ergebnis sortieren">Security <span class="sort-icon" id="sort-icon-sec">⇕</span></th>
          <th class="col-perf" id="th-audits-perf" style="cursor: pointer;" title="Nach Performance-Ergebnis sortieren">Performance <span class="sort-icon" id="sort-icon-perf">⇕</span></th>
          <th class="col-review" id="th-audits-review" style="cursor: pointer;" title="Nach Prüfstand sortieren">Prüfstand <span class="sort-icon" id="sort-icon-review">⇕</span></th>
          <th class="col-summary">Befund / Zusammenfassung</th>
          <th class="col-actions" style="text-align: right;">Aktionen</th>
        </tr>
      </thead>
      <tbody id="audits-tbody"></tbody>
    </table>
  </div>

  <div class="audits-empty-state" id="audits-empty" style="display: none;">
    Keine passenden Projekte gefunden.
  </div>
  </div>
</div>

<div class="logs-view" id="logs-view" style="display: none;">
  <!-- Section 1: Geplante Windows-Aufgaben -->
  <div class="logs-tasks-card">
    <div class="logs-section-title">
      <span>⏱️ Geplante Windows-Aufgaben (DevBox)</span>
      <span id="logs-tasks-summary" style="font-size: 11.5px; font-weight: normal; color: var(--vscode-descriptionForeground); margin-left: auto;"></span>
    </div>
    <div style="overflow-x: auto;">
      <table class="logs-table">
        <thead>
          <tr>
            <th>Aufgabe & Zweck</th>
            <th>Zeitplan</th>
            <th>Status</th>
            <th>Letzter Lauf</th>
            <th>Ergebnis</th>
            <th>Nächster Lauf</th>
            <th style="text-align: right;">Aktionen</th>
          </tr>
        </thead>
        <tbody id="logs-tasks-tbody">
          <tr><td colspan="7" style="text-align: center; color: var(--vscode-descriptionForeground); padding: 16px;"><span class="task-spinner-sm"></span> Lade Windows-Aufgaben...</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <!-- Section 2: Logdateien & Inspektor -->
  <div class="logs-viewer-card">
    <div class="logs-viewer-header">
      <div class="log-pills-wrap" id="log-pills-wrap">
        <!-- Log selector pills -->
      </div>
      <div style="display: flex; gap: 8px; align-items: center;">
        <label style="font-size: 11.5px; color: var(--vscode-descriptionForeground); display: inline-flex; align-items: center; gap: 4px; cursor: pointer;">
          <input type="checkbox" id="logs-autoscroll" checked> Auto-Scroll
        </label>
        <button class="history-filter-btn" id="logs-refresh-btn" title="Logs neu laden">⟳ Aktualisieren</button>
        <button class="history-filter-btn" id="logs-open-editor-btn" title="Aktive Log-Datei im VS-Code-Editor öffnen">📂 Im Editor öffnen</button>
        <button class="history-filter-btn" id="logs-clear-btn" title="Aktive Log-Datei leeren" style="color: #ef5350;">🗑️ Leeren</button>
        <button class="history-filter-btn" id="logs-settings-btn" title="Logs-Einstellungen öffnen">⚙️ Einstellungen</button>
      </div>
    </div>

    <div class="log-meta-bar" id="log-meta-bar">
      <span id="log-meta-path">-</span>
      <span id="log-meta-stats">-</span>
    </div>

    <div class="log-console-container" id="log-console-container">
      <div id="log-console-content"><span class="task-spinner-sm"></span> Lade Log...</div>
    </div>
  </div>
</div>

${getSettingsHtml()}

<footer class="dashboard-footer">
  <span class="footer-meta">AI Sessions v${version}</span>
  <span class="footer-sep">&middot;</span>
  <span class="footer-brand">Ein Tool von <a href="https://schueri.de" target="_blank" rel="noopener">tools@schüri</a></span>
</footer>

<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();

  window.addEventListener('error', (e) => {
    vscode.postMessage({
      action: 'logError',
      message: e.message || 'Unknown error',
      lineno: e.lineno,
      colno: e.colno
    });
  });
  window.addEventListener('unhandledrejection', (e) => {
    vscode.postMessage({
      action: 'logError',
      message: 'Unhandled Promise: ' + (e.reason ? (e.reason.message || String(e.reason)) : '')
    });
  });

  const board = document.getElementById('board');
  const ICONS = ${JSON.stringify(ICONS)};

  let cachedColumns = [];
  let currentSearch = '';
  let cachedQuota = null;
  let cachedAnalytics = null;
  let cachedHistory = null;
  let historySortKey = 'time';
  let historySortAsc = false;
  let historyRange = 'all';
  let historyProvider = 'all';
  let historyStatus = 'all';
  let historyProject = 'all';
  let historySearch = '';
  let historyPage = 1;
  let historyPageSize = ${historyPageSize};
  let historyExpandedId = null;
  let quotaWarningThreshold = ${quotaWarningThreshold};
  let quotaErrorThreshold = ${quotaErrorThreshold};
  let columnCardLimit = ${columnCardLimit};
  let defaultTab = '${defaultTab}';

  const resolveCompactLimit = ${resolveCompactLimit.toString()};
  const resolveTokenLevel = ${resolveTokenLevel.toString()};

  function quotaLevel(pct) {
    if (typeof pct !== 'number') return 'low';
    if (pct >= quotaErrorThreshold) return 'high';
    if (pct >= quotaWarningThreshold) return 'medium';
    return 'low';
  }
  function quotaStatusClass(pct) {
    if (typeof pct !== 'number') return 'status-ok';
    if (pct >= quotaErrorThreshold) return 'status-danger';
    if (pct >= quotaWarningThreshold) return 'status-warn';
    return 'status-ok';
  }
  function quotaStatusText(pct, defaultText = 'Normal') {
    if (typeof pct !== 'number') return defaultText;
    if (pct >= 100) return 'Voll';
    if (pct >= quotaErrorThreshold) return 'Fast voll';
    if (pct >= quotaWarningThreshold) return 'Erhöht';
    return defaultText;
  }
  let currentViewMode = 'board';
  let currentAnalyseFilter = 'all';
  let currentAnalyseScope = 'today';
  const expandedColumns = new Set();
  const highlightedSessions = new Set();

  const btnModeBoard = document.getElementById('btn-mode-board');
  const btnModeAnalyse = document.getElementById('btn-mode-analyse');
  const btnModeHistory = document.getElementById('btn-mode-history');
  const sessionSubnavBtns = document.querySelectorAll('.session-subnav-btn');
  let cachedJiraEnabled = ${jiraEnabled ? 'true' : 'false'};
  let cachedProjectPrefixes = ${projectPrefixesJson};
  let cachedOfficeLocation = ${officeLocationJson};
  const shortenProjectName = ${shortenProjectName.toString()};
  const projLabel = (name) => shortenProjectName(name, cachedProjectPrefixes);

  sessionSubnavBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetMode = btn.getAttribute('data-submode');
      if (targetMode) setViewMode(targetMode);
    });
  });
  const boardEl = document.getElementById('board');
  const officeEl = document.getElementById('office-view');
  const analyseEl = document.getElementById('analyse-view');
  const historyEl = document.getElementById('history-view');
  let lastJustCompletedIds = [];
  const btnModeJenkins = document.getElementById('btn-mode-jenkins');
  const jenkinsEl = document.getElementById('jenkins-view');
  let cachedJenkins = null;
  let jenkinsLoading = false;
  let jenkinsOnlyDeploy = true;
  let jenkinsSearch = '';
  let jenkinsEnabled = ${jenkinsEnabled ? 'true' : 'false'};
  const btnModeReleases = document.getElementById('btn-mode-releases');
  const releasesEl = document.getElementById('releases-view');
  let cachedReleases = null;
  let releasesLoading = false;
  let releasesEnabled = ${releasesEnabled ? 'true' : 'false'};
  const btnModeMyIssues = document.getElementById('btn-mode-myissues');
  const myIssuesEl = document.getElementById('myissues-view');
  let cachedMyIssues = null;
  let myIssuesEnabled = ${myIssuesEnabled ? 'true' : 'false'};
  let cachedShowLastPrompt = ${showLastPrompt ? 'true' : 'false'};

  const btnModeTasks = document.getElementById('btn-mode-tasks');
  const tasksEl = document.getElementById('tasks-view');
  const tasksGrid = document.getElementById('tasks-grid');
  const tasksProjectChips = document.getElementById('tasks-project-chips');
  const tasksToggleTopLevel = document.getElementById('tasks-toggle-toplevel');
  const tasksSearchInput = document.getElementById('tasks-search-input');
  const tasksSearchClear = document.getElementById('tasks-search-clear');
  const tasksCountBadge = document.getElementById('tasks-count-badge');
  const tasksRefreshBtn = document.getElementById('tasks-refresh');

  let auditsEnabled = ${auditsEnabled ? 'true' : 'false'};
  const btnModeAudits = document.getElementById('btn-mode-audits');
  const auditsEl = document.getElementById('audits-view');
  const workspaceGuardsBanner = document.getElementById('workspace-guards-banner');
  const auditsTbody = document.getElementById('audits-tbody');
  const auditsSearchInput = document.getElementById('audits-search-input');
  const auditsStatsText = document.getElementById('audits-stats-text');
  const auditsRefreshBtn = document.getElementById('audits-refresh');
  const auditsEmpty = document.getElementById('audits-empty');
  const auditsFilterChipsWrap = document.getElementById('audits-filter-chips');
  let cachedAudits = null;
  let auditsLoading = false;
  let cachedWorkspaceGuards = null;
  let cachedScheduledTask = null;
  let auditsSearch = '';
  let auditsStatusFilter = 'all';
  let auditsSortColumn = 'priority';
  let auditsSortAsc = true;
  const auditsExpandedProjects = new Set();
  let auditsGlobalScope = 'unstaged';
  const auditsProjectScope = new Map();
  const auditsScopeDiffBtn = document.getElementById('audits-scope-diff-btn');
  const auditsScopeFullBtn = document.getElementById('audits-scope-full-btn');
  let auditsSelectedModel = '';
  let auditsModelUserSelected = false;
  const auditsModelSelect = document.getElementById('audits-model-select');
  if (auditsModelSelect) {
    auditsModelSelect.addEventListener('change', () => {
      auditsModelUserSelected = true;
      auditsSelectedModel = auditsModelSelect.value || '';
      renderAuditsView();
    });
  }

  function updateAuditsModelOptions(models, defaultModel) {
    if (!auditsModelSelect || !Array.isArray(models) || models.length === 0) return;
    const targetDef = defaultModel || 'qwen3-coder:30b';
    const currentVal = (auditsModelUserSelected && auditsSelectedModel && models.includes(auditsSelectedModel))
      ? auditsSelectedModel
      : (models.includes(targetDef) ? targetDef : models[0]);
    auditsModelSelect.innerHTML = '';
    for (const m of models) {
      const opt = document.createElement('option');
      opt.value = m;
      let label = m;
      if (m === 'ionos:Qwen/Qwen3-Coder-Next') label = 'IONOS · Qwen 3 Coder Next (Cloud)';
      else if (m === 'ionos:Qwen/Qwen3.8-27B') label = 'IONOS · Qwen 3.8 27B (Cloud)';
      else if (m === 'ionos:openai/gpt-oss-120b') label = 'IONOS · GPT-OSS 120B (Cloud)';
      else if (m.startsWith('ionos:')) label = m + ' (IONOS Cloud)';
      else if (m === 'hetzner:zai-org/GLM-5.3') label = 'Hetzner · GLM 5.3 (Cloud, EU)';
      else if (m === 'hetzner:zai-org/GLM-5.3-Flash') label = 'Hetzner · GLM 5.3 Flash (Cloud, EU)';
      else if (m.startsWith('hetzner:')) label = m + ' (Hetzner Cloud)';
      if (m === targetDef) label += ' (Standard)';
      else if (m === 'gemma4:e4b') label += ' (Schnell)';
      else if (m === 'gemma4:26b') label += ' (26B)';
      opt.textContent = label;
      if (m === currentVal) opt.selected = true;
      auditsModelSelect.appendChild(opt);
    }
    auditsSelectedModel = auditsModelSelect.value || targetDef;
  }

  let logsEnabled = ${logsEnabled ? 'true' : 'false'};
  const btnModeLogs = document.getElementById('btn-mode-logs');
  const logsEl = document.getElementById('logs-view');
  const logsTabBadge = document.getElementById('logs-tab-badge');
  const logsTasksTbody = document.getElementById('logs-tasks-tbody');
  const logsTasksSummary = document.getElementById('logs-tasks-summary');
  const logPillsWrap = document.getElementById('log-pills-wrap');
  const logMetaPath = document.getElementById('log-meta-path');
  const logMetaStats = document.getElementById('log-meta-stats');
  const logConsoleContent = document.getElementById('log-console-content');
  const logConsoleContainer = document.getElementById('log-console-container');
  const logsAutoscroll = document.getElementById('logs-autoscroll');
  const logsRefreshBtn = document.getElementById('logs-refresh-btn');
  const logsOpenEditorBtn = document.getElementById('logs-open-editor-btn');
  const logsClearBtn = document.getElementById('logs-clear-btn');

  let cachedLogsTasks = [];
  let cachedLogFiles = [];
  let activeLogName = 'backup-sync.log';
  let cachedActiveLog = null;
  let cachedFailedTasksCount = 0;
  let renderedLogName = null;
  let renderedLogContent = null;
  let userWantsAutoscroll = true;
  const tasksEmpty = document.getElementById('tasks-empty');
  const tasksFavSection = document.getElementById('tasks-favorites-section');
  const tasksFavTbody = document.getElementById('tasks-fav-tbody');
  const tasksFavCount = document.getElementById('tasks-fav-count');
  const tasksFavEmptyHint = document.getElementById('tasks-fav-empty-hint');
  const tasksFavHeader = document.getElementById('tasks-fav-header');
  const tasksFavTableWrap = document.getElementById('tasks-fav-table-wrap');
  const tasksFavChevron = document.getElementById('tasks-fav-chevron');
  const tasksFavHint = document.getElementById('tasks-fav-hint');
  let tasksFavCollapsed = ${tasksFavCollapsed ? 'true' : 'false'};

  function updateTasksFavCollapsedUI() {
    if (tasksFavChevron) {
      tasksFavChevron.textContent = tasksFavCollapsed ? '▶' : '▼';
    }
    if (tasksFavTableWrap) {
      tasksFavTableWrap.style.display = tasksFavCollapsed ? 'none' : 'block';
    }
    if (tasksFavHint) {
      tasksFavHint.textContent = tasksFavCollapsed
        ? '1-Klick-Schnellzugriff (eingeklappt – Klicken zum Ausklappen)'
        : '1-Klick-Schnellzugriff für deine wichtigsten Tasks';
    }
  }

  if (tasksFavHeader) {
    tasksFavHeader.addEventListener('click', () => {
      tasksFavCollapsed = !tasksFavCollapsed;
      updateTasksFavCollapsedUI();
      vscode.postMessage({ action: 'setTasksFavCollapsed', collapsed: tasksFavCollapsed });
    });
  }

  const tasksAllTitleText = document.getElementById('tasks-all-title-text');
  let tasksEnabled = ${tasksEnabled ? 'true' : 'false'};
  let cachedTasks = [];
  let cachedTasksProjects = [];
  let tasksSelectedProject = 'all';
  let tasksOnlyTopLevel = ${onlyTopLevelDefault ? 'true' : 'false'};
  let tasksSearch = '';
  const boardControlsWrap = document.getElementById('board-controls-wrap');
  const boardSearchRow = document.getElementById('board-search-row');
  const analyseFilterBtns = document.querySelectorAll('.analyse-filter-btn');
  const analyseScopeBtns = document.querySelectorAll('.analyse-scope-btn');

  const searchBoxWrap = document.getElementById('search-box-wrap');
  const searchInput = document.getElementById('search-input');
  const searchClear = document.getElementById('search-clear');
  const searchStatus = document.getElementById('search-status');

  let currentEnabledProviders = { claude: true, antigravity: true, copilot: true, codex: true, cline: true };

  function updateProviderButtonsUI(enabled) {
    if (!enabled) return;
    const btnClaude = document.getElementById('btn-claude');
    const btnAntigravity = document.getElementById('btn-antigravity');
    const btnCopilot = document.getElementById('btn-copilot');
    const btnCodex = document.getElementById('btn-codex');
    const btnCline = document.getElementById('btn-cline');
    if (btnClaude) btnClaude.style.display = enabled.claude !== false ? '' : 'none';
    if (btnAntigravity) btnAntigravity.style.display = enabled.antigravity !== false ? '' : 'none';
    if (btnCopilot) btnCopilot.style.display = enabled.copilot !== false ? '' : 'none';
    if (btnCodex) btnCodex.style.display = enabled.codex !== false ? '' : 'none';
    if (btnCline) btnCline.style.display = enabled.cline !== false ? '' : 'none';

    const afClaude = document.getElementById('af-claude');
    const afAntigravity = document.getElementById('af-antigravity');
    const afCopilot = document.getElementById('af-copilot');
    const afCodex = document.getElementById('af-codex');
    const afCline = document.getElementById('af-cline');
    if (afClaude) afClaude.style.display = enabled.claude !== false ? '' : 'none';
    if (afAntigravity) afAntigravity.style.display = enabled.antigravity !== false ? '' : 'none';
    if (afCopilot) afCopilot.style.display = enabled.copilot !== false ? '' : 'none';
    if (afCodex) afCodex.style.display = enabled.codex !== false ? '' : 'none';
    if (afCline) afCline.style.display = enabled.cline !== false ? '' : 'none';

    const hpClaude = document.getElementById('hp-claude');
    const hpAntigravity = document.getElementById('hp-antigravity');
    const hpCopilot = document.getElementById('hp-copilot');
    const hpCodex = document.getElementById('hp-codex');
    const hpCline = document.getElementById('hp-cline');
    if (hpClaude) hpClaude.style.display = enabled.claude !== false ? '' : 'none';
    if (hpAntigravity) hpAntigravity.style.display = enabled.antigravity !== false ? '' : 'none';
    if (hpCopilot) hpCopilot.style.display = enabled.copilot !== false ? '' : 'none';
    if (hpCodex) hpCodex.style.display = enabled.codex !== false ? '' : 'none';
    if (hpCline) hpCline.style.display = enabled.cline !== false ? '' : 'none';
  }

  const btnSettings = document.getElementById('btn-settings');
  if (btnSettings) {
    btnSettings.addEventListener('click', () => {
      if (currentViewMode === 'settings') {
        const fallback = lastNonSettingsViewMode && lastNonSettingsViewMode !== 'settings' ? lastNonSettingsViewMode : 'board';
        setViewMode(fallback);
      } else {
        openSettingsView(currentViewMode);
      }
    });
  }

  const tasksSettingsBtn = document.getElementById('tasks-settings');
  if (tasksSettingsBtn) {
    tasksSettingsBtn.addEventListener('click', () => {
      openSettingsView('tasks');
    });
  }

  const auditsSettingsBtn = document.getElementById('audits-settings');
  if (auditsSettingsBtn) {
    auditsSettingsBtn.addEventListener('click', () => {
      openSettingsView('audits');
    });
  }

  const logsSettingsBtn = document.getElementById('logs-settings-btn');
  if (logsSettingsBtn) {
    logsSettingsBtn.addEventListener('click', () => {
      openSettingsView('logs');
    });
  }

  const jenkinsSettingsBtn = document.getElementById('jenkins-settings');
  if (jenkinsSettingsBtn) {
    jenkinsSettingsBtn.addEventListener('click', () => {
      openSettingsView('jenkins');
    });
  }

  const releasesSettingsBtn = document.getElementById('releases-settings');
  if (releasesSettingsBtn) {
    releasesSettingsBtn.addEventListener('click', () => {
      openSettingsView('releases');
    });
  }
  document.getElementById('myissues-settings').addEventListener('click', () => {
    openSettingsView('myIssues');
  });

  let autoRefreshEnabled = true;
  const btnAutoRefreshToggle = document.getElementById('btn-auto-refresh-toggle');
  function updateAutoRefreshButton(enabled) {
    autoRefreshEnabled = enabled !== false;
    if (!btnAutoRefreshToggle) return;
    btnAutoRefreshToggle.textContent = autoRefreshEnabled ? '🔄' : '⏸️';
    btnAutoRefreshToggle.classList.toggle('muted', !autoRefreshEnabled);
    btnAutoRefreshToggle.title = autoRefreshEnabled
      ? 'Auto-Refresh aktiv (Klicken zum Pausieren)'
      : 'Auto-Refresh pausiert (Klicken zum Aktivieren)';
  }
  if (btnAutoRefreshToggle) {
    btnAutoRefreshToggle.addEventListener('click', () => {
      vscode.postMessage({ action: 'toggleAutoRefresh' });
    });
  }

  const btnSoundToggle = document.getElementById('btn-sound-toggle');
  if (btnSoundToggle) {
    btnSoundToggle.addEventListener('click', () => {
      vscode.postMessage({ action: 'toggleSound' });
    });
  }

  const btnAppUpdate = document.getElementById('btn-app-update');
  btnAppUpdate.addEventListener('click', () => {
    vscode.postMessage({ action: 'openAppUpdate' });
  });

  function renderAppUpdate(info) {
    btnAppUpdate.style.display = info ? '' : 'none';
    if (!info) return;
    btnAppUpdate.textContent = info.installed ? '❗ Neu laden' : '❗ Update ' + info.latest;
    btnAppUpdate.title = info.installed
      ? 'AI Sessions ' + info.latest + ' ist installiert – klicken, um das Fenster neu zu laden'
      : 'AI Sessions ' + info.latest + ' ist verfügbar (installiert: ' + info.current + ') – klicken zum Installieren';
  }

  const btnDebugLog = document.getElementById('btn-debug-log');
  if (btnDebugLog) {
    btnDebugLog.addEventListener('click', () => {
      vscode.postMessage({ action: 'showDebugLog' });
    });
  }

  let currentProviderFilter = 'all';

  const filterBtns = document.querySelectorAll('.filter-btn');
  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const filter = btn.getAttribute('data-filter') || 'all';
      currentProviderFilter = filter;
      filterBtns.forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-filter') === filter);
      });
      updateQuotaUI(cachedQuota, filter);
      vscode.postMessage({ action: 'setFilter', filter });
    });
  });

  function updateFilterUI(filter, counts, isLoaded = true) {
    if (filter) {
      currentProviderFilter = filter;
    }
    if (counts) {
      document.getElementById('count-all').textContent = isLoaded ? (counts.all || 0) : '…';
      document.getElementById('count-claude').textContent = isLoaded ? (counts.claude || 0) : '…';
      document.getElementById('count-antigravity').textContent = isLoaded ? (counts.antigravity || 0) : '…';
      const copilotCnt = document.getElementById('count-copilot');
      if (copilotCnt) copilotCnt.textContent = isLoaded ? (counts.copilot || 0) : '…';
      const codexCnt = document.getElementById('count-codex');
      if (codexCnt) codexCnt.textContent = isLoaded ? (counts.codex || 0) : '…';
      const clineCnt = document.getElementById('count-cline');
      if (clineCnt) clineCnt.textContent = isLoaded ? (counts.cline || 0) : '…';
    }
    filterBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-filter') === (currentProviderFilter || 'all'));
    });
  }

  const projectChips = document.getElementById('project-chips');
  let isProjectChipsExpanded = false;
  let currentProjectFilterState = 'all';
  let cachedCounts = null;
  function updateProjectChipsUI(currentProjectFilter, counts) {
    if (!projectChips) return;
    if (counts !== undefined) {
      cachedCounts = counts;
    }
    if (currentProjectFilter !== undefined) {
      currentProjectFilterState = currentProjectFilter || 'all';
    }
    projectChips.replaceChildren();

    const byProj = (counts && counts.byProject) || {};
    const allEntries = Object.entries(byProj);
    if (allEntries.length === 0 || currentViewMode !== 'board') {
      projectChips.style.display = 'none';
      return;
    }
    projectChips.style.display = 'flex';

    const lbl = el('span', 'project-chips-label', 'Projekt:');
    projectChips.append(lbl);

    const isAll = !currentProjectFilterState || currentProjectFilterState === 'all';
    const allChip = el('button', 'project-chip' + (isAll ? ' active' : ''));
    allChip.append('Alle ', el('span', 'count', String(counts.all || 0)));
    allChip.addEventListener('click', () => {
      currentProjectFilterState = 'all';
      projectChips.querySelectorAll('.project-chip').forEach((c) => c.classList.toggle('active', c === allChip));
      vscode.postMessage({ action: 'setProjectFilter', filter: 'all' });
    });
    projectChips.append(allChip);

    const sortAlpha = (entries) => {
      return entries.slice().sort((a, b) =>
        projLabel(a[0]).localeCompare(projLabel(b[0]), undefined, { sensitivity: 'base', numeric: true }) || a[0].localeCompare(b[0])
      );
    };

    const maxVisible = 5;
    const hasMore = allEntries.length > maxVisible;
    let visibleEntries;

    if (hasMore && !isProjectChipsExpanded) {
      // Top 5 nach Session-Anzahl auswählen, aktive Auswahl ggf. ergänzen
      const byCount = allEntries.slice().sort((a, b) => {
        const countDiff = b[1] - a[1];
        if (countDiff !== 0) return countDiff;
        return a[0].localeCompare(b[0], undefined, { sensitivity: 'base', numeric: true }) || a[0].localeCompare(b[0]);
      });
      const topProjects = byCount.slice(0, maxVisible);
      if (currentProjectFilterState && currentProjectFilterState !== 'all' && !topProjects.some(([p]) => p === currentProjectFilterState)) {
        const found = allEntries.find(([p]) => p === currentProjectFilterState);
        if (found) {
          topProjects.push(found);
        }
      }
      if (!topProjects.some(([p]) => p === 'Nicht zugewiesen')) {
        const unassigned = allEntries.find(([p]) => p === 'Nicht zugewiesen');
        if (unassigned) {
          topProjects.push(unassigned);
        }
      }
      // Top 5 auch in eingeklapptem Zustand alphabetisch sortieren
      visibleEntries = sortAlpha(topProjects);
    } else {
      // Ausgeklappt (oder <= 5): Alle Projekte komplett alphabetisch A-Z sortieren
      visibleEntries = sortAlpha(allEntries);
    }

    for (const [proj, cnt] of visibleEntries) {
      const isActive = currentProjectFilterState === proj;
      const isUnassigned = proj === 'Nicht zugewiesen';
      const chip = el('button', 'project-chip' + (isActive ? ' active' : '') + (isUnassigned ? ' unassigned' : ''));
      chip.append(projLabel(proj) + ' ', el('span', 'count', String(cnt)));
      chip.title = isUnassigned
        ? 'Nur unzugewiesene Sessions anzeigen (' + cnt + ' offen)'
        : 'Nur Sessions für „' + proj + '“ anzeigen';
      chip.addEventListener('click', () => {
        const nextFilter = isActive ? 'all' : proj;
        currentProjectFilterState = nextFilter;
        projectChips.querySelectorAll('.project-chip').forEach((c) => {
          const isTarget = nextFilter === 'all' ? c === allChip : c === chip;
          c.classList.toggle('active', isTarget);
        });
        vscode.postMessage({ action: 'setProjectFilter', filter: nextFilter });
      });
      projectChips.append(chip);
    }

    if (hasMore) {
      const hiddenCount = allEntries.length - visibleEntries.length;
      const moreBtn = el(
        'button',
        'project-chip-more',
        isProjectChipsExpanded ? 'weniger ▴' : ('+' + (hiddenCount > 0 ? hiddenCount : (allEntries.length - maxVisible)) + ' mehr ▾')
      );
      moreBtn.title = isProjectChipsExpanded ? 'Projekt-Filter einklappen' : 'Alle weiteren Projekt-Filter anzeigen';
      moreBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        isProjectChipsExpanded = !isProjectChipsExpanded;
        updateProjectChipsUI(currentProjectFilter, counts);
      });
      projectChips.append(moreBtn);
    }
  }

  const quotaStrip = document.getElementById('quota-strip');

  function updateQuotaUI(quota, filter) {
    if (!quotaStrip) return;
    quotaStrip.replaceChildren();
    if (!quota || currentViewMode !== 'board') {
      quotaStrip.style.display = 'none';
      return;
    }

    const showClaude = (!filter || filter === 'all' || filter === 'claude') && currentEnabledProviders.claude !== false && quota.claude && quota.claude.available;
    const showAntigravity = (!filter || filter === 'all' || filter === 'antigravity') && currentEnabledProviders.antigravity !== false && quota.antigravity && quota.antigravity.available;
    const showCopilot = (!filter || filter === 'all' || filter === 'copilot') && currentEnabledProviders.copilot !== false && quota.copilot && (quota.copilot.available || quota.copilot.needsAuth || quota.copilot.error);
    const showCodex = (!filter || filter === 'all' || filter === 'codex') && currentEnabledProviders.codex !== false && quota.codex && (quota.codex.available || quota.codex.error);

    if (!showClaude && !showAntigravity && !showCopilot && !showCodex) {
      quotaStrip.style.display = 'none';
      return;
    }
    quotaStrip.style.display = 'flex';

    if (showClaude) {
      const c = quota.claude;
      const card = el('div', 'quota-card quota-claude');
      const header = el('div', 'quota-header');
      const prov = el('span', 'quota-provider claude');
      prov.innerHTML = ICONS.claude + ' Claude Code';
      header.append(prov);

      const maxPct = Math.max(c.fiveHour?.percent || 0, c.sevenDay?.percent || 0);
      const statusPill = el('span', 'quota-status-pill ' + quotaStatusClass(maxPct));
      statusPill.textContent = quotaStatusText(maxPct);
      header.append(statusPill);
      card.append(header);

      const meters = el('div', 'quota-meters');

      // 5h meter
      const m5 = el('div', 'quota-meter');
      const p5 = Math.min(100, Math.max(0, c.fiveHour?.percent ?? 0));
      const lvl5 = quotaLevel(p5);
      const lbl5 = el('div', 'quota-meter-label');
      lbl5.append(el('span', '', '5h-Limit'), el('span', 'quota-val level-' + lvl5, p5 + '%'));
      m5.append(lbl5);
      const tr5 = el('div', 'quota-progress-track');
      const fl5 = el('div', 'quota-progress-fill level-' + lvl5);
      fl5.style.width = p5 + '%';
      tr5.append(fl5);
      m5.append(tr5);
      const sub5 = el('div', 'quota-sub', c.fiveHour?.resetLabel ? 'Reset ' + c.fiveHour.resetLabel : 'Laufendes Fenster');
      sub5.title = '5-Stunden-Sitzungslimit: ' + p5 + '% genutzt' + (c.fiveHour?.resetLabel ? ' · Zurücksetzung um ' + c.fiveHour.resetLabel : '');
      m5.append(sub5);
      meters.append(m5);

      // 7d meter
      const m7 = el('div', 'quota-meter');
      const p7 = Math.min(100, Math.max(0, c.sevenDay?.percent ?? 0));
      const lvl7 = quotaLevel(p7);
      const lbl7 = el('div', 'quota-meter-label');
      lbl7.append(el('span', '', '7d-Woche'), el('span', 'quota-val level-' + lvl7, p7 + '%'));
      m7.append(lbl7);
      const tr7 = el('div', 'quota-progress-track');
      const fl7 = el('div', 'quota-progress-fill level-' + lvl7);
      fl7.style.width = p7 + '%';
      tr7.append(fl7);
      m7.append(tr7);
      const sub7 = el('div', 'quota-sub', c.sevenDay?.resetLabel ? 'Reset ' + c.sevenDay.resetLabel : 'Wöchentliches Fenster');
      sub7.title = '7-Tage-Gesamtlimit: ' + p7 + '% genutzt' + (c.sevenDay?.resetLabel ? ' · Zurücksetzung am ' + c.sevenDay.resetLabel : '');
      m7.append(sub7);
      meters.append(m7);

      card.append(meters);
      quotaStrip.append(card);
    }

    if (showAntigravity) {
      const a = quota.antigravity;
      const card = el('div', 'quota-card quota-antigravity');
      const header = el('div', 'quota-header');
      const prov = el('span', 'quota-provider antigravity');
      prov.innerHTML = ICONS.antigravity + ' Google Antigravity';
      header.append(prov);

      if (a.hasLiveQuota && (a.gemini || a.argon)) {
        const maxPct = Math.max(
          a.gemini?.fiveHour?.percent || 0,
          a.gemini?.weekly?.percent || 0,
          a.argon?.weekly?.percent || 0
        );
        const statusClass = a.isRateLimited ? 'status-danger' : quotaStatusClass(maxPct);
        const statusText = a.isRateLimited ? 'Limit (429)' : quotaStatusText(maxPct);
        const statusPill = el('span', 'quota-status-pill ' + statusClass, statusText);
        if (a.isRateLimited && a.rateLimitMessage) statusPill.title = a.rateLimitMessage;
        header.append(statusPill);
        card.append(header);

        const meters = el('div', 'quota-meters');

        // Gemini 5h meter
        if (a.gemini?.fiveHour) {
          const m5 = el('div', 'quota-meter');
          const p5 = Math.min(100, Math.max(0, a.gemini.fiveHour.percent ?? 0));
          const lvl5 = quotaLevel(p5);
          const lbl5 = el('div', 'quota-meter-label');
          lbl5.append(el('span', '', '5h-Limit'), el('span', 'quota-val level-' + lvl5, p5 + '%'));
          m5.append(lbl5);
          const tr5 = el('div', 'quota-progress-track');
          const fl5 = el('div', 'quota-progress-fill level-' + lvl5);
          fl5.style.width = p5 + '%';
          tr5.append(fl5);
          m5.append(tr5);
          const r5Text = a.gemini.fiveHour.resetLabel ? 'Reset ' + a.gemini.fiveHour.resetLabel : '5-Stunden-Fenster';
          const sub5 = el('div', 'quota-sub', r5Text);
          sub5.title = 'Gemini 5-Stunden-Limit: ' + p5 + '% genutzt' +
            (a.gemini.fiveHour.resetLabel ? ' · Zurücksetzung um ' + a.gemini.fiveHour.resetLabel : '') +
            (a.tokens5h ? ' · ~' + formatTokens(a.tokens5h) + ' Tokens verbraucht' : '') +
            (a.gemini.fiveHour.description ? ' · ' + a.gemini.fiveHour.description : '');
          m5.append(sub5);
          meters.append(m5);
        }

        // Gemini Weekly meter
        if (a.gemini?.weekly) {
          const m7 = el('div', 'quota-meter');
          const p7 = Math.min(100, Math.max(0, a.gemini.weekly.percent ?? 0));
          const lvl7 = quotaLevel(p7);
          const lbl7 = el('div', 'quota-meter-label');
          lbl7.append(el('span', '', '7d-Woche'), el('span', 'quota-val level-' + lvl7, p7 + '%'));
          m7.append(lbl7);
          const tr7 = el('div', 'quota-progress-track');
          const fl7 = el('div', 'quota-progress-fill level-' + lvl7);
          fl7.style.width = p7 + '%';
          tr7.append(fl7);
          m7.append(tr7);
          const r7Text = a.gemini.weekly.resetLabel ? 'Reset ' + a.gemini.weekly.resetLabel : 'Wöchentliches Fenster';
          const sub7 = el('div', 'quota-sub', r7Text);
          sub7.title = 'Gemini Wöchentliches Limit: ' + p7 + '% genutzt' +
            (a.gemini.weekly.resetLabel ? ' · Zurücksetzung am ' + a.gemini.weekly.resetLabel : '') +
            (a.tokens7d ? ' · ~' + formatTokens(a.tokens7d) + ' Tokens verbraucht' : '') +
            (a.gemini.weekly.description ? ' · ' + a.gemini.weekly.description : '');
          m7.append(sub7);
          meters.append(m7);
        }

        // Gemini 4 Argon Weekly meter
        if (a.argon && a.argon.weekly && typeof a.argon.weekly.percent === 'number') {
          const mArgon = el('div', 'quota-meter');
          const pArgon = Math.min(100, Math.max(0, a.argon.weekly.percent));
          const lvlArgon = quotaLevel(pArgon);
          const lblArgon = el('div', 'quota-meter-label');
          lblArgon.append(el('span', '', 'Argon (7d)'), el('span', 'quota-val level-' + lvlArgon, pArgon + '%'));
          mArgon.append(lblArgon);
          const trArgon = el('div', 'quota-progress-track');
          const flArgon = el('div', 'quota-progress-fill level-' + lvlArgon);
          flArgon.style.width = pArgon + '%';
          trArgon.append(flArgon);
          mArgon.append(trArgon);
          const rArgonText = a.argon.weekly.resetLabel ? 'Reset ' + a.argon.weekly.resetLabel : 'Argon Woche';
          const subArgon = el('div', 'quota-sub', rArgonText);
          subArgon.title = 'Gemini 4 Argon Wöchentliches Limit: ' + pArgon + '% genutzt' +
            (a.argon.weekly.resetLabel ? ' · Zurücksetzung am ' + a.argon.weekly.resetLabel : '') +
            (a.argon.weekly.description ? ' · ' + a.argon.weekly.description : '');
          mArgon.append(subArgon);
          meters.append(mArgon);
        }

        // Optional 3p meter if 3p has usage
        const p3p = Math.max(a.thirdParty?.fiveHour?.percent || 0, a.thirdParty?.weekly?.percent || 0);
        if (p3p > 0) {
          const m3p = el('div', 'quota-meter');
          const lvl3p = quotaLevel(p3p);
          const lbl3p = el('div', 'quota-meter-label');
          lbl3p.append(el('span', '', 'Claude/GPT'), el('span', 'quota-val level-' + lvl3p, p3p + '%'));
          m3p.append(lbl3p);
          const tr3p = el('div', 'quota-progress-track');
          const fl3p = el('div', 'quota-progress-fill level-' + lvl3p);
          fl3p.style.width = p3p + '%';
          tr3p.append(fl3p);
          m3p.append(tr3p);
          const sub3p = el('div', 'quota-sub', a.thirdParty?.fiveHour?.resetLabel ? 'Reset ' + a.thirdParty.fiveHour.resetLabel : '3p-Limit');
          m3p.append(sub3p);
          meters.append(m3p);
        }

        card.append(meters);
      } else {
        const statusPill = el('span', 'quota-status-pill ' + (a.isRateLimited ? 'status-danger' : 'status-ok'));
        statusPill.textContent = a.isRateLimited ? 'Limit (429)' : 'Bereit';
        if (a.isRateLimited) statusPill.title = a.rateLimitMessage;
        header.append(statusPill);
        card.append(header);

        const meters = el('div', 'quota-meters');

        // 5h Antigravity fallback
        const m5 = el('div', 'quota-meter');
        const lbl5 = el('div', 'quota-meter-label');
        lbl5.append(el('span', '', '5h-Verbrauch'), el('span', 'quota-val', formatTokens(a.tokens5h)));
        m5.append(lbl5);
        const sub5 = el('div', 'quota-sub', 'Letzte 5 Stunden');
        sub5.title = 'Tokens in den letzten 5 Stunden über alle Antigravity-Sessions: ' + (a.tokens5h || 0).toLocaleString('de-DE');
        m5.append(sub5);
        meters.append(m5);

        // 7d Antigravity fallback
        const m7 = el('div', 'quota-meter');
        const lbl7 = el('div', 'quota-meter-label');
        lbl7.append(el('span', '', '7d-Verbrauch'), el('span', 'quota-val', formatTokens(a.tokens7d)));
        m7.append(lbl7);
        const sub7 = el('div', 'quota-sub', 'Letzte 7 Tage');
        sub7.title = 'Tokens in den letzten 7 Tagen über alle Antigravity-Sessions: ' + (a.tokens7d || 0).toLocaleString('de-DE');
        m7.append(sub7);
        meters.append(m7);

        card.append(meters);
      }

      quotaStrip.append(card);
    }

    if (showCopilot) {
      const cp = quota.copilot;
      const card = el('div', 'quota-card quota-copilot');
      const header = el('div', 'quota-header');
      const prov = el('span', 'quota-provider copilot');
      prov.innerHTML = ICONS.copilot + ' GitHub Copilot';
      if (cp.plan) {
        prov.title = 'Plan: ' + cp.plan + (cp.tokenBasedBilling ? ' (tokenbasiert)' : '') + (cp.account ? ' · ' + cp.account : '') + (cp.apiBaseUrl ? ' · ' + cp.apiBaseUrl : '');
      }
      header.append(prov);

      if (!cp.available && cp.needsAuth) {
        const signBtn = el('span', 'quota-status-pill status-warn', 'Zugriff erlauben');
        signBtn.style.cursor = 'pointer';
        signBtn.title = 'Klicken, um GitHub-Zugriff freizugeben';
        signBtn.onclick = () => vscode.postMessage({ action: 'copilotSignIn' });
        header.append(signBtn);
        card.append(header);
        const subWrap = el('div', 'quota-sub', 'GitHub-Freigabe für Quota-Abfrage erforderlich');
        card.append(subWrap);
      } else if (!cp.available) {
        const errBtn = el('span', 'quota-status-pill status-danger', 'Fehler');
        errBtn.style.cursor = 'pointer';
        errBtn.title = (cp.error || 'Fehler beim Abruf') + ' – Klicken zum Neu-Anmelden';
        errBtn.onclick = () => vscode.postMessage({ action: 'copilotSignIn' });
        header.append(errBtn);
        card.append(header);
        const subWrap = el('div', 'quota-sub', cp.error || 'API nicht erreichbar');
        card.append(subWrap);
      } else {
        const prem = cp.premium;
        const budget = cp.budget;
        const pPrem = prem ? (typeof prem.percent === 'number' ? prem.percent : null) : null;
        const pBud = budget ? (typeof budget.percent === 'number' ? budget.percent : null) : null;
        const activePct = (pPrem !== null && pPrem >= 100 && pBud !== null) ? pBud : (pPrem ?? 0);

        let statusText = 'Normal';
        let statusClass = 'status-ok';
        if (prem && prem.unlimited) {
          statusText = 'Unbegrenzt';
        } else if (pPrem !== null && pPrem >= 100 && !budget) {
          statusText = 'Aufgebraucht';
          statusClass = 'status-danger';
        } else if (pPrem !== null && pPrem >= 100 && budget) {
          statusText = (pBud !== null && pBud >= 100) ? 'Budget aufgebraucht' : 'Budget aktiv';
          statusClass = quotaStatusClass(pBud);
        } else {
          statusText = quotaStatusText(activePct);
          statusClass = quotaStatusClass(activePct);
        }
        const statusPill = el('span', 'quota-status-pill ' + statusClass, statusText);
        header.append(statusPill);
        card.append(header);

        const meters = el('div', 'quota-meters');
        const unit = cp.tokenBasedBilling ? 'Credits' : 'Requests';

        // Meter 1: Kontingent
        const m1 = el('div', 'quota-meter');
        const lvl1 = pPrem !== null ? quotaLevel(pPrem) : 'low';
        const lbl1 = el('div', 'quota-meter-label');
        const val1Text = prem?.unlimited ? (prem.creditsUsed !== null ? String(prem.creditsUsed) : '∞') : (pPrem !== null ? pPrem + '%' : '–');
        lbl1.append(el('span', '', 'Monatskontingent'), el('span', 'quota-val level-' + lvl1, val1Text));
        m1.append(lbl1);

        const tr1 = el('div', 'quota-progress-track');
        const fl1 = el('div', 'quota-progress-fill level-' + lvl1);
        fl1.style.width = (pPrem !== null ? Math.min(100, Math.max(0, pPrem)) : 0) + '%';
        tr1.append(fl1);
        m1.append(tr1);

        let sub1Text = 'Monatliches Kontingent';
        if (prem && prem.entitlement) {
          const usedFormatted = (prem.used || 0).toLocaleString('de-DE', { maximumFractionDigits: 1 });
          const entFormatted = prem.entitlement.toLocaleString('de-DE');
          sub1Text = usedFormatted + ' / ' + entFormatted + ' ' + unit + (cp.resetLabel ? ' · Reset ' + cp.resetLabel : '');
        } else if (cp.resetLabel) {
          sub1Text = 'Reset ' + cp.resetLabel;
        }
        const sub1 = el('div', 'quota-sub', sub1Text);
        m1.append(sub1);
        meters.append(m1);

        // Meter 2: Zusatzbudget oder Overage
        if (budget) {
          const m2 = el('div', 'quota-meter');
          const lvl2 = pBud !== null ? quotaLevel(pBud) : 'low';
          const lbl2 = el('div', 'quota-meter-label');
          lbl2.append(el('span', '', 'Zusatzbudget'), el('span', 'quota-val level-' + lvl2, (pBud !== null ? pBud + '%' : '–')));
          m2.append(lbl2);

          const tr2 = el('div', 'quota-progress-track');
          const fl2 = el('div', 'quota-progress-fill level-' + lvl2);
          fl2.style.width = (pBud !== null ? Math.min(100, Math.max(0, pBud)) : 0) + '%';
          tr2.append(fl2);
          m2.append(tr2);

          const usedBFormatted = (budget.used || 0).toLocaleString('de-DE', { maximumFractionDigits: 1 });
          const entBFormatted = budget.entitlement.toLocaleString('de-DE');
          const sub2 = el('div', 'quota-sub', usedBFormatted + ' / ' + entBFormatted + ' · Rest ' + (budget.remaining || 0).toLocaleString('de-DE', { maximumFractionDigits: 1 }));
          m2.append(sub2);
          meters.append(m2);
        } else if (prem && (prem.overageCount > 0 || prem.overagePermitted)) {
          const m2 = el('div', 'quota-meter');
          const lbl2 = el('div', 'quota-meter-label');
          const lvl2 = prem.overageCount > 0 ? 'high' : 'low';
          lbl2.append(el('span', '', 'Über Kontingent'), el('span', 'quota-val level-' + lvl2, String(prem.overageCount)));
          m2.append(lbl2);
          const sub2 = el('div', 'quota-sub', prem.overagePermitted ? 'Zusatzverbrauch erlaubt' : 'Kein Zusatzbudget');
          m2.append(sub2);
          meters.append(m2);
        }

        card.append(meters);
      }

      quotaStrip.append(card);
    }

    if (showCodex) {
      const cx = quota.codex;
      const card = el('div', 'quota-card quota-codex');
      const header = el('div', 'quota-header');
      const prov = el('span', 'quota-provider codex');
      prov.innerHTML = ICONS.codex + ' OpenAI Codex';
      header.append(prov);

      if (!cx.available) {
        const errBtn = el('span', 'quota-status-pill status-danger', 'Fehler');
        header.append(errBtn);
        card.append(header);
        const subWrap = el('div', 'quota-sub', cx.error || 'API nicht erreichbar');
        card.append(subWrap);
      } else {
        const maxPct = Math.max(cx.fiveHour?.percent || 0, cx.sevenDay?.percent || 0);
        const statusClass = quotaStatusClass(maxPct);
        const statusText = cx.plan ? cx.plan : quotaStatusText(maxPct);
        const statusPill = el('span', 'quota-status-pill ' + statusClass, statusText);
        if (cx.plan && maxPct >= quotaErrorThreshold) {
          statusPill.title = cx.plan + ' · ' + (maxPct >= 100 ? 'Voll' : 'Fast voll') + ' (' + maxPct + '%)';
        } else if (cx.plan) {
          statusPill.title = 'Abo: ' + cx.plan;
        }
        header.append(statusPill);
        card.append(header);

        const meters = el('div', 'quota-meters');

        // 5h meter
        const m5 = el('div', 'quota-meter');
        const p5 = Math.min(100, Math.max(0, cx.fiveHour?.percent ?? 0));
        const lvl5 = quotaLevel(p5);
        const lbl5 = el('div', 'quota-meter-label');
        lbl5.append(el('span', '', '5h-Limit'), el('span', 'quota-val level-' + lvl5, p5 + '%'));
        m5.append(lbl5);
        const tr5 = el('div', 'quota-progress-track');
        const fl5 = el('div', 'quota-progress-fill level-' + lvl5);
        fl5.style.width = p5 + '%';
        tr5.append(fl5);
        m5.append(tr5);
        const sub5 = el('div', 'quota-sub', cx.fiveHour?.resetLabel ? 'Reset ' + cx.fiveHour.resetLabel : 'Laufendes Fenster');
        sub5.title = '5-Stunden-Sitzungslimit: ' + p5 + '% genutzt' + (cx.fiveHour?.resetLabel ? ' · Zurücksetzung um ' + cx.fiveHour.resetLabel : '');
        m5.append(sub5);
        meters.append(m5);

        // 7d meter
        const m7 = el('div', 'quota-meter');
        const p7 = Math.min(100, Math.max(0, cx.sevenDay?.percent ?? 0));
        const lvl7 = quotaLevel(p7);
        const lbl7 = el('div', 'quota-meter-label');
        lbl7.append(el('span', '', '7d-Woche'), el('span', 'quota-val level-' + lvl7, p7 + '%'));
        m7.append(lbl7);
        const tr7 = el('div', 'quota-progress-track');
        const fl7 = el('div', 'quota-progress-fill level-' + lvl7);
        fl7.style.width = p7 + '%';
        tr7.append(fl7);
        m7.append(tr7);
        const sub7 = el('div', 'quota-sub', cx.sevenDay?.resetLabel ? 'Reset ' + cx.sevenDay.resetLabel : 'Wöchentliches Fenster');
        sub7.title = '7-Tage-Gesamtlimit: ' + p7 + '% genutzt' + (cx.sevenDay?.resetLabel ? ' · Zurücksetzung am ' + cx.sevenDay.resetLabel : '');
        m7.append(sub7);
        meters.append(m7);

        // Optional credits meter
        if (cx.credits && (cx.credits.hasCredits || (cx.credits.balance && cx.credits.balance !== '0'))) {
          const mCred = el('div', 'quota-meter');
          const lblCred = el('div', 'quota-meter-label');
          lblCred.append(el('span', '', 'Credits'), el('span', 'quota-val level-low', cx.credits.balance));
          mCred.append(lblCred);
          const subCred = el('div', 'quota-sub', 'Zusatzguthaben verfügbar');
          mCred.append(subCred);
          meters.append(mCred);
        }

        card.append(meters);
      }

      quotaStrip.append(card);
    }
  }

  function updateSearchUI() {
    searchClear.style.display = currentSearch ? 'inline-block' : 'none';
    if (searchBoxWrap) {
      searchBoxWrap.classList.toggle('has-query', Boolean(currentSearch));
    }
  }

  function setSearch(query) {
    currentSearch = query || '';
    if (searchInput.value !== currentSearch) {
      searchInput.value = currentSearch;
    }
    updateSearchUI();
    applySearchAndRender();
  }

  searchInput.addEventListener('input', () => {
    currentSearch = searchInput.value;
    updateSearchUI();
    applySearchAndRender();
  });

  searchInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (searchInput.value) {
        setSearch('');
      } else {
        searchInput.blur();
      }
      ev.stopPropagation();
    }
  });

  searchClear.addEventListener('click', () => {
    setSearch('');
    searchInput.focus();
  });

  window.addEventListener('keydown', (ev) => {
    const isCtrlF = (ev.ctrlKey || ev.metaKey) && (ev.key === 'f' || ev.key === 'F');
    const isSlash = ev.key === '/' && document.activeElement !== searchInput && document.activeElement.tagName !== 'INPUT';
    if ((isCtrlF || isSlash) && currentViewMode === 'board') {
      ev.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&');
  }

  function highlightText(text, terms) {
    const escaped = escapeHtml(text);
    if (!terms || terms.length === 0) return escaped;
    const pattern = new RegExp('(' + terms.map(escapeRegex).join('|') + ')', 'gi');
    return escaped.replace(pattern, '<mark class="search-highlight">$1</mark>');
  }

  function formatTokens(n) {
    if (!n || typeof n !== 'number') return '0';
    if (n >= 1000000000) {
      const b = n / 1000000000;
      return (b >= 10 ? b.toFixed(1) : b.toFixed(2)) + ' Mrd.';
    }
    if (n >= 1000000) {
      const m = n / 1000000;
      return (m >= 100 ? Math.round(m) : (m % 1 === 0 ? m.toFixed(0) : m.toFixed(1))) + 'M';
    }
    if (n >= 1000) {
      const k = n / 1000;
      return (k >= 100 ? Math.round(k) : (k % 1 === 0 ? k.toFixed(0) : k.toFixed(1))) + 'k';
    }
    return String(n);
  }

  function formatCurrency(val) {
    if (typeof val !== 'number' || isNaN(val) || val <= 0) return '$0.00';
    if (val < 0.01) return '$' + val.toFixed(3);
    return '$' + val.toFixed(2);
  }

  function friendlyModel(m) {
    if (!m) return '';
    const lower = m.toLowerCase();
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
    if (lower.includes('gemini-2.5-pro') || lower.includes('gemini-2-5-pro')) return 'Gemini 2.5 Pro';
    if (lower.includes('gemini-2.5-flash') || lower.includes('gemini-2-5-flash')) return 'Gemini 2.5 Flash';
    if (lower.includes('gemini-2.0-pro') || lower.includes('gemini-2-pro')) return 'Gemini 2.0 Pro';
    if (lower.includes('gemini-2.0-flash') || lower.includes('gemini-2-flash')) return 'Gemini 2.0 Flash';
    if (lower.includes('gemini-1.5-pro')) return 'Gemini 1.5 Pro';
    if (lower.includes('gemini-1.5-flash')) return 'Gemini 1.5 Flash';
    if (lower.includes('argon')) return 'Gemini 4 Argon';
    if (lower.includes('gpt-4o-mini')) return 'GPT-4o mini';
    if (lower.includes('gpt-4o')) return 'GPT-4o';
    if (lower.includes('o3-mini')) return 'o3-mini';
    if (lower.includes('o1')) return 'o1';
    if (lower.includes('raptor')) return 'Raptor';
    if (lower.includes('copilot')) return 'Copilot';
    if (lower.includes('gemma4:26b') || lower.includes('gemma-4-26b')) return 'Gemma 4 26B';
    if (lower.includes('gemma4') || lower.includes('gemma-4')) return 'Gemma 4';
    if (lower.includes('gemma')) return 'Gemma';
    if (lower.includes('llama-3') || lower.includes('llama3')) return 'Llama 3';
    if (lower.includes('qwen')) return 'Qwen';
    if (lower.includes('deepseek')) return 'DeepSeek';
    if (lower.includes('gemini-ultra')) return 'Gemini Ultra';
    if (lower.includes('gemini')) return 'Gemini';
    return m.replace(/^claude-/, '');
  }

  function matchesSession(s, terms) {
    if (terms.length === 0) return true;
    const modelText = s.tokens && s.tokens.model ? s.tokens.model : '';
    const haystack = [
      s.title,
      s.project || '',
      s.ticket || '',
      s.lastPrompt,
      s.activity,
      s.sessionId,
      s.detail,
      s.cwd,
      modelText,
      s.provider === 'cline' ? 'cline ollama' : (s.provider === 'codex' ? 'codex openai' : (s.provider === 'copilot' ? 'copilot github' : (s.provider === 'antigravity' ? 'antigravity google' : 'claude code anthropic')))
    ].join(' ').toLowerCase();

    return terms.every((term) => haystack.includes(term));
  }

  function applySearchAndRender() {
    const rawTerms = currentSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let totalSessions = 0;
    let totalMatches = 0;

    const filteredColumns = cachedColumns.map((col) => {
      totalSessions += col.sessions.length;
      const matched = col.sessions.filter((s) => matchesSession(s, rawTerms));
      totalMatches += matched.length;
      return {
        ...col,
        rawSessions: col.sessions,
        sessions: matched
      };
    });

    if (rawTerms.length > 0) {
      searchStatus.style.display = 'inline-block';
      if (totalMatches === 0) {
        searchStatus.textContent = '0 Treffer';
        searchStatus.className = 'search-status no-matches';
      } else {
        searchStatus.textContent = totalMatches === 1 ? '1 Treffer' : totalMatches + ' Treffer';
        searchStatus.className = 'search-status';
      }
    } else {
      searchStatus.style.display = 'none';
    }

    render(filteredColumns, rawTerms, totalMatches, totalSessions);
    if (window.__aiOffice) {
      window.__aiOffice.update({ columns: cachedColumns, justCompletedSessionIds: lastJustCompletedIds, jiraEnabled: cachedJiraEnabled, projectPrefixes: cachedProjectPrefixes, officeLocation: cachedOfficeLocation });
    }
  }

  function render(columns, terms, totalMatches, totalSessions) {
    board.replaceChildren();

    if (terms && terms.length > 0 && totalMatches === 0) {
      const emptyBanner = el('div', 'search-empty-banner');
      emptyBanner.append(
        el('div', 'search-empty-title', 'Keine Sessions gefunden'),
        el('div', 'search-empty-text', 'Keine Treffer für „' + currentSearch + '“ in ' + totalSessions + ' Sessions.')
      );
      const resetBtn = el('button', 'filter-btn', 'Suche zurücksetzen');
      resetBtn.addEventListener('click', () => {
        setSearch('');
        searchInput.focus();
      });
      emptyBanner.append(resetBtn);
      board.append(emptyBanner);
      return;
    }

    for (const col of columns) {
      const column = el('section', 'column ' + col.state);
      const heading = el('h2');
      const countLabel = terms && terms.length > 0
        ? col.label + ' (' + col.sessions.length + '/' + col.rawSessions.length + ')'
        : col.label + ' (' + col.sessions.length + ')';
      heading.append(el('span', 'dot'), countLabel);
      if (col.state === 'idle' && col.sessions.length > 10) {
        const markAllBtn = el('button', 'mark-all-btn');
        markAllBtn.innerHTML = '✅ Alles erledigt markieren';
        markAllBtn.title = 'Alle fertigen Sessions als erledigt markieren (erfordert Bestätigung)';
        markAllBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const sessionIds = col.sessions.map((s) => s.sessionId);
          vscode.postMessage({ action: 'markAllDone', sessionIds });
        });
        heading.append(markAllBtn);
      }
      column.append(heading);
      if (col.sessions.length === 0) {
        column.append(el('div', 'empty', terms && terms.length > 0 ? 'keine Treffer' : 'keine'));
      }

      const isExpanded = expandedColumns.has(col.state);
      const limit = isExpanded ? Infinity : (columnCardLimit || 20);
      const visibleSessions = col.sessions.slice(0, limit);
      const remainingCount = col.sessions.length - visibleSessions.length;

      for (const s of visibleSessions) {
        const isJustCompleted = highlightedSessions.has(s.sessionId);
        const card = el('div', 'card' + (s.rateLimit ? ' rate-limited' : '') + (isJustCompleted ? ' just-completed' : ''));
        card.setAttribute('data-session-id', s.sessionId);
        card.title = 'Chat öffnen' + (s.lastPrompt ? '\\n\\nLetzter Prompt:\\n' + s.lastPrompt : '');
        const cardHeader = el('div', 'card-header');
        const titleDiv = el('div', 'title');
        if (terms && terms.length > 0) {
          titleDiv.innerHTML = highlightText(s.title, terms);
        } else {
          titleDiv.textContent = s.title;
        }
        if (s.lastPrompt) {
          titleDiv.title = 'Letzter Prompt:\\n' + s.lastPrompt;
        }
        cardHeader.append(titleDiv);
        const badges = el('div', 'header-badges');
        if (s.rateLimit) {
          const isPastReset = s.rateLimit.resetsAt && Date.now() >= s.rateLimit.resetsAt;
          const badge = el('span', 'rate-limit-badge', isPastReset ? '⚠️ Limit vorbei' : '⏳ Limit erreicht');
          if (s.rateLimit.humanText) badge.title = s.rateLimit.humanText;
          badges.append(badge);
        }
        const pinBtn = el('button', 'pin-btn' + (s.isBookmarked ? ' active' : ''));
        pinBtn.title = s.isBookmarked ? 'Nicht mehr merken' : 'Session merken';
        pinBtn.innerHTML = ICONS.pin;
        pinBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          vscode.postMessage({ action: 'toggleBookmark', sessionId: s.sessionId });
        });
        badges.append(pinBtn);
        const icon = el('span', 'provider-icon ' + (s.provider || 'claude'));
        icon.title = s.provider === 'cline' ? 'Cline' : (s.provider === 'codex' ? 'OpenAI Codex' : (s.provider === 'copilot' ? 'GitHub Copilot' : (s.provider === 'antigravity' ? 'Google Antigravity' : 'Claude Code')));
        icon.innerHTML = ICONS[s.provider] || ICONS.claude;
        badges.append(icon);
        cardHeader.append(badges);
        card.append(cardHeader);
        if (s.project || s.detail || s.ticket) {
          const metaDiv = el('div', 'card-meta');
          if (s.project) {
            const isUnassigned = s.project === 'Nicht zugewiesen';
            const pBadge = el('span', 'project-badge' + (isUnassigned ? ' unassigned' : ''));
            pBadge.innerHTML = '📁 ' + escapeHtml(projLabel(s.project));
            pBadge.title = isUnassigned
              ? 'Session noch keinem Projekt zugewiesen (Klicken zum Zuweisen)'
              : 'Projekt manuell zuweisen oder ändern (aktuell: ' + s.project + ')';
            pBadge.addEventListener('click', (ev) => {
              ev.stopPropagation();
              vscode.postMessage({ action: 'assignProject', sessionId: s.sessionId });
            });
            metaDiv.append(pBadge);
          }
          if (cachedJiraEnabled) {
            if (s.ticket) {
              const jBadge = el('span', 'card-jira-pill');
              jBadge.innerHTML = ICONS.jira + ' ' + escapeHtml(s.ticket);
              jBadge.title = 'JIRA: ' + s.ticket + ' im Browser öffnen';
              jBadge.addEventListener('click', (ev) => {
                ev.stopPropagation();
                vscode.postMessage({ action: 'openJira', sessionId: s.sessionId });
              });
              metaDiv.append(jBadge);

              const jRemoveBtn = el('button', 'project-edit-btn');
              jRemoveBtn.title = 'JIRA-Ticket ' + s.ticket + ' entfernen (löschen)';
              jRemoveBtn.innerHTML = '🗑️';
              jRemoveBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                vscode.postMessage({ action: 'removeTicket', sessionId: s.sessionId });
              });
              metaDiv.append(jRemoveBtn);
            } else {
              const jAddBtn = el('button', 'card-jira-add-btn');
              jAddBtn.title = 'JIRA-Ticket zuweisen...';
              jAddBtn.innerHTML = ICONS.jira + ' + JIRA';
              jAddBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                vscode.postMessage({ action: 'assignTicket', sessionId: s.sessionId });
              });
              metaDiv.append(jAddBtn);
            }
          }
          const detailText = formatSessionDetail(s);
          if (detailText) {
            const detailSpan = el('span', 'detail', detailText);
            detailSpan.dataset.sessionId = s.sessionId;
            metaDiv.append(detailSpan);
          }
          if (typeof s.totalCostUSD === 'number' && (!s.tokens || typeof s.tokens.context !== 'number')) {
            const costBadge = el('span', 'token-cost-badge standalone', formatCurrency(s.totalCostUSD));
            costBadge.title = 'Reale Kosten: $' + s.totalCostUSD.toFixed(4) + ' (aus Claude-Transkript)';
            metaDiv.append(costBadge);
          }
          if ((typeof s.totalLinesAdded === 'number' || typeof s.totalLinesRemoved === 'number') && (!s.tokens || typeof s.tokens.context !== 'number')) {
            const added = s.totalLinesAdded || 0;
            const removed = s.totalLinesRemoved || 0;
            const diffBadge = el('span', 'token-diff-badge standalone');
            diffBadge.title = 'Diff: +' + added + ' / -' + removed + ' Zeilen (aus Claude-Transkript)';
            diffBadge.innerHTML = '<span class="added">+' + added + '</span> <span class="removed">-' + removed + '</span>';
            metaDiv.append(diffBadge);
          }
          card.append(metaDiv);
        }
        if (s.tokens && typeof s.tokens.context === 'number') {
          const t = s.tokens;
          const tokInfo = resolveTokenLevel(t, s.provider, quotaWarningThreshold, quotaErrorThreshold);
          const pct = tokInfo.pct;
          const level = tokInfo.level;

          const cacheRead = t.cacheReadTokens || 0;
          const cacheCreation = t.cacheCreationTokens || 0;
          const input = t.inputTokens || 0;
          const totalInput = input + cacheRead + cacheCreation;
          const isCacheSupported = s.provider !== 'copilot' && (typeof t.cacheHitRate === 'number' || (t.cacheReadTokens !== undefined && totalInput > 0));
          const hitRate = typeof t.cacheHitRate === 'number'
            ? t.cacheHitRate
            : (isCacheSupported && totalInput > 0 ? Math.round((cacheRead / totalInput) * 100) : null);

          const tokenBar = el('div', 'token-bar');
          const tooltipParts = [
            'Kontextfenster: ' + formatTokens(t.context) + ' / ' + formatTokens(t.maxContext) + ' (' + pct + '% belegt)'
          ];
          if (tokInfo.compactLimit) {
            tooltipParts.push('Autocompact-Limit: ~' + formatTokens(tokInfo.compactLimit) + ' (' + tokInfo.compactPct + '% erreicht)');
          }
          if (t.model) tooltipParts.push('Modell: ' + friendlyModel(t.model));
          if (typeof s.totalCostUSD === 'number') {
            tooltipParts.push('Reale Kosten: ' + formatCurrency(s.totalCostUSD) + ' (aus Claude-Transkript)');
          }
          if (typeof s.totalLinesAdded === 'number' || typeof s.totalLinesRemoved === 'number') {
            tooltipParts.push('Diff: +' + (s.totalLinesAdded || 0) + ' / -' + (s.totalLinesRemoved || 0) + ' Zeilen (aus Claude-Transkript)');
          }
          if (t.cacheReadTokens || t.cacheCreationTokens || t.inputTokens) {
            tooltipParts.push('Input: ' + formatTokens(cacheRead) + ' Cache-Read, ' + formatTokens(cacheCreation) + ' Cache-Create, ' + formatTokens(input) + ' Neu');
          }
          if (hitRate !== null) {
            tooltipParts.push('Cache-Effizienz: ' + hitRate + '% (' + formatTokens(cacheRead) + ' von ' + formatTokens(totalInput) + ' Input-Tokens)');
          }
          if (t.outputTokens) {
            tooltipParts.push('Output: ' + formatTokens(t.outputTokens) + ' Tokens');
          }
          tokenBar.title = tooltipParts.join('\\n');

          const track = el('div', 'token-track');
          const fill = el('div', 'token-fill level-' + level);
          fill.style.width = pct + '%';
          track.append(fill);
          if (tokInfo.compactLimit && t.maxContext > tokInfo.compactLimit) {
            const marker = el('div', 'token-compact-marker');
            marker.style.left = Math.min(100, Math.round((tokInfo.compactLimit / t.maxContext) * 1000) / 10) + '%';
            track.append(marker);
          }
          tokenBar.append(track);

          const meta = el('div', 'token-meta');
          const stats = el('div', 'token-stats');
          stats.append(el('span', 'token-pct level-' + level, pct + '%'));
          stats.append(el('span', 'token-counts', '· ' + formatTokens(t.context) + '/' + formatTokens(t.maxContext)));
          meta.append(stats);

          const badges = el('div', 'token-badges');
          if (hitRate !== null) {
            const cacheBadge = el('span', 'token-cache-badge' + (hitRate >= 70 ? ' high' : ''), hitRate + '% Cache');
            cacheBadge.title = 'Cache-Effizienz (Hit-Rate): ' + hitRate + '% (' + formatTokens(cacheRead) + ' Cache-Read von ' + formatTokens(totalInput) + ' Input-Tokens)';
            badges.append(cacheBadge);
          }
          if (t.model) {
            badges.append(el('span', 'token-model-badge', friendlyModel(t.model)));
          }
          if (typeof s.totalCostUSD === 'number') {
            const costBadge = el('span', 'token-cost-badge', formatCurrency(s.totalCostUSD));
            costBadge.title = 'Reale Kosten: $' + s.totalCostUSD.toFixed(4) + ' (aus Claude-Transkript)';
            badges.append(costBadge);
          }
          if (typeof s.totalLinesAdded === 'number' || typeof s.totalLinesRemoved === 'number') {
            const added = s.totalLinesAdded || 0;
            const removed = s.totalLinesRemoved || 0;
            const diffBadge = el('span', 'token-diff-badge');
            diffBadge.title = 'Diff: +' + added + ' / -' + removed + ' Zeilen (aus Claude-Transkript)';
            diffBadge.innerHTML = '<span class="added">+' + added + '</span> <span class="removed">-' + removed + '</span>';
            badges.append(diffBadge);
          }
          meta.append(badges);
          tokenBar.append(meta);
          card.append(tokenBar);
        }
        if (s.activity && (col.state === 'busy' || s.displayState === 'busy' || s.state === 'busy')) {
          const actDiv = el('div', 'activity');
          actDiv.title = 'Aktuelle Aktivität: ' + s.activity;
          actDiv.append(el('span', 'activity-pulse'), el('span', 'activity-text', s.activity));
          card.append(actDiv);
        }
        const promptMatched = terms && terms.length > 0 && terms.some((t) => s.lastPrompt && s.lastPrompt.toLowerCase().includes(t));
        if (s.lastPrompt && (cachedShowLastPrompt || promptMatched)) {
          const promptDiv = el('div', 'prompt');
          if (terms && terms.length > 0) {
            promptDiv.innerHTML = highlightText(s.lastPrompt, terms);
          } else {
            promptDiv.textContent = s.lastPrompt;
          }
          card.append(promptDiv);
        }
        const actions = el('div', 'actions');

        const viewBtn = el('button', '');
        viewBtn.innerHTML = '👁️ Details';
        viewBtn.title = 'Transkript & Verlauf im Read-Only Viewer ansehen';
        viewBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          vscode.postMessage({ action: 'viewTranscript', sessionId: s.sessionId, provider: s.provider });
        });
        actions.append(viewBtn);

        const toggle = el('button', '');
        if (col.state === 'done') {
          toggle.innerHTML = '↩️ Wieder aktiv';
        } else {
          toggle.innerHTML = '✅ Erledigt';
        }
        toggle.addEventListener('click', (ev) => {
          ev.stopPropagation();
          vscode.postMessage({ action: col.state === 'done' ? 'unmarkDone' : 'markDone', sessionId: s.sessionId });
        });
        actions.append(toggle);
        card.append(actions);
        card.addEventListener('click', () => vscode.postMessage({ action: 'open', sessionId: s.sessionId, provider: s.provider }));
        column.append(card);
        if (isJustCompleted) {
          requestAnimationFrame(() => {
            try {
              card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            } catch {}
          });
        }
      }

      if (remainingCount > 0) {
        const loadMoreWrap = el('div', 'load-more-wrap');
        const loadMoreBtn = el('button', 'load-more-btn', 'Alle restlichen ' + remainingCount + ' Sessions laden');
        loadMoreBtn.title = 'Alle ' + remainingCount + ' weiteren Sessions in „' + col.label + '“ sofort laden';
        loadMoreBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          expandedColumns.add(col.state);
          applySearchAndRender();
        });
        loadMoreWrap.append(loadMoreBtn);
        column.append(loadMoreWrap);
      }

      board.append(column);
    }
  }

  // Mode Switcher Logic
  function setViewMode(mode) {
    if (mode === 'jenkins' && !jenkinsEnabled) return;
    if (mode === 'releases' && !releasesEnabled) return;
    if (mode === 'myIssues' && !myIssuesEnabled) return;
    if (mode === 'tasks' && !tasksEnabled) return;
    if (mode === 'audits' && !auditsEnabled) return;
    if (mode === 'logs' && !logsEnabled) return;
    const validModes = ['office', 'analyse', 'history', 'settings'];
    if (jenkinsEnabled) validModes.push('jenkins');
    if (releasesEnabled) validModes.push('releases');
    if (myIssuesEnabled) validModes.push('myIssues');
    if (tasksEnabled) validModes.push('tasks');
    if (auditsEnabled) validModes.push('audits');
    if (logsEnabled) validModes.push('logs');
    if (currentViewMode && currentViewMode !== 'settings' && mode === 'settings') {
      lastNonSettingsViewMode = currentViewMode;
    }
    currentViewMode = validModes.includes(mode) ? mode : 'board';
    btnModeBoard.classList.toggle('active', currentViewMode === 'board' || currentViewMode === 'office' || currentViewMode === 'analyse' || currentViewMode === 'history');
    if (btnModeAnalyse) btnModeAnalyse.classList.toggle('active', currentViewMode === 'analyse');
    if (btnModeHistory) btnModeHistory.classList.toggle('active', currentViewMode === 'history');
    if (sessionSubnavBtns) {
      sessionSubnavBtns.forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-submode') === currentViewMode);
      });
    }
    btnModeJenkins.classList.toggle('active', currentViewMode === 'jenkins');
    if (btnModeReleases) btnModeReleases.classList.toggle('active', currentViewMode === 'releases');
    if (btnModeMyIssues) btnModeMyIssues.classList.toggle('active', currentViewMode === 'myIssues');
    if (btnModeTasks) btnModeTasks.classList.toggle('active', currentViewMode === 'tasks');
    if (btnModeAudits) btnModeAudits.classList.toggle('active', currentViewMode === 'audits');
    if (btnModeLogs) btnModeLogs.classList.toggle('active', currentViewMode === 'logs');
    if (btnSettings) {
      btnSettings.classList.toggle('active', currentViewMode === 'settings');
      if (currentViewMode === 'settings') {
        btnSettings.title = 'Einstellungen schließen (zurück)';
      } else if (currentViewMode === 'tasks') {
        btnSettings.title = 'Tasks-Einstellungen öffnen (⚙️)';
      } else if (currentViewMode === 'audits') {
        btnSettings.title = 'Audits-Einstellungen öffnen (⚙️)';
      } else if (currentViewMode === 'logs') {
        btnSettings.title = 'Logs-Einstellungen öffnen (⚙️)';
      } else if (currentViewMode === 'jenkins') {
        btnSettings.title = 'Deploy-Einstellungen (Jenkins) öffnen (⚙️)';
      } else if (currentViewMode === 'releases') {
        btnSettings.title = 'Releases-Einstellungen (JIRA) öffnen (⚙️)';
      } else if (currentViewMode === 'myIssues') {
        btnSettings.title = 'Einstellungen für Vorgänge (JIRA) öffnen (⚙️)';
      } else {
        btnSettings.title = 'AI Sessions Einstellungen öffnen (⚙️)';
      }
    }
    boardEl.style.display = currentViewMode === 'board' ? 'grid' : 'none';
    if (officeEl) officeEl.style.display = currentViewMode === 'office' ? 'flex' : 'none';
    boardControlsWrap.style.display = (currentViewMode === 'board' || currentViewMode === 'office') ? 'flex' : 'none';
    if (boardSearchRow) boardSearchRow.style.display = currentViewMode === 'board' ? 'flex' : 'none';
    updateProjectChipsUI(currentProjectFilterState, cachedCounts);
    updateQuotaUI(cachedQuota, currentProviderFilter);
    if (window.__aiOffice) window.__aiOffice.setActive(currentViewMode === 'office');
    analyseEl.style.display = currentViewMode === 'analyse' ? 'flex' : 'none';
    historyEl.style.display = currentViewMode === 'history' ? 'flex' : 'none';
    jenkinsEl.style.display = currentViewMode === 'jenkins' ? 'flex' : 'none';
    if (releasesEl) releasesEl.style.display = currentViewMode === 'releases' ? 'flex' : 'none';
    if (myIssuesEl) myIssuesEl.style.display = currentViewMode === 'myIssues' ? 'flex' : 'none';
    if (tasksEl) tasksEl.style.display = currentViewMode === 'tasks' ? 'flex' : 'none';
    if (auditsEl) auditsEl.style.display = currentViewMode === 'audits' ? 'flex' : 'none';
    if (logsEl) logsEl.style.display = currentViewMode === 'logs' ? 'flex' : 'none';
    if (settingsViewEl) settingsViewEl.style.display = currentViewMode === 'settings' ? 'flex' : 'none';
    vscode.postMessage({ action: 'setViewMode', mode: currentViewMode });
    if (currentViewMode === 'settings') {
      if (!settingsSnapshot) {
        vscode.postMessage({ action: 'requestSettings', category: activeSettingsCategory });
      } else {
        renderSettingsView();
      }
    } else if (currentViewMode === 'analyse') {
      if (!cachedAnalytics) {
        vscode.postMessage({ action: 'requestAnalytics' });
      }
      renderAnalyseView();
    } else if (currentViewMode === 'history') {
      if (!cachedHistory) {
        vscode.postMessage({ action: 'requestHistory' });
      }
      renderHistoryView();
    } else if (currentViewMode === 'jenkins') {
      if (!cachedJenkins && !jenkinsLoading) {
        requestJenkins();
      }
      renderJenkinsView();
    } else if (currentViewMode === 'releases') {
      if (!cachedReleases && !releasesLoading) {
        requestReleases();
      }
      renderReleasesView();
    } else if (currentViewMode === 'myIssues') {
      renderMyIssuesView();
    } else if (currentViewMode === 'tasks') {
      if (!cachedTasks || cachedTasks.length === 0) {
        vscode.postMessage({ action: 'requestTasks' });
      }
      renderTasksView();
    } else if (currentViewMode === 'audits') {
      if (cachedAudits === null) {
        auditsLoading = true;
        vscode.postMessage({ action: 'requestAudits' });
      }
      renderAuditsView();
    } else if (currentViewMode === 'logs') {
      if (!cachedLogsTasks || cachedLogsTasks.length === 0) {
        vscode.postMessage({ action: 'requestLogs', logName: activeLogName });
      }
      renderLogsView();
    }
  }

  btnModeBoard.addEventListener('click', () => setViewMode('board'));
  if (btnModeAnalyse) btnModeAnalyse.addEventListener('click', () => setViewMode('analyse'));
  if (btnModeHistory) btnModeHistory.addEventListener('click', () => setViewMode('history'));
  btnModeJenkins.addEventListener('click', () => {
    if (jenkinsEnabled) setViewMode('jenkins');
  });
  if (btnModeReleases) {
    btnModeReleases.addEventListener('click', () => {
      if (releasesEnabled) setViewMode('releases');
    });
  }
  if (btnModeMyIssues) {
    btnModeMyIssues.addEventListener('click', () => {
      if (myIssuesEnabled) setViewMode('myIssues');
    });
  }
  if (btnModeTasks) {
    btnModeTasks.addEventListener('click', () => {
      if (tasksEnabled) setViewMode('tasks');
    });
  }
  if (btnModeAudits) {
    btnModeAudits.addEventListener('click', () => {
      if (auditsEnabled) setViewMode('audits');
    });
  }
  if (btnModeLogs) {
    btnModeLogs.addEventListener('click', () => {
      if (logsEnabled) setViewMode('logs');
    });
  }

  // Jenkins Deploy-Jobs
  const JENKINS_STATUS = {
    success: { icon: '🟢', label: 'Erfolgreich' },
    failed: { icon: '🔴', label: 'Fehlgeschlagen' },
    unstable: { icon: '🟡', label: 'Instabil' },
    aborted: { icon: '⚪', label: 'Abgebrochen' },
    disabled: { icon: '⚫', label: 'Deaktiviert' },
    notbuilt: { icon: '⚪', label: 'Noch nie gebaut' },
    unknown: { icon: '⚪', label: 'Unbekannt' }
  };
  const jenkinsLoaderEl = document.getElementById('jenkins-loader');
  const jenkinsMessageEl = document.getElementById('jenkins-message');
  const jenkinsContentEl = document.getElementById('jenkins-content');
  const jenkinsTableBody = document.getElementById('jenkins-table-body');
  const jenkinsCountBadge = document.getElementById('jenkins-count-badge');
  const jenkinsFetchedAtEl = document.getElementById('jenkins-fetched-at');
  const jenkinsSearchInput = document.getElementById('jenkins-search-input');
  const jenkinsSearchClear = document.getElementById('jenkins-search-clear');
  const jenkinsRefreshBtn = document.getElementById('jenkins-refresh');
  const jenkinsFilterBtns = document.querySelectorAll('[data-jfilter]');
  const jenkinsGroupBtns = document.querySelectorAll('[data-jgroup]');
  const jenkinsColScope = document.getElementById('jenkins-col-scope');
  const jenkinsExpanded = new Set();
  const jenkinsFavorites = new Set();
  let jenkinsOthersCollapsed = false;
  let jenkinsGrouping = 'pipelines';
  const JENKINS_STATUS_PRIORITY = ['failed', 'unstable', 'aborted', 'success', 'notbuilt', 'disabled', 'unknown'];

  function requestJenkins() {
    vscode.postMessage({ action: 'requestJenkins' });
  }

  function jenkinsPipelineKey(p) {
    return p.source + ':' + p.name;
  }

  // Invalid regex in the setting falls back to a plain substring match.
  function jenkinsDeployMatcher() {
    const pattern = cachedJenkins && cachedJenkins.jobFilter;
    if (!pattern) return null;
    try {
      const re = new RegExp(pattern, 'i');
      return (name) => re.test(name);
    } catch {
      const needle = pattern.toLowerCase();
      return (name) => name.toLowerCase().includes(needle);
    }
  }

  function getVisibleJenkinsJobs() {
    const jobs = (cachedJenkins && cachedJenkins.jobs) || [];
    const matcher = jenkinsOnlyDeploy ? jenkinsDeployMatcher() : null;
    const terms = jenkinsSearch.toLowerCase().split(' ').filter(Boolean);
    return jobs
      .filter((j) => {
        if (matcher && !matcher(j.fullName)) return false;
        if (terms.length === 0) return true;
        const hay = (j.fullName + ' ' + j.description).toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  function jenkinsSearchTerms() {
    return jenkinsSearch.toLowerCase().split(' ').filter(Boolean);
  }

  // Pipeline is kept if its name or any of its jobs matches the deploy filter / search.
  function getVisibleJenkinsPipelines(applyDeployFilter = true) {
    const byUrl = new Map(((cachedJenkins && cachedJenkins.jobs) || []).map((j) => [j.url, j]));
    const matcher = applyDeployFilter && jenkinsOnlyDeploy ? jenkinsDeployMatcher() : null;
    const terms = jenkinsSearchTerms();
    return ((cachedJenkins && cachedJenkins.pipelines) || [])
      .map((p) => Object.assign({}, p, { jobs: p.jobUrls.map((u) => byUrl.get(u)).filter(Boolean) }))
      .filter((p) => {
        if (matcher && !matcher(p.name) && !p.jobs.some((j) => matcher(j.fullName))) return false;
        if (terms.length === 0) return true;
        const hay = (p.name + ' ' + p.description + ' ' + p.jobs.map((j) => j.fullName).join(' ')).toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
  }

  function jenkinsDurationCell(j) {
    const td = el('td', 'text-right', '–');
    const lb = j.lastBuild;
    if (lb && lb.building) {
      td.classList.add('jenkins-live-duration');
      td.setAttribute('data-start', String(lb.timestamp));
      td.textContent = formatAuditLiveDuration(Date.now() - lb.timestamp);
      td.title = 'Läuft seit ' + formatHistoryTime(lb.timestamp);
    } else if (lb && !j.running) {
      td.textContent = formatAuditLiveDuration(lb.duration);
    }
    return td;
  }

  function jenkinsStatusCell(status, running, queued) {
    const st = JENKINS_STATUS[status] || JENKINS_STATUS.unknown;
    const td = el('td', 'text-center');
    const icon = (running ? '🔄' : '') + (queued ? '⏳' : '');
    const span = el('span', 'jenkins-status' + (running ? ' running' : ''), icon || st.icon);
    const state = [running ? 'Läuft gerade' : '', queued ? 'In Warteschlange' : ''].filter(Boolean).join(' · ');
    span.title = state ? state + ' (zuletzt: ' + st.label + ')' : st.label;
    td.append(span);
    return td;
  }

  function jenkinsLastBuildCell(lastBuild) {
    const td = el('td', '', '–');
    if (lastBuild) {
      td.textContent = '#' + lastBuild.number + ' · ' + formatHistoryTime(lastBuild.timestamp);
      if (lastBuild.result === 'FAILURE') td.classList.add('jenkins-result-failure');
    }
    return td;
  }

  function buildJenkinsJobRow(j, stepNo) {
    const tr = el('tr', stepNo ? 'jenkins-step' : '');

    const tdName = el('td');
    const wrap = el('div', 'col-title-wrap');
    wrap.title = j.fullName;
    wrap.append(el('div', 'col-title-main', (stepNo ? stepNo + '. ' : '') + j.name));
    if (j.description) wrap.append(el('div', 'col-title-sub', j.description));
    tdName.append(wrap);

    const tdFolder = el('td', 'font-mono', j.folder || '–');
    const tdDuration = jenkinsDurationCell(j);
    const tdActions = el('td');
    tdActions.append(jenkinsActionButton('↗ Öffnen', () => vscode.postMessage({ action: 'jenkinsOpenUrl', url: j.url }), 'jenkins-btn-open'));

    tr.append(jenkinsStatusCell(j.status, j.running, j.queued), tdName, tdFolder, jenkinsLastBuildCell(j.lastBuild), tdDuration, tdActions);
    return tr;
  }

  function jenkinsEntryJobs(p) {
    const inSet = new Set(p.jobs.map((j) => j.url));
    return p.jobs.filter((j) => !j.upstream.some((u) => u !== j.url && inSet.has(u)));
  }

  // Shared downstream jobs (e.g. killapps) also run for other pipelines; only builds triggered from inside count.
  function jenkinsOwnJobs(p) {
    const names = new Set(p.jobs.map((j) => j.fullName));
    const entries = new Set(jenkinsEntryJobs(p));
    return p.jobs.filter((j) => {
      const ups = j.lastBuild && j.lastBuild.upstreamProjects;
      return entries.has(j) || !ups || ups.length === 0 || ups.some((u) => names.has(u));
    });
  }

  function jenkinsRunningJobs(p) {
    return jenkinsOwnJobs(p).filter((j) => j.running);
  }

  function jenkinsPipelineRunning(p) {
    return jenkinsRunningJobs(p).length > 0;
  }

  let jenkinsShareSource = null;
  let jenkinsShareCount = new Map();
  function jenkinsSharedJob(url) {
    if (jenkinsShareSource !== cachedJenkins) {
      jenkinsShareSource = cachedJenkins;
      jenkinsShareCount = new Map();
      for (const pl of (cachedJenkins && cachedJenkins.pipelines) || []) {
        for (const u of pl.jobUrls) jenkinsShareCount.set(u, (jenkinsShareCount.get(u) || 0) + 1);
      }
    }
    return (jenkinsShareCount.get(url) || 0) > 1;
  }

  // Without a cause (queue unreadable) shared downstream jobs only count at the pipeline entry.
  function jenkinsQueuedJobs(p) {
    const entries = new Set(jenkinsEntryJobs(p));
    const names = new Set(p.jobs.map((j) => j.fullName));
    return p.jobs.filter((j) => {
      if (!j.queued) return false;
      if (entries.has(j)) return true;
      const ups = j.queueUpstreamProjects;
      if (Array.isArray(ups)) return ups.length === 0 || ups.some((u) => names.has(u));
      return !jenkinsSharedJob(j.url);
    });
  }

  function jenkinsPipelineActive(p) {
    return jenkinsPipelineRunning(p) || jenkinsQueuedJobs(p).length > 0;
  }

  // Status of the latest run: jobs whose last build predates the newest entry-job start were not part of it.
  function jenkinsPipelineStatus(p) {
    const own = jenkinsOwnJobs(p);
    const entries = jenkinsEntryJobs(p);
    const latestStart = (entries.length ? entries : own)
      .reduce((m, j) => (j.lastBuild && j.lastBuild.timestamp > m ? j.lastBuild.timestamp : m), 0);
    let status = 'unknown';
    for (const j of own) {
      if (j.lastBuild && j.lastBuild.timestamp < latestStart) continue;
      if (JENKINS_STATUS_PRIORITY.indexOf(j.status) < JENKINS_STATUS_PRIORITY.indexOf(status)) status = j.status;
    }
    return status;
  }

  // Finished jobs of the latest run. Loaded run details are exact; otherwise a shared job whose last build
  // came from another pipeline counts if it ran after its in-pipeline parent finished successfully.
  function jenkinsRunDoneJobs(p, key, latest, runJobs, ownJobs) {
    const entry = jenkinsRuns.get(key);
    const run = entry && entry.data && entry.data.runs.find((r) => !r.queued && r.number === latest.number);
    if (run) {
      const urls = new Set(entry.data.nodes
        .filter((n) => run.cells[n.id] && run.cells[n.id].build && run.cells[n.id].state !== 'running')
        .map((n) => n.url));
      return p.jobs.filter((j) => urls.has(j.url));
    }
    const own = new Set(ownJobs);
    const done = new Set(runJobs.filter((j) => !j.running));
    for (const j of p.jobs) {
      if (own.has(j) || !j.lastBuild || j.running) continue;
      const parentDone = p.jobs.some((par) => done.has(par) && par.downstream.includes(j.url)
        && (par.lastBuild.result === 'SUCCESS' || par.lastBuild.result === 'UNSTABLE')
        && j.lastBuild.timestamp >= par.lastBuild.timestamp);
      if (parentDone) done.add(j);
    }
    return p.jobs.filter((j) => done.has(j));
  }

  function jenkinsLiveProgress(build) {
    const bar = el('div', 'jp-progress jenkins-live-progress');
    bar.setAttribute('data-start', String(build.timestamp));
    bar.setAttribute('data-estimate', String(build.estimatedDuration));
    const fill = el('span');
    fill.style.width = Math.min(100, (Date.now() - build.timestamp) / build.estimatedDuration * 100) + '%';
    bar.append(fill);
    return bar;
  }

  function jenkinsActiveJobProgress(j) {
    const lb = j.lastBuild;
    const box = el('div', 'jenkins-active-job');
    const line = el('div', 'jenkins-active-line');
    const live = el('span', 'jenkins-live-duration', formatAuditLiveDuration(Date.now() - lb.timestamp));
    live.setAttribute('data-start', String(lb.timestamp));
    line.append(document.createTextNode('▸ ' + j.name + ' #' + lb.number + ' · '), live);
    if (lb.estimatedDuration) line.append(document.createTextNode(' von ~' + formatAuditLiveDuration(lb.estimatedDuration)));
    line.title = j.fullName + ' läuft seit ' + formatHistoryTime(lb.timestamp);
    box.append(line);
    if (lb.estimatedDuration) box.append(jenkinsLiveProgress(lb));
    return box;
  }

  function buildJenkinsPipelineRows(p, autoExpand) {
    const key = jenkinsPipelineKey(p);
    const expanded = autoExpand || jenkinsExpanded.has(key);
    const tr = el('tr', 'history-row' + (expanded ? ' expanded' : ''));
    const status = jenkinsPipelineStatus(p);

    const tdName = el('td');
    const wrap = el('div', 'col-title-wrap');
    wrap.title = p.name;
    const main = el('div', 'col-title-main');
    const isFav = jenkinsFavorites.has(key);
    const star = el('button', 'task-star-btn' + (isFav ? ' is-fav' : ''), isFav ? '★' : '☆');
    star.title = isFav ? 'Favorit entfernen' : 'Als Favorit merken (oben anzeigen)';
    star.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (isFav) jenkinsFavorites.delete(key);
      else jenkinsFavorites.add(key);
      vscode.postMessage({ action: 'jenkinsToggleFavorite', key });
      renderJenkinsView();
    });
    main.append(star, el('span', 'col-title-expand', expanded ? '▼' : '▶'), el('span', '', p.name));
    wrap.append(main);
    for (const j of jenkinsRunningJobs(p)) {
      if (j.lastBuild && j.lastBuild.building) wrap.append(jenkinsActiveJobProgress(j));
    }
    tdName.append(wrap);

    const ownJobs = jenkinsOwnJobs(p);
    const entries = jenkinsEntryJobs(p);
    const latest = (entries.length ? entries : ownJobs)
      .reduce((acc, j) => (j.lastBuild && (!acc || j.lastBuild.timestamp > acc.timestamp) ? j.lastBuild : acc), null);
    const tdLast = el('td', '', latest ? '' : '–');
    if (latest) {
      // Jobs whose last build started with or after the entry build belong to the latest run.
      const runJobs = ownJobs.filter((j) => j.lastBuild && j.lastBuild.timestamp >= latest.timestamp);
      const doneJobs = jenkinsRunDoneJobs(p, key, latest, runJobs, ownJobs);
      const phase = doneJobs.length;
      const runActive = runJobs.some((j) => j.running) || jenkinsQueuedJobs(p).length > 0;
      const end = runActive ? 0 : runJobs.reduce((m, j) => Math.max(m, j.lastBuild.timestamp + (j.lastBuild.duration || 0)), 0);
      const branch = (latest.params || []).find((pr) => /branch/i.test(pr.name) && pr.value);

      const head = el('div', 'jenkins-last-head');
      head.append(el('span', '', '#' + latest.number));
      if (phase) {
        const ph = el('span', 'jenkins-step-no', phase + '/' + p.jobs.length);
        ph.title = phase + ' von ' + p.jobs.length + ' Schritten des letzten Laufs abgeschlossen: ' + doneJobs.map((j) => j.name).join(', ');
        head.append(ph);
      }
      if (branch) {
        const br = el('span', 'jenkins-branch', '⎇ ' + branch.value);
        br.title = branch.name + ': ' + branch.value;
        head.append(br);
      }
      const startText = formatHistoryTime(latest.timestamp);
      let endText = runActive ? 'läuft…' : formatHistoryTime(end);
      if (!runActive && new Date(end).toDateString() === new Date(latest.timestamp).toDateString()) endText = endText.slice(-5);
      const times = el('div', 'jenkins-last-times', startText + ' – ' + endText);
      times.title = 'Start: ' + new Date(latest.timestamp).toLocaleString('de-DE')
        + (runActive ? ' · läuft noch' : ' · Ende: ' + new Date(end).toLocaleString('de-DE'));
      tdLast.append(head, times);
    }

    const tdActions = el('td');
    tdActions.append(jenkinsActionButton('▶ Starten', () => vscode.postMessage({ action: 'jenkinsStartPipeline', key }), 'jenkins-btn-start'));
    if (p.url) {
      tdActions.append(jenkinsActionButton('↗ Öffnen', () => vscode.postMessage({ action: 'jenkinsOpenUrl', url: p.url }), 'jenkins-btn-open'));
    }

    const finished = ownJobs.filter((j) => j.lastBuild && !j.running);
    const totalMs = finished.reduce((sum, j) => sum + (j.lastBuild.duration || 0), 0);
    const tdDuration = el('td', 'text-right', finished.length ? formatAuditLiveDuration(totalMs) : '–');
    tdDuration.title = 'Summe der jeweils letzten Build-Dauer von ' + finished.length + ' von ' + p.jobs.length + ' Jobs';

    const runningJobs = jenkinsRunningJobs(p);
    const queuedJobs = jenkinsQueuedJobs(p);
    const tdStatus = jenkinsStatusCell(status, runningJobs.length > 0, queuedJobs.length > 0);
    tdStatus.firstChild.title += ' – Status des letzten Pipeline-Laufs'
      + (runningJobs.length ? ' · läuft: ' + runningJobs.map((j) => j.name).join(', ') : '')
      + (queuedJobs.length ? ' · wartet: ' + queuedJobs.map((j) => j.name).join(', ') : '');
    const activeSteps = (runningJobs.length ? runningJobs : queuedJobs).map((j) => p.jobs.indexOf(j) + 1);
    if (activeSteps.length) {
      const stepNo = el('span', 'jenkins-step-no', activeSteps.join(',') + '/' + p.jobs.length);
      stepNo.title = 'Aktiver Schritt ' + activeSteps.join(', ') + ' von ' + p.jobs.length;
      tdStatus.append(stepNo);
    }
    tr.append(tdStatus, tdName, tdLast, tdDuration, tdActions);
    tr.addEventListener('click', () => {
      if (jenkinsExpanded.has(key)) {
        jenkinsExpanded.delete(key);
      } else {
        jenkinsExpanded.add(key);
        requestJenkinsRuns(key);
      }
      renderJenkinsView();
    });

    const rows = [tr];
    if (expanded) {
      if (!jenkinsRuns.has(key)) requestJenkinsRuns(key);
      const detail = el('tr', 'jenkins-pipeline-detail');
      const td = el('td');
      td.colSpan = 6;
      td.append(buildJenkinsPipelineGraph(key, jenkinsRuns.get(key)));
      detail.append(td);
      rows.push(detail);
    }
    return rows;
  }

  // Pipeline graph like the Jenkins Build Pipeline view: structure on top, latest runs below.
  let panelVisible = true;
  const JENKINS_RUN_POLL_MS = 10000;
  const jenkinsRuns = new Map();
  const jenkinsRunTimers = new Map();

  function formatSessionDetail(s, now = Date.now()) {
    if (!s) return '';
    const pad2 = (n) => String(n).padStart(2, '0');
    const fmtDt = (ms) => {
      const d = new Date(ms);
      return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    };
    if (s.rateLimit) {
      const isPastReset = s.rateLimit.resetsAt && now >= s.rateLimit.resetsAt;
      if (isPastReset) return '⚠️ Limit vorbei · Bereit zum Fortsetzen';
      if (s.rateLimit.resetsAt) {
        const d = new Date(s.rateLimit.resetsAt);
        if (!isNaN(d.getTime())) {
          const time = pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ' Uhr';
          const sameDay = d.toDateString() === new Date(now).toDateString();
          const days = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
          return '⏳ Limit bis ' + (sameDay ? time : (days[d.getDay()] + ' ' + time));
        }
      }
      return '⏳ Session-Limit erreicht';
    }
    const ms = Number(s.statusUpdatedAt) || 0;
    if (!ms) return s.detail || '';
    const minutes = Math.floor((now - ms) / 60000);
    if (s.state === 'closed' || s.displayState === 'done') {
      if (minutes < 60) return 'zuletzt aktiv vor ' + Math.max(minutes, 1) + ' Min.';
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return 'zuletzt aktiv vor ' + hours + ' Std.';
      return 'zuletzt aktiv am ' + fmtDt(ms);
    }
    const waitingMap = {
      'input needed': 'Eingabe nötig',
      'dialog open': 'Dialog offen',
      'sandbox request': 'Sandbox-Anfrage',
      'permission': 'Freigabe nötig'
    };
    const knownStates = { waiting: true, busy: true, bookmarked: true, idle: true, done: true };
    const parts = [];
    if (s.state === 'waiting' && s.waitingFor) parts.push(waitingMap[s.waitingFor] || s.waitingFor);
    if (s.rawStatus && s.rawStatus !== 'closed' && !knownStates[s.rawStatus] && !String(s.rawStatus).startsWith('CASCADE_RUN_STATUS')) {
      parts.push('Status: ' + s.rawStatus);
    }
    if (minutes < 1) parts.push('gerade eben');
    else if (minutes < 60) parts.push('seit ' + minutes + ' Min.');
    else {
      const hours = Math.floor(minutes / 60);
      parts.push(hours < 24 ? ('seit ' + hours + ' Std.') : ('seit ' + fmtDt(ms)));
    }
    return parts.filter(Boolean).join(' · ');
  }

  function refreshRelativeDetails() {
    if (!autoRefreshEnabled || !panelVisible || document.hidden || !Array.isArray(cachedColumns)) return;
    const byId = new Map();
    for (const col of cachedColumns) {
      for (const s of (col.sessions || [])) byId.set(s.sessionId, s);
    }
    const now = Date.now();
    document.querySelectorAll('.card .detail[data-session-id]').forEach((elNode) => {
      const s = byId.get(elNode.dataset.sessionId);
      if (s) elNode.textContent = formatSessionDetail(s, now);
    });
  }
  setInterval(refreshRelativeDetails, 60000);

  const JP_STATES = {
    success: 'Erfolgreich',
    failed: 'Fehlgeschlagen',
    unstable: 'Instabil',
    aborted: 'Abgebrochen',
    notbuilt: 'Nicht gebaut',
    running: 'Läuft',
    queued: 'In Warteschlange',
    pending: 'Wartet auf Vorgänger',
    manual: 'Wartet auf manuellen Start',
    skipped: 'Nicht ausgeführt (Vorgänger nicht erfolgreich)',
    unknown: 'Nicht ermittelbar (Build zu alt)'
  };
  const JP_RERUN_STATES = new Set(['failed', 'unstable', 'aborted']);

  function requestJenkinsRuns(key) {
    jenkinsRuns.set(key, Object.assign({}, jenkinsRuns.get(key), { loading: true }));
    vscode.postMessage({ action: 'requestJenkinsRuns', key });
  }

  function scheduleJenkinsRuns(key, ms) {
    clearTimeout(jenkinsRunTimers.get(key));
    if (!autoRefreshEnabled || !panelVisible || document.hidden) return;
    jenkinsRunTimers.set(key, setTimeout(() => {
      jenkinsRunTimers.delete(key);
      if (panelVisible && !document.hidden && currentViewMode === 'jenkins' && jenkinsExpanded.has(key)) requestJenkinsRuns(key);
    }, ms));
  }

  function jenkinsRunsActive(data) {
    return data.runs.some((r) => r.cells.some((c) => c.state === 'running' || c.state === 'queued'));
  }

  function jpButton(label, title, onClick) {
    const b = jenkinsActionButton(label, onClick);
    b.title = title;
    return b;
  }

  const JP_SVG_ATTRS = 'viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
  const JP_ICONS = {
    open: '<svg ' + JP_SVG_ATTRS + '><path d="M9 2.5h4.5V7"/><path d="M13.5 2.5 7.5 8.5"/><path d="M12 9.5V13a.5.5 0 0 1-.5.5h-8A.5.5 0 0 1 3 13V5a.5.5 0 0 1 .5-.5H7"/></svg>',
    console: '<svg ' + JP_SVG_ATTRS + '><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M4.5 6l2 2-2 2"/><path d="M8.5 10.25h3"/></svg>',
    rerun: '<svg ' + JP_SVG_ATTRS + '><path d="M5 3.5v9l7.5-4.5z"/></svg>'
  };

  function jpIconButton(icon, title, onClick) {
    const b = el('button', 'jp-icon-btn');
    b.innerHTML = JP_ICONS[icon];
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onClick();
    });
    return b;
  }

  // Transposed view: one row per job (nodes come in tree order, depth = node.col), one column per run.
  function jpGrid(data) {
    const grid = el('div', 'jp-grid');
    grid.style.gridTemplateColumns = 'minmax(170px, 260px) repeat(' + Math.max(1, data.runs.length) + ', minmax(0, 1fr))';
    return grid;
  }

  function jpDefinitionBox(node) {
    const st = JENKINS_STATUS[node.status] || JENKINS_STATUS.unknown;
    const box = el('div', 'jp-box jp-def');
    if (node.col > 0) {
      box.style.marginLeft = (node.col * 14) + 'px';
      box.classList.add('jp-child');
    }
    const title = el('div', 'jp-box-title jp-link', node.name);
    title.title = node.fullName + ' – in Jenkins öffnen';
    title.addEventListener('click', () => vscode.postMessage({ action: 'jenkinsOpenUrl', url: node.url }));
    box.append(title);
    const last = el('div', 'jp-line', (node.running ? '🔄' : st.icon) + ' ' + st.label + (node.lastBuildNumber ? ' · #' + node.lastBuildNumber : ''));
    box.append(last);
    if (node.description) {
      const desc = el('div', 'jp-line jp-muted', node.description);
      desc.title = node.description;
      box.append(desc);
    }
    return box;
  }

  function jpRunBox(key, data, run, node) {
    const cell = run.cells[node.id];
    const b = cell.build;
    const box = el('div', 'jp-box jp-' + cell.state);
    box.title = node.fullName + ' – ' + (JP_STATES[cell.state] || cell.state);
    if (b) {
      const title = el('div', 'jp-box-title', '#' + b.number);
      box.append(title);
    }
    const actions = el('div', 'jp-actions');
    if (b) {
      box.append(el('div', 'jp-line', '🕒 ' + formatHistoryTime(b.timestamp)));
      const dur = el('div', 'jp-line');
      if (b.building) {
        const live = el('span', 'jenkins-live-duration', formatAuditLiveDuration(Date.now() - b.timestamp));
        live.setAttribute('data-start', String(b.timestamp));
        dur.append(document.createTextNode('⏱ '), live);
        if (b.estimatedDuration) dur.append(document.createTextNode(' von ~' + formatAuditLiveDuration(b.estimatedDuration)));
      } else {
        dur.textContent = '⏱ ' + formatAuditLiveDuration(b.duration);
      }
      box.append(dur);
      if (b.building && b.estimatedDuration) box.append(jenkinsLiveProgress(b));
      if (b.user) box.append(el('div', 'jp-line', '👤 ' + b.user));
      if (b.url) {
        actions.append(jpIconButton('open', 'Build in Jenkins öffnen', () => vscode.postMessage({ action: 'jenkinsOpenUrl', url: b.url })));
        actions.append(jpIconButton('console', 'Konsolenausgabe öffnen', () => vscode.postMessage({ action: 'jenkinsOpenUrl', url: b.url + 'console' })));
      }
      if (!b.building && data.manualTrigger && JP_RERUN_STATES.has(cell.state)) {
        actions.append(jpIconButton('rerun', node.fullName + ' #' + b.number + ' erneut starten (gleiche Parameter, selber Pipeline-Lauf)', () => vscode.postMessage({
          action: 'jenkinsRerunStep',
          key,
          jobUrl: node.url,
          buildNumber: b.number
        })));
      }
    } else {
      const manualLabel = data.manualTrigger ? JP_STATES.manual : 'Nicht ausgelöst';
      box.append(el('div', 'jp-line jp-muted', cell.state === 'manual' ? manualLabel : (JP_STATES[cell.state] || 'N/A')));
      if (cell.state === 'manual' && data.manualTrigger) {
        const parentNode = data.nodes[node.parent];
        const parentBuild = run.cells[node.parent].build;
        actions.append(jpButton('▷ Auslösen', node.fullName + ' nach ' + parentNode.fullName + ' #' + parentBuild.number + ' manuell starten', () => vscode.postMessage({
          action: 'jenkinsTriggerStep',
          key,
          jobUrl: node.url,
          parentUrl: parentNode.url,
          parentNumber: parentBuild.number
        })));
      }
    }
    if (actions.childNodes.length) box.append(actions);
    return box;
  }

  function jpRunLabel(run) {
    const label = el('div', 'jp-run-label');
    if (run.queued) {
      label.append(el('div', 'jp-box-title', 'Neuer Lauf'), el('div', 'jp-line jp-muted', 'In Warteschlange'));
      return label;
    }
    const title = el('div', 'jp-box-title' + (run.url ? ' jp-link' : ''), 'Pipeline #' + run.number);
    if (run.url) {
      title.title = 'Start-Build in Jenkins öffnen';
      title.addEventListener('click', () => vscode.postMessage({ action: 'jenkinsOpenUrl', url: run.url }));
    }
    label.append(title, el('div', 'jp-line', formatHistoryTime(run.timestamp)));
    for (const p of run.params) {
      const line = el('div', 'jp-line jp-muted', p.name + ': ' + p.value);
      line.title = p.name + ': ' + p.value;
      label.append(line);
    }
    return label;
  }

  function buildJenkinsPipelineGraph(key, entry) {
    const wrap = el('div', 'jp-wrap');
    const toolbar = el('div', 'jp-toolbar');
    const data = entry && entry.data;
    let hint = 'Lade Pipeline-Läufe…';
    if (data) hint = 'Letzte ' + data.runs.filter((r) => !r.queued).length + ' Läufe · Stand: ' + formatHistoryTime(data.fetchedAt) + (entry.loading ? ' · aktualisiere…' : '');
    else if (entry && entry.error && !entry.loading) hint = '';
    toolbar.append(el('div', 'jp-hint', hint));
    toolbar.append(jpButton('⟳', 'Läufe neu laden', () => {
      requestJenkinsRuns(key);
      renderJenkinsView();
    }));
    wrap.append(toolbar);
    if (entry && entry.error && !entry.loading) wrap.append(el('div', 'jp-hint jenkins-result-failure', entry.error));
    if (!data) return wrap;
    if (data.nodes.length === 0) {
      wrap.append(el('div', 'jp-hint', 'Keine Jobs in dieser Pipeline.'));
      return wrap;
    }

    const grid = jpGrid(data);
    const corner = el('div', 'jp-run-label jp-head');
    corner.append(el('div', 'jp-box-title', 'Aufbau'), el('div', 'jp-line jp-muted', data.nodes.length + ' Jobs'));
    grid.append(corner);
    if (data.runs.length === 0) {
      grid.append(el('div', 'jp-hint jp-head', 'Noch keine Läufe vorhanden.'));
    }
    for (const run of data.runs) {
      const label = jpRunLabel(run);
      label.classList.add('jp-head');
      grid.append(label);
    }
    for (const n of data.nodes) {
      grid.append(jpDefinitionBox(n));
      if (data.runs.length === 0) grid.append(el('div'));
      for (const run of data.runs) {
        grid.append(run.cells[n.id].state === 'none' ? el('div', 'jp-empty') : jpRunBox(key, data, run, n));
      }
    }
    wrap.append(grid);
    return wrap;
  }

  function jenkinsEmptyRow(text) {
    const tr = el('tr');
    const td = el('td', 'text-center', text);
    td.colSpan = 6;
    tr.append(td);
    return tr;
  }

  function jenkinsSectionRow(title, count, onToggle, collapsed, cls) {
    const tr = el('tr', 'jenkins-section' + (onToggle ? ' jenkins-section-toggle' : '') + (cls ? ' ' + cls : ''));
    const td = el('td');
    td.colSpan = 6;
    if (onToggle) {
      td.append(el('span', 'col-title-expand', collapsed ? '▶' : '▼'));
      tr.title = 'Block ein-/ausklappen';
      tr.addEventListener('click', onToggle);
    }
    td.append(el('span', '', title), el('span', 'tasks-section-count', String(count)));
    tr.append(td);
    return tr;
  }

  function updateJenkinsBadge() {
  }

  function showJenkinsPane(which) {
    jenkinsLoaderEl.style.display = which === 'loader' ? 'flex' : 'none';
    jenkinsMessageEl.style.display = which === 'message' ? 'flex' : 'none';
    jenkinsContentEl.style.display = which === 'content' ? 'flex' : 'none';
  }

  function jenkinsActionButton(label, onClick, cls) {
    const b = el('button', 'history-filter-btn' + (cls ? ' ' + cls : ''), label);
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onClick();
    });
    return b;
  }

  function renderJenkinsView() {
    if (!cachedJenkins) {
      showJenkinsPane('loader');
      return;
    }
    if (cachedJenkins.state !== 'ok') {
      jenkinsMessageEl.textContent = '';
      jenkinsMessageEl.append(el('div', 'loader-text', cachedJenkins.message || 'Jenkins ist nicht erreichbar.'));
      const actions = el('div', 'history-filter-group');
      if (cachedJenkins.state === 'unconfigured') {
        actions.append(jenkinsActionButton('⚙️ Einstellungen öffnen', () => vscode.postMessage({ action: 'openSettings', target: 'jenkins' })));
      }
      if (cachedJenkins.state === 'noAuth') {
        actions.append(jenkinsActionButton('🔑 Zugangsdaten hinterlegen', () => vscode.postMessage({ action: 'jenkinsSetCredentials' })));
      }
      actions.append(jenkinsActionButton('⟳ Erneut versuchen', requestJenkins));
      jenkinsMessageEl.append(actions);
      showJenkinsPane('message');
      return;
    }
    showJenkinsPane('content');
    jenkinsFetchedAtEl.textContent = 'Stand: ' + formatHistoryTime(cachedJenkins.fetchedAt) + ' · angemeldet als ' + cachedJenkins.user;
    jenkinsTableBody.textContent = '';
    const filterHint = jenkinsOnlyDeploy && cachedJenkins.jobFilter
      ? ' passend zum Deploy-Filter "' + cachedJenkins.jobFilter + '" gefunden. "Alle" zeigt die komplette Liste.'
      : ' gefunden.';

    if (jenkinsGrouping === 'pipelines') {
      jenkinsColScope.style.display = 'none';
      const allPipelines = cachedJenkins.pipelines || [];
      // Favorites ignore the deploy filter (only search applies), like the Tasks tab.
      const visibleFavs = getVisibleJenkinsPipelines(false).filter((p) => jenkinsFavorites.has(jenkinsPipelineKey(p)));
      const visibleOthers = getVisibleJenkinsPipelines(true).filter((p) => !jenkinsFavorites.has(jenkinsPipelineKey(p)));
      const runningPipelines = visibleFavs.concat(visibleOthers).filter(jenkinsPipelineActive);
      const favPipelines = visibleFavs.filter((p) => !jenkinsPipelineActive(p));
      const pipelines = visibleOthers.filter((p) => !jenkinsPipelineActive(p));
      const shownCount = runningPipelines.length + favPipelines.length + pipelines.length;
      jenkinsCountBadge.textContent = shownCount + ' von ' + allPipelines.length + ' Pipelines';
      if (allPipelines.length === 0) {
        jenkinsTableBody.append(jenkinsEmptyRow('Keine Pipelines erkannt (weder Jenkins-Views noch Upstream/Downstream-Ketten). "Einzelne Jobs" zeigt alle Jobs.'));
        return;
      }
      const autoExpand = jenkinsSearchTerms().length > 0 && shownCount <= 3;
      if (runningPipelines.length > 0) {
        jenkinsTableBody.append(jenkinsSectionRow('🔄 Laufend', runningPipelines.length, null, false, 'jenkins-section-running'));
        for (const p of runningPipelines) {
          jenkinsTableBody.append(...buildJenkinsPipelineRows(p, autoExpand));
        }
      }
      if (favPipelines.length > 0) {
        jenkinsTableBody.append(jenkinsSectionRow('⭐ Favoriten', favPipelines.length, null, false, 'jenkins-section-fav'));
        for (const p of favPipelines) {
          jenkinsTableBody.append(...buildJenkinsPipelineRows(p, autoExpand));
        }
      }
      if (runningPipelines.length > 0 || favPipelines.length > 0) {
        jenkinsTableBody.append(jenkinsSectionRow('Alle weiteren Pipelines', pipelines.length, () => {
          jenkinsOthersCollapsed = !jenkinsOthersCollapsed;
          vscode.postMessage({ action: 'setJenkinsOthersCollapsed', collapsed: jenkinsOthersCollapsed });
          renderJenkinsView();
        }, jenkinsOthersCollapsed));
        if (jenkinsOthersCollapsed) return;
      }
      if (pipelines.length === 0) {
        jenkinsTableBody.append(jenkinsEmptyRow('Keine ' + (runningPipelines.length + favPipelines.length > 0 ? 'weiteren ' : '') + 'Pipelines' + filterHint));
        return;
      }
      for (const p of pipelines) {
        jenkinsTableBody.append(...buildJenkinsPipelineRows(p, autoExpand));
      }
      return;
    }

    jenkinsColScope.style.display = '';
    const jobs = getVisibleJenkinsJobs();
    jenkinsCountBadge.textContent = jobs.length + ' von ' + cachedJenkins.jobs.length + ' Jobs';
    if (jobs.length === 0) {
      jenkinsTableBody.append(jenkinsEmptyRow('Keine Jobs' + filterHint));
      return;
    }
    for (const j of jobs) {
      jenkinsTableBody.append(buildJenkinsJobRow(j, 0));
    }
  }

  jenkinsGroupBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      jenkinsGrouping = btn.getAttribute('data-jgroup') === 'jobs' ? 'jobs' : 'pipelines';
      jenkinsGroupBtns.forEach((b) => b.classList.toggle('active', b === btn));
      renderJenkinsView();
    });
  });

  jenkinsFilterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      jenkinsOnlyDeploy = btn.getAttribute('data-jfilter') === 'deploy';
      jenkinsFilterBtns.forEach((b) => b.classList.toggle('active', b === btn));
      renderJenkinsView();
    });
  });
  jenkinsSearchInput.addEventListener('input', () => {
    jenkinsSearch = jenkinsSearchInput.value.trim();
    jenkinsSearchClear.style.display = jenkinsSearch ? '' : 'none';
    renderJenkinsView();
  });
  jenkinsSearchClear.addEventListener('click', () => {
    jenkinsSearchInput.value = '';
    jenkinsSearch = '';
    jenkinsSearchClear.style.display = 'none';
    renderJenkinsView();
    jenkinsSearchInput.focus();
  });
  jenkinsRefreshBtn.addEventListener('click', requestJenkins);
  document.getElementById('jenkins-credentials').addEventListener('click', () => vscode.postMessage({ action: 'jenkinsSetCredentials' }));
  document.getElementById('jenkins-open').addEventListener('click', () => {
    if (cachedJenkins && cachedJenkins.baseUrl) {
      vscode.postMessage({ action: 'jenkinsOpenUrl', url: cachedJenkins.baseUrl + '/' });
    }
  });

  // JIRA-Releases (Lösungsversionen)
  const RELEASE_STATUS = {
    planned: { icon: '⚪', label: 'Geplant' },
    running: { icon: '🔵', label: 'In Arbeit' },
    overdue: { icon: '🔴', label: 'Überfällig' },
    released: { icon: '🟢', label: 'Veröffentlicht' }
  };
  const RELEASES_PAGE = 100;
  const releasesLoaderEl = document.getElementById('releases-loader');
  const releasesMessageEl = document.getElementById('releases-message');
  const releasesContentEl = document.getElementById('releases-content');
  const releasesTableBody = document.getElementById('releases-table-body');
  const releasesCountBadge = document.getElementById('releases-count-badge');
  const releasesFetchedAtEl = document.getElementById('releases-fetched-at');
  const releasesSearchInput = document.getElementById('releases-search-input');
  const releasesSearchClear = document.getElementById('releases-search-clear');
  const releasesRefreshBtn = document.getElementById('releases-refresh');
  let releasesSearch = '';
  let releasesReleasedLimit = RELEASES_PAGE;
  let releasesReleasedCollapsed = true;
  const releasesExpanded = new Set();
  // versionId -> null while loading, else { state, issues | message }
  const releaseIssues = new Map();

  function requestReleases() {
    vscode.postMessage({ action: 'requestReleases' });
  }

  function requestReleaseIssues(id) {
    if (!releaseIssues.has(id)) releaseIssues.set(id, null);
    vscode.postMessage({ action: 'requestReleaseIssues', versionId: id });
  }

  function toggleReleaseIssues(id) {
    if (releasesExpanded.has(id)) {
      releasesExpanded.delete(id);
    } else {
      releasesExpanded.add(id);
      if (!releaseIssues.has(id)) requestReleaseIssues(id);
    }
    renderReleasesView();
  }

  function showReleasesPane(which) {
    releasesLoaderEl.style.display = which === 'loader' ? 'flex' : 'none';
    releasesMessageEl.style.display = which === 'message' ? 'flex' : 'none';
    releasesContentEl.style.display = which === 'content' ? 'flex' : 'none';
  }

  function formatReleaseDate(iso) {
    return iso ? iso.split('-').reverse().join('.') : '–';
  }

  function releasesFullRow(cls, text) {
    const tr = el('tr', cls);
    const td = el('td', cls ? '' : 'text-center', text);
    td.colSpan = 7;
    tr.append(td);
    return tr;
  }

  function releasesSectionRow(title, count, onToggle, collapsed) {
    const tr = releasesFullRow('jenkins-section' + (onToggle ? ' jenkins-section-toggle' : ''), '');
    const td = tr.firstChild;
    if (onToggle) {
      td.append(el('span', 'col-title-expand', collapsed ? '▶' : '▼'));
      tr.title = 'Block ein-/ausklappen';
      tr.addEventListener('click', onToggle);
    }
    td.append(el('span', '', title), el('span', 'tasks-section-count', String(count)));
    return tr;
  }

  function releaseProgressCell(issues) {
    const td = el('td');
    const total = issues.toDo + issues.inProgress + issues.done;
    if (total === 0) {
      td.textContent = '–';
      td.title = 'Keine Vorgänge zugeordnet';
      return td;
    }
    const bar = el('div', 'release-progress');
    const done = el('span', 'release-progress-done');
    done.style.width = (issues.done / total * 100) + '%';
    const inProgress = el('span', 'release-progress-inprogress');
    inProgress.style.width = (issues.inProgress / total * 100) + '%';
    bar.append(done, inProgress);
    const wrap = el('div', 'release-progress-wrap');
    wrap.append(bar, el('span', 'release-progress-text', issues.done + ' / ' + total));
    td.title = 'Fertig: ' + issues.done + ' · In Arbeit: ' + issues.inProgress + ' · Offen: ' + issues.toDo;
    td.append(wrap);
    return td;
  }

  function buildReleaseRow(v) {
    const st = RELEASE_STATUS[v.status] || RELEASE_STATUS.planned;
    const expanded = releasesExpanded.has(v.id);
    const tr = el('tr', 'history-row' + (expanded ? ' expanded' : ''));
    tr.title = 'Verknüpfte Vorgänge ein-/ausblenden';
    tr.addEventListener('click', () => toggleReleaseIssues(v.id));
    const tdStatus = el('td', 'text-center');
    const icon = el('span', '', st.icon);
    icon.title = st.label;
    tdStatus.append(icon);

    const tdName = el('td');
    const wrap = el('div', 'col-title-wrap');
    wrap.title = v.name;
    const main = el('div', 'col-title-main');
    main.append(el('span', 'col-title-expand', expanded ? '▼' : '▶'), el('span', '', v.name));
    wrap.append(main, el('div', 'col-title-sub', st.label));
    tdName.append(wrap);

    const tdProject = el('td', 'font-mono', v.projectKey);
    tdProject.title = v.projectName;
    const tdRelease = el('td', v.status === 'overdue' ? 'jenkins-result-failure' : '', formatReleaseDate(v.releaseDate));
    const tdActions = el('td');
    tdActions.append(jenkinsActionButton('↗ Öffnen', () => vscode.postMessage({ action: 'releasesOpenUrl', url: v.url })));

    tr.append(tdStatus, tdName, tdProject, el('td', '', formatReleaseDate(v.startDate)), tdRelease, releaseProgressCell(v.issues), tdActions);
    return tr;
  }

  function buildReleaseIssuesRow(v) {
    const tr = el('tr', 'release-issues-detail');
    const td = el('td');
    td.colSpan = 7;
    tr.append(td);
    const data = releaseIssues.get(v.id);
    if (!data) {
      td.append(el('div', 'jp-hint', 'Lade Vorgänge…'));
      return tr;
    }
    if (data.state !== 'ok') {
      td.append(el('div', 'jenkins-result-failure', data.message || 'Vorgänge konnten nicht geladen werden.'));
      td.append(jenkinsActionButton('⟳ Erneut versuchen', () => {
        releaseIssues.delete(v.id);
        requestReleaseIssues(v.id);
        renderReleasesView();
      }));
      return tr;
    }
    if (data.issues.length === 0) {
      td.append(el('div', 'jp-hint', 'Keine Vorgänge zugeordnet.'));
      return tr;
    }
    const table = el('table', 'history-table release-issues-table');
    const headRow = el('tr');
    ['Vorgang', 'Entwickler', 'Status', 'Aktionen'].forEach((h) => headRow.append(el('th', '', h)));
    const thead = el('thead');
    thead.append(headRow);
    const tbody = el('tbody');
    data.issues.forEach((issue) => {
      const row = el('tr');
      const tdIssue = el('td');
      const keyEl = el('span', 'font-mono release-issue-key', issue.key);
      keyEl.title = issue.type;
      tdIssue.append(keyEl, document.createTextNode(issue.summary));
      const tdDeveloper = el('td', '', issue.developers.length ? issue.developers.map((n) => n.split(' ')[0]).join(', ') : '–');
      tdDeveloper.title = issue.developers.length ? issue.developers.join(', ') : 'Kein Entwickler eingetragen';
      const tdStatus = el('td');
      tdStatus.append(el('span', 'release-issue-status is-' + issue.bucket, issue.status));
      if (issue.assignee) {
        const assigneeEl = el('div', 'release-issue-assignee', issue.assignee.split(' ')[0]);
        assigneeEl.title = 'Zugewiesen an ' + issue.assignee;
        tdStatus.append(assigneeEl);
      }
      const actions = el('div', 'release-issue-actions');
      actions.append(
        jenkinsActionButton('↗ Öffnen', () => vscode.postMessage({ action: 'releasesOpenUrl', url: issue.url }), 'jenkins-btn-open'),
        jenkinsActionButton('🔍 Code', () => vscode.postMessage({ action: 'releaseIssueReview', key: issue.key, summary: issue.summary, url: issue.url }))
      );
      actions.lastChild.title = 'Neuen Copilot-Chat öffnen und Code-Review für ' + issue.key + ' starten';
      const tdActions = el('td');
      tdActions.append(actions);
      row.append(tdIssue, tdDeveloper, tdStatus, tdActions);
      tbody.append(row);
    });
    table.append(thead, tbody);
    td.append(table);
    return tr;
  }

  function appendReleaseRows(list) {
    let lastKey = null;
    list.forEach((v, i) => {
      const key = v.week ? v.week.key : '';
      if (key !== lastKey) {
        lastKey = key;
        let count = 0;
        while (i + count < list.length && (list[i + count].week ? list[i + count].week.key : '') === key) count++;
        const isCurrent = Boolean(key) && key === cachedReleases.currentWeek;
        const tr = releasesFullRow('release-week' + (isCurrent ? ' is-current' : ''), '');
        tr.firstChild.append(
          el('span', '', (v.week ? v.week.label : 'Ohne Release-Datum') + (isCurrent ? ' · aktuelle Woche' : '')),
          el('span', 'tasks-section-count', String(count))
        );
        releasesTableBody.append(tr);
      }
      releasesTableBody.append(buildReleaseRow(v));
      if (releasesExpanded.has(v.id)) releasesTableBody.append(buildReleaseIssuesRow(v));
    });
  }

  function renderReleasesView() {
    if (!cachedReleases) {
      showReleasesPane('loader');
      return;
    }
    if (cachedReleases.state !== 'ok') {
      releasesMessageEl.textContent = '';
      releasesMessageEl.append(el('div', 'loader-text', cachedReleases.message || 'JIRA ist nicht erreichbar.'));
      const actions = el('div', 'history-filter-group');
      actions.append(jenkinsActionButton('⚙️ Einstellungen öffnen', () => vscode.postMessage({ action: 'openReleasesSettings' })));
      actions.append(jenkinsActionButton('⟳ Erneut versuchen', requestReleases));
      releasesMessageEl.append(actions);
      showReleasesPane('message');
      return;
    }
    showReleasesPane('content');
    document.getElementById('releases-col-progress').title = 'Grün = erledigt oder Status ' + (cachedReleases.readyStatuses || []).join(', ') + ' (bei veröffentlichten Versionen nur erledigt)';
    const scope = cachedReleases.configuredProjects.length ? cachedReleases.configuredProjects.join(', ') : 'alle';
    releasesFetchedAtEl.textContent = 'Stand: ' + formatHistoryTime(cachedReleases.fetchedAt) + ' · ' + cachedReleases.projectCount + ' Projekte (' + scope + ')';

    const terms = releasesSearch.toLowerCase().split(' ').filter(Boolean);
    const matches = (v) => {
      const hay = (v.name + ' ' + v.projectKey + ' ' + v.projectName).toLowerCase();
      return terms.every((t) => hay.includes(t));
    };
    const upcoming = cachedReleases.upcoming.filter(matches);
    const released = cachedReleases.released.filter(matches);
    const total = cachedReleases.upcoming.length + cachedReleases.released.length;
    releasesCountBadge.textContent = (upcoming.length + released.length) + ' von ' + total + ' Releases';

    releasesTableBody.textContent = '';
    releasesTableBody.append(releasesSectionRow('📅 Kommende Releases', upcoming.length));
    if (upcoming.length === 0) releasesTableBody.append(releasesFullRow('', 'Keine kommenden Releases gefunden.'));
    appendReleaseRows(upcoming);

    releasesTableBody.append(releasesSectionRow('✅ Veröffentlicht', released.length, () => {
      releasesReleasedCollapsed = !releasesReleasedCollapsed;
      renderReleasesView();
    }, releasesReleasedCollapsed));
    if (releasesReleasedCollapsed) return;
    if (released.length === 0) releasesTableBody.append(releasesFullRow('', 'Keine veröffentlichten Releases gefunden.'));
    appendReleaseRows(released.slice(0, releasesReleasedLimit));
    if (released.length > releasesReleasedLimit) {
      const tr = releasesFullRow('', '');
      tr.firstChild.append(jenkinsActionButton('Weitere ' + Math.min(RELEASES_PAGE, released.length - releasesReleasedLimit) + ' von ' + (released.length - releasesReleasedLimit) + ' anzeigen', () => {
        releasesReleasedLimit += RELEASES_PAGE;
        renderReleasesView();
      }));
      releasesTableBody.append(tr);
    }
  }

  releasesSearchInput.addEventListener('input', () => {
    releasesSearch = releasesSearchInput.value.trim();
    releasesSearchClear.style.display = releasesSearch ? '' : 'none';
    releasesReleasedLimit = RELEASES_PAGE;
    renderReleasesView();
  });
  releasesSearchClear.addEventListener('click', () => {
    releasesSearchInput.value = '';
    releasesSearch = '';
    releasesSearchClear.style.display = 'none';
    releasesReleasedLimit = RELEASES_PAGE;
    renderReleasesView();
    releasesSearchInput.focus();
  });
  releasesRefreshBtn.addEventListener('click', requestReleases);

  // JIRA: Vorgänge (Liste, gruppiert nach Status)
  const MY_ISSUES_COLS = 5;
  const myIssuesLoaderEl = document.getElementById('myissues-loader');
  const myIssuesMessageEl = document.getElementById('myissues-message');
  const myIssuesContentEl = document.getElementById('myissues-content');
  const myIssuesTableBody = document.getElementById('myissues-table-body');
  const myIssuesCountBadge = document.getElementById('myissues-count-badge');
  const myIssuesFetchedAtEl = document.getElementById('myissues-fetched-at');
  const myIssuesSearchInput = document.getElementById('myissues-search-input');
  const myIssuesSearchClear = document.getElementById('myissues-search-clear');
  const myIssuesRefreshBtn = document.getElementById('myissues-refresh');
  let myIssuesSearch = '';
  // Status key -> collapsed, only for blocks the user toggled; otherwise the column default applies.
  const myIssuesCollapsed = new Map();

  function requestMyIssues() {
    vscode.postMessage({ action: 'requestMyIssues' });
  }

  function showMyIssuesPane(which) {
    myIssuesLoaderEl.style.display = which === 'loader' ? 'flex' : 'none';
    myIssuesMessageEl.style.display = which === 'message' ? 'flex' : 'none';
    myIssuesContentEl.style.display = which === 'content' ? 'flex' : 'none';
  }

  function myIssuesFullRow(cls) {
    const tr = el('tr', cls);
    const td = el('td');
    td.colSpan = MY_ISSUES_COLS;
    tr.append(td);
    return tr;
  }

  function myIssueIcon(url, label) {
    const src = url && cachedMyIssues.icons ? cachedMyIssues.icons[url] : '';
    if (!src) return null;
    const img = el('img', 'mi-icon');
    img.src = src;
    img.alt = label;
    img.title = label;
    return img;
  }

  function buildMyIssueRow(issue) {
    const tr = el('tr', 'history-row');
    tr.title = issue.key + ' im Browser öffnen';
    tr.addEventListener('click', () => vscode.postMessage({ action: 'myIssuesOpenUrl', url: issue.url }));

    const tdIssue = el('td');
    const title = el('div', 'mi-issue-title');
    const typeIcon = myIssueIcon(issue.typeIcon, issue.type);
    if (typeIcon) title.append(typeIcon);
    title.append(el('span', 'font-mono release-issue-key', issue.key), document.createTextNode(issue.summary));
    tdIssue.append(title);
    if (issue.assignee && !issue.roles.includes('Bearbeiter')) tdIssue.append(el('div', 'mi-issue-sub', 'Bearbeiter: ' + issue.assignee));

    const tdPriority = el('td', 'mi-nowrap');
    const priorityIcon = myIssueIcon(issue.priorityIcon, issue.priority);
    if (priorityIcon) tdPriority.append(priorityIcon);
    tdPriority.append(document.createTextNode(issue.priority || '–'));

    const overdue = Boolean(issue.due) && issue.bucket !== 'done' && issue.due < myIssuesToday();
    const tdDue = el('td', 'mi-nowrap' + (overdue ? ' jenkins-result-failure' : ''), formatReleaseDate(issue.due));
    if (overdue) tdDue.title = 'Entwicklung überfällig';

    const tdVersions = el('td');
    const versions = el('div', 'mi-chips');
    issue.fixVersions.forEach((v) => versions.append(el('span', 'mi-chip', v)));
    tdVersions.append(versions.firstChild ? versions : document.createTextNode('–'));

    const actions = el('div', 'mi-actions');
    const review = jenkinsActionButton('🔍 Code', () => vscode.postMessage({ action: 'releaseIssueReview', key: issue.key, summary: issue.summary, url: issue.url }));
    review.title = 'Neuen Copilot-Chat öffnen und Code-Review für ' + issue.key + ' starten';
    actions.append(jenkinsActionButton('↗ Öffnen', () => vscode.postMessage({ action: 'myIssuesOpenUrl', url: issue.url }), 'jenkins-btn-open'), review);
    if (issue.bucket !== 'done') {
      const pending = (cachedMyIssues.pending || {})[issue.key];
      if (pending) {
        const sendLabel = { questions: '📨 Rückfrage senden', completion: '✅ Abschließen', invalid: '⚠️ Ergebnis prüfen' }[pending];
        const send = jenkinsActionButton(sendLabel, () => vscode.postMessage({ action: 'myIssueSendResult', key: issue.key }));
        send.title = 'Von Copilot vorbereitetes Ergebnis für ' + issue.key + ' prüfen und nach JIRA senden';
        actions.append(send);
      }
      // A finished implementation only needs "Abschließen"; restarting would discard the prepared result.
      if (pending !== 'completion') {
        const rework = issue.status.toLowerCase() === String(cachedMyIssues.needsBugfixStatus || '').toLowerCase();
        const implement = jenkinsActionButton(rework ? '🔧 Nacharbeiten' : '🚀 Umsetzen', () => vscode.postMessage({ action: 'myIssueImplement', key: issue.key }));
        implement.title = rework
          ? 'Neuen Copilot-Agent-Chat öffnen und die Review-Anmerkungen zu ' + issue.key + ' umsetzen'
          : 'Neuen Copilot-Agent-Chat öffnen und ' + issue.key + ' umsetzen (Beschreibung, Kommentare und Anhänge werden mitgegeben)';
        actions.append(implement);
      }
    }
    const tdActions = el('td');
    tdActions.append(actions);

    tr.append(tdIssue, tdPriority, tdDue, tdVersions, tdActions);
    return tr;
  }

  function myIssuesToday() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function renderMyIssuesView() {
    if (!cachedMyIssues) {
      showMyIssuesPane('loader');
      return;
    }
    if (cachedMyIssues.state !== 'ok') {
      myIssuesMessageEl.textContent = '';
      myIssuesMessageEl.append(el('div', 'loader-text', cachedMyIssues.message || 'JIRA ist nicht erreichbar.'));
      const actions = el('div', 'history-filter-group');
      actions.append(jenkinsActionButton('⚙️ Einstellungen öffnen', () => vscode.postMessage({ action: 'openSettings', target: 'myIssues' })));
      actions.append(jenkinsActionButton('⟳ Erneut versuchen', requestMyIssues));
      myIssuesMessageEl.append(actions);
      showMyIssuesPane('message');
      return;
    }
    showMyIssuesPane('content');
    myIssuesFetchedAtEl.textContent = 'Stand: ' + formatHistoryTime(cachedMyIssues.fetchedAt) + ' · ' + cachedMyIssues.user;
    myIssuesFetchedAtEl.title = 'JQL: ' + cachedMyIssues.jql;

    const terms = myIssuesSearch.toLowerCase().split(' ').filter(Boolean);
    const matches = (i) => {
      const hay = (i.key + ' ' + i.summary + ' ' + i.projectKey + ' ' + i.type + ' ' + i.fixVersions.join(' ')).toLowerCase();
      return terms.every((t) => hay.includes(t));
    };
    let shown = 0;
    myIssuesTableBody.textContent = '';
    cachedMyIssues.columns.forEach((col) => {
      const issues = col.issues.filter(matches);
      if (terms.length && issues.length === 0) return;
      shown += issues.length;
      const key = col.status.toLowerCase();
      const isCollapsed = myIssuesCollapsed.has(key) ? myIssuesCollapsed.get(key) : Boolean(col.collapsed);
      const collapsed = isCollapsed && !terms.length;
      const section = myIssuesFullRow('jenkins-section jenkins-section-toggle mi-section mi-' + col.bucket);
      section.title = 'Block ein-/ausklappen';
      section.addEventListener('click', () => {
        myIssuesCollapsed.set(key, !isCollapsed);
        renderMyIssuesView();
      });
      section.firstChild.append(
        el('span', 'col-title-expand', collapsed ? '▶' : '▼'),
        el('span', 'mi-dot'),
        el('span', '', col.label || col.status),
        el('span', 'tasks-section-count', terms.length ? issues.length + '/' + col.issues.length : String(issues.length))
      );
      myIssuesTableBody.append(section);
      if (!collapsed) issues.forEach((issue) => myIssuesTableBody.append(buildMyIssueRow(issue)));
    });
    if (!myIssuesTableBody.firstChild) {
      const tr = myIssuesFullRow('');
      tr.firstChild.className = 'text-center';
      tr.firstChild.textContent = terms.length ? 'Keine Treffer.' : 'Keine Vorgänge gefunden.';
      myIssuesTableBody.append(tr);
    }
    myIssuesCountBadge.textContent = shown + ' von ' + cachedMyIssues.total + ' Vorgängen';
  }

  myIssuesSearchInput.addEventListener('input', () => {
    myIssuesSearch = myIssuesSearchInput.value.trim();
    myIssuesSearchClear.style.display = myIssuesSearch ? '' : 'none';
    renderMyIssuesView();
  });
  myIssuesSearchClear.addEventListener('click', () => {
    myIssuesSearchInput.value = '';
    myIssuesSearch = '';
    myIssuesSearchClear.style.display = 'none';
    renderMyIssuesView();
    myIssuesSearchInput.focus();
  });
  myIssuesRefreshBtn.addEventListener('click', requestMyIssues);

  function formatTaskExactDateTime(timestamp) {
    if (!timestamp) return '';
    try {
      const d = new Date(timestamp);
      const pad = (n) => String(n).padStart(2, '0');
      const day = pad(d.getDate());
      const mon = pad(d.getMonth() + 1);
      const yr = d.getFullYear();
      const hr = pad(d.getHours());
      const min = pad(d.getMinutes());
      return day + '.' + mon + '.' + yr + ', ' + hr + ':' + min;
    } catch {
      return '';
    }
  }

  function formatTaskTimeAgo(timestamp) {
    if (!timestamp) return 'noch nie';
    const diff = Math.floor((Date.now() - timestamp) / 1000);
    if (diff < 10) return 'gerade eben';
    if (diff < 60) return 'vor ' + diff + ' Sek.';
    const mins = Math.floor(diff / 60);
    if (mins < 60) return 'vor ' + mins + ' Min.';
    const hours = Math.floor(mins / 60);
    if (hours < 24) return 'vor ' + hours + ' Std.';
    const days = Math.floor(hours / 24);
    return 'vor ' + days + ' T.';
  }

  function formatTaskDuration(ms) {
    if (typeof ms !== 'number' || ms < 0) return '';
    const sec = Math.round(ms / 1000);
    if (sec < 60) return sec + 's';
    const mins = Math.floor(sec / 60);
    const remSec = sec % 60;
    return mins + 'm ' + remSec + 's';
  }

  function renderTasksView() {
    if (!tasksEl) return;

    const allFavorites = cachedTasks.filter((t) => t.isFavorite);
    const totalFavCount = allFavorites.length;

    // Counts follow the "Nur Haupt-Tasks" toggle, so chips and badge match the visible cards
    const countableTasks = tasksOnlyTopLevel ? cachedTasks.filter((t) => t.isTopLevel) : cachedTasks;

    // 1. Render project filter chips
    if (tasksProjectChips) {
      tasksProjectChips.innerHTML = '';
      const allBtn = document.createElement('button');
      allBtn.className = 'history-filter-btn' + (tasksSelectedProject === 'all' ? ' active' : '');
      allBtn.textContent = 'Alle (' + countableTasks.length + ')';
      allBtn.addEventListener('click', () => {
        tasksSelectedProject = 'all';
        renderTasksView();
      });
      tasksProjectChips.appendChild(allBtn);

      for (const proj of cachedTasksProjects) {
        const count = countableTasks.filter((t) => t.project === proj).length;
        if (count === 0 && tasksSelectedProject !== proj) continue;
        const btn = document.createElement('button');
        btn.className = 'history-filter-btn' + (tasksSelectedProject === proj ? ' active' : '');
        btn.textContent = projLabel(proj) + ' (' + count + ')';
        btn.addEventListener('click', () => {
          tasksSelectedProject = proj;
          renderTasksView();
        });
        tasksProjectChips.appendChild(btn);
      }
    }

    // 2. Search filter
    const terms = tasksSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matchesSearch = (t) => {
      if (terms.length === 0) return true;
      const haystack = (t.label + ' ' + (t.detail || '') + ' ' + t.project + ' ' + (t.command || '') + ' ' + (t.args || []).join(' ')).toLowerCase();
      for (const term of terms) {
        if (!haystack.includes(term)) return false;
      }
      return true;
    };

    // 3. Render Favorites Section (Table) - Always shown at top if any favorites exist
    const shouldShowFavSection = totalFavCount > 0;

    if (tasksFavSection) {
      if (shouldShowFavSection) {
        tasksFavSection.style.display = 'flex';
        if (tasksFavCount) tasksFavCount.textContent = String(totalFavCount);
        updateTasksFavCollapsedUI();

        // Favorites table filters ONLY by search terms (not by project chips), so favorites are always accessible
        const favFiltered = allFavorites.filter(matchesSearch);

        let favTableHtml = '';
        for (const t of favFiltered) {
          const state = t.state || { status: 'idle' };
          const isRunning = state.status === 'running';
          const isSuccess = state.status === 'success';
          const isError = state.status === 'error';
          const timeAgo = formatTaskTimeAgo(state.lastRun);
          const dur = formatTaskDuration(state.lastDurationMs);
          const exactTime = formatTaskExactDateTime(state.lastRun);

          let statusHtml = '<div class="task-status-wrap idle"><span>Bereit</span></div>';
          if (isRunning) {
            statusHtml = '<div class="task-status-wrap running"><span class="task-spinner-sm"></span> <span>Läuft...</span></div>';
          } else if (isSuccess) {
            statusHtml = '<div class="task-status-wrap success" title="Erfolgreich abgeschlossen"><span>✓</span> <span>Erfolg</span></div>';
          } else if (isError) {
            const errDetail = state.error || ('Exit-Code ' + (state.lastExitCode || 1));
            statusHtml = '<div class="task-status-wrap error" title="' + escapeHtml(errDetail) + '"><span>✕</span> <span>Fehler</span></div>';
          }

          let lastRunHtml = '<div class="task-lastrun-cell" style="opacity:0.5;" title="Noch nie ausgeführt">– noch nie</div>';
          if (state.lastRun && exactTime) {
            const lastRunTitle = exactTime + (dur ? ' · Dauer: ' + dur : '') + (timeAgo ? ' (' + timeAgo + ')' : '') + (state.lastExitCode !== undefined ? ' · Exit: ' + state.lastExitCode : '');
            lastRunHtml = '<div class="task-lastrun-cell" title="' + escapeHtml(lastRunTitle) + '">' +
              escapeHtml(exactTime) + (dur ? ' <span style="opacity:0.75;">(' + dur + ')</span>' : '') +
            '</div>';
          }

          favTableHtml += '<tr class="tasks-fav-row" data-task-id="' + escapeHtml(t.id) + '">' +
            '<td class="col-star">' +
              '<button class="task-star-btn is-fav" data-task-id="' + escapeHtml(t.id) + '" title="Favorit entfernen">★</button>' +
            '</td>' +
            '<td class="col-project"><span class="project-badge" style="font-size:11.5px; padding:2px 7px;" title="' + escapeHtml(t.project) + '">📁 ' + escapeHtml(projLabel(t.project)) + '</span></td>' +
            '<td class="col-task"><div class="task-fav-name"' + (t.detail ? ' title="' + escapeHtml(t.detail) + '"' : '') + '>' + escapeHtml(t.label) + '</div></td>' +
            '<td class="col-status">' + statusHtml + '</td>' +
            '<td class="col-lastrun">' + lastRunHtml + '</td>' +
            '<td class="col-action">' +
              '<button class="task-run-btn' + (isRunning ? ' is-running' : '') + '" data-task-id="' + escapeHtml(t.id) + '"' + (isRunning ? ' disabled' : '') + '>' +
                (isRunning ? '<span class="task-spinner-sm"></span> Läuft...' : '▶ Ausführen') +
              '</button>' +
            '</td>' +
          '</tr>';
        }
        if (tasksFavTbody) tasksFavTbody.innerHTML = favTableHtml;
      } else {
        tasksFavSection.style.display = 'none';
        if (tasksFavTbody) tasksFavTbody.innerHTML = '';
      }
    }

    // Hint banner on Startseite (all tasks, no search, 0 favorites)
    if (tasksFavEmptyHint) {
      if (tasksSelectedProject === 'all' && totalFavCount === 0 && terms.length === 0) {
        tasksFavEmptyHint.style.display = 'flex';
      } else {
        tasksFavEmptyHint.style.display = 'none';
      }
    }

    // 4. Filter tasks for the cards grid below
    const matchesGrid = (t) => {
      if (tasksSelectedProject !== 'all' && t.project !== tasksSelectedProject) {
        return false;
      }
      if (tasksOnlyTopLevel && !t.isTopLevel) {
        return false;
      }
      return matchesSearch(t);
    };

    const filtered = cachedTasks.filter(matchesGrid);

    if (tasksCountBadge) {
      tasksCountBadge.textContent = filtered.length + ' von ' + countableTasks.length + (tasksOnlyTopLevel ? ' Haupt-Tasks' : ' Tasks');
      tasksCountBadge.title = tasksOnlyTopLevel ? 'Insgesamt ' + cachedTasks.length + ' Tasks inkl. Teilschritte' : '';
    }

    // 5. Update title for tasks section below
    if (tasksAllTitleText) {
      if (tasksSelectedProject === 'all') {
        tasksAllTitleText.textContent = shouldShowFavSection ? 'Alle weiteren Tasks (' + filtered.length + ')' : ('Alle Tasks (' + filtered.length + ')');
      } else {
        tasksAllTitleText.textContent = 'Tasks: ' + projLabel(tasksSelectedProject) + ' (' + filtered.length + ')';
      }
    }

    if (!tasksGrid) return;

    if (filtered.length === 0) {
      tasksGrid.innerHTML = '';
      if (tasksEmpty) tasksEmpty.style.display = 'block';
      return;
    }
    if (tasksEmpty) tasksEmpty.style.display = 'none';

    // 6. Render task cards
    let html = '';
    for (const t of filtered) {
      const state = t.state || { status: 'idle' };
      const isRunning = state.status === 'running';
      const isSuccess = state.status === 'success';
      const isError = state.status === 'error';
      const isFav = Boolean(t.isFavorite);
      const timeAgo = formatTaskTimeAgo(state.lastRun);
      const dur = formatTaskDuration(state.lastDurationMs);
      const exactTime = formatTaskExactDateTime(state.lastRun);

      let statusHtml = '';
      if (isRunning) {
        statusHtml = '<div class="task-status-wrap running"><span class="task-spinner-sm"></span> <span>Läuft...</span></div>';
      } else if (isSuccess) {
        statusHtml = '<div class="task-status-wrap success" title="Erfolgreich abgeschlossen: ' + escapeHtml(exactTime) + (dur ? ' · Dauer: ' + dur : '') + (timeAgo ? ' (' + timeAgo + ')' : '') + '"><span>✓</span> <span>Erfolg</span> <span class="task-lastrun-inline">(' + escapeHtml(exactTime) + (dur ? ' · ' + dur : '') + ')</span></div>';
      } else if (isError) {
        const errDetail = state.error || ('Exit-Code ' + (state.lastExitCode || 1));
        statusHtml = '<div class="task-status-wrap error" title="' + escapeHtml(errDetail) + (exactTime ? ' (' + escapeHtml(exactTime) + ')' : '') + '"><span>✕</span> <span>Fehler</span> <span class="task-lastrun-inline">(' + escapeHtml(exactTime || 'Fehler') + ')</span></div>';
      } else {
        if (state.lastRun && exactTime) {
          statusHtml = '<div class="task-status-wrap idle" title="Zuletzt gelaufen: ' + escapeHtml(exactTime) + (dur ? ' · Dauer: ' + dur : '') + (timeAgo ? ' (' + timeAgo + ')' : '') + '"><span>Bereit</span> <span class="task-lastrun-inline">(' + escapeHtml(exactTime) + ')</span></div>';
        } else {
          statusHtml = '<div class="task-status-wrap idle" title="Noch nie ausgeführt"><span>Bereit</span> <span class="task-lastrun-inline" style="opacity:0.6;">(noch nie)</span></div>';
        }
      }

      let pillsHtml = '';
      if (t.isBuild && t.isDefault) {
        pillsHtml += '<span class="task-pill default-pill" title="Standard-Build-Task für dieses Projekt (Ctrl+Shift+B)">Standard-Build</span>';
      } else if (t.isBuild) {
        pillsHtml += '<span class="task-pill build-pill">Build</span>';
      } else if (t.isDefault) {
        pillsHtml += '<span class="task-pill default-pill" title="Standard-Task">Standard</span>';
      }
      if (t.dependsOn && t.dependsOn.length > 0) {
        const depTooltip = escapeHtml(t.dependsOn.join(' ➔ '));
        pillsHtml += '<span class="task-pill deps-pill" title="Schritte: ' + depTooltip + '">' + t.dependsOn.length + ' Schritte</span>';
      }
      if (!t.isTopLevel) {
        pillsHtml += '<span class="task-pill" style="opacity:0.75;">Teilschritt</span>';
      }

      html += '<div class="task-card' + (isFav ? ' is-favorite' : '') + '" data-task-id="' + escapeHtml(t.id) + '">' +
        '<button class="task-card-star-btn' + (isFav ? ' is-fav' : '') + '" data-task-id="' + escapeHtml(t.id) + '" title="' + (isFav ? 'Favorit entfernen' : 'Als Favorit merken') + '">' +
          (isFav ? '★' : '☆') +
        '</button>' +
        '<div class="task-card-header">' +
          '<span class="project-badge" style="font-size:11.5px; padding:2px 7px;" title="' + escapeHtml(t.project) + '">📁 ' + escapeHtml(projLabel(t.project)) + '</span>' +
        '</div>' +
        '<div class="task-card-title-wrap">' +
          '<div class="task-title">' + escapeHtml(t.label) + '</div>' +
          (t.detail ? '<div class="task-detail">' + escapeHtml(t.detail) + '</div>' : '') +
        '</div>' +
        (pillsHtml ? '<div class="task-meta-row">' + pillsHtml + '</div>' : '') +
        '<div class="task-card-footer">' +
          statusHtml +
          '<button class="task-run-btn' + (isRunning ? ' is-running' : '') + '" data-task-id="' + escapeHtml(t.id) + '"' + (isRunning ? ' disabled' : '') + '>' +
            (isRunning ? '<span class="task-spinner-sm"></span> Läuft...' : '▶ Ausführen') +
          '</button>' +
        '</div>' +
      '</div>';
    }

    tasksGrid.innerHTML = html;

    // Attach listeners to run buttons (both table and cards)
    const runBtns = tasksEl.querySelectorAll('.task-run-btn');
    runBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const taskId = btn.getAttribute('data-task-id');
        if (taskId) {
          vscode.postMessage({ action: 'executeTask', taskId });
        }
      });
    });

    // Attach listeners to star buttons (both table and cards)
    const starBtns = tasksEl.querySelectorAll('.task-star-btn, .task-card-star-btn');
    starBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const taskId = btn.getAttribute('data-task-id');
        if (taskId) {
          const target = cachedTasks.find((item) => item.id === taskId);
          if (target) {
            target.isFavorite = !target.isFavorite;
            renderTasksView();
          }
          vscode.postMessage({ action: 'toggleTaskFavorite', taskId });
        }
      });
    });
  }

  if (tasksRefreshBtn) {
    tasksRefreshBtn.addEventListener('click', () => {
      vscode.postMessage({ action: 'refreshTasks' });
    });
  }
  if (tasksToggleTopLevel) {
    tasksToggleTopLevel.addEventListener('change', (e) => {
      tasksOnlyTopLevel = Boolean(e.target.checked);
      renderTasksView();
    });
  }
  if (tasksSearchInput) {
    tasksSearchInput.addEventListener('input', () => {
      tasksSearch = tasksSearchInput.value.trim();
      if (tasksSearchClear) tasksSearchClear.style.display = tasksSearch ? '' : 'none';
      renderTasksView();
    });
  }
  if (tasksSearchClear) {
    tasksSearchClear.addEventListener('click', () => {
      tasksSearchInput.value = '';
      tasksSearch = '';
      tasksSearchClear.style.display = 'none';
      renderTasksView();
      tasksSearchInput.focus();
    });
  }

  function updateAuditsSortIcons() {
    const icons = {
      daily: document.getElementById('sort-icon-daily'),
      project: document.getElementById('sort-icon-project'),
      cr: document.getElementById('sort-icon-cr'),
      sec: document.getElementById('sort-icon-sec'),
      perf: document.getElementById('sort-icon-perf'),
      review: document.getElementById('sort-icon-review')
    };
    for (const [col, icon] of Object.entries(icons)) {
      if (!icon) continue;
      if (auditsSortColumn === col) {
        icon.textContent = auditsSortAsc ? '▲' : '▼';
        icon.style.opacity = '1';
      } else {
        icon.textContent = '⇕';
        icon.style.opacity = '0.5';
      }
    }
  }

  function setupAuditsSortHeader(thId, colName, defaultAsc = true) {
    const th = document.getElementById(thId);
    if (!th) return;
    th.addEventListener('click', () => {
      if (auditsSortColumn === colName) {
        auditsSortAsc = !auditsSortAsc;
      } else {
        auditsSortColumn = colName;
        auditsSortAsc = defaultAsc;
      }
      renderAuditsView();
    });
  }

  setupAuditsSortHeader('th-audits-daily', 'daily', false);
  setupAuditsSortHeader('th-audits-project', 'project', true);
  setupAuditsSortHeader('th-audits-cr', 'cr', true);
  setupAuditsSortHeader('th-audits-sec', 'sec', true);
  setupAuditsSortHeader('th-audits-perf', 'perf', true);
  setupAuditsSortHeader('th-audits-review', 'review', true);

  if (auditsFilterChipsWrap) {
    auditsFilterChipsWrap.addEventListener('click', (e) => {
      const btn = e.target.closest('.audits-filter-chip');
      if (!btn) return;
      const f = btn.getAttribute('data-filter');
      if (!f) return;
      auditsStatusFilter = f;
      auditsFilterChipsWrap.querySelectorAll('.audits-filter-chip').forEach((c) => {
        c.classList.toggle('active', c === btn);
      });
      renderAuditsView();
    });
  }

  function renderAuditsView() {
    if (!auditsEl) return;
    const aLoader = document.getElementById('audits-loader');
    const aContent = document.getElementById('audits-content');
    if (auditsLoading || cachedAudits === null) {
      if (aLoader) aLoader.style.display = 'flex';
      if (aContent) aContent.style.display = 'none';
      return;
    }
    if (aLoader) aLoader.style.display = 'none';
    if (aContent) aContent.style.display = 'flex';

    if (!auditsTbody) return;

    if (workspaceGuardsBanner) {
      const g = cachedWorkspaceGuards;
      const isRunning = g && g.isRunning;
      const isQueued = g && g.isQueued;
      const status = g ? g.status : 'never';
      let badgeHtml = '';
      let borderCol = 'var(--vscode-charts-blue, #2196f3)';

      if (isRunning) {
        badgeHtml = '<span class="audit-badge badge-running"><span class="task-spinner-sm"></span><span>Läuft...</span><strong class="audit-live-duration" data-start="' + (g.startTime || Date.now()) + '">0s</strong></span>';
        borderCol = '#2196f3';
      } else if (isQueued) {
        badgeHtml = '<span class="audit-badge badge-pending">⏳ Warteschlange (#' + (g.queuePosition || 1) + ')</span>';
        borderCol = 'var(--vscode-charts-orange, #ff9800)';
      } else if (status === 'passed') {
        badgeHtml = '<span class="audit-badge badge-passed">✅ Bestanden</span>';
        borderCol = '#4caf50';
      } else if (status === 'warning') {
        badgeHtml = '<span class="audit-badge badge-warning">⚠️ Prüfbedarf</span>';
        borderCol = '#ff9800';
      } else if (status === 'error') {
        badgeHtml = '<span class="audit-badge badge-error">❌ Fehlgeschlagen</span>';
        borderCol = '#f44336';
      } else {
        badgeHtml = '<span class="audit-badge badge-never">⚪ Noch kein Lauf</span>';
      }

      workspaceGuardsBanner.style.borderLeftColor = borderCol;

      const meta = g && g.lastRun ? 'Letzter Lauf: ' + g.lastRun : 'Noch kein Guard-Bericht vorhanden';
      const desc = g && g.summary ? g.summary : 'Prüft Wissensbasis (.agents/tools/check-wissensbasis.sh) und Umlaute.';

      let taskHtml = '';
      if (cachedScheduledTask) {
        const t = cachedScheduledTask;
        if (t.isRegistered) {
          const nextText = t.nextRun ? ' · Nächster Lauf: ' + t.nextRun : '';
          const modelText = t.nightlyModel ? ' · Modell: ' + t.nightlyModel : '';
          taskHtml = '<span class="scheduled-task-chip task-active" title="Task-Status: ' + (t.state || 'Bereit') + (t.nightlyModel ? ' | Modell: ' + t.nightlyModel : '') + '">⏰ Nightly Audit: ' + (t.schedule || 'Täglich 04:30 Uhr') + nextText + modelText + '</span>';
        } else {
          taskHtml = '<span class="scheduled-task-chip task-inactive">⏰ Nightly Audit: Nicht registriert <button class="audit-btn-link" id="guards-register-task-btn" title="Windows Scheduled Task jetzt registrieren">Jetzt registrieren</button></span>';
        }
      }

      const progressHtml = isRunning ? '<div class="audit-progress-bar" style="margin-top: 8px;"><div class="audit-progress-bar-fill"></div></div>' : '';

      let cancelBtnHtml = '';
      if (isRunning) {
        cancelBtnHtml = '<button class="audit-btn btn-cancel" id="guards-cancel-btn" title="Workspace-Guards abbrechen">⏹ Abbrechen</button>';
      } else if (isQueued) {
        cancelBtnHtml = '<button class="audit-btn btn-cancel" id="guards-cancel-btn" title="Aus Warteschlange entfernen">✕ Warteschlange' + (g.queuePosition ? ' (' + g.queuePosition + ')' : '') + '</button>';
      }

      let reportBtnHtml = '';
      if (g && g.filePath) {
        reportBtnHtml = '<button class="audit-btn btn-report" id="guards-open-report" title="Guard-Bericht in VS Code öffnen">📄 Bericht öffnen</button>' +
          '<button class="audit-btn btn-delete" id="guards-delete-report" title="Guard-Bericht von der Festplatte löschen">🗑️ Bericht löschen</button>' +
          '<button class="audit-btn btn-dispatch" id="guards-dispatch-btn" title="Guard-Befunde an Antigravity, Claude Code, Copilot oder Codex übergeben">🚀 An KI übergeben</button>';
      }

      workspaceGuardsBanner.innerHTML =
        '<div class="guards-banner-left">' +
          '<div class="guards-banner-title">🛡️ <strong>Workspace Guards & Tests</strong>' + badgeHtml + taskHtml + '</div>' +
          '<div class="guards-banner-desc">' + desc + ' · ' + meta + '</div>' +
          progressHtml +
        '</div>' +
        '<div class="guards-banner-actions">' +
          '<button class="audit-btn btn-review" id="guards-run-btn"' + (isRunning || isQueued ? ' disabled' : '') + ' title="Workspace-Guards ausführen">▶ Jetzt prüfen</button>' +
          cancelBtnHtml +
          reportBtnHtml +
        '</div>';

      const runBtn = document.getElementById('guards-run-btn');
      if (runBtn) {
        runBtn.addEventListener('click', () => {
          vscode.postMessage({ action: 'runWorkspaceGuards' });
        });
      }
      const cancelBtn = document.getElementById('guards-cancel-btn');
      if (cancelBtn) {
        cancelBtn.addEventListener('click', () => {
          vscode.postMessage({ action: 'cancelAudit', project: 'workspace' });
        });
      }
      const repBtn = document.getElementById('guards-open-report');
      if (repBtn && g && g.filePath) {
        repBtn.addEventListener('click', () => {
          vscode.postMessage({ action: 'openAuditReport', reportPath: g.filePath });
        });
      }
      const delGuardsBtn = document.getElementById('guards-delete-report');
      if (delGuardsBtn && g && g.filePath) {
        delGuardsBtn.addEventListener('click', () => {
          vscode.postMessage({ action: 'deleteAuditReport', project: 'workspace', reportPath: g.filePath });
        });
      }
      const dispatchGuardsBtn = document.getElementById('guards-dispatch-btn');
      if (dispatchGuardsBtn && g && g.filePath) {
        dispatchGuardsBtn.addEventListener('click', () => {
          vscode.postMessage({ action: 'dispatchAuditPrompt', project: 'workspace', reportPath: g.filePath });
        });
      }
      const regBtn = document.getElementById('guards-register-task-btn');
      if (regBtn) {
        regBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          vscode.postMessage({ action: 'registerScheduledTask' });
        });
      }
    }

    // Counts update for Filter Chips
    const total = cachedAudits.length;
    const dailyCount = cachedAudits.filter((a) => a.dailyActive).length;
    const runningCount = cachedAudits.filter((a) => a.isRunning).length;
    const errorCount = cachedAudits.filter((a) => a.status === 'error' || a.status === 'warning').length;
    const pendingCount = cachedAudits.filter((a) => a.reviewStatus === 'pending').length;
    const reviewedCount = cachedAudits.filter((a) => a.reviewStatus === 'reviewed').length;
    const passedCount = cachedAudits.filter((a) => a.status === 'passed').length;
    const neverCount = cachedAudits.filter((a) => a.status === 'never').length;

    const elCountAll = document.getElementById('af-count-all');
    if (elCountAll) elCountAll.textContent = total;
    const elCountDaily = document.getElementById('af-count-daily');
    if (elCountDaily) elCountDaily.textContent = dailyCount;
    const elCountErrors = document.getElementById('af-count-errors');
    if (elCountErrors) elCountErrors.textContent = errorCount;
    const elCountRunning = document.getElementById('af-count-running');
    if (elCountRunning) elCountRunning.textContent = runningCount;
    const elCountPending = document.getElementById('af-count-pending');
    if (elCountPending) elCountPending.textContent = pendingCount;
    const elCountReviewed = document.getElementById('af-count-reviewed');
    if (elCountReviewed) elCountReviewed.textContent = reviewedCount;
    const elCountPassed = document.getElementById('af-count-passed');
    if (elCountPassed) elCountPassed.textContent = passedCount;
    const elCountNever = document.getElementById('af-count-never');
    if (elCountNever) elCountNever.textContent = neverCount;

    if (auditsStatsText) {
      let stats = total + ' Projekte (' + passedCount + ' bestanden, ' + errorCount + ' mit Befunden · 📅 ' + dailyCount + ' aktiv)';
      if (runningCount > 0) {
        stats += ' · ⏳ ' + runningCount + ' läuft';
      }
      auditsStatsText.textContent = stats;
    }

    // Filtering
    const terms = auditsSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const filtered = cachedAudits.filter((a) => {
      if (auditsStatusFilter === 'daily') {
        if (!a.dailyActive) return false;
      } else if (auditsStatusFilter === 'errors') {
        if (a.status !== 'error' && a.status !== 'warning') return false;
      } else if (auditsStatusFilter === 'running') {
        if (!a.isRunning) return false;
      } else if (auditsStatusFilter === 'pending') {
        if (a.reviewStatus !== 'pending') return false;
      } else if (auditsStatusFilter === 'reviewed') {
        if (a.reviewStatus !== 'reviewed') return false;
      } else if (auditsStatusFilter === 'passed') {
        if (a.status !== 'passed') return false;
      } else if (auditsStatusFilter === 'never') {
        if (a.status !== 'never') return false;
      }

      if (terms.length > 0) {
        const haystack = (a.project + ' ' + (a.summary || '') + ' ' + (a.status || '') + ' ' + (a.reviewStatus || '')).toLowerCase();
        if (!terms.every((t) => haystack.includes(t))) return false;
      }
      return true;
    });

    // Sorting
    const statusPriority = {
      error: 1,
      warning: 2,
      passed: 4,
      never: 6
    };

    filtered.sort((a, b) => {
      if (auditsSortColumn === 'daily') {
        const da = a.dailyActive ? 1 : 0;
        const db = b.dailyActive ? 1 : 0;
        const c = da !== db ? (db - da) : a.project.localeCompare(b.project);
        return auditsSortAsc ? c : -c;
      }
      if (auditsSortColumn === 'project') {
        const c = a.project.localeCompare(b.project);
        return auditsSortAsc ? c : -c;
      }
      if (auditsSortColumn === 'cr') {
        const pa = a.cr ? (statusPriority[a.cr.status] || 9) : 9;
        const pb = b.cr ? (statusPriority[b.cr.status] || 9) : 9;
        const c = pa !== pb ? pa - pb : a.project.localeCompare(b.project);
        return auditsSortAsc ? c : -c;
      }
      if (auditsSortColumn === 'sec') {
        const pa = a.sec ? (statusPriority[a.sec.status] || 9) : 9;
        const pb = b.sec ? (statusPriority[b.sec.status] || 9) : 9;
        const c = pa !== pb ? pa - pb : a.project.localeCompare(b.project);
        return auditsSortAsc ? c : -c;
      }
      if (auditsSortColumn === 'perf') {
        const pa = a.perf ? (statusPriority[a.perf.status] || 9) : 9;
        const pb = b.perf ? (statusPriority[b.perf.status] || 9) : 9;
        const c = pa !== pb ? pa - pb : a.project.localeCompare(b.project);
        return auditsSortAsc ? c : -c;
      }
      if (auditsSortColumn === 'review') {
        const ra = a.reviewStatus === 'pending' ? 1 : (a.reviewStatus === 'reviewed' ? 2 : 3);
        const rb = b.reviewStatus === 'pending' ? 1 : (b.reviewStatus === 'reviewed' ? 2 : 3);
        const c = ra !== rb ? ra - rb : a.project.localeCompare(b.project);
        return auditsSortAsc ? c : -c;
      }

      // Default: 'priority' (Handlungsbedarf zuerst)
      if (a.isRunning && !b.isRunning) return -1;
      if (!a.isRunning && b.isRunning) return 1;
      const pa = statusPriority[a.status] || 9;
      const pb = statusPriority[b.status] || 9;
      if (pa !== pb) return pa - pb;
      if (a.reviewStatus === 'pending' && b.reviewStatus !== 'pending') return -1;
      if (a.reviewStatus !== 'pending' && b.reviewStatus === 'pending') return 1;
      return a.project.localeCompare(b.project);
    });

    updateAuditsSortIcons();

    auditsTbody.innerHTML = '';
    const tableWrap = document.getElementById('audits-table-wrap');
    if (filtered.length === 0) {
      if (tableWrap) tableWrap.style.display = 'none';
      if (auditsEmpty) {
        auditsEmpty.style.display = 'block';
        auditsEmpty.textContent = (terms.length > 0 || auditsStatusFilter !== 'all')
          ? 'Keine Projekte gefunden, die dem Filter entsprechen.'
          : 'Keine passenden Projekte gefunden.';
      }
      return;
    }
    if (tableWrap) tableWrap.style.display = 'block';
    if (auditsEmpty) auditsEmpty.style.display = 'none';

    for (const item of filtered) {
      const isExpanded = auditsExpandedProjects.has(item.project);
      const cardScope = auditsProjectScope.get(item.project) || auditsGlobalScope;

      const tr = document.createElement('tr');
      tr.className = 'audit-row status-' + (item.status || 'never') + (item.isRunning ? ' running' : '');

      // 1. Expand Chevron
      const tdExpand = document.createElement('td');
      tdExpand.className = 'col-expand';
      tdExpand.innerHTML = '<span class="audit-expand-icon">' + (isExpanded ? '▼' : '▶') + '</span>';

      // 2. Daily Toggle Column
      const tdDaily = document.createElement('td');
      tdDaily.className = 'col-daily';
      const isDailyActive = Boolean(item.dailyActive);
      const dailyBtn = document.createElement('button');
      dailyBtn.type = 'button';
      dailyBtn.className = 'audit-daily-btn' + (isDailyActive ? ' active' : '');
      dailyBtn.textContent = '📅';
      dailyBtn.title = isDailyActive
        ? ('Daily Audit für ' + projLabel(item.project) + ' ist AKTIV (Klicken zum Deaktivieren)')
        : ('Daily Audit für ' + projLabel(item.project) + ' ist inaktiv (Klicken zum Aktivieren)');
      dailyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        vscode.postMessage({ action: 'toggleDailyAudit', project: item.project, enabled: !isDailyActive });
      });
      tdDaily.appendChild(dailyBtn);

      // 3. Project Name
      const tdProject = document.createElement('td');
      tdProject.className = 'col-project';
      tdProject.textContent = projLabel(item.project);
      tdProject.title = item.project;

      // 3. Code-Review Column
      const tdCr = document.createElement('td');
      tdCr.className = 'col-cr';
      const isCrRunning = Boolean(item.isCrRunning);
      const isCrQueued = Boolean(item.isCrQueued);
      if (isCrRunning) {
        tdCr.innerHTML = '<div><span class="audit-badge badge-running"><span class="task-spinner-sm"></span><span>Läuft...</span><strong class="audit-live-duration" data-start="' + (item.startTime || Date.now()) + '">0s</strong></span></div>' +
          '<div class="audit-progress-bar"><div class="audit-progress-bar-fill"></div></div>';
      } else if (isCrQueued) {
        tdCr.innerHTML = '<div><span class="audit-badge badge-pending" title="Code-Review in Warteschlange an Position ' + (item.crQueuePosition || 1) + '">⏳ Warteschlange (#' + (item.crQueuePosition || 1) + ')</span></div>';
      } else if (item.cr) {
        let badgeClass = 'badge-' + (item.cr.status || 'never');
        let iconText = item.cr.status === 'passed' ? '✅ Bestanden' : (item.cr.status === 'warning' ? '⚠️ Prüfbedarf' : '❌ Befunde');
        let reportLink = item.cr.filePath ? '<button class="audit-btn-link btn-open-cr" title="Code-Review Bericht anzeigen" style="margin-left: 4px; cursor: pointer; background: none; border: none; padding: 0; font-size: 11px; vertical-align: middle;">📄</button>' : '';
        tdCr.innerHTML = '<div><span class="audit-badge ' + badgeClass + '">' + iconText + '</span>' + reportLink + '</div>' +
          '<div style="font-size: 10px; opacity: 0.7; margin-top: 2px; font-family: monospace;">' + escapeHtml(item.cr.lastRun || '') + '</div>';
        const linkBtn = tdCr.querySelector('.btn-open-cr');
        if (linkBtn) {
          linkBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'openAuditReport', reportPath: item.cr.filePath });
          });
        }
      } else {
        tdCr.innerHTML = '<span class="audit-badge badge-never">⚪ Nie</span>';
      }

      // 4. Security Column
      const tdSec = document.createElement('td');
      tdSec.className = 'col-sec';
      const isSecRunning = Boolean(item.isSecRunning);
      const isSecQueued = Boolean(item.isSecQueued);
      if (isSecRunning) {
        tdSec.innerHTML = '<div><span class="audit-badge badge-running"><span class="task-spinner-sm"></span><span>Läuft...</span><strong class="audit-live-duration" data-start="' + (item.startTime || Date.now()) + '">0s</strong></span></div>' +
          '<div class="audit-progress-bar"><div class="audit-progress-bar-fill"></div></div>';
      } else if (isSecQueued) {
        tdSec.innerHTML = '<div><span class="audit-badge badge-pending" title="Security-Audit in Warteschlange an Position ' + (item.secQueuePosition || 1) + '">⏳ Warteschlange (#' + (item.secQueuePosition || 1) + ')</span></div>';
      } else if (item.sec) {
        let badgeClass = 'badge-' + (item.sec.status || 'never');
        let iconText = item.sec.status === 'passed' ? '✅ Bestanden' : (item.sec.status === 'warning' ? '⚠️ Prüfbedarf' : '❌ Befunde');
        let reportLink = item.sec.filePath ? '<button class="audit-btn-link btn-open-sec" title="Security-Audit Bericht anzeigen" style="margin-left: 4px; cursor: pointer; background: none; border: none; padding: 0; font-size: 11px; vertical-align: middle;">📄</button>' : '';
        tdSec.innerHTML = '<div><span class="audit-badge ' + badgeClass + '">' + iconText + '</span>' + reportLink + '</div>' +
          '<div style="font-size: 10px; opacity: 0.7; margin-top: 2px; font-family: monospace;">' + escapeHtml(item.sec.lastRun || '') + '</div>';
        const linkBtn = tdSec.querySelector('.btn-open-sec');
        if (linkBtn) {
          linkBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'openAuditReport', reportPath: item.sec.filePath });
          });
        }
      } else {
        tdSec.innerHTML = '<span class="audit-badge badge-never">⚪ Nie</span>';
      }

      // 5. Performance Column
      const tdPerf = document.createElement('td');
      tdPerf.className = 'col-perf';
      const isPerfRunning = Boolean(item.isPerfRunning);
      const isPerfQueued = Boolean(item.isPerfQueued);
      if (isPerfRunning) {
        tdPerf.innerHTML = '<div><span class="audit-badge badge-running"><span class="task-spinner-sm"></span><span>Läuft...</span><strong class="audit-live-duration" data-start="' + (item.startTime || Date.now()) + '">0s</strong></span></div>' +
          '<div class="audit-progress-bar"><div class="audit-progress-bar-fill"></div></div>';
      } else if (isPerfQueued) {
        tdPerf.innerHTML = '<div><span class="audit-badge badge-pending" title="Performance-Review in Warteschlange an Position ' + (item.perfQueuePosition || 1) + '">⏳ Warteschlange (#' + (item.perfQueuePosition || 1) + ')</span></div>';
      } else if (item.perf) {
        let badgeClass = 'badge-' + (item.perf.status || 'never');
        let iconText = item.perf.status === 'passed' ? '✅ Bestanden' : (item.perf.status === 'warning' ? '⚠️ Prüfbedarf' : '❌ Befunde');
        let reportLink = item.perf.filePath ? '<button class="audit-btn-link btn-open-perf" title="Performance-Review Bericht anzeigen" style="margin-left: 4px; cursor: pointer; background: none; border: none; padding: 0; font-size: 11px; vertical-align: middle;">📄</button>' : '';
        tdPerf.innerHTML = '<div><span class="audit-badge ' + badgeClass + '">' + iconText + '</span>' + reportLink + '</div>' +
          '<div style="font-size: 10px; opacity: 0.7; margin-top: 2px; font-family: monospace;">' + escapeHtml(item.perf.lastRun || '') + '</div>';
        const linkBtn = tdPerf.querySelector('.btn-open-perf');
        if (linkBtn) {
          linkBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'openAuditReport', reportPath: item.perf.filePath });
          });
        }
      } else {
        tdPerf.innerHTML = '<span class="audit-badge badge-never">⚪ Nie</span>';
      }

      // 6. Review / Quittiert Status
      const tdReview = document.createElement('td');
      tdReview.className = 'col-review';
      if (item.cr || item.sec || item.perf) {
        const cumText = item.isCumulative ? ' (kum.)' : '';
        const openParts = [];
        if (item.cr && item.crReviewStatus === 'pending') openParts.push('CR');
        if (item.sec && item.secReviewStatus === 'pending') openParts.push('Sec');
        if (item.perf && item.perfReviewStatus === 'pending') openParts.push('Perf');
        const totalParts = [item.cr, item.sec, item.perf].filter(Boolean).length;

        if (openParts.length === 0) {
          const revTitle = item.lastReviewedAt ? 'Geprüft am ' + item.lastReviewedAt : 'Alle vorliegenden Berichte geprüft';
          tdReview.innerHTML = '<span class="audit-badge badge-reviewed" title="' + revTitle + '">✓ Quittiert</span>';
        } else if (openParts.length < totalParts) {
          tdReview.innerHTML = '<span class="audit-badge badge-pending" title="Noch offen: ' + openParts.join(', ') + cumText + '">⚠️ ' + openParts.join('+') + ' offen</span>';
        } else {
          tdReview.innerHTML = '<span class="audit-badge badge-pending" title="Review steht noch aus – Änderungen werden kumulativ fortgeführt">⚠️ Offen' + cumText + '</span>';
        }
      } else {
        tdReview.innerHTML = '<span style="opacity: 0.4;">–</span>';
      }

      // 6. Summary
      const tdSummary = document.createElement('td');
      tdSummary.className = 'col-summary';
      const summaryText = item.summary || '–';
      tdSummary.innerHTML = '<span title="' + escapeHtml(summaryText) + '">' + escapeHtml(summaryText) + '</span>';

      // 7. Actions
      const tdActions = document.createElement('td');
      tdActions.className = 'col-actions';
      const actWrap = document.createElement('div');
      actWrap.className = 'audit-row-actions';

      // Scope Pill Toggle (inline per row)
      const pillScope = document.createElement('button');
      pillScope.type = 'button';
      pillScope.className = 'audit-scope-pill' + (cardScope === 'full' ? ' active' : '');
      pillScope.textContent = cardScope === 'full' ? '🌐 Komplett' : '⚡ Diff';
      pillScope.title = cardScope === 'full' ? 'Umfang: Vollständiger Scan (Klicken für Diff-Modus)' : 'Umfang: Nur uncommitted Diff (Klicken für Komplett-Scan)';
      pillScope.disabled = Boolean(item.isRunning || item.isQueued);
      pillScope.addEventListener('click', (e) => {
        e.stopPropagation();
        auditsProjectScope.set(item.project, cardScope === 'full' ? 'unstaged' : 'full');
        renderAuditsView();
      });
      actWrap.appendChild(pillScope);

      // Code Review Button (disabled only if CR is running or queued)
      const btnCode = document.createElement('button');
      btnCode.type = 'button';
      btnCode.className = 'audit-btn btn-code';
      btnCode.textContent = '💻 Code';
      btnCode.title = (cardScope === 'full' ? 'Vollständiges Code-Review für das gesamte Projekt starten' : 'Code-Review für uncommitted Changes starten') + ' (' + auditsSelectedModel + ')';
      btnCode.disabled = Boolean(isCrRunning || isCrQueued);
      btnCode.addEventListener('click', (e) => {
        e.stopPropagation();
        vscode.postMessage({ action: 'runProjectAudit', project: item.project, mode: 'review', diff: cardScope, model: auditsSelectedModel });
      });
      actWrap.appendChild(btnCode);

      // Security Button (disabled only if Sec is running or queued)
      const btnSecurity = document.createElement('button');
      btnSecurity.type = 'button';
      btnSecurity.className = 'audit-btn btn-security';
      btnSecurity.textContent = '🛡️ Sec';
      btnSecurity.title = (cardScope === 'full' ? 'Vollständiges AppSec-Review für das gesamte Projekt starten' : 'AppSec-Review für uncommitted Changes starten') + ' (' + auditsSelectedModel + ')';
      btnSecurity.disabled = Boolean(isSecRunning || isSecQueued);
      btnSecurity.addEventListener('click', (e) => {
        e.stopPropagation();
        vscode.postMessage({ action: 'runProjectAudit', project: item.project, mode: 'security', diff: cardScope, model: auditsSelectedModel });
      });
      actWrap.appendChild(btnSecurity);

      // Performance Button (disabled only if Perf is running or queued)
      const btnPerf = document.createElement('button');
      btnPerf.type = 'button';
      btnPerf.className = 'audit-btn btn-perf';
      btnPerf.textContent = '⚡ Perf';
      btnPerf.title = (cardScope === 'full' ? 'Vollständiges Performance-Review für das gesamte Projekt starten' : 'Performance-Review für uncommitted Changes starten') + ' (' + auditsSelectedModel + ')';
      btnPerf.disabled = Boolean(isPerfRunning || isPerfQueued);
      btnPerf.addEventListener('click', (e) => {
        e.stopPropagation();
        vscode.postMessage({ action: 'runProjectAudit', project: item.project, mode: 'perf', diff: cardScope, model: auditsSelectedModel });
      });
      actWrap.appendChild(btnPerf);

      // Combined All Button (disabled if any audit is running or queued for this project)
      const btnBoth = document.createElement('button');
      btnBoth.type = 'button';
      btnBoth.className = 'audit-btn btn-all';
      btnBoth.textContent = '⚡ Alle';
      btnBoth.title = (cardScope === 'full' ? 'Kombiniertes Audit (Code, Security & Performance) für das gesamte Projekt starten' : 'Kombiniertes Audit (Code, Security & Performance) für uncommitted Changes starten') + ' (' + auditsSelectedModel + ')';
      btnBoth.disabled = Boolean(isCrRunning || isCrQueued || isSecRunning || isSecQueued || isPerfRunning || isPerfQueued || item.isRunning || item.isQueued);
      btnBoth.addEventListener('click', (e) => {
        e.stopPropagation();
        vscode.postMessage({ action: 'runProjectAudit', project: item.project, mode: 'all', diff: cardScope, model: auditsSelectedModel });
      });
      actWrap.appendChild(btnBoth);

      const hasAnyReport = Boolean((item.cr && item.cr.filePath) || (item.sec && item.sec.filePath) || (item.perf && item.perf.filePath));

      if (hasAnyReport) {
        // Ack Button: only shown when NOT expanded
        if (!isExpanded && item.reviewStatus === 'pending') {
          const btnAck = document.createElement('button');
          btnAck.type = 'button';
          btnAck.className = 'audit-btn btn-ack';
          btnAck.textContent = '✓';
          let ackTitle = 'Offene Audit-Berichte als geprüft quittieren (aktualisiert Prüfstand auf aktuellen Commit)';
          btnAck.title = ackTitle;
          btnAck.addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'markAuditReviewed', project: item.project, reviewType: 'all' });
          });
          actWrap.appendChild(btnAck);
        }

        // Dispatch Button (Smart button: Option A with Default "Alle übergeben")
        const btnDispatch = document.createElement('button');
        btnDispatch.type = 'button';
        btnDispatch.className = 'audit-btn btn-dispatch';
        btnDispatch.textContent = '🚀 KI';
        btnDispatch.title = 'Befunde an Antigravity, Claude Code, Copilot oder Codex übergeben (quittiert automatisch)';
        btnDispatch.addEventListener('click', (e) => {
          e.stopPropagation();
          const existingReports = [item.sec && item.sec.filePath, item.cr && item.cr.filePath, item.perf && item.perf.filePath].filter(Boolean);
          if (existingReports.length > 1) {
            vscode.postMessage({ action: 'dispatchAuditPrompt', project: item.project });
          } else {
            vscode.postMessage({ action: 'dispatchAuditPrompt', project: item.project, reportPath: existingReports[0] });
          }
        });
        actWrap.appendChild(btnDispatch);

        // Delete Button
        const btnDelete = document.createElement('button');
        btnDelete.type = 'button';
        btnDelete.className = 'audit-btn btn-delete';
        btnDelete.textContent = '🗑️';
        btnDelete.title = 'Audit-Berichtsdateien von der Festplatte löschen';
        btnDelete.addEventListener('click', (e) => {
          e.stopPropagation();
          vscode.postMessage({ action: 'deleteAuditReport', project: item.project });
        });
        actWrap.appendChild(btnDelete);
      }

      tdActions.appendChild(actWrap);

      tr.appendChild(tdExpand);
      tr.appendChild(tdDaily);
      tr.appendChild(tdProject);
      tr.appendChild(tdCr);
      tr.appendChild(tdSec);
      tr.appendChild(tdPerf);
      tr.appendChild(tdReview);
      tr.appendChild(tdSummary);
      tr.appendChild(tdActions);

      // Row click toggles accordion
      tr.addEventListener('click', () => {
        if (auditsExpandedProjects.has(item.project)) {
          auditsExpandedProjects.delete(item.project);
        } else {
          auditsExpandedProjects.add(item.project);
        }
        renderAuditsView();
      });

      auditsTbody.appendChild(tr);

      // Accordion Detail Row
      if (isExpanded) {
        const detailTr = document.createElement('tr');
        detailTr.className = 'audit-detail-row';
        const detailTd = document.createElement('td');
        detailTd.colSpan = 9;

        const content = document.createElement('div');
        content.className = 'audit-detail-content';

        // Daily Audit Banner in Detail View
        const dailyBar = document.createElement('div');
        dailyBar.className = 'audit-detail-daily-bar';
        dailyBar.style.display = 'flex';
        dailyBar.style.alignItems = 'center';
        dailyBar.style.justifyContent = 'space-between';
        dailyBar.style.padding = '8px 12px';
        dailyBar.style.background = 'var(--vscode-editor-background)';
        dailyBar.style.border = '1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2))';
        dailyBar.style.borderRadius = '4px';
        dailyBar.style.marginBottom = '4px';

        const dailyLabel = document.createElement('label');
        dailyLabel.style.display = 'inline-flex';
        dailyLabel.style.alignItems = 'center';
        dailyLabel.style.gap = '8px';
        dailyLabel.style.cursor = 'pointer';
        dailyLabel.style.userSelect = 'none';

        const dailyCb = document.createElement('input');
        dailyCb.type = 'checkbox';
        dailyCb.checked = Boolean(item.dailyActive);
        dailyCb.style.cursor = 'pointer';

        const dailyTitle = document.createElement('span');
        dailyTitle.innerHTML = '<strong>📅 Nächtliches Daily Audit</strong> ' + (item.dailyActive ? '<span style="color: #4caf50; font-size: 11px; font-weight: 600;">(Aktiviert)</span>' : '<span style="opacity: 0.6; font-size: 11px;">(Deaktiviert)</span>');

        dailyLabel.appendChild(dailyCb);
        dailyLabel.appendChild(dailyTitle);

        const dailyDesc = document.createElement('span');
        dailyDesc.style.fontSize = '11.5px';
        dailyDesc.style.color = 'var(--vscode-descriptionForeground)';
        dailyDesc.textContent = 'Prüft dieses Projekt täglich um 04:30 Uhr auf Änderungen seit gestern';

        dailyCb.addEventListener('change', (e) => {
          e.stopPropagation();
          vscode.postMessage({ action: 'toggleDailyAudit', project: item.project, enabled: dailyCb.checked });
        });

        dailyBar.appendChild(dailyLabel);
        dailyBar.appendChild(dailyDesc);
        content.appendChild(dailyBar);

        const grid = document.createElement('div');
        grid.className = 'audit-detail-grid';

        // 1. Code Review Card
        const crCard = document.createElement('div');
        crCard.className = 'audit-detail-card';
        if (isCrRunning) {
          crCard.innerHTML =
            '<div class="audit-detail-card-title">' +
              '<span>🔍 Code-Review</span>' +
              '<span class="audit-badge badge-running"><span class="task-spinner-sm"></span><span>Läuft...</span><strong class="audit-live-duration" data-start="' + (item.startTime || Date.now()) + '">0s</strong></span>' +
            '</div>' +
            '<div class="audit-progress-bar"><div class="audit-progress-bar-fill"></div></div>' +
            '<div class="audit-detail-summary" style="margin-top: 8px;">Code-Review wird über <strong>' + escapeHtml(item.runningModel || auditsSelectedModel) + '</strong> (' + (cardScope === 'full' ? 'Komplett' : 'Diff') + ') analysiert...</div>' +
            '<div class="audit-detail-actions">' +
              '<button class="audit-btn btn-cancel btn-cancel-cr" title="Code-Review abbrechen">⏹ Abbrechen</button>' +
            '</div>';
          crCard.querySelector('.btn-cancel-cr').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'cancelAudit', project: item.project, mode: 'review' });
          });
        } else if (isCrQueued) {
          crCard.innerHTML =
            '<div class="audit-detail-card-title">' +
              '<span>🔍 Code-Review</span>' +
              '<span class="audit-badge badge-pending">⏳ Warteschlange (#' + (item.crQueuePosition || 1) + ')</span>' +
            '</div>' +
            '<div class="audit-detail-summary" style="margin-top: 8px;">Code-Review befindet sich an <strong>Position ' + (item.crQueuePosition || 1) + '</strong> der Warteschlange und startet automatisch.</div>' +
            '<div class="audit-detail-actions">' +
              '<button class="audit-btn btn-cancel btn-cancel-cr" title="Code-Review aus Warteschlange entfernen">✕ Warteschlange</button>' +
            '</div>';
          crCard.querySelector('.btn-cancel-cr').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'cancelAudit', project: item.project, mode: 'review' });
          });
        } else if (item.cr) {
          const crAckBadge = (item.crReviewStatus === 'reviewed')
            ? '<span class="audit-badge badge-reviewed" style="margin-left: 6px;" title="Code-Review geprüft am ' + escapeHtml(item.crReviewedAt || item.lastReviewedAt || '') + '">✓ Quittiert</span>'
            : '';
          const crAckBtn = (item.crReviewStatus === 'pending')
            ? '<button class="audit-btn btn-ack btn-ack-cr" title="Code-Review als geprüft quittieren">✓ Quittieren</button>'
            : '';
          crCard.innerHTML =
            '<div class="audit-detail-card-title">' +
              '<span>🔍 Code-Review</span>' +
              '<span class="audit-badge badge-' + (item.cr.status || 'never') + '">' + (item.cr.status === 'passed' ? '✅ Bestanden' : (item.cr.status === 'warning' ? '⚠️ Prüfbedarf' : '❌ Befunde')) + '</span>' +
              crAckBadge +
            '</div>' +
            '<div class="audit-detail-summary">' + escapeHtml(item.cr.summary || 'Keine Details') + '</div>' +
            '<div class="audit-detail-meta">' +
              '🕒 Scan: <strong>' + escapeHtml(item.cr.lastRun || '-') + '</strong> &middot; ' +
              'Modus: <strong>' + escapeHtml(item.cr.mode || '-') + '</strong> &middot; ' +
              'Modell: <strong>' + escapeHtml(item.cr.model || '-') + '</strong>' +
            '</div>' +
            '<div class="audit-detail-actions">' +
              '<button class="audit-btn btn-report btn-open-cr" title="Bericht öffnen">📄 Bericht öffnen</button>' +
              '<button class="audit-btn btn-review btn-start-cr"' + (isCrRunning || isCrQueued ? ' disabled' : '') + ' title="Code-Review neu starten">▶ Neu prüfen</button>' +
              '<button class="audit-btn btn-dispatch btn-dispatch-cr" title="Nur Code-Review an KI übergeben">🚀 An KI</button>' +
              '<button class="audit-btn btn-dismiss btn-dismiss-cr" title="Befund aus diesem Code-Review ignorieren (Dismissal Memory)">🚫 Ignorieren</button>' +
              crAckBtn +
              '<button class="audit-btn btn-delete btn-del-cr" title="Review-Bericht löschen">🗑️</button>' +
            '</div>';
          crCard.querySelector('.btn-open-cr').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'openAuditReport', reportPath: item.cr.filePath });
          });
          crCard.querySelector('.btn-start-cr').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'runProjectAudit', project: item.project, mode: 'review', diff: cardScope, model: auditsSelectedModel });
          });
          crCard.querySelector('.btn-dispatch-cr').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'dispatchAuditPrompt', project: item.project, reportPath: item.cr.filePath });
          });
          const btnDismissCr = crCard.querySelector('.btn-dismiss-cr');
          if (btnDismissCr) {
            btnDismissCr.addEventListener('click', (e) => {
              e.stopPropagation();
              const defTitle = (item.cr.summary && item.cr.summary !== 'Keine Details' && !item.cr.summary.startsWith('Bestanden')) ? item.cr.summary : '';
              vscode.postMessage({ action: 'promptAddAuditDismissal', project: item.project, defaultType: 'cr', defaultTitle: defTitle });
            });
          }
          const btnAckCr = crCard.querySelector('.btn-ack-cr');
          if (btnAckCr) {
            btnAckCr.addEventListener('click', (e) => {
              e.stopPropagation();
              vscode.postMessage({ action: 'markAuditReviewed', project: item.project, reviewType: 'cr' });
            });
          }
          crCard.querySelector('.btn-del-cr').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'deleteAuditReport', project: item.project, reportPath: item.cr.filePath });
          });
        } else {
          crCard.innerHTML =
            '<div class="audit-detail-card-title">' +
              '<span>🔍 Code-Review</span>' +
              '<span class="audit-badge badge-never">⚪ Nie</span>' +
            '</div>' +
            '<div class="audit-detail-summary" style="opacity: 0.7;">Bisher kein Code-Review durchgeführt.</div>' +
            '<div class="audit-detail-actions">' +
              '<button class="audit-btn btn-review btn-start-cr"' + (isCrRunning || isCrQueued ? ' disabled' : '') + '>▶ Code-Review starten</button>' +
            '</div>';
          crCard.querySelector('.btn-start-cr').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'runProjectAudit', project: item.project, mode: 'review', diff: cardScope, model: auditsSelectedModel });
          });
        }
        grid.appendChild(crCard);

        // 2. Security Audit Card
        const secCard = document.createElement('div');
        secCard.className = 'audit-detail-card';
        if (isSecRunning) {
          secCard.innerHTML =
            '<div class="audit-detail-card-title">' +
              '<span>🛡️ Security-Audit</span>' +
              '<span class="audit-badge badge-running"><span class="task-spinner-sm"></span><span>Läuft...</span><strong class="audit-live-duration" data-start="' + (item.startTime || Date.now()) + '">0s</strong></span>' +
            '</div>' +
            '<div class="audit-progress-bar"><div class="audit-progress-bar-fill"></div></div>' +
            '<div class="audit-detail-summary" style="margin-top: 8px;">Security-Audit wird über <strong>' + escapeHtml(item.runningModel || auditsSelectedModel) + '</strong> (' + (cardScope === 'full' ? 'Komplett' : 'Diff') + ') analysiert...</div>' +
            '<div class="audit-detail-actions">' +
              '<button class="audit-btn btn-cancel btn-cancel-sec" title="Security-Audit abbrechen">⏹ Abbrechen</button>' +
            '</div>';
          secCard.querySelector('.btn-cancel-sec').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'cancelAudit', project: item.project, mode: 'security' });
          });
        } else if (isSecQueued) {
          secCard.innerHTML =
            '<div class="audit-detail-card-title">' +
              '<span>🛡️ Security-Audit</span>' +
              '<span class="audit-badge badge-pending">⏳ Warteschlange (#' + (item.secQueuePosition || 1) + ')</span>' +
            '</div>' +
            '<div class="audit-detail-summary" style="margin-top: 8px;">Security-Audit befindet sich an <strong>Position ' + (item.secQueuePosition || 1) + '</strong> der Warteschlange und startet automatisch.</div>' +
            '<div class="audit-detail-actions">' +
              '<button class="audit-btn btn-cancel btn-cancel-sec" title="Security-Audit aus Warteschlange entfernen">✕ Warteschlange</button>' +
            '</div>';
          secCard.querySelector('.btn-cancel-sec').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'cancelAudit', project: item.project, mode: 'security' });
          });
        } else if (item.sec) {
          const secAckBadge = (item.secReviewStatus === 'reviewed')
            ? '<span class="audit-badge badge-reviewed" style="margin-left: 6px;" title="Security-Audit geprüft am ' + escapeHtml(item.secReviewedAt || item.lastReviewedAt || '') + '">✓ Quittiert</span>'
            : '';
          const secAckBtn = (item.secReviewStatus === 'pending')
            ? '<button class="audit-btn btn-ack btn-ack-sec" title="Security-Audit als geprüft quittieren">✓ Quittieren</button>'
            : '';
          secCard.innerHTML =
            '<div class="audit-detail-card-title">' +
              '<span>🛡️ Security-Audit</span>' +
              '<span class="audit-badge badge-' + (item.sec.status || 'never') + '">' + (item.sec.status === 'passed' ? '✅ Bestanden' : (item.sec.status === 'warning' ? '⚠️ Prüfbedarf' : '❌ Befunde')) + '</span>' +
              secAckBadge +
            '</div>' +
            '<div class="audit-detail-summary">' + escapeHtml(item.sec.summary || 'Keine Details') + '</div>' +
            '<div class="audit-detail-meta">' +
              '🕒 Scan: <strong>' + escapeHtml(item.sec.lastRun || '-') + '</strong> &middot; ' +
              'Modus: <strong>' + escapeHtml(item.sec.mode || '-') + '</strong> &middot; ' +
              'Modell: <strong>' + escapeHtml(item.sec.model || '-') + '</strong>' +
            '</div>' +
            '<div class="audit-detail-actions">' +
              '<button class="audit-btn btn-report btn-open-sec" title="Bericht öffnen">📄 Bericht öffnen</button>' +
              '<button class="audit-btn btn-security btn-start-sec"' + (isSecRunning || isSecQueued ? ' disabled' : '') + ' title="Security-Audit neu starten">🛡️ Neu prüfen</button>' +
              '<button class="audit-btn btn-dispatch btn-dispatch-sec" title="Nur Security-Audit an KI übergeben">🚀 An KI</button>' +
              '<button class="audit-btn btn-dismiss btn-dismiss-sec" title="Befund aus diesem Security-Audit ignorieren (Dismissal Memory)">🚫 Ignorieren</button>' +
              secAckBtn +
              '<button class="audit-btn btn-delete btn-del-sec" title="Security-Bericht löschen">🗑️</button>' +
            '</div>';
          secCard.querySelector('.btn-open-sec').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'openAuditReport', reportPath: item.sec.filePath });
          });
          secCard.querySelector('.btn-start-sec').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'runProjectAudit', project: item.project, mode: 'security', diff: cardScope, model: auditsSelectedModel });
          });
          secCard.querySelector('.btn-dispatch-sec').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'dispatchAuditPrompt', project: item.project, reportPath: item.sec.filePath });
          });
          const btnDismissSec = secCard.querySelector('.btn-dismiss-sec');
          if (btnDismissSec) {
            btnDismissSec.addEventListener('click', (e) => {
              e.stopPropagation();
              const defTitle = (item.sec.summary && item.sec.summary !== 'Keine Details' && !item.sec.summary.startsWith('Bestanden')) ? item.sec.summary : '';
              vscode.postMessage({ action: 'promptAddAuditDismissal', project: item.project, defaultType: 'sec', defaultTitle: defTitle });
            });
          }
          const btnAckSec = secCard.querySelector('.btn-ack-sec');
          if (btnAckSec) {
            btnAckSec.addEventListener('click', (e) => {
              e.stopPropagation();
              vscode.postMessage({ action: 'markAuditReviewed', project: item.project, reviewType: 'sec' });
            });
          }
          secCard.querySelector('.btn-del-sec').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'deleteAuditReport', project: item.project, reportPath: item.sec.filePath });
          });
        } else {
          secCard.innerHTML =
            '<div class="audit-detail-card-title">' +
              '<span>🛡️ Security-Audit</span>' +
              '<span class="audit-badge badge-never">⚪ Nie</span>' +
            '</div>' +
            '<div class="audit-detail-summary" style="opacity: 0.7;">Bisher kein Security-Audit durchgeführt.</div>' +
            '<div class="audit-detail-actions">' +
              '<button class="audit-btn btn-security btn-start-sec"' + (isSecRunning || isSecQueued ? ' disabled' : '') + '>🛡️ Security-Scan starten</button>' +
            '</div>';
          secCard.querySelector('.btn-start-sec').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'runProjectAudit', project: item.project, mode: 'security', diff: cardScope, model: auditsSelectedModel });
          });
        }
        grid.appendChild(secCard);

        // 3. Performance Review Card
        const perfCard = document.createElement('div');
        perfCard.className = 'audit-detail-card';
        if (isPerfRunning) {
          perfCard.innerHTML =
            '<div class="audit-detail-card-title">' +
              '<span>⚡ Performance-Review</span>' +
              '<span class="audit-badge badge-running"><span class="task-spinner-sm"></span><span>Läuft...</span><strong class="audit-live-duration" data-start="' + (item.startTime || Date.now()) + '">0s</strong></span>' +
            '</div>' +
            '<div class="audit-progress-bar"><div class="audit-progress-bar-fill"></div></div>' +
            '<div class="audit-detail-summary" style="margin-top: 8px;">Performance-Review wird über <strong>' + escapeHtml(item.runningModel || auditsSelectedModel) + '</strong> (' + (cardScope === 'full' ? 'Komplett' : 'Diff') + ') analysiert...</div>' +
            '<div class="audit-detail-actions">' +
              '<button class="audit-btn btn-cancel btn-cancel-perf" title="Performance-Review abbrechen">⏹ Abbrechen</button>' +
            '</div>';
          perfCard.querySelector('.btn-cancel-perf').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'cancelAudit', project: item.project, mode: 'perf' });
          });
        } else if (isPerfQueued) {
          perfCard.innerHTML =
            '<div class="audit-detail-card-title">' +
              '<span>⚡ Performance-Review</span>' +
              '<span class="audit-badge badge-pending">⏳ Warteschlange (#' + (item.perfQueuePosition || 1) + ')</span>' +
            '</div>' +
            '<div class="audit-detail-summary" style="margin-top: 8px;">Performance-Review befindet sich an <strong>Position ' + (item.perfQueuePosition || 1) + '</strong> der Warteschlange und startet automatisch.</div>' +
            '<div class="audit-detail-actions">' +
              '<button class="audit-btn btn-cancel btn-cancel-perf" title="Performance-Review aus Warteschlange entfernen">✕ Warteschlange</button>' +
            '</div>';
          perfCard.querySelector('.btn-cancel-perf').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'cancelAudit', project: item.project, mode: 'perf' });
          });
        } else if (item.perf) {
          const perfAckBadge = (item.perfReviewStatus === 'reviewed')
            ? '<span class="audit-badge badge-reviewed" style="margin-left: 6px;" title="Performance-Review geprüft am ' + escapeHtml(item.perfReviewedAt || item.lastReviewedAt || '') + '">✓ Quittiert</span>'
            : '';
          const perfAckBtn = (item.perfReviewStatus === 'pending')
            ? '<button class="audit-btn btn-ack btn-ack-perf" title="Performance-Review als geprüft quittieren">✓ Quittieren</button>'
            : '';
          perfCard.innerHTML =
            '<div class="audit-detail-card-title">' +
              '<span>⚡ Performance-Review</span>' +
              '<span class="audit-badge badge-' + (item.perf.status || 'never') + '">' + (item.perf.status === 'passed' ? '✅ Bestanden' : (item.perf.status === 'warning' ? '⚠️ Prüfbedarf' : '❌ Befunde')) + '</span>' +
              perfAckBadge +
            '</div>' +
            '<div class="audit-detail-summary">' + escapeHtml(item.perf.summary || 'Keine Details') + '</div>' +
            '<div class="audit-detail-meta">' +
              '🕒 Scan: <strong>' + escapeHtml(item.perf.lastRun || '-') + '</strong> &middot; ' +
              'Modus: <strong>' + escapeHtml(item.perf.mode || '-') + '</strong> &middot; ' +
              'Modell: <strong>' + escapeHtml(item.perf.model || '-') + '</strong>' +
            '</div>' +
            '<div class="audit-detail-actions">' +
              '<button class="audit-btn btn-report btn-open-perf" title="Bericht öffnen">📄 Bericht öffnen</button>' +
              '<button class="audit-btn btn-perf btn-start-perf"' + (isPerfRunning || isPerfQueued ? ' disabled' : '') + ' title="Performance-Review neu starten">⚡ Neu prüfen</button>' +
              '<button class="audit-btn btn-dispatch btn-dispatch-perf" title="Nur Performance-Review an KI übergeben">🚀 An KI</button>' +
              '<button class="audit-btn btn-dismiss btn-dismiss-perf" title="Befund aus diesem Performance-Review ignorieren (Dismissal Memory)">🚫 Ignorieren</button>' +
              perfAckBtn +
              '<button class="audit-btn btn-delete btn-del-perf" title="Performance-Bericht löschen">🗑️</button>' +
            '</div>';
          perfCard.querySelector('.btn-open-perf').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'openAuditReport', reportPath: item.perf.filePath });
          });
          perfCard.querySelector('.btn-start-perf').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'runProjectAudit', project: item.project, mode: 'perf', diff: cardScope, model: auditsSelectedModel });
          });
          perfCard.querySelector('.btn-dispatch-perf').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'dispatchAuditPrompt', project: item.project, reportPath: item.perf.filePath });
          });
          const btnDismissPerf = perfCard.querySelector('.btn-dismiss-perf');
          if (btnDismissPerf) {
            btnDismissPerf.addEventListener('click', (e) => {
              e.stopPropagation();
              const defTitle = (item.perf.summary && item.perf.summary !== 'Keine Details' && !item.perf.summary.startsWith('Bestanden')) ? item.perf.summary : '';
              vscode.postMessage({ action: 'promptAddAuditDismissal', project: item.project, defaultType: 'perf', defaultTitle: defTitle });
            });
          }
          const btnAckPerf = perfCard.querySelector('.btn-ack-perf');
          if (btnAckPerf) {
            btnAckPerf.addEventListener('click', (e) => {
              e.stopPropagation();
              vscode.postMessage({ action: 'markAuditReviewed', project: item.project, reviewType: 'perf' });
            });
          }
          perfCard.querySelector('.btn-del-perf').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'deleteAuditReport', project: item.project, reportPath: item.perf.filePath });
          });
        } else {
          perfCard.innerHTML =
            '<div class="audit-detail-card-title">' +
              '<span>⚡ Performance-Review</span>' +
              '<span class="audit-badge badge-never">⚪ Nie</span>' +
            '</div>' +
            '<div class="audit-detail-summary" style="opacity: 0.7;">Bisher kein Performance-Review durchgeführt.</div>' +
            '<div class="audit-detail-actions">' +
              '<button class="audit-btn btn-perf btn-start-perf"' + (isPerfRunning || isPerfQueued ? ' disabled' : '') + '>⚡ Performance-Review starten</button>' +
            '</div>';
          perfCard.querySelector('.btn-start-perf').addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'runProjectAudit', project: item.project, mode: 'perf', diff: cardScope, model: auditsSelectedModel });
          });
        }
        grid.appendChild(perfCard);
        content.appendChild(grid);

        // Combined footer actions (only cross-cutting actions: multiple reports)
        const dActions = document.createElement('div');
        dActions.className = 'audit-detail-actions';
        dActions.style.marginTop = '8px';

        const existingReportsCount = [item.cr, item.sec, item.perf].filter(Boolean).length;
        if (existingReportsCount > 1) {
          const dBtnBoth = document.createElement('button');
          dBtnBoth.className = 'audit-btn btn-dispatch';
          dBtnBoth.textContent = '📦 Alle Berichte zusammen an KI übergeben';
          dBtnBoth.addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ action: 'dispatchAuditPrompt', project: item.project });
          });
          dActions.appendChild(dBtnBoth);
        }

        const dBtnRunBoth = document.createElement('button');
        dBtnRunBoth.type = 'button';
        dBtnRunBoth.className = 'audit-btn btn-all';
        dBtnRunBoth.textContent = '⚡ Alle starten (Code+Sec+Perf)';
        dBtnRunBoth.title = 'Kombinierten Durchlauf (Code-Review, Security & Performance) für dieses Projekt starten';
        dBtnRunBoth.disabled = Boolean(isCrRunning || isCrQueued || isSecRunning || isSecQueued || isPerfRunning || isPerfQueued || item.isRunning || item.isQueued);
        dBtnRunBoth.addEventListener('click', (e) => {
          e.stopPropagation();
          vscode.postMessage({ action: 'runProjectAudit', project: item.project, mode: 'all', diff: cardScope, model: auditsSelectedModel });
        });
        dActions.appendChild(dBtnRunBoth);

        if (dActions.hasChildNodes()) {
          content.appendChild(dActions);
        }

        // 3. Dismissals Section (Dismissal Memory)
        const dismissals = Array.isArray(item.dismissals) ? item.dismissals : [];
        const dsmBar = document.createElement('div');
        dsmBar.className = 'audit-detail-dismissals-bar';
        dsmBar.style.marginTop = '10px';
        dsmBar.style.padding = '8px 12px';
        dsmBar.style.background = 'var(--vscode-editor-background)';
        dsmBar.style.border = '1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2))';
        dsmBar.style.borderRadius = '4px';

        const dsmHeader = document.createElement('div');
        dsmHeader.style.display = 'flex';
        dsmHeader.style.alignItems = 'center';
        dsmHeader.style.justifyContent = 'space-between';
        dsmHeader.style.marginBottom = dismissals.length > 0 ? '8px' : '0';

        const dsmTitle = document.createElement('div');
        dsmTitle.style.display = 'inline-flex';
        dsmTitle.style.alignItems = 'center';
        dsmTitle.style.gap = '8px';
        dsmTitle.innerHTML = '<strong>🛡️ Dismissal Memory</strong> <span style="font-size: 11px; opacity: 0.7;">(' + dismissals.length + ' ignorierte Befunde / False Positives)</span>';

        const dsmAddBtn = document.createElement('button');
        dsmAddBtn.type = 'button';
        dsmAddBtn.className = 'audit-btn';
        dsmAddBtn.textContent = '+ Befund ignorieren';
        dsmAddBtn.title = 'Neuen Befund oder False Positive für dieses Projekt als ignoriert hinterlegen';
        dsmAddBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          vscode.postMessage({ action: 'promptAddAuditDismissal', project: item.project, defaultType: 'all' });
        });

        dsmHeader.appendChild(dsmTitle);
        dsmHeader.appendChild(dsmAddBtn);
        dsmBar.appendChild(dsmHeader);

        if (dismissals.length > 0) {
          const dsmList = document.createElement('div');
          dsmList.className = 'audit-dismissals-list';
          dsmList.style.display = 'flex';
          dsmList.style.flexDirection = 'column';
          dsmList.style.gap = '6px';

          for (const d of dismissals) {
            const dRow = document.createElement('div');
            dRow.className = 'audit-dismissal-row';
            dRow.style.display = 'flex';
            dRow.style.alignItems = 'center';
            dRow.style.justifyContent = 'space-between';
            dRow.style.padding = '5px 8px';
            dRow.style.background = 'rgba(128, 128, 128, 0.08)';
            dRow.style.borderRadius = '3px';
            dRow.style.fontSize = '11.5px';

            const dLeft = document.createElement('div');
            dLeft.style.display = 'flex';
            dLeft.style.alignItems = 'center';
            dLeft.style.gap = '8px';
            dLeft.style.overflow = 'hidden';

            const dBadge = document.createElement('span');
            dBadge.className = 'audit-badge badge-reviewed';
            dBadge.style.fontSize = '10px';
            dBadge.style.padding = '1px 5px';
            dBadge.textContent = String(d.type || 'all').toUpperCase();

            const dInfo = document.createElement('div');
            const locStr = d.file ? (' &middot; <code style="font-size: 11px;">' + escapeHtml(d.file + (d.line ? ':' + d.line : '')) + '</code>') : '';
            dInfo.innerHTML = '<strong>' + escapeHtml(d.title || 'Befund') + '</strong>' + locStr +
              '<div style="font-size: 11px; opacity: 0.7; margin-top: 1px;">Grund: ' + escapeHtml(d.reason || '-') + (d.createdAt ? ' &middot; ' + escapeHtml(d.createdAt) : '') + '</div>';

            dLeft.appendChild(dBadge);
            dLeft.appendChild(dInfo);

            const dDelBtn = document.createElement('button');
            dDelBtn.type = 'button';
            dDelBtn.className = 'audit-btn btn-delete';
            dDelBtn.textContent = '🗑️';
            dDelBtn.title = 'Ignorierten Befund wieder aktivieren';
            dDelBtn.style.padding = '2px 6px';
            dDelBtn.style.fontSize = '11px';
            dDelBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              vscode.postMessage({ action: 'removeAuditDismissal', project: item.project, dismissalId: d.id });
            });

            dRow.appendChild(dLeft);
            dRow.appendChild(dDelBtn);
            dsmList.appendChild(dRow);
          }
          dsmBar.appendChild(dsmList);
        } else {
          const dsmEmpty = document.createElement('div');
          dsmEmpty.style.fontSize = '11.5px';
          dsmEmpty.style.opacity = '0.6';
          dsmEmpty.style.paddingTop = '4px';
          dsmEmpty.textContent = 'Keine ignorierten Befunde für dieses Projekt hinterlegt.';
          dsmBar.appendChild(dsmEmpty);
        }

        content.appendChild(dsmBar);
        detailTd.appendChild(content);
        detailTr.appendChild(detailTd);
        auditsTbody.appendChild(detailTr);
      }
    }
  }

  if (auditsScopeDiffBtn) {
    auditsScopeDiffBtn.addEventListener('click', () => {
      auditsGlobalScope = 'unstaged';
      auditsProjectScope.clear();
      auditsScopeDiffBtn.classList.add('active');
      if (auditsScopeFullBtn) auditsScopeFullBtn.classList.remove('active');
      renderAuditsView();
    });
  }
  if (auditsScopeFullBtn) {
    auditsScopeFullBtn.addEventListener('click', () => {
      auditsGlobalScope = 'full';
      auditsProjectScope.clear();
      auditsScopeFullBtn.classList.add('active');
      if (auditsScopeDiffBtn) auditsScopeDiffBtn.classList.remove('active');
      renderAuditsView();
    });
  }

  if (auditsRefreshBtn) {
    auditsRefreshBtn.addEventListener('click', () => {
      auditsLoading = true;
      renderAuditsView();
      vscode.postMessage({ action: 'requestAudits' });
    });
  }
  if (auditsSearchInput) {
    auditsSearchInput.addEventListener('input', () => {
      auditsSearch = auditsSearchInput.value.trim();
      renderAuditsView();
    });
  }

  function formatAuditLiveDuration(ms) {
    if (isNaN(ms) || ms < 0) ms = 0;
    const totalSec = Math.floor(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    if (m === 0) return s + 's';
    return m + 'm ' + (s < 10 ? '0' : '') + s + 's';
  }

  function tickAuditLiveDurations() {
    const els = document.querySelectorAll('.audit-live-duration, .jenkins-live-duration');
    if (!els || els.length === 0) return;
    const now = Date.now();
    for (const el of els) {
      const start = Number(el.getAttribute('data-start'));
      if (start && !isNaN(start)) {
        el.textContent = formatAuditLiveDuration(now - start);
      }
    }
    for (const bar of document.querySelectorAll('.jenkins-live-progress')) {
      const start = Number(bar.getAttribute('data-start'));
      const estimate = Number(bar.getAttribute('data-estimate'));
      if (start && estimate && bar.firstChild) bar.firstChild.style.width = Math.min(100, (now - start) / estimate * 100) + '%';
    }
  }

  setInterval(tickAuditLiveDurations, 1000);

  function updateLogsBadge(failedCount) {
    cachedFailedTasksCount = failedCount;
    if (!logsTabBadge) return;
    if (failedCount > 0) {
      logsTabBadge.textContent = '⚠️ ' + failedCount;
      logsTabBadge.style.display = 'inline-flex';
      logsTabBadge.title = failedCount + ' Task(s) fehlgeschlagen!';
    } else {
      logsTabBadge.style.display = 'none';
      logsTabBadge.textContent = '0';
    }
  }

  function colorizeLogLine(line) {
    const esc = escapeHtml(line);
    if (!esc.trim()) return '';
    if (esc.startsWith('===') || esc.startsWith('---')) {
      return '<span class="log-line-hdr">' + esc + '</span>';
    }
    if (/fehler|error|critical|exception/i.test(esc)) {
      return '<span class="log-line-err">' + esc + '</span>';
    }
    if (/warnung|warning/i.test(esc)) {
      return '<span class="log-line-warn">' + esc + '</span>';
    }
    if (/erfolgreich|success/i.test(esc)) {
      return '<span class="log-line-ok">' + esc + '</span>';
    }
    return esc;
  }

  function selectActiveLog(name) {
    if (!name) return;
    activeLogName = name;
    userWantsAutoscroll = true;
    if (logsAutoscroll) logsAutoscroll.checked = true;
    vscode.postMessage({ action: 'requestLogs', logName: activeLogName });
  }

  function formatTimeHM(str) {
    if (!str) return '-';
    return String(str).replace(/(\b\d{1,2}:\d{2}):\d{2}\b/g, '$1');
  }

  function renderActiveLogContent() {
    if (!cachedActiveLog) return;
    if (logMetaPath) {
      logMetaPath.textContent = cachedActiveLog.fullPath || ('.agents/reports/' + cachedActiveLog.name);
    }
    if (logMetaStats) {
      logMetaStats.textContent = 'Größe: ' + (cachedActiveLog.sizeFormatted || '0 B') + ' · Zuletzt geändert: ' + (cachedActiveLog.lastModified || '-');
    }
    if (logConsoleContent) {
      const isNewLog = renderedLogName !== cachedActiveLog.name;
      const isContentChanged = isNewLog || renderedLogContent !== cachedActiveLog.content;

      if (isContentChanged) {
        const lines = (cachedActiveLog.content || '').split('\\n');
        const formatted = lines.map(colorizeLogLine).join('\\n');

        const wasAtBottom = logConsoleContainer
          ? (logConsoleContainer.scrollHeight - logConsoleContainer.scrollTop - logConsoleContainer.clientHeight <= 40)
          : true;
        const prevScrollTop = logConsoleContainer ? logConsoleContainer.scrollTop : 0;

        logConsoleContent.innerHTML = formatted || '<span style="color: var(--vscode-descriptionForeground);">Log-Datei ist leer.</span>';

        renderedLogName = cachedActiveLog.name;
        renderedLogContent = cachedActiveLog.content;

        if (isNewLog) {
          userWantsAutoscroll = true;
          if (logsAutoscroll) logsAutoscroll.checked = true;
          if (logConsoleContainer) {
            logConsoleContainer.scrollTop = logConsoleContainer.scrollHeight;
          }
        } else {
          if (userWantsAutoscroll && wasAtBottom && logConsoleContainer) {
            logConsoleContainer.scrollTop = logConsoleContainer.scrollHeight;
          } else if (logConsoleContainer) {
            logConsoleContainer.scrollTop = prevScrollTop;
          }
        }
      }
    }
  }

  function renderLogsView() {
    // 1. Render Tasks Table
    if (logsTasksTbody) {
      if (cachedLogsTasks.length === 0) {
        logsTasksTbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--vscode-descriptionForeground); padding: 16px;">Keine Windows-Aufgaben gefunden.</td></tr>';
      } else {
        let rowsHtml = '';
        for (const t of cachedLogsTasks) {
          let statusPillClass = 'never';
          let statusIcon = '⚪';
          if (t.status === 'success') {
            statusPillClass = 'success';
            statusIcon = '✓';
          } else if (t.status === 'failed') {
            statusPillClass = 'failed';
            statusIcon = '✕';
          } else if (t.status === 'running') {
            statusPillClass = 'running';
            statusIcon = '⏳';
          }

          rowsHtml += '<tr>' +
            '<td><strong>' + escapeHtml(t.displayName || t.taskName) + '</strong><br><span style="font-size: 11px; color: var(--vscode-descriptionForeground); font-family: Consolas, monospace;">\\\\' + escapeHtml(t.taskName) + '</span></td>' +
            '<td>' + escapeHtml(formatTimeHM(t.schedule || '-')) + '</td>' +
            '<td><span style="font-size: 12px; font-weight: 500;">' + escapeHtml(t.state || '-') + '</span></td>' +
            '<td>' + escapeHtml(formatTimeHM(t.lastRun || '-')) + '</td>' +
            '<td><span class="logs-status-pill ' + statusPillClass + '">' + statusIcon + ' ' + escapeHtml(t.statusLabel || t.lastResult) + '</span></td>' +
            '<td>' + escapeHtml(formatTimeHM(t.nextRun || '-')) + '</td>' +
            '<td style="text-align: right; white-space: nowrap;">' +
              '<button class="history-filter-btn btn-run-scheduled-task" data-task-name="' + escapeHtml(t.taskName) + '" title="Task jetzt sofort im Hintergrund ausführen" style="margin-right: 6px;">▶ Ausführen</button>' +
              (t.associatedLog ? '<button class="history-filter-btn btn-view-task-log" data-log-name="' + escapeHtml(t.associatedLog) + '" title="Log-Datei dieser Aufgabe anzeigen">📄 Log</button>' : '') +
            '</td>' +
          '</tr>';
        }
        logsTasksTbody.innerHTML = rowsHtml;

        logsTasksTbody.querySelectorAll('.btn-run-scheduled-task').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const taskName = btn.getAttribute('data-task-name');
            btn.disabled = true;
            btn.textContent = '⏳ Startet...';
            vscode.postMessage({ action: 'runScheduledTask', taskName, logName: activeLogName });
            setTimeout(() => {
              btn.disabled = false;
              btn.textContent = '▶ Ausführen';
            }, 3000);
          });
        });

        logsTasksTbody.querySelectorAll('.btn-view-task-log').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const logName = btn.getAttribute('data-log-name');
            selectActiveLog(logName);
          });
        });
      }
    }

    if (logsTasksSummary) {
      if (cachedFailedTasksCount > 0) {
        logsTasksSummary.innerHTML = '<span style="color: #ef5350; font-weight: bold;">⚠️ ' + cachedFailedTasksCount + ' Aufgabe(n) fehlgeschlagen</span>';
      } else {
        logsTasksSummary.innerHTML = '<span style="color: #81c784;">✓ Alle Aufgaben betriebsbereit</span>';
      }
    }

    // 2. Render Log Selector Pills
    if (logPillsWrap) {
      let pillsHtml = '';
      for (const log of cachedLogFiles) {
        const isActive = log.name === activeLogName;
        let icon = '📄';
        if (log.name.includes('backup')) icon = '☁️';
        else if (log.name.includes('audit')) icon = '🛡️';

        let badgeHtml = '';
        if (log.hasErrors) {
          badgeHtml = '<span class="log-pill-badge">' + log.errorCount + ' Fehler</span>';
        } else if (log.sizeFormatted && log.sizeFormatted !== '0 B') {
          badgeHtml = '<span style="font-size: 11px; opacity: 0.75;">' + escapeHtml(log.sizeFormatted) + '</span>';
        }

        pillsHtml += '<button class="log-pill-btn' + (isActive ? ' active' : '') + '" data-log-name="' + escapeHtml(log.name) + '">' +
          icon + ' ' + escapeHtml(log.name) + ' ' + badgeHtml +
        '</button>';
      }
      logPillsWrap.innerHTML = pillsHtml;

      logPillsWrap.querySelectorAll('.log-pill-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const name = btn.getAttribute('data-log-name');
          selectActiveLog(name);
        });
      });
    }

    // 3. Render Active Log Content & Meta
    renderActiveLogContent();
  }

  if (logsRefreshBtn) {
    logsRefreshBtn.addEventListener('click', () => {
      vscode.postMessage({ action: 'requestLogs', logName: activeLogName });
    });
  }
  if (logsOpenEditorBtn) {
    logsOpenEditorBtn.addEventListener('click', () => {
      vscode.postMessage({ action: 'openLogInEditor', logName: activeLogName });
    });
  }
  if (logsClearBtn) {
    logsClearBtn.addEventListener('click', () => {
      vscode.postMessage({ action: 'clearLog', logName: activeLogName });
    });
  }

  if (logConsoleContainer && logsAutoscroll) {
    logsAutoscroll.addEventListener('change', () => {
      userWantsAutoscroll = logsAutoscroll.checked;
      if (userWantsAutoscroll) {
        logConsoleContainer.scrollTop = logConsoleContainer.scrollHeight;
      }
    });

    logConsoleContainer.addEventListener('scroll', () => {
      const threshold = 40;
      const isAtBottom = logConsoleContainer.scrollHeight - logConsoleContainer.scrollTop - logConsoleContainer.clientHeight <= threshold;
      if (!isAtBottom) {
        userWantsAutoscroll = false;
        if (logsAutoscroll.checked) {
          logsAutoscroll.checked = false;
        }
      } else {
        userWantsAutoscroll = true;
        if (!logsAutoscroll.checked) {
          logsAutoscroll.checked = true;
        }
      }
    });
  }

  analyseFilterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      currentAnalyseFilter = btn.getAttribute('data-filter') || 'all';
      analyseFilterBtns.forEach((b) => b.classList.toggle('active', b === btn));
      vscode.postMessage({ action: 'setAnalyseFilter', filter: currentAnalyseFilter });
      renderAnalyseView();
    });
  });

  analyseScopeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      currentAnalyseScope = btn.getAttribute('data-scope') || 'today';
      analyseScopeBtns.forEach((b) => b.classList.toggle('active', b === btn));
      vscode.postMessage({ action: 'setAnalyseScope', scope: currentAnalyseScope });
      renderAnalyseView();
    });
  });

  function formatActiveDuration(minutes) {
    if (!minutes || minutes < 1) return '0 Min.';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h === 0) return m + ' Min.';
    return h + 'h ' + (m < 10 ? '0' : '') + m + 'm';
  }

  function renderAnalyseView() {
    const aLoader = document.getElementById('analyse-loader');
    const aContent = document.getElementById('analyse-content');
    if (!cachedAnalytics) {
      if (aLoader) aLoader.style.display = 'flex';
      if (aContent) aContent.style.display = 'none';
      return;
    }
    if (aLoader) aLoader.style.display = 'none';
    if (aContent) aContent.style.display = 'flex';

    const providerData = cachedAnalytics[currentAnalyseFilter] || cachedAnalytics.all;
    if (!providerData) return;
    const data = providerData[currentAnalyseScope] || providerData.today;
    if (!data) return;

    const s = data.summary || {};
    document.getElementById('kpi-total-tokens').textContent = formatTokens(s.totalTokens);
    document.getElementById('kpi-input-tokens').textContent = formatTokens(s.inputTokens);
    document.getElementById('kpi-output-tokens').textContent = formatTokens(s.outputTokens);
    document.getElementById('kpi-cache-tokens').textContent = formatTokens(s.cacheReadTokens);

    document.getElementById('kpi-cost').textContent = formatCurrency(s.estimatedCost);
    document.getElementById('kpi-claude-cost').textContent = formatCurrency(s.claudeCost);
    document.getElementById('kpi-agy-cost').textContent = formatCurrency(s.antigravityCost);
    const copilotCostEl = document.getElementById('kpi-copilot-cost');
    if (copilotCostEl) copilotCostEl.textContent = formatCurrency(s.copilotCost || 0);
    const codexCostEl = document.getElementById('kpi-codex-cost');
    if (codexCostEl) codexCostEl.textContent = formatCurrency(s.codexCost || 0);
    const clineCostEl = document.getElementById('kpi-cline-cost');
    if (clineCostEl) clineCostEl.textContent = formatCurrency(s.clineCost || 0);

    document.getElementById('kpi-cache-rate').textContent = (s.cacheHitRate || 0) + '%';
    document.getElementById('kpi-cache-reads').textContent = formatTokens(s.cacheReadTokens);
    document.getElementById('kpi-cache-writes').textContent = formatTokens(s.cacheWriteTokens);

    document.getElementById('kpi-active-time').textContent = formatActiveDuration(s.activeMinutes);
    document.getElementById('kpi-turns-count').textContent = (s.turnsCount || 0) + ' Turns';
    document.getElementById('kpi-sessions-val').textContent = (s.sessionsCount || 0) + ' Sessions';
    document.getElementById('kpi-sessions-count').textContent = (s.sessionsCount || 0) + ' Sessions';

    // Scope-dependent titles and labels
    const scopeTitles = {
      today: {
        tokens: 'Tokens Heute (Gesamt)',
        chart: 'Stündlicher Verlauf Heute (00:00 - 23:00)',
        chartIcon: '⚡',
        sessions: 'Aktive Sessions Heute',
        nettoNote: 'Netto = Input + Output (ohne Cache-Read)'
      },
      '7d': {
        tokens: 'Tokens Letzte 7 Tage',
        chart: 'Täglicher Verlauf der letzten 7 Tage',
        chartIcon: '📅',
        sessions: 'Sessions in 7 Tagen',
        nettoNote: 'Netto = Input + Output (ohne Cache-Read)'
      },
      '30d': {
        tokens: 'Tokens Letzte 30 Tage',
        chart: 'Täglicher Verlauf der letzten 30 Tage',
        chartIcon: '🗓️',
        sessions: 'Sessions in 30 Tagen',
        nettoNote: 'Netto = Input + Output (ohne Cache-Read)'
      }
    };
    const titles = scopeTitles[currentAnalyseScope] || scopeTitles.today;

    const elTotalTokensTitle = document.getElementById('kpi-total-tokens-title');
    if (elTotalTokensTitle) elTotalTokensTitle.textContent = titles.tokens;

    const elChartTitle = document.getElementById('chart-title-text');
    if (elChartTitle) elChartTitle.textContent = titles.chart;

    const elChartIcon = document.querySelector('.chart-title-icon');
    if (elChartIcon) elChartIcon.textContent = titles.chartIcon;

    const elSessionsLabel = document.getElementById('kpi-sessions-label');
    if (elSessionsLabel) elSessionsLabel.textContent = titles.sessions;

    const elNettoNote = document.getElementById('kpi-netto-note');
    if (elNettoNote) elNettoNote.textContent = titles.nettoNote;

    const elModelCount = document.getElementById('model-count-label');
    if (elModelCount) {
      elModelCount.textContent = (data.models || []).length + ' aktiv';
    }

    const elProjCount = document.getElementById('proj-count-label');
    if (elProjCount) {
      elProjCount.textContent = (data.projects || []).length + ' aktiv';
    }

    const elProjTitle = document.getElementById('proj-card-title');
    if (elProjTitle) {
      if (currentAnalyseScope === 'today') elProjTitle.textContent = 'Projekt-Verbrauch Heute';
      else if (currentAnalyseScope === '7d') elProjTitle.textContent = 'Projekt-Verbrauch (Letzte 7 Tage)';
      else if (currentAnalyseScope === '30d') elProjTitle.textContent = 'Projekt-Verbrauch (Letzte 30 Tage)';
    }

    const elToolsCount = document.getElementById('tools-count-label');
    if (elToolsCount) {
      const calls = (data.tools && data.tools.totalCalls) || 0;
      elToolsCount.textContent = calls > 0 ? (calls.toLocaleString('de-DE') + ' Tool-Aufrufe') : 'Keine Aufrufe';
    }

    renderTimelineChart(data.timeline || [], data.maxTimelineTokens || 1, data.timelineType || 'hourly', currentAnalyseScope);
    renderModelsList(data.models || []);
    renderToolsAndContent(data.tools || {}, data.content || {}, currentAnalyseScope);
    renderApprovals(data.approvals, data.timeline || [], currentAnalyseScope);
    renderProjectsTable(data.projects || []);
  }

  let currentChartMode = 'all'; // 'all' or 'net'

  const btnChartModeAll = document.getElementById('btn-chart-mode-all');
  const btnChartModeNet = document.getElementById('btn-chart-mode-net');
  const legendCacheDot = document.getElementById('legend-cache-dot');

  if (btnChartModeAll && btnChartModeNet) {
    btnChartModeAll.addEventListener('click', () => {
      currentChartMode = 'all';
      btnChartModeAll.classList.add('active');
      btnChartModeNet.classList.remove('active');
      if (legendCacheDot) legendCacheDot.style.display = 'inline-flex';
      renderAnalyseView();
    });
    btnChartModeNet.addEventListener('click', () => {
      currentChartMode = 'net';
      btnChartModeNet.classList.add('active');
      btnChartModeAll.classList.remove('active');
      if (legendCacheDot) legendCacheDot.style.display = 'none';
      renderAnalyseView();
    });
  }

  function renderTimelineChart(timeline, maxTimelineTokens, timelineType, scope) {
    const container = document.getElementById('chart-svg-container');
    const xAxis = document.getElementById('chart-x-axis');
    if (!container || !xAxis) return;

    const w = 960;
    const h = 130;
    const chartH = 118; // maximum bar height
    const yBase = 126;  // baseline axis

    const isNet = currentChartMode === 'net';

    let max = 1000;
    if (isNet) {
      for (const d of (timeline || [])) {
        const net = (d.inputTokens || 0) + (d.outputTokens || 0);
        if (net > max) max = net;
      }
    } else {
      max = Math.max(maxTimelineTokens || 1, 1000);
    }

    let svgInner = '';

    // Subtle horizontal dashed guide lines
    for (let step = 1; step <= 3; step++) {
      const y = Math.round(yBase - (chartH * (step / 4)));
      svgInner += '<line x1="0" y1="' + y + '" x2="' + w + '" y2="' + y + '" stroke="rgba(128,128,128,0.14)" stroke-dasharray="3,3" />';
    }

    // Baseline axis line
    svgInner += '<line x1="0" y1="' + yBase + '" x2="' + w + '" y2="' + yBase + '" stroke="var(--vscode-widget-border, rgba(128,128,128,0.3))" stroke-width="1" />';

    const count = (timeline && timeline.length) ? timeline.length : 1;
    const slotW = w / count;
    const barW = scope === '7d' ? 52 : (scope === '30d' ? 18 : 20);

    for (let i = 0; i < count; i++) {
      const cx = Math.round(i * slotW + slotW / 2);
      const bx = Math.round(cx - barW / 2);
      const d = (timeline && timeline[i]) || { inputTokens: 0, outputTokens: 0, cacheTokens: 0, totalTokens: 0, turns: 0, cost: 0, label: '' };

      const inTok = d.inputTokens || 0;
      const outTok = d.outputTokens || 0;
      const cacheTok = isNet ? 0 : (d.cacheTokens || 0);
      const activeTok = isNet ? (inTok + outTok) : (d.totalTokens || (inTok + outTok + cacheTok));

      if (activeTok > 0) {
        const totalBarH = Math.min(chartH, Math.max(4, Math.round((activeTok / max) * chartH)));

        let inH = 0;
        let outH = 0;
        let cacheH = 0;

        if (isNet) {
          inH = inTok > 0 ? Math.max(2, Math.round((inTok / activeTok) * totalBarH)) : 0;
          outH = outTok > 0 ? Math.max(2, totalBarH - inH) : 0;
        } else {
          inH = inTok > 0 ? Math.max(3, Math.round((inTok / activeTok) * totalBarH)) : 0;
          outH = outTok > 0 ? Math.max(3, Math.round((outTok / activeTok) * totalBarH)) : 0;
          cacheH = cacheTok > 0 ? Math.max(2, totalBarH - inH - outH) : 0;
        }

        const yIn = yBase - inH;
        const yCache = yIn - cacheH;
        const yOut = yCache - outH;

        const timeTitle = d.fullDateLabel || (d.label + (scope === 'today' ? ' Uhr' : ''));
        const tip = timeTitle + ': ' + (d.turns || 0) + ' Turns · ' +
          formatTokens(d.totalTokens) + ' Tokens' +
          ' (' + formatTokens(inTok) + ' In · ' + formatTokens(outTok) + ' Out · ' + formatTokens(d.cacheTokens || 0) + ' Cache) · ' +
          formatCurrency(d.cost);

        svgInner += '<g class="bar-group">';
        svgInner += '<title>' + escapeHtml(tip) + '</title>';
        if (inH > 0) svgInner += '<rect x="' + bx + '" y="' + yIn + '" width="' + barW + '" height="' + inH + '" fill="var(--vscode-charts-blue, #70a9ff)" rx="1" />';
        if (cacheH > 0) svgInner += '<rect x="' + bx + '" y="' + yCache + '" width="' + barW + '" height="' + cacheH + '" fill="#10b981" rx="1" />';
        if (outH > 0) svgInner += '<rect x="' + bx + '" y="' + yOut + '" width="' + barW + '" height="' + outH + '" fill="#f26522" rx="1" />';
        svgInner += '<rect x="' + Math.max(0, bx - 4) + '" y="0" width="' + (barW + 8) + '" height="' + yBase + '" fill="transparent" />';
        svgInner += '</g>';
      }

      // Tick marks on baseline
      if (scope === 'today') {
        if (i % 2 === 0) {
          const tickX = Math.round(i * slotW);
          svgInner += '<line x1="' + tickX + '" y1="' + yBase + '" x2="' + tickX + '" y2="' + (yBase + 4) + '" stroke="rgba(128,128,128,0.4)" />';
        }
      } else if (scope === '7d') {
        svgInner += '<line x1="' + cx + '" y1="' + yBase + '" x2="' + cx + '" y2="' + (yBase + 4) + '" stroke="rgba(128,128,128,0.4)" />';
      } else {
        // 30d
        if (i % 5 === 0 || i === (count - 1)) {
          svgInner += '<line x1="' + cx + '" y1="' + yBase + '" x2="' + cx + '" y2="' + (yBase + 4) + '" stroke="rgba(128,128,128,0.4)" />';
        }
      }
    }

    if (scope === 'today') {
      // Final tick mark at 24:00 (right edge)
      svgInner += '<line x1="' + w + '" y1="' + yBase + '" x2="' + w + '" y2="' + (yBase + 4) + '" stroke="rgba(128,128,128,0.4)" />';
    }

    container.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="100%" preserveAspectRatio="none" style="width: 100%; height: 100%; display: block; overflow: hidden;">' + svgInner + '</svg>';

    // X-Axis labels
    let xLabels = '';
    if (scope === 'today') {
      xAxis.style.justifyContent = 'space-between';
      for (let i = 0; i <= 24; i += 2) {
        xLabels += '<span>' + String(i).padStart(2, '0') + ':00</span>';
      }
    } else if (scope === '7d') {
      xAxis.style.justifyContent = 'space-between';
      for (let i = 0; i < count; i++) {
        const item = timeline[i] || {};
        xLabels += '<span style="flex: 1; text-align: center; font-size: 12px; font-weight: 500;">' + escapeHtml(item.label || '') + '</span>';
      }
    } else {
      // 30d
      xAxis.style.justifyContent = 'space-between';
      for (let i = 0; i < count; i++) {
        const item = timeline[i] || {};
        const show = (i % 5 === 0) || (i === count - 1);
        xLabels += '<span style="flex: 1; text-align: center; font-size: 11.5px;">' + (show ? escapeHtml(item.label || '') : '&nbsp;') + '</span>';
      }
    }
    xAxis.innerHTML = xLabels;
  }

  function renderHourlyChart(hourly, maxHourlyTokens) {
    renderTimelineChart(hourly, maxHourlyTokens, 'hourly', 'today');
  }

  function renderModelsList(models) {
    const container = document.getElementById('model-list');
    if (!container) return;
    const validModels = (models || []).filter((m) => m.tokens > 0 && m.name !== '<synthetic>');
    if (validModels.length === 0) {
      container.innerHTML = '<div style="opacity: 0.6; font-style: italic; font-size: 12px; padding: 12px 0;">Keine Modell-Aktivität im gewählten Zeitraum</div>';
      return;
    }
    container.innerHTML = validModels.map((m) => {
      const isClaude = m.provider === 'claude';
      const isCopilot = m.provider === 'copilot';
      const isCodex = m.provider === 'codex';
      const isCline = m.provider === 'cline';
      const color = isCline ? '#388bfd' : (isCodex ? '#10a37f' : (isClaude ? '#f26522' : (isCopilot ? '#10b981' : '#4285f4')));
      const icon = isCline ? ICONS.cline : (isCodex ? ICONS.codex : (isClaude ? ICONS.claude : (isCopilot ? ICONS.copilot : ICONS.antigravity)));
      const displayName = friendlyModel(m.name) || m.name;
      return '<div class="model-row">' +
        '<div class="model-meta">' +
          '<span class="model-name"><span class="prov-badge ' + m.provider + '">' + icon + '</span> ' + escapeHtml(displayName) + '</span>' +
          '<span class="model-stat">' + formatTokens(m.tokens) + ' Tokens · ' + formatCurrency(m.cost) + ' (' + m.percent + '%)</span>' +
        '</div>' +
        '<div class="model-bar-track">' +
          '<div class="model-bar-fill ' + m.provider + '" style="width: ' + Math.max(3, m.percent) + '%; background-color: ' + color + ';"></div>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  function renderToolsAndContent(tools, content, scope) {
    const listEl = document.getElementById('tool-list');
    const trackEl = document.getElementById('token-comp-track');
    const legendEl = document.getElementById('token-comp-legend');
    const totalEl = document.getElementById('token-comp-total');

    if (listEl) {
      const categories = (tools && tools.categories) || [];
      const activeCats = categories.filter((c) => c.count > 0);
      if (activeCats.length === 0) {
        listEl.innerHTML = '<div style="opacity: 0.6; font-style: italic; font-size: 12.5px; padding: 10px 0;">Keine Tool-Aufrufe im gewählten Zeitraum</div>';
      } else {
        const topTools = (tools && tools.topTools) || [];
        listEl.innerHTML = activeCats.map((c) => {
          const catTop = topTools.filter((t) => t.category === c.key);
          const tip = catTop.length > 0
            ? (c.label + ' (' + c.count + ' Aufrufe): ' + catTop.map((t) => t.name + ': ' + t.count).join(' · '))
            : (c.label + ': ' + c.count + ' Aufrufe');
          return '<div class="tool-row" title="' + escapeHtml(tip) + '">' +
            '<div class="tool-meta">' +
              '<span class="tool-name">' + c.icon + ' ' + escapeHtml(c.label) + '</span>' +
              '<span class="tool-stat">' + c.count.toLocaleString('de-DE') + ' (' + c.percent + '%)</span>' +
            '</div>' +
            '<div class="tool-bar-track">' +
              '<div class="tool-bar-fill" style="width: ' + Math.max(2, c.percent) + '%; background-color: ' + c.color + ';"></div>' +
            '</div>' +
          '</div>';
        }).join('');
      }
    }

  if (totalEl) {
    const tot = (content && content.totalTokens) || 0;
    totalEl.textContent = formatTokens(tot) + ' Gesamt';
  }

  if (trackEl && legendEl) {
    const inTok = (content && content.inputTokens) || 0;
    const outTok = (content && content.outputTokens) || 0;
    const cacheReadTok = (content && content.cacheReadTokens) || 0;
    const cacheWriteTok = (content && content.cacheWriteTokens) || 0;
    const totTok = (content && content.totalTokens) || 0;

    if (totTok === 0) {
      trackEl.innerHTML = '<div style="width: 100%; height: 100%; background: rgba(128,128,128,0.15); border-radius: 6px;"></div>';
      legendEl.innerHTML = '<span style="opacity: 0.6; font-style: italic; font-size: 12px;">Keine Token-Aktivität</span>';
    } else {
      const pctIn = content.inputPercent || 0;
      const pctOut = content.outputPercent || 0;
      const pctCacheRead = content.cacheReadPercent || 0;
      const pctCacheWrite = content.cacheWritePercent || 0;

      let segsHtml = '';
      if (pctIn > 0) {
        segsHtml += '<div class="token-comp-seg" style="width: ' + pctIn + '%; background: var(--vscode-charts-blue, #70a9ff);" title="Input: ' + formatTokens(inTok) + ' (' + pctIn + '%)"></div>';
      }
      if (pctCacheRead > 0) {
        segsHtml += '<div class="token-comp-seg" style="width: ' + pctCacheRead + '%; background: #10b981;" title="Cache Read: ' + formatTokens(cacheReadTok) + ' (' + pctCacheRead + '%)"></div>';
      }
      if (pctCacheWrite > 0) {
        segsHtml += '<div class="token-comp-seg" style="width: ' + pctCacheWrite + '%; background: #8b5cf6;" title="Cache Write: ' + formatTokens(cacheWriteTok) + ' (' + pctCacheWrite + '%)"></div>';
      }
      if (pctOut > 0) {
        segsHtml += '<div class="token-comp-seg" style="width: ' + pctOut + '%; background: #f26522;" title="Output / Thinking: ' + formatTokens(outTok) + ' (' + pctOut + '%)"></div>';
      }
      trackEl.innerHTML = segsHtml;

      let legendHtml = '';
      legendHtml += '<span class="token-comp-item"><span class="token-comp-dot" style="background: var(--vscode-charts-blue, #70a9ff);"></span> Input: ' + pctIn + '% (' + formatTokens(inTok) + ')</span>';
      legendHtml += '<span class="token-comp-item"><span class="token-comp-dot" style="background: #f26522;"></span> Output: ' + pctOut + '% (' + formatTokens(outTok) + ')</span>';
      if (cacheReadTok > 0) {
        legendHtml += '<span class="token-comp-item"><span class="token-comp-dot" style="background: #10b981;"></span> Cache Read: ' + pctCacheRead + '% (' + formatTokens(cacheReadTok) + ')</span>';
      }
      if (cacheWriteTok > 0) {
        legendHtml += '<span class="token-comp-item"><span class="token-comp-dot" style="background: #8b5cf6;"></span> Cache Write: ' + pctCacheWrite + '% (' + formatTokens(cacheWriteTok) + ')</span>';
      }
      if (content && content.thinkingTurns > 0) {
        legendHtml += '<span class="token-comp-item" style="color: #e5c07b; font-weight: 500;">⚡ ' + content.thinkingTurns + ' Turns mit Thinking</span>';
      }
      legendEl.innerHTML = legendHtml;
    }
  }
}

// Read-only subcommands are preselected for the autoApprove rule; everything else must be opted in.
const SAFE_SUBCOMMANDS = new Set([
  'git status', 'git diff', 'git log', 'git show', 'git blame', 'git ls-files', 'git ls-tree', 'git rev-parse', 'git describe', 'git shortlog',
  'npm ls', 'npm list', 'npm outdated', 'npm view', 'npm info',
  'docker ps', 'docker images', 'docker logs', 'docker inspect', 'docker version', 'docker info',
  'kubectl get', 'kubectl describe', 'kubectl logs', 'kubectl version', 'kubectl explain',
  'pip list', 'pip show', 'pip freeze',
  'winget list', 'winget search', 'winget show',
  'choco list', 'choco search', 'choco info'
]);
const MAX_VISIBLE_SUBS = 5;
const subSelection = new Map();   // "git push" -> true/false (überschreibt Default)
let approvalCommands = [];        // letzte topCommands, Basis für Re-Render & Klicks
let approvalAllCommands = [];     // ungekürzte Liste für den Export

function isSubSelected(cmd, sub) {
  const key = cmd + ' ' + sub;
  return subSelection.has(key) ? subSelection.get(key) : SAFE_SUBCOMMANDS.has(key);
}

function buildAutoApproveRule(c) {
  // Backslash via char code: this script lives inside a template literal.
  const bs = String.fromCharCode(92);
  let pattern;
  if (c.hasSubcommands) {
    const picked = (c.subs || []).slice(0, MAX_VISIBLE_SUBS).filter((s) => isSubSelected(c.name, s.name)).map((s) => s.re);
    if (picked.length === 0) return '';
    pattern = '/^' + c.re + bs + 's+(' + picked.join('|') + ')' + bs + 'b/i';
  } else {
    pattern = '/^' + c.re + bs + 'b/i';
  }
  return JSON.stringify(pattern) + ': true';
}

function renderApprovalCommands() {
  const commandsList = document.getElementById('approvals-commands');
  if (!commandsList) return;
  if (!approvalCommands || approvalCommands.length === 0) {
    commandsList.innerHTML = '<div style="opacity: 0.6; font-size: 12px; font-style: italic; padding: 6px 0;">Keine Einträge</div>';
    return;
  }
  let html = '';
  for (let ci = 0; ci < approvalCommands.length; ci++) {
    const c = approvalCommands[ci];
    const rule = buildAutoApproveRule(c);
    let btnTitle;
    if (rule) {
      if (c.hasSubcommands) {
        btnTitle = 'autoApprove-Regel für ausgewählte Unterbefehle kopieren:\\n' + rule;
      } else {
        btnTitle = 'Achtung: Gibt alle Aufrufe von ' + c.name + ' ohne Nachfrage frei!\\nIn settings.json unter chat.tools.terminal.autoApprove einfügen:\\n' + rule;
      }
    } else {
      btnTitle = 'Keine Regel verfügbar (mindestens einen Unterbefehl auswählen)';
    }

    html += '<div class="tool-row">' +
      '<div class="tool-meta">' +
        '<span class="tool-name font-mono">' + escapeHtml(c.name) + '</span>' +
        '<span class="cmd-actions">' +
          '<span class="tool-count font-mono">' + c.count.toLocaleString('de-DE') + ' (' + c.percent + '%)</span>' +
          '<button class="cmd-rule-btn" data-ci="' + ci + '"' + (rule ? '' : ' disabled') + ' title="' + escapeHtml(btnTitle) + '">Regel kopieren</button>' +
        '</span>' +
      '</div>' +
      '<div class="tool-bar-track">' +
        '<div class="tool-bar-fill" style="width: ' + c.percent + '%; background: #10b981;"></div>' +
      '</div>';

    if (c.subs && c.subs.length > 0) {
      const visible = c.subs.slice(0, MAX_VISIBLE_SUBS);
      const remaining = c.subs.slice(MAX_VISIBLE_SUBS);
      html += '<div class="cmd-subs">';
      for (let si = 0; si < visible.length; si++) {
        const s = visible[si];
        const selected = isSubSelected(c.name, s.name);
        const subTitle = (selected ? 'Aus Regel ausschließen: ' : 'In Regel aufnehmen: ') + c.name + ' ' + s.name;
        html += '<button class="cmd-sub' + (selected ? '' : ' off') + '" data-ci="' + ci + '" data-si="' + si + '" title="' + escapeHtml(subTitle) + '">' +
          escapeHtml(s.name) + '<span class="count">' + s.count.toLocaleString('de-DE') + '</span>' +
        '</button>';
      }
      if (remaining.length > 0) {
        const moreTitle = remaining.map((s) => s.name + ' ' + s.count.toLocaleString('de-DE')).join(', ');
        html += '<span class="cmd-sub-more" title="' + escapeHtml(moreTitle) + '">+' + remaining.length + '</span>';
      }
      html += '</div>';
    }

    html += '</div>';
  }
  commandsList.innerHTML = html;
}

const approvalsCommandsEl = document.getElementById('approvals-commands');
if (approvalsCommandsEl) {
  approvalsCommandsEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-ci]');
    if (!btn) return;
    const c = approvalCommands[Number(btn.dataset.ci)];
    if (!c) return;
    if (btn.classList.contains('cmd-sub')) {
      const s = (c.subs || [])[Number(btn.dataset.si)];
      if (!s) return;
      subSelection.set(c.name + ' ' + s.name, !isSubSelected(c.name, s.name));
      renderApprovalCommands();
      return;
    }
    const rule = buildAutoApproveRule(c);
    if (!rule) return;
    navigator.clipboard.writeText(rule).then(() => {
      btn.textContent = '✓ Kopiert';
      setTimeout(() => { btn.textContent = 'Regel kopieren'; }, 1200);
    });
  });
}

const approvalsExportBtn = document.getElementById('approvals-export-btn');
if (approvalsExportBtn) {
  approvalsExportBtn.addEventListener('click', () => {
    const rows = [];
    for (const c of approvalAllCommands) {
      const subs = c.hasSubcommands ? (c.subs || []) : [];
      if (subs.length === 0) {
        rows.push({ cmd: c.name, sub: '', count: c.count, safe: false });
      } else {
        for (const s of subs) {
          rows.push({ cmd: c.name, sub: s.name, count: s.count, safe: SAFE_SUBCOMMANDS.has(c.name + ' ' + s.name) });
        }
      }
    }
    vscode.postMessage({ action: 'exportApprovalCommands', rows });
  });
}

function renderApprovals(a, timeline, scope) {
  const card = document.getElementById('approvals-card');
  if (!card) return;
  const sub = document.getElementById('approvals-sub');
  const track = document.getElementById('approvals-track');
  const legend = document.getElementById('approvals-legend');
  const toolsList = document.getElementById('approvals-tools');
  const commandsList = document.getElementById('approvals-commands');
  const timelineEl = document.getElementById('approvals-timeline');
  const timelineTitle = document.getElementById('approvals-timeline-title');

  if (timelineTitle) {
    timelineTitle.textContent = scope === 'today' ? 'Manuelle Freigaben pro Stunde (Heute)' : 'Manuelle Freigaben pro Tag';
  }

  if (!a || a.total === 0) {
    if (sub) sub.textContent = 'Keine Freigabe-Daten (nur GitHub Copilot)';
    if (track) track.innerHTML = '';
    if (legend) legend.innerHTML = '<span style="opacity: 0.6; font-size: 12px; font-style: italic;">Keine Copilot-Tool-Freigaben im gewählten Zeitraum erfasst</span>';
    if (toolsList) toolsList.innerHTML = '<div style="opacity: 0.6; font-size: 12px; font-style: italic; padding: 6px 0;">Keine Einträge</div>';
    approvalCommands = [];
    approvalAllCommands = [];
    if (commandsList) commandsList.innerHTML = '<div style="opacity: 0.6; font-size: 12px; font-style: italic; padding: 6px 0;">Keine Einträge</div>';
    if (timelineEl) timelineEl.innerHTML = '';
    return;
  }

  const manual = a.manual || 0;
  const needed = a.needed || 0;
  const manualPct = a.manualPercent || 0;
  if (sub) {
    sub.textContent = manual.toLocaleString('de-DE') + ' manuell · ' + manualPct + '% der ' + needed.toLocaleString('de-DE') + ' freigabepflichtigen Aufrufe';
  }

  // Segmente: Manuell erlaubt #f59e0b, Gemerkt #10b981, Per Einstellung #3b82f6, Abgelehnt #f48771, Übersprungen #64748b
  const segs = [
    { label: 'Manuell erlaubt', count: a.manual || 0, color: '#f59e0b' },
    { label: 'Gemerkt', count: a.remembered || 0, color: '#10b981', title: 'Session: ' + (a.rememberedSession || 0) + ', Workspace: ' + (a.rememberedWorkspace || 0) + ', Profil: ' + (a.rememberedProfile || 0) },
    { label: 'Per Einstellung', count: a.setting || 0, color: '#3b82f6' },
    { label: 'Abgelehnt', count: a.denied || 0, color: '#f48771' },
    { label: 'Übersprungen', count: a.skipped || 0, color: '#64748b' }
  ].filter((s) => s.count > 0);

  if (track) {
    track.innerHTML = segs.map((s) => {
      const pct = needed > 0 ? (s.count / needed) * 100 : 0;
      return '<div class="token-comp-seg" style="width: ' + pct + '%; background: ' + s.color + ';" title="' + escapeHtml(s.label) + ': ' + s.count.toLocaleString('de-DE') + (s.title ? ' (' + escapeHtml(s.title) + ')' : '') + '"></div>';
    }).join('');
  }

  if (legend) {
    let legHtml = segs.map((s) => {
      const pct = needed > 0 ? Math.round((s.count / needed) * 100) : 0;
      return '<div class="token-comp-item">' +
        '<span class="token-comp-dot" style="background: ' + s.color + ';"></span>' +
        '<span class="token-comp-name">' + escapeHtml(s.label) + ':</span>' +
        '<span class="token-comp-val font-mono">' + s.count.toLocaleString('de-DE') + ' (' + pct + '%)</span>' +
      '</div>';
    }).join('');
    if (a.notNeeded > 0) {
      legHtml += '<div class="token-comp-item" style="opacity: 0.6;">' +
        '<span class="token-comp-dot" style="background: rgba(128,128,128,0.4);"></span>' +
        '<span class="token-comp-name">Ohne Freigabe:</span>' +
        '<span class="token-comp-val font-mono">' + a.notNeeded.toLocaleString('de-DE') + '</span>' +
      '</div>';
    }
    legend.innerHTML = legHtml;
  }

  // Top Tools
  if (toolsList) {
    if (!a.topTools || a.topTools.length === 0) {
      toolsList.innerHTML = '<div style="opacity: 0.6; font-size: 12px; font-style: italic; padding: 6px 0;">Keine Einträge</div>';
    } else {
      toolsList.innerHTML = a.topTools.map((t) => {
        return '<div class="tool-row">' +
          '<div class="tool-meta">' +
            '<span class="tool-name font-mono">' + escapeHtml(t.name) + '</span>' +
            '<span class="tool-count font-mono">' + t.count.toLocaleString('de-DE') + ' (' + t.percent + '%)</span>' +
          '</div>' +
          '<div class="tool-bar-track">' +
            '<div class="tool-bar-fill" style="width: ' + t.percent + '%; background: #f59e0b;"></div>' +
          '</div>' +
        '</div>';
      }).join('');
    }
  }

  // Top Commands
  approvalCommands = a.topCommands || [];
  approvalAllCommands = a.allCommands || approvalCommands;
  renderApprovalCommands();

  // Timeline Verlauf
  if (timelineEl) {
    const slots = timeline || [];
    const maxVal = Math.max(...slots.map((s) => s.manualApprovals || 0), 1);
    timelineEl.innerHTML = slots.map((s) => {
      const val = s.manualApprovals || 0;
      const hPct = val > 0 ? Math.max(8, Math.round((val / maxVal) * 100)) : 4;
      const bg = val > 0 ? '#f59e0b' : 'rgba(128,128,128,0.2)';
      const tip = (s.fullDateLabel || s.label) + ': ' + val.toLocaleString('de-DE') + ' manuelle Freigaben';
      return '<div style="flex: 1; height: ' + hPct + '%; background: ' + bg + '; border-radius: 2px 2px 0 0;" title="' + escapeHtml(tip) + '"></div>';
    }).join('');
  }
}

function renderProjectsTable(projects) {
  const tbody = document.getElementById('proj-table-body');
  if (!tbody) return;
  if (!projects || projects.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="opacity: 0.6; font-style: italic; padding: 12px 0;">Keine Projekt-Aktivität im gewählten Zeitraum</td></tr>';
    return;
  }
  tbody.innerHTML = (projects || []).map((p) => {
    const apprVal = typeof p.manualApprovals === 'number' && p.manualApprovals > 0 ? p.manualApprovals.toLocaleString('de-DE') : '–';
    return '<tr>' +
      '<td><span class="project-badge" style="font-size: 12.5px; padding: 2px 8px;" title="' + escapeHtml(p.name) + '">📁 ' + escapeHtml(projLabel(p.name)) + '</span></td>' +
      '<td>' + p.sessionsCount + '</td>' +
      '<td>' + p.turns + '</td>' +
      '<td class="font-mono">' + apprVal + '</td>' +
      '<td class="font-mono">' + formatTokens(p.tokens) + '</td>' +
      '<td class="font-mono" style="color: #4ec9b0; font-weight: 600;">' + formatCurrency(p.cost) + '</td>' +
    '</tr>';
  }).join('');
}

  // History Tab Logic & Event Listeners
  const historyFilterBtns = document.querySelectorAll('.history-filter-btn[data-range]');
  historyFilterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      historyRange = btn.getAttribute('data-range') || 'all';
      historyFilterBtns.forEach((b) => b.classList.toggle('active', b === btn));
      historyPage = 1;
      renderHistoryView();
    });
  });

  const historyProviderBtns = document.querySelectorAll('.history-provider-btn');
  historyProviderBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      historyProvider = btn.getAttribute('data-provider') || 'all';
      historyProviderBtns.forEach((b) => b.classList.toggle('active', b === btn));
      historyPage = 1;
      renderHistoryView();
    });
  });

  const historyStatusSelect = document.getElementById('history-status-select');
  if (historyStatusSelect) {
    historyStatusSelect.addEventListener('change', () => {
      historyStatus = historyStatusSelect.value || 'all';
      historyPage = 1;
      renderHistoryView();
    });
  }

  const historyProjectSelect = document.getElementById('history-project-select');
  if (historyProjectSelect) {
    historyProjectSelect.addEventListener('change', () => {
      historyProject = historyProjectSelect.value || 'all';
      historyPage = 1;
      renderHistoryView();
    });
  }

  const historySearchInput = document.getElementById('history-search-input');
  const historySearchClear = document.getElementById('history-search-clear');
  if (historySearchInput) {
    let histDebounce = null;
    historySearchInput.addEventListener('input', () => {
      historySearch = historySearchInput.value.trim().toLowerCase();
      if (historySearchClear) historySearchClear.style.display = historySearch ? 'block' : 'none';
      clearTimeout(histDebounce);
      histDebounce = setTimeout(() => {
        historyPage = 1;
        renderHistoryView();
      }, 150);
    });
  }
  if (historySearchClear) {
    historySearchClear.addEventListener('click', () => {
      historySearchInput.value = '';
      historySearch = '';
      historySearchClear.style.display = 'none';
      historyPage = 1;
      renderHistoryView();
      historySearchInput.focus();
    });
  }

  const histFirstPage = document.getElementById('history-first-page');
  if (histFirstPage) {
    histFirstPage.addEventListener('click', () => {
      historyPage = 1;
      renderHistoryView();
    });
  }
  const histPrevPage = document.getElementById('history-prev-page');
  if (histPrevPage) {
    histPrevPage.addEventListener('click', () => {
      if (historyPage > 1) {
        historyPage--;
        renderHistoryView();
      }
    });
  }
  const histNextPage = document.getElementById('history-next-page');
  if (histNextPage) {
    histNextPage.addEventListener('click', () => {
      historyPage++;
      renderHistoryView();
    });
  }
  const histLastPage = document.getElementById('history-last-page');
  if (histLastPage) {
    histLastPage.addEventListener('click', () => {
      historyPage = 999999;
      renderHistoryView();
    });
  }
  const histPageSize = document.getElementById('history-page-size');
  if (histPageSize) {
    histPageSize.value = String(historyPageSize);
    histPageSize.addEventListener('change', () => {
      historyPageSize = parseInt(histPageSize.value, 10) || 25;
      historyPage = 1;
      renderHistoryView();
      vscode.postMessage({ action: 'updateHistoryPageSize', pageSize: historyPageSize });
    });
  }

  const historySortHeaders = document.querySelectorAll('.history-table th.sortable');
  historySortHeaders.forEach((th) => {
    th.addEventListener('click', () => {
      const sortKey = th.getAttribute('data-sort');
      if (historySortKey === sortKey) {
        historySortAsc = !historySortAsc;
      } else {
        historySortKey = sortKey;
        historySortAsc = (sortKey === 'title' || sortKey === 'project' || sortKey === 'model');
      }
      updateHistorySortIcons();
      renderHistoryView();
    });
  });

  function updateHistorySortIcons() {
    historySortHeaders.forEach((th) => {
      const key = th.getAttribute('data-sort');
      const iconSpan = th.querySelector('.sort-icon');
      if (!iconSpan) return;
      if (key === historySortKey) {
        iconSpan.textContent = historySortAsc ? '▲' : '▼';
      } else {
        iconSpan.textContent = '';
      }
    });
  }

  function formatHistoryTime(ms) {
    if (!ms) return '-';
    const d = new Date(ms);
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();
    const pad = (n) => String(n).padStart(2, '0');
    const time = pad(d.getHours()) + ':' + pad(d.getMinutes());
    if (isToday) return 'Heute ' + time;
    return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '. ' + time;
  }

  function formatDurationMs(ms) {
    if (!ms || ms < 1000) return '0s';
    const s = Math.floor(ms / 1000);
    if (s < 60) return s + 's';
    const m = Math.floor(s / 60);
    if (m < 60) return m + 'm';
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return h + 'h ' + (rm > 0 ? (rm < 10 ? '0' : '') + rm + 'm' : '');
  }

  function renderHistoryView() {
    const hLoader = document.getElementById('history-loader');
    const hContent = document.getElementById('history-content');
    if (!cachedHistory) {
      if (hLoader) hLoader.style.display = 'flex';
      if (hContent) hContent.style.display = 'none';
      return;
    }
    if (hLoader) hLoader.style.display = 'none';
    if (hContent) hContent.style.display = 'flex';

    if (historyProjectSelect) {
      const currentSelected = historyProjectSelect.value || 'all';
      const projects = Array.from(new Set(cachedHistory.map((s) => s.project || 'ROOT')))
        .sort((a, b) => projLabel(a).localeCompare(projLabel(b), undefined, { sensitivity: 'base', numeric: true }));
      let optHtml = '<option value="all">Alle Projekte</option>';
      for (const p of projects) {
        optHtml += '<option value="' + escapeHtml(p) + '">' + escapeHtml(projLabel(p)) + '</option>';
      }
      historyProjectSelect.innerHTML = optHtml;
      historyProjectSelect.value = currentSelected;
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();
    const start7d = todayMs - 6 * 24 * 3600 * 1000;
    const start30d = todayMs - 29 * 24 * 3600 * 1000;

    const terms = historySearch.split(/\s+/).filter(Boolean);

    let filtered = cachedHistory.filter((s) => {
      const ts = s.statusUpdatedAt || s.startedAt || 0;
      if (historyRange === 'today' && ts < todayMs) return false;
      if (historyRange === '7d' && ts < start7d) return false;
      if (historyRange === '30d' && ts < start30d) return false;

      if (historyProvider !== 'all' && s.provider !== historyProvider) return false;
      if (historyStatus !== 'all' && s.displayState !== historyStatus) return false;
      if (historyProject !== 'all' && (s.project || 'ROOT') !== historyProject) return false;

      if (terms.length > 0) {
        const haystack = [
          s.title || '',
          s.ticket || '',
          s.sessionId || '',
          s.project || '',
          s.lastPrompt || '',
          s.cwd || '',
          s.primaryModel || '',
          s.provider || ''
        ].join(' ').toLowerCase();
        if (!terms.every((t) => haystack.includes(t))) return false;
      }
      return true;
    });

    const countBadge = document.getElementById('history-count-badge');
    if (countBadge) {
      countBadge.textContent = filtered.length + ' von ' + cachedHistory.length + ' Sessions';
    }

    filtered.sort((a, b) => {
      let cmp = 0;
      switch (historySortKey) {
        case 'time':
          cmp = (a.statusUpdatedAt || a.startedAt || 0) - (b.statusUpdatedAt || b.startedAt || 0);
          break;
        case 'title':
          cmp = (a.title || '').localeCompare(b.title || '');
          break;
        case 'project':
          cmp = (a.project || '').localeCompare(b.project || '');
          break;
        case 'model':
          cmp = (a.primaryModel || '').localeCompare(b.primaryModel || '');
          break;
        case 'status': {
          const order = { waiting: 0, busy: 1, bookmarked: 2, idle: 3, done: 4 };
          cmp = (order[a.displayState] ?? 5) - (order[b.displayState] ?? 5);
          break;
        }
        case 'cost':
          cmp = (a.totalCost || 0) - (b.totalCost || 0);
          break;
        case 'tokens':
          cmp = (a.totalTokens || 0) - (b.totalTokens || 0);
          break;
        case 'cache': {
          const valA = typeof a.cacheRatio === 'number' ? a.cacheRatio : -1;
          const valB = typeof b.cacheRatio === 'number' ? b.cacheRatio : -1;
          cmp = valA - valB;
          break;
        }
        case 'diff': {
          const valA = (typeof a.linesAdded === 'number' || typeof a.linesRemoved === 'number')
            ? ((a.linesAdded || 0) + (a.linesRemoved || 0))
            : -1;
          const valB = (typeof b.linesAdded === 'number' || typeof b.linesRemoved === 'number')
            ? ((b.linesAdded || 0) + (b.linesRemoved || 0))
            : -1;
          cmp = valA - valB;
          break;
        }
        case 'turns':
          cmp = (a.turnsCount || 0) - (b.turnsCount || 0);
          break;
        case 'duration':
          cmp = (a.durationMs || 0) - (b.durationMs || 0);
          break;
        default:
          cmp = (a.statusUpdatedAt || a.startedAt || 0) - (b.statusUpdatedAt || b.startedAt || 0);
          break;
      }
      return historySortAsc ? cmp : -cmp;
    });

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / historyPageSize));
    if (historyPage > totalPages) historyPage = totalPages;
    if (historyPage < 1) historyPage = 1;

    const startIdx = (historyPage - 1) * historyPageSize;
    const endIdx = Math.min(totalCount, startIdx + historyPageSize);
    const paged = filtered.slice(startIdx, endIdx);
    const paginationEl = document.getElementById('history-pagination');
    const firstBtn = document.getElementById('history-first-page');
    const prevBtn = document.getElementById('history-prev-page');
    const nextBtn = document.getElementById('history-next-page');
    const lastBtn = document.getElementById('history-last-page');
    const pageInfoEl = document.getElementById('history-page-info');
    const pageSummaryEl = document.getElementById('history-page-summary');
    if (paginationEl) {
      if (totalCount > 0) {
        paginationEl.style.display = 'flex';
        if (pageInfoEl) pageInfoEl.textContent = 'Seite ' + historyPage + ' von ' + totalPages;
        if (pageSummaryEl) pageSummaryEl.textContent = 'Zeige ' + (startIdx + 1) + '–' + endIdx + ' von ' + totalCount + ' Sessions';
        if (firstBtn) firstBtn.disabled = historyPage <= 1;
        if (prevBtn) prevBtn.disabled = historyPage <= 1;
        if (nextBtn) nextBtn.disabled = historyPage >= totalPages;
        if (lastBtn) lastBtn.disabled = historyPage >= totalPages;
      } else {
        paginationEl.style.display = 'none';
      }
    }

    const tbody = document.getElementById('history-table-body');
    if (!tbody) return;

    if (paged.length === 0) {
      tbody.innerHTML = '<tr><td colspan="12" style="text-align:center; padding:32px 0; opacity:0.6; font-style:italic;">Keine Sessions gefunden, die den gewählten Filtern entsprechen.</td></tr>';
      return;
    }

    const stateLabels = {
      waiting: 'Wartet auf dich',
      busy: 'Arbeitet',
      bookmarked: 'Gemerkt',
      idle: 'Fertig',
      done: 'Erledigt'
    };

    let rowsHtml = '';
    for (const s of paged) {
      const isExpanded = historyExpandedId === s.sessionId;
      const provIcon = ICONS[s.provider] || '';
      const modelName = friendlyModel(s.primaryModel || '');
      const stateLabel = stateLabels[s.displayState] || s.displayState;
      const formattedTime = formatHistoryTime(s.statusUpdatedAt || s.startedAt);
      const formattedCost = formatCurrency(s.totalCost);
      const formattedTokens = formatTokens(s.totalTokens);
      const hasCache = typeof s.cacheRatio === 'number';
      const cachePercent = hasCache ? s.cacheRatio + '%' : '–';
      const totalInputTokens = (s.inputTokens || 0) + (s.cacheReadTokens || 0) + (s.cacheWriteTokens || 0);
      const cacheTitle = hasCache
        ? 'Cache-Effizienz (Hit-Rate): ' + s.cacheRatio + '% (' + formatTokens(s.cacheReadTokens) + ' Cache-Read von ' + formatTokens(totalInputTokens) + ' Input-Tokens)'
        : 'Keine Cache-Metriken für diesen Anbieter verfügbar';
      const formattedDuration = formatDurationMs(s.durationMs);
      const shortId = (s.sessionId || '').slice(0, 8);

      const isDone = s.displayState === 'done';
      const doneAction = isDone ? 'unmarkDone' : 'markDone';
      const doneIcon = isDone ? '↩️' : '✅';
      const doneTitle = isDone ? 'Wieder aktiv markieren' : 'Als erledigt markieren';

      const bmAction = 'toggleBookmark';
      const bmIcon = s.isBookmarked ? '⭐' : '🔖';
      const bmTitle = s.isBookmarked ? 'Nicht mehr merken' : 'Session merken';

      const hasTicket = Boolean(s.ticket);
      const jiraBtnClass = 'col-action-btn jira-btn ' + (hasTicket ? 'jira-active' : 'jira-inactive');
      const jiraBtnTitle = hasTicket
        ? 'JIRA: ' + escapeHtml(s.ticket) + ' öffnen (Shift-Klick zum Ändern oder Löschen)'
        : 'JIRA-Ticket zuweisen...';

      let diffHtml = '<span class="diff-tag na">–</span>';
      let diffTitle = 'Keine Diff-Daten verfügbar';
      if (typeof s.linesAdded === 'number' || typeof s.linesRemoved === 'number') {
        const added = s.linesAdded || 0;
        const removed = s.linesRemoved || 0;
        const net = added - removed;
        const netStr = (net >= 0 ? '+' : '') + net;
        const sourceLabel = s.diffSource === 'claude'
          ? 'Nativ aus Claude-Transkript'
          : (s.diffSource === 'codex'
            ? 'Aus Codex apply_patch'
            : (s.diffSource === 'cline'
              ? 'Aus Cline-Transkript'
              : (s.diffSource === 'antigravity' ? 'Aus Antigravity-Transkript' : '')));
        diffTitle = 'Diff: +' + added + ' / -' + removed + ' Zeilen (Netto: ' + netStr + ')' + (sourceLabel ? ' • ' + sourceLabel : '');

        if (added === 0 && removed === 0) {
          diffHtml = '<span class="diff-tag zero">±0</span>';
        } else {
          diffHtml = '<span class="diff-tag added">+' + added + '</span> <span class="diff-tag removed">-' + removed + '</span>';
        }
      }

      rowsHtml += '<tr class="history-row' + (isExpanded ? ' expanded' : '') + '" data-id="' + escapeHtml(s.sessionId) + '" title="Klicken für Details">' +
        '<td style="white-space:nowrap; font-size:12px; opacity:0.85;">' + formattedTime + '</td>' +
        '<td>' +
          '<div class="col-title-wrap">' +
            '<div class="col-title-main">' +
              '<span class="col-title-expand" style="' + (isExpanded ? 'transform:rotate(90deg);' : '') + '">▸</span>' +
              '<span title="' + escapeHtml(s.title || '') + '">' + escapeHtml(s.title || 'Ohne Titel') + '</span>' +
              (s.ticket ? ' <span class="col-jira-pill" data-action="openJira" data-session-id="' + escapeHtml(s.sessionId) + '" title="JIRA: ' + escapeHtml(s.ticket) + ' im Browser öffnen (Shift-Klick zum Ändern oder Löschen)">' + ICONS.jira + ' ' + escapeHtml(s.ticket) + '</span>' : '') +
            '</div>' +
            '<div class="col-title-sub">' +
              '<span>' + shortId + '</span>' +
              (s.lastPrompt ? ' &middot; <i>' + escapeHtml(s.lastPrompt.slice(0, 60)) + (s.lastPrompt.length > 60 ? '…' : '') + '</i>' : '') +
            '</div>' +
          '</div>' +
        '</td>' +
        '<td><span class="project-badge' + (s.project === 'Nicht zugewiesen' ? ' unassigned' : '') + '" style="font-size:12px; padding:2px 7px; cursor:pointer;" data-action="assignProject" data-session-id="' + escapeHtml(s.sessionId) + '" title="' + (s.project === 'Nicht zugewiesen' ? 'Session noch keinem Projekt zugewiesen (Klicken zum Zuweisen)' : 'Projekt zuweisen / ändern (aktuell: ' + escapeHtml(s.project || 'ROOT') + ')') + '">📁 ' + escapeHtml(projLabel(s.project || 'ROOT')) + '</span></td>' +
        '<td>' +
          '<div class="col-provider-model">' +
            provIcon +
            '<span class="col-model-name">' + escapeHtml(modelName || s.provider) + '</span>' +
          '</div>' +
        '</td>' +
        '<td class="text-center">' +
          '<span class="status-badge status-' + escapeHtml(s.displayState) + '">' + escapeHtml(stateLabel) + '</span>' +
        '</td>' +
        '<td class="text-right font-mono" style="color:#4ec9b0; font-weight:600;" title="' + (s.isRealCost ? 'Reale Kosten aus Claude-Transkript: $' + s.totalCost.toFixed(4) : 'Geschätzte Kosten: ' + formattedCost) + '">' + formattedCost + (s.isRealCost ? ' <span style="font-size:11px; opacity:0.85; color:#4ec9b0;" title="Reale Kosten aus Claude-Transkript">✓</span>' : '') + '</td>' +
        '<td class="text-right font-mono" title="Input: ' + formatTokens(s.inputTokens) + ' | Output: ' + formatTokens(s.outputTokens) + ' | Cache: ' + formatTokens(s.cacheReadTokens) + '">' + formattedTokens + '</td>' +
        '<td class="text-right font-mono" style="' + (hasCache && s.cacheRatio >= 70 ? 'color:#98c379; font-weight:600;' : (hasCache ? '' : 'opacity:0.4;')) + '" title="' + escapeHtml(cacheTitle) + '">' + cachePercent + '</td>' +
        '<td class="text-right font-mono" title="' + escapeHtml(diffTitle) + '">' + diffHtml + '</td>' +
        '<td class="text-right font-mono">' + (s.turnsCount || 1) + '</td>' +
        '<td class="text-right font-mono" style="font-size:12px; opacity:0.85;">' + formattedDuration + '</td>' +
        '<td class="history-actions-cell" onclick="event.stopPropagation()">' +
          '<button class="col-action-btn" title="Chat öffnen" data-action="open" data-session-id="' + escapeHtml(s.sessionId) + '" data-provider="' + escapeHtml(s.provider) + '">💬</button>' +
          '<button class="col-action-btn" title="Details anzeigen" data-action="viewTranscript" data-session-id="' + escapeHtml(s.sessionId) + '" data-provider="' + escapeHtml(s.provider) + '">👁️</button>' +
          '<button class="' + jiraBtnClass + '" title="' + jiraBtnTitle + '" data-action="jiraClick" data-session-id="' + escapeHtml(s.sessionId) + '" data-ticket="' + escapeHtml(s.ticket || '') + '">' + ICONS.jira + '</button>' +
          '<button class="col-action-btn" title="Session-ID kopieren" data-action="copyId" data-session-id="' + escapeHtml(s.sessionId) + '">📋</button>' +
          '<button class="col-action-btn" title="' + bmTitle + '" data-action="' + bmAction + '" data-session-id="' + escapeHtml(s.sessionId) + '">' + bmIcon + '</button>' +
          '<button class="col-action-btn" title="' + doneTitle + '" data-action="' + doneAction + '" data-session-id="' + escapeHtml(s.sessionId) + '">' + doneIcon + '</button>' +
        '</td>' +
      '</tr>';

      if (isExpanded) {
        let toolsList = '';
        if (s.tools && Object.keys(s.tools).length > 0) {
          const toolLabels = { read: '📖 Read', edit: '✏️ Edit', terminal: '🛠️ Terminal', search: '🔍 Suche', web: '🌐 Web/MCP', tasks: '⚡ Tasks' };
          toolsList = Object.entries(s.tools).map(([cat, cnt]) => {
            return '<span class="hist-tool-pill">' + (toolLabels[cat] || cat) + ': ' + cnt + '</span>';
          }).join('');
        }

        const ctxPercent = s.contextPercent || (s.maxContext > 0 ? Math.round((s.contextPeak / s.maxContext) * 100) : 0);

        rowsHtml += '<tr class="history-detail-row" id="hist-detail-' + escapeHtml(s.sessionId) + '">' +
          '<td colspan="12">' +
            '<div class="hist-detail-card">' +
              '<div>' +
                '<div class="detail-section-title">💬 Letzter Prompt:</div>' +
                '<div class="hist-detail-prompt-box">' + escapeHtml(s.lastPrompt || '(Kein Prompt erfasst)') + '</div>' +
              '</div>' +

              '<div class="hist-detail-grid">' +
                '<div class="hist-detail-chip">' +
                  '<span class="hist-detail-label">Kosten</span>' +
                  '<span class="hist-detail-val font-mono" style="color:#4ec9b0;">' + formattedCost + (s.isRealCost ? ' (Real ✓)' : ' (Geschätzt)') + '</span>' +
                '</div>' +
                '<div class="hist-detail-chip">' +
                  '<span class="hist-detail-label">Input Tokens</span>' +
                  '<span class="hist-detail-val font-mono">' + formatTokens(s.inputTokens) + '</span>' +
                '</div>' +
                '<div class="hist-detail-chip">' +
                  '<span class="hist-detail-label">Output Tokens</span>' +
                  '<span class="hist-detail-val font-mono">' + formatTokens(s.outputTokens) + '</span>' +
                '</div>' +
                (hasCache ? (
                  '<div class="hist-detail-chip">' +
                    '<span class="hist-detail-label">Cache Read</span>' +
                    '<span class="hist-detail-val font-mono" style="color:#98c379;">' + formatTokens(s.cacheReadTokens) + ' (' + s.cacheRatio + '%)</span>' +
                  '</div>' +
                  (s.cacheWriteTokens > 0 ? (
                    '<div class="hist-detail-chip">' +
                      '<span class="hist-detail-label">Cache Creation</span>' +
                      '<span class="hist-detail-val font-mono">' + formatTokens(s.cacheWriteTokens) + '</span>' +
                    '</div>'
                  ) : '')
                ) : '') +
                ((typeof s.linesAdded === 'number' || typeof s.linesRemoved === 'number') ? (
                  '<div class="hist-detail-chip">' +
                    '<span class="hist-detail-label">Diff-Statistik</span>' +
                    '<span class="hist-detail-val font-mono"><span style="color:#89ca78;">+' + (s.linesAdded || 0) + '</span> / <span style="color:#ef596f;">-' + (s.linesRemoved || 0) + '</span> (Netto: ' + ((s.linesAdded || 0) - (s.linesRemoved || 0) >= 0 ? '+' : '') + ((s.linesAdded || 0) - (s.linesRemoved || 0)) + ')</span>' +
                  '</div>'
                ) : '') +
                '<div class="hist-detail-chip">' +
                  '<span class="hist-detail-label">Kontext-Peak</span>' +
                  '<span class="hist-detail-val font-mono">' + formatTokens(s.contextPeak) + ' / ' + formatTokens(s.maxContext) + ' (' + ctxPercent + '%)</span>' +
                '</div>' +
              '</div>' +

              (toolsList ? '<div>' +
                '<div class="detail-section-title">🛠️ Verwendete Tools:</div>' +
                '<div class="hist-tools-wrap">' + toolsList + '</div>' +
              '</div>' : '') +

              '<div class="hist-detail-jira-section">' +
                '<span class="hist-detail-label" style="font-weight:600; display:inline-flex; align-items:center; gap:4px;">' + ICONS.jira + ' JIRA-Ticket:</span>' +
                (s.ticket ? (
                  '<span class="col-jira-pill" data-action="openJira" data-session-id="' + escapeHtml(s.sessionId) + '" title="Im Browser öffnen">' + escapeHtml(s.ticket) + ' ↗</span>' +
                  '<button class="hist-jira-btn-sm" data-action="assignTicket" data-session-id="' + escapeHtml(s.sessionId) + '" title="JIRA-Ticket ändern (Eingabe leeren zum Löschen)">✏️ Ändern</button>' +
                  '<button class="hist-jira-btn-sm" data-action="removeTicket" data-session-id="' + escapeHtml(s.sessionId) + '" title="JIRA-Ticket ' + escapeHtml(s.ticket) + ' entfernen (löschen)">🗑️ Entfernen</button>'
                ) : (
                  '<span style="opacity:0.6; font-style:italic; margin-right:4px;">Kein Ticket zugewiesen</span>' +
                  '<button class="hist-jira-btn-sm" data-action="assignTicket" data-session-id="' + escapeHtml(s.sessionId) + '">+ Ticket zuweisen</button>'
                )) +
              '</div>' +

              '<div class="hist-detail-project-section">' +
                '<span class="hist-detail-label" style="font-weight:600; display:inline-flex; align-items:center; gap:4px;">📁 Projekt:</span>' +
                '<span class="project-badge' + (s.project === 'Nicht zugewiesen' ? ' unassigned' : '') + '" style="font-size:11px; padding:2px 7px;" title="' + escapeHtml(s.project || 'ROOT') + '">' + escapeHtml(projLabel(s.project || 'ROOT')) + '</span>' +
                '<button class="hist-jira-btn-sm" data-action="assignProject" data-session-id="' + escapeHtml(s.sessionId) + '">' + (s.project === 'Nicht zugewiesen' ? '+ Projekt zuweisen' : '✏️ Projekt ändern') + '</button>' +
                (s.isProjectOverridden ? '<button class="hist-jira-btn-sm" data-action="removeProjectOverride" data-session-id="' + escapeHtml(s.sessionId) + '">🔄 Auf Auto zurücksetzen</button>' : '') +
              '</div>' +

              '<div class="hist-detail-meta">' +
                '<div>' +
                  '📁 Verzeichnis: <code>' + escapeHtml(s.cwd || '-') + '</code>' +
                  '<span class="hist-copy-link" data-action="copyCwd" data-cwd="' + escapeHtml(s.cwd || '') + '" style="margin-left:8px;">[Kopieren 📋]</span>' +
                '</div>' +
                '<div>' +
                  '🆔 ID: <code>' + escapeHtml(s.sessionId) + '</code>' +
                  '<span class="hist-copy-link" data-action="copyId" data-session-id="' + escapeHtml(s.sessionId) + '" style="margin-left:8px;">[Kopieren 📋]</span>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</td>' +
        '</tr>';
      }
    }

    tbody.innerHTML = rowsHtml;

    tbody.querySelectorAll('tr.history-row').forEach((tr) => {
      tr.addEventListener('click', () => {
        const id = tr.getAttribute('data-id');
        historyExpandedId = (historyExpandedId === id ? null : id);
        renderHistoryView();
      });
    });

    tbody.querySelectorAll('button.col-action-btn, span.hist-copy-link, span.col-jira-pill, button.hist-jira-btn-sm, span.project-badge').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.getAttribute('data-action');
        const sId = btn.getAttribute('data-session-id');
        const prov = btn.getAttribute('data-provider');
        const cwd = btn.getAttribute('data-cwd');

        if (action === 'open') {
          vscode.postMessage({ action: 'open', sessionId: sId, provider: prov });
        } else if (action === 'viewTranscript') {
          vscode.postMessage({ action: 'viewTranscript', sessionId: sId, provider: prov });
        } else if (action === 'jiraClick') {
          if (e.shiftKey || e.altKey || !btn.getAttribute('data-ticket')) {
            vscode.postMessage({ action: 'assignTicket', sessionId: sId });
          } else {
            vscode.postMessage({ action: 'openJira', sessionId: sId });
          }
        } else if (action === 'openJira') {
          vscode.postMessage({ action: 'openJira', sessionId: sId });
        } else if (action === 'assignTicket') {
          vscode.postMessage({ action: 'assignTicket', sessionId: sId });
        } else if (action === 'removeTicket') {
          vscode.postMessage({ action: 'removeTicket', sessionId: sId });
        } else if (action === 'assignProject') {
          vscode.postMessage({ action: 'assignProject', sessionId: sId });
        } else if (action === 'removeProjectOverride') {
          vscode.postMessage({ action: 'removeProjectOverride', sessionId: sId });
        } else if (action === 'copyId') {
          navigator.clipboard.writeText(sId).then(() => {
            const originalHtml = btn.innerHTML;
            btn.innerHTML = '✓';
            setTimeout(() => { btn.innerHTML = originalHtml; }, 1000);
          });
        } else if (action === 'copyCwd') {
          navigator.clipboard.writeText(cwd).then(() => {
            const originalText = btn.textContent;
            btn.textContent = '[Kopiert ✓]';
            setTimeout(() => { btn.textContent = originalText; }, 1000);
          });
        } else if (action === 'toggleBookmark') {
          vscode.postMessage({ action: 'toggleBookmark', sessionId: sId });
        } else if (action === 'markDone') {
          vscode.postMessage({ action: 'markDone', sessionId: sId });
        } else if (action === 'unmarkDone') {
          vscode.postMessage({ action: 'unmarkDone', sessionId: sId });
        }
      });
    });
  }

  window.addEventListener('message', (ev) => {
    if (!ev.data) return;
    if (ev.data.type === 'render') {
      const isLoaded = ev.data.isLoaded !== false;
      const loader = document.getElementById('dashboard-loader');
      if (!isLoaded) {
        if (loader && loader.classList.contains('hidden')) {
          loader.classList.remove('hidden');
        }
        updateFilterUI(ev.data.filter, ev.data.counts, false);
        return;
      }
      if (loader && !loader.classList.contains('hidden')) {
        loader.classList.add('hidden');
      }
      lastJustCompletedIds = Array.isArray(ev.data.justCompletedSessionIds) ? ev.data.justCompletedSessionIds : [];
      if (lastJustCompletedIds.length > 0) {
        for (const sid of lastJustCompletedIds) {
          highlightedSessions.add(sid);
          setTimeout(() => {
            highlightedSessions.delete(sid);
            const cardEl = board.querySelector('.card[data-session-id="' + sid + '"]');
            if (cardEl) cardEl.classList.remove('just-completed');
          }, 2800);
        }
      }
      if (ev.data.enabledProviders) {
        currentEnabledProviders = ev.data.enabledProviders;
        updateProviderButtonsUI(currentEnabledProviders);
      }
      cachedColumns = ev.data.columns || [];
      cachedQuota = ev.data.quota || null;
      if (ev.data.analytics) {
        cachedAnalytics = ev.data.analytics;
      }
      if (ev.data.history) {
        cachedHistory = ev.data.history;
      }
      if (ev.data.analyseFilter) {
        currentAnalyseFilter = ev.data.analyseFilter;
        analyseFilterBtns.forEach((b) => b.classList.toggle('active', b.getAttribute('data-filter') === currentAnalyseFilter));
      }
      if (ev.data.analyseScope) {
        currentAnalyseScope = ev.data.analyseScope;
        analyseScopeBtns.forEach((b) => b.classList.toggle('active', b.getAttribute('data-scope') === currentAnalyseScope));
      }
      if (btnSoundToggle && typeof ev.data.soundEnabled === 'boolean') {
        btnSoundToggle.textContent = ev.data.soundEnabled ? '🔊' : '🔇';
        btnSoundToggle.classList.toggle('muted', !ev.data.soundEnabled);
        btnSoundToggle.title = ev.data.soundEnabled
          ? 'Sounds aktiv (Klicken zum Stummschalten)'
          : 'Sounds stummgeschaltet (Klicken zum Aktivieren)';
      }
      if (typeof ev.data.autoRefreshEnabled === 'boolean') {
        updateAutoRefreshButton(ev.data.autoRefreshEnabled);
      }
      if (typeof ev.data.jenkinsEnabled === 'boolean') {
        jenkinsEnabled = ev.data.jenkinsEnabled;
        btnModeJenkins.style.display = jenkinsEnabled ? '' : 'none';
        if (!jenkinsEnabled && lastNonSettingsViewMode === 'jenkins') lastNonSettingsViewMode = 'board';
        if (!jenkinsEnabled && currentViewMode === 'jenkins') {
          setViewMode('board');
        }
      }
      if (typeof ev.data.releasesEnabled === 'boolean') {
        releasesEnabled = ev.data.releasesEnabled;
        if (btnModeReleases) btnModeReleases.style.display = releasesEnabled ? '' : 'none';
        if (!releasesEnabled && lastNonSettingsViewMode === 'releases') lastNonSettingsViewMode = 'board';
        if (!releasesEnabled && currentViewMode === 'releases') {
          setViewMode('board');
        }
      }
      if (typeof ev.data.myIssuesEnabled === 'boolean') {
        myIssuesEnabled = ev.data.myIssuesEnabled;
        if (btnModeMyIssues) btnModeMyIssues.style.display = myIssuesEnabled ? '' : 'none';
        if (!myIssuesEnabled && lastNonSettingsViewMode === 'myIssues') lastNonSettingsViewMode = 'board';
        if (!myIssuesEnabled && currentViewMode === 'myIssues') {
          setViewMode('board');
        }
      }
      if (typeof ev.data.tasksEnabled === 'boolean') {
        tasksEnabled = ev.data.tasksEnabled;
        if (btnModeTasks) btnModeTasks.style.display = tasksEnabled ? '' : 'none';
        if (!tasksEnabled && lastNonSettingsViewMode === 'tasks') lastNonSettingsViewMode = 'board';
        if (!tasksEnabled && currentViewMode === 'tasks') {
          setViewMode('board');
        }
      }
      if (typeof ev.data.auditsEnabled === 'boolean') {
        auditsEnabled = ev.data.auditsEnabled;
        if (btnModeAudits) btnModeAudits.style.display = auditsEnabled ? '' : 'none';
        if (!auditsEnabled && lastNonSettingsViewMode === 'audits') lastNonSettingsViewMode = 'board';
        if (!auditsEnabled && currentViewMode === 'audits') {
          setViewMode('board');
        }
      }
      if (typeof ev.data.logsEnabled === 'boolean') {
        logsEnabled = ev.data.logsEnabled;
        if (btnModeLogs) btnModeLogs.style.display = logsEnabled ? '' : 'none';
        if (!logsEnabled && lastNonSettingsViewMode === 'logs') lastNonSettingsViewMode = 'board';
        if (!logsEnabled && currentViewMode === 'logs') {
          setViewMode('board');
        }
      }
      if (tabsPopoverCount) {
        const activeTabsTotal = 1 + [jenkinsEnabled, releasesEnabled, myIssuesEnabled, tasksEnabled, auditsEnabled, logsEnabled].filter(Boolean).length;
        tabsPopoverCount.textContent = String(activeTabsTotal);
      }
      if (Array.isArray(ev.data.tasks)) {
        cachedTasks = ev.data.tasks;
      }
      if (Array.isArray(ev.data.tasksProjects)) {
        cachedTasksProjects = ev.data.tasksProjects;
      }
      if (typeof ev.data.showLastPrompt === 'boolean') {
        cachedShowLastPrompt = ev.data.showLastPrompt;
      }
      if (typeof ev.data.jiraEnabled === 'boolean') {
        cachedJiraEnabled = ev.data.jiraEnabled;
      }
      if (Array.isArray(ev.data.projectPrefixes)) {
        cachedProjectPrefixes = ev.data.projectPrefixes;
      }
      if (typeof ev.data.officeLocation === 'string') {
        cachedOfficeLocation = ev.data.officeLocation;
      }
      if (typeof ev.data.quotaWarningThreshold === 'number') {
        quotaWarningThreshold = ev.data.quotaWarningThreshold;
      }
      if (typeof ev.data.quotaErrorThreshold === 'number') {
        quotaErrorThreshold = ev.data.quotaErrorThreshold;
      }
      if (typeof ev.data.columnCardLimit === 'number') {
        columnCardLimit = ev.data.columnCardLimit;
      }
      if (typeof ev.data.historyPageSize === 'number') {
        historyPageSize = ev.data.historyPageSize;
        if (histPageSize) histPageSize.value = String(historyPageSize);
      }
      if (ev.data.defaultTab) {
        defaultTab = ev.data.defaultTab;
      }
      if (typeof ev.data.logsBadgeCount === 'number') {
        updateLogsBadge(ev.data.logsBadgeCount);
      }
      updateFilterUI(ev.data.filter, ev.data.counts, true);
      updateProjectChipsUI(ev.data.projectFilter, ev.data.counts);
      updateQuotaUI(cachedQuota, ev.data.filter);
      if (typeof ev.data.initialSearch === 'string' && ev.data.initialSearch && !currentSearch) {
        setSearch(ev.data.initialSearch);
      } else {
        applySearchAndRender();
      }
      if (ev.data.viewMode && ev.data.viewMode !== currentViewMode) {
        setViewMode(ev.data.viewMode);
      } else if (currentViewMode === 'analyse') {
        renderAnalyseView();
      } else if (currentViewMode === 'history') {
        renderHistoryView();
      } else if (currentViewMode === 'tasks') {
        renderTasksView();
      } else if (currentViewMode === 'audits') {
        renderAuditsView();
      }
      return;
    }
    if (ev.data.type === 'tasksData') {
      if (Array.isArray(ev.data.tasks)) {
        cachedTasks = ev.data.tasks;
      }
      if (Array.isArray(ev.data.projects)) {
        cachedTasksProjects = ev.data.projects;
      }
      if (currentViewMode === 'tasks') {
        renderTasksView();
      }
      return;
    }
    if (ev.data.type === 'auditsData') {
      auditsLoading = false;
      if (Array.isArray(ev.data.audits)) {
        cachedAudits = ev.data.audits;
      }
      if (ev.data.workspaceGuards !== undefined) {
        cachedWorkspaceGuards = ev.data.workspaceGuards;
      }
      if (ev.data.scheduledTask !== undefined) {
        cachedScheduledTask = ev.data.scheduledTask;
      }
      if (Array.isArray(ev.data.availableModels) && ev.data.availableModels.length > 0) {
        updateAuditsModelOptions(ev.data.availableModels, ev.data.defaultModel);
      }
      if (currentViewMode === 'audits') {
        renderAuditsView();
      }
      return;
    }
    if (ev.data.type === 'analyticsData') {
      cachedAnalytics = ev.data.analytics || null;
      if (currentViewMode === 'analyse') {
        renderAnalyseView();
      }
      return;
    }
    if (ev.data.type === 'historyData') {
      cachedHistory = ev.data.history || null;
      if (currentViewMode === 'history') {
        renderHistoryView();
      }
      return;
    }
    if (ev.data.type === 'setViewMode') {
      setViewMode(ev.data.mode || 'board');
      return;
    }
    if (ev.data.type === 'jenkinsLoading') {
      jenkinsLoading = true;
      jenkinsRefreshBtn.disabled = true;
      if (cachedJenkins && cachedJenkins.state !== 'ok') cachedJenkins = null;
      if (currentViewMode === 'jenkins') renderJenkinsView();
      return;
    }
    if (ev.data.type === 'jenkinsData') {
      jenkinsLoading = false;
      jenkinsRefreshBtn.disabled = false;
      cachedJenkins = ev.data.data || null;
      if (cachedJenkins && Array.isArray(cachedJenkins.favorites)) {
        jenkinsFavorites.clear();
        cachedJenkins.favorites.forEach((k) => jenkinsFavorites.add(k));
        jenkinsOthersCollapsed = Boolean(cachedJenkins.othersCollapsed);
      }
      updateJenkinsBadge();
      if (currentViewMode === 'jenkins') {
        if (cachedJenkins) renderJenkinsView();
        else requestJenkins();
        if (cachedJenkins && cachedJenkins.state === 'ok') {
          jenkinsExpanded.forEach((key) => {
            const entry = jenkinsRuns.get(key);
            if (entry && !entry.loading) requestJenkinsRuns(key);
          });
        }
      }
      return;
    }
    if (ev.data.type === 'jenkinsRuns') {
      const key = ev.data.key;
      const prev = jenkinsRuns.get(key);
      const data = ev.data.data || (prev && prev.data) || null;
      jenkinsRuns.set(key, { loading: false, data, error: ev.data.error || '' });
      if (ev.data.data && jenkinsRunsActive(ev.data.data)) scheduleJenkinsRuns(key, JENKINS_RUN_POLL_MS);
      if (currentViewMode === 'jenkins') renderJenkinsView();
      return;
    }
    if (ev.data.type === 'jenkinsTriggered') {
      // The job list refreshes via the watcher nudge; only already expanded pipelines reload their runs.
      if (jenkinsExpanded.has(ev.data.key)) scheduleJenkinsRuns(ev.data.key, 2000);
      return;
    }
    if (ev.data.type === 'releasesLoading') {
      releasesLoading = true;
      releasesRefreshBtn.disabled = true;
      if (cachedReleases && cachedReleases.state !== 'ok') cachedReleases = null;
      if (currentViewMode === 'releases') renderReleasesView();
      return;
    }
    if (ev.data.type === 'autoRefreshChanged') {
      updateAutoRefreshButton(ev.data.autoRefreshEnabled);
      if (!autoRefreshEnabled) {
        jenkinsRunTimers.forEach((t) => clearTimeout(t));
        jenkinsRunTimers.clear();
      } else if (currentViewMode === 'jenkins') {
        jenkinsExpanded.forEach((key) => {
          const entry = jenkinsRuns.get(key);
          if (entry && !entry.loading) requestJenkinsRuns(key);
        });
      }
      return;
    }
    if (ev.data.type === 'appUpdate') {
      renderAppUpdate(ev.data.data);
      return;
    }
    if (ev.data.type === 'releasesData') {
      releasesLoading = false;
      releasesRefreshBtn.disabled = false;
      cachedReleases = ev.data.data || null;
      if (cachedReleases && cachedReleases.state === 'ok') releasesExpanded.forEach(requestReleaseIssues);
      if (currentViewMode === 'releases') {
        if (cachedReleases) renderReleasesView();
        else requestReleases();
      }
      return;
    }
    if (ev.data.type === 'releaseIssuesData') {
      releaseIssues.set(ev.data.versionId, ev.data.data);
      if (currentViewMode === 'releases' && releasesExpanded.has(ev.data.versionId)) renderReleasesView();
      return;
    }
    if (ev.data.type === 'myIssuesLoading') {
      myIssuesRefreshBtn.disabled = true;
      if (cachedMyIssues && cachedMyIssues.state !== 'ok') cachedMyIssues = null;
      if (currentViewMode === 'myIssues') renderMyIssuesView();
      return;
    }
    if (ev.data.type === 'myIssuesData') {
      myIssuesRefreshBtn.disabled = false;
      cachedMyIssues = ev.data.data || null;
      if (currentViewMode === 'myIssues') {
        if (cachedMyIssues) renderMyIssuesView();
        else requestMyIssues();
      }
      return;
    }
    if (ev.data.type === 'myIssuesPending') {
      if (cachedMyIssues && cachedMyIssues.state === 'ok') {
        cachedMyIssues.pending = ev.data.data || {};
        if (currentViewMode === 'myIssues') renderMyIssuesView();
      }
      return;
    }
    if (ev.data.type === 'logsData') {
      cachedLogsTasks = ev.data.tasks || [];
      cachedLogFiles = ev.data.logs || [];
      if (ev.data.activeLog) {
        if (!activeLogName || ev.data.activeLog.name === activeLogName) {
          cachedActiveLog = ev.data.activeLog;
          activeLogName = ev.data.activeLog.name;
        }
      }
      updateLogsBadge(ev.data.failedTasksCount || 0);
      if (currentViewMode === 'logs') {
        renderLogsView();
      }
      return;
    }
    if (ev.data.type === 'logContentUpdate') {
      if (ev.data.activeLog && (!activeLogName || ev.data.activeLog.name === activeLogName)) {
        cachedActiveLog = ev.data.activeLog;
        activeLogName = ev.data.activeLog.name;
        if (currentViewMode === 'logs') {
          renderActiveLogContent();
        }
      }
      return;
    }
    if (ev.data.type === 'logsBadge') {
      updateLogsBadge(ev.data.failedTasksCount || 0);
      return;
    }
    if (ev.data.type === 'panelVisibility') {
      panelVisible = Boolean(ev.data.visible);
      if (panelVisible) {
        refreshRelativeDetails();
        if (currentViewMode === 'jenkins') {
          jenkinsExpanded.forEach((key) => {
            const entry = jenkinsRuns.get(key);
            if (entry && entry.data && jenkinsRunsActive(entry.data) && !entry.loading) {
              requestJenkinsRuns(key);
            }
          });
        }
      } else {
        jenkinsRunTimers.forEach((t) => clearTimeout(t));
        jenkinsRunTimers.clear();
      }
      return;
    }
    if (ev.data.type === 'setSearch') {
      setSearch(ev.data.query || '');
      searchInput.focus();
      return;
    }
    if (ev.data.type === 'openSettings') {
      openSettingsView(ev.data.category || 'tabs');
      return;
    }
    if (ev.data.type === 'settingsData') {
      settingsSnapshot = ev.data.data || null;
      if (settingsSnapshot && Array.isArray(settingsSnapshot.tabs)) {
        updateTabsPopoverUI(settingsSnapshot.tabs);
      }
      if (currentViewMode === 'settings') {
        renderSettingsView();
      }
      return;
    }
    if (ev.data.type === 'settingsFeedback') {
      showSettingsStatus(ev.data.message || 'Gespeichert', !ev.data.ok);
      return;
    }
    if (ev.data.type === 'jenkinsTestResult') {
      jenkinsTestResult = ev.data.result || { ok: false, message: 'Keine Antwort' };
      if (currentViewMode === 'settings') renderSettingsView();
      return;
    }
    if (ev.data.type === 'jiraTestResult') {
      jiraTestResult = ev.data.result || { ok: false, message: 'Keine Antwort' };
      if (currentViewMode === 'settings') renderSettingsView();
      return;
    }
  });

  ${getSettingsClientScript()}
  ${getOfficeClientScript({ isPopout: false })}

  vscode.postMessage({ action: 'ready' });
</script>
</body>
</html>`;
  }
}

module.exports = { BoardPanel };
