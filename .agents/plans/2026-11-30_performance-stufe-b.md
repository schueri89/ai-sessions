# Implementierungsplan: Performance-Optimierung Stufe B (Intervalle & gezielte Updates)

**Datum:** 30.11.2026
**Basis:** [Performance-Analyse](2026-11-24_performance-analyse.md) · Stand `v0.111.1` (Stufe A abgeschlossen, N2 bewusst zurückgestellt)
**Ziel:** Hintergrundlast im Extension-Host, unnötige Webview-Übertragungen und externe Abfragen (Quota, Jenkins, `schtasks.exe`) deutlich senken, ohne die Reaktionszeit bei aktiven Sessions spürbar zu verschlechtern.

---

## Abgestimmte Zielwerte & Regeln

| # | Maßnahme | Zielwert / Verhalten |
|---|---|---|
| 1 | Alte Sessions/Dateien (> 24 h) | Anbieterübergreifend nur noch alle **30 s** neu `stat`en/prüfen (sofort bei manuellem `refresh` oder wenn die DB eine jüngere Änderung zeigt) |
| 2 | Adaptiver Haupt-Takt | **5 s** bei aktiven Sessions (`busy`/`waiting`) oder sichtbarem Board/Büro; **15 s** im Ruhezustand; **30 s** im Ruhezustand ohne Fensterfokus |
| 3 | Gezielte File-Watcher | Nur aktive Anbieter beobachten (`watchTargets(enabled)`), bei Einstellungswechsel neu aufbauen; Events laden nur den betroffenen Anbieter nach (**300 ms** Debounce) |
| 4 | Quota-Backoff offline | Offline-/Fehler-TTL von **10 s** auf **60 s** erhöhen (Online-TTL bleibt **45 s**) |
| 5 | „seit X Min.“ & verdeckte Panels | Relative Zeitangaben lokal im Webview rechnen (Client-Timer **60 s**), `describe()` aus Backend-Signatur entfernen; verdeckte Panels erst bei Sichtbarkeit aktualisieren |
| 6 | Deploys (Jenkins Pipeline-Läufe) | Poll-Intervall von **5 s** auf **10 s** (pausiert bei verdecktem Panel), `DOWNSTREAM_BUILD_LIMIT` von **100** auf **30** |
| 7 | Logs-Badge im Hintergrund | Asynchrones `schtasks.exe` (`execFile`), Check **5 s nach Start** und danach alle **5 Min.** (nur wenn Logs-Tab aktiviert) |

---

## Geplante Änderungen je Baustein

### 1. Alte Sessions/Dateien (> 24 h) nur alle 30 s neu prüfen
- **Konstanten & Hilfsfunktion** (z. B. in `lib/format.js` oder eigenem Helfer `lib/coldCache.js` — falls neues Modul, Eintrag in `package.json` `npm run check`):
  - `COLD_SESSION_AGE_MS = 24 * 60 * 60 * 1000`
  - `COLD_RESCAN_INTERVAL_MS = 30 * 1000`
  - `shouldSkipColdStat(cached, now, options)`: liefert `true`, wenn `!options.forceColdScan`, `cached` vorhanden, `typeof cached.mtimeMs === 'number'`, `(now - cached.mtimeMs) > COLD_SESSION_AGE_MS` und `(now - cached.checkedAt) < COLD_RESCAN_INTERVAL_MS`.
- **Anwendung in allen fünf Anbietern + Claude-Historie:**
  - `lib/history.js` (`scanHistory`): `checkedAt` im Cache-Eintrag speichern; bei Treffer `fsp.stat()` überspringen und `cached.entry` übernehmen. Laufende Claude-Sessions kommen weiterhin direkt über `readLiveSessions()`.
  - `lib/providers/copilot.js` (`readJsonlSession`, `readCliSession`): `checkedAt` in `sessionFileCache` speichern; bei Treffer `fs.statSync()` überspringen (gilt auch für gecachte leere Chats `session: null`) und `applyFreshness(cached.session)` zurückgeben.
  - `lib/providers/antigravity.js` (`readTranscriptTail`): `checkedAt` in `transcriptTailCache` speichern; überspringen nur, wenn zusätzlich `now - statusUpdatedAt > 24 h` (reaktivierte Chats aus der DB werden sofort gelesen).
  - `lib/providers/codex.js` (`readRolloutTail`): `checkedAt` in `rolloutTailCache` speichern; überspringen nur, wenn `updated_at_ms` aus der DB ebenfalls älter als 24 h ist.
  - `lib/providers/cline.js` (`inspectSessionMessages`): `checkedAt` in `messagesCache` speichern; überspringen nur, wenn DB-Status nicht `running`/`pending` und Zeitstempel älter als 24 h.
- **Invalidierung:** Manueller `sessionDashboard.refresh`, Änderungen an `projectDetection`/`projectNamePrefixes` und der erste Kaltstart setzen `forceColdScan: true`.

