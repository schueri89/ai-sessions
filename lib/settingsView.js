'use strict';

// Dashboard-integrated Settings UI & Tab control metadata/renderer.
// Reads and writes native VS Code configuration (`sessionDashboard.*`) without a parallel config store.

const fs = require('fs');
const vscode = require('vscode');
const pkg = require('../package.json');
const { fetchJenkinsJobs, getJenkinsConfig } = require('./jenkins');
const { readCredentials, requestJson } = require('./jiraReleases');

const JENKINS_SECRET_KEY = 'sessionDashboard.jenkins.apiToken';

const SETTINGS_CATEGORIES = [
  { id: 'tabs', icon: '🗂️', label: 'Tabs & Oberfläche', description: 'Aktive Dashboard-Tabs, Startseite, Karten & Anzeige' },
  { id: 'providers', icon: '🤖', label: 'KI-Anbieter & Projekte', description: 'Aktive Session-Provider, Projekt-Erkennung & Root-Pfad' },
  { id: 'statusBar', icon: '📊', label: 'Statusleiste & Quotas', description: 'Statusleisten-Format, Klick-Aktion & Warnschwellen' },
  { id: 'notifications', icon: '🔔', label: 'Sounds & Meldungen', description: 'Ereignis-Matrix mit direktem Probehören & Provider-Filtern' },
  { id: 'jenkins', icon: '🚀', label: 'Deploys (Jenkins)', description: 'Jenkins-Server, Benutzer, API-Token & Job-Filter' },
  { id: 'jira', icon: '🏷️', label: 'Releases & Vorgänge', description: 'JIRA-Zugang, Status-Reihenfolge, Feld-Zuordnung & Prompts' },
  { id: 'automation', icon: '⚡', label: 'Tasks, Audits & Logs', description: 'Build-Tasks, KI-Audit-Modelle, Zeitplan & Log-Aufgaben' },
  { id: 'updates', icon: '🔄', label: 'Updates & Übersicht', description: 'Update-Prüfung & geänderte Einstellungen zurücksetzen' }
];

const AUDIT_MODEL_PRESETS = [
  'qwen3-coder:30b',
  'gemma4:e4b',
  'gemma4:26b',
  'ionos:Qwen/Qwen3-Coder-Next',
  'ionos:Qwen/Qwen3.8-27B',
  'ionos:openai/gpt-oss-120b',
  'hetzner:zai-org/GLM-5.3',
  'hetzner:zai-org/GLM-5.3-Flash'
];

const OFFICE_LOCATION_PRESETS = ['Frankfurt', 'Berlin', 'München', 'Hamburg', 'Köln', 'Wien', 'Zürich', 'auto'];

