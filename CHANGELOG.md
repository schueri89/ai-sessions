# Changelog: AI Sessions

Alle sichtbaren Änderungen an der VS-Code-Extension, neueste Version oben.

## [0.125.1] – 18.12.2026

- **Fix: Copilot-Chat-Link übernimmt den Prompt vollständig:** Beim Button „In VS Code analysieren“ aus CF DevTools wurde der Prompt am ersten `&` der Request-URL abgeschnitten (und `+` zu Leerzeichen); Kennzahlen und JSON-Pfad fehlten dadurch. Jetzt kommt der Prompt unverändert an.

## [0.125.0] – 10.12.2026

- **Eigene Settings-Oberfläche im Dashboard:** Alle Einstellungen lassen sich jetzt direkt im Dashboard über ⚙️ in 8 übersichtlichen Themenbereichen samt Suche, „Nur Geänderte“-Filter, Datei-/Ordner-Auswahl, Sound-Probehören in einer Ereignis-Matrix, Tabellen-/Chip-Editoren für JIRA-Felder und Logs-Tasks sowie Verbindungstests für Jenkins und JIRA pflegen.
- **Direkte Tab-Steuerung:** Über das neue 🎛️-Menü neben den Tabs (und im Bereich „Tabs & Oberfläche“) lassen sich die optionalen Dashboard-Tabs mit einem Klick ein- und ausschalten; ein Hinweis zeigt direkt an, falls für einen Tab noch Zugangsdaten fehlen, und Änderungen wirken sofort ohne Neustart.

## [0.124.0] – 10.12.2026

- **Vorgänge: AI-Credits in der KI-Analyse:** Der Abschluss-Kommentar nennt zusätzlich die von Copilot für den Vorgang verbrauchten AI-Credits.

## [0.123.0] – 10.12.2026

- **Vorgänge: Entwickler als Codereviewer-Ersatz:** Ist im Vorgang keine Codereviewer/in eingetragen, geht das Codereview beim Abschließen an den Entwickler, statt abzubrechen.
- **Vorgänge: Codereviewer/in im Abschluss-Kommentar erwähnt:** Der Kommentar erwähnt die Codereviewer/in bzw. den Entwickler immer – auch wenn du es selbst bist – und nennt sie im Text.
- **Vorgänge: Branches pushen und zurückwechseln:** „✅ Abschließen“ pusht den Branch des Vorgangs in allen betroffenen Repositories und wechselt danach zurück auf den Branch, von dem aus du ihn angelegt hast (z. B. `dev`).
- **Vorgänge: KI-Analyse im Abschluss-Kommentar:** Der Kommentar enthält Arbeitszeit, aktive KI-Zeit, Modell, Prompts, Tool-Aufrufe und Freigaben, Tokens, Premium-Requests und den Änderungsumfang je Repository.

## [0.122.0] – 10.12.2026

- **Vorgänge: Copilot bezieht verknüpfte Module und Globalservices ein:** Bei „🚀 Umsetzen“ prüft und ändert Copilot auch die im Projekt verknüpften Module sowie alle Globalservice-Projekte und legt in jedem geänderten Repository den Branch des Vorgangs an.
- **Vorgänge: Button „✅ Abschließen“:** Der Button zum Senden des fertigen Ergebnisses heißt jetzt „✅ Abschließen“; solange er angezeigt wird, entfällt „🚀 Umsetzen“ bzw. „🔧 Nacharbeiten“.

## [0.121.0] – 10.12.2026

- **Vorgänge: Status „In Development“ beim Start:** „🚀 Umsetzen“ setzt den Vorgang direkt beim Start der Copilot-Analyse auf „In Development“ (bei noch nicht freigegebenen Vorgängen nicht).
- **Branch heißt wie der Vorgang:** Copilot arbeitet auf einem Branch, der genau wie der Vorgang heißt (z. B. `EHFE-1234`).
- **Umlaute im Copilot-Prompt repariert:** Der Umsetzungs-Prompt und drei Einstellungsbeschreibungen enthielten seit 0.120.0 „?“ statt Umlauten.

## [0.120.0] – 10.12.2026

- **Vorgänge: Copilot-Ergebnisse per Klick an JIRA senden:** Nach „🚀 Umsetzen“ legt Copilot seine Rückfrage oder den Abschluss als Datei ab; am Vorgang erscheint dann „📨 Rückfrage senden“ bzw. „✅ Abschluss senden“ (plus Hinweis mit Direkt-Button), und nach Prüfung der Vorschau schreibt das Dashboard Kommentar, Test-Anweisung und ggf. Status nach JIRA. Damit funktioniert der Ablauf auch mit dem Copilot-Harness, der keine Extension-Tools nutzen kann.
- **Status beim Abschluss:** Ist der Status-Wechsel eingeschaltet, geht der Vorgang beim Abschluss bei Bedarf über „In Development“ nach „Codereview“.

## [0.119.1] – 10.12.2026

- **Analyse zeigt wieder Copilot-Statistiken:** Copilot-Chats, die über die Copilot CLI bzw. den VS-Code-Agent-Host laufen (`~/.copilot/session-state`), fließen jetzt in Tokens, Kosten, Modelle, Projekte, Tools und Freigaben ein. Bisher wurden nur die alten VS-Code-Chatdateien ausgewertet, weshalb die Analyse seit dem Umstieg leer blieb. Die Event-Logs werden inkrementell gelesen.

## [0.119.0] – 10.12.2026

- **Tab „Vorgänge“:** „Meine Vorgänge“ heißt jetzt „📋 Vorgänge“.
- **Ready for Development nur als Bearbeiter:** Vorgänge in „Ready for Development“ erscheinen nur noch, wenn sie dir zugewiesen sind (Einstellung `sessionDashboard.myIssues.assigneeOnlyStatuses`).
- **„Geschlossen“ eingeklappt:** Der Block „Geschlossen“ ist standardmäßig eingeklappt (Einstellung `sessionDashboard.myIssues.collapsedStatuses`).
- **„Live / Erledigt“:** Der Status „Erledigt“ wird als „Live / Erledigt“ angezeigt; Anzeigenamen sind über `sessionDashboard.myIssues.statusLabels` anpassbar.
- **Reihenfolge:** „Ready for Deploy“ folgt in der Standard-Reihenfolge direkt auf „Codereview“ (Releases und Vorgänge).

## [0.118.0] – 09.12.2026

- **Meine Vorgänge: JIRA-Vorgänge mit Copilot umsetzen:** Der neue Button „🚀 Umsetzen“ übergibt einen Vorgang mit Beschreibung, allen Kommentaren und Anhängen (Bilder werden direkt angehängt) an einen neuen Copilot-Agent-Chat; Copilot stellt bei fehlenden Infos eine Rückfrage an IT-Ansprechpartner und Fachabteilung oder setzt die Aufgabe um und hinterlegt Test-Anweisung und Abschluss-Kommentar für Codereviewer/in und IT-Ansprechpartner – jede Änderung in JIRA muss vorher bestätigt werden.
- **Nacharbeiten nach dem Codereview:** Vorgänge in „Needs Bugfix“ bekommen den Button „🔧 Nacharbeiten“, der die Review-Anmerkungen gezielt von Copilot umsetzen lässt.
- **Optionale Status-Wechsel:** Auf Wunsch setzt Copilot den Vorgang beim Start auf „In Development“ und beim Abschluss auf „Codereview“ mit Zuweisung an die Codereviewer/in (Einstellung „statusChanges“, standardmäßig aus).

## [0.117.0] – 09.12.2026

- **Neuer Copilot-Chat per Link:** Der Link `vscode://schueri.ai-sessions/new-chat?prompt=…` öffnet im aktuellen VS-Code-Fenster einen neuen Copilot-Chat im Agent-Modus und trägt den Prompt ein, ohne ihn abzuschicken. Genutzt vom Button „In VS Code analysieren“ der Browser-Extension CF DevTools; der Copilot-eigene Link schreibt dagegen immer in den gerade offenen Chat.

## [0.116.0] – 08.12.2026

- **Audits: Hetzner GLM 5.3 & GLM 5.3 Flash als weitere Cloud-Option:** Im Tab „🛡️ Audits“ stehen neben lokalem Ollama und IONOS Cloud nun auch `Hetzner · GLM 5.3 (Cloud, EU)` und `Hetzner · GLM 5.3 Flash (Cloud, EU)` zur Auswahl; Verbindungs-, API- und Timeout-Fehler von Hetzner werden im Audit-Status eigenständig ausgewiesen.

## [0.115.0] – 07.12.2026

- **Sessions: Frühere Warnfarben für Claude-Autocompact (400k Tokens):** Bei Claude-Modellen mit 1M-Kontextfenster wechselt die Kontext-Leiste nun bereits Richtung 400k Tokens auf Gelb (ab 260k), Orange (ab 320k) und Rot (ab 360k), zeigt eine Markierung am 400k-Limit samt Tooltip-Hinweis und färbt auch den Aktenstapel im Büro sowie den Sidebar-Tooltip entsprechend ein.

## [0.114.0] – 01.12.2026

- **Flüssigere Aktualisierung bei vielen oder großen Chats:** Das Einlesen der Session-Dateien von Claude, Antigravity, Copilot, Codex und Cline blockiert den Editor-Hintergrundprozess beim Start und bei Änderungen nicht mehr.

## [0.113.1] – 01.12.2026

- **GitHub Copilot: Rückfragen richtig erkannt:** Stellt eine Copilot-Session eine Rückfrage, erscheint sie jetzt unter „Wartet auf dich“ statt weiter unter „Arbeitet“.

## [0.113.0] – 30.11.2026

- **Zentraler Auto-Refresh-Schalter:** Oben rechts neben den Aktions-Buttons schaltet ein neuer Button (`🔄` / `⏸️`) das regelmäßige Aktualisieren in allen Tabs sowie die Hintergrund-Abfragen (Sessions, Deploys, Releases, Logs) zentral ein oder aus; manuelle Aktualisierungen bleiben jederzeit möglich.

## [0.112.0] – 30.11.2026

- **Spürbar geringere Hintergrundlast:** Ältere Sessions (> 24 Stunden) werden nur noch alle 30 Sekunden neu geprüft, der Aktualisierungstakt verlangsamt sich im Ruhezustand automatisch (15 s bzw. 30 s ohne Fensterfokus), Dateiänderungen laden nur noch den betroffenen Anbieter nach, verdeckte Tabs werden erst beim Öffnen aktualisiert, Limit-Abfragen warten offline 60 Sekunden und laufende Deploy-Pipelines fragen seltener und schlanker ab.
- **Logs: Fehler-Badge wieder automatisch aktuell:** Fehlgeschlagene nächtliche Windows-Aufgaben erscheinen kurz nach dem Start und danach alle 5 Minuten wieder automatisch als Warn-Badge am Logs-Tab, ohne den Tab zuvor öffnen zu müssen.

