# Projektkontext: ai-sessions

VS-Code-Extension „AI Sessions": zeigt alle Sessions von Claude Code, Antigravity und
GitHub Copilot nach Zustand (wartet / arbeitet / gemerkt / fertig / erledigt), dazu Quota-Limits
in der Statusleiste, Analyse-Ansicht, Transcript-Viewer und Sound-Benachrichtigungen.
Wird als `.vsix` lokal installiert. **Keine Lucee-App** — das Repo liegt im Webroot,
weil dort alle Repos nebeneinanderliegen, und wird nie deployt.

## Architektur & Einstiegspunkte

- **Einstieg** `extension.js`, Logik in `lib/`; je Anbieter ein Modul unter `lib/providers/`
  (`claude.js`, `antigravity.js`, `copilot.js`). Ein neuer Anbieter bekommt dort ein eigenes Modul.
- **Nur lesend.** Die Extension steuert keine Session, sie liest lokale Konfigurations- und
  Datenordner (`~/.claude`, `~/.gemini/antigravity`, VS-Code-`globalStorage`/`workspaceStorage`)
  über interne, undokumentierte Wege. Bricht ein Anbieter sein Format, zuerst dort suchen; die
  Belege stehen in den Plänen unter `.agents/plans/`.
- **Einzige Schreibzugriffe nach außen: JIRA-Aktionen von „🚀 Umsetzen“** (`lib/jiraIssueActions.js`,
  Übergabe per Datei in `lib/jiraHandoff.js`) **und das Pushen des Vorgangs-Branches beim „✅ Abschließen“**
  (`lib/jiraGit.js`: Push von `{KEY}`, danach Wechsel auf den Ausgangs-Branch aus dem HEAD-Reflog, nicht
  `origin/HEAD`). Copilot schreibt nie selbst nach JIRA: Es legt
  `globalStorage/jira/<KEY>/ergebnis.json` (Rückfrage oder Abschluss) ab, das Dashboard zeigt
  „📨 Rückfrage senden“ / „✅ Abschließen“ und schreibt erst nach modaler Bestätigung. Nur für über
  „🚀 Umsetzen“ gestartete Vorgänge (`globalState`), Empfänger kommen aus den Rollen-Feldern, nie vom
  Modell. **Keine Copilot-Extension-Tools und kein MCP:** Der Copilot-Harness sieht keine Tools anderer
  Extensions, und MCP ist per Firmenrichtlinie gesperrt (`HKLM\SOFTWARE\Policies\Microsoft\VSCode`
  `ChatMCP = none`). Geschrieben wird mit dem JIRA-Zugang der Zugangsdatei (derzeit das technische
  Konto „Code Review“); „ich“ ist der Benutzer aus `sessionDashboard.myIssues.user` — Plan
  `2026-12-09_jira-ticket-umsetzung-copilot.md`.
- **Eigener Zustand** („Erledigt", „Gemerkt") liegt in `lib/doneStore.js` / `lib/bookmarkStore.js`. Ein
  Lesefehler darf diese Markierungen nie überschreiben — Plan
  `2026-10-04_session-dashboard-fix-erledigt-verlust-und-limit-250.md`.
- **`npm run check`** prüft die Syntax jedes Moduls einzeln. Wer ein Modul unter `lib/` anlegt,
  trägt es dort nach — sonst bleibt es ungeprüft.
- **Versionierung (Pflicht, ausnahmslos):** Jede Änderung bekommt eine neue Version – auch ohne
  ausdrückliche Aufforderung und auch bei kleinen Änderungen. `version` in `package.json` (und
  `package-lock.json`, z. B. per `npm version x.y.z --no-git-tag-version`) hochzählen (Patch für Fixes,
  Minor für Funktionen), bevor committet wird; kein Commit ohne neue Version. Die Version gehört in den
  Erledigt-Eintrag der `TODO.md` und in die Commit-Nachricht (`… (vX.Y.Z)`).
- **Changelog:** Jede Version bekommt in derselben Änderung einen Eintrag oben in `CHANGELOG.md`
  (`## [x.y.z] – dd.mm.yyyy`, ein Satz je Änderung aus Nutzersicht, keine Technik). VS Code zeigt
  die Datei im Reiter „Changelog" der Extension-Ansicht. Da hier jede Änderung eine eigene Version
  bekommt, gilt die Tagesregel aus `ROOT/.agents/changelog.md` nicht: je Version ein Eintrag.
- **VSIX-Paketierung & Automatische Installation:** Nach jeder Änderung (nach erfolgreichem `npm run check`)
  immer automatisch die neue Version paketieren (`npm run package`) und direkt im Editor installieren
  (`code --install-extension vsix/ai-sessions-<version>.vsix`), bevor der Vorgang abgeschlossen gemeldet wird.
  VSIX-Pakete gehören ausnahmslos nach `vsix/`, nie ins Hauptverzeichnis der Extension. In
  `.gitignore` und `.vscodeignore` sind `vsix/` und `**/*.vsix` stets ausgeschlossen.
- **Release & Update-Prüfung:** Veröffentlicht wird über einen Git-Tag `vX.Y.Z` (muss zur `version` in
  `package.json` passen). Die Action `.github/workflows/release.yml` baut die VSIX (`npm run check` läuft
  nur lokal, einige Tests brauchen die Projekte unter ROOT) und legt den GitHub Release mit dem passenden
  `CHANGELOG.md`-Abschnitt an. `lib/updateChecker.js`
  fragt `releases/latest` des öffentlichen Repos `schueri89/ai-sessions` ab und installiert das
  VSIX-Asset. VSIX-Dateien werden nie committet. „Latest" bekommt nur der Release mit der höchsten
  Version (Abgleich gegen die Tags auf GitHub): Am 11.11.2026 wurden `v0.90.0` und `v0.90.1`
  zusammen gepusht, der zuletzt fertige Lauf (0.90.0) wurde „Latest", 0.90.1 kam nie als Update an.
