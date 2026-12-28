# TeamKompass (Angular)

TeamKompass (Jira-Epic SCRUM-40). Die einzige App im Repo: Bei jedem Merge nach `main` wird sie je Team gebaut
und auf alle vier Hosting-Ziele veröffentlicht (Tabelle unten), der Standard-Build (Testteam `teamId: U14`) auf
https://teamkompass-u14.web.app/. Die frühere Alt-App (`outputs/*`, Repo-Root) ist seit SCRUM-211 archiviert
(`FIREBASE_SETUP.md` §11).

## Befehle

```bash
npm start          # Entwicklungsserver auf http://localhost:4200/
npm run lint       # ESLint (ng lint)
npm run build      # Produktions-Build nach dist/
npm run build:teams # Builds je Live-Team (mein-team, U15, U17) nach dist/team-<team>/
npm test           # Unit-Tests (Vitest), einmalig: npm test -- --watch=false
```

Aus dem Repo-Root prüft `npm run verify` die Repo-Tests (`tests/*.test.mjs`) und Angular zusammen (Lint, Build, Tests).

Paritätsliste, PWA/Update-Verhalten und Ablauf des (abgeschlossenen) Umstiegs der Live-Teams: [CUTOVER.md](CUTOVER.md).
Der Service Worker ist nur im Produktions-Build aktiv (`npm start` läuft ohne).

## Builds je Team

Der Standard-Build (`npm run build`) ist das Testteam `U14` und ist das, was nach
`teamkompass-u14` deployt wird. Für den Umstieg der Live-Teams (SCRUM-76) gibt es je Team eine
Build-Konfiguration, die nur Team-ID/-Name (`src/environments/environment.<team>.ts`) und das
App-Manifest (`teams/<team>/manifest.webmanifest`) austauscht:

| Konfiguration | Team-ID     | heute live in            | Ausgabe              |
| ------------- | ----------- | ------------------------ | -------------------- |
| (Standard)    | `U14`       | – (Test, teamkompass-u14) | `dist/teamkompass-angular/` |
| `mein-team`   | `mein-team` | Ziel `main`, teamkompass-b8aac (seit SCRUM-208) | `dist/team-mein-team/` |
| `u15`         | `U15`       | Ziel `u15`, teamkompass-u15 (seit SCRUM-210) | `dist/team-u15/`     |
| `u17`         | `U17`       | Ziel `u17`, teamkompass-u17 (seit SCRUM-169) | `dist/team-u17/`     |
| `u19`         | `U19`       | Ziel `u19`, teamkompass-u19 (seit SCRUM-503) | `dist/team-u19/`     |

Bauen: `ng build -c production,u17`. Diese Builds sprechen **echte Teamdaten** an; es gibt
bewusst keine `ng serve`-Konfiguration dafür. Das Hosting-Ziel `u17` zeigt seit SCRUM-169 auf
`dist/team-u17/browser`, das Hosting-Ziel `main` (Haupt-Team) seit SCRUM-208 auf `dist/team-mein-team/browser`
und das Hosting-Ziel `u15` seit SCRUM-210 auf `dist/team-u15/browser` (Rückweg: `FIREBASE_SETUP.md` §11).
Ein neues Team braucht eine Zeile mehr in `angular.json`, `environment.<team>.ts`,
`teams/<team>/manifest.webmanifest` und `build:teams`, dazu Hosting-Ziel und Deploy-Schritt
(`FIREBASE_SETUP.md` §6).

## Code-Struktur: eine Datei = ein Thema

- **Eine Datei hat genau ein fachliches Thema** (z. B. Kader, Events, Aufstellung, Gegner,
  Bewertungen, Abwesenheiten). Wer ein Thema sucht, findet es an einer Stelle; wer eine Datei
  öffnet, muss nicht an fremden Themen vorbeilesen.
- **Höchstens 300 Zeilen pro `.ts`-Datei** (ohne Leer- und Kommentarzeilen). ESLint (`max-lines`)
  bricht bei größeren Dateien mit einem Fehler ab. Wird eine Datei zu groß, nach Fachthema teilen —
  nicht nach „Teil 1/Teil 2“. Für CSS, HTML und Tests gilt dieselbe Grenze als Richtwert.
- **Tests liegen neben dem Code**: `foo.ts` → `foo.spec.ts` im selben Ordner. Für Testdateien gilt
  dieselbe Grenze; große Spezifikationen werden mit ihrem Code mit aufgeteilt.
- **Reine Logik und Angular-Dienste getrennt**: reine Funktionen (`player.ts`, `lineup.ts`, …) ohne
  Angular/Firebase, Dienste (`*.service.ts`) für Zustand und Speichern.