## [0.111.1] – 25.11.2026

- **Schnellerer Start bei GitHub Copilot:** Nach einem Neustart von VS Code sind die Copilot-Chats deutlich schneller geladen, weil nur noch geänderte Chats neu eingelesen werden.

## [0.111.0] – 24.11.2026

- **Logs: Automatisches Live-Nachladen im 1,5-Sekunden-Takt:** Solange der Tab „📜 Logs“ sichtbar geöffnet ist, lädt das Dashboard neue Zeilen des ausgewählten Logs automatisch alle 1,5 Sekunden nach, ohne die Task-Tabelle oder den Scroll-Zustand beim Nachlesen zu stören.

## [0.110.1] – 24.11.2026

- **Audits: Passende Zusammenfassungen je Prüfbereich:** Kritische und hohe Befunde werden im Audits-Tab nicht mehr pauschal als „Kritische Sicherheitsfunde“ bezeichnet, sondern passend nach Bereich unterschieden (`Kritische Code-Befunde`, `Kritische Sicherheitsfunde`, `Kritische Performance-Bremsen` bzw. `Wichtige Code-Befunde`, `Hohe Sicherheitsrisiken`, `Hoher Optimierungsbedarf`).

## [0.110.0] – 24.11.2026

- **Audits: IONOS Cloud-Modelle im Audits-Tab wählbar:** Im Modell-Dropdown unter „🛡️ Audits“ sowie für den nächtlichen Task stehen nun neben lokalem Ollama auch IONOS-Cloud-Modelle wie `IONOS · Qwen 3 Coder Next (Cloud)` bereit, inklusive passender Fehlererkennung bei API-Timeouts oder Verbindungsfehlern.

## [0.109.3] – 24.11.2026

- **Audits: Standardmodell wieder richtig vorausgewählt:** Beim Öffnen des Audits-Tabs ist jetzt direkt das eingestellte Standardmodell (`qwen3-coder:30b`) im Dropdown aktiv statt `gemma4:e4b`.

## [0.109.2] – 24.11.2026

- **Spürbar schnellere Aktualisierung bei Claude, Antigravity, Codex, Cline und Audits:** Unveränderte Transkripte und Session-Dateien werden zwischengespeichert statt alle paar Sekunden neu eingelesen, die Audit-Prozesssuche blockiert VS Code nicht mehr beim Start oder Tab-Wechsel, und Limit-Abfragen bei Verbindungsproblemen laufen vollständig im Hintergrund.

## [0.109.1] – 24.11.2026

- **Deploys: Schrittzähler korrigiert:** Die Anzeige „x/y“ beim letzten Build zählt jetzt die abgeschlossenen Schritte des letzten Laufs. Gemeinsam genutzte Jobs wie killapps werden mitgezählt, und `killapps_stage` steht in der Reihenfolge direkt nach dem Stage-Deploy.

## [0.109.0] – 24.11.2026

- **Releases: Bearbeiter beim Status:** In der Vorgangsliste einer Lösungsversion steht unter dem Status jetzt in einer zweiten Zeile der Vorname der Person, bei der der Vorgang gerade liegt (vollständiger Name beim Darüberfahren).

## [0.108.1] – 24.11.2026

- **Schnellere Aktualisierung bei GitHub Copilot:** Die regelmäßige Aktualisierung der Copilot-Sessions belastet VS Code deutlich weniger, und Copilot-CLI-Sessions sind nach dem Start schneller geladen.

## [0.108.0] – 20.11.2026

- **Deploys: Pipeline-Ansicht ohne horizontales Scrollen:** Die aufgeklappte Pipeline zeigt die Jobs jetzt als Zeilen und die letzten Läufe als Spalten (neuester links), damit passt sie unabhängig von der Länge der Pipeline in die Breite.
- **Deploys: „Letzter Build“ mit Phase und Zeitraum:** Die Spalte zeigt in der ersten Zeile Build-Nummer, erreichten Schritt (z. B. 3/5) und Branch, in der zweiten Zeile Start und Ende des Laufs.
- **Deploys: Aktualisierung nach dem Start:** Nach „Starten“ klappt die Pipeline nicht mehr automatisch auf; die Liste aktualisiert sich nach 2 Sekunden und danach alle 15 Sekunden, solange ein Deploy läuft.

## [0.107.1] – 19.11.2026

- **Releases: Vorgänge nach Status sortiert:** Die Vorgangsliste einer Lösungsversion ist jetzt nach Status geordnet – in derselben Reihenfolge wie im Tab „Meine Vorgänge“. Die Reihenfolge wird zentral über die Einstellung `sessionDashboard.releases.statusOrder` festgelegt und gilt für beide Ansichten (ersetzt `sessionDashboard.myIssues.statusOrder`; ein dort bereits angepasster Wert wird weiter übernommen).

## [0.107.0] – 18.11.2026

- **Büro-Ansicht: Standort konfigurierbar (Standard: Frankfurt) & Geist-Zeitraum angepasst:** Über die neue Einstellung `sessionDashboard.office.location` lässt sich der Standort für Sonnenauf- und -untergang frei wählen (Standard: `Frankfurt`, alternativ andere Städte, Koordinaten oder `auto` für die System-Zeitzone). Der Büro-Geist erscheint nun erst 2 Stunden nach Sonnenuntergang (spätestens um 23:00 Uhr) und verschwindet um 02:00 Uhr wieder.

## [0.106.0] – 18.11.2026

- **Büro-Ansicht: Weihnachtsdeko:** Vom 1. Advent bis zum 6. Januar ersetzt ein Weihnachtsbaum mit Lichtern und Stern die Pflanze, darunter liegt für jede heute erledigte Session ein Geschenk. Dazu kommen eine Lichterkette an der Wand (leuchtet nachts), Schnee in den Fenstern, ein Adventskranz am Stehtisch (je Adventssonntag eine Kerze mehr), Nikolausmützen und Glühwein statt Bier an der Bar. Ein Klick auf Baum bzw. Pflanze schaltet die Deko zur Vorschau an oder aus.

## [0.105.0] – 18.11.2026

- **Deploys: Fehlgeschlagene Schritte erneut starten:** Rote (sowie instabile oder abgebrochene) Schritte im Pipeline-Lauf haben jetzt wie in Jenkins einen ▷-Button. Er startet den Job mit denselben Parametern erneut im selben Pipeline-Lauf (Jenkins `rerunBuild`) – verfügbar für Pipelines, die als Jenkins-View angelegt sind.

## [0.104.0] – 18.11.2026

- **Projektnamen ohne Präfix:** Über die neue Einstellung `sessionDashboard.projectNamePrefixes` lassen sich Präfixe wie `de-e-hoi-` ausblenden – `de-e-hoi-frontend` erscheint dann überall (Board, Büro, Verlauf, Tasks, Audits, Analyse, Seitenleiste, Transkript-Viewer und Benachrichtigungen) kurz als `frontend`.
- **Büro-Ansicht: Kompaktere Auswahlleiste:** Bei ausgewählter Session entfällt der JIRA-Button (die Ticketnummer bleibt als Info sichtbar), und „Chat öffnen“ heißt jetzt kurz „💬 Chat“.
- **Büro-Ansicht: Wolken ziehen sauber durch:** Wolken gleiten vollständig aus dem Fenster hinaus, bevor nach einer zufälligen Pause eine neue vom linken Rand hereinzieht.

## [0.103.2] – 18.11.2026

- **Deploys: Wartende Deploys werden angezeigt:** Pipelines, deren Job in der Jenkins-Warteschlange hängt, erscheinen jetzt mit ⏳ unter „Laufend“ – auch wenn der wartende Job nicht der erste Schritt ist.
- **Deploys: Keine fremden Jobs mehr in automatisch erkannten Pipelines:** Pipelines ohne Jenkins-View (z. B. `ehoi_cruisebooker_build`) wachsen nicht mehr über gemeinsam genutzte Jobs wie killapps mit anderen Pipelines zusammen und zeigen daher keine fremden laufenden Deploys mehr.

## [0.103.1] – 17.11.2026

- **Büro-Ansicht: Freitext- und Projekt-Filter ausgeblendet:** Im Unter-Tab „🏢 Büro“ bleiben nur noch Provider-Filter und Ansichts-Navigation sichtbar; Freitextsuche und Projekt-Chips entfallen dort wie zuvor schon die Quota-Kacheln.
- **Büro-Ansicht: Session-Auswahlleiste wie auf dem Board:** Provider-Icon, klickbares Projekt-Badge (`📁`), JIRA-Pill samt Löschen-Icon (`🗑️`) bzw. `+ JIRA`, Pin-Icon zum Merken sowie `✅ Erledigt` und `👁️ Details` verwenden jetzt dieselben Icons und Buttons wie die Karten im Board.

## [0.103.0] – 17.11.2026

- **Büro-Ansicht: Dynamische Tageszeit nach Zeitzone:** Sonnenaufgang, Tag, Sonnenuntergang und Nacht werden jetzt automatisch anhand der eigenen Zeitzone und des Datums berechnet statt mit festen Uhrzeiten.
- **Büro-Ansicht: Mehr Fenster & Nacht-Atmosphäre mit Geist:** An der oberen Wand sitzen jetzt drei Fenster (links außen, links vom Schild und rechts vom Schild) mit gemeinsamer Himmelsansicht (Sonne bzw. Mond wandern über die drei Fenster, statt mehrfach zu erscheinen); ab Sonnenuntergang wird das Büro abgedunkelt, Arbeitsplätze sowie Mondlicht setzen Lichtinseln, und ein kleiner Büro-Geist treibt sein Unwesen. Ein Klick auf eines der Fenster schaltet die Tageszeiten zur Simulation durch (Sonnenaufgang, Tag, Sonnenuntergang, Nacht, zurück auf Echtzeit).
- **Büro-Ansicht: PlayStation & Diskussionen bei Langeweile:** Fertige Entwickler ohne neue Aufgabe gehen nach ihrer Pause zufällig und mit ruhigen Abständen (längere Verweildauer von ca. 1–2,5 Minuten) in die neue PlayStation-Ecke zum Zocken oder treffen sich zum Diskutieren am Stehtisch – und sprinten bei neuer Arbeit sofort an den Platz zurück.
- **Büro-Ansicht: JIRA-Nummer am Schreibtisch & ruhigere Bar:** Zugewiesene JIRA-Tickets stehen direkt unter dem Schreibtisch-Namensschild sowie im Inspector (inklusive Öffnen/Zuweisen-Button); die blinkende Leuchte an der Bar wurde entfernt.

