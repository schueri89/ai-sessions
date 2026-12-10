# Implementierungsplan: Eigene Settings-Oberfläche & Tab-Steuerung

**Datum:** 10.12.2026  
**Ziel:** Eigene, übersichtliche Settings-Oberfläche direkt im Session-Dashboard (über `⚙️` und die Tab-Toolbars erreichbar) sowie ein direktes Schnell-Popover (`🎛️`) in der Tab-Leiste zur besseren Steuerung aktiver Tabs – bei voller Kompatibilität zur bestehenden VS-Code-Konfiguration (`sessionDashboard.*`).

---

## 1. Ausgangslage & behobene Lücken

1. **103 Settings in 11 VS-Code-Kategorien:** Komplexe Objekte (`statusLabels`, `fields`, `statusNames`, `projectMap`, `logs.tasks`), mehrzeilige Prompts und Pfad-/Zugangsdaten-Felder sind im VS-Code-Einstellungseditor unhandlich oder nur über `settings.json` pflegbar.
2. **Unvollständige Live-Tab-Synchronisation:**
   - `BoardPanel.update()` sendet bisher nur `jenkinsEnabled`, `releasesEnabled`, `myIssuesEnabled`, `tasksEnabled` — `auditsEnabled` und `logsEnabled` fehlen im Payload und in der Webview-Auswertung.
   - `extension.js` reagiert in `onDidChangeConfiguration` nicht auf `sessionDashboard.tasks` und ruft bei `sessionDashboard.logs` kein `board.update()` auf.
3. **`defaultTab`-Inkonsistenz:** `package.json` bietet `"sessions"` im Enum an, während `BoardPanel` intern `'board'` verwendet (`getViewModes()` kennt `'sessions'` nicht).
4. **Kontext-Buttons:** `openReleasesSettings` öffnet bislang hart `workbench.action.openSettings` statt die Dashboard-Settings gezielt im Bereich Releases.

---

## 2. Architektur & Module

### 2.1 Neues Modul `lib/settingsView.js`
Kapselt HTML, CSS, Client-Script und Backend-Logik analog zu `lib/officeView.js`, damit `lib/boardPanel.js` schlank bleibt:

- **Speicherquelle:** Alle Werte werden direkt über `vscode.workspace.getConfiguration(...)` (`ConfigurationTarget.Global`) gelesen und geschrieben; kein paralleles Config-Format. `inspect()` liefert Default-Werte und erkennt Geändert-Status sowie Workspace-Overrides.
- **8 thematische Bereiche in der Seitenleiste:**
  1. `tabs` (**🗂️ Tabs & Oberfläche**): Aktiv-Toggles für alle 6 optionalen Haupttabs (`Deploys`, `Releases`, `Vorgänge`, `Tasks`, `Audits`, `Logs`) mit Status-/Voraussetzungs-Badge (`Aktiv` / `Aus` / `Einrichtung fehlt`), `defaultTab` (dynamisch gefiltert auf aktive Tabs, `'sessions'` sauber auf `'board'` normiert), `openOnStartup`, `autoPinTab`, `autoRefresh`, `showLastPrompt`, `board.columnCardLimit`, `history.pageSize`, `office.location`, `projectNamePrefixes`.
  2. `providers` (**🤖 KI-Anbieter & Projekte**): 5 Provider-Schalter (`claude`, `antigravity`, `copilot`, `codex`, `cline`), `projectDetection`, `rootDirectory` (mit Ordner-Picker).
  3. `statusBar` (**📊 Statusleiste & Quotas**): `statusBarClickAction`, `statusBarUsage` (mit Live-Vorschau), `quotaWarningThreshold`, `quotaErrorThreshold`.
  4. `notifications` (**🔔 Benachrichtigungen & Sounds**): Kompakte Ereignis-Matrix für alle Session-, Task-, Audit-, Deploy- und Release-Ereignisse mit Toast-Toggle, Sound-Toggle, Sound-Dropdown + direktes `▶` Probehören, Fail-Sound + `▶`, `idleReminder.delaySeconds`, Fortschritts-Benachrichtigungen sowie globale Master-Schalter und Provider-Filter.
  5. `jenkins` (**🚀 Deploys (Jenkins)**): `jenkins.baseUrl`, `jenkins.user`, Secret-Status + „🔑 API-Token setzen…“, `jenkins.jobFilter` und „Verbindung testen“.
  6. `jira` (**🏷️ Releases & 📋 Vorgänge (JIRA)**): Gemeinsame Basis (`jiraBaseUrl`, `releases.credentialsFile` mit Datei-Picker + „Verbindung testen“, `releases.developerField`), Tab Releases (`projects`, `readyStatuses`, sortierbare `statusOrder`, `reviewPrompt` mit Platzhalter-Buttons) und Tab Vorgänge (`user`, `jql`, `dueField`, `statusChanges`, `maxPromptComments`, `maxAttachmentMB`, Chip-Listen, Key-Value-Tabellen für `statusLabels`, `fields`, `statusNames`, `projectMap` inkl. Ordner-Picker, sowie `implementPrompt` mit Platzhalter-Buttons).
  7. `automation` (**⚡ Tasks, 🛡️ Audits & 📜 Logs**): `tasks.onlyTopLevelDefault`, Audit-Modelle (`defaultModel`, `nightlyModel` inkl. Vorschlägen für Ollama/IONOS/Hetzner), `scheduledTaskName`, `scheduledTaskTime`, `weekendFullAudit`, `weekendDay`, `dailyDiffMode`, `logs.maxCharacters` und Tabellen-Editor für `logs.tasks`.
  8. `updates` (**🔄 Updates & Zurücksetzen**): `updateCheck.enabled`, „Jetzt auf Updates prüfen“, Übersicht aller geänderten Settings mit Einzel-Reset (`↺`).