// Every key from package.json contributes.configuration must appear here (verified by test/check-settings-view.js).
const SETTING_META = {
  // 1. Tabs & Oberfläche
  'sessionDashboard.jenkins.enabled': { category: 'tabs', group: 'Tab-Sichtbarkeit', label: 'Tab „🚀 Deploys“ aktivieren', uiType: 'tabToggle', tabId: 'jenkins' },
  'sessionDashboard.releases.enabled': { category: 'tabs', group: 'Tab-Sichtbarkeit', label: 'Tab „🏷️ Releases“ aktivieren', uiType: 'tabToggle', tabId: 'releases' },
  'sessionDashboard.myIssues.enabled': { category: 'tabs', group: 'Tab-Sichtbarkeit', label: 'Tab „📋 Vorgänge“ aktivieren', uiType: 'tabToggle', tabId: 'myIssues' },
  'sessionDashboard.tasks.enabled': { category: 'tabs', group: 'Tab-Sichtbarkeit', label: 'Tab „⚡ Tasks“ aktivieren', uiType: 'tabToggle', tabId: 'tasks' },
  'sessionDashboard.audits.enabled': { category: 'tabs', group: 'Tab-Sichtbarkeit', label: 'Tab „🛡️ Audits“ aktivieren', uiType: 'tabToggle', tabId: 'audits' },
  'sessionDashboard.logs.enabled': { category: 'tabs', group: 'Tab-Sichtbarkeit', label: 'Tab „📜 Logs“ aktivieren', uiType: 'tabToggle', tabId: 'logs' },
  'sessionDashboard.defaultTab': { category: 'tabs', group: 'Start & Aktualisierung', label: 'Standard-Tab beim Öffnen', uiType: 'defaultTab' },
  'sessionDashboard.openOnStartup': { category: 'tabs', group: 'Start & Aktualisierung', label: 'Dashboard beim Start von VS Code öffnen' },
  'sessionDashboard.autoPinTab': { category: 'tabs', group: 'Start & Aktualisierung', label: 'Dashboard-Tab automatisch anpinnen' },
  'sessionDashboard.autoRefresh': { category: 'tabs', group: 'Start & Aktualisierung', label: 'Auto-Refresh in allen Tabs aktivieren' },
  'sessionDashboard.showLastPrompt': { category: 'tabs', group: 'Sessions & Darstellung', label: 'Letzten Benutzer-Prompt auf Karten anzeigen' },
  'sessionDashboard.board.columnCardLimit': { category: 'tabs', group: 'Sessions & Darstellung', label: 'Karten-Limit je Board-Spalte' },
  'sessionDashboard.history.pageSize': { category: 'tabs', group: 'Sessions & Darstellung', label: 'Einträge pro Seite in der Historie' },
  'sessionDashboard.office.location': { category: 'tabs', group: 'Sessions & Darstellung', label: 'Standort für Sonnenauf-/-untergang (Büro)', uiType: 'presetText', presets: OFFICE_LOCATION_PRESETS },
  'sessionDashboard.projectNamePrefixes': { category: 'tabs', group: 'Sessions & Darstellung', label: 'Ausgeblendete Projekt-Präfixe', uiType: 'chips', placeholder: 'z. B. de-e-hoi-' },

  // 2. KI-Anbieter & Projekte
  'sessionDashboard.providers.claude': { category: 'providers', group: 'Aktive KI-Anbieter', label: 'Claude Code' },
  'sessionDashboard.providers.antigravity': { category: 'providers', group: 'Aktive KI-Anbieter', label: 'Google Antigravity' },
  'sessionDashboard.providers.copilot': { category: 'providers', group: 'Aktive KI-Anbieter', label: 'GitHub Copilot' },
  'sessionDashboard.providers.codex': { category: 'providers', group: 'Aktive KI-Anbieter', label: 'OpenAI Codex' },
  'sessionDashboard.providers.cline': { category: 'providers', group: 'Aktive KI-Anbieter', label: 'Cline' },
  'sessionDashboard.projectDetection': { category: 'providers', group: 'Projekterkennung & Verzeichnisse', label: 'Modus der Projekterkennung' },
  'sessionDashboard.rootDirectory': { category: 'providers', group: 'Projekterkennung & Verzeichnisse', label: 'Haupt-Projektverzeichnis (Root)', uiType: 'folder' },

  // 3. Statusleiste & Quotas
  'sessionDashboard.statusBarClickAction': { category: 'statusBar', group: 'Verhalten & Anzeige', label: 'Aktion beim Klick auf die Statusleiste' },
  'sessionDashboard.statusBarUsage': { category: 'statusBar', group: 'Verhalten & Anzeige', label: 'Quota-Format in der Statusleiste', uiType: 'statusBarUsage' },
  'sessionDashboard.quotaWarningThreshold': { category: 'statusBar', group: 'Warnschwellen', label: 'Warnschwelle in Prozent (Gelb)' },
  'sessionDashboard.quotaErrorThreshold': { category: 'statusBar', group: 'Warnschwellen', label: 'Kritische Schwelle in Prozent (Rot)' },

  // 4. Sounds & Benachrichtigungen (Matrix + Master + Provider)
  'sessionDashboard.notifications.enabled': { category: 'notifications', group: 'Globale Schalter', label: 'Visuelle Benachrichtigungen (Toasts) aktiv' },
  'sessionDashboard.sound.enabled': { category: 'notifications', group: 'Globale Schalter', label: 'Akustische Benachrichtigungen (Sounds) aktiv' },
  'sessionDashboard.notifications.providers.claude': { category: 'notifications', group: 'Provider-Filter (Toasts)', label: 'Toasts: Claude Code', uiType: 'matrixHideOnDefault' },
  'sessionDashboard.notifications.providers.antigravity': { category: 'notifications', group: 'Provider-Filter (Toasts)', label: 'Toasts: Antigravity', uiType: 'matrixHideOnDefault' },
  'sessionDashboard.notifications.providers.copilot': { category: 'notifications', group: 'Provider-Filter (Toasts)', label: 'Toasts: GitHub Copilot', uiType: 'matrixHideOnDefault' },
  'sessionDashboard.notifications.providers.codex': { category: 'notifications', group: 'Provider-Filter (Toasts)', label: 'Toasts: OpenAI Codex', uiType: 'matrixHideOnDefault' },
  'sessionDashboard.notifications.providers.cline': { category: 'notifications', group: 'Provider-Filter (Toasts)', label: 'Toasts: Cline', uiType: 'matrixHideOnDefault' },
  'sessionDashboard.sound.providers.claude': { category: 'notifications', group: 'Provider-Filter (Sounds)', label: 'Sounds: Claude Code', uiType: 'matrixHideOnDefault' },
  'sessionDashboard.sound.providers.antigravity': { category: 'notifications', group: 'Provider-Filter (Sounds)', label: 'Sounds: Antigravity', uiType: 'matrixHideOnDefault' },
  'sessionDashboard.sound.providers.copilot': { category: 'notifications', group: 'Provider-Filter (Sounds)', label: 'Sounds: GitHub Copilot', uiType: 'matrixHideOnDefault' },
  'sessionDashboard.sound.providers.codex': { category: 'notifications', group: 'Provider-Filter (Sounds)', label: 'Sounds: OpenAI Codex', uiType: 'matrixHideOnDefault' },
  'sessionDashboard.sound.providers.cline': { category: 'notifications', group: 'Provider-Filter (Sounds)', label: 'Sounds: Cline', uiType: 'matrixHideOnDefault' },
  'sessionDashboard.notifications.taskCompleted': { category: 'notifications', group: 'Ereignisse: Sessions', label: 'Toast: Aufgabe fertig', uiType: 'matrixCell' },
  'sessionDashboard.sound.taskCompleted.enabled': { category: 'notifications', group: 'Ereignisse: Sessions', label: 'Sound aktiv: Aufgabe fertig', uiType: 'matrixCell' },
  'sessionDashboard.sound.taskCompleted.sound': { category: 'notifications', group: 'Ereignisse: Sessions', label: 'Sound: Aufgabe fertig', uiType: 'soundSelect' },
  'sessionDashboard.sound.taskFailed.enabled': { category: 'notifications', group: 'Ereignisse: Fehler', label: 'Sound aktiv: Aufgabe / Deploy fehlgeschlagen', uiType: 'matrixCell' },
  'sessionDashboard.sound.taskFailed.sound': { category: 'notifications', group: 'Ereignisse: Fehler', label: 'Sound: Aufgabe / Deploy fehlgeschlagen', uiType: 'soundSelect' },
  'sessionDashboard.notifications.needsInput': { category: 'notifications', group: 'Ereignisse: Sessions', label: 'Toast: Rückfrage / Freigabe', uiType: 'matrixCell' },
  'sessionDashboard.sound.needsInput.enabled': { category: 'notifications', group: 'Ereignisse: Sessions', label: 'Sound aktiv: Rückfrage / Freigabe', uiType: 'matrixCell' },
  'sessionDashboard.sound.needsInput.sound': { category: 'notifications', group: 'Ereignisse: Sessions', label: 'Sound: Rückfrage / Freigabe', uiType: 'soundSelect' },
  'sessionDashboard.sound.idleReminder.enabled': { category: 'notifications', group: 'Ereignisse: Leerlauf-Reminder', label: 'Sound aktiv: Leerlauf-Reminder', uiType: 'matrixCell' },
  'sessionDashboard.sound.idleReminder.sound': { category: 'notifications', group: 'Ereignisse: Leerlauf-Reminder', label: 'Sound: Leerlauf-Reminder', uiType: 'soundSelect' },
  'sessionDashboard.sound.idleReminder.delaySeconds': { category: 'notifications', group: 'Ereignisse: Leerlauf-Reminder', label: 'Verzögerung bis Reminder (Sekunden)' },
  'sessionDashboard.sound.limitAvailable.enabled': { category: 'notifications', group: 'Ereignisse: Rate-Limit', label: 'Sound aktiv: Limit wieder verfügbar', uiType: 'matrixCell' },
  'sessionDashboard.sound.limitAvailable.sound': { category: 'notifications', group: 'Ereignisse: Rate-Limit', label: 'Sound: Limit wieder verfügbar', uiType: 'soundSelect' },
  'sessionDashboard.notifications.tasks': { category: 'notifications', group: 'Ereignisse: Tasks', label: 'Toast: Projekt-Task beendet', uiType: 'matrixCell' },
  'sessionDashboard.tasks.showProgressNotification': { category: 'notifications', group: 'Ereignisse: Tasks', label: 'Fortschritts-Toast mit Abbruch (Tasks)', uiType: 'matrixCell' },
  'sessionDashboard.sound.tasks.enabled': { category: 'notifications', group: 'Ereignisse: Tasks', label: 'Sound aktiv: Projekt-Task beendet', uiType: 'matrixCell' },
  'sessionDashboard.sound.tasks.sound': { category: 'notifications', group: 'Ereignisse: Tasks', label: 'Sound: Projekt-Task erfolgreich', uiType: 'soundSelect' },
  'sessionDashboard.sound.tasks.soundFailed': { category: 'notifications', group: 'Ereignisse: Tasks', label: 'Sound: Projekt-Task fehlgeschlagen', uiType: 'soundSelect' },
  'sessionDashboard.notifications.audits': { category: 'notifications', group: 'Ereignisse: Audits', label: 'Toast: KI-Audit beendet', uiType: 'matrixCell' },
  'sessionDashboard.audits.showProgressNotification': { category: 'notifications', group: 'Ereignisse: Audits', label: 'Fortschritts-Toast mit Abbruch (Audits)', uiType: 'matrixCell' },
  'sessionDashboard.sound.audits.enabled': { category: 'notifications', group: 'Ereignisse: Audits', label: 'Sound aktiv: KI-Audit beendet', uiType: 'matrixCell' },
  'sessionDashboard.sound.audits.sound': { category: 'notifications', group: 'Ereignisse: Audits', label: 'Sound: KI-Audit bestanden', uiType: 'soundSelect' },
  'sessionDashboard.sound.audits.soundFailed': { category: 'notifications', group: 'Ereignisse: Audits', label: 'Sound: KI-Audit mit Befunden / Fehler', uiType: 'soundSelect' },
  'sessionDashboard.notifications.jenkins': { category: 'notifications', group: 'Ereignisse: Deploys', label: 'Toast: Jenkins-Build beendet', uiType: 'matrixCell' },
  'sessionDashboard.sound.jenkins.enabled': { category: 'notifications', group: 'Ereignisse: Deploys', label: 'Sound aktiv: Jenkins-Build beendet', uiType: 'matrixCell' },
  'sessionDashboard.sound.jenkins.sound': { category: 'notifications', group: 'Ereignisse: Deploys', label: 'Sound: Jenkins-Build erfolgreich', uiType: 'soundSelect' },
  'sessionDashboard.sound.jenkins.soundFailed': { category: 'notifications', group: 'Ereignisse: Deploys', label: 'Sound: Jenkins-Build fehlgeschlagen', uiType: 'soundSelect' },
  'sessionDashboard.notifications.releases': { category: 'notifications', group: 'Ereignisse: Releases', label: 'Toast: Release komplett grün', uiType: 'matrixCell' },
  'sessionDashboard.sound.releases.enabled': { category: 'notifications', group: 'Ereignisse: Releases', label: 'Sound aktiv: Release komplett grün', uiType: 'matrixCell' },
  'sessionDashboard.sound.releases.sound': { category: 'notifications', group: 'Ereignisse: Releases', label: 'Sound: Release komplett grün', uiType: 'soundSelect' },

  // 5. Deploys (Jenkins)
  'sessionDashboard.jenkins.baseUrl': { category: 'jenkins', group: 'Verbindung & Zugangsdaten', label: 'Jenkins Basis-URL (https)' },
  'sessionDashboard.jenkins.user': { category: 'jenkins', group: 'Verbindung & Zugangsdaten', label: 'Jenkins-Benutzername' },
  'sessionDashboard.jenkins.jobFilter': { category: 'jenkins', group: 'Job-Filterung', label: 'Deploy-Job-Filter (Regex)' },

  // 6. Releases & Vorgänge (JIRA)
  'sessionDashboard.jiraBaseUrl': { category: 'jira', group: 'Gemeinsame JIRA-Basis', label: 'JIRA Basis-URL (Session-Karten)' },
  'sessionDashboard.releases.credentialsFile': { category: 'jira', group: 'Gemeinsame JIRA-Basis', label: 'JIRA-Zugangsdatei (JSON)', uiType: 'file' },
  'sessionDashboard.releases.developerField': { category: 'jira', group: 'Gemeinsame JIRA-Basis', label: 'Feld-ID „Entwickler“' },
  'sessionDashboard.releases.projects': { category: 'jira', group: 'Tab: Releases', label: 'JIRA-Projekt-Keys', uiType: 'chips', placeholder: 'z. B. EHFE' },
  'sessionDashboard.releases.readyStatuses': { category: 'jira', group: 'Tab: Releases', label: 'Fertige Status (grün im Fortschritt)', uiType: 'chips', placeholder: 'z. B. Ready for Live' },
  'sessionDashboard.releases.statusOrder': { category: 'jira', group: 'Tab: Releases', label: 'Globale Status-Reihenfolge', uiType: 'orderedChips', placeholder: 'Status hinzufügen…' },
  'sessionDashboard.releases.reviewPrompt': { category: 'jira', group: 'Tab: Releases', label: 'Code-Review-Prompt (🔍 Code)', uiType: 'prompt', placeholders: ['{key}', '{title}', '{url}'] },
  'sessionDashboard.myIssues.user': { category: 'jira', group: 'Tab: Vorgänge – Abfrage & Spalten', label: 'Dein JIRA-Benutzer (E-Mail oder Account-ID)' },
  'sessionDashboard.myIssues.jql': { category: 'jira', group: 'Tab: Vorgänge – Abfrage & Spalten', label: 'JQL-Abfrage', uiType: 'wideText' },
  'sessionDashboard.myIssues.dueField': { category: 'jira', group: 'Tab: Vorgänge – Abfrage & Spalten', label: 'Feld-ID „Fälligkeit“' },
  'sessionDashboard.myIssues.assigneeOnlyStatuses': { category: 'jira', group: 'Tab: Vorgänge – Abfrage & Spalten', label: 'Status nur für zugewiesenen Bearbeiter', uiType: 'chips', placeholder: 'z. B. Ready for Development' },
  'sessionDashboard.myIssues.collapsedStatuses': { category: 'jira', group: 'Tab: Vorgänge – Abfrage & Spalten', label: 'Standardmäßig eingeklappte Status', uiType: 'chips', placeholder: 'z. B. Geschlossen' },
  'sessionDashboard.myIssues.statusLabels': { category: 'jira', group: 'Tab: Vorgänge – Abfrage & Spalten', label: 'Anzeigenamen für JIRA-Status', uiType: 'kvMap', keyHeader: 'JIRA-Status', valueHeader: 'Anzeigename' },
  'sessionDashboard.myIssues.statusChanges': { category: 'jira', group: 'Tab: Vorgänge – 🚀 Umsetzen', label: 'Statuswechsel beim Abschließen ausführen' },
  'sessionDashboard.myIssues.maxPromptComments': { category: 'jira', group: 'Tab: Vorgänge – 🚀 Umsetzen', label: 'Maximale Kommentare im Prompt' },
  'sessionDashboard.myIssues.maxAttachmentMB': { category: 'jira', group: 'Tab: Vorgänge – 🚀 Umsetzen', label: 'Maximale Anhangsgröße (MB)' },
  'sessionDashboard.myIssues.extraFields': { category: 'jira', group: 'Tab: Vorgänge – 🚀 Umsetzen', label: 'Zusätzliche JIRA-Felder für Copilot', uiType: 'chips', placeholder: 'z. B. customfield_12345' },
  'sessionDashboard.myIssues.fields': {
    category: 'jira',
    group: 'Tab: Vorgänge – 🚀 Umsetzen',
    label: 'JIRA-Feld-IDs (Rollen & Anweisungen)',
    uiType: 'fixedMap',
    fixedKeys: [
      { key: 'itContact', label: 'IT-Ansprechpartner' },
      { key: 'businessContact', label: 'Fachabteilung-Ansprechpartner' },
      { key: 'reviewer', label: 'Codereviewer/in' },
      { key: 'testInstructions', label: 'Testanweisung' },
      { key: 'deployInstructions', label: 'Deploy-Anweisung' }
    ]
  },
  'sessionDashboard.myIssues.statusNames': {
    category: 'jira',
    group: 'Tab: Vorgänge – 🚀 Umsetzen',
    label: 'JIRA-Statusnamen für Übergänge',
    uiType: 'fixedMap',
    fixedKeys: [
      { key: 'readyForDevelopment', label: 'Ready for Development' },
      { key: 'inDevelopment', label: 'In Development' },
      { key: 'codereview', label: 'Codereview' },
      { key: 'needsBugfix', label: 'Needs Bugfix' }
    ]
  },
  'sessionDashboard.myIssues.projectMap': { category: 'jira', group: 'Tab: Vorgänge – 🚀 Umsetzen', label: 'Projekt-Zuordnung (JIRA-Key → Ordner)', uiType: 'kvMap', keyHeader: 'JIRA-Projekt', valueHeader: 'Lokaler Projektordner', browseFolderValue: true },
  'sessionDashboard.myIssues.implementPrompt': {
    category: 'jira',
    group: 'Tab: Vorgänge – 🚀 Umsetzen',
    label: 'Umsetzungs-Prompt (🚀 Umsetzen / 🔧 Nacharbeiten)',
    uiType: 'prompt',
    placeholders: ['{key}', '{title}', '{url}', '{status}', '{projectDir}', '{mode}', '{resultFile}', '{ticketFile}', '{ticket}']
  },

  // 7. Tasks, Audits & Logs
  'sessionDashboard.tasks.onlyTopLevelDefault': { category: 'automation', group: '⚡ Tab: Tasks', label: 'Standardmäßig nur Haupt-Tasks anzeigen' },
  'sessionDashboard.audits.defaultModel': { category: 'automation', group: '🛡️ Tab: Audits', label: 'Standard-Modell für manuelle Audits', uiType: 'presetText', presets: AUDIT_MODEL_PRESETS },
  'sessionDashboard.audits.nightlyModel': { category: 'automation', group: '🛡️ Tab: Audits', label: 'Modell für nächtlichen Gesamtlauf', uiType: 'presetText', presets: AUDIT_MODEL_PRESETS },
  'sessionDashboard.audits.scheduledTaskName': { category: 'automation', group: '🛡️ Tab: Audits', label: 'Name des Windows Scheduled Tasks' },
  'sessionDashboard.audits.scheduledTaskTime': { category: 'automation', group: '🛡️ Tab: Audits', label: 'Uhrzeit für nächtliches Audit (HH:mm)' },
  'sessionDashboard.audits.weekendFullAudit': { category: 'automation', group: '🛡️ Tab: Audits', label: 'Am Wochenende vollständigen Projekt-Scan ausführen' },
  'sessionDashboard.audits.weekendDay': { category: 'automation', group: '🛡️ Tab: Audits', label: 'Wochentag für Wochenend-Voll-Audit' },
  'sessionDashboard.audits.dailyDiffMode': { category: 'automation', group: '🛡️ Tab: Audits', label: 'Prüfumfang für tägliches Diff-Audit' },
  'sessionDashboard.logs.maxCharacters': { category: 'automation', group: '📜 Tab: Logs', label: 'Maximale Zeichenanzahl im Log-Viewer' },
  'sessionDashboard.logs.tasks': { category: 'automation', group: '📜 Tab: Logs', label: 'Überwachte Windows-Tasks', uiType: 'tasksTable' },

  // 8. Updates & Zurücksetzen
  'sessionDashboard.updateCheck.enabled': { category: 'updates', group: 'Automatische Updates', label: 'Stündlich auf GitHub-Updates prüfen' }
};