Struktur unter `src/app/`:

```
core/            fachliche Logik und Dienste, nur Fachordner (keine losen Dateien):
  access/        Zugänge (Einladungscodes, Trainer-/Scout-Konten)
  analysis/      Teamanalyse und Belastungsindikator
  auth/          Anmeldung, Sitzung, Rollen, Konto, Route-Guards
  device/        Geräte-Einstellungen, lokale Daten, Design
  events/        Events (Modell + Dienst)
  export/        Export und Datei-Ausgabe
  firebase/      Datenbankzugriff, eine Zugriffsklasse je Thema (+ types.ts)
  motion/        Feder für Bewegungen (reine Rechnung)
  lineup/        Spielfeld/Formationen, automatische Aufstellung, Startelf
  modules/       optionale App-Module: persönliche Auswahl je Trainer und Team (Seite „Anpassung“)
  opponents/     Gegnerprofile
  player/        Spieler-Modell, Kaderliste, Kader-Dienst
  profile/       Spielerprofil und Profilbericht
  ratings/       Bewertungen
  records/       Förderpläne, Abwesenheiten, Verfügbarkeit, Messwerte
  shared/        allgemeine Hilfen (Datum)
  shell/         App-Rahmen: Navigation, Layout, Sync-Status, globale Suche
  team/          Team-Kennzahlen
  testing/       Test-Attrappen, je Zugriffsklasse eine (fake-*.api.ts);
                 FakeFirebase + provideFakeFirebase bündeln sie für TestBed
                 (Ordner `testing/` gehören nicht zum App-Build, siehe tsconfig.app.json)
pages/<seite>/   eine Komponente je Seite (Template, Styles, Test daneben); große Seiten haben
                 mehrere Stylesheets (`styleUrls`, Reihenfolge = Kaskade) und mehrere Specs
shell/           Rahmen: Seitenleiste, Tab-Leiste
ui/              wiederverwendbare Basis-Bausteine (Button, Karte, Dialog, …)
```

Ein Dienst injiziert nur die Zugriffsklassen, die er braucht (z. B. `SquadService` nur `PlayersApi`).
Neue Dateien kommen in den passenden Fachordner; passt keiner, einen neuen anlegen statt sie lose
in `core/` abzulegen.

**Achtung beim Aufteilen von Stylesheets:** Angular benennt `@keyframes` je Stylesheet um. Eine
`animation`, die eine Keyframe-Animation aus einer anderen Datei nutzt, läuft dann ins Leere. Name und
Zuweisung gehören in dieselbe Datei (siehe `pages/login/login-motion.css`).

## Firebase-SDK: gebündelt, kein CDN (SCRUM-118, SCRUM-120)

Das Firebase-SDK kommt ausschließlich über npm (`firebase` in `package.json`) und wird vom Build in die
eigenen JS-Dateien gebündelt. Die App lädt **kein** Skript von `gstatic.com` oder einem anderen fremden Host;
die Content-Security-Policy in `firebase.json` hat deshalb für alle Hosting-Ziele `script-src 'self'`
(`connect-src` für Firestore/Auth bleibt unverändert). Die Anmeldung nutzt nur E-Mail/Passwort und den
Code-Login (kein Popup/Redirect, kein reCAPTCHA); die entsprechenden Fremd-URLs (`apis.google.com`,
`www.google.com/recaptcha`) stehen nur als ungenutzter Code im SDK. Einzige geplante Ausnahme ist App Check
(SCRUM-181, aktuell aus): beim Einschalten muss `script-src` bewusst erweitert werden (`FIREBASE_SETUP.md`).

**Neue SDK-Version einspielen:** in `angular/` `npm install firebase@<version>` (bzw. `npm update firebase`),
danach im Repo-Root `npm run verify` und PR wie gewohnt; die Dateien liegen nicht im Repo, es gibt nichts
von Hand zu kopieren und keine Versionsnummer in einer CDN-URL. Ein Test in `tests/project.test.mjs` stellt sicher,
dass `script-src` überall nur `'self'` ist und kein `gstatic`-Import im Angular-Code steht.

## Cross-Origin-Resource-Policy (SCRUM-409)