- **Komfort-Funktionen im Header der Settings-Ansicht:**
  - `← Zurück` zum zuvor aktiven Tab, Suchfeld über alle Settings/Schlüssel/Beschreibungen, Schalter „Nur geänderte“, Button „In `settings.json` öffnen“ und „VS-Code-Einstellungen öffnen“.

### 2.2 Schnell-Popover `🎛️` in der Tab-Leiste (`lib/boardPanel.js`)
- Kompakter Button `🎛️` rechts neben den Haupttabs (in `.mode-tabs` / daneben).
- Öffnet ein Popover zum 1-Klick-Ein-/Ausschalten von `Deploys`, `Releases`, `Vorgänge`, `Tasks`, `Audits`, `Logs` inkl. kleinem Status-Hinweis (`Aktiv` / `Aus` / `Einrichtung fehlt`) und Direktlink „Tabs & Startseite einrichten…“ in die Settings-Ansicht.
- Deaktiviert der Nutzer den aktuell geöffneten Tab, wechselt das Dashboard sofort auf `board`.

### 2.3 Integration in `lib/boardPanel.js` & `extension.js`
- Neuer `viewMode = 'settings'` in `BoardPanel` (bleibt aus `getDefaultTab()` ausgeschlossen, öffnet aber sauber über `⚙️`, die Tab-Toolbar-Buttons, `openReleasesSettings` und `sessionDashboard.openSettings`).
- Kontext-Mapping (`target` → Settings-Kategorie):
  - `board`, `office`, `analyse`, `history`, `sessions` → `tabs` (oder `providers`)
  - `jenkins` / `deploys` → `jenkins`
  - `releases` / `myIssues` → `jira`
  - `tasks` / `audits` / `logs` → `automation`
  - `sound` / `notifications` → `notifications`
  - `statusBar` → `statusBar`
- `BoardPanel.update()` sendet zusätzlich `auditsEnabled`, `logsEnabled` und den normalisierten `defaultTab`.
- `extension.js` `onDidChangeConfiguration` ergänzt Reaktionen für `sessionDashboard.tasks`, `sessionDashboard.logs` (`board.update()`), `sessionDashboard.defaultTab`, `sessionDashboard.board`, `sessionDashboard.history`, `sessionDashboard.statusBar*`, `sessionDashboard.quota*`, `sessionDashboard.rootDirectory`, `sessionDashboard.updateCheck`, sowie `board.sendSettingsState()` bei Konfigurationsänderungen, solange Settings offen/sichtbar sind.
- `sessionDashboard.openSettings(target)` öffnet/fokussiert das Dashboard direkt in der Settings-Ansicht (statt `workbench.action.openSettings`).

---

## 3. Verifikation & Abschluss

1. Neues Testskript `test/check-settings-view.js`:
   - Vollständigkeitsprüfung: Alle 103 Keys aus `package.json` sind im `SETTINGS_SCHEMA` von `lib/settingsView.js` erfasst (keine fehlenden oder doppelten Keys).
   - Validierung der State-Erzeugung (`buildSettingsSnapshot`), Default-Normalisierung (`sessions` → `board`), Update-/Reset-Pfade, Tab-Status-Auswertung und Kontext-Mapping.
   - Integration in `npm run check` (`package.json`) sowie Erweiterung von `test/check-webviews.js` auf die neuen DOM-Elemente (`#btn-tabs-popover`, `#settings-view`).
2. `npm run check` komplett grün ausführen.
3. Version hochzählen (`0.125.0`, Minor-Bump wegen neuem Feature), `CHANGELOG.md` und `TODO.md` aktualisieren, `npm run package` und `code --install-extension` ausführen.