### 2. Adaptiver Haupt-Takt (`extension.js`)
- Feste `setInterval(update, POLL_MS)`-Schleife durch dynamisches `setTimeout` (`scheduleNextPoll()`) ersetzen.
- Intervall-Berechnung (`computePollIntervalMs`):
  - `POLL_ACTIVE_MS = 5000`: mindestens eine Session ist `busy` oder `waiting` (oder hat ein Rate-Limit mit abgelaufenem/nahem Reset) **oder** `board.isVisible()` **oder** `officePanel.isVisible()`.
  - `POLL_IDLE_MS = 15000`: keine aktive Session, weder Board noch Büro sichtbar, VS-Code-Fenster hat Fokus (`vscode.window.state.focused`).
  - `POLL_UNFOCUSED_IDLE_MS = 30000`: keine aktive Session, weder Board noch Büro sichtbar, Fenster nicht im Fokus.
- Reaktivität bei Zustandswechsel:
  - `vscode.window.onDidChangeWindowState` (Fokus kehrt zurück): nächsten Poll neu planen (ggf. sofort verkürzen).
  - Wenn Board oder Büro-Popout sichtbar wird (`onDidChangeViewState`), ebenfalls Takt direkt auf 5 s zurücksetzen.

### 3. Dateiänderungen gezielt verarbeiten & nur aktive Anbieter beobachten (`lib/registry.js`, `extension.js`)
- `lib/registry.js`:
  - `watchEntries(enabledProviders)` liefert `{ provider, target, recursive }`-Objekte (bestehendes `watchTargets(enabledProviders)` bleibt als flache Pfadliste für Abwärtskompatibilität erhalten).
  - Bei Copilot optional `cliSessionStateDir()` (`~/.copilot/session-state`) mit `recursive: true` aufnehmen (mit `try/catch`-Fallback).
  - `readProviderSessions(provider, options)` für das gezielte Nachladen eines einzelnen Anbieters ergänzen.
- `extension.js`:
  - `rebuildWatchers()` schließt vorhandene Watcher und legt neue nur für `model.getEnabledProviders()` an; wird bei `activate()` und bei `onDidChangeConfiguration('sessionDashboard.providers')` aufgerufen.
  - Watcher sammeln betroffene Anbieter innerhalb von `DEBOUNCE_MS = 300` in `pendingProviders = new Set()`.
  - `SessionModel` pflegt `this.sessionsByProvider = new Map()`; ein gezielter Refresh liest nur die betroffenen Anbieter neu ein und führt sie mit dem bestehenden Stand der übrigen Anbieter zusammen. `done.reconcile(live)` und `bookmarks.reconcile(live)` erhalten dadurch stets den vollständigen Session-Bestand (kein Verlust von Erledigt-/Gemerkt-Markierungen).

### 4. Quota-Backoff offline auf 60 s (`lib/quota.js`)
- `OFFLINE_TTL_MS = 60 * 1000` statt hart codiertem `10000` in `getQuotaSummary()`.
- Online-TTL bleibt unverändert bei `CACHE_TTL_MS = 45 * 1000`.
- Fehlt einem Anbieter lediglich die lokale Konfiguration/Anmeldung (z. B. keine Credentials vorhanden oder Anbieter deaktiviert), löst das keinen kurzen Retry aus.

### 5. „seit X Min.“ im Webview rechnen & verdeckte Panels schonen (`extension.js`, `lib/boardPanel.js`, `lib/officePanel.js`, `lib/officeView.js`, `lib/format.js`)
- **Backend-Signatur (`extension.js`):** `describe(s, now)` aus `model.signature` entfernen. Stattdessen die zugrunde liegenden Rohdaten (`s.state`, `s.rawStatus`, `s.waitingFor`, `s.statusUpdatedAt`, `s.rateLimit` inkl. Boolean `isPastReset`) vergleichen.
- **Payload (`lib/format.js`):** `buildSessionColumns` liefert zusätzlich `state`, `displayState` und `rawStatus` mit (neben dem bereits vorhandenen `statusUpdatedAt`, `waitingFor`, `rateLimit` und initialem `detail`).
- **Webview-Berechnung (`lib/boardPanel.js`, `lib/officeView.js`):**
  - Client-Funktion `formatSessionDetail(s, now)` bildet die Logik aus `lib/format.js` (`relativeTime`, `lastActive`, `formatLimitReset`, `waitingReason`) lokal ab.
  - Karten-`.detail`-Spans erhalten `data-session-id` (oder aktualisieren sich aus den gecachten Spalten); ein **60-s-Timer** im Webview aktualisiert nur die Zeit-Texte, solange das Webview sichtbar ist (`!document.hidden`).
