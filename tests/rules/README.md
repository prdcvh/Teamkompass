# Firestore-Regeln: Emulator-Tests

Prüfen `firestore.rules` gegen den lokalen Firestore-Emulator (keine echten Daten, Projekt-ID
`demo-…`). Nicht Teil von `npm run verify`, weil der Emulator Java (21+) und einen Download
(~60 MB) braucht. In der CI läuft der Workflow `.github/workflows/rules-tests.yml`, sobald sich
`firestore.rules`, `firebase.json` oder diese Tests ändern.

```bash
cd tests/rules
npm ci --ignore-scripts
npm test
```

Aktuell abgedeckt (`roles.test.mjs`): Rollen-Matrix für Trainer, Medizin (`physio`), Scout (`scout`, SCRUM-170: nur
`scoutProfiles`, keine Gesundheits- oder Rohdaten; ein übriges Konto mit der alten Kennung `medical` hat seit SCRUM-202
gar keine Rolle mehr), Spieler, Eltern,
abgelaufene Zugänge und Nicht-Mitglieder – wer welche Pfade lesen/schreiben darf (Spielerprofile,
Bewertungen, interne Notizen, Förderpläne, Abwesenheiten, Messwerte, Gegner, Aufstellung,
Mitgliedschaften, Einladungen), inklusive der Listenabfragen mit `playerId`-Filter. Seit SCRUM-234 auch der gezielte Abruf eines noch **nicht vorhandenen** Bewertungsdokuments
(eigenes erlaubt, fremdes nicht; Scout, Medizin, abgelaufene Zugänge weiter gesperrt).

`measurement-review.test.mjs`: Messung bestätigen „stimmt so“ (SCRUM-387) – Trainer und Medizin setzen/entfernen das Feld `review`
an markierten Messungen (Medizin nur dieses Feld, eigenes Konto, nicht bei Feldtests/widerrufener Einwilligung); Spieler, Eltern,
Scouts und abgelaufene Trainer nie.

`observation-proof.test.mjs`: Nachweis „wer und wann“ (SCRUM-493) bei Verhaltens- und Kompetenzbeobachtungen und
Messbestätigungen – Zeitpunkt nur vom Server, Name und Konto nur die eigenen, aus einer Sicherung nur gekennzeichnet; alte
Einträge bleiben nutzbar; Einträge alter App-Versionen (Text-Zeitpunkt) nur bis zum Stichtag in `firestore.rules`
(`oldAppAccepted`), geprüft für die Zeit davor und danach.

`field-tests.test.mjs`: Feldtests und Wachstumsmessungen in `players/{p}/measurements` (SCRUM-404) – Feldtests nur mit genau
den Feldern der App, eigenem Spieler, bekannter Protokollversion samt Einheit/Methode, zulässigen Versuchen und Zeiten nicht in
der Zukunft; alte Wachstumsmessungen bleiben änderbar; die Art eines Dokuments ist nicht umwandelbar; Rollen, Widerruf, fremde
Teams und das Einspielen großer Sicherungen. Die Protokollliste kommt aus der App (`field-test-protocols.ts`).

`competence.test.mjs`: Entwicklungsraster (SCRUM-266, `docs/bewertungsmodell.md`) – Beobachtungen
`players/{p}/competenceObservations` und Team-Konfiguration `competenceConfigs/v{n}` lesen und anlegen nur Trainer
(eigenes Konto, nur erlaubte Felder/Werte, Beobachtungen nicht bei widerrufener Einwilligung; seit SCRUM-407 Gewichte mit
Profil genau für die erhobenen Bereiche und zusammen 100, ohne Profil leer; seit SCRUM-492 als Termin nur `null` oder ein
bestehender Termin desselben Teams, Datum ungeprüft, auch bei großen Sicherungen); Beobachtungen nie ändern,
nur Trainer löschen; Konfigurationsversionen nie ändern oder löschen. Spieler, Eltern, Medizin, Scouts, Vereinsadmin und
andere Teams: kein Zugriff.