const TAB_DEFINITIONS = [
  {
    id: 'jenkins',
    icon: '🚀',
    label: 'Deploys',
    description: 'Jenkins-Pipelines, laufende Builds & Favoriten',
    settingKey: 'sessionDashboard.jenkins.enabled'
  },
  {
    id: 'releases',
    icon: '🏷️',
    label: 'Releases',
    description: 'JIRA-Lösungsversionen & Fortschritt nach Kalenderwoche',
    settingKey: 'sessionDashboard.releases.enabled'
  },
  {
    id: 'myIssues',
    icon: '📋',
    label: 'Vorgänge',
    description: 'Eigene JIRA-Vorgänge nach Status, Code-Review & Umsetzen',
    settingKey: 'sessionDashboard.myIssues.enabled'
  },
  {
    id: 'tasks',
    icon: '⚡',
    label: 'Tasks',
    description: 'Projekt-Tasks & Build-Aktionen aus tasks.json',
    settingKey: 'sessionDashboard.tasks.enabled'
  },
  {
    id: 'audits',
    icon: '🛡️',
    label: 'Audits',
    description: 'Lokale & Cloud-KI-Audits (Code-Review, Security, Performance)',
    settingKey: 'sessionDashboard.audits.enabled'
  },
  {
    id: 'logs',
    icon: '📜',
    label: 'Logs',
    description: 'Windows Scheduled Tasks & Backup-/Audit-Logs',
    settingKey: 'sessionDashboard.logs.enabled'
  }
];

const MATRIX_ROWS = [
  {
    id: 'taskCompleted',
    label: 'Session abgeschlossen',
    hint: 'KI-Session ist mit ihrer Aufgabe fertig',
    toastKey: 'sessionDashboard.notifications.taskCompleted',
    soundEnabledKey: 'sessionDashboard.sound.taskCompleted.enabled',
    soundKey: 'sessionDashboard.sound.taskCompleted.sound'
  },
  {
    id: 'taskFailed',
    label: 'Fehler / Abbruch (Standard)',
    hint: 'Fallback-Warnton bei fehlgeschlagenen Läufen',
    soundEnabledKey: 'sessionDashboard.sound.taskFailed.enabled',
    soundKey: 'sessionDashboard.sound.taskFailed.sound'
  },
  {
    id: 'needsInput',
    label: 'Rückfrage / Freigabe',
    hint: 'Session wartet auf Antwort oder Tool-Bestätigung',
    toastKey: 'sessionDashboard.notifications.needsInput',
    soundEnabledKey: 'sessionDashboard.sound.needsInput.enabled',
    soundKey: 'sessionDashboard.sound.needsInput.sound'
  },
  {
    id: 'idleReminder',
    label: 'Leerlauf-Reminder',
    hint: 'Erinnerung bei länger wartender Session',
    soundEnabledKey: 'sessionDashboard.sound.idleReminder.enabled',
    soundKey: 'sessionDashboard.sound.idleReminder.sound',
    extraKey: 'sessionDashboard.sound.idleReminder.delaySeconds'
  },
  {
    id: 'limitAvailable',
    label: 'Limit wieder verfügbar',
    hint: 'Rate-Limit eines Anbieters ist abgelaufen',
    soundEnabledKey: 'sessionDashboard.sound.limitAvailable.enabled',
    soundKey: 'sessionDashboard.sound.limitAvailable.sound'
  },
  {
    id: 'tasks',
    label: 'Tab: ⚡ Tasks',
    hint: 'Projekt-Task oder Build abgeschlossen',
    toastKey: 'sessionDashboard.notifications.tasks',
    progressKey: 'sessionDashboard.tasks.showProgressNotification',
    soundEnabledKey: 'sessionDashboard.sound.tasks.enabled',
    soundKey: 'sessionDashboard.sound.tasks.sound',
    soundFailedKey: 'sessionDashboard.sound.tasks.soundFailed'
  },
  {
    id: 'audits',
    label: 'Tab: 🛡️ Audits',
    hint: 'Code-Review, Security- oder Performance-Audit beendet',
    toastKey: 'sessionDashboard.notifications.audits',
    progressKey: 'sessionDashboard.audits.showProgressNotification',
    soundEnabledKey: 'sessionDashboard.sound.audits.enabled',
    soundKey: 'sessionDashboard.sound.audits.sound',
    soundFailedKey: 'sessionDashboard.sound.audits.soundFailed'
  },
  {
    id: 'jenkins',
    label: 'Tab: 🚀 Deploys (Jenkins)',
    hint: 'Selbst gestarteter Jenkins-Build abgeschlossen',
    toastKey: 'sessionDashboard.notifications.jenkins',
    soundEnabledKey: 'sessionDashboard.sound.jenkins.enabled',
    soundKey: 'sessionDashboard.sound.jenkins.sound',
    soundFailedKey: 'sessionDashboard.sound.jenkins.soundFailed'
  },
  {
    id: 'releases',
    label: 'Tab: 🏷️ Releases (JIRA)',
    hint: 'Kommendes Release ist komplett grün',
    toastKey: 'sessionDashboard.notifications.releases',
    soundEnabledKey: 'sessionDashboard.sound.releases.enabled',
    soundKey: 'sessionDashboard.sound.releases.sound'
  }
];

function extractPackageProperties() {
  const sections = Array.isArray(pkg.contributes && pkg.contributes.configuration)
    ? pkg.contributes.configuration
    : [];
  const result = {};
  for (const sec of sections) {
    const props = (sec && sec.properties) || {};
    for (const [fullKey, schema] of Object.entries(props)) {
      result[fullKey] = {
        ...schema,
        packageCategory: sec.title || ''
      };
    }
  }
  return result;
}

const PACKAGE_PROPERTIES = extractPackageProperties();

function splitSettingKey(fullKey) {
  const prefix = 'sessionDashboard.';
  if (!fullKey.startsWith(prefix)) {
    throw new Error(`Ungültiger Einstellungs-Schlüssel: ${fullKey}`);
  }
  const rest = fullKey.slice(prefix.length);
  const lastDot = rest.lastIndexOf('.');
  if (lastDot === -1) {
    return { section: 'sessionDashboard', key: rest };
  }
  return {
    section: `sessionDashboard.${rest.slice(0, lastDot)}`,
    key: rest.slice(lastDot + 1)
  };
}

function normalizeDefaultTab(value) {
  const raw = String(value || 'board').trim();
  if (!raw || raw === 'sessions') return 'board';
  return raw;
}

function resolveSettingsCategory(target) {
  const t = String(target || '').trim();
  if (!t) return 'tabs';
  if (t === 'board' || t === 'office' || t === 'analyse' || t === 'history' || t === 'sessions' || t === 'tabs') return 'tabs';
  if (t === 'providers') return 'providers';
  if (t === 'statusBar' || t === 'quota') return 'statusBar';
  if (t === 'sound' || t === 'sounds' || t === 'notifications') return 'notifications';
  if (t === 'jenkins' || t === 'deploys') return 'jenkins';
  if (t === 'releases' || t === 'myIssues' || t === 'jira') return 'jira';
  if (t === 'tasks' || t === 'audits' || t === 'logs' || t === 'automation') return 'automation';
  if (t === 'updates') return 'updates';
  return 'tabs';
}

function readSettingState(fullKey, schema) {
  const { section, key } = splitSettingKey(fullKey);
  const cfg = vscode.workspace.getConfiguration(section);
  const inspected = typeof cfg.inspect === 'function' ? cfg.inspect(key) : null;
  const defaultValue = inspected && inspected.defaultValue !== undefined ? inspected.defaultValue : schema.default;
  const value = cfg.get(key, defaultValue);
  const globalDefined = inspected && inspected.globalValue !== undefined;
  const workspaceDefined = inspected && (inspected.workspaceValue !== undefined || inspected.workspaceFolderValue !== undefined);
  const isModified = globalDefined
    ? JSON.stringify(inspected.globalValue) !== JSON.stringify(defaultValue)
    : JSON.stringify(value) !== JSON.stringify(defaultValue);
  return {
    value,
    defaultValue,
    isModified: Boolean(isModified || workspaceDefined),
    hasWorkspaceOverride: Boolean(workspaceDefined)
  };
}

function getTabControlList(valuesByKey, jenkinsTokenStored) {
  const credsPath = String(valuesByKey['sessionDashboard.releases.credentialsFile'] || '').trim();
  const credsExists = Boolean(credsPath && fs.existsSync(credsPath));
  const jenkinsUrl = String(valuesByKey['sessionDashboard.jenkins.baseUrl'] || '').trim();
  const jenkinsUser = String(valuesByKey['sessionDashboard.jenkins.user'] || '').trim();
  const myIssuesUser = String(valuesByKey['sessionDashboard.myIssues.user'] || '').trim();

  return TAB_DEFINITIONS.map((tab) => {
    const enabled = Boolean(valuesByKey[tab.settingKey]);
    let status = enabled ? 'active' : 'off';
    let warning = '';
    let settingsCategory = 'tabs';

    if (tab.id === 'jenkins') {
      settingsCategory = 'jenkins';
      if (enabled && (!jenkinsUrl || !jenkinsUser || !jenkinsTokenStored)) {
        status = 'setup';
        warning = !jenkinsUrl
          ? 'Jenkins-URL fehlt'
          : (!jenkinsUser ? 'Benutzername fehlt' : 'API-Token fehlt');
      }
    } else if (tab.id === 'releases') {
      settingsCategory = 'jira';
      if (enabled && !credsPath) {
        status = 'setup';
        warning = 'JIRA-Zugangsdatei fehlt';
      } else if (enabled && !credsExists) {
        status = 'setup';
        warning = 'Zugangsdatei nicht gefunden';
      }
    } else if (tab.id === 'myIssues') {
      settingsCategory = 'jira';
      if (enabled && (!credsPath || !credsExists)) {
        status = 'setup';
        warning = !credsPath ? 'JIRA-Zugangsdatei fehlt' : 'Zugangsdatei nicht gefunden';
      } else if (enabled && !myIssuesUser) {
        status = 'setup';
        warning = 'JIRA-Benutzer fehlt';
      }
    } else if (tab.id === 'tasks' || tab.id === 'audits' || tab.id === 'logs') {
      settingsCategory = 'automation';
    }

    return {
      ...tab,
      enabled,
      status,
      warning,
      settingsCategory
    };
  });
}

async function buildSettingsSnapshot({ secrets } = {}) {
  let jenkinsTokenStored = false;
  if (secrets && typeof secrets.get === 'function') {
    jenkinsTokenStored = Boolean(await secrets.get(JENKINS_SECRET_KEY));
  }

  const items = [];
  const valuesByKey = {};

  for (const [fullKey, schema] of Object.entries(PACKAGE_PROPERTIES)) {
    const meta = SETTING_META[fullKey];
    if (!meta) continue;
    const state = readSettingState(fullKey, schema);
    valuesByKey[fullKey] = state.value;
    items.push({
      key: fullKey,
      category: meta.category,
      group: meta.group,
      label: meta.label,
      description: schema.description || '',
      markdownDescription: schema.markdownDescription || '',
      type: schema.type,
      enum: Array.isArray(schema.enum) ? schema.enum : null,
      enumDescriptions: Array.isArray(schema.enumDescriptions) ? schema.enumDescriptions : null,
      minimum: typeof schema.minimum === 'number' ? schema.minimum : null,
      maximum: typeof schema.maximum === 'number' ? schema.maximum : null,
      uiType: meta.uiType || null,
      presets: meta.presets || null,
      placeholders: meta.placeholders || null,
      placeholder: meta.placeholder || '',
      keyHeader: meta.keyHeader || 'Schlüssel',
      valueHeader: meta.valueHeader || 'Wert',
      browseFolderValue: Boolean(meta.browseFolderValue),
      fixedKeys: meta.fixedKeys || null,
      tabId: meta.tabId || null,
      value: state.value,
      defaultValue: state.defaultValue,
      isModified: state.isModified,
      hasWorkspaceOverride: state.hasWorkspaceOverride
    });
  }

  const tabs = getTabControlList(valuesByKey, jenkinsTokenStored);

  return {
    categories: SETTINGS_CATEGORIES,
    items,
    tabs,
    matrixRows: MATRIX_ROWS,
    jenkinsTokenStored,
    normalizedDefaultTab: normalizeDefaultTab(valuesByKey['sessionDashboard.defaultTab'])
  };
}