`firebase.json` setzt für alle Hosting-Ziele (`u14`, `main`, `u15`, `u17`) auf jede Antwort (Quelle `**`)
`Cross-Origin-Resource-Policy: same-origin`, als Defense-in-Depth: Fremde Seiten können Seiten, Skripte, Bilder
und das Manifest der App nicht per `<img>`/`<script>`/`fetch(no-cors)` einbetten. Bewusst `same-origin` und nicht
`same-site`, weil nichts von dieser Origin absichtlich fremd geladen wird: Manifest, Icons und Skripte kommen von
derselben Origin, die Anmeldung läuft über E-Mail/Passwort per `fetch` (kein Popup/iframe) gegen
`identitytoolkit.googleapis.com`, und der Auth-Handler liegt auf `teamkompass-b8aac.firebaseapp.com`, also
nicht auf diesen Hosting-Seiten. CORP betrifft nur Browser-Einbettungen, keine Link-Vorschau-Crawler und kein
Teilen per Link. Ein Test in `tests/project.test.mjs` schlägt fehl, wenn bei einem Ziel der Header fehlt oder
ein anderer Wert steht. Sollte später etwas bewusst fremd eingebettet werden müssen (z. B. Icons für ein
anderes Team-Subdomain-Setup), wäre `same-site` die nächste Stufe; nie `cross-origin`.

## Abhängigkeiten und `npm audit` (SCRUM-56)

Stand 2026-10-06: `piscina` (kritisch, Build-Tooling über `@angular/build`) und `http-cache-semantics`
sind per `npm audit fix` auf gepatchte Versionen im Lockfile angehoben (keine Major-Wechsel). Ein
Test in `tests/project.test.mjs` verhindert, dass `piscina` im Lockfile wieder auf eine betroffene
Version (5.0.0 bis 5.3.1) zurückfällt.

**Akzeptierte Ausnahme: `@grpc/grpc-js` (4 hohe Meldungen, Pfad `firebase` → `@firebase/firestore`).**
- Beide Advisories (GHSA-m9gg-hp2v-232j, GHSA-f596-whhp-79r4) betreffen den gRPC-**Server**
  (`getAuthContext`, Fehlertexte von Server-Handlern). TeamKompass betreibt keinen gRPC-Server.
- Im Produktions-Bundle ist `@grpc/grpc-js` nicht enthalten (Browser-Build von Firestore nutzt
  WebChannel/Fetch); im gebauten Bundle kommt nur der Optionsname `grpcFlowControlWindow` vor.
- Die Abhängigkeit ist in der aktuellen Firebase-Version (12.19.0) per `~1.9.0` festgenagelt; der von
  npm vorgeschlagene Fix (`firebase@9.14.0`) wäre ein Major-Downgrade und wird bewusst nicht angewendet.
- Neu bewerten, sobald eine neue Firebase-Version `@grpc/grpc-js` ≥ 1.13.6 erlaubt.

## Component-Style-Budget

`anyComponentStyle` warnt ab 7 kB (Fehler ab 8 kB). Die Grenze wurde in SCRUM-82/SCRUM-85
bewusst von 4 kB auf 6 kB und in SCRUM-231 auf 7 kB angehoben (Live-Modus, ~6,5 kB nach dem
Aufräumen doppelter Regeln: Schrittweite, Spielerkarten, Speicherhinweis, Rückmeldeleiste und
Zusammenfassung teilen sich eine Datei, weiteres Kürzen ginge nur auf Kosten der Lesbarkeit).
Grund für die 6 kB: Login (~5,4 kB) und Profil (~4,4 kB) sind
Seiten mit vielen Zuständen und Mobil-/Desktop-Varianten; das CSS ließ sich ohne Risiko
für das Erscheinungsbild nicht ohne Weiteres kürzen. Wächst eine Komponente über 7 kB,
zuerst gemeinsame Regeln in Tokens/Basis-Komponenten verschieben, bevor das Budget erneut steigt.

## Styles: global statt in der Komponente (SCRUM-236)

**Stand (SCRUM-462, Teil 5): erledigt.** `firebase.json` setzt für alle Targets `style-src 'self'` – ohne
`'unsafe-inline'`. Die Regel unten gilt weiter: Wer eine Komponente mit `styleUrl`/`styles` oder ein
`style="…"`-Attribut einführt, bricht die App unter dieser CSP (ungestaltet); `tests/component-styles.test.mjs`,
`tests/project.test.mjs` und der CSP-Test in `tests/responsive.test.mjs` fangen das ab. Gestaltung zur Laufzeit
geht nur per CSSOM (`[style.x]`-Bindung, `element.style.x`, konstruierte Stylesheets).

Ziel war: Die CSP soll ohne `style-src 'unsafe-inline'` auskommen. Angular legt Komponenten-Styles
(`styleUrl`/`styleUrls`/`styles`) zur Laufzeit als `<style>`-Elemente in `<head>` – die bräuchten
`'unsafe-inline'`. Deshalb ziehen alle Komponenten-Styles in globale Stylesheets um, die als Datei
(`'self'`) geladen werden. Teil 1 (SCRUM-458): Shell (`shell/`) und Bausteine (`ui/`); Teil 2–4 die
Seiten; Teil 5 (SCRUM-462) hat die CSP umgestellt. Neue Komponenten bekommen **keine** eigenen Styles mehr.

