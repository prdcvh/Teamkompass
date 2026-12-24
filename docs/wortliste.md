# Wortliste und Textregeln der App

Stand: SCRUM-339. Gilt für alle sichtbaren Texte unter `angular/src/app` (Seiten, Dialoge, Knöpfe, Meldungen,
Vorlesetexte) und für PDFs, sofern sie dieselben Dinge benennen. Feld- und Sammlungsnamen in der Datenbank, Event-Typen
und Namen im Code bleiben, wie sie sind. Rechtstexte und Einwilligungen (`docs/legal/`) haben ihren eigenen Wortlaut.

`tests/visible-texts.test.mjs` liest die Tabelle „Ein Wort je Sache“: Wörter aus der rechten Spalte, die in „…“ stehen,
dürfen in keinem sichtbaren Text mehr vorkommen. Begründete Ausnahmen stehen im Test.

## Regeln

1. **Kurzer Status + nächste Aktion, Details bei Bedarf.** Sichtbar ist, was man für die aktuelle Aufgabe braucht.
   Hintergrund, Rechenwege und Erläuterungen stehen hinter dem „?“ (`tk-info`) oder in einem Aufklappbereich
   (`tk-disclosure`). Über einer Liste steht höchstens ein Satz.
2. **Immer sichtbar bleiben:** Handlungsbedarf, Warnungen, fehlende Daten („keine Entwarnung“), Einschränkungen,
   Hinweise zu Gesundheit, Datenschutz und Einwilligung sowie wer etwas sehen kann. Kürzen ja, verstecken nein.
3. **Keine Technik-Wörter.** Ausnahme: dort, wo man das Wort zum Handeln braucht, etwa eine Dateiendung.
4. **Knöpfe sagen, was passiert:** „Spieler anlegen“, „Event löschen“. Kein Pluszeichen im Text.
   In Listenzeilen genügt „Löschen“ oder „Bearbeiten“; der Vorlesetext nennt dann den Eintrag („Löschen: Testspiel“).
5. **Fehlertexte sagen, was passiert ist und was man tun kann:** „Die Datei konnte nicht gelesen werden. Bitte wähle sie
   noch einmal.“
6. **Du-Form, kurze Sätze**, verständlich ab 12 Jahren.
7. **Nichts als gespeichert ausgeben, was es nicht ist.**
8. **Vereins- und Teamnamen kommen aus den Teamdaten** (`CurrentTeam`). Fehlen sie, steht ein neutrales Wort oder nichts.

## Ein Wort je Sache

| Sache | So heißt es | Nicht mehr verwenden |
| --- | --- | --- |
| Erste Seite nach dem Anmelden (Trainer) | Heute | „Dashboard“, „Startseite“ |
| Seite mit allen Terminen (Tab, Titel, Suche, Verweise) | Termine | – |
| Dunkle Darstellung | Dunkelmodus | „Darkmode“ |
| Neuen Eintrag anlegen (Spieler, Event, Serie, Gegner, Zugang …) | … anlegen | „Zugang erzeugen“, „Gegner erfassen“ |
| Etwas zu einem Spieler eintragen (Messung, Abwesenheit, Beobachtung, Feldtest) | … eintragen | – |
| Stand ist beim Team gespeichert | in der Kopfzeile nur ein Haken (vorgelesen: „Gespeichert“) | Uhrzeit („Stand 14:36 Uhr“), „Cloud“, „Cloud synchronisiert“, „synchronisiert“ |
| Speichern läuft | Speichert … (vorgelesen: „Wird gespeichert …“) | „Synchronisierung“ |
| Kein Netz | Offline (Kopfzeile), darunter: Offline – Änderungen werden erst gespeichert, wenn du wieder Netz hast | – |
| Speichern hat nicht geklappt | Nicht gespeichert (Kopfzeile), darunter: Nicht gespeichert – bitte erneut versuchen | – |
| Was das Gerät selbst aufhebt | Daten auf diesem Gerät | „Zwischenspeicher“, „Lokale Daten“, „Lokale Aufbewahrung“ |
| Einstellung für alle im Team | … des Teams, … für das Team | „Cloud, für das Team“ |
| Datei mit allen Teamdaten | Sicherung | „JSON“, „Datenexport“ |
| Termine fürs Handy | Kalenderdatei, In den Kalender übernehmen | „ICS“, „ICS-Datei“ |
| Spielplan als Tabelle | Tabelle (CSV) | „CSV-Datei“ |
| Eintrag, den es schon gibt | schon vorhanden | „Dublette“, „Dubletten“ |
| Notiz, die nur Trainer sehen | Interne Notiz | „Private Notiz“, „private Notizen“, „Trainer-Notizen“ |
| Plan mit Zielen für einen Spieler | Förderplan | „Entwicklungsplan“, „Entwicklungsplänen“ |
| Erste gültige Messung eines Spielers | Erste Messung | „Baseline“ |
| Frühere automatische Hinweise | Verlauf | „schlägt die Regel an“ |
| Einladung für Spieler und Eltern | Einladungscode, Zugang | „Token“, „Account“, „Login“ |
| Team und Verein | Name des Teams, Name des Vereins | „ID“, „Team-ID“, „Vereins-ID“, „1. FC Königstein“ |
| Wo die Daten liegen | – (nicht nennen) | „Firebase“, „Firestore“, „Backend“, „Server-Logs“, „Zugriffsregeln“ |
| Nur lesen dürfen | Nur ansehen | „Lesezugang“ |

## Bewusst verschieden

- **Events / Termine:** Der Bereich heißt für alle „Termine“ (Entscheidung des Product Owners, SCRUM-318). In den übrigen
  Trainertexten steht noch „Event“ („Event anlegen“); das stellt SCRUM-339 um.
- **Analyse / Teamanalyse:** Der Tab heißt kurz „Analyse“, die Seite und das Modul „Teamanalyse“.
- **Einstellungen / Einstellungen & Datenschutz:** im Menü kurz, als Seitentitel vollständig.
- **Belastungsprotokoll** ist der Name des PDFs, **Protokoll** bei Feldtests die Testvorschrift.
- **Check-in** ist die freiwillige Angabe von Spielern nach einem Termin.