function validateAndCoerceValue(fullKey, rawValue) {
  const schema = PACKAGE_PROPERTIES[fullKey];
  if (!schema) throw new Error(`Unbekannte Einstellung: ${fullKey}`);

  if (schema.type === 'boolean') return Boolean(rawValue);

  if (schema.type === 'integer' || schema.type === 'number') {
    const num = Number(rawValue);
    if (!Number.isFinite(num)) throw new Error(`${fullKey}: Ungültige Zahl.`);
    const coerced = schema.type === 'integer' ? Math.round(num) : num;
    if (Array.isArray(schema.enum) && !schema.enum.includes(coerced)) {
      throw new Error(`${fullKey}: Ungültiger Wert „${coerced}“.`);
    }
    if (typeof schema.minimum === 'number' && coerced < schema.minimum) {
      throw new Error(`${fullKey}: Wert muss mindestens ${schema.minimum} sein.`);
    }
    if (typeof schema.maximum === 'number' && coerced > schema.maximum) {
      throw new Error(`${fullKey}: Wert darf höchstens ${schema.maximum} sein.`);
    }
    return coerced;
  }

  if (schema.type === 'string') {
    const str = String(rawValue == null ? '' : rawValue);
    if (Array.isArray(schema.enum) && !schema.enum.includes(str)) {
      throw new Error(`${fullKey}: Ungültiger Wert „${str}“.`);
    }
    if (schema.pattern) {
      const re = new RegExp(schema.pattern);
      if (!re.test(str.trim())) {
        throw new Error(`${fullKey}: Wert entspricht nicht dem erwarteten Format (${schema.pattern}).`);
      }
      return str.trim();
    }
    return str;
  }

  if (schema.type === 'array') {
    if (!Array.isArray(rawValue)) throw new Error(`${fullKey}: Array erwartet.`);
    if (schema.items && schema.items.type === 'string') {
      return rawValue.map((v) => String(v || '').trim()).filter(Boolean);
    }
    return rawValue
      .filter((row) => row && typeof row === 'object')
      .map((row) => ({
        taskName: String(row.taskName || '').trim(),
        displayName: String(row.displayName || '').trim(),
        associatedLog: String(row.associatedLog || '').trim(),
        defaultSchedule: String(row.defaultSchedule || '').trim()
      }))
      .filter((row) => row.taskName && row.displayName && row.associatedLog);
  }

  if (schema.type === 'object') {
    if (!rawValue || typeof rawValue !== 'object' || Array.isArray(rawValue)) {
      throw new Error(`${fullKey}: Objekt erwartet.`);
    }
    const clean = {};
    for (const [k, v] of Object.entries(rawValue)) {
      const key = String(k || '').trim();
      if (!key) continue;
      clean[key] = String(v == null ? '' : v).trim();
    }
    return clean;
  }

  return rawValue;
}

async function updateSettingValue(fullKey, rawValue) {
  const coerced = validateAndCoerceValue(fullKey, rawValue);
  const { section, key } = splitSettingKey(fullKey);
  await vscode.workspace.getConfiguration(section).update(key, coerced, vscode.ConfigurationTarget.Global);
  return coerced;
}

async function resetSettingValue(fullKey) {
  if (!PACKAGE_PROPERTIES[fullKey]) {
    throw new Error(`Unbekannte Einstellung: ${fullKey}`);
  }
  const { section, key } = splitSettingKey(fullKey);
  await vscode.workspace.getConfiguration(section).update(key, undefined, vscode.ConfigurationTarget.Global);
}

async function browsePathForSetting({ fullKey, mapKey, mode }) {
  const isFile = mode === 'file';
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: isFile,
    canSelectFolders: !isFile,
    canSelectMany: false,
    title: isFile ? 'JSON-Datei auswählen' : 'Ordner auswählen',
    filters: isFile ? { 'JSON-Dateien': ['json'] } : undefined
  });
  if (!picked || !picked.length) return null;
  const fsPath = picked[0].fsPath;
  if (fullKey && mapKey) {
    const schema = PACKAGE_PROPERTIES[fullKey];
    const current = readSettingState(fullKey, schema).value || {};
    const next = { ...current, [mapKey]: fsPath };
    await updateSettingValue(fullKey, next);
    return { path: fsPath, mapKey, updated: true };
  }
  if (fullKey) {
    await updateSettingValue(fullKey, fsPath);
    return { path: fsPath, updated: true };
  }
  return { path: fsPath, updated: false };
}

async function testJenkinsConnection(secrets) {
  const cfg = getJenkinsConfig();
  if (!cfg.baseUrl) return { ok: false, message: 'Keine Jenkins-Basis-URL eingetragen.' };
  const result = await fetchJenkinsJobs(secrets);
  if (result.state === 'ok') {
    const count = Array.isArray(result.pipelines) ? result.pipelines.length : 0;
    return { ok: true, message: `Verbindung erfolgreich (${count} Pipeline${count === 1 ? '' : 's'} gefunden).` };
  }
  return { ok: false, message: result.message || `Status: ${result.state}` };
}

async function testJiraConnection() {
  const credsFile = String(vscode.workspace.getConfiguration('sessionDashboard.releases').get('credentialsFile', '') || '').trim();
  if (!credsFile) return { ok: false, message: 'Keine JIRA-Zugangsdatei hinterlegt.' };
  if (!fs.existsSync(credsFile)) return { ok: false, message: `Zugangsdatei nicht gefunden: ${credsFile}` };
  try {
    const { baseUrl, authString } = readCredentials(credsFile);
    const me = await requestJson(`${baseUrl}/rest/api/3/myself`, authString);
    const name = (me && (me.displayName || me.emailAddress)) || 'Unbekannt';
    return { ok: true, message: `Verbunden als ${name} (${baseUrl}).` };
  } catch (err) {
    return { ok: false, message: (err && err.message) || String(err) };
  }
}

function getSettingsStyles() {
  return `
  /* Tab-Control Popover */
  .tabs-popover-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
  }
  .tabs-popover-btn {
    background: rgba(128, 128, 128, 0.1);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    border-radius: 6px;
    padding: 6px 9px;
    font-size: 13px;
    font-weight: 600;
    color: var(--vscode-foreground);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    line-height: 1.2;
    transition: all 0.15s ease;
  }
  .tabs-popover-btn:hover,
  .tabs-popover-btn.open {
    background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.22));
    border-color: var(--vscode-focusBorder, #007fd4);
  }
  .tabs-popover-count {
    font-size: 11px;
    padding: 1px 5px;
    border-radius: 9px;
    background: rgba(128, 128, 128, 0.22);
    font-weight: 600;
  }
  .tabs-popover {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    width: 340px;
    background: var(--vscode-editorWidget-background, var(--vscode-sideBar-background, #252526));
    border: 1px solid var(--vscode-editorWidget-border, var(--vscode-widget-border, rgba(128, 128, 128, 0.35)));
    border-radius: 8px;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.4);
    z-index: 2500;
    padding: 10px;
    display: none;
    flex-direction: column;
    gap: 8px;
  }
  .tabs-popover.open { display: flex; }
  .tabs-popover-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
    font-size: 12px;
    font-weight: 700;
  }
  .tabs-popover-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .tabs-popover-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 6px;
    background: rgba(128, 128, 128, 0.06);
  }
  .tabs-popover-row:hover {
    background: rgba(128, 128, 128, 0.14);
  }
  .tabs-popover-info {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 1px;
  }
  .tabs-popover-name {
    font-size: 12.5px;
    font-weight: 600;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .tabs-popover-sub {
    font-size: 11px;
    color: var(--vscode-descriptionForeground);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tabs-popover-warn {
    font-size: 10.5px;
    color: #f59e0b;
    cursor: pointer;
    text-decoration: underline;
    background: none;
    border: none;
    padding: 0;
    text-align: left;
  }
  .tabs-popover-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-top: 6px;
    border-top: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
  }

  /* Toggle Switch */
  .ai-switch {
    position: relative;
    display: inline-block;
    width: 34px;
    height: 19px;
    flex-shrink: 0;
  }
  .ai-switch input {
    opacity: 0;
    width: 0;
    height: 0;
  }
  .ai-switch-slider {
    position: absolute;
    cursor: pointer;
    inset: 0;
    background: rgba(128, 128, 128, 0.35);
    border-radius: 19px;
    transition: 0.16s ease;
  }
  .ai-switch-slider::before {
    content: "";
    position: absolute;
    height: 13px;
    width: 13px;
    left: 3px;
    bottom: 3px;
    background: #fff;
    border-radius: 50%;
    transition: 0.16s ease;
  }
  .ai-switch input:checked + .ai-switch-slider {
    background: var(--vscode-button-background, #0e639c);
  }
  .ai-switch input:checked + .ai-switch-slider::before {
    transform: translateX(15px);
  }

  /* Settings View */
  .settings-view {
    display: none;
    flex-direction: column;
    gap: 14px;
    width: 100%;
    max-width: 1320px;
    margin: 0 auto;
  }
  .settings-topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 8px;
    background: var(--vscode-editorWidget-background, rgba(128, 128, 128, 0.08));
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
    position: sticky;
    top: 0;
    z-index: 40;
  }
  .settings-topbar-left {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .settings-title {
    font-size: 15px;
    font-weight: 700;
    margin: 0;
  }
  .settings-save-pill {
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 10px;
    background: rgba(46, 160, 67, 0.18);
    color: #3fb950;
    font-weight: 600;
    opacity: 0;
    transition: opacity 0.2s ease;
  }
  .settings-save-pill.visible { opacity: 1; }
  .settings-save-pill.error {
    background: rgba(248, 81, 73, 0.18);
    color: var(--vscode-errorForeground, #f14c4c);
    opacity: 1;
  }
  .settings-topbar-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .settings-search-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
  }
  .settings-search-input {
    width: 240px;
    padding: 5px 26px 5px 10px;
    border-radius: 5px;
    border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.35));
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    font-size: 12.5px;
  }
  .settings-search-input:focus {
    outline: 1px solid var(--vscode-focusBorder, #007fd4);
  }
  .settings-search-clear {
    position: absolute;
    right: 6px;
    background: none;
    border: none;
    color: var(--vscode-descriptionForeground);
    cursor: pointer;
    font-size: 12px;
    display: none;
  }
  .settings-body {
    display: grid;
    grid-template-columns: 235px minmax(0, 1fr);
    gap: 16px;
    align-items: start;
  }
  @media (max-width: 820px) {
    .settings-body { grid-template-columns: 1fr; }
  }
  .settings-nav {
    display: flex;
    flex-direction: column;
    gap: 4px;
    position: sticky;
    top: 64px;
    padding: 8px;
    border-radius: 8px;
    background: var(--vscode-editorWidget-background, rgba(128, 128, 128, 0.06));
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.18));
  }
  .settings-nav-btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    text-align: left;
    padding: 8px 10px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--vscode-foreground);
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.12s ease;
  }
  .settings-nav-btn:hover {
    background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.14));
  }
  .settings-nav-btn.active {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    font-weight: 600;
  }
  .settings-nav-badge {
    font-size: 10.5px;
    padding: 1px 6px;
    border-radius: 10px;
    background: rgba(128, 128, 128, 0.25);
    font-weight: 600;
  }
  .settings-nav-btn.active .settings-nav-badge {
    background: rgba(255, 255, 255, 0.22);
  }
  .settings-main {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }
  .settings-cat-header {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.2));
  }
  .settings-cat-header h2 {
    margin: 0;
    font-size: 16px;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .settings-cat-header p {
    margin: 0;
    font-size: 12px;
    color: var(--vscode-descriptionForeground);
  }
  .settings-group-card {
    background: var(--vscode-editorWidget-background, rgba(128, 128, 128, 0.06));
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.18));
    border-radius: 8px;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .settings-group-title {
    font-size: 13px;
    font-weight: 700;
    margin: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.14));
  }
  .settings-tab-cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    gap: 10px;
  }
  .settings-tab-card {
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.22));
    border-radius: 7px;
    padding: 10px 12px;
    background: rgba(128, 128, 128, 0.05);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .settings-tab-card.active {
    border-color: color-mix(in srgb, var(--vscode-button-background, #0e639c) 60%, transparent);
    background: color-mix(in srgb, var(--vscode-button-background, #0e639c) 7%, transparent);
  }
  .settings-tab-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .settings-tab-card-title {
    font-size: 13px;
    font-weight: 700;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .settings-tab-card-desc {
    font-size: 11.5px;
    color: var(--vscode-descriptionForeground);
  }
  .settings-tab-badge {
    font-size: 10.5px;
    padding: 2px 7px;
    border-radius: 10px;
    font-weight: 600;
    width: fit-content;
  }
  .settings-tab-badge.active { background: rgba(46, 160, 67, 0.2); color: #3fb950; }
  .settings-tab-badge.off { background: rgba(128, 128, 128, 0.2); color: var(--vscode-descriptionForeground); }
  .settings-tab-badge.setup { background: rgba(245, 158, 11, 0.2); color: #f59e0b; cursor: pointer; border: none; }
  .settings-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(240px, 380px);
    gap: 14px;
    align-items: start;
    padding: 8px 10px;
    border-radius: 6px;
    border-left: 3px solid transparent;
  }
  .settings-row.modified {
    border-left-color: var(--vscode-button-background, #0e639c);
    background: rgba(128, 128, 128, 0.05);
  }
  .settings-row.wide-control {
    grid-template-columns: 1fr;
    gap: 8px;
  }
  @media (max-width: 960px) {
    .settings-row { grid-template-columns: 1fr; gap: 8px; }
  }
  .settings-row-info {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .settings-row-head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }
  .settings-row-label {
    font-size: 12.8px;
    font-weight: 600;
  }
  .settings-key-pill {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 10.5px;
    padding: 1px 5px;
    border-radius: 4px;
    background: rgba(128, 128, 128, 0.14);
    color: var(--vscode-descriptionForeground);
  }
  .settings-row-desc {
    font-size: 11.8px;
    color: var(--vscode-descriptionForeground);
    line-height: 1.45;
  }
  .settings-row-control {
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: stretch;
  }
  .settings-control-inline {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .settings-input,
  .settings-select,
  .settings-textarea {
    width: 100%;
    box-sizing: border-box;
    padding: 5px 8px;
    border-radius: 4px;
    border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.35));
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    font-family: inherit;
    font-size: 12.5px;
  }
  .settings-textarea {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 12px;
    min-height: 150px;
    resize: vertical;
    line-height: 1.45;
  }
  .settings-btn {
    padding: 5px 10px;
    border-radius: 4px;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.3));
    background: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.16));
    color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }
  .settings-btn:hover {
    background: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.28));
  }
  .settings-btn.primary {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border-color: transparent;
  }
  .settings-btn.primary:hover {
    background: var(--vscode-button-hoverBackground);
  }
  .settings-reset-btn {
    background: transparent;
    border: 1px solid transparent;
    color: var(--vscode-descriptionForeground);
    cursor: pointer;
    font-size: 12px;
    padding: 2px 5px;
    border-radius: 4px;
  }
  .settings-reset-btn:hover {
    background: rgba(128, 128, 128, 0.18);
    color: var(--vscode-foreground);
  }
  .settings-chips-box {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 6px;
    border-radius: 5px;
    border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.3));
    background: rgba(128, 128, 128, 0.04);
  }
  .settings-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 12px;
    background: rgba(128, 128, 128, 0.2);
    font-size: 11.5px;
  }
  .settings-chip button {
    background: none;
    border: none;
    color: inherit;
    cursor: pointer;
    padding: 0 2px;
    font-size: 11px;
    opacity: 0.75;
  }
  .settings-chip button:hover { opacity: 1; }
  .settings-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  .settings-table th,
  .settings-table td {
    padding: 7px 8px;
    border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.16));
    text-align: left;
    vertical-align: middle;
  }
  .settings-table th {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.3px;
    color: var(--vscode-descriptionForeground);
  }
  .settings-placeholders {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    align-items: center;
  }
  .settings-placeholder-btn {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11px;
    padding: 2px 6px;
    border-radius: 4px;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.3));
    background: rgba(128, 128, 128, 0.1);
    color: var(--vscode-foreground);
    cursor: pointer;
  }
  .settings-placeholder-btn:hover {
    background: rgba(128, 128, 128, 0.24);
  }
  .settings-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    padding: 9px 12px;
    border-radius: 6px;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
    background: rgba(128, 128, 128, 0.08);
    font-size: 12px;
  }
  .settings-banner.ok { border-color: rgba(63, 185, 80, 0.45); background: rgba(46, 160, 67, 0.1); }
  .settings-banner.err { border-color: rgba(248, 81, 73, 0.45); background: rgba(248, 81, 73, 0.1); }
  .settings-statusbar-preview {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11.5px;
    padding: 6px 10px;
    border-radius: 5px;
    background: rgba(0, 0, 0, 0.22);
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
  }
  `;
}