**Ablage und Einbindung**

- Die CSS-Datei bleibt neben ihrer Komponente (`ui/card/card.css`), wird aber nicht mehr von der
  Komponente geladen, sondern per `@import` aus einer **Bereichsdatei** `src/styles/<bereich>.css`
  (`ui.css`, `shell.css`, später je Seitenbereich eine).
- Die Bereichsdateien stehen in `angular.json` → `build.options.styles`. Die Team-Builds
  (`mein-team`, `u15`, `u17`) überschreiben `styles` nicht und bekommen sie dadurch automatisch;
  alles landet in einer Datei `styles-*.css`.
- Reihenfolge in `styles`: `src/styles.css` (Grundstil) zuerst, dann Bausteine (`ui`), dann
  Bereiche, die Bausteine enthalten (`shell`, Seiten). Bei gleicher Spezifität gewinnt die spätere
  Datei – so können Seiten Bausteine anpassen.
- Grundstil (`tokens.css`, `base.css`) liegt in der Kaskaden-Ebene `@layer base`. Ebenenlose Regeln
  (alle Komponenten-Styles) gewinnen damit immer gegen ihn – wie früher, als Angular an jede
  Komponenten-Regel ein Attribut hängte.

**Umzugsregel**

1. `:host` → Element der Komponente (`tk-card`); `:host(.x)` / `:host([a])` → `tk-card.x` /
   `tk-card[a]`. Ist der Selektor kein Element (z. B. `button[tkButton]`), eine feste Host-Klasse
   nehmen (`.tk-button`).
2. Jede andere Regel bekommt das Element davor: `ul a` → `tk-sidebar ul a`. Nichts darf ohne
   dieses Präfix global wirken (prüft der Wächtertest).
3. Was die Emulated-Encapsulation abgeschirmt hat, ist jetzt offen:
   - **Durchgereichte Inhalte** (`<ng-content>`, `<router-outlet>`): `tk-dialog header` träfe auch
     einen `<header>` im Dialog-Inhalt. Dort mit Kindkombinator entlang des Templates eingrenzen:
     `tk-dialog > dialog > .panel > header`.
   - **Kind-Komponenten**: `tk-sidebar a` trifft auch Links *in* Kind-Komponenten. Prüfen,
     ob die Kinder passende Elemente/Klassen haben; sonst `>` nutzen.
   - Wo `>` nicht reicht (Seiten mit vielen Kind-Komponenten, SCRUM-460): das Innere der Kinder
     ohne Spezifitätsänderung ausnehmen, z. B.
     `app-events .muted:not(:where(tk-event-dialog *, tk-weather *))`; bei Bausteinen mit
     `<ng-content>` nur deren eigene Elemente (`tk-dialog > dialog > .panel > header > h2`).
     Interne Kopfzeile von `tk-dialog` dabei als `tk-dialog > dialog > .panel > header` nennen (der
     Dialog-Inhalt gehört der Seite). Beispiel Spielerprofil (SCRUM-459):
     `app-profile .muted:not(:where(tk-status, tk-consent-panel, …) *)`.
4. **Spezifität**: Angular hing an *jeden* Teil eines Selektors ein Attribut, global kommt das
   Element nur einmal davor. Regeln mit mehreren Teilen verlieren dadurch mehr Gewicht als Regeln
   mit einem; innerhalb einer Datei kann eine andere Regel gewinnen. Beispiel Seitenleiste:
   `ul a` war stärker als `.danger`, global wäre es umgekehrt. Das Werkzeug meldet solche Paare.
5. **Seiten, die Bausteine anpassen** (z. B. `.danger { color: … }` auf einem `tkButton`): Die
   Variante des Knopfs (`:is(button, a).tk-button[data-variant=…]`) ist absichtlich eine Stufe
   stärker als eine einzelne Klasse der Seite (so war es bisher meist, weil der Knopf-Style
   später im `<head>` stand). Soll die Seite gewinnen, `.tk-button.danger` schreiben.
   Wer bisher gewann, hing davon ab, ob das `<style>` des Knopfs vor oder nach dem der Seite in `<head>`
   eingefügt wurde – je Komponente fest, aber nicht am CSS ablesbar (Beispiel: „Pause löschen“ war rot,
   „Serie löschen“ grau, obwohl beide Dialoge `.delete { color: var(--tk-red); }` haben). Deshalb jede
   Seitenregel auf einem Baustein (`.danger`, `.delete`, `.remove`, `.open` …) im Vorher-Bild prüfen
   und nur dort `.tk-button.` davor schreiben, wo die Seite bisher gewann (SCRUM-458: Pause-, Spieler-,
   Gegner-, Lernpfad-, Rätsel-Dialog, Feldtests, Beschwerden-Zusatz, Belastungsprotokoll).
