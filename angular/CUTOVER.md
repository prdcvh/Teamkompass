# Angular-Cutover (SCRUM-76)

Stand: 26.10.2026 (zuerst 14.10.2026), Abschluss siehe „Stand SCRUM-211“ unten. Vergleich der damaligen Live-App
(`outputs/team-manager`, gleich für `u15`/`u17`; seit SCRUM-211 archiviert)
mit der Angular-Version (`angular/`, Site `teamkompass-u14`). **Kein Umstieg ohne ausdrückliche
Freigabe des Product Owners.**

## 1. Paritätsliste

Legende: ✅ vorhanden · ≈ anders gelöst (gleicher Zweck) · ❌ fehlt → Ticket · ✂️ Vorschlag: streichen (PO-Entscheid)

| Bereich | Live-App | Angular | Stand |
| --- | --- | --- | --- |
| Anmeldung | Trainer (E-Mail/Passwort), Passwort vergessen, Spieler-/Eltern-Code | Login-Seite mit beiden Wegen | ✅ |
| Rollen | Trainer, Spieler, Eltern, Scout, Medizin (SCRUM-170) | gleich, eigene Ansicht `/ansicht` | ✅ |
| Passwort ändern | Dialog | Einstellungen | ✅ |
| Start/Dashboard | Kennzahlen, Formkurve, nächstes Event, Startelf, Schnellaktionen | `/start` (SCRUM-69, SCRUM-93) | ✅ |
| Kader | Liste, Suche, Positions-/Statusfilter, Sortierung, anlegen/bearbeiten/löschen, Einwilligung | `/kader` | ✅ |
| Events | Liste, Suche, Typfilter, anlegen/bearbeiten/löschen, Intensität, Trainingsschwerpunkt, Spieldauer, Ergebnis | `/events` | ✅ |
| Vergangene Events | eingeklappter Bereich „Vergangene Events“ | Monatsgruppen, Sortierung wählbar | ≈ |
| Abwesenheit automatisch vorbelegen | beim Anlegen/Ändern von Events | SCRUM-80 | ✅ |
| Bewerten | Matrix (Desktop), Stepper (Handy), private Trainer-Notizen | `/events/:id` (SCRUM-66) | ✅ |
| Spielerprofil | Kopf, Historie, Kompetenzprofil, Statistik, Verfügbarkeit, Belastung | `/profile/:id` | ✅ |
| Profil-Zusatzdaten | Förderpläne, Abwesenheiten, Messwerte inkl. BMI/Diagramm, Selbstreflexion | SCRUM-68 | ✅ |
| Profilbericht drucken/PDF | Druckfenster | Export-Seite | ✅ |
| Teamanalyse | Teamform, Kennzahlen, Geburtsquartale, Positionsabdeckung, Trainingsfokus | `/teamanalyse` | ✅ |
| Gegneranalyse | Gegner erfassen, Profile | `/gegneranalyse` | ✅ |
| Aufstellung (Board) | Formationen, Bank, Auswechseln, Ziehen mit Maus/Finger | Antippen statt Ziehen | ≈ |
| Aufstellung **pro Spiel**, „vom letzten Spiel übernehmen“, im Event sichtbar | SCRUM-29 (#159) | Aufstellung je Event (`meta/lineup`, `byEvent`) | ✅ SCRUM-122 |
| Zugänge | Einladungscodes, Trainer-Konto, Scout- und Medizin-Zugang, getrennte Listen, widerrufen | `/zugaenge` (SCRUM-73, SCRUM-92) | ✅ |
| Globale Suche | Strg/⌘+K, Spieler/Events/Gegner | `/suche` | ✅ |
| Export | JSON, PDF | `/export` | ✅ |
| **Backup einspielen** | JSON-Import mit Prüfung und Zusammenfassung (SCRUM-28, #158) | Export-Seite: Datei wählen, Prüfung, Zusammenfassung, Bestätigung; gegenseitig mit der Live-App einspielbar | ✅ SCRUM-123 |
| Datenschutz & lokale Daten | Aktivitätsverlauf, Daten auf diesem Gerät löschen (Aufbewahrungsdauer mit SCRUM-573 entfernt, sie hatte nie eine Wirkung) | Einstellungen | ✅ |
| Hell/Dunkel | Schalter | Einstellungen | ✅ |
| Sync-Status | „Cloud synchronisiert …“, offline, Fehler | gleiche Texte | ✅ |
| Barrierefreiheit Diagramme | Textzusammenfassung für Screenreader | vorhanden | ✅ |
| Vereinslogo im Kopf | Vereinslogo-Bild | Vereinslogo in Seitenleiste und Anmeldeseite (statt „TK“) | ✅ |
| Altdaten-Migration | Knopf „Daten migrieren“ (altes Ein-Dokument-Format → Sammlungen) | wird nicht übernommen (PO-Entscheid 15.10.) | ✂️ |
| PWA | Manifest, Service Worker, offline startbar | **neu mit diesem Ticket** (siehe 2.) | ✅ |
| Je Team ein Build | ein Ordner je Team (`outputs/<team>`) | `npm run build:teams` baut je Team (`mein-team`, `u15`, `u17`) nach `dist/team-<team>/` | ✅ SCRUM-124 |
| Datenformat alt ↔ neu | – | beide Versionen nutzen dieselben Sammlungen; U17 läuft seit 24.10. damit live | ✅ SCRUM-125 |
| Zu-/Absagen zu Terminen | Spieler/Eltern im Profil, Absage belegt „Fehlt“ vor (SCRUM-175) | fehlt noch | ❌ SCRUM-205 (in Arbeit) |

**Gestrichen (✂️, PO-Entscheid 15.10.2026):** Die Altdaten-Migration war ein Einmal-Werkzeug für den Wechsel
vom alten Ein-Dokument-Format auf Sammlungen. Alle Live-Teams sind längst umgestellt; Angular braucht
sie nicht. Die „≈“-Punkte halte ich für gleichwertig; wenn du einen davon genau wie bisher willst,
lege ich ein Ticket an.

## 2. PWA und Update-Verhalten

- Manifest je Team `teams/<team>/manifest.webmanifest` (SCRUM-124; Name, Farben, Symbole aus dem Vereinslogo, 192/512 px und
  „maskable“).
- Service Worker von Angular (`@angular/service-worker`, Konfiguration `ngsw-config.json`): App-Dateien
  werden beim ersten Besuch vorgeladen, die App startet danach auch ohne Netz. Daten kommen weiter
  aus Firestore (dessen eigener Offline-Speicher bleibt unberührt); der Service Worker fasst nur
  Dateien der eigenen Seite an.
- **Update-Verhalten:** Beim Öffnen und beim Zurückholen in den Vordergrund sucht die App nach einer
  neuen Version und lädt sie im Hintergrund. Ist sie fertig, erscheint unten „Neue Version verfügbar ·
  Neu laden“. Neu geladen wird erst auf Knopfdruck, damit niemand mitten in einer Eingabe Daten
  verliert. Nur wenn die alte Version nicht mehr ausgeliefert werden kann, lädt die App sofort neu.
- Hosting: `ngsw.json` und `ngsw-worker.js` fallen unter `Cache-Control: no-cache` (Regel `**` in
  `firebase.json`), werden also immer frisch geprüft. CSP: alles aus `'self'`, keine Änderung nötig.
- Beim späteren Umstieg eines Live-Teams ersetzt der Angular-Service-Worker den alten
  (`service-worker.js`, gleicher Bereich `/`) automatisch beim ersten Besuch.

## 3. Ablaufplan für den Umstieg (Entwurf – vor Umsetzung mit dem PO abstimmen)

**Voraussetzungen:** SCRUM-122, SCRUM-123, SCRUM-124, SCRUM-125 sind erledigt ✅. SCRUM-78 (U14-Testkonto)
erledigt ✅. Der vollständige Durchlauf als Trainer, Spieler und Scout ist nicht belegt. Offen: Zu-/Absagen
in Angular (SCRUM-205, in Arbeit).

**Empfehlung: Angular liest direkt die bisherigen Team-Daten** (z. B. `mein-team`), statt Daten zu
kopieren. Dann gibt es keinen Datenumzug und keinen Stichtag, an dem zwei Stände auseinanderlaufen.

1. **Ein Team zuerst** (Vorschlag: U17 oder U15, nicht das Haupt-Team). Angular-Build für dieses Team
   (SCRUM-124) erst auf einer **Vorschau-Adresse** gegen die echten Daten testen (nur lesen und eine
   Testnotiz), danach PO-Freigabe.
2. **Umschalten:** In `firebase.json` zeigt das Hosting-Target des Teams auf den Angular-Build statt
   auf `outputs/<team>`. Ein Merge, ein Deploy. Firestore-Regeln bleiben unverändert (schon heute je
   `teamId` gleich).
3. **Beobachten** (eine Woche): Trainer nutzt das Team normal; Fehler → Ticket mit Priorität High.
4. **Rückweg (Rollback):** `firebase.json`-Eintrag zurück auf `outputs/<team>` und deployen
   (oder in der Firebase-Konsole unter Hosting die vorherige Version „Zurücksetzen“, sofort wirksam).
   Weil beide Versionen dieselben Daten im selben Format nutzen (SCRUM-125), geht dabei nichts verloren.
5. **Restliche Teams** einzeln wie 1.–3.; zuletzt das Haupt-Team.
6. **Aufräumen** erst, wenn alle Teams vier Wochen stabil laufen: alte `outputs/*`-Kopien und
   Root-Referenzkopie entfernen, `CLAUDE.md` anpassen. Die Testinstanz `U14` bleibt bestehen oder
   wird nach PO-Entscheid gelöscht.

**Stand SCRUM-169 (23.10.2026):** U17 ist umgestellt – Hosting-Ziel `u17` liefert den Angular-Build
`dist/team-u17/browser` aus (Team-ID `U17`), PRs haben seit SCRUM-206 keine U17-Vorschau mehr. Rückweg und Hinweise:
`FIREBASE_SETUP.md` §11. Noch offen: eine Woche beobachten, Rollback einmal üben, danach U15 und
`mein-team` mit eigener Freigabe. Bekannte Lücke: Zu-/Absagen (SCRUM-175) gibt es in Angular noch nicht
(SCRUM-205).

**Stand 26.10.2026:** U17 läuft seit 24.10.2026 live auf Angular (SCRUM-169, PR #241). Das **Haupt-Team**
(`mein-team`) hat der PO am 26.10. als Nächstes freigegeben – vor der U15 (SCRUM-208, PR #244). Hosting-Ziel `main`
(Site `teamkompass-b8aac`) liefert den Angular-Build `dist/team-mein-team/browser` aus. Für `main` gibt es keine
PR-Vorschau (nie echte Daten, SCRUM-206/218); PRs sehen den Testteam-Build auf `teamkompass-u14` und die Alt-App der
U15 als Testteam-Kopie auf `teamkompass-u15`. Rückweg: `FIREBASE_SETUP.md` §11. Zu-/Absagen gibt es in Angular seit
SCRUM-205. Offen:
- U15: SCRUM-210, wartet auf Freigabe des PO.
- Rückweg einmal üben: SCRUM-209.

**Stand SCRUM-210 (27.10.2026, gilt ab dem Merge von SCRUM-210):** Die **U15** läuft auf Angular – Hosting-Ziel `u15`
(Site `teamkompass-u15`) liefert `dist/team-u15/browser` aus (Team-ID `U15`, dieselben Daten und Zugänge). Damit läuft
keine Alt-App (`outputs/*`) mehr live; die Ordner bleiben nur als Rückweg (`FIREBASE_SETUP.md` §11). Die Alt-App-Vorschau
(U15-Kopie mit Testteam) entfällt; einzige PR-Vorschau ist der Testteam-Build auf `teamkompass-u14`. Offen:
- Rückweg einmal üben: SCRUM-209.
- Alt-App abschalten und aufräumen (Schritt 6): SCRUM-211.

**Stand SCRUM-211 (27.10.2026, gilt ab dem Merge von SCRUM-211):** Schritt 6 ist erledigt (vorgezogen, PO-Freigabe
vom 27.10.2026, ohne die geplanten vier Wochen und ohne den Rückweg-Test SCRUM-209). Die Alt-App (`outputs/*`) und die
Root-Referenzkopie sind aus `main` gelöscht und nur noch im Archiv-Commit in der Git-Historie; `CLAUDE.md` beschreibt
nur noch Angular. Rückweg (früherer Angular-Stand oder Alt-App aus dem Archiv): `FIREBASE_SETUP.md` §11. Verweise auf
`outputs/…` weiter oben in diesem Dokument beschreiben den damaligen Stand.

**Entscheidungen des PO (15.10.2026):**
- Angular nutzt direkt die bisherigen Daten, keine Kopie. ✅
- Reihenfolge: **U17**, danach **U15**, zuletzt das **Haupt-Team** (`mein-team`).
- Das Haupt-Team wird danach zum **Dummy-/Entwicklungs-Team**: neue Ideen werden dort zuerst gebaut und erprobt;
  was sich bewährt, kommt auf die anderen Teams.
- Die Altdaten-Migration wird nicht übernommen. ✅
- Antippen statt Ziehen, Monatsgruppen bei vergangenen Events: in Ordnung. Das Vereinslogo muss statt „TK“ erscheinen
  (umgesetzt). ✅
- Vor dem Umschalten von U17 offen (damals): SCRUM-122, SCRUM-123 (inzwischen erledigt), SCRUM-78 (Testkonto, inzwischen erledigt)
  und ein Testlauf gegen die echten U17-Daten auf einer Vorschau-Adresse (U17 ist seit 24.10. umgestellt).