`grade-release.test.mjs`: Noten erst nach „Bewertung veröffentlichen“ (SCRUM-115) – Spieler und Eltern lesen die
Werte-Kopie `events/{e}/ratingValues/{p}` immer, die Noten-Kopie `events/{e}/ratingGrades/{p}` nur bei gültiger Freigabe
`gradeReleases/{p}` und nur für Noten, die bis zum Klick vergeben wurden (`ratedAt <= publishedUntil`); abgelaufene
oder zurückgenommene Freigaben, fremde Spieler, Medizin, Scout und abgelaufene Zugänge sehen nichts; die vollständige
Bewertung mit Kommentar liest nur der Trainer; Freigaben schreibt nur der Trainer (Server-Zeit, eigenes Konto).

`invite-claim.test.mjs`: Einmalverbrauch von Einladungscodes (SCRUM-77) – gültiger Erst-Claim, zweiter Claim,
fehlender/abgelaufener Code, falscher Spieler/Rolle, parallele Claims und die unveränderten Trainer-Wege.

`rsvp.test.mjs`: Zu-/Absagen (SCRUM-175) unter `events/{eventId}/responses/{playerId}` – Spieler und Eltern
antworten nur für den eigenen Spieler, nur mit erlaubten Feldern (Zusage/Absage, Grund bis 200 Zeichen nur bei
Absage, eigene Rolle, Server-Zeitstempel) und nur für bestehende Events; lesen dürfen nur Trainer und der eigene
Spieler bzw. die eigenen Eltern, löschen nur der Trainer.

`ranking.test.mjs`: MVP-Rangliste (SCRUM-105) unter `meta/ranking` – Trainer sowie Spieler und Eltern des Teams lesen,
Fremde, andere Teams, abgelaufene Zugänge, Scout und Medizin nicht; schreiben und löschen nur der Trainer (nur die Felder
`week`, `month`, `updatedAt`); die Einzelpunkte im Trainer-Pfad bleiben für Spieler gesperrt.

`player-stats.test.mjs`: Zusammenfassung je Spieler (SCRUM-201) unter `playerStats/{playerId}` und das Kennzeichen
`meta/playerStats` – nur Trainer lesen/schreiben/löschen (Spieler und Eltern auch die eigene nicht, Medizin, Scouts,
abgelaufene Zugänge und Nicht-Mitglieder gar nicht), Format-Prüfung (nur `playerId`, `version`, `events`), Bewertung und
Zusammenfassung in einem Schreibvorgang, und dass ein `merge` den Eintrag eines Events vollständig ersetzt bzw. löscht.

`clubs.test.mjs`: mehrere Vereine (SCRUM-180) – zwei Vereine A/B mit je einem Team, ein Altteam ohne
Team-Dokument/`clubId`/`uid` und ein neues Team ohne Trainer. Prüft: Mitglieder aller Rollen aus Verein A lesen und
schreiben nichts in Verein B; Vereinsadmin erreicht keinen fremden Verein und liest im eigenen Verein seit SCRUM-183
mit, aber ohne Gesundheitsdaten und ohne zu schreiben; Teamsuche (`collectionGroup('members')` mit `uid`-Filter) liefert nur eigene
Mitgliedschaften; `uid` muss der Dokument-ID entsprechen; `clubId` unveränderlich; Altteams können nicht
beansprucht werden; Vereinsdokument lesen/ändern; erster Trainer genau einmal; niemand macht sich selbst zum
Vereinsadmin; Altteams laufen unverändert; das Einmal-Skript (`scripts/assign-clubs-lib.mjs`) ändert keine Rechte.

