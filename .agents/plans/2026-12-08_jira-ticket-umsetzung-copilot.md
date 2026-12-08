# Implementierungsplan: JIRA-Ticket-Umsetzung über GitHub Copilot automatisieren
Datum: 2026-12-08
Task-Ziel: Zugewiesene JIRA-Vorgänge aus dem Tab „Meine Vorgänge“ samt vollständiger Beschreibung und Kommentaren an einen neuen GitHub-Copilot-Agent-Chat übergeben, fehlende Infos über ein bestätigtes JIRA-Tool beim Autor rückfragen und nach der Umsetzung einen Abschlusskommentar mit Test-Anweisung bereitstellen.

Dieses Dokument beschreibt den abgestimmten Umsetzungsplan für die Erweiterung der bestehenden JIRA-Integration in `ai-sessions` (`lib/jiraReleases.js`, `lib/jiraMyIssues.js`, `lib/boardPanel.js`, `extension.js`, `package.json`) um einen gesteuerten Ticket-Umsetzungs-Workflow samt Tests und Ausbaustufe 2.

## Hintergrund & Zielstellung
In `ai-sessions` lassen sich über [jiraMyIssues.js](file:///c:/lucee/tomcat/webapps/ROOT/ai-sessions/lib/jiraMyIssues.js) bereits zugewiesene JIRA-Vorgänge abrufen und über `startIssueReview` in [boardPanel.js](file:///c:/lucee/tomcat/webapps/ROOT/ai-sessions/lib/boardPanel.js#L789-L801) als Code-Review an einen neuen Copilot-Agent-Chat übergeben. Bisher arbeitet die JIRA-Anbindung jedoch rein lesend und lädt nur Listen-Metadaten (`summary`, `status`, `priority`, `fixVersions`, `dueField`).

Ziel ist ein durchgängiger Workflow direkt aus VS Code:
1. Vollständige Ticket-Infos (Beschreibung, Kommentare, Autor, Links, ggf. Anhänge) aus JIRA laden und als strukturierten Prompt an einen neuen Copilot-Agent-Chat übergeben.
2. Copilot prüft im ersten Schritt die Vollständigkeit: Fehlt etwas Entscheidendes, formuliert Copilot einen Rückfrage-Kommentar an den Autor und stoppt vor der Code-Änderung.
3. Sind alle Infos vorhanden, setzt Copilot die Aufgabe um und formuliert zum Abschluss einen JIRA-Kommentar samt konkreter Test-Anweisung.
4. Schreibende Zugriffe auf JIRA laufen kontrolliert über ein eigenes VS-Code-Language-Model-Tool mit Bestätigungsdialog (`prepareInvocation`), damit keine ungeprüften Kommentare im Ticket landen.

## Vorab-Prüfungen im Büro (vor Start der Umsetzung)
- **VS-Code-Version & Tool-API prüfen:** In [package.json](file:///c:/lucee/tomcat/webapps/ROOT/ai-sessions/package.json#L10) steht aktuell `"engines": { "vscode": "^1.90.0" }`. Prüfen, welche VS-Code-Version im Büro installiert ist und ob `vscode.lm.registerTool` sowie `contributes.languageModelTools` darin stabil verfügbar sind (ansonsten `engines.vscode` gezielt anheben oder MCP-Alternative wählen).
- **JIRA-Workflow & Felder abgleichen:** Prüfen, ob im Büro ein separates Custom-Field für Akzeptanzkriterien genutzt wird und welche Statusnamen (z. B. *Ready for Development*, *In Development*, *Needs Info*) für automatische Übergänge oder Filter relevant sind.
- **Freigabe-Strategie festlegen:** Entscheiden, ob `aiSessions_jiraAddComment` immer einen Bestätigungsdialog zeigen soll (empfohlen) oder ob Rückfragen optional direkt gesendet werden dürfen.

## Vorgeschlagene Änderungen

### [JIRA-REST-Client & Detail-Abruf]

#### [MODIFY] [jiraReleases.js](file:///c:/lucee/tomcat/webapps/ROOT/ai-sessions/lib/jiraReleases.js)
- `requestJson(url, authString, options)` um HTTP-Methode (`GET`/`POST`) und optionalen JSON-Body (`Content-Type: application/json`) erweitern; bestehende Fehlerbehandlung (Auth-Fehler, Statuscodes, Timeout, Fail Fast ohne stille Fallbacks) beibehalten.

#### [ADD] [jiraIssueActions.js](file:///c:/lucee/tomcat/webapps/ROOT/ai-sessions/lib/jiraIssueActions.js)
- `fetchIssueDetails(key)`: Lädt über `/rest/api/3/issue/{key}` vollständige Vorgangsdaten (`summary`, `description`, `comment`, `attachment`, `reporter`, `assignee`, `status`, `issuetype`, `priority`, `parent`, `subtasks`, `issuelinks`, optional konfigurierte Custom-Fields).
- `adfToMarkdown(node)`: Konvertiert Atlassian Document Format (ADF-JSON aus JIRA Cloud API v3) sauber in lesbares Markdown (Absätze, Überschriften, Listen, Code-Blöcke, Erwähnungen, Links, Tabellen).
- `markdownToAdf(text)`: Wandelt den von Copilot erzeugten Kommentar-Text (Absätze, Listen, Code-Blöcke) in gültiges ADF für `POST /rest/api/3/issue/{key}/comment` um.
- `addIssueComment(key, text)`: Sendet einen Kommentar an `/rest/api/3/issue/{key}/comment` und prüft Key sowie JIRA-Origin wie `isMyIssuesUrl` / `isJiraReleaseUrl`.
- Optional (für spätere Bild-Übergabe): Bild-Anhänge über die JIRA-Origin (wie `loadIcons` in [jiraMyIssues.js](file:///c:/lucee/tomcat/webapps/ROOT/ai-sessions/lib/jiraMyIssues.js#L128-L137)) in einen lokalen Cache-Ordner speichern und als Dateipfade im Prompt verlinken.

### [Copilot-Schreibwerkzeuge (Language Model Tools)]

#### [ADD] [jiraLmTools.js](file:///c:/lucee/tomcat/webapps/ROOT/ai-sessions/lib/jiraLmTools.js)
- Registriert über `vscode.lm.registerTool` (mit klarem Fehlerhinweis bei zu alter VS-Code-Version, kein stiller Fallback):
  - `aiSessions_jiraGetIssue`: Liest einen Vorgang samt Kommentaren on-demand nach, falls Copilot im Verlauf des Chats Rückfragen oder verlinkte Tickets prüfen muss.
  - `aiSessions_jiraAddComment`: Postet einen Kommentar an ein JIRA-Ticket. Implementiert `prepareInvocation` mit deutlicher Vorschau des Ticket-Keys und vollständigen Kommentar-Texts, sodass VS Code vor dem Absenden die Freigabe des Entwicklers einholt.

#### [MODIFY] [extension.js](file:///c:/lucee/tomcat/webapps/ROOT/ai-sessions/extension.js)
- `registerJiraLmTools(context)` beim Aktivieren der Extension aufrufen und über `context.subscriptions` verwalten.

### [UI-Einstieg in „Meine Vorgänge“ & Prompt-Konfiguration]

#### [MODIFY] [boardPanel.js](file:///c:/lucee/tomcat/webapps/ROOT/ai-sessions/lib/boardPanel.js)
- In `buildMyIssueRow(issue)` neben `↗ Öffnen` und `🔍 Code` einen Button `🚀 Umsetzen` ergänzen (`action: 'myIssueImplement'`).
- Neue Methode `startIssueImplementation(key, url)` ergänzen:
  1. Validiert `key` (`/^[A-Z][A-Z0-9_]*-\d+$/`) und `url` (`isMyIssuesUrl(url) || isJiraReleaseUrl(url)`).
  2. Lädt `fetchIssueDetails(key)` (mit Lade-/Fortschrittsmeldung, falls der Abruf kurz dauert).
  3. Löst das Zielprojekt über ein optionales Mapping (`projectMap`) auf, falls mehrere Workspace-Ordner vorhanden sind.
  4. Baut den Prompt aus `sessionDashboard.myIssues.implementPrompt` mit Platzhaltern (`{key}`, `{title}`, `{url}`, `{reporter}`, `{description}`, `{comments}`, `{projectDir}`) und klarer 3-Phasen-Anweisung:
     - **Phase 1 (Vollständigkeits-Check):** Beschreibung, Kommentare und Codebasis prüfen. Fehlen zwingende Infos oder Akzeptanzkriterien, Rückfrage-Kommentar an `{reporter}` über `aiSessions_jiraAddComment` entwerfen und Aufgabe danach **beenden**.
     - **Phase 2 (Umsetzung):** Sind die Infos ausreichend, auf sauberem Git-Stand bzw. Ticket-Branch umsetzen und relevante Checks/Tests ausführen.
     - **Phase 3 (Abschluss):** Änderungen zusammenfassen und einen Kommentar mit konkreter **Test-Anweisung** (Schritte, erwartetes Ergebnis, ggf. betroffene URLs/Dateien) über `aiSessions_jiraAddComment` entwerfen.
  5. Öffnet wie `startIssueReview` einen neuen Copilot-Agent-Chat (`workbench.action.chat.open` → `workbench.action.chat.newChat` → `workbench.action.chat.open` mit `{ query: prompt, mode: 'agent' }`).

#### [MODIFY] [package.json](file:///c:/lucee/tomcat/webapps/ROOT/ai-sessions/package.json)
- `contributes.languageModelTools` für `aiSessions_jiraGetIssue` und `aiSessions_jiraAddComment` ergänzen.
- Neue Einstellungen unter `Tab: Meine Vorgänge`:
  - `sessionDashboard.myIssues.implementPrompt` (`multilineText` mit sinnvoller 3-Phasen-Standardvorlage).
  - `sessionDashboard.myIssues.projectMap` (Objekt-Mapping `JIRA-Projekt-Key → lokaler Projektordner`, optional für Multi-Repo-Workspaces).
- `lib/jiraIssueActions.js`, `lib/jiraLmTools.js` und `test/check-jira-issue-actions.js` in `scripts.check` eintragen.
- Bei Abschluss der Umsetzung: `version` erhöhen (Minor) sowie `CHANGELOG.md` und `TODO.md` gemäß Projektvorgabe aktualisieren.

### [Ausbaustufe 2 (Optional, nach Bewährung der 1-Klick-Variante)]
- Hintergrund-Benachrichtigung bei neuen Tickets in einem Zielstatus (z. B. *Ready for Development*): Statt Chats ungefragt aufzureißen, erscheint eine VS-Code-Benachrichtigung mit Button **„🚀 In Copilot umsetzen“**.
- Lokaler Status-Merker (in `globalState`), damit bereits gestartete oder rückgefragte Tickets nicht mehrfach gemeldet oder erneut angestoßen werden.

## Verifikationsplan

### Automatisierte Tests
```powershell
npm run check
node test/check-jira-issue-actions.js
npm run package
```
- `test/check-jira-issue-actions.js` prüft `adfToMarkdown`, `markdownToAdf`, Input-Validierung für Ticket-Keys und Fehlerausgabe bei HTTP-Fehlern.

### Manuelle Prüfung im Büro
- Tab **📋 Meine Vorgänge** öffnen und bei einem unvollständigen Test-Ticket **„🚀 Umsetzen“** klicken: Prüfen, ob ein neuer Copilot-Agent-Chat mit sauber formatierter Beschreibung und Kommentaren startet, Copilot fehlende Punkte erkennt und den Bestätigungsdialog für `aiSessions_jiraAddComment` öffnet.
- Bei einem vollständigen Test-Ticket prüfen: Umsetzung im richtigen Projekt-Ordner, abschließender Kommentar-Entwurf mit Test-Anweisung und erfolgreicher Post in JIRA nach Bestätigung.
- Nach Paketierung mit `npm run package` das neue `.vsix` lokal installieren und prüfen.

## Hinweise / Grenzen
- **VS-Code-Chat-Steuerung:** `workbench.action.chat.open` / `newChat` adressiert immer das aktive Chat-Panel in VS Code; mehrere Tickets sollten daher nicht blind parallel gestartet werden.
- **Anhänge & komplexe ADF-Elemente:** Sehr komplexe JIRA-Elemente (eingebettete Videos, Drittanbieter-Makros) können nicht 1:1 in Text übertragen werden und werden als Hinweis/Link ausgegeben.
- **Kein unbeaufsichtigtes Kommentieren:** Ohne Bestätigungsschritt vor dem `POST` in JIRA könnten fehlerhafte Annahmen direkt als E-Mail-Benachrichtigung an Kollegen oder Kunden gehen; der Bestätigungsdialog bleibt daher Standard.