- **Verdeckte Panels (`lib/boardPanel.js`, `lib/officePanel.js`):**
  - `isVisible()`-Methode auf beiden Panels.
  - Ist `this.panel.visible === false`, setzt `update()` nur `this.pendingUpdate = true` (und sammelt ggf. `justCompletedSessionIds`) ohne `postMessage`.
  - Bei `onDidChangeViewState` (`visible === true`) wird `this.update()` genau einmal nachgeholt und `this.pendingUpdate` zurückgesetzt.
- **Sidebar-TreeView (`extension.js`):** Schlanker 60-s-Timer ruft `tree.refresh()` nur auf, wenn `view.visible === true`, damit „seit X Min.“ in der Seitenleiste aktuell bleibt, ohne die Webviews neu zu senden.

### 6. Deploys: Pipeline-Läufe alle 10 s & weniger alte Builds (`lib/boardPanel.js`, `lib/jenkins.js`)
- `lib/boardPanel.js`:
  - `JENKINS_RUN_POLL_MS` von `5000` auf `10000` erhöhen.
  - Poll pausieren, wenn das Panel verdeckt ist (`document.hidden` bzw. `panelVisible === false`); beim Wieder-Sichtbarwerden laufende, aufgeklappte Pipelines direkt einmal abrufen.
  - Der schnelle 2-s-Nudge nach `jenkinsTriggered` bleibt unverändert.
- `lib/jenkins.js`:
  - `DOWNSTREAM_BUILD_LIMIT` von `100` auf `30` senken (bei `RUN_LIMIT = 5` auch für geteilte Jobs wie `killapps` ausreichend; ältere Läufe fallen sauber auf `unknown`).

### 7. Logs-Badge ohne Tab-Besuch aktuell halten (`lib/tasksLogManager.js`, `lib/boardPanel.js`, `extension.js`)
- `lib/tasksLogManager.js`:
  - `getTaskInfoAsync(taskName)` über `execFile('schtasks.exe', ...)` (asynchron, kein `execSync` im Hintergrund).
  - `refreshFailedCountAsync()` / `getOverviewAsync(forceRefresh)` aktualisiert `cachedOverview` asynchron und meldet Änderungen über einen Callback/Listener.
  - Hintergrund-Scheduler (`startBackgroundCheck()` / `stopBackgroundCheck()` / `dispose()`): startet **5 s** nach Aktivierung, danach alle **5 Min.** (`5 * 60 * 1000`), nur wenn `sessionDashboard.logs.enabled !== false` (bei Einstellungswechsel neu starten/stoppen).
- `lib/boardPanel.js`:
  - Schlanke Methode `sendLogsBadge(count)` (`{ type: 'logsBadge', failedTasksCount }`), damit der Hintergrund-Check das ⚠️-Badge am Logs-Tab aktualisiert, ohne bei geöffnetem Board/Deploys-Tab eine komplette Logs-Payload zu übertragen.
  - Im Webview-Message-Handler `logsBadge` → `updateLogsBadge(ev.data.failedTasksCount)`.

---

## Tests & Verifikation

1. **Bestehende Tests prüfen:** `npm run check` (alle Syntax-Prüfungen und bestehenden Test-Skripte müssen grün bleiben).
2. **Neue/erweiterte Tests** (in `test/check-performance-caches.js`, `test/check-tasks-log-manager.js`, `test/check-jenkins-pipeline.js` und `test/check-webviews.js`):
   - **Cold-Scan (> 24 h / 30 s):** Alte Dateien (`utimesSync` > 24 h) werden innerhalb von 30 s nicht erneut `stat`ed; nach > 30 s oder mit `forceColdScan: true` wieder geprüft; junge Dateien (< 24 h) immer sofort geprüft.
   - **Adaptiver Takt:** `computePollIntervalMs` liefert 5 s / 15 s / 30 s je nach Aktivität, Panel-Sichtbarkeit und Fensterfokus.
   - **Gezielte Watcher:** `watchEntries(enabled)` enthält nur aktive Anbieter; gezieltes Nachladen eines Anbieters erhält Sessions der anderen Anbieter vollständig.
   - **Quota-Backoff:** Offline-TTL = 60 s statt 10 s.
   - **Verdeckte Panels & Webview-Zeitformatierung:** `update()` bei `panel.visible === false` sendet kein `postMessage` und holt beim Sichtbarwerden nach; Webview-Client-Funktion erzeugt dieselben Zeittexte wie `lib/format.js`.
   - **Jenkins:** `DOWNSTREAM_BUILD_LIMIT = 30`, `JENKINS_RUN_POLL_MS = 10000`.
   - **Logs-Badge:** Asynchroner Check aktualisiert `failedTasksCount` ohne Tab-Besuch.
3. **Versionierung, Changelog & Paketierung (nach Umsetzung):**
   - Minor- oder Patch-Version in `package.json` / `package-lock.json` hochzählen, `CHANGELOG.md` + `TODO.md` aktualisieren, `npm run check`, `npm run package` und lokale Installation der `.vsix` vor Abschluss.