`club-admin.test.mjs`: Vereinsadmin (SCRUM-183, PO-Entscheidung B) – liest in den Teams des eigenen Vereins wie ein
Trainer (Zugänge, Termine, Werte/Noten-Kopien, Freigaben, Scout-Sicht, Zusammenfassungen, Gegner, Aufstellung,
Planung, Pausen, Rangliste, Lernpfade, Förderpläne, Anstrengung, Vereinsübersicht `meta/clubOverview`, Zu-/Absagen nur
ohne Grund), aber nie Gesundheitsdaten (Spielerdokument, Abwesenheiten, Messwerte, Reife, Befinden, Absagegrund),
Bewertungsdokumente, Notizen, Spielerkarten, Spieler-Codes als Liste, fremde Einstellungen; schreibt nichts außer Trainer
entfernen; nichts in fremden Vereinen, Altteams oder Teams ohne Verein. Trainercode (`clubInvites` mit `kind:
"trainer"`): nur Admin, nur bestehende Teams des eigenen Vereins; einlösen nur mit bestätigter (ggf. passender) E-Mail,
genau einmal, nur für das eigene Konto, nie durch den Ersteller; niemand macht sich zum Vereinsadmin; die
Vereinsübersicht schreibt nur der Trainer im festen Format.

`club-admin-invite.test.mjs`: weitere Vereinsadmins (SCRUM-289) – Admincode (`clubInvites` mit `kind: "admin"`, ohne
Team) legt nur ein Admin für den eigenen Verein an; einlösen nur mit bestätigter (ggf. passender) E-Mail, genau einmal,
nur im Verein des Codes, nur für das eigene Konto, nur solange der Einladende noch Admin ist; kein Trainer-Zugang dabei.
Niemand ernennt sich selbst; Admins entfernen andere Admins, nie sich selbst. Ein Admin ohne Team liest nur, was die
Vereinsübersicht zeigt, keine Gesundheitsdaten und nichts aus fremden Vereinen.

`registration.test.mjs`: Registrierung nur mit Einladung (SCRUM-181) – ein Vereinscode legt in einem Schreibvorgang
Verein, Vereinsadmin, erstes Team und Trainer-Zugang an und wird dabei verbraucht; zweiter Versuch, abgelaufener Code,
unbestätigte E-Mail, anonym, abgemeldet, fremde E-Mail bei gebundenem Code, unvollständige/verfälschte Schreibvorgänge
und Codes, die auf bestehende Vereine/Teams zeigen, werden abgewiesen. Beitrittscodes (nur vom Vereinsadmin für den
eigenen Verein): neues Team mit erstem Trainer, aber keine Adminrechte und kein Zugriff auf Nachbarteams. Ein mit dem
Skript `scripts/create-club-invite.mjs` (Logik `scripts/club-invite-lib.mjs`) erzeugter Code lässt sich einlösen.

`knowledge.test.mjs`: Wissen (SCRUM-106) „nur Trainer“ liegt als Map `knowledge.{id}` im Trainer-Dokument `meta/settings` – nur
Trainer lesen und schreiben, Spieler, Eltern, Medizin, Scout, abgelaufene Trainer und Fremde nicht; nicht vorgesehene
Unter-Sammlungen sind für alle gesperrt.

`shared-knowledge.test.mjs`: freigegebenes Wissen (SCRUM-366) unter `sharedKnowledge/{id}` – Spieler und Zugänge mit Rolle
`parent` lesen nur `audience` „members“ („Spieler und Eltern“), Listen nur mit passendem `audience`-Filter; Vereinsadmin liest
mit; Medizin, Scouts, abgelaufene Zugänge, andere Teams und collectionGroup nichts; schreiben und löschen nur der Trainer im
festen Format; Rücknahme, Ändern und Löschen kommen beim offenen Abo sofort an. Einträge „nur Trainer“ (`meta/settings`)
lesen weiterhin nur Trainer und Vereinsadmin.

`learning.test.mjs`: Lernpfade (SCRUM-192) – `learningPaths/{pathId}` lesen Trainer, Spieler und Eltern, schreiben nur der
Trainer (nur die vorgesehenen Felder, höchstens 12 Stufen, Zeitpunkt vom Server); `learningProgress/{playerId}` lesen nur
der Trainer (auch als Liste) und der eigene Spieler bzw. die eigenen Eltern (gezielter Abruf, nie fremde Spieler, nie als
Liste), bestätigen/zurücknehmen nur der Trainer; Medizin, Scout, abgelaufene Zugänge, Fremde und andere Teams nichts.