## [0.102.2] – 17.11.2026

- **Copilot: Öffnen von „Copilot“-Sessions repariert:** Der Klick führt nicht mehr zur Meldung „Session identity was not advertised by its agent host“, sondern öffnet den Chat.
- **Copilot: Richtiger Titel bei „Copilot“-Sessions:** Statt der letzten eigenen Nachricht wird wieder der Chat-Titel aus VS Code angezeigt (automatisch erzeugt oder umbenannt).

## [0.102.1] – 17.11.2026

- **Copilot: Sessions vom Typ „Copilot“ lassen sich öffnen:** Ein Klick auf eine solche Session öffnet sie jetzt direkt im Copilot-Chat.

## [0.102.0] – 16.11.2026

- **Büro-Ansicht: Bar mit Kühlschrank ab 16 Uhr:** Unter der Kaffee-Ecke steht jetzt eine kleine Bar samt Kühlschrank; ab 16 Uhr holen sich fertige Entwickler dort ein Bier (mit sich öffnender Kühlschranktür und Bierglas am Platz).
- **Büro-Ansicht: Tiefenreihenfolge beim Gehen korrigiert:** Entwickler auf dem Weg zur Kaffee-Ecke oder Bar laufen jetzt sauber hinter den sitzenden Kollegen und Schreibtischen ihrer Reihe entlang, statt über sie hinwegzulaufen.

## [0.101.0] – 16.11.2026

- **Büro-Ansicht: Lebendige Animationen & Kaffeepause:** Fertige Entwickler jubeln kurz mit Konfetti und holen sich (zu maximal dritt gleichzeitig) einen Kaffee aus der Kaffee-Ecke, laufende Sessions unterscheiden Denken, Lesen, Schreiben und Terminal-Befehle an Monitor und Lampe, und Rate-Limits werden als Pause mit Sanduhr dargestellt. Außerdem unterscheidet die Sprechblase zwischen Rückfrage und Freigabe, die Context-Auslastung wächst als Papierstapel am Tisch, Avatare blinzeln und schauen sich um, und im Büro laufen eine echte Wanduhr, ein tageszeitabhängiges Fenster (Tag/Abend/Nacht), eine wiegende Pflanze sowie ein Staubsauger-Roboter.

## [0.100.0] – 16.11.2026

- **Meine Vorgänge: Prio, Fälligkeit und Icons:** Die Liste zeigt jetzt die Priorität mit JIRA-Icon und die Fälligkeit der Entwicklung (überfällige rot); vor jedem Vorgang steht das Icon seines Vorgangstyps. Die Spalten Projekt, Rolle und Geändert entfallen, die Buttons „Öffnen“ und „Code“ stehen nebeneinander.

## [0.99.0] – 16.11.2026

- **Copilot: Sessions vom Typ „Copilot“ sichtbar:** Chats, die im Copilot-Chat über die Auswahl „Copilot“ statt „Local“ laufen, erscheinen jetzt mit Zustand (arbeitet, wartet auf Freigabe, fertig) im Dashboard und lassen sich per Klick öffnen.

## [0.98.0] – 16.11.2026

- **Deploys: Fortschritt laufender Pipelines direkt sichtbar:** Unter dem Pipeline-Namen stehen der gerade laufende Job, seine Laufzeit und ein Fortschrittsbalken – ohne die Pipeline aufklappen zu müssen.
- **Deploys: Letzter Lauf mit Nummer und Branch:** „Letzter Build“ zeigt die Nummer der zuletzt gestarteten Pipeline und den dabei deployten Branch.
- **Deploys: Spalte „Umfang“ entfernt:** Die Pipeline-Ansicht zeigt die Anzahl der Jobs nicht mehr in einer eigenen Spalte.

## [0.97.0] – 16.11.2026

- **Neuer Tab „📋 Meine Vorgänge“:** Zeigt die eigenen JIRA-Vorgänge als Liste, gruppiert nach Status in einklappbaren Blöcken – mit Suche, Rolle (Bearbeiter/Entwickler), Lösungsversion und letzter Änderung; ein Klick öffnet den Vorgang im Browser, „🔍 Code“ startet wie bei Releases ein Copilot-Code-Review. Einzuschalten unter `sessionDashboard.myIssues.enabled`, dazu den eigenen JIRA-Benutzer (E-Mail oder Account-ID) eintragen; Abfrage und Reihenfolge der Status sind anpassbar.

## [0.96.1] – 15.11.2026

- **Büro-Ansicht: Sortierung, Position der Chat-Infos & vollständige Zählung:** Schreibtische werden jetzt nach letzter Aktivität sortiert (neueste zuerst), die Detail- und Aktionsleiste des ausgewählten Chats steht übersichtlich oberhalb statt unterhalb des Büros, und alle aktiven Sessions erscheinen ohne 24-Platz-Deckel passend zur Zählung im Board.

## [0.96.0] – 15.11.2026

- **Sessions: Virtuelle Büro-Ansicht („🏢 Büro“) & Zweitmonitor-Popout:** Aktive Sessions erscheinen jetzt zusätzlich als Avatare an Schreibtischen in einem animierten Entwicklerbüro (mit Live-Status, Hover-Details, Direktklick zum Chat und `↗ Popout`-Button bzw. Befehl für ein eigenes VS-Code-Fenster).

## [0.95.0] – 13.11.2026

- **Releases: Verknüpfte Vorgänge aufklappbar:** Ein Klick auf eine Lösungsversion zeigt die zugeordneten Vorgänge mit Vorgangsnummer und Titel, Entwickler (Vorname) und Status; jeder Vorgang lässt sich direkt im Browser öffnen.
- **Releases: Code-Review per Copilot:** Der Button „🔍 Code“ öffnet einen neuen Copilot-Chat und lässt die Commits des Vorgangs prüfen; der Prompt ist in den Einstellungen anpassbar (`sessionDashboard.releases.reviewPrompt`), das Entwickler-Feld ebenso (`sessionDashboard.releases.developerField`).

## [0.94.1] – 13.11.2026

- **Deploys: Schritt-Anzeige mit Gesamtzahl:** Das Badge laufender Pipelines zeigt jetzt zusätzlich die Anzahl aller Schritte (z. B. „2/5“).

## [0.94.0] – 13.11.2026

- **Update-Hinweis im Dashboard:** Steht eine neue Version bereit, erscheint oben rechts neben Einstellungen, Debug-Log und Sound ein roter Button „❗ Update x.y.z“, der die Installation anbietet; nach der Installation wird er zu „❗ Neu laden“.
- **Deploys: Aktiver Schritt bei laufenden Pipelines:** Neben dem Status-Symbol zeigt eine Zahl, bei welchem Schritt die Pipeline gerade läuft oder wartet.
- **Deploys: Mehr Luft:** Abstand zwischen „Starten“ und „Öffnen“ sowie zwischen Pfeil und Titel bei „Alle weiteren Pipelines“.

## [0.93.1] – 13.11.2026

- **Antigravity-Quota: Prozentanzeige wiederhergestellt:** Die Erkennung des laufenden Antigravity-Hubs liest Port und CSRF-Token nun aus der Daemon-Datei (`daemon/hub_<port>.json`) statt aus den Startparametern, sodass 5h- und 7d-Prozentwerte wieder zuverlässig in Dashboard und Statusleiste erscheinen.

## [0.93.0] – 12.11.2026

- **Sessions: Direkte Projekt-Auswahl per Klick:** Ein Klick auf das Projekt-Badge auf den Session-Karten öffnet direkt die Projekt-Zuweisung per Auswahlliste (statt das Board zu filtern); das überflüssige Stift-Icon entfällt.
- **Sessions: Verschlankte JIRA-Bedienung:** Auf den Kacheln entfällt das separate Stift-Icon; zum Ändern wird das Ticket mit dem Mülleimer-Icon gelöscht, woraufhin direkt der Button `+ JIRA` für den neuen Vorgang erscheint.
- **Sessions: Bereinigung „Status: closed“:** Das technische Relikt `Status: closed` bei historischen Claude-Sessions wird nicht mehr angezeigt; Kacheln zeigen stattdessen sauber die relative Zeitangabe.
- **Details-Seite: Projekt & JIRA integriert:** Auf der Read-Only-Details-Seite (`👁️ Details`) kann das Projekt nun direkt per Klick auf das Badge geändert werden; bei konfiguriertem JIRA werden Ticket-Pill, Browser-Aufruf, Löschen-Button und `+ JIRA`-Zuweisung inklusive Live-Aktualisierung bereitgestellt.

## [0.92.2] – 12.11.2026

- **Logs: Intelligenter Auto-Scroll und stabiles Nachlesen:** Beim Hochscrollen in Log-Dateien wird die Scroll-Position bei Hintergrund-Aktualisierungen nicht mehr nach unten zurückgesetzt. Unveränderte Log-Dateien werden nicht mehr neu gerendert, Auto-Scroll pausiert beim Hochscrollen automatisch (Checkbox wird abgewählt) und reaktiviert sich beim Scrollen an das Ende oder per Klick auf die Checkbox. Hintergrund-Polling von KI-Sessions stößt keine Log-Aktualisierungen mehr an.

## [0.92.1] – 11.11.2026

- **Tasks: Filter-Zähler folgen „Nur Haupt-Tasks“:** Die Projekt-Filter-Chips und der Zähler „x von y“ zählen bei aktiver Haupt-Task-Filterung nur noch Haupt-Tasks; Projekte ohne solche Tasks werden ausgeblendet (außer wenn gewählt), der Tooltip nennt die Gesamtzahl inklusive Teilschritte.

## [0.92.0] – 11.11.2026

- **Audits: Dedizierter Performance-Review (3. Audit-Säule):** Das lokale KI-Audit-System und der Tab „🔍 Audits & Reviews“ wurden um einen eigenständigen Performance-Review (`--mode perf` sowie integriert in den kombinierten Single-Pass-Lauf `--mode all`) für Server (CFML/Lucee/MariaDB) und Client (Angular/TypeScript/CSS/Web) erweitert.
- **Wissensbasis-gestütztes 3-Stufen-Review:** Der Performance-Review lädt dynamisch die zentrale Performance-Dokumentation (`cfml-performance.md`, `frontend-performance.md` samt automatisch aufgelösten Unterdateien und projektspezifischem Kontext), prüft darüber hinaus frei auf algorithmische und architektonische Engpässe und schlägt neue Muster als `💡 Wissensbasis-Kandidat` zur Erweiterung der Dokumentation vor.
- **Dashboard-Integration:** Neue sortierbare Spalte „Performance“, Schnellstart-Button `⚡ Perf`, kombinierter Start-Button `⚡ Alle` (Code+Sec+Perf), dritte Detail-Karte im aufgeklappten Projekt-Bereich, Unterstützung im Dismissal Memory (`perf`) und direkte KI-Übergabe inklusive Wissensbasis-Evolutionsauftrag.