6. `::ng-deep` entfällt (global ist alles „deep“), `:host-context(X)` → `tk-x:is(X *)` (Vorfahr X, z. B.
   `[data-theme]` an `<html>`; das Element muss vorn stehen, sonst schlägt der Wächtertest an – so schreibt es auch das
   Werkzeug, SCRUM-461. Trägt der Host selbst X, von Hand ergänzen).
   `@keyframes` bekommen ein Präfix (`tk-x--name`), weil Namen jetzt global sind.
   Media-/Container-Queries und dunkles Design (`[data-theme]`, `prefers-color-scheme`) bleiben
   wie sie sind, nur mit dem Element davor.
   Hat eine Komponente `styleUrl(s)` **und** `styles`, hängte Angular die Inline-`styles` hinten an: deren Datei im
   Bereich nach der `styleUrl`-Datei importieren (SCRUM-461, Einstellungen).
7. `styleUrl`/`styleUrls`/`styles` in der Komponente entfernen, die Komponente aus der Liste
   `NOT_YET_MOVED` in `tests/component-styles.test.mjs` streichen; leere CSS-Dateien löschen.
   `anyComponentStyle` (siehe oben) gilt für umgezogene Dateien nicht mehr.
8. **Geteilte Dateien** (eine CSS-Datei in mehreren `styleUrls`): gehen nur gemeinsam um, das Werkzeug setzt
   `:is(tk-a, tk-b)` davor. Eine geteilte Datei ohne gleichnamige Komponente gehört den Komponenten ihres
   Ordners (Wächtertest). Teilt sie sich eine Komponente aus einem *noch nicht* umgezogenen Bereich, bekommt
   der umziehende Bereich eine eigene Kopie und der andere behält die alte Fassung, bis er umzieht
   (SCRUM-459: `profile-chart.css` aus `ui/chart/chart.css`, `profile/self-report.css` aus
   `member-view/self-report.css`; die Spieleransicht nutzt `member-view-profile*.css` statt der Profil-Dateien).
   SCRUM-461 (Teil 4): Spieleransicht und Teamanalyse haben ebenfalls je eine Kopie des Diagramm-Stils
   (`member-view-chart.css`, `team-analysis-chart.css`); `ui/chart/chart.css` gibt es nicht mehr. Die Kopien bleiben
   getrennt: Jede steht in ihrem Bereich an der Stelle der früheren `styleUrls`-Reihenfolge, und die Seitenregeln
   sind je Seite auf deren eigene Kind-Bausteine begrenzt – eine gemeinsame Datei würde beides verschieben.
   Neue Diagramme nutzen den Stil ihrer Seite.
9. **Reihenfolge im Bereich**: Die `@import`-Reihenfolge in `src/styles/<bereich>.css` ersetzt die Reihenfolge
   der `styleUrls` (spätere Datei gewinnt bei gleicher Spezifität). Seite zuerst, dann geteilte Dateien in
   ihrer bisherigen `styleUrls`-Reihenfolge, dann die Bausteine der Seite.

**Werkzeuge (Repo-Root)**

```bash
# Umziehen: schreibt CSS um, entfernt styleUrl, trägt den Bereich ein, meldet Prüfstellen
node scripts/style-move.mjs <bereich> angular/src/app/pages/<ordner> [--dry]

# Vorher/Nachher-Bildvergleich (Build -c e2e mit Beispieldaten, Handy 390 px und Desktop 1280 px,
# hell und dunkel, dazu Dialoge). Bilder unter angular/dist/style-snapshots/
# (nicht committen). Vorher-Aufnahme auf dem Stand vor dem Umzug machen (oder mit --dist einen
# kopierten alten e2e-Build fotografieren).
node scripts/style-snapshots.mjs shoot vorher
node scripts/style-snapshots.mjs shoot nachher
node scripts/style-snapshots.mjs compare vorher nachher
```