`puzzles.test.mjs`: Situationsrätsel (SCRUM-193) – `puzzles/{id}` (ohne Lösung) lesen Trainer, Spieler und Eltern, schreiben
nur der Trainer (https-Link, 2–4 Antworten, Schwierigkeit 1–3); `puzzleSolutions/{id}` lesen Spieler und Eltern erst, wenn die
Antwort des eigenen Spielers existiert (gezielter Abruf, nie als Liste); `puzzleAnswers/{puzzleId}_{playerId}` legt nur der
Spieler selbst an (nicht die Eltern), einmal, nur mit vorhandener Antwort und Server-Zeit, ändern nie, löschen nur der
Trainer; lesen Trainer und der eigene Spieler bzw. die eigenen Eltern (Liste nur mit `playerId`-Filter); Medizin, Scout,
abgelaufene Zugänge, Fremde und andere Teams nichts.

`consent.test.mjs`: Einwilligung für Gesundheitsdaten (SCRUM-245) – bei „widerrufen“ lesen Spieler, Eltern und Medizin weder
Spielerdokument (Status, „verletzt bis/seit“) noch Abwesenheiten, Messwerte oder Absagegründe (der Trainer schon; Noten
und Förderplan bleiben lesbar); Medizin listet nur mit Filter `consentStatus != revoked`; bereinigte Spielerkarte
`playerCards/{playerId}` (nur eigener Spieler/Eltern lesen, nur Trainer schreibt, keine Gesundheitsfelder). Eigene Teams
(`mein-team`, `U14`, `U15`, `U17`, `U19` seit SCRUM-507) bei „offen“ unverändert; fremde Vereine speichern Gesundheitsdaten (Status außer „Fit“,
„verletzt bis/seit“, Abwesenheiten, Messwerte, Absagegrund) nur mit dokumentierter Einwilligung. Wer „dokumentiert“ setzt,
trägt die eigene UID ein (`consentByUid`). SCRUM-248: Der Trainer darf in einer Rückmeldung nur den Absagegrund leeren
(kein anderes Feld, keine neue Rückmeldung). `roles.test.mjs` und `rsvp.test.mjs` laufen dafür im eigenen Team `U14`.

`revoked-writes.test.mjs`: nach dem Widerruf keine neuen oder geänderten Gesundheitsdaten (SCRUM-578) – Abwesenheiten,
Messwerte, Feldtests und Status/„verletzt bis/seit“ am Spieler in eigenen und fremden Teams; Löschen, „Fit“, Bestätigung
einer Messung entfernen und neue Einwilligung gehen; „offen“ im eigenen Team wie bisher; große Sicherung im Lese-Limit,
auch das Zurückschreiben durch eine ältere App-Fassung.

`maturity.test.mjs`: Reife-Kompass (SCRUM-190) unter `players/{playerId}/maturity/parents` (Geschlecht für die Formel,
Einverständnis der Eltern, Größe von Mutter und Vater) – lesen nur Trainer und Medizin (Medizin nicht bei widerrufener
Einwilligung), nie Spieler, Eltern oder Scouts; schreiben nur der Trainer, nur diese Felder, Größen 100–250 cm und nur mit
Häkchen `parentsConsent`; fremde Vereine nur mit dokumentierter Einwilligung. Seit SCRUM-252 auch: Vereinsadmin und
Trainer anderer Teams lesen/schreiben nichts, collectionGroup-Abfrage `maturity` für niemanden, Nachweis des
Einverständnisses (wer das Häkchen neu setzt, trägt eigenes Konto und Tag ein; danach unveränderlich) und Widerruf (keine
neuen Größen der Eltern, auch nicht im selben Schreibvorgang; leeren und löschen geht). Datenblatt: `docs/legal/reife-kompass.md`.