function getSettingsHtml() {
  return `
<div class="settings-view" id="settings-view">
  <div class="settings-topbar">
    <div class="settings-topbar-left">
      <button class="settings-btn" id="settings-back-btn" title="Zurück zur vorherigen Ansicht">← Zurück</button>
      <h1 class="settings-title">⚙️ AI Sessions Einstellungen</h1>
      <span class="settings-save-pill" id="settings-save-pill">✓ Gespeichert</span>
    </div>
    <div class="settings-topbar-right">
      <div class="settings-search-wrap">
        <input type="text" class="settings-search-input" id="settings-search-input" placeholder="Einstellungen durchsuchen..." autocomplete="off" spellcheck="false">
        <button class="settings-search-clear" id="settings-search-clear" title="Suche leeren">✕</button>
      </div>
      <button class="settings-btn" id="settings-modified-only-btn" title="Nur geänderte Einstellungen anzeigen">Geändert (0)</button>
      <button class="settings-btn" id="settings-open-json-btn" title="In settings.json öffnen">{} settings.json</button>
      <button class="settings-btn" id="settings-open-vscode-btn" title="Nativen VS-Code-Einstellungseditor öffnen">VS Code UI</button>
    </div>
  </div>
  <div class="settings-body">
    <nav class="settings-nav" id="settings-nav"></nav>
    <div class="settings-main" id="settings-main">
      <div class="settings-group-card">Lade Einstellungen...</div>
    </div>
  </div>
</div>`;
}

