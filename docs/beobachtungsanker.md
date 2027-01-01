# Beobachtungen mit Verhaltensankern (SCRUM-268)

**Ankerversion anker-1** · Stand 24.11.2026 · Code: `angular/src/app/core/observations/` (`ANCHOR_VERSION`).

Ziel: Trainereinschätzungen zu psychologischen und sozialen Fähigkeiten werden als **strukturierte Beobachtungen**
gespeichert und gezeigt – mit Verhaltensbeschreibung, Zeitraum, Zahl der Gelegenheiten, Beleg und Quelle – und nicht
als feste Persönlichkeitsurteile. Bezug: Ausarbeitung „Psychologie, Kommunikation und Führung“; PCDEQ2 nur als
methodischer Bezug (beobachtbares Verhalten, mehrere Perspektiven). Es wurden **keine Items aus geschützten
Fragebögen** übernommen; Kriterien und Anker sind eigene Formulierungen.

## 1. Kriterien und Anker

Vier Kriterien, je Stufe 1–5 eine Verhaltensbeschreibung mit Beispiel (vollständiger Text im Code,
`BEHAVIOR_CRITERIA`):

| Kriterium | Worauf der Trainer achtet |
| --- | --- |
| Konzentration nach Fehlern (`afterMistake`) | Was tut der Spieler in den nächsten Aktionen nach eigenem Fehler, Ballverlust, Gegentor? |
| Kommunikation (`communication`) | Was sagt/zeigt er Mitspielern im Spiel und in Übungen? |
| Verantwortungsübernahme (`responsibility`) | Übernimmt er Aufgaben, für die er zuständig ist oder die sonst niemand übernimmt? |
| Lernverhalten (`learning`) | Wie geht er mit Korrekturen und neuen Aufgaben um? |

Stufe 1 = Verhalten kaum gezeigt … Stufe 5 = regelmäßig, auch unter Druck und über die eigene Rolle hinaus. Eine Stufe
beschreibt das **beobachtete Verhalten im Zeitraum**, keine Eigenschaft der Person. Die App erzeugt keine Typen,
Etiketten, Diagnosen oder medizinischen Schlüsse und keine Rangliste.

## 2. Datenmodell

`teams/{teamId}/players/{playerId}/behaviorObservations/{id}`, ein Dokument je Kriterium und Einschätzung:

| Feld | Inhalt |
| --- | --- |
| `playerId` | = Pfad |
| `framework` | Ankerversion, `anker-1` |
| `criterionId` | Kriterium (Tabelle oben) |
| `value` | Stufe 1–5 |
| `date` | Tag der Einschätzung (setzt die App: heute) |
| `periodFrom`, `periodTo` | Beobachtungszeitraum, höchstens 365 Tage, Ende nicht nach `date` |
| `opportunities` | Zahl konkreter Beobachtungsgelegenheiten, 1–50 |
| `eventId` | optional: Termin als Beleg (muss existieren, liegt im Zeitraum), sonst `null` |
| `evidence` | optional: kurzes konkretes Beispiel, max. 300 Zeichen |
| `source` | Quelle, heute nur `trainer` |
| `by`, `byUid` | Name und Konto der bewertenden Person (eigenes Konto, von den Regeln geprüft) |
| `createdAt` | Zeitpunkt des Speicherns, vom Server vergeben (SCRUM-493; ältere Einträge: Text vom Gerät) |
| `originalCreatedAt` | nur bei Einträgen aus einer Sicherung: ursprünglicher Zeitpunkt; `by` ist dann der Name aus der Datei |

Den Termin im Zeitraum prüfen auch die Regeln (SCRUM-408), und zwar nur beim Anlegen: Wird ein Termin später verschoben,
bleibt die Beobachtung les- und löschbar. Beim Einspielen einer Sicherung wird ein Eintrag, dessen Termin nicht (mehr) im
Zeitraum liegt, ohne Termin angelegt (die Vorschau vor dem Einspielen nennt die Zahl).

Einträge werden nie geändert, nur angelegt oder gelöscht. Feldnamen wie bei den Raster-Beobachtungen aus SCRUM-266
(`competenceObservations`, PR #352), damit sich beide Modelle später zusammenführen lassen (z. B. als neue
Rasterversion). Die beiden Sammlungen sind bewusst getrennt, solange SCRUM-266 nicht auf `main` ist.

## 3. Auswertung je Kriterium

- Es zählt je Trainer (`byUid`) die **jüngste** Einschätzung, deren Zeitraum in den letzten 365 Tagen endet. Ältere
  bleiben im Verlauf sichtbar.
- **Kein Mittelwert über Trainer.** Angezeigt werden die Einschätzungen jedes Trainers nebeneinander, dazu die Stufe
  (ein Trainer) bzw. die Spanne „Stufe 3–4“.
- **Güte (Ampel)**, keine statistischen Konfidenzintervalle:
  - *Widersprüchliche Einschätzung*: mindestens zwei Trainer liegen ≥ 2 Stufen auseinander. Beide Urteile bleiben
    stehen, es gibt keine Spanne als „Ergebnis“, nur den Hinweis, gemeinsam zu besprechen und weiter zu beobachten.
  - *Begrenzte Daten – unsicher*: zusammen weniger als 6 Beobachtungsgelegenheiten.
  - *Ausreichend beobachtet*: mindestens 6 Gelegenheiten (Faustregel des Projekts, keine statistische Sicherheit);
    bei nur einem Trainer steht dabei „eine Perspektive“.
  - *Noch nicht beobachtet*: keine Einschätzung im Zeitraum.