`compare` meldet je abweichendem Bild die Pixelzahl, legt Unterschiedsbilder ab und nennt aus der
mitgespeicherten Elementliste die vermutliche Ursache (Element mit anderer Größe oder anderen
Stilwerten, auch in geschlossenen Dialogen). Einzelne Pixel an Kanten von Auswahlfeldern oder
hinter dem Dialog-Hintergrund sind Zeichenrauschen (kommt auch zwischen zwei Vorher-Läufen vor);
`--tolerance 8` blendet dieses Kantenrauschen (Farbabstand je Kanal bis 8) aus. Hinweis: Während der
ganzseitigen Aufnahme meldet Chromium auf der Handy-Breite `pointer: fine`, die Touch-Regeln
(`@media (pointer: coarse)`) erscheinen in den Bildern also nicht – die Handy-Bilder entsprechen einem
schmalen Fenster mit Maus.

## Dialog und Blatt von unten (SCRUM-316)

`<tk-dialog [open] title (closed)>` ist am Desktop ein Fenster, am Handy ein Blatt vom unteren Rand (Umschaltung nur in
`ui/dialog/dialog.css`, `--tk-dialog-sheet`). `open` gehört dem Aufrufer; der Dialog meldet nur `closed`.

- **Schließt die Person** (Wegziehen, ×, Esc, Tipp daneben), fährt das Blatt erst hinaus und meldet dann `closed`; bis dahin
  lässt es sich wieder greifen. Bleibt `open` stehen, federt es zurück. **Schließt der Aufrufer** (Speichern, Abbrechen), ist
  der Dialog sofort zu; hinaus fährt nur eine Kopie (`dialog-ghost.ts`).
- **Klick daneben** schließt nur, wenn die Maustaste neben dem Fenster gedrückt und losgelassen wird (SCRUM-529).
- **Höhe:** halb für kurze Inhalte, hoch für `<form>` direkt im Dialog und für alles, was nicht in die halbe Höhe passt.
- **Aktionsleiste:** `menu`, `.actions` oder `.confirm-actions` als letztes Element im Dialog bzw. Formular bleibt unten
  stehen. Am Handy scrollt nur das Blatt; Formulare brauchen dort kein eigenes `overflow`.
- **Ungespeicherte Eingaben** erkennt `unsaved-changes.ts` selbst (Vergleich mit dem Stand vor der ersten Berührung). Schalter
  außerhalb eines Formulars und Suchfelder zählen nicht. Nachgefragt wird nur beim Wegziehen.
- **Rechenregeln** (Schwung, Gummiband) in `sheet-physics.ts`, Feder in `core/motion/spring.ts`; das Zusammenspiel prüft
  `tests/sheet-checks.mjs` im echten Browser.

## Design-Grundwerte (SCRUM-313)

Alle Werte stehen in `src/styles/tokens.css`, sichtbar unter `/styleguide`. `tests/design-tokens.test.mjs` prüft die
CSS-Dateien, `tests/responsive.test.mjs` misst die fertigen Seiten.

- **Schrift:** sechs Stufen `--tk-text-xs` bis `--tk-text-title` in rem, nichts unter 12 px. Schriftfamilie nur in
  `--tk-font`. **Abstände:** nur `--tk-space-1` bis `-6` (4/8/12/16/24/32); den Seitenrand `--tk-gutter` setzt allein die
  Shell (`main`), Seiten bekommen keinen eigenen.
- **App-Rahmen (SCRUM-317):** Jede Seite beginnt mit `<tk-page-head heading="…">` (`ui/page-head`, dort steht, was wohin
  gehört) – kein eigener Kopf, keine eigene Speicher-Zeile. Unterseiten geben mit `parent` die übergeordnete Seite an; ein
  neuer Pfad braucht einen Namen in `pageLabel` (`core/shell/navigation.ts`) und eine Zeile in `tests/app-frame-lib.mjs`.
  In der Leiste stehen höchstens zwei Aktionen; Text und Zeichen darin brauchen auch über durchlaufendem Inhalt 4,5:1
  bzw. 3:1 (`tests/app-frame-lib.mjs` rechnet mit Schwarz, Weiß und reinen Farben darunter). Der Speicherstand kommt nur
  aus `<tk-sync-status>` (`ui/sync-status`; `wide` zeigt den ganzen Satz). Der runde „+“-Knopf steht als letztes in der
  Seite in `<tk-fab>` (`ui/fab`). Festes am unteren Rand richtet sich nach `--tk-dock` (`shell.css`), sichere Ränder
  kommen aus `--tk-safe-*`, Höhen aus `100dvh` statt `100vh`.
- **Menüs (SCRUM-318):** Namen, Gruppen und Reihenfolge stehen einmal in `core/shell/navigation.ts`; `AppMenu`
  (`core/shell/app-menu.service.ts`) blendet Module und „Verein“ aus und weiß, welcher Eintrag offen ist. Tab-Leiste, Seite
  „Mehr“ (`/mehr`), Seitenleiste und Suche lesen nur daraus. Hauptbereiche setzen am Seitenkopf `search` (Lupe am Handy).