function getSettingsClientScript() {
  return `
  // --- Tab Control Popover & Settings View ---
  const btnTabsPopover = document.getElementById('btn-tabs-popover');
  const tabsPopoverEl = document.getElementById('tabs-popover');
  const tabsPopoverList = document.getElementById('tabs-popover-list');
  const tabsPopoverCount = document.getElementById('tabs-popover-count');
  const tabsPopoverOpenSettings = document.getElementById('tabs-popover-open-settings');

  const settingsViewEl = document.getElementById('settings-view');
  const settingsNavEl = document.getElementById('settings-nav');
  const settingsMainEl = document.getElementById('settings-main');
  const settingsBackBtn = document.getElementById('settings-back-btn');
  const settingsSearchInput = document.getElementById('settings-search-input');
  const settingsSearchClear = document.getElementById('settings-search-clear');
  const settingsModifiedOnlyBtn = document.getElementById('settings-modified-only-btn');
  const settingsOpenJsonBtn = document.getElementById('settings-open-json-btn');
  const settingsOpenVscodeBtn = document.getElementById('settings-open-vscode-btn');
  const settingsSavePill = document.getElementById('settings-save-pill');

  let settingsSnapshot = null;
  let activeSettingsCategory = 'tabs';
  let settingsSearchQuery = '';
  let settingsModifiedOnly = false;
  let lastNonSettingsViewMode = 'board';
  let settingsSavePillTimer = null;
  let jenkinsTestResult = null;
  let jiraTestResult = null;
  let pendingSettingsRender = false;

  function showSettingsStatus(text, isError) {
    if (!settingsSavePill) return;
    settingsSavePill.textContent = text;
    settingsSavePill.classList.toggle('error', Boolean(isError));
    settingsSavePill.classList.add('visible');
    if (settingsSavePillTimer) clearTimeout(settingsSavePillTimer);
    if (!isError) {
      settingsSavePillTimer = setTimeout(() => {
        settingsSavePill.classList.remove('visible');
      }, 2200);
    }
  }

  function updateTabsPopoverUI(tabControls) {
    if (!Array.isArray(tabControls)) return;
    const activeCount = tabControls.filter((t) => t.enabled).length;
    if (tabsPopoverCount) {
      tabsPopoverCount.textContent = String(activeCount + 1);
    }
    if (!tabsPopoverList) return;
    tabsPopoverList.innerHTML = '';
    tabControls.forEach((tab) => {
      const row = document.createElement('div');
      row.className = 'tabs-popover-row';

      const info = document.createElement('div');
      info.className = 'tabs-popover-info';

      const name = document.createElement('div');
      name.className = 'tabs-popover-name';
      name.textContent = tab.icon + ' ' + tab.label;
      info.append(name);

      if (tab.status === 'setup' && tab.warning) {
        const warnBtn = document.createElement('button');
        warnBtn.type = 'button';
        warnBtn.className = 'tabs-popover-warn';
        warnBtn.textContent = '⚠ ' + tab.warning + ' (einrichten)';
        warnBtn.addEventListener('click', () => {
          closeTabsPopover();
          openSettingsView(tab.settingsCategory);
        });
        info.append(warnBtn);
      } else {
        const sub = document.createElement('div');
        sub.className = 'tabs-popover-sub';
        sub.textContent = tab.description;
        info.append(sub);
      }

      const label = document.createElement('label');
      label.className = 'ai-switch';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(tab.enabled);
      cb.setAttribute('aria-label', tab.label + ' aktivieren');
      cb.addEventListener('change', () => {
        vscode.postMessage({ action: 'updateSetting', key: tab.settingKey, value: cb.checked });
      });
      const slider = document.createElement('span');
      slider.className = 'ai-switch-slider';
      label.append(cb, slider);

      row.append(info, label);
      tabsPopoverList.append(row);
    });
  }

  function closeTabsPopover() {
    if (tabsPopoverEl) tabsPopoverEl.classList.remove('open');
    if (btnTabsPopover) btnTabsPopover.classList.remove('open');
  }

  if (btnTabsPopover && tabsPopoverEl) {
    btnTabsPopover.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !tabsPopoverEl.classList.contains('open');
      tabsPopoverEl.classList.toggle('open', willOpen);
      btnTabsPopover.classList.toggle('open', willOpen);
      if (willOpen && !settingsSnapshot) {
        vscode.postMessage({ action: 'requestSettings' });
      }
    });
    tabsPopoverEl.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => closeTabsPopover());
  }

  if (tabsPopoverOpenSettings) {
    tabsPopoverOpenSettings.addEventListener('click', () => {
      closeTabsPopover();
      openSettingsView('tabs');
    });
  }

  function openSettingsView(categoryTarget) {
    if (currentViewMode !== 'settings') {
      lastNonSettingsViewMode = currentViewMode;
    }
    if (categoryTarget) {
      const map = {
        board: 'tabs', office: 'tabs', analyse: 'tabs', history: 'tabs', sessions: 'tabs', tabs: 'tabs',
        providers: 'providers', statusBar: 'statusBar', quota: 'statusBar',
        sound: 'notifications', sounds: 'notifications', notifications: 'notifications',
        jenkins: 'jenkins', deploys: 'jenkins',
        releases: 'jira', myIssues: 'jira', jira: 'jira',
        tasks: 'automation', audits: 'automation', logs: 'automation', automation: 'automation',
        updates: 'updates'
      };
      activeSettingsCategory = map[categoryTarget] || activeSettingsCategory || 'tabs';
    }
    setViewMode('settings');
    vscode.postMessage({ action: 'requestSettings', category: activeSettingsCategory });
  }

  function sendSettingUpdate(key, value) {
    vscode.postMessage({ action: 'updateSetting', key, value });
  }

  function sendSettingReset(key) {
    vscode.postMessage({ action: 'resetSetting', key });
  }

  function getSettingItem(key) {
    if (!settingsSnapshot || !Array.isArray(settingsSnapshot.items)) return null;
    return settingsSnapshot.items.find((i) => i.key === key) || null;
  }

  function createResetButton(item) {
    if (!item || !item.isModified) return null;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'settings-reset-btn';
    btn.textContent = '↺';
    btn.title = 'Auf Standardwert zurücksetzen';
    btn.addEventListener('click', () => sendSettingReset(item.key));
    return btn;
  }

  function buildStatusBarPreviewText(format) {
    if (format === 'text') return 'Claude: 42% · AG: 18% · Codex: 10% · Copilot: 25%';
    if (format === '5h') return '$(claude) 42% (5h) · $(ag) 18% (5h) · $(codex) 10% (5h) · $(copilot) 25% (Monat)';
    if (format === 'both') return '$(claude) 42%/61% · $(ag) 18%/30% · $(codex) 10%/22% · $(copilot) 25%/40%';
    if (format === 'detailed') return '$(claude) 42% (5h) · 61% (7d) · $(ag) 18% (5h) · 30% (7d) · $(copilot) 25% (Monat) · 40% (Budget)';
    if (format === 'off') return 'Nur Icon in der Statusleiste (Quotas im Tooltip beim Hover)';
    return '$(claude) 42% · $(ag) 18% · $(codex) 10% · $(copilot) 25%';
  }

  function createChipsEditor(item, ordered) {
    const wrap = document.createElement('div');
    wrap.className = 'settings-row-control';

    const list = Array.isArray(item.value) ? [...item.value] : [];
    const box = document.createElement('div');
    box.className = 'settings-chips-box';

    const renderChips = () => {
      box.innerHTML = '';
      if (list.length === 0) {
        const empty = document.createElement('span');
        empty.style.fontSize = '11.5px';
        empty.style.color = 'var(--vscode-descriptionForeground)';
        empty.textContent = 'Keine Einträge';
        box.append(empty);
      } else {
        list.forEach((val, idx) => {
          const chip = document.createElement('span');
          chip.className = 'settings-chip';
          const txt = document.createElement('span');
          txt.textContent = val;
          chip.append(txt);

          if (ordered) {
            const up = document.createElement('button');
            up.type = 'button';
            up.textContent = '↑';
            up.title = 'Nach oben';
            up.disabled = idx === 0;
            up.addEventListener('click', () => {
              const tmp = list[idx - 1];
              list[idx - 1] = list[idx];
              list[idx] = tmp;
              sendSettingUpdate(item.key, list);
            });
            const down = document.createElement('button');
            down.type = 'button';
            down.textContent = '↓';
            down.title = 'Nach unten';
            down.disabled = idx === list.length - 1;
            down.addEventListener('click', () => {
              const tmp = list[idx + 1];
              list[idx + 1] = list[idx];
              list[idx] = tmp;
              sendSettingUpdate(item.key, list);
            });
            chip.append(up, down);
          }

          const del = document.createElement('button');
          del.type = 'button';
          del.textContent = '✕';
          del.title = 'Entfernen';
          del.addEventListener('click', () => {
            list.splice(idx, 1);
            sendSettingUpdate(item.key, list);
          });
          chip.append(del);
          box.append(chip);
        });
      }
    };
    renderChips();

    const addRow = document.createElement('div');
    addRow.className = 'settings-control-inline';
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'settings-input';
    inp.placeholder = item.placeholder || 'Neuen Eintrag hinzufügen...';
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'settings-btn';
    addBtn.textContent = '+ Hinzufügen';
    const commitAdd = () => {
      const v = inp.value.trim();
      if (!v) return;
      if (!list.includes(v)) {
        list.push(v);
        sendSettingUpdate(item.key, list);
      }
      inp.value = '';
    };
    addBtn.addEventListener('click', commitAdd);
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitAdd();
      }
    });
    addRow.append(inp, addBtn);
    wrap.append(box, addRow);
    return wrap;
  }

  function createKvMapEditor(item) {
    const wrap = document.createElement('div');
    wrap.className = 'settings-row-control';
    const obj = (item.value && typeof item.value === 'object' && !Array.isArray(item.value)) ? { ...item.value } : {};
    const entries = Object.entries(obj);

    const table = document.createElement('table');
    table.className = 'settings-table';
    table.innerHTML = '<thead><tr><th>' + escapeHtml(item.keyHeader) + '</th><th>' + escapeHtml(item.valueHeader) + '</th><th style="width:70px;"></th></tr></thead>';
    const tbody = document.createElement('tbody');

    const saveEntries = (nextEntries) => {
      const next = {};
      nextEntries.forEach(([k, v]) => {
        const cleanK = String(k || '').trim();
        if (cleanK) next[cleanK] = String(v == null ? '' : v).trim();
      });
      sendSettingUpdate(item.key, next);
    };

    entries.forEach(([k, v], idx) => {
      const tr = document.createElement('tr');
      const tdK = document.createElement('td');
      const inpK = document.createElement('input');
      inpK.type = 'text';
      inpK.className = 'settings-input';
      inpK.value = k;

      const tdV = document.createElement('td');
      const valWrap = document.createElement('div');
      valWrap.className = 'settings-control-inline';
      const inpV = document.createElement('input');
      inpV.type = 'text';
      inpV.className = 'settings-input';
      inpV.value = String(v == null ? '' : v);
      valWrap.append(inpV);
      if (item.browseFolderValue) {
        const brBtn = document.createElement('button');
        brBtn.type = 'button';
        brBtn.className = 'settings-btn';
        brBtn.textContent = '📁';
        brBtn.title = 'Ordner wählen';
        brBtn.addEventListener('click', () => {
          vscode.postMessage({ action: 'browseSettingPath', key: item.key, mapKey: inpK.value.trim() || k, mode: 'folder' });
        });
        valWrap.append(brBtn);
      }

      const commitRow = () => {
        entries[idx] = [inpK.value.trim(), inpV.value.trim()];
        saveEntries(entries);
      };
      inpK.addEventListener('change', commitRow);
      inpV.addEventListener('change', commitRow);

      const tdAct = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'settings-btn';
      delBtn.textContent = '🗑️';
      delBtn.title = 'Eintrag entfernen';
      delBtn.addEventListener('click', () => {
        entries.splice(idx, 1);
        saveEntries(entries);
      });

      tdK.append(inpK);
      tdV.append(valWrap);
      tdAct.append(delBtn);
      tr.append(tdK, tdV, tdAct);
      tbody.append(tr);
    });
    table.append(tbody);
    wrap.append(table);

    const addBar = document.createElement('div');
    addBar.className = 'settings-control-inline';
    const newK = document.createElement('input');
    newK.type = 'text';
    newK.className = 'settings-input';
    newK.placeholder = item.keyHeader + '...';
    const newV = document.createElement('input');
    newV.type = 'text';
    newV.className = 'settings-input';
    newV.placeholder = item.valueHeader + '...';
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'settings-btn';
    addBtn.textContent = '+ Eintrag';
    addBtn.addEventListener('click', () => {
      if (!newK.value.trim()) return;
      entries.push([newK.value.trim(), newV.value.trim()]);
      saveEntries(entries);
    });
    addBar.append(newK, newV, addBtn);
    wrap.append(addBar);
    return wrap;
  }

  function createFixedMapEditor(item) {
    const wrap = document.createElement('div');
    wrap.className = 'settings-row-control';
    const obj = (item.value && typeof item.value === 'object') ? { ...item.value } : {};
    const table = document.createElement('table');
    table.className = 'settings-table';
    const tbody = document.createElement('tbody');
    (item.fixedKeys || []).forEach((fk) => {
      const tr = document.createElement('tr');
      const tdLabel = document.createElement('td');
      tdLabel.style.width = '220px';
      tdLabel.textContent = fk.label;
      const tdInp = document.createElement('td');
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'settings-input';
      inp.value = String(obj[fk.key] || '');
      inp.addEventListener('change', () => {
        obj[fk.key] = inp.value.trim();
        sendSettingUpdate(item.key, obj);
      });
      tdInp.append(inp);
      tr.append(tdLabel, tdInp);
      tbody.append(tr);
    });
    table.append(tbody);
    wrap.append(table);
    return wrap;
  }

  function createTasksTableEditor(item) {
    const wrap = document.createElement('div');
    wrap.className = 'settings-row-control';
    const rows = Array.isArray(item.value) ? item.value.map((r) => ({ ...r })) : [];

    const table = document.createElement('table');
    table.className = 'settings-table';
    table.innerHTML = '<thead><tr><th>Task-Name</th><th>Anzeigename</th><th>Logdatei</th><th>Zeitplan</th><th style="width:48px;"></th></tr></thead>';
    const tbody = document.createElement('tbody');

    const saveRows = () => sendSettingUpdate(item.key, rows);

    rows.forEach((r, idx) => {
      const tr = document.createElement('tr');
      ['taskName', 'displayName', 'associatedLog', 'defaultSchedule'].forEach((field) => {
        const td = document.createElement('td');
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'settings-input';
        inp.value = String(r[field] || '');
        inp.addEventListener('change', () => {
          rows[idx][field] = inp.value.trim();
          saveRows();
        });
        td.append(inp);
        tr.append(td);
      });
      const tdAct = document.createElement('td');
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'settings-btn';
      del.textContent = '🗑️';
      del.addEventListener('click', () => {
        rows.splice(idx, 1);
        saveRows();
      });
      tdAct.append(del);
      tr.append(tdAct);
      tbody.append(tr);
    });
    table.append(tbody);
    wrap.append(table);

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'settings-btn';
    addBtn.style.width = 'fit-content';
    addBtn.textContent = '+ Windows-Task hinzufügen';
    addBtn.addEventListener('click', () => {
      rows.push({
        taskName: 'DevBox-Neuer-Task',
        displayName: 'Neuer Task',
        associatedLog: 'task.log',
        defaultSchedule: 'Täglich 05:00 Uhr'
      });
      saveRows();
    });
    wrap.append(addBtn);
    return wrap;
  }

  function createSettingControl(item) {
    const ctrl = document.createElement('div');
    ctrl.className = 'settings-row-control';

    if (item.uiType === 'chips' || item.uiType === 'orderedChips') {
      return createChipsEditor(item, item.uiType === 'orderedChips');
    }
    if (item.uiType === 'kvMap') {
      return createKvMapEditor(item);
    }
    if (item.uiType === 'fixedMap') {
      return createFixedMapEditor(item);
    }
    if (item.uiType === 'tasksTable') {
      return createTasksTableEditor(item);
    }

    if (item.uiType === 'defaultTab') {
      const sel = document.createElement('select');
      sel.className = 'settings-select';
      sel.setAttribute('data-focus-id', item.key);
      const activeTabs = new Set(['sessions', 'office', 'analyse', 'history']);
      (settingsSnapshot.tabs || []).forEach((t) => {
        if (t.enabled) activeTabs.add(t.id);
      });
      const labels = {
        sessions: '📊 Board (Sessions)',
        office: '🏢 Büro',
        analyse: '📈 Analyse',
        history: '📋 Historie',
        jenkins: '🚀 Deploys',
        releases: '🏷️ Releases',
        myIssues: '📋 Vorgänge',
        tasks: '⚡ Tasks',
        audits: '🛡️ Audits',
        logs: '📜 Logs'
      };
      const currentVal = item.value === 'board' ? 'sessions' : String(item.value || 'sessions');
      Object.entries(labels).forEach(([val, txt]) => {
        const opt = document.createElement('option');
        opt.value = val;
        const isActive = activeTabs.has(val);
        opt.textContent = isActive ? txt : txt + ' (deaktiviert)';
        opt.disabled = !isActive;
        if (val === currentVal) opt.selected = true;
        sel.append(opt);
      });
      sel.addEventListener('change', () => sendSettingUpdate(item.key, sel.value));
      ctrl.append(sel);
      return ctrl;
    }

    if (item.uiType === 'prompt') {
      const ta = document.createElement('textarea');
      ta.className = 'settings-textarea';
      ta.setAttribute('data-focus-id', item.key);
      ta.value = String(item.value || '');
      ta.addEventListener('change', () => sendSettingUpdate(item.key, ta.value));
      ctrl.append(ta);
      if (Array.isArray(item.placeholders) && item.placeholders.length) {
        const phWrap = document.createElement('div');
        phWrap.className = 'settings-placeholders';
        const hint = document.createElement('span');
        hint.style.fontSize = '11px';
        hint.style.color = 'var(--vscode-descriptionForeground)';
        hint.textContent = 'Platzhalter einfügen:';
        phWrap.append(hint);
        item.placeholders.forEach((ph) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'settings-placeholder-btn';
          btn.textContent = ph;
          btn.addEventListener('click', () => {
            const start = ta.selectionStart || ta.value.length;
            const end = ta.selectionEnd || start;
            ta.value = ta.value.slice(0, start) + ph + ta.value.slice(end);
            ta.focus();
            ta.selectionStart = ta.selectionEnd = start + ph.length;
            sendSettingUpdate(item.key, ta.value);
          });
          phWrap.append(btn);
        });
        ctrl.append(phWrap);
      }
      return ctrl;
    }

    if (item.type === 'boolean') {
      const wrap = document.createElement('div');
      wrap.className = 'settings-control-inline';
      const label = document.createElement('label');
      label.className = 'ai-switch';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(item.value);
      cb.addEventListener('change', () => sendSettingUpdate(item.key, cb.checked));
      const slider = document.createElement('span');
      slider.className = 'ai-switch-slider';
      label.append(cb, slider);
      const stateTxt = document.createElement('span');
      stateTxt.style.fontSize = '12px';
      stateTxt.style.color = 'var(--vscode-descriptionForeground)';
      stateTxt.textContent = cb.checked ? 'Aktiv' : 'Aus';
      wrap.append(label, stateTxt);
      ctrl.append(wrap);
      return ctrl;
    }

    if (Array.isArray(item.enum)) {
      const row = document.createElement('div');
      row.className = 'settings-control-inline';
      const sel = document.createElement('select');
      sel.className = 'settings-select';
      sel.setAttribute('data-focus-id', item.key);
      item.enum.forEach((val, idx) => {
        const opt = document.createElement('option');
        opt.value = String(val);
        const desc = item.enumDescriptions && item.enumDescriptions[idx] ? ' – ' + item.enumDescriptions[idx] : '';
        opt.textContent = String(val) + (desc.length > 52 ? desc.slice(0, 52) + '…' : desc);
        if (String(val) === String(item.value)) opt.selected = true;
        sel.append(opt);
      });
      sel.addEventListener('change', () => {
        const nextVal = item.type === 'integer' || item.type === 'number' ? Number(sel.value) : sel.value;
        sendSettingUpdate(item.key, nextVal);
      });
      row.append(sel);
      if (item.uiType === 'soundSelect') {
        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.className = 'settings-btn';
        playBtn.textContent = '▶';
        playBtn.title = 'Sound vorhören';
        playBtn.addEventListener('click', () => {
          vscode.postMessage({ action: 'previewSoundValue', sound: sel.value });
        });
        row.append(playBtn);
      }
      ctrl.append(row);
      if (item.uiType === 'statusBarUsage') {
        const prev = document.createElement('div');
        prev.className = 'settings-statusbar-preview';
        prev.textContent = 'Vorschau: ' + buildStatusBarPreviewText(String(item.value || 'compact'));
        sel.addEventListener('change', () => {
          prev.textContent = 'Vorschau: ' + buildStatusBarPreviewText(sel.value);
        });
        ctrl.append(prev);
      }
      return ctrl;
    }

    if (item.type === 'integer' || item.type === 'number') {
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.className = 'settings-input';
      inp.setAttribute('data-focus-id', item.key);
      if (item.minimum !== null) inp.min = String(item.minimum);
      if (item.maximum !== null) inp.max = String(item.maximum);
      inp.value = String(item.value ?? '');
      inp.addEventListener('change', () => sendSettingUpdate(item.key, Number(inp.value)));
      ctrl.append(inp);
      return ctrl;
    }

    if (item.uiType === 'folder' || item.uiType === 'file') {
      const row = document.createElement('div');
      row.className = 'settings-control-inline';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'settings-input';
      inp.setAttribute('data-focus-id', item.key);
      inp.value = String(item.value || '');
      inp.addEventListener('change', () => sendSettingUpdate(item.key, inp.value));
      const brBtn = document.createElement('button');
      brBtn.type = 'button';
      brBtn.className = 'settings-btn';
      brBtn.textContent = item.uiType === 'file' ? '📄 Datei...' : '📁 Ordner...';
      brBtn.addEventListener('click', () => {
        vscode.postMessage({ action: 'browseSettingPath', key: item.key, mode: item.uiType });
      });
      row.append(inp, brBtn);
      ctrl.append(row);
      return ctrl;
    }

    const row = document.createElement('div');
    row.className = 'settings-control-inline';
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'settings-input';
    inp.setAttribute('data-focus-id', item.key);
    inp.value = String(item.value ?? '');
    if (Array.isArray(item.presets) && item.presets.length) {
      const listId = 'dl-' + item.key.replace(/[^a-z0-9]/gi, '_');
      inp.setAttribute('list', listId);
      const dl = document.createElement('datalist');
      dl.id = listId;
      item.presets.forEach((p) => {
        const opt = document.createElement('option');
        opt.value = p;
        dl.append(opt);
      });
      ctrl.append(dl);
    }
    inp.addEventListener('change', () => sendSettingUpdate(item.key, inp.value));
    row.append(inp);
    ctrl.append(row);
    return ctrl;
  }

  function renderSettingRow(item) {
    const row = document.createElement('div');
    const isWide = item.uiType === 'prompt' || item.uiType === 'kvMap' || item.uiType === 'fixedMap' || item.uiType === 'tasksTable' || item.uiType === 'wideText';
    row.className = 'settings-row' + (item.isModified ? ' modified' : '') + (isWide ? ' wide-control' : '');

    const info = document.createElement('div');
    info.className = 'settings-row-info';

    const head = document.createElement('div');
    head.className = 'settings-row-head';
    const lbl = document.createElement('span');
    lbl.className = 'settings-row-label';
    lbl.textContent = item.label;
    const keyPill = document.createElement('code');
    keyPill.className = 'settings-key-pill';
    keyPill.textContent = item.key.replace(/^sessionDashboard\\./, '');
    head.append(lbl, keyPill);
    const resetBtn = createResetButton(item);
    if (resetBtn) head.append(resetBtn);
    if (item.hasWorkspaceOverride) {
      const wsBadge = document.createElement('span');
      wsBadge.className = 'settings-key-pill';
      wsBadge.textContent = 'Workspace-Wert aktiv';
      head.append(wsBadge);
    }
    info.append(head);

    if (item.description || item.markdownDescription) {
      const desc = document.createElement('div');
      desc.className = 'settings-row-desc';
      desc.textContent = (item.description || item.markdownDescription).replace(/\\[([^\\]]+)\\]\\([^)]+\\)/g, '$1');
      info.append(desc);
    }

    row.append(info, createSettingControl(item));
    return row;
  }

  function renderTabCardsSection() {
    const card = document.createElement('div');
    card.className = 'settings-group-card';
    const title = document.createElement('div');
    title.className = 'settings-group-title';
    title.innerHTML = '<span>🗂️ Aktive Dashboard-Tabs</span><span style="font-size:11px;font-weight:400;color:var(--vscode-descriptionForeground);">💬 Sessions bleibt als Hauptansicht immer aktiv</span>';
    card.append(title);

    const grid = document.createElement('div');
    grid.className = 'settings-tab-cards';
    (settingsSnapshot.tabs || []).forEach((tab) => {
      const box = document.createElement('div');
      box.className = 'settings-tab-card' + (tab.enabled ? ' active' : '');

      const top = document.createElement('div');
      top.className = 'settings-tab-card-top';
      const name = document.createElement('div');
      name.className = 'settings-tab-card-title';
      name.textContent = tab.icon + ' ' + tab.label;

      const label = document.createElement('label');
      label.className = 'ai-switch';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(tab.enabled);
      cb.addEventListener('change', () => sendSettingUpdate(tab.settingKey, cb.checked));
      const slider = document.createElement('span');
      slider.className = 'ai-switch-slider';
      label.append(cb, slider);
      top.append(name, label);

      const desc = document.createElement('div');
      desc.className = 'settings-tab-card-desc';
      desc.textContent = tab.description;

      if (tab.status === 'setup') {
        const badge = document.createElement('button');
        badge.type = 'button';
        badge.className = 'settings-tab-badge setup';
        badge.textContent = '⚠ ' + tab.warning + ' → Einrichten';
        badge.addEventListener('click', () => {
          activeSettingsCategory = tab.settingsCategory;
          renderSettingsView();
        });
        box.append(top, desc, badge);
      } else {
        const badge = document.createElement('span');
        badge.className = 'settings-tab-badge ' + tab.status;
        badge.textContent = tab.enabled ? '● Aktiv in Tab-Leiste' : '○ Ausgeblendet';
        box.append(top, desc, badge);
      }
      grid.append(box);
    });
    card.append(grid);
    return card;
  }

  function renderNotificationsMatrixSection() {
    const groupCard = document.createElement('div');
    groupCard.className = 'settings-group-card';
    const title = document.createElement('div');
    title.className = 'settings-group-title';
    title.textContent = '🔔 Ereignis-Matrix (Benachrichtigungen & Sounds mit Probehören)';
    groupCard.append(title);

    const table = document.createElement('table');
    table.className = 'settings-table';
    table.innerHTML = '<thead><tr><th>Ereignis / Tab</th><th>Toast</th><th>Sound</th><th>Erfolgs- / Standard-Sound</th><th>Fehler-Sound</th></tr></thead>';
    const tbody = document.createElement('tbody');

    (settingsSnapshot.matrixRows || []).forEach((mr) => {
      const tr = document.createElement('tr');

      const tdName = document.createElement('td');
      tdName.innerHTML = '<div style="font-weight:600;">' + escapeHtml(mr.label) + '</div><div style="font-size:11px;color:var(--vscode-descriptionForeground);">' + escapeHtml(mr.hint) + '</div>';

      const tdToast = document.createElement('td');
      if (mr.toastKey) {
        const item = getSettingItem(mr.toastKey);
        if (item) {
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = Boolean(item.value);
          cb.title = item.label;
          cb.addEventListener('change', () => sendSettingUpdate(item.key, cb.checked));
          tdToast.append(cb);
        }
        if (mr.progressKey) {
          const prog = getSettingItem(mr.progressKey);
          if (prog) {
            const lbl = document.createElement('label');
            lbl.style.display = 'inline-flex';
            lbl.style.alignItems = 'center';
            lbl.style.gap = '4px';
            lbl.style.marginLeft = '8px';
            lbl.style.fontSize = '11px';
            lbl.title = prog.description || prog.label;
            const pcb = document.createElement('input');
            pcb.type = 'checkbox';
            pcb.checked = Boolean(prog.value);
            pcb.addEventListener('change', () => sendSettingUpdate(prog.key, pcb.checked));
            lbl.append(pcb, document.createTextNode('Fortschritt'));
            tdToast.append(lbl);
          }
        }
      } else {
        tdToast.innerHTML = '<span style="color:var(--vscode-descriptionForeground);">–</span>';
      }

      const tdSoundOn = document.createElement('td');
      const soundEn = getSettingItem(mr.soundEnabledKey);
      if (soundEn) {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = Boolean(soundEn.value);
        cb.title = soundEn.label;
        cb.addEventListener('change', () => sendSettingUpdate(soundEn.key, cb.checked));
        tdSoundOn.append(cb);
      }

      const renderSoundCell = (key) => {
        const td = document.createElement('td');
        const item = key ? getSettingItem(key) : null;
        if (!item || !Array.isArray(item.enum)) {
          td.innerHTML = '<span style="color:var(--vscode-descriptionForeground);">–</span>';
          return td;
        }
        const wrap = document.createElement('div');
        wrap.className = 'settings-control-inline';
        const sel = document.createElement('select');
        sel.className = 'settings-select';
        item.enum.forEach((v) => {
          const opt = document.createElement('option');
          opt.value = v;
          opt.textContent = v;
          if (v === item.value) opt.selected = true;
          sel.append(opt);
        });
        sel.addEventListener('change', () => sendSettingUpdate(item.key, sel.value));
        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.className = 'settings-btn';
        playBtn.textContent = '▶';
        playBtn.title = 'Sound vorhören';
        playBtn.addEventListener('click', () => vscode.postMessage({ action: 'previewSoundValue', sound: sel.value }));
        wrap.append(sel, playBtn);
        td.append(wrap);
        return td;
      };

      const tdMainSound = renderSoundCell(mr.soundKey);
      const tdFailSound = renderSoundCell(mr.soundFailedKey);

      tr.append(tdName, tdToast, tdSoundOn, tdMainSound, tdFailSound);
      tbody.append(tr);
    });

    table.append(tbody);
    groupCard.append(table);

    const delayItem = getSettingItem('sessionDashboard.sound.idleReminder.delaySeconds');
    if (delayItem) {
      groupCard.append(renderSettingRow(delayItem));
    }
    return groupCard;
  }

  function renderProviderMatrixCard() {
    const groupCard = document.createElement('div');
    groupCard.className = 'settings-group-card';
    const title = document.createElement('div');
    title.className = 'settings-group-title';
    title.textContent = '🤖 Benachrichtigungen & Sounds je KI-Anbieter';
    groupCard.append(title);

    const providers = [
      { id: 'claude', label: 'Claude Code' },
      { id: 'antigravity', label: 'Google Antigravity' },
      { id: 'copilot', label: 'GitHub Copilot' },
      { id: 'codex', label: 'OpenAI Codex' },
      { id: 'cline', label: 'Cline' }
    ];
    const table = document.createElement('table');
    table.className = 'settings-table';
    table.innerHTML = '<thead><tr><th>Anbieter</th><th>Visuelle Toasts</th><th>Sounds</th></tr></thead>';
    const tbody = document.createElement('tbody');
    providers.forEach((p) => {
      const tr = document.createElement('tr');
      const tdP = document.createElement('td');
      tdP.textContent = p.label;

      const tdN = document.createElement('td');
      const nItem = getSettingItem('sessionDashboard.notifications.providers.' + p.id);
      if (nItem) {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = Boolean(nItem.value);
        cb.addEventListener('change', () => sendSettingUpdate(nItem.key, cb.checked));
        tdN.append(cb);
      }

      const tdS = document.createElement('td');
      const sItem = getSettingItem('sessionDashboard.sound.providers.' + p.id);
      if (sItem) {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = Boolean(sItem.value);
        cb.addEventListener('change', () => sendSettingUpdate(sItem.key, cb.checked));
        tdS.append(cb);
      }

      tr.append(tdP, tdN, tdS);
      tbody.append(tr);
    });
    table.append(tbody);
    groupCard.append(table);
    return groupCard;
  }

  function renderSettingsView() {
    if (!settingsSnapshot || !settingsNavEl || !settingsMainEl) return;

    const activeEl = document.activeElement;
    const activeFocusId = (activeEl && settingsMainEl.contains(activeEl) && activeEl.getAttribute)
      ? activeEl.getAttribute('data-focus-id')
      : null;

    const modifiedItems = (settingsSnapshot.items || []).filter((i) => i.isModified);
    if (settingsModifiedOnlyBtn) {
      settingsModifiedOnlyBtn.textContent = 'Geändert (' + modifiedItems.length + ')';
      settingsModifiedOnlyBtn.classList.toggle('primary', settingsModifiedOnly);
    }

    // Sidebar Navigation
    settingsNavEl.innerHTML = '';
    (settingsSnapshot.categories || []).forEach((cat) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'settings-nav-btn' + (!settingsSearchQuery && !settingsModifiedOnly && activeSettingsCategory === cat.id ? ' active' : '');
      const modCount = (settingsSnapshot.items || []).filter((i) => i.category === cat.id && i.isModified).length;
      const left = document.createElement('span');
      left.textContent = cat.icon + ' ' + cat.label;
      btn.append(left);
      if (modCount > 0) {
        const badge = document.createElement('span');
        badge.className = 'settings-nav-badge';
        badge.textContent = String(modCount);
        btn.append(badge);
      }
      btn.addEventListener('click', () => {
        settingsSearchQuery = '';
        settingsModifiedOnly = false;
        if (settingsSearchInput) settingsSearchInput.value = '';
        if (settingsSearchClear) settingsSearchClear.style.display = 'none';
        activeSettingsCategory = cat.id;
        renderSettingsView();
      });
      settingsNavEl.append(btn);
    });

    settingsMainEl.innerHTML = '';
    const q = settingsSearchQuery.trim().toLowerCase();

    // Global Search or Modified-Only Mode
    if (q || settingsModifiedOnly) {
      const matched = (settingsSnapshot.items || []).filter((item) => {
        if (settingsModifiedOnly && !item.isModified) return false;
        if (!q) return true;
        return item.label.toLowerCase().includes(q)
          || item.key.toLowerCase().includes(q)
          || String(item.description || '').toLowerCase().includes(q)
          || String(item.group || '').toLowerCase().includes(q);
      });

      const hdr = document.createElement('div');
      hdr.className = 'settings-cat-header';
      hdr.innerHTML = '<h2>🔍 ' + (settingsModifiedOnly && !q ? 'Geänderte Einstellungen' : 'Suchergebnisse') + ' (' + matched.length + ')</h2>';
      settingsMainEl.append(hdr);

      if (matched.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'settings-group-card';
        empty.textContent = 'Keine passenden Einstellungen gefunden.';
        settingsMainEl.append(empty);
        return;
      }

      const card = document.createElement('div');
      card.className = 'settings-group-card';
      matched.forEach((item) => card.append(renderSettingRow(item)));
      settingsMainEl.append(card);
      return;
    }

    const catInfo = (settingsSnapshot.categories || []).find((c) => c.id === activeSettingsCategory) || settingsSnapshot.categories[0];
    const hdr = document.createElement('div');
    hdr.className = 'settings-cat-header';
    hdr.innerHTML = '<h2>' + escapeHtml(catInfo.icon + ' ' + catInfo.label) + '</h2><p>' + escapeHtml(catInfo.description) + '</p>';
    settingsMainEl.append(hdr);

    if (catInfo.id === 'tabs') {
      settingsMainEl.append(renderTabCardsSection());
    }

    if (catInfo.id === 'jenkins') {
      const banner = document.createElement('div');
      banner.className = 'settings-banner' + (jenkinsTestResult ? (jenkinsTestResult.ok ? ' ok' : ' err') : '');
      const left = document.createElement('div');
      left.innerHTML = '<strong>API-Token:</strong> ' + (settingsSnapshot.jenkinsTokenStored ? '✓ Im VS Code Secret Storage hinterlegt' : '⚠ Noch kein API-Token gespeichert')
        + (jenkinsTestResult ? '<div style="margin-top:4px;">' + (jenkinsTestResult.ok ? '✓ ' : '✗ ') + escapeHtml(jenkinsTestResult.message) + '</div>' : '');
      const actions = document.createElement('div');
      actions.className = 'settings-control-inline';
      const tokenBtn = document.createElement('button');
      tokenBtn.type = 'button';
      tokenBtn.className = 'settings-btn';
      tokenBtn.textContent = '🔑 API-Token setzen...';
      tokenBtn.addEventListener('click', () => vscode.postMessage({ action: 'jenkinsSetCredentials' }));
      const testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.className = 'settings-btn primary';
      testBtn.textContent = '🔌 Verbindung testen';
      testBtn.addEventListener('click', () => {
        testBtn.disabled = true;
        testBtn.textContent = 'Prüfe...';
        vscode.postMessage({ action: 'testJenkinsConnection' });
      });
      actions.append(tokenBtn, testBtn);
      banner.append(left, actions);
      settingsMainEl.append(banner);
    }

    if (catInfo.id === 'jira') {
      const banner = document.createElement('div');
      banner.className = 'settings-banner' + (jiraTestResult ? (jiraTestResult.ok ? ' ok' : ' err') : '');
      const left = document.createElement('div');
      left.innerHTML = '<strong>JIRA-Verbindung:</strong> '
        + (jiraTestResult ? (jiraTestResult.ok ? '✓ ' : '✗ ') + escapeHtml(jiraTestResult.message) : 'Prüft Zugangsdatei & API-Anmeldung (/rest/api/3/myself)');
      const testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.className = 'settings-btn primary';
      testBtn.textContent = '🔌 JIRA testen';
      testBtn.addEventListener('click', () => {
        testBtn.disabled = true;
        testBtn.textContent = 'Prüfe...';
        vscode.postMessage({ action: 'testJiraConnection' });
      });
      banner.append(left, testBtn);
      settingsMainEl.append(banner);
    }

    if (catInfo.id === 'notifications') {
      const globalItems = (settingsSnapshot.items || []).filter((i) => i.category === 'notifications' && i.group === 'Globale Schalter');
      if (globalItems.length) {
        const gCard = document.createElement('div');
        gCard.className = 'settings-group-card';
        const gTitle = document.createElement('div');
        gTitle.className = 'settings-group-title';
        gTitle.textContent = 'Globale Master-Schalter';
        gCard.append(gTitle);
        globalItems.forEach((i) => gCard.append(renderSettingRow(i)));
        settingsMainEl.append(gCard);
      }
      settingsMainEl.append(renderNotificationsMatrixSection());
      settingsMainEl.append(renderProviderMatrixCard());
      return;
    }

    const catItems = (settingsSnapshot.items || []).filter((i) => i.category === catInfo.id && i.uiType !== 'tabToggle');
    const groups = [];
    const byGroup = new Map();
    catItems.forEach((item) => {
      if (!byGroup.has(item.group)) {
        byGroup.set(item.group, []);
        groups.push(item.group);
      }
      byGroup.get(item.group).push(item);
    });

    groups.forEach((grpName) => {
      const card = document.createElement('div');
      card.className = 'settings-group-card';
      const title = document.createElement('div');
      title.className = 'settings-group-title';
      title.textContent = grpName;
      card.append(title);
      byGroup.get(grpName).forEach((item) => card.append(renderSettingRow(item)));
      settingsMainEl.append(card);
    });

    if (catInfo.id === 'updates') {
      const updCard = document.createElement('div');
      updCard.className = 'settings-group-card';
      const updTop = document.createElement('div');
      updTop.className = 'settings-group-title';
      updTop.innerHTML = '<span>Geänderte Einstellungen (' + modifiedItems.length + ')</span>';
      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'settings-btn primary';
      checkBtn.textContent = '🔄 Jetzt auf Updates prüfen';
      checkBtn.addEventListener('click', () => vscode.postMessage({ action: 'checkForUpdatesNow' }));
      updTop.append(checkBtn);
      updCard.append(updTop);

      if (modifiedItems.length === 0) {
        const p = document.createElement('div');
        p.style.fontSize = '12px';
        p.style.color = 'var(--vscode-descriptionForeground)';
        p.textContent = 'Alle Einstellungen stehen aktuell auf ihren Standardwerten.';
        updCard.append(p);
      } else {
        modifiedItems.forEach((item) => updCard.append(renderSettingRow(item)));
      }
      settingsMainEl.append(updCard);
    }

    if (activeFocusId) {
      const targetEl = settingsMainEl.querySelector('[data-focus-id="' + activeFocusId.replace(/"/g, '\\"') + '"]');
      if (targetEl && typeof targetEl.focus === 'function') targetEl.focus();
    }
  }

  if (settingsBackBtn) {
    settingsBackBtn.addEventListener('click', () => {
      const fallback = lastNonSettingsViewMode && lastNonSettingsViewMode !== 'settings' ? lastNonSettingsViewMode : 'board';
      setViewMode(fallback);
    });
  }
  if (settingsSearchInput) {
    settingsSearchInput.addEventListener('input', () => {
      settingsSearchQuery = settingsSearchInput.value;
      if (settingsSearchClear) settingsSearchClear.style.display = settingsSearchQuery ? 'inline' : 'none';
      renderSettingsView();
    });
  }
  if (settingsSearchClear) {
    settingsSearchClear.addEventListener('click', () => {
      settingsSearchQuery = '';
      if (settingsSearchInput) settingsSearchInput.value = '';
      settingsSearchClear.style.display = 'none';
      renderSettingsView();
    });
  }
  if (settingsModifiedOnlyBtn) {
    settingsModifiedOnlyBtn.addEventListener('click', () => {
      settingsModifiedOnly = !settingsModifiedOnly;
      renderSettingsView();
    });
  }
  if (settingsOpenJsonBtn) {
    settingsOpenJsonBtn.addEventListener('click', () => vscode.postMessage({ action: 'openSettingsJson' }));
  }
  if (settingsOpenVscodeBtn) {
    settingsOpenVscodeBtn.addEventListener('click', () => vscode.postMessage({ action: 'openVscodeSettingsUi' }));
  }
`;
}

module.exports = {
  SETTINGS_CATEGORIES,
  SETTING_META,
  TAB_DEFINITIONS,
  MATRIX_ROWS,
  PACKAGE_PROPERTIES,
  splitSettingKey,
  normalizeDefaultTab,
  resolveSettingsCategory,
  getTabControlList,
  buildSettingsSnapshot,
  validateAndCoerceValue,
  updateSettingValue,
  resetSettingValue,
  browsePathForSetting,
  testJenkinsConnection,
  testJiraConnection,
  getSettingsStyles,
  getSettingsHtml,
  getSettingsClientScript
};