`behavior-observations.test.mjs`: Beobachtungen mit Verhaltensankern (SCRUM-268) unter
`players/{p}/behaviorObservations/{id}` – lesen nur Trainer (nie Spieler, Eltern, Medizin, Scouts, Vereinsadmin, andere
Teams, abgelaufene Zugänge, auch nicht per Abfrage mit `playerId`-Filter oder collectionGroup); anlegen nur Trainer mit
eigenem Konto, nur die vorgesehenen Felder (Stufe 1–5, Zeitraum, 1–50 Gelegenheiten, Termin-Beleg nur bestehender
Termin, Quelle nur `trainer`), nicht bei widerrufener Einwilligung; ändern nie, löschen Trainer.

`extra-sessions.test.mjs`: Einheiten außerhalb des Teams (SCRUM-274) unter `players/{p}/extraSessions/{id}` – eintragen,
korrigieren und löschen Trainer (jeden Eintrag) sowie Spieler/Eltern für den eigenen Spieler (nur Einträge von
Spieler/Eltern); lesen alle Trainer des Teams und der eigene Spieler bzw. die Eltern, nie Medizin, Scouts, Vereinsadmin
oder andere Teams. Nur Datum, Art, Minuten 1–300, Anstrengung 0–10, Rahmen aus fester Liste; nicht in der Zukunft;
nicht bei widerrufener Einwilligung, in fremden Vereinen nur mit dokumentierter Einwilligung. Übernahme aus dem zweiten
Team nur durch den Spieler bzw. die Eltern selbst mit eigenem gültigem Zugang dort, gleichem Geburtsdatum des Spielers
und dort nicht widerrufener Einwilligung; Dokument-ID `{team}__{termin}` (einmal je Einheit), Datum/Art/Rahmen bleiben.

`self-reports-restore.test.mjs`: Anstrengung und Befinden aus einer Sicherung (SCRUM-417) – Trainer legen unter
`players/{p}/selfReports` und `players/{p}/wellness` nie etwas an oder ändern es, auch nicht mit dem Vermerk
`restoredBy`/`restoredAt` (SCRUM-280, bis dahin erlaubt); früher so wiederhergestellte Angaben bleiben lesbar, für Trainer
löschbar und für Spieler/Eltern in der Frist überschreibbar.

`self-assessments.test.mjs`: Selbsteinschätzung des Spielers (SCRUM-406) unter `players/{p}/selfAssessments/{kriterium}` – nur der
Spieler selbst schreibt (eigenes Konto, Server-Zeit, feste Kriterien und Antworten), nur mit dokumentierter Einwilligung und ab
12 Jahren (ohne brauchbares Geburtsdatum nie); lesen er und die Trainer; Eltern, Medizin, Scouts, Vereinsadmin und Fremde nie;
löschen Trainer und der Spieler, auch nach einem Widerruf.

`self-reports-origin.test.mjs`: Konto an Anstrengung und Befinden (SCRUM-494) – `byUid` nur das eigene Konto, noch keine
Pflicht (alte App-Fassungen); ganzer Ablauf „Trainer löst einen Spieler-Code mit einem zweiten Konto ein und verschiebt den
Termin kurz auf heute“: möglich, aber das zweite Konto und das abweichende Datum bleiben an der Angabe stehen.

`live-teams.test.mjs`: Teams im Live-Modus (SCRUM-561) unter `events/{e}/liveTeams/{id}` (Name, Farbe, Reihenfolge) und
`events/{e}/liveTeamPlayers/{playerId}` (Kennung des Teams, keine Namen) – lesen und schreiben nur Trainer dieses Teams, nie
Spieler, Eltern, Medizin, Scouts, Vereinsadmin, andere Teams oder abgelaufene Zugänge; Form und Werte; zuordnen nur zu einem
vorhandenen Team; ausgeloste Teams ersetzen die alten in einem Schreibvorgang (SCRUM-563); zwei Trainer gleichzeitig, ohne Netz und beim Löschen von Team oder Termin; Löschen eines Termins geht auch
mit den alten Regeln.