- **Spieler und Eltern (SCRUM-328):** dieselbe Leiste mit `MEMBER_TABS` (Heute, Termine, Wissen, Rangliste, Ich), Adressen
  `/ansicht` und `/ansicht/<tab>`. Alle Tabs gehören zu einer Komponente (`pages/member-view`): Ein Tab entsteht beim ersten
  Öffnen und wird danach nur ausgeblendet, damit Eingaben stehen bleiben. Jeder Inhalt steht in genau einem Tab (Ausnahme:
  der nächste Termin auch als große Karte unter „Heute“, dort sonst nur, was gerade zu tun ist, SCRUM-558), kein Tab ist länger als 2,5 Bildschirme (`tests/member-tab-checks.mjs`). Was wer
  sieht, hält `member-contents.spec.ts` gegen `testing/contents-before.json` fest: Neues dort bewusst eintragen. Medizin
  und Scouts haben weiter eine Seite ohne Leiste.
- **Flächen:** Hintergrund, Karte (`--tk-shadow-card`), schwebend (`--tk-shadow-float`). Keine Karte in einer Karte:
  Abschnitte mit Trennlinie `--tk-line`. Ränder von Feldern und Knöpfen: `--tk-line-strong` (3:1).
- **Farben:** Neue Text-/Flächenpaare in `pages/styleguide/contrast.ts` eintragen; der Test rechnet hell und dunkel nach.
- **Breakpoints in em** (`45em` = 720 px), Container-Abfragen in rem: Mit größerer Geräteschrift kommt das schmale Layout
  früher. In TypeScript `maxWidth(px)` aus `core/shell/layout.service.ts`.
- **Große Schrift:** `core/device/text-size.service.ts` setzt `data-large-text` am `<html>`, wenn kaum noch Text
  nebeneinander passt; die Regeln dazu stehen gesammelt in `src/styles/large-text.css`.
- **Diagramme:** `<svg appChartLabels>` hält Beschriftungen bei mindestens 12 px und blendet Datumsangaben aus, die sich
  sonst überdecken.

## Bausteine (SCRUM-314)

Unter `src/app/ui/`, alle Zustände unter `/styleguide`. Erst hier nachsehen, bevor eine Seite eigene Zeilen, Filter oder
Schalter baut; die Nutzung steht als Beispiel über jeder Klasse.

| Wofür | Baustein |
|---|---|
| Knopf | `tkButton` mit `variant` `primary`, `neutral`, `ghost` (dezent) oder `danger` (löscht/entzieht), `size="icon"` (mit `aria-label`), `[loading]`, `truncate` |
| Zeile, ganz antippbar | `tkRow` auf `a`, `button`, `label` (Zeile mit Schalter) oder `div` (nur Anzeige) |
| Zeilen in einer Fläche | `<tk-list-group heading="…">`, in Karte oder Dialog `flat` |
| Eine von 2–5 Möglichkeiten | `<tk-segmented>`; wechselt er ganze Bereiche, `panel` setzen (dann Reiter) |
| Mehrere Filter an/aus | `<tk-filter-chips>` |
| An/aus, gilt sofort | `<input tkSwitch>` |
| Eingabe mit Hilfetext und Fehler | `<tk-field>` mit `tkInput` oder `<tk-segmented>` |
| Leere Liste oder Seite | `<tk-empty icon="…">`; ohne `icon` die kleine Zeile |
| „Gespeichert“, „Gelöscht – Rückgängig“ | `ToastService.show()`, erst nachdem ein Dialog zu ist |
| Seltene Aktionen | `<tk-menu>` neben der Zeile |
| Abzeichen, Status, Fortschritt | `<tk-chip>`, `<tk-status>` (`pill` = farbiges Schild), `<tk-progress>` |
| Foto-Karte oben auf der Seite (nächster Termin, Kader, Profil) | `<tk-hero>` mit `tkHeroAction` für die eine Hauptaktion und `tkHeroAside` für das Kürzel |
| Kompakte Kennzahlen | `<tk-stat>` in `<tk-stat-group>` |
| Verteilung auf Statusgruppen | `<tk-status-bar>`; Rückmeldung, Anwesenheit und Fitness nie in einem Balken mischen |
| Platzhalter beim Laden | `<tk-skeleton>`; `tk-hero` und `tk-stat` haben `loading` und `error` schon eingebaut |