## [0.91.0] – 12.11.2026

- **Deploys: Warteschlange sichtbar:** Pipelines mit einem Lauf in der Jenkins-Warteschlange stehen ebenfalls unter „🔄 Laufend“ und zeigen den eigenen Status ⏳ (bei gleichzeitig laufendem Build 🔄⏳); die Ansicht aktualisiert sich dann alle 15 Sekunden.
- **Deploys: Schnellere Aktualisierung nach dem Start:** Nach „Starten“ oder „Auslösen“ wird die Liste nach wenigen Sekunden aktualisiert und danach mindestens drei Minuten lang alle 15 Sekunden.

## [0.89.0] – 11.11.2026

- **Deploys: Laufende Pipelines oben:** Gerade laufende Pipelines stehen in einer eigenen Rubrik „🔄 Laufend“ über den Favoriten und gehen in der Liste nicht mehr unter. Gemeinsam genutzte Jobs (z. B. killapps), die gerade für eine andere Pipeline laufen, zählen dabei nicht mit.
- **Deploys: Status des letzten Laufs:** Die Statusanzeige einer Pipeline richtet sich nach dem letzten Lauf; ältere Fehler von Schritten, die seitdem nicht mehr gelaufen sind, färben sie nicht mehr rot.
- **Deploys: Farbigere Ansicht:** „Starten“ ist grün, „Öffnen“ blau hervorgehoben, die Rubriken haben farbige Markierungen; die Zusatzzeile unter dem Pipeline-Namen entfällt.

## [0.88.0] – 11.11.2026

- **Projekte in Multi-Root-Workspaces:** Bei mehreren Workspace-Ordnern gelten diese selbst als Projekte (Projekt-Auswahl, Erkennung, Tasks) statt der Unterordner des ersten Ordners; ein gesetztes Haupt-Projektverzeichnis hat weiterhin Vorrang.

## [0.87.0] – 10.11.2026

- **Audits: Dismissal Memory (Ignorieren-Funktion für Befunde):** Abgelehnte Befunde und False Positives können ab sofort direkt an den Befundkarten (Button „🚫 Ignorieren“) oder in der neuen Sektion „🛡️ Dismissal Memory“ im Projekt-Akkordeon mit Begründung hinterlegt werden. Ignorierte Befunde werden bei der Statusbewertung neutralisiert (Status wird grün mit Hinweis „Bestanden (ignoriert)“) und zukünftigen Ollama-Prüfläufen automatisch im Prompt als zu ignorierende Ausnahmen übergeben.
- **Audits: Konfigurierbares Wochenend-Voll-Audit:** Der nächtliche Windows-Scheduled-Task unterscheidet nun konfigurierbar zwischen schnellen täglichen Diff-Audits an Werktagen und tiefen Komplett-Scans am Wochenende (`sessionDashboard.audits.weekendFullAudit`, `weekendDay`, `dailyDiffMode`, `scheduledTaskTime`). Der aktuelle Zeitplan wird in der Toolbar des Audit-Tabs transparent dargestellt (z. B. „Täglich 04:30 Uhr (Mo–Fr: Diff, Sa: Komplett)“).

## [0.86.2] – 10.11.2026

- **Tasks: Einheitlicher Erfolgsstatus für mehrstufige Tasks:** Zusammengesetzte Build- und Deploy-Abläufe (wie APK- und AAB-Builds mit Teilschritten) behalten nach erfolgreichem Abschluss nun einheitlich den grünen Status `✓ Erfolg`, und bestehende Task-Zustände mit erfasster Laufzeit werden automatisch angeglichen.

## [0.86.1] – 10.11.2026

- **Deploys: besser lesbare Kacheln:** Die Buttons „Build in Jenkins öffnen“ und „Konsolenausgabe öffnen“ sind jetzt klare Symbole in Textfarbe, und die Pfeile zwischen den Pipeline-Schritten sind kräftiger.

## [0.86.0] – 10.11.2026

- **Deploys als Pipeline-Ansicht:** Eine aufgeklappte Pipeline zeigt jetzt wie die Jenkins-Build-Pipeline-Ansicht ihren Aufbau mit Pfeilen und Verzweigungen sowie die letzten 5 Läufe als farbige Kacheln je Job (Build-Nummer, Startzeit, Dauer mit Fortschritt, gestartet von, Parameter des Laufs); laufende Pipelines aktualisieren sich alle 5 Sekunden.
- **Deploys starten:** „▶ Starten“ startet eine Pipeline direkt aus dem Dashboard – mit Bestätigung und der Möglichkeit, die Build-Parameter vorher anzupassen.
- **Manuelle Schritte auslösen:** Wartet ein Schritt auf manuellen Start (z. B. Deploy LIVE nach erfolgreichem STAGE), lässt er sich über „▷ Auslösen“ in der Kachel wie in Jenkins starten.

## [0.85.0] – 10.11.2026

- **Benachrichtigung bei grünem Release:** Sobald alle Vorgänge eines kommenden Releases fertig sind, erscheint eine Benachrichtigung mit Sound und Button „In JIRA öffnen“; der Tab Releases bleibt dabei automatisch aktuell (Abfrage alle 5 Minuten, abschaltbar unter Tab: Releases).

## [0.84.1] – 10.11.2026

- **Lade-Kringel in allen Tabs:** Historie, Deploys und Releases sowie Windows-Aufgaben und Log-Ansicht im Tab Logs zeigen beim Laden jetzt wie die übrigen Tabs eine Lade-Animation.
- **Audits: Robustes Parsing für Critic- und Konfidenz-Angaben:** Der Status-Parser für Audit-Berichte filtert Vorlagenzeilen und Konfidenzwerte (`Konfidenz: 85% (Hoch)`) präzise aus, sodass Warnungen und Hinweise mit hoher Konfidenz nicht fälschlich als Hochrisiko-Befunde eingestuft werden.

## [0.84.0] – 09.11.2026

- **Fortschritts-Benachrichtigungen für KI-Audits:** Laufende Code-Reviews, Security-Scans und Workspace-Guards zeigen ab sofort eine dezente Fortschritts-Benachrichtigung mit Statusphasen und nativer Abbruch-Schaltfläche (`✕`), mit der sich der Prüflauf direkt ohne Öffnen des Dashboards abbrechen lässt (konfigurierbar über `sessionDashboard.audits.showProgressNotification`).
- **Update-Download mit Live-Fortschritt & Abbruch:** Beim Herunterladen einer neuen Version von GitHub zeigt die Benachrichtigung den exakten Download-Fortschritt (MB und Prozent) und kann bei Bedarf jederzeit abgebrochen werden.
- **Fortschrittsanzeige für Projekt-Tasks:** Langlaufende Builds und Tasks zeigen während der Ausführung eine begleitende Benachrichtigung mit Live-Laufzeit und 1-Klick-Abbruchfunktion (`sessionDashboard.tasks.showProgressNotification`).

## [0.83.0] – 09.11.2026

- **Differenzierte Töne bei Fehlschlägen:** Fehlgeschlagene Projekt-Tasks, rot gelaufene Jenkins-Deploys sowie KI-Audits mit Befunden oder Fehlern spielen ab sofort standardmäßig einen prägnanten Warnton (Chord) statt der Erfolgsfanfare ab.
- **Konfigurierbare Sounds je Dashboard-Tab:** Für Tasks (`sessionDashboard.sound.tasks.soundFailed`), Jenkins-Deploys (`sessionDashboard.sound.jenkins.sound` und `.soundFailed`) sowie Audits (`sessionDashboard.sound.audits.soundFailed`) lassen sich die Töne für Erfolg und Misserfolg getrennt einstellen.
- **Neuer Sound „Windows Error“ & erweiterter Vorhör-Assistent:** Der moderne Windows-Fehlerton steht nun in allen Sound-Dropdowns zur Verfügung, und der interaktive Assistent (`sessionDashboard.previewSound`) erlaubt das direkte Probehören und Zuweisen des neuen Fehler-Ereignisses (`taskFailed`).

## [0.82.0] – 09.11.2026

- **Update-Hinweis:** Die Extension prüft stündlich im Hintergrund, ob auf GitHub (`schueri89/ai-sessions`) eine neue Version veröffentlicht ist, und bietet sie mit 1-Klick zur direkten Installation, zum Ansehen der Release-Notes oder zum Überspringen an.
- **Befehl „Nach Updates suchen“:** Neuer VS-Code-Befehl (`sessionDashboard.checkForUpdates`) für die sofortige Prüfung auf Knopfdruck; die automatische Prüfung lässt sich in den Einstellungen unter „Allgemein“ (`sessionDashboard.updateCheck.enabled`) anpassen.
- **Automatisierter GitHub-Release-Workflow:** Neue GitHub Action (`.github/workflows/release.yml`) baut bei Versions-Tags (`vX.Y.Z`) automatisch das VSIX-Paket und veröffentlicht den GitHub Release samt Release-Notes aus dem Changelog.

## [0.81.0] – 09.11.2026

- **Neuer Tab „🏷️ Releases“:** Zeigt die JIRA-Lösungsversionen als übersichtliche Zeitachse – kommende Releases oben, bereits veröffentlichte Versionen darunter (beim Öffnen eingeklappt) – mit Status, Projekt, Start- und Release-Datum, Vorgangs-Fortschrittsbalken und 1-Klick-Button zum Öffnen in JIRA.
- **Releases: Gruppierung nach Kalenderwoche:** Versionen mit Release in derselben Kalenderwoche werden unter einer gemeinsamen Zwischenzeile (z. B. „KW 45/2026 · 02.11.–08.11.2026“) gebündelt, wobei die aktuelle Woche optisch hervorgehoben wird.
- **Releases: Fortschrittsbalken mit anpassbaren Status:** Im Fortschrittsbalken kommender Releases zählen neben erledigten Vorgängen auch Tickets in den Status „Ready for Live“ und „Live“ zum grünen Teil; die zählenden Status sowie Projekte und Zugangsdaten können in den Einstellungen unter „Tab: Releases“ (`sessionDashboard.releases.*`) konfiguriert werden.

## [0.80.0] – 09.11.2026