## 4. Altdaten

- Einträge in dieser Sammlung ohne Ankerversion, Zeitraum oder Gelegenheiten (oder mit fremder Version) bleiben
  lesbar und erscheinen unter „Historisch / unkalibriert“ mit Grund; sie zählen nicht zur Güte.
- Die bisherigen **Eventnoten** (Kompetenzprofil, Eventhistorie) bleiben unverändert und tragen im Trainerprofil den
  Hinweis „historisch/unkalibriert, ohne Verhaltensanker und Beobachtungszahl“. Keine Migration, keine Umrechnung.

## 5. Rollen und Rechte

| Rolle | Beobachtungen |
| --- | --- |
| Trainer | lesen, anlegen (eigenes Konto), löschen |
| Spieler (minderjährig), Eltern | kein Zugriff |
| Medizin, Scout | kein Zugriff (auch nicht über die Scout-Sicht `scoutProfiles`) |
| Vereinsadmin | kein Zugriff (abweichend vom sonstigen Mitlesen, wie bei Trainerprüfungen) |
| andere Teams, abgelaufene Zugänge | kein Zugriff |

- Widerrufene Einwilligung: keine neuen Einträge; vorhandene bleiben, bis der Trainer sie löscht.
- Spieler löschen löscht auch die Beobachtungen.
- Nicht in Berichten, Exporten, Scout-Sicht, Spieleransicht oder Team-/Vereinsübersichten.
- Emulator-Tests: `tests/rules/behavior-observations.test.mjs`.

## 6. Bewusst nicht gebaut

- **Peer-Feedback**: erst nach eigener Datenschutz-/Schutzkonzeptprüfung.
- Sichtbarkeit der Trainerbeobachtungen für Spieler/Eltern: entscheidet der PO.

## 7. Selbsteinschätzung des Spielers (SCRUM-406)

PO-Antwort vom 22.12.2026: „1a, 2a, 3a“ – sehen dürfen sie Trainer und der Spieler selbst, nicht die Eltern; ab 12 Jahren;
nur mit dokumentierter Einwilligung (keine eigene). Code: `angular/src/app/core/self-assessment/`, Fassung der Sätze **selbst-1**.

| Kriterium | Satz |
| --- | --- |
| `afterMistake` | Nach einem Fehler mache ich gleich wieder mit. |
| `communication` | Ich rede auf dem Platz mit meinen Mitspielern. |
| `responsibility` | Ich übernehme Aufgaben, auch wenn es schwierig wird. |
| `learning` | Ich probiere neue Tipps im Training aus. |

- **Antworten**: selten, manchmal, oft, fast immer – oder keine Antwort. Bewusst Wörter statt Stufe 1–5: Die Angaben lassen
  sich so nicht mit den Trainerbeobachtungen verrechnen oder als Note lesen. Kein Freitext, keine Rückmeldung „gut/schlecht“.
- **Speicher**: `teams/{teamId}/players/{playerId}/selfAssessments/{criterionId}` mit `playerId`, `framework`, `answer`,
  `byUid` (eigenes Konto) und `updatedAt` (Server). Nur die letzte Antwort je Satz, kein Verlauf (Datensparsamkeit).
- **Rechte**: Der Spieler (Rolle `player`) liest und schreibt nur mit Einwilligung „dokumentiert“ und ab dem 12. Geburtstag;
  ohne brauchbares Geburtsdatum nicht. Trainer lesen und löschen, schreiben nie. Eltern (Rolle `parent`), Medizin, Scouts,
  Vereinsadmin und andere Teams: kein Zugriff. Tests: `tests/rules/self-assessments.test.mjs`.
- **Grenze**: Neue Einladungscodes haben seit SCRUM-114 immer die Rolle `player`; Spieler und Eltern teilen sich diesen Zugang.
  Eltern mit einem solchen Zugang sehen die Angaben und könnten sie auch ausfüllen. Der Server kann das nicht unterscheiden.
  Die App sagt es dem Spieler vor dem Antworten.
- **Einwilligung nicht (mehr) dokumentiert oder unter 12**: Der Spieler sieht nichts, der Trainer nur die Anzahl mit
  „Antworten löschen“ (bei Widerruf auch in der Lösch-Aufgabe im Profil). Der Spieler darf seine Angaben immer löschen.
- **Spieler löschen** löscht auch die Selbsteinschätzung.
- **Nicht in der Sicherung (JSON)**, in Berichten, PDFs, Ranglisten oder der Scout-Sicht: Dem Spieler ist gesagt, wer es
  sieht, und einspielen ließen sich die Angaben nicht (nur der Spieler darf schreiben). Der Info-Text der Export-Seite nennt das.
- **Laden**: einmalig beim Öffnen (höchstens 4 Dokumente), kein Dauer-Abo, nie aus dem Zwischenspeicher.