„Gedrückt“ und „Mit Fokus“ im CSS als `:is([data-pressed], [data-show='pressed'])` und `:is(:focus-visible, [data-show='focus'])`
schreiben: `data-show` setzt nur der Styleguide (`sgShow`). `tests/ui-checks.mjs` prüft im Browser Tippflächen (44 × 44 px),
Tastatur, Rollen und Namen. Der Test für den CSS-Bezug trennt an jedem Komma: Selektorlisten ausschreiben, statt sie in
`:is()` mit Komma an den Baustein zu hängen, wenn ein Teil nicht mit dem Baustein beginnt.

## Bewegung und Rückmeldung (SCRUM-315)

- **Gedrückt:** `core/device/press-feedback.service.ts` setzt `data-pressed` beim Aufsetzen des Fingers und nimmt es beim
  Wegziehen, Scrollen oder Loslassen weg. Kein `:active` schreiben. Alles Bedienbare wird automatisch dunkler
  (`styles/motion.css`); nur Bausteine mit eigenem gedrücktem Zustand stehen dort in der Ausnahme.
- **Seitenwechsel:** `core/motion/page-move.ts` bestimmt die Richtung (tiefer, zurück, Tab), `page-transitions.service.ts`
  hängt sie als `data-page-move` an `<html>`, `styles/motion.css` zeichnet. Ein Tipp beendet den Wechsel und zählt sofort.
  Bei der Zurück-Wischgeste des iPhones startet die App keinen eigenen.
- **Feste Werte:** Feder in `core/motion/spring.ts`, als CSS in `tokens.css` (`--tk-spring`, `--tk-page-time`,
  `--tk-fade-time`); `tests/design-tokens.test.mjs` vergleicht beide.
- **Vibration:** `core/device/haptics.service.ts`. „Gespeichert“ kommt nicht aus Dialog oder Kurzmeldung, sondern aus
  `SyncService.clearError()`, also erst nach der Bestätigung der Datenbank und nur nach einem abgeschickten Formular. Wer
  `clearError()` ohne Schreibvorgang aufruft, übergibt `false`.
- **Prüfungen im Browser:** `tests/motion-checks.mjs`.

## Wetter, Kleidung, Erinnerung

Architektur, Blaze-/Budget-Hinweis, geplantes Function-Deployment und die Schwellenwerte der Kleidungsempfehlung:
[`docs/wetter-kleidung-erinnerung.md`](../docs/wetter-kleidung-erinnerung.md).

## Node-Versionen und Browser-Speicher in Tests (SCRUM-420)

`package.json` (`engines`) erlaubt Node `^22.22.3 || ^24.15.0 || >=26.0.0`; die
CI nutzt Node 22. Geprüft (`ng test --watch=false`, alle Tests): Node 22 (CI-Laufzeit)
und Node 26.15.1 (lokal z. B. mit `npx -y node@26`, dessen `node` vorn in den
`PATH` legen). Beide bestehen vollständig.

Ursache des früheren Fehlers unter Node 26: Node bringt ein eigenes globales
`localStorage`/`sessionStorage` mit; ohne `--localstorage-file` ist es ein Getter,
der `undefined` liefert. Vitests jsdom-Umgebung übernimmt Fenster-Eigenschaften
nur, wenn es global noch keine gleichnamige gibt – das kaputte Node-Objekt
blieb stehen (`clear`/`setItem`/`removeItem` → „Cannot read properties of
undefined“). Fix: `src/testing/test-setup.ts` (als `setupFiles` in
`angular.json`) legt beide Namen vor jeder Testdatei ausdrücklich auf die
jsdom-Instanzen (rein im Arbeitsspeicher, je Testdatei neu, keine echten
Daten). Test dazu: `src/testing/web-storage-setup.spec.ts`.

## Tests in langsamer Umgebung (SCRUM-384)

`ng test` nutzt `vitest-base.config.mts` (`runnerConfig` in `angular.json`) und
setzt `testTimeout`/`hookTimeout` auf 30 s statt der Vitest-Vorgabe von 5 s.

Ursache der früher wechselnden `Test timed out in 5000ms`: nicht die Testlogik
und keine Produktregression, sondern eine stark gedrosselte Umgebung (CPU
geteilt/überbucht). Unbelastet auf 4 Kernen braucht die Suite ~23 s, der
langsamste Test ~0,6 s (Profil, kalter Start der ersten Komponente) – das
5-s-Limit hatte nur ~8x Luft. Bei ~17x Verlangsamung (1 Kern, 10 konkurrierende
Prozesse) riss genau dieser Test das Limit; welche Tests betroffen sind, hängt
davon ab, welche gerade auf einen überlasteten Worker fallen. Das Limit ist nur
die Obergrenze gegen echte Hänger (Endlos-Promise), keine Leistungsaussage.
Neue Specs sollen weiterhin unter 1 s bleiben.