- **Deploys: Pipeline-Favoriten & Einklappen:** Häufig genutzte Pipelines lassen sich im Tab „🚀 Deploys“ mit einem Klick auf das Sternchen als Favoriten markieren und werden oben angeheftet; der Block aller weiteren Pipelines kann platzsparend ein- und ausgeklappt werden.
- **Deploys: Gesamtdauer & Live-Dauer:** Pipelines zeigen die summierte Dauer der letzten Builds aller enthaltenen Jobs in Minuten und Sekunden an; aktuell laufende Builds zählen ihre Dauer live hoch.
- **Deploys: Hintergrund-Überwachung & Benachrichtigungen:** Selbst gestartete Jenkins-Builds (inklusive nachgelagerter Pipeline-Jobs) werden im Hintergrund überwacht und melden ihre Fertigstellung per VS-Code-Benachrichtigung (`[🚀 Jenkins]`) samt Erfolgs- oder Fehler-Status und Direktlink zum Job.

## [0.79.0] – 08.11.2026

- **Dynamische Einstellungen & vollständige Pfad-Entkopplung:** Sämtliche hart codierten Pfade auf das lokale `webapps/ROOT`-Verzeichnis wurden eliminiert; die Projekt- und Root-Erkennung erfolgt ab sofort dynamisch über die geöffnete VS-Code-Arbeitsumgebung bzw. das aktuelle Arbeitsverzeichnis (mit Prüfung auf `.agents` bzw. `.git`) und kann bei Bedarf flexibel über die neue Einstellung `sessionDashboard.rootDirectory` konfiguriert werden.
- **Harmonisierte Quota-Schwellenwerte:** Die Warn- und Fehler-Schwellenwerte auf den Quota-Karten im Dashboard (Claude, Antigravity, Copilot, Codex und Kontext-Tokenleiste) wurden mit der Statusleiste synchronisiert und reagieren ab sofort dynamisch auf die Einstellungen `sessionDashboard.quotaWarningThreshold` und `sessionDashboard.quotaErrorThreshold`.
- **Flexible UI- & Board-Konfiguration:** Neue Einstellungen für das Dashboard: `sessionDashboard.board.columnCardLimit` (konfigurierbares Kachellimit pro Kanban-Spalte vor dem Aufklappen), `sessionDashboard.history.pageSize` (wählbare Standard-Seitengröße für die Historie-Tabelle, synchronisiert mit der Dropdown-Auswahl im Dashboard) sowie `sessionDashboard.defaultTab` (wählbarer Start-Tab beim Öffnen des Dashboards oder beim Editor-Start: Sessions, Analyse, Historie, Tasks, Audits, Logs oder Deploys).
- **Sound- & Benachrichtigungsauswahl für Tasks & Audits:** Für abgeschlossene Projekt-Tasks und lokale KI-Audits kann über `sessionDashboard.sound.tasks.sound` und `sessionDashboard.sound.audits.sound` der Signalton ab sofort frei aus den verfügbaren Sounds (Tada, Ding, Chimes) gewählt werden.
- **Anpassbare Task-Logs & Scheduled-Task-Namen:** Über `sessionDashboard.audits.scheduledTaskName` lässt sich der Name des Windows Tasks für das nächtliche Audit anpassen; `sessionDashboard.logs.tasks` und `sessionDashboard.logs.maxCharacters` erlauben die freie Definition der überwachten Tasks sowie die Begrenzung der geladenen Log-Zeichen.

## [0.78.0] – 08.11.2026

- **Rubriken-Differenzierung & Aktions-Buttons in Benachrichtigungen:** Alle Benachrichtigungen (Toasts) zeigen im Projekt-Tag ab sofort das Icon des zugehörigen Tabs (`[💬 <Projekt>]` für Sessions, `[⚡ <Projekt>]` für Tasks, `[🛡️ <Projekt>]` für Audits und `[📜 Logs]` für Task-Logs); Tasks bieten neu einen 1-Klick-Button „Terminal anzeigen“ zum direkten Fokus des Task-Terminals und Audits einen Button „Bericht öffnen“ für die sofortige Berichtsvorschau im Editor.

## [0.77.0] – 06.11.2026

- **Prüfstand-Ermittlung & Automatische Quittierungs-Reconciliation:** Im Tab „🛡️ Audits“ wird der Prüfstand nach neu abgeschlossenen Code-Reviews oder Security-Audits ab sofort automatisch und zuverlässig auf „⚠️ Offen“ zurückgesetzt, selbst wenn das Projekt zuvor quittiert war; die Statusermittlung gleicht Berichtszeitstempel und Git-Commit-Stände dynamisch mit dem letzten Quittierungszeitpunkt ab, und sowohl das CLI-Skript `project-audit.py` als auch Ad-hoc-Läufe über das Dashboard synchronisieren die Teilzustände (`cr_status` und `sec_status`) nun durchgängig.

## [0.76.0] – 06.11.2026

- **Dynamisches KI-Modell für nächtliche Audits:** Neue Einstellung `sessionDashboard.audits.nightlyModel` in der Kategorie „Tab: Audits“ zur freien Wahl des Modells für den automatisierten Gesamtlauf (z. B. `gemma4:e4b` vs. `gemma4:26b`); das gewählte Modell wird synchron in `audit-state.json` hinterlegt und vom nächtlichen Scheduled Task (`run-nightly-audit.ps1`) dynamisch ausgewertet.
- **Transparente Anzeige im Dashboard:** Im Workspace-Guards-Banner des Tabs „🛡️ Audits“ wird neben dem nächsten Ausführungszeitpunkt des Nightly Audits ab sofort auch das scharfgeschaltete Modell transparent angezeigt.

## [0.75.0] – 06.11.2026

- **Selektive Daily Audits (Projekt-Aktivierung):** Im Tab „🛡️ Audits“ können Projekte für den automatisierten nächtlichen Gesamtlauf (04:30 Uhr) gezielt aktiviert oder deaktiviert werden; in der Tabelle erlaubt eine neue Spalte „Daily“ mit 1-Klick-Toggle (📅) sowie ein Schalter im Accordion-Detailbereich die flexible Steuerung pro Projekt.
- **Daily-Filter & Toolbar-Zähler:** Ein neuer Schnellfilter-Chip „📅 Daily“ in der Toolbar filtert die Tabelle sofort auf alle aktuell aktivierten Projekte, und die Statistik-Zeile zeigt stets die Anzahl aktiver Vorhaben an.
- **CLI & Scheduled Task Integration:** Das Skript `project-audit.py` unterstützt ab sofort `--project active` (sowie `--set-daily <projekt> on|off`), und der nächtliche Task `DevBox-Nightly-Audit` (`run-nightly-audit.ps1`) prüft künftig nur noch die scharfgeschalteten Projekte anstelle des gesamten 27-Repository-Bestands.

## [0.74.0] – 06.11.2026

- **Kombinierte Audits & überarbeitete Aktionsbuttons:** In der Tabelle des Tabs „🛡️ Audits“ startet ein neuer Button „⚡ Code+Sec“ beide Prüfungen (Code-Review und Security-Scan) in einem gemeinsamen, schnellen Single-Pass-Durchlauf analog zum nächtlichen Daily Audit; die bisherigen Schaltflächen wurden in „💻 Code“, „🛡️ Sec“ und „⚡ Code+Sec“ umbenannt.
- **Schnelleres Standard-KI-Modell:** Als Standard-Modell für lokale Code-Reviews und Security-Audits ist in den Einstellungen und in der Modellauswahl der Toolbar ab sofort das reaktionsschnellere `gemma4:e4b` voreingestellt.

## [0.73.0] – 04.11.2026

- **Tab-basierte Einstellungen & kontextuelle Tab-Navigation:** Alle Einstellungen der Extension sind ab sofort exakt nach den Reitern des Dashboards gegliedert (Tab: Sessions, Tab: Tasks, Tab: Audits, Tab: Logs, Tab: Deploys, Statusleiste & Limits, Sounds, Benachrichtigungen, Allgemein); ein Klick auf das globale Zahnrad ⚙️ oben rechts öffnet automatisch die Einstellungen des aktuell aktiven Tabs, und in den Toolbars von Tasks, Audits, Logs und Deploys erlaubt jeweils ein eigener ⚙️-Button den direkten Sprung in die passenden Einstellungen.

## [0.72.1] – 04.11.2026

- **Harmonisierte Toolbar in Historie & Analyse:** Die Filter- und Navigationsleisten in den Unteransichten „Historie“ und „Analyse“ wurden optisch und strukturell exakt an das Sessions-Board angeglichen; die drei Sub-Navigationsbuttons und Provider-Filter sitzen ab sofort in allen Ansichten stabil an derselben horizontalen Position ohne vertikales Springen und ohne abweichenden Kasten-Hintergrund.

## [0.72.0] – 03.11.2026

- **Sessions-Tab Restrukturierung & selektive JIRA-Anzeige:** Der bisherige Tab „Board“ heißt ab sofort „Sessions“, die Tabs „Analyse“ und „Historie“ wurden als direkte Unteransichten rechts in die Sessions-Leiste integriert und die Freitextsuche linksbündig unter die Filter verlegt; auf den Kacheln werden JIRA-Buttons und Ticketnummern ab sofort nur noch angezeigt, wenn auch eine JIRA-Basis-URL in den Einstellungen hinterlegt und damit JIRA aktiviert wurde.

## [0.71.0] – 03.11.2026

- **Audits: Getrenntes Quittieren von Code-Review & Security-Audit, serielle Warteschlange & aufgeräumte Zeilen-Aktionen:** Im Tab „🛡️ Audits“ können Code-Reviews und Security-Audits nun unabhängig voneinander geprüft und quittiert werden; bei ausgeklappten Projekten ersetzt jeweils ein direkter grüner Quittieren-Button in der entsprechenden Review-Karte den bisherigen globalen Button, das Abbrechen bzw. Entfernen aus der Warteschlange ist gezielt im ausgeklappten Zustand pro Review-Typ erreichbar, und mehrere gestartete Audits oder Workspace-Guards reihen sich automatisch in eine serielle Warteschlange ein, anstatt parallel ausgeführt zu werden.

## [0.70.0] – 03.11.2026

- **Kategorisierte Einstellungen:** Die Einstellungen der Extension sind ab sofort in sieben übersichtliche Themenbereiche gegliedert (Allgemein, Statusleiste & Limits, KI-Provider, Sounds, Benachrichtigungen, Dashboard-Tabs und Integrationen) und lassen sich im VS-Code-Einstellungseditor über das Inhaltsverzeichnis links sowie über formatierte Abschnittsüberschriften gezielt ansteuern.

## [0.69.2] – 03.11.2026

- **Sessions: Kalendertaggenaue Zeitanzeige bei Limits auf Kacheln:** Wenn ein Session-Limit aktiv ist, wird auf den Kacheln und in den Details rein die Uhrzeit nur noch dann angezeigt, wenn das Limit am selben Tag abläuft; die irritierende 24-Stunden-Regel wurde entfernt, sodass Limits mit Ablauf am Folgetag oder an späteren Tagen immer unmissverständlich inklusive Wochentag (z. B. „Mi 02:30 Uhr“) dargestellt werden.

## [0.69.1] – 03.11.2026

- **Audits: Waiter-Icon-Zentrierung & echte Reload-Persistenz bei Fenster-Neuladen:** Das rotierende Waiter-Icon (Lade-Spinner) in den Status-Badges des Audits-Tabs ist dank `box-sizing: border-box`, Pixel-Ausrichtung und Inline-Flex-Box vertikal exakt mit Text und Live-Timer zentriert; laufende Audit-Prozesse werden ab sofort mit `detached: true` gestartet und bei Window-Reloads (F1) nicht mehr durch die Extension-Bereinigung (`dispose()`) abgebrochen, sondern schreiben ihre Ausgaben in Logdateien und werden beim Neuladen der Benutzeroberfläche nahtlos weitergeführt.

## [0.69.0] – 02.11.2026

- **Audits: Lade-Animation, Fortschrittsbalken mit Live-Dauer, Reload-Persistenz, Abbrechen-Button & UI-Polish:** Im Tab „🛡️ Audits“ zeigt ein animierter Lade-Spinner beim ersten Laden und bei Aktualisierungen den Ladezustand an; während ein Review läuft, visualisieren ein blauer Shimmer-Fortschrittsbalken und ein sekündlich mitlaufender Live-Timer den Fortschritt in Zeile, Kachel und Banner; aktive Audits werden über VS-Code-Neustarts und Window-Reloads hinweg anhand persistenter Metadaten und OS-Prozesserkennung nahtlos weiterverfolgt; laufende Audits oder Aufgaben in der Warteschlange können per Klick auf `⏹ Abbrechen` unverzüglich beendet werden; im Accordion wurden doppelte Start-Buttons unter den Kacheln entfernt und im Workspace-Banner die Buttons präzise mit `📄 Bericht öffnen` und `🗑️ Bericht löschen` beschriftet.

## [0.68.0] – 02.11.2026

- **Audits: Getrennte Spalten für Code-Review & Security-Audit, separate Berichtsdateien & Logs-Fix:** Im Tab „🛡️ Audits“ werden Code-Review und Security-Audit ab sofort in zwei dedizierten Ergebnis-Spalten mit individuellem Status, Scan-Zeitpunkt und direktem Bericht-Link dargestellt; Reviews und Security-Audits schreiben getrennte Berichte (`_review.md` und `_security.md`), sodass manuelle Läufe keine Vorab-Ergebnisse mehr überschreiben; ein smarter `🚀 KI`-Button übergibt bei beiden vorhandenen Berichten standardmäßig beide Prüfungen gemeinsam oder bietet gezielte Einzelauswahl; im Tab „📜 Logs“ bleibt das ausgewählte zweite Log auch bei periodischen Hintergrund-Updates stabil geöffnet.

## [0.67.2] – 02.11.2026

- **Tasks: Feste Fußzeilen-Ausrichtung am unteren Kachelrand:** Auf den Task-Kacheln im Tab „⚡ Tasks“ ist die Fußzeile (Trennlinie, Status, letzter Ausführungszeitpunkt und Ausführen-Button) ab sofort dauerhaft an der Unterkante der Karte verankert, sodass alle Kacheln einer Reihe unabhängig von Textlänge oder Badges eine einheitliche, bündige Grundlinie aufweisen.

## [0.67.1] – 02.11.2026

- **Tasks: Datumsanzeige inkl. Uhrzeit für letzten Lauf & Standard-Build-Badges:** Im Tab „⚡ Tasks“ wird der letzte Ausführungszeitpunkt in der Favoriten-Tabelle sowie auf den Task-Kacheln ab sofort als Datum und Uhrzeit (`DD.MM.YYYY, HH:mm`) in der regulären Editor-Oberflächenschrift statt relativer Zeitangabe in Monospace dargestellt; Standard-Build-Tasks tragen nun ein klares kombiniertes Badge `[Standard-Build]`, während sekundäre Build-Tasks (`APK bauen (PROD)`, `Web-Build (DEV)`, `AAB bauen (Play)`) über eine optimierte Erkennung zuverlässig das `[Build]`-Badge erhalten.

## [0.67.0] – 02.11.2026

- **Audits: Vollständige Scans ohne Datei-Beschränkung & KI-Modellauswahl:** Im Tab „🛡️ Audits“ scannen Komplett-Reviews und Security-Audits nun ausnahmslos alle Quellcode-Dateien des Projekts in automatischen Batches statt nach 2 Abschnitten abzubrechen; auch große Git-Diffs werden bei Bedarf intelligent in Abschnitte aufgeteilt, sodass keine geänderten Zeilen mehr gekürzt werden; über ein neues Modell-Dropdown in der Toolbar kann neben dem Standardmodell `gemma4:26b` auch das leichtere `gemma4:e4b` ausgewählt werden, wobei die Voreinstellung auch über die neue Konfiguration `sessionDashboard.audits.defaultModel` steuerbar ist.

## [0.66.1] – 02.11.2026

- **Audits: Unterstützung für deutschsprachige Gesamtbewertungen:** Die Statuserkennung im Tab „🛡️ Audits“ erkennt ab sofort auch deutschsprachige Beurteilungen wie „ÄNDERUNGEN ERFORDERLICH“ zuverlässig als Prüfbedarf und Warnung.

## [0.66.0] – 01.11.2026

- **Audits: Löschen-Button für Berichte, Fertigstellungs-Benachrichtigungen, bereinigte Befund-Erkennung & serielle Queue gegen Timeouts:** Im Tab „🛡️ Audits“ können Berichtsdateien über einen neuen Löschen-Button (`🗑️`) in der Tabelle, im Detail-Accordion und im Guards-Banner direkt von der Festplatte gelöscht werden; bei Abschluss eines Audits informieren nun schlanke Toast- und Sound-Benachrichtigungen analog zu Sessions und Projekt-Tasks über das Ergebnis (Bestanden, Prüfbedarf oder Befunde); die Status-Erkennung filtert den Prompt-Footer heraus, sodass fehlerfreie Projekte nicht mehr fälschlich als Befunde markiert werden; gleichzeitige Audit-Starts werden in einer seriellen Warteschlange (`⏳ Warteschlange`) abgearbeitet und API-Anfragen an Ollama streamen Tokens live, wodurch Überlastungen und Socket-Timeouts zuverlässig verhindert werden.

## [0.65.0] – 01.11.2026

- **Tabellarische Ansicht & Status-Filter für lokale KI-Audits:** Der Tab „🛡️ Audits“ wurde von der unübersichtlichen Kachelansicht auf eine kompakte, scannbare Datentabelle umgestellt; Schnellfilter-Chips in der Toolbar (`Alle`, `🚨 Befunde`, `⏳ Läuft`, `⚠️ Offen`, `✓ Quittiert`, `✅ Bestanden`, `⚪ Noch kein Audit`) bündeln den aktuellen Handlungsbedarf auf einen Klick, Tabellenköpfe unterstützen flexible Spaltensortierung (Standard: Befunde und aktive Läufe ganz oben) und ein Klick auf eine beliebige Zeile öffnet ein interaktives Accordion mit ausführlicher Befund-Zusammenfassung und Direkt-Aktionen.

## [0.64.0] – 01.11.2026

- **Vollständiger Projekt-Scan (Komplett) für Code-Reviews und Security-Audits:** Im Tab „🛡️ Audits“ kann neben der bisherigen Diff-Prüfung ungesicherter Änderungen nun per 1-Klick-Umschalter (sowohl global in der Toolbar als auch individuell auf jeder Projekt-Karte) ein vollständiger Scan (`🌐 Komplett`) ausgelöst werden; das zugrundeliegende Audit-Skript priorisiert architektur- und sicherheitskritische Kern-Dateien (`Application.cfc`, Authentifizierung, APIs, Controller, Services) und analysiert den gesamten Projektcode über lokales Ollama (`gemma4:26b`), wodurch auch unberührte Bestandsprojekte turnusmäßig und vollautomatisch auditiert werden können.

## [0.63.1] – 01.11.2026

- **Kumulative Audits & Quittierungs-Workflow bei ungeprüften Reviews:** Wenn ein nächtlicher Review an Vortagen nicht geprüft wurde, kumuliert der Audit-Job automatisch alle Code-Änderungen seit dem letzten bestätigten Commit (`last_reviewed_commit..HEAD`) in einen einzigen, zusammenhängenden Tagesbericht pro Projekt; im Tab „🛡️ Audits“ signalisiert ein Badge (`⚠️ Offen (kumulativ)`) unquittierte Reviews; über den neuen Button `✓ Geprüft` können Audits manuell als geprüft quittiert werden, während die 1-Klick-Übergabe `🚀 An KI übergeben` den Prüfstand nun automatisch aktualisiert.

## [0.62.0] – 01.11.2026

- **Tab 📜 Logs für Windows-Tasks & Backup-Logs:** Neuer Dashboard-Reiter bündelt die nächtlichen Windows Scheduled Tasks (`DevBox-Nightly-BackupSync`, `DevBox-Nightly-Audit`) samt Zeitplan, Status und 1-Klick-Ausführung; der integrierte Log-Viewer visualisiert Logdateien (`backup-sync.log`, `nightly-audit.log`) mit automatischer Farbcodierung für Fehler und Warnungen; bei fehlgeschlagenen Tasks signalisiert ein roter Fehler-Badge direkt am Tab-Button die Anzahl der betroffenen Aufgaben; Zeitstempel werden einheitlich ohne Sekunden (nur Stunden und Minuten) formatiert und Umlaute aus Windows-CLI-Ausgaben robust dekodiert.

## [0.61.1] – 01.11.2026

- **1-Klick-Übergabe an KI-Assistenten:** Aus dem Tab „🛡️ Audits“ und aus den generierten Audit-Berichten können Befunde per 1-Klick-Button `🚀 An KI übergeben` direkt an Google Antigravity, Claude Code, GitHub Copilot, OpenAI Codex oder Cline übergeben werden; bei Google Antigravity (`antigravity.startNewConversation` + `antigravity.addContext`) und Claude Code (`claude-vscode.editor.open` mit `initialPrompt`) wird der dynamische Fix-Prompt direkt ins Eingabefeld übermittelt, bei GitHub Copilot via `workbench.action.chat.open` befüllt.

## [0.61.0] – 01.11.2026

- **Tab 🛡️ Audits für lokale KI-Reviews:** Code-Reviews und Security-Audits lassen sich im neuen Dashboard-Reiter „🛡️ Audits“ für jedes Teilprojekt mit einem einzigen Klick über lokales Ollama (`gemma4:26b`) starten; Workspace-Guards laufen entkoppelt in einem prominenten Kopf-Banner; Status der Windows-Aufgabenplanung (`DevBox-Nightly-Audit`) wird live eingeblendet; alle Zeitstempel werden im deutschen Format samt Uhrzeit angezeigt.

## [0.60.0] – 29.10.2026

- **Tasks-Verbesserungen & Benachrichtigungen:** Favoriten stehen im Tasks-Tab ab sofort immer an oberster Stelle und lassen sich per Klick platzsparend ein- und ausklappen, beendete Task-Läufe melden sich automatisch per schlanker Benachrichtigung und Sound, die Zeit des letzten Laufs wird bei jedem Task dauerhaft angezeigt und die doppelte Trennlinie auf den Unter-Tabs wurde bereinigt.

## [0.59.1] – 28.10.2026

- **Kompaktere Benachrichtigungen:** VS-Code-Toasts bei fertigen Sessions oder Rückfragen wurden verschlankt und zeigen das Status-Icon (✅ fertig, ❓ Rückfrage, ⚠️ Freigabe) direkt am Anfang, gefolgt vom Projekt und der Aufgabe auf einer einzelnen Zeile ohne redundante Statustexte.

## [0.59.0] – 27.10.2026

- **Tasks-Favoriten & Quota-Fokussierung:** Wichtige Tasks können mit einem Klick auf den Stern als Favorit markiert werden und stehen auf der Startseite des Tasks-Tabs in einer kompakten Schnellzugriffstabelle mit Direkt-Start und Live-Status bereit; außerdem werden die Quota- und Limit-Kacheln der KI-Anbieter nur noch im Board-Tab angezeigt.

## [0.58.0] – 27.10.2026

- **Projekt-Tasks Tab & 1-Klick-Ausführung:** Build-, Sync- und Deployment-Abläufe aller Projekte (wie `APK bauen`, `App-Icons neu zeichnen` etc.) sind im neuen Dashboard-Reiter „⚡ Tasks“ und über das Statusleisten-Menü zentral gebündelt, lassen sich mit einem einzigen Klick starten und zeigen ihren Ausführungsstatus live im Dashboard an.

## [0.57.2] – 27.10.2026

- **Kompakte Tab-Leiste im Dashboard:** Die oberen Navigationsreiter wurden verschlankt, die redundanten Zähler-Badges auf den Tabs entfernt und der zweite Reiter auf das prägnante „Analyse“ gekürzt, wodurch die Kopfzeile auch in schmaleren Fenstern deutlich mehr Platz bietet.

## [0.57.1] – 26.10.2026

- **Kompakte Kartentitel und präzise Zeitstempel für Cline:** Titel von Cline-Sessions werden intelligent bereinigt (Pfadangaben und XML-Tags werden entfernt, Frage- und Absichtssätze bevorzugt und sauber auf 65 Zeichen gekürzt). Falsche `failed`-Statusanzeigen durch Clines Hintergrund-Prozessüberwachung beim VS-Code-Neustart werden unterdrückt und die Zeitstempel richten sich exakt nach der tatsächlichen letzten Nachricht.

## [0.57.0] – 26.10.2026

- **Cline Provider-Integration für lokale KIs:** Das Session-Dashboard erfasst ab sofort alle Sessions von Cline (inklusive lokaler Modelle wie Ollama und Gemma 4) mit Kanban-Kacheln, Live-Aktivitäten, Tokens, Filter-Buttons, Projekt-Erkennung, Historie sowie detaillierter Transkript-Ansicht und fokussiert die Cline-Sidebar mit einem Klick.

## [0.56.0] – 26.10.2026

- **Kompaktere Kacheln durch einstellbare Prompt-Anzeige:** Die Anzeige des letzten Prompts auf den Dashboard-Karten kann über die neue Einstellung `sessionDashboard.showLastPrompt` gesteuert werden (standardmäßig deaktiviert für schlankere Kacheln), bleibt bei Suchtreffern hervorgehoben und ist weiterhin per Mauszeiger als Schnellansicht-Tooltip abrufbar.

## [0.55.1] – 26.10.2026

- **Korrektur der Rate-Limit-Reset-Erkennung bei Antigravity (Argon):** Google-Antigravity-Sessions mit nahezu erschöpftem Kontingent (z. B. 99% verbrauchtes Argon-Wochenlimit) werden zuverlässig erkannt und zeigen bis zum tatsächlichen Reset-Zeitpunkt die korrekte Wartezeit an, statt vorzeitig als abgelaufen gemeldet zu werden.

## [0.55.0] – 23.10.2026

- **Blätterfunktion und Diff-Statistik in der Historie:** Die Historie-Tabelle bietet eine vollständige Seitennavigation samt Seitengrößen-Auswahl (25, 50, 100 pro Seite) und zeigt für Claude Code, Google Antigravity und OpenAI Codex eine neue sortierbare Diff-Spalte (`+Zeilen / -Zeilen`) samt Detail-Chip im Accordion sowie Diff-Badges auf Claude-Karten an.

## [0.54.0] – 23.10.2026

- **Cache-Effizienz-Anzeige:** Session-Karten und die Historie-Tabelle zeigen für unterstützte Anbieter (Claude Code, Google Antigravity, OpenAI Codex) die prozentuale Cache-Hit-Rate mit Detail-Tooltip an; nicht unterstützte Anbieter (GitHub Copilot) werden dezent als N/A markiert.

## [0.53.0] – 23.10.2026

- **Echte Claude-Kosten:** Claude-Code-Sessions zeigen die tatsächlichen Kosten aus den Transkripten (`cost-state`) auf den Kanban-Karten und in der Historie (mit `✓`-Markierung und Detail-Chip im Accordion). Im Analyse-Tab werden die Turns proportional skaliert, sodass die Gesamtkosten centgenau der tatsächlichen Abrechnung entsprechen.

## [0.52.0] – 23.10.2026

- **Visuelle Benachrichtigungen bei Aufgabenfertigstellung & Rückfragen:** Fertige Sessions und offene Rückfragen melden sich mit Projektname und Chat-Titel als VS-Code-Benachrichtigung und lassen sich mit einem Klick auf „Chat öffnen“ direkt ansteuern.

## [0.51.1] – 17.10.2026

- **Kein doppelter Benachrichtigungston bei mehreren Fenstern:** Wenn mehrere VS-Code-Fenster gleichzeitig geöffnet sind, ertönen Benachrichtigungstöne beim Fertigstellen einer Aufgabe nur noch einmal statt in jedem Fenster parallel.

## [0.51.0] – 16.10.2026

- **JIRA auf dem Dashboard:** Karten auf dem Board haben einen Button zum Zuweisen eines JIRA-Tickets; bestehende Tickets lassen sich per Stift bearbeiten und per Mülleimer-Icon oder Leeren der Eingabe entfernen.
- **Deploy-Tab:** Der Reiter „Deploys“ (Jenkins) lässt sich über die Einstellung `sessionDashboard.jenkins.enabled` nach Bedarf ein- oder ausblenden.
- **Quota-Badge bei 100%:** Ist ein Kontingent oder Budget zu 100% ausgeschöpft, wechselt die Status-Badge von „Fast voll“ auf „Voll“ bzw. „Budget aufgebraucht“.

## [0.50.0] – 16.10.2026

- **Sticky Spaltenüberschriften im Dashboard:** Die Spaltenköpfe mit Status-Dot, Titel und Zähler bleiben beim Herunterscrollen über lange Listen oben angeheftet und erreichbar.
- **Harmonisierte Statusleiste:** Tooltip-Aufbau (Plan-Information oben) und Quota-Anzeigen über alle vier Anbieter (Claude Code, Google Antigravity, OpenAI Codex und GitHub Copilot) angeglichen.

## [0.48.0] – 16.10.2026

- **Freigaben-Export:** Manuell freigegebene Terminal-Befehle von GitHub Copilot lassen sich im Analyse-Tab als CSV, Markdown oder JSON für die Whitelist-Prüfung exportieren.

## [0.47.0] – 16.10.2026

- **Gemini 4 Argon:** Google Antigravity zeigt das separate wöchentliche Budget-Fenster für Gemini 4 Argon auf dem Dashboard und in der Statusleiste an.

## [0.46.3] – 12.10.2026

- **Changelog:** Die Extension-Ansicht in VS Code zeigt im Reiter „Changelog“, was sich mit jeder Version geändert hat.

## [0.46.2] – 12.10.2026

- Das „Coming Soon“-Badge am Reiter „Deploys“ sieht jetzt aus wie die übrigen Badges im Kopf.

## [0.46.1] – 12.10.2026

- Der Reiter „Deploys“ ist vorerst deaktiviert und als „Coming Soon“ gekennzeichnet.

## [0.46.0] – 12.10.2026

- **Neuer Reiter „Deploys“:** zeigt Jenkins-Jobs und ihre Pipelines, mit Filter „Nur Deploy / Alle“ und Suche. Die Zugangsdaten werden sicher in VS Code hinterlegt.

## [0.45.2] – 12.10.2026

- GitHub-Copilot-Sessions werden nach einem erneut gesendeten oder wiederholten Prompt wieder zuverlässig als „Fertig“ erkannt.

## [0.45.1] – 12.10.2026

- Anbieter- und Projektfilter auf dem Dashboard schalten sofort um, ohne Wartezeit.

## [0.45.0] – 12.10.2026

- **Freigaben für GitHub Copilot:** Terminal-Befehle werden in ihre Teilbefehle zerlegt (etwa `git status`, `npm`); aus der Auswahl entsteht mit einem Klick eine Regel zur automatischen Freigabe. Unbedenkliche Befehle sind vorausgewählt.

## [0.44.0] – 12.10.2026

- **GitHub Copilot in der Statusleiste:** Monatskontingent und Zusatzbudget, mit Farbstufen, Tooltip und Filter per Klick. Das Anzeigeformat ist wählbar.

## [0.43.1] – 12.10.2026

- Die Analyse berücksichtigt jetzt auch OpenAI Codex, mit eigener Kostenzeile; Kosten und Token werden korrekt berechnet.

## [0.42.0] – 11.10.2026

- „Alles erledigt markieren“ fragt vorher nach und nennt die Zahl der betroffenen Sessions.
- Wird eine Session fertig, leuchtet ihre Karte passend zum Ton kurz auf.

## [0.41.0] – 11.10.2026

- **Limits von OpenAI Codex:** Verbrauch im 5-Stunden- und 7-Tage-Fenster, Plan und Guthaben — als Kachel im Dashboard, in der Statusleiste und im Schnellmenü.

## [0.40.2] – 11.10.2026

- OpenAI-Codex-Sessions zeigen die tatsächliche letzte Aktivität; ein bloßes Öffnen der Session verfälscht die Zeit nicht mehr. Der Transcript-Viewer erkennt mehr Turns.

## [0.40.1] – 11.10.2026

- OpenAI-Codex-Sessions öffnen sich wieder direkt im richtigen Chat statt in einer leeren Ansicht; die Filter berücksichtigen Codex vollständig.

## [0.40.0] – 11.10.2026

- **OpenAI Codex als vierter Anbieter:** Sessions mit Live-Status, Tools und Token, Transcript-Viewer, Sprung in den Chat sowie eigene Einstellungen für Anbieter und Töne.

## [0.39.0] – 11.10.2026

- Die Töne für alle vier Ereignisse werden in den Einstellungen aus einer Liste gewählt und lassen sich dort mit einem Klick vorhören.
- Neuer Befehl zum Durchhören aller verfügbaren Töne und zum Zuweisen.

## [0.38.1] – 11.10.2026

- Die Schaltfläche „Alle geprüft“ im Kopf der Spalte „Gemerkt“ ist entfallen.

## [0.38.0] – 11.10.2026

- **Erinnerung bei Leerlauf:** Wartet eine Session rund eine Minute auf dich, erklingt ein Hinweiston.
- Die Schaltfläche „Geprüft“ auf gemerkten Karten ist entfallen — das Pin-Symbol übernimmt das.

## [0.37.0] – 11.10.2026

- **Projekterkennung einstellbar** (automatisch, exakt, manuell), damit Sessions nicht mehr zwischen Projekten springen.
- Neues Postfach „Nicht zugewiesen“ mit Filter und Zuweisung per Klick.

## [0.36.0] – 11.10.2026

- Das Projekt einer Session lässt sich von Hand zuweisen oder korrigieren — auf den Karten, in der Historie und in der Detailansicht, samt Rücksetzen auf die Automatik.

## [0.35.0] – 11.10.2026

- **GitHub Copilot:** Kachel mit Kontingent und Zusatzbudget im Dashboard und im Schnellmenü, auch für GitHub Enterprise.
- **Freigaben-Statistik** in der Analyse: welche Werkzeuge wie oft freigegeben wurden, mit Kandidaten für automatische Freigaben.

## [0.34.0] – 11.10.2026

- **JIRA:** Sessions lassen sich Tickets zuweisen — in der Historie und auf den Karten, mit Link direkt ins Ticket. Die JIRA-Adresse ist einstellbar.

## [0.33.0] – 10.10.2026

- **Neuer Reiter „Historie“:** alle Sessions als Tabelle mit Filtern, Sortierung und aufklappbaren Details.

## [0.32.1] – 10.10.2026

- Die Symbole im Kopf der Seitenleiste (Filter, Projekt, Suche, Aktualisieren) sind zurück.

## [0.32.0] – 10.10.2026

- Die Ladeanimation beim Öffnen läuft ruhig durch, bis alle Daten da sind.
- Zahnrad oben rechts im Dashboard öffnet die Einstellungen.
- Die Analyse lädt erst, wenn ihr Reiter geöffnet wird.

## [0.31.2] – 10.10.2026

- Der Sprung in einen Antigravity-Chat klappt jetzt auch, wenn Antigravity bereits eine Session geöffnet hat.

## [0.31.1] – 10.10.2026

- GitHub-Copilot-Chats öffnen sofort in der zweiten Seitenleiste, ohne Zwischenschritt über einen Editor-Tab.

## [0.31.0] – 10.10.2026

- Jeder Anbieter lässt sich in den Einstellungen ein- und ausschalten.
- Fußzeile im Dashboard mit Versionsnummer.
- Die Suche ist mit der Taste `/` erreichbar.

## [0.30.7] – 10.10.2026

- Chats von Claude Code und GitHub Copilot öffnen in der zweiten Seitenleiste statt als Editor-Tab.
- Sicherer Sprung in Antigravity-Chats, auch aus einem anderen Workspace.
- Diagnoseausgabe „AI Sessions“ per Klick aus der Werkzeugleiste.

## [0.30.6] – 10.10.2026

- Ein Klick auf eine Session wechselt zum vorhandenen Tab, statt ein neues Fenster zu öffnen; GitHub-Copilot-Chats öffnen direkt.
- Neue Symbole für die Aktionen auf den Karten.
- Ab zehn Einträgen bietet die Spalte „Fertig“ „Alles erledigt markieren“ an.

## [0.30.5] – 10.10.2026

- Das Übersichts-Symbol der Seitenleiste springt direkt auf das Board.
- Das „Neu“-Badge am Analyse-Reiter ist entfallen.

## [0.30.4] – 10.10.2026

- Statusleiste: Farbe erst ab 75 % Auslastung, kein Grün mehr.
- Die Anmeldung für die Claude-Code-Limits erneuert sich selbstständig.
- Nach einem Neustart erscheint das Dashboard nur noch einmal.

## [0.30.3] – 10.10.2026

- Antigravity-Sessions mit offener Tool-Freigabe stehen jetzt unter „Wartet auf dich“.
- Antigravity- und GitHub-Copilot-Sessions aktualisieren sich zuverlässiger.

## [0.30.0] – 09.10.2026

- Die Extension heißt jetzt „AI Sessions“.
- **Limits bei Antigravity:** Sessions mit erschöpftem Kontingent bleiben bis zum Reset unter „Arbeitet“ und wechseln danach nach „Wartet auf dich“.

## [0.29.1] – 06.10.2026

- GitHub-Copilot-Sessions bleiben nicht mehr dauerhaft unter „Arbeitet“ hängen; offene Tool-Freigaben erscheinen unter „Wartet auf dich“, mit Ton.

## [0.29.0] – 05.10.2026

- **Töne:** wenn eine Session fertig ist, eine Rückfrage stellt oder ein Limit wieder frei ist — je Anbieter und Ereignis einstellbar, mit Stummschalter im Dashboard.

## [0.28.1] – 05.10.2026

- Leere Chats ohne Prompt werden bei allen Anbietern ausgeblendet.

## [0.28.0] – 05.10.2026

- Ladeanimation beim Öffnen des Dashboards.
- Limit-Resets innerhalb von 24 Stunden zeigen nur die Uhrzeit, danach mit Wochentag.
- Der Projektfilter zeigt die fünf aktivsten Projekte, der Rest klappt auf Klick aus.
- Lange Spalten zeigen zunächst 20 Sessions, der Rest lädt per Klick nach.

## [0.27.0] – 05.10.2026

- **GitHub Copilot als dritter Anbieter:** Chat- und Agent-Sessions auf dem Board, in der Analyse und im Transcript-Viewer.

## [0.26.3] – 04.10.2026

- **Transcript-Viewer:** jede Session im Detail lesen — Prompts, Antworten, Tools, Token und Kosten je Turn, mit Suche und einklappbaren Turns.

## [0.25.0] – 04.10.2026

- Die Analyse zeigt, welche Tools wie oft genutzt wurden, und teilt den Token-Verbrauch nach Art auf.

## [0.24.1] – 04.10.2026

- Die Analyse kennt neben dem Tag auch die letzten 7 und 30 Tage, mit Verlaufsdiagramm.

## [0.23.4] – 04.10.2026

- **Neuer Reiter „Analyse“:** Token, Kosten, aktive Zeit, Modelle und Projekte des Tages.

## [0.22.0] – 04.10.2026

- Die Markierungen „Erledigt“ und „Gemerkt“ gehen nicht mehr verloren.
- Antigravity zeigt alle Sessions, nicht nur die letzten 250.

## [0.21.2] – 04.10.2026

- Projektfilter und Auswahllisten sind alphabetisch sortiert.

## [0.21.1] – 04.10.2026

- Die Anzeigen in der Statusleiste stehen ganz rechts beieinander.

## [0.21.0] – 04.10.2026

- Die Statusleiste zeigt Claude Code und Antigravity getrennt, gelb oder rot hinterlegt, sobald ein Limit naht.

## [0.20.0] – 04.10.2026

- „Erledigt“ wird eine Session nur noch durch Abhaken von Hand.

## [0.19.1] – 04.10.2026

- Die Anbieter-Symbole in der Statusleiste werden korrekt dargestellt.

## [0.19.0] – 04.10.2026

- Auslastung von Claude Code und Antigravity steht immer in der Statusleiste.

## [0.17.0] – 04.10.2026

- Das Dashboard öffnet als dauerhaft angepinnter Tab.

## [0.16.0] – 04.10.2026

- **Antigravity-Limits live:** Auslastung und Reset-Zeiten der Gemini-Modelle im Dashboard und im Tooltip der Statusleiste.

## [0.15.0] – 04.10.2026

- Die Statusleiste zählt auch fertige Sessions.

## [0.14.0] – 04.10.2026

- Die Kontext-Auslastung richtet sich nach dem tatsächlichen Kontextfenster des jeweiligen Modells.

## [0.13.0] – 04.10.2026

- 5-Stunden- und 7-Tage-Limits von Claude Code und Antigravity im Dashboard.

## [0.12.0] – 04.10.2026

- Die Karten zeigen, wie weit Kontext und Token ausgeschöpft sind.

## [0.11.0] – 04.10.2026

- **Statusleiste:** zeigt, wie viele Sessions arbeiten oder warten, und öffnet per Klick ein Schnellmenü.

## [0.10.0] – 03.10.2026

- Projekt-Badges auf den Karten und Filter nach Projekt.

## [0.9.0] – 03.10.2026

- Karten und Seitenleiste zeigen live, was eine Session gerade tut.

## [0.8.1] – 03.10.2026

- Das Suchfeld fügt sich optisch ins Dashboard ein.

## [0.8.0] – 03.10.2026

- **Freitextsuche** im Dashboard und in der Schnellauswahl.

## [0.7.0] – 03.10.2026

- Claude-Code-Sessions zeigen ihr tatsächliches Datum.

## [0.6.0] – 03.10.2026

- Die Spalte „Geschlossen“ ist in „Erledigt“ aufgegangen.

## [0.5.0] – 03.10.2026

- Erreicht eine Claude-Code-Session ihr Limit, warnt die Karte bis zum Reset und meldet danach, dass es weitergehen kann.

## [0.4.0] – 03.10.2026

- **Gemerkt:** Sessions lassen sich zum späteren Anschauen anpinnen.

## [0.3.0] – 03.10.2026

- Filter nach Anbieter in Seitenleiste und Dashboard.

## [0.2.1] – 03.10.2026

- Das Anbieter-Logo steht oben rechts auf der Karte, der Titel ganz oben.

## [0.2.0] – 03.10.2026

- **Antigravity** als zweiter Anbieter.

## [0.1.0] – 03.10.2026

- **Erste Version:** alle Claude-Code-Sessions nach Zustand — wartet, arbeitet, fertig, erledigt — in der Seitenleiste und als Übersicht.
