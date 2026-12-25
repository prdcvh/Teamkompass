# Belastungsstufen und Datenstatus (SCRUM-269, Warnlogik 2.0: SCRUM-272, Validierung: SCRUM-277)

Gilt für Spielerprofil, Teamanalyse („Belastung im Blick“), Start-Dashboard, Spielerbericht und Belastungsprotokoll.
Ein gemeinsames Modell: `angular/src/app/core/analysis/load-status.ts`, gerechnet in `risk.ts` (`injuryRisk`).

## Drei Handlungsstufen plus ein Datenstatus

| Anzeige | Wann | Nächster Schritt |
| --- | --- | --- |
| **Weiter wie geplant** | genügend Angaben, kein Warnhinweis | Plan fortsetzen und Rückmeldungen weiter beobachten. Keine Garantie. |
| **Genauer hinschauen** | ein Hinweis (z. B. Wachstumsschub zur Beobachtung) | Den konkreten Anlass mit dem Spieler prüfen. |
| **Belastung überprüfen** | starke Belastungsspitze oder zwei Hinweise aus verschiedenen Bereichen | Umfang und Anstrengung der nächsten Einheit anhand der erkannten Gründe überprüfen, Erholung besprechen. |
| **Noch nicht beurteilbar** | kein Hinweis und zu wenige, veraltete oder fehlende Angaben | „Angaben ergänzen: …“ mit den konkreten Schritten. Keine Entwarnung. |

Die Stufen sind Hinweise zur Trainingssteuerung – keine Verletzungswahrscheinlichkeit (keine Prozentzahl) und keine
Einsatzfreigabe. Die Verfügbarkeit (Fit / Angeschlagen / Verletzt) und eine ärztliche Freigabe stehen getrennt daneben
und ändern die Stufe nicht; gemeldete Beschwerden (SCRUM-273) haben ihren eigenen Prüfhinweis und zählen für die Stufe nur
in Kombination mit einem anderen Hinweis (seit Regelwerk 2.0). Es gibt keine automatische Einsatzsperre.

Welche Hinweise zu welcher Stufe führen, regelt das Regelwerk unten (Version 2.2). Liegt ein Hinweis vor,
gilt dessen Stufe auch bei lückenhaften Angaben – die Lücken werden dann zusätzlich unter „Datengrundlage“ genannt.

## Regelwerk Version 2.2 (SCRUM-272, SCRUM-454, SCRUM-510)

Kein Punktwert mehr, sondern getrennte Signale mit fester Rolle und benannten Kombinationen. Jede Anzeige nennt die
Version, die auslösende Kombination („Ausgelöst durch: …“) und je Hinweis die Datengrundlage.

| Bereich | Signal | Wann | Rolle |
| --- | --- | --- | --- |
| Lasttrend | Belastungsspitze | Müdigkeit (7-Tage-EWMA, SCRUM-176) ab 1,5-fach der Fitness (28-Tage-EWMA), Belastung in 3 der 4 Wochen, letzte 7 Tage mind. 15 Prozent über der üblichen Woche **und über der persönlich gewohnten Spitzenwoche** | Hinweis; ab 2-fach **stark** |
| Lasttrend | (Info) gewohnte hohe Belastung | wie oben, aber in den 12 Wochen davor schon mind. zweimal eine mindestens so hohe Woche | nur Info |
| Lasttrend | (Info) Wiedereinstieg | Spitze nach einer Pause (Belastung in weniger als 4 Wochen) – erwartbar, keine Prognose | nur Info |
| Kurzfristige Häufung | zwei harte Einheiten | zwei Einheiten mit Anstrengung ab 7 innerhalb von 48 Stunden (SCRUM-275) | Hinweis |
| Wachstum | Wachstumsschub | ab 0,6 cm/Monat (auch ab 1,2) aus Messpaar mit 90–365 Tagen Abstand (SCRUM-305) | Hinweis (Beobachtung), **nie stark** |
| Rückkehr | Rückkehr nach Verletzung | Verletzung endete in den letzten 21 Tagen | Hinweis |
| Erholung | schlechte Erholung | jüngstes Befinden mind. 3 Punkte unter dem eigenen Normalwert (mind. 6 Antworten der 4 Wochen davor) | nur in Kombination |
| Schmerzen | Schmerzen gemeldet | Check-in „Schmerzen“ der letzten 7 Tage (SCRUM-273) | nur in Kombination |

Stufen:

1. **Belastung überprüfen**, wenn eine starke Belastungsspitze vorliegt (allein ausreichend).
2. **Belastung überprüfen**, wenn ein Hinweis mit einem zweiten Hinweis oder einem Kombinationssignal zusammentrifft,
   z. B. Wachstumsschub + Schmerzen, Belastungsspitze + schlechte Erholung, Rückkehr nach Verletzung + harte Einheiten.
3. **Genauer hinschauen** bei genau einem Hinweis – Wachstum allein ist immer nur ein Beobachtungshinweis.
4. Sonst **Weiter wie geplant** bzw. **Noch nicht beurteilbar**. Schmerzen oder schlechte Erholung allein ändern die
   Stufe nicht; sie stehen als Grund da und haben ihre eigenen, vorrangigen Prüfhinweise („Beschwerden gemeldet“,
   „Befinden schlechter als üblich“).

Erholung und Schmerzen zählen nur dort, wo das Befinden lesbar und geladen ist (Spielerprofil beim Trainer). In der
Teamübersicht, auf dem Dashboard und in den Berichten steht stattdessen der Datenhinweis „Befinden und Beschwerden sind
hier nicht einbezogen“. Weitere Datenhinweise (ändern die Stufe nicht): keine oder veraltete Befindensangaben, noch kein
eigener Normalwert, keine Größenmessung (nur bis 16 Jahre), veraltete oder einzelne Größenmessung.

Das Alter ist nur Erklärung (keine Grenzwerte, kein Einfluss auf die Stufe): 12–16 Jahre Wachstum und lokale
Beschwerden im Blick behalten, 17–21 Jahre zusätzlich Mehrfachbelastung, Spiel- und Sprintminuten und Übergang in den
Seniorenbereich (Spiel-/Sprintminuten ergänzt in SCRUM-276, reiner Erklärungstext).

Es gibt keine automatische Trainings- oder Einsatzsperre; die Verfügbarkeit bleibt getrennt.

### Doppelt eingetragene Termine (seit Version 2.1, SCRUM-454)

Hat ein Spieler mehrere Teilnahmen am selben Tag, zur selben Uhrzeit und bei derselben Art (Training oder Spiel), zählt
in allen Belastungssummen nur die mit der höchsten Belastung. Nicht zusammengefasst werden Termine ohne Uhrzeit und
Spiele gegen verschiedene eingetragene Gegner (z. B. Turnier mit gleicher Anfangszeit). Steht zur selben Zeit noch ein
Spiel ohne Gegner dabei, ist es der Doppeleintrag eines davon und zählt nicht, auch wenn seine Belastung höher ist (seit
2.2, SCRUM-510); nur wenn allein dort eine Teilnahme steht, bleibt es erhalten. In beiden Fällen mit gleicher
Uhrzeit steht in den letzten 4 Wochen die Info „Möglicher Doppeleintrag“ bzw. „Gleiche Anstoßzeit, verschiedene Gegner“
bei den Gründen; das Belastungsprotokoll zeigt die nicht gezählte Zeile als „doppelt, zählt nicht“. „Zwei harte
Einheiten“ sieht weiter alle Einträge (gleichzeitige sind ein Block). Einheiten außerhalb des Teams haben ihre eigene
Doppelregel (SCRUM-274). Regel: `duplicate-sessions.ts`.

Spielstatistik, Anwesenheit, Noten und Teamkennzahlen nutzen seit SCRUM-497 dieselbe Regel (`counted-sessions.ts`). Weil
dort auch Fehlzeiten zählen, gilt zusätzlich: Teilnahme vor „Fehlt“ vor „Nicht im Kader“. Steht eine Angabe (Minuten,
Tore, Note, Ergebnis) nur im nicht gezählten Eintrag, wird sie beim Rechnen übernommen; gespeichert wird nichts. Profil
(Statistik) und Teamanalyse zeigen dem Trainer den Hinweis „Möglicher Doppeleintrag“.

### Was sich gegenüber Version 1.x geändert hat

Version 1.x (SCRUM-137 bis SCRUM-269) zählte Punkte: Hinweis 1, „stark“ 2 (Spitze ab 2-fach, Wachstum ab 1,2 cm/Monat),
ab 2 Punkten „Belastung überprüfen“. Diese Gewichte waren nicht validiert; ein schneller Wachstumsschub allein löste
schon eine Anpassung aus, und ein an hohe Last gewöhnter Spieler galt nach einer leichteren Phase als „Spitze“.

| Szenario | 1.x | 2.0 | Grund |
| --- | --- | --- | --- |
| Starker Wachstumsschub (1,3 cm/Monat) allein | Belastung überprüfen | Genauer hinschauen | Wachstum allein ist Beobachtung |
| Wachstumsschub (0,8 cm/Monat) + Schmerzen (Knie) | Genauer hinschauen | Belastung überprüfen | Kombination Wachstum + lokaler Schmerz |
| Starker Wachstumsschub (1,3 cm/Monat) + Schmerzen (Knie) | Belastung überprüfen (nur wegen des starken Wachstums) | Belastung überprüfen | jetzt wegen der Kombination (Korrektur SCRUM-277: hier stand vorher „Genauer hinschauen“) |
| Wachstumsschub + zwei harte Einheiten | Belastung überprüfen | Belastung überprüfen | Kombination unverändert |
| Hohe, gewohnte Last nach leichterer Phase (Spitze 1,5–2-fach) | Genauer hinschauen | Weiter wie geplant (Info „gewohnte hohe Belastung“) | persönliche Baseline |
| Echte Spitze 1,6-fach ohne solche Vorgeschichte | Genauer hinschauen | Genauer hinschauen | unverändert |
| Turnier, Spitze 2,2-fach | Belastung überprüfen | Belastung überprüfen | starke Spitze |
| Lastsprung nach 6 Wochen Pause | Info „Wiedereinstieg“ | Info „Wiedereinstieg“ | unverändert, ausdrücklich keine Prognose |
| Zwei harte Einheiten + schlechte Erholung | Genauer hinschauen | Belastung überprüfen | hohe Last + schlechte Erholung |
| Schlechte Erholung allein / Schmerzen allein | Weiter wie geplant | Weiter wie geplant (Grund sichtbar) | eigene Prüfhinweise bleiben vorrangig |
| Rückkehr nach Verletzung + Schmerzen | Genauer hinschauen | Belastung überprüfen | Kombination |

Die Fälle sind in `angular/src/app/core/analysis/risk-rules.spec.ts` als Tests abgesichert, alle Zeilen zusätzlich in der Szenario-Matrix unten.

## Szenario-Matrix und Validierung (SCRUM-277)

**Matrix-Version 2, geprüft gegen Regelwerk 2.2.** Reproduzierbare, erfundene Verläufe – keine echten Spielerdaten.
Jedes Szenario läuft für U13, U15, U17, U19 und U21 (Alter 12, 14, 16, 18, 20 am Stichtag 16.10.2026) und wird in drei
Sichten geprüft: Spielerprofil beim Trainer (mit Befinden und Beschwerden), Team/Dashboard/Berichte (ohne Befinden) und
das frühere Regelwerk 1.x. Tests: `angular/src/app/core/analysis/risk-scenarios.spec.ts` (Tabelle dort gleichlautend).

Abkürzungen: **WP** Weiter wie geplant · **GH** Genauer hinschauen · **BÜ** Belastung überprüfen · **NB** Noch nicht
beurteilbar.

| Nr. | Szenario | Profil (2.1) | Team, Dashboard, Berichte (2.1) | 1.x | Einordnung |
| --- | --- | --- | --- | --- | --- |
| S01 | Leere Daten | NB | NB | NB | keine Entwarnung |
| S02a | Anwesenheit bei 6 von 9 Terminen nicht eingetragen | NB (+ Info „Wiedereinstieg“) | NB | NB | Stufe richtig; Info-Text irreführend (Befund 1) |
| S02b | Letzter erfasster Termin vor 18 Tagen | NB | NB | NB | veraltet, keine Entwarnung |
| S03 | 6 Wochen Pause, dann zwei Trainings | NB (+ Info „Wiedereinstieg“) | NB | NB | erwartbar, keine Prognose |
| S04 | Turnier: vier Spiele an zwei Tagen | BÜ | BÜ | BÜ | starke Spitze (2,2-fach) |
| S05a | Doppelter Spieltag (Sa + So, je hart) | BÜ | BÜ | BÜ | Spitze + harte Einheiten aus demselben Wochenende (Befund 3) |
| S05b | Dasselbe Spiel doppelt eingetragen | WP (+ Info „Möglicher Doppeleintrag“) | WP | WP | zählt seit 2.1 einmal (Befund 2 behoben) |
| S06 | Hohe, lange gewohnte Last nach leichterer Phase | WP (+ Info „gewohnte hohe Belastung“) | WP | GH | 1.x **falsch-positiv**, 2.0 behoben |
| S07 | Plötzlicher Lastsprung ohne Vorgeschichte | GH | GH | GH | unverändert |
| S08a | Schwaches Befinden allein | WP (Grund sichtbar) | WP | WP | eigener Prüfhinweis „Befinden schlechter als üblich“ |
| S08b | Schwaches Befinden + Lastsprung | BÜ | GH | GH | 1.x **falsch-negativ**; Team-Sicht sieht das Befinden nicht (Befund 4) |
| S09a | Wachstum 0,8 cm/Monat ohne Beschwerden | GH | GH | GH | Beobachtung |
| S09b | Wachstum 1,3 cm/Monat ohne Beschwerden | GH | GH | BÜ | 1.x **falsch-positiv** (Wachstum allein) |
| S10a | Wachstum 0,8 + Knieschmerzen | BÜ | GH | GH | 1.x **falsch-negativ**; Team-Sicht ohne Schmerzen (Befund 4) |
| S10b | Wachstum 1,3 + Knieschmerzen | BÜ | GH | BÜ | gleiche Stufe, jetzt mit richtigem Grund |
| S11a | Rückkehr nach Verletzung (vor 5 Tagen) | GH | GH | GH | unverändert |
| S11b | Rückkehr nach Verletzung + Schmerzen | BÜ | GH | GH | 1.x **falsch-negativ**; Team-Sicht ohne Schmerzen (Befund 4) |
| S12 | Teamwechsel: erst seit 10 Tagen im Team, hoher Umfang | NB (+ Info „Wiedereinstieg“) | NB | NB | Belastung im alten Team unbekannt (Befund 5) |
| S13 | Starkes Wachstum, aber keine Anwesenheit erfasst | GH | GH | BÜ | Hinweis wird nicht von „NB“ verdeckt |

„Falsch-positiv“ und „falsch-negativ“ heißt hier: gemessen an der fachlichen Absicht der Regeln (Ausarbeitung
02.11.2026), **nicht** an tatsächlich aufgetretenen Verletzungen – dafür gibt es keine Daten.

Die Spalte 1.x ist aus denselben Grundrechnungen mit den alten Gewichten nachgebaut (Spitze 1 Punkt, ab 2-fach 2;
harte Einheiten 1; Rückkehr 1; Wachstum 1, ab 1,2 cm/Monat 2; ab 2 Punkten BÜ). Beim Erstellen der Matrix wurde der alte
Code (Stand vor SCRUM-272, Commit `306fb2fa`) einmal mit allen Szenarien ausgeführt: gleiche Stufen in allen Fällen.

Zusätzlich prüfen die Tests für **jedes** Szenario und jede Altersklasse:

- fehlende Daten erzeugen nie „Weiter wie geplant“; „Noch nicht beurteilbar“ nennt immer „Angaben ergänzen: …“;
- kein Text enthält eine Prozentzahl, eine Wahrscheinlichkeit oder ein Einsatzverbot;
- gleiche Daten ergeben dasselbe Ergebnis, auch zu anderer Uhrzeit am selben Tag;
- Teamübersicht, Dashboard-Zähler, Spielerbericht (PDF) und Belastungsprotokoll zeigen dieselbe Stufe und denselben
  Auslöser (alle über `injuryRisk`, ohne Befinden);
- das Alter ändert die Stufe nie, nur die Erklärung; eine fehlende Größenmessung ist nur bis 16 Jahre eine Datenlücke;
- Warnhäufigkeit: ein gleichbleibender Rhythmus (Di/Do Training, Sa Spiel) und ±10 % Schwankung von Woche zu Woche
  ergeben an keinem der 56 geprüften Tage einen Hinweis; zwei zusätzliche harte Einheiten werden erkannt (Gegenprobe).

### Prüfung je Regel

| Regel | Rechnung | Datenqualität | Formulierung | Warnhäufigkeit | Scheingenauigkeit |
| --- | --- | --- | --- | --- | --- |
| Belastungsspitze (EWMA 7/28 Tage) | Schwellen 1,5 / 2,0 mit drei Schutzregeln; Matrix S04–S07 | Doppeleinträge mit gleicher Uhrzeit zählen einmal (seit 2.1) | nennt Verhältnis und Datengrundlage | Normalrhythmus ohne Hinweis | Verhältnis mit einer Nachkommastelle, keine Prozentzahl |
| Gewohnte hohe Belastung | zweithöchste Woche der 12 Wochen davor; S06 | braucht Verlauf im selben Team (Befund 5) | „Info“, ändert nichts | senkt Fehlalarme | – |
| Wiedereinstieg | Spitze bei Belastung in < 4 Wochen; S03, S12 | auch bei nicht eingetragener Anwesenheit (Befund 1) | „erwartbar, keine Verletzungsprognose“ | nur Info | – |
| Zwei harte Einheiten | ≥ 7 innerhalb 48 Stunden, Doppeleintrag = ein Block; S04, S05 | ohne Uhrzeit nur Kalendertage, so benannt | nennt die Zeitbasis | – | „48 Stunden“ nur, wenn gemessen |
| Wachstumsschub | ab 0,6 cm/Monat aus Messpaar 90–365 Tage; S09, S10, S13 | Messabstand begrenzt Messrauschen | „Beobachtungshinweis“ | allein nie stärker als GH | Rate mit einer Nachkommastelle |
| Rückkehr nach Verletzung | Ende in den letzten 21 Tagen; S11 | Statusfeld und Eintrag zählen einmal | – | – | – |
| Schlechte Erholung / Schmerzen | nur in Kombination; S08, S10, S11 | nur im Profil beim Trainer (Befund 4) | eigener Prüfhinweis | allein keine Stufenänderung | – |
| Datendeckung | 4 Regeln (keine, veraltet, Vergleich, Lücken); S01–S03, S12 | – | „keine Entwarnung“ | – | – |

### Befunde (aus SCRUM-277; 2 ist mit SCRUM-454 behoben, die übrigen sind unverändert)

Die Matrix hat **keinen** Fall gezeigt, in dem fehlende Daten zu einer Entwarnung führen. Die Regeln wurden deshalb in
SCRUM-277 nicht geändert. Gefunden wurden:

1. **Irreführender Info-Text bei Datenlücken (S02a).** Nicht eingetragene Anwesenheit zählt in der Spitzenrechnung als
   „keine Belastung“; dadurch erscheint „Wiedereinstieg – langsam steigern“, obwohl der Spieler wohl da war. Die Stufe
   bleibt richtig „Noch nicht beurteilbar“.
2. **Behoben (SCRUM-454): Doppeleintrag erzeugte eine Belastungsspitze (S05b).** Die Belastungssumme zählte den
   doppelten Termin zweimal → „Genauer hinschauen“ aus einem Eingabefehler. Jetzt zählt er einmal, siehe oben.
3. **Ein Wochenende zählt zweimal (S05a).** Belastungsspitze und „zwei harte Einheiten“ entstehen aus denselben zwei
   Spielen, gelten aber als zwei Bereiche und ergeben zusammen „Belastung überprüfen“ (wie schon in 1.x). Fachlich
   vertretbar (hohe Woche *und* kurze Erholung), aber eine bewusste Entscheidung wert.
4. **Team-Sicht ohne Befinden (S08b, S10, S11b).** Teamübersicht, Dashboard und Berichte sehen Befinden und Schmerzen
   aus Datenschutzgründen nicht und zeigen dort eine Stufe niedriger als das Spielerprofil. Das ist so gewollt und steht
   als Datenhinweis in der Anzeige; der Trainer sieht die höhere Stufe nur im Profil.
5. **Teamwechsel und zweites Team (S12).** Belastung in einem anderen Team oder Verein ist unbekannt. Nach einem Wechsel
   ist die Einschätzung etwa zwei bis drei Wochen lang „Noch nicht beurteilbar“; Mehrfachbelastung (U17–U21) erkennt
   die App nicht.
6. **Altersgruppen-Text.** Die Einordnung nach Alter nutzt 12–16 bzw. 17–21 Jahre. Ein 11-jähriger U13-Spieler bekommt
   keine Einordnung, ein 16-jähriger U17-Spieler steht unter „etwa U13–U16“. Nur Erklärungstext, ändert keine Stufe.

### Modellannahmen und Gültigkeitsgrenzen

- **Operative Heuristiken, keine klinisch validierten Grenzwerte.** Alle Schwellen (1,5- und 2-fach, 15 Prozent
  Wochensteigerung, Anstrengung ab 7 in 48 Stunden, 0,6 und 1,2 cm/Monat, 21 Tage nach Verletzung, 3 Punkte unter dem
  eigenen Befindens-Normalwert) sind Faustregeln für die Trainingssteuerung. Das Verhältnis Müdigkeit/Fitness ist als
  Verletzungsvorhersage umstritten (Impellizzeri et al. 2020); die App leitet daraus keine Wahrscheinlichkeit ab und
  zeigt keine Prozentzahl.
- **Belastung = Minuten × Anstrengung (0–10).** Fehlen Minuten, wird geschätzt und das so gekennzeichnet; die
  Anstrengung ist ein Trainer- oder Spielerwert, kein Messwert.
- **Geschlecht.** Die Quellen zu Belastungsspitzen und Wachstum (z. B. Gabbett 2016, Murray et al. 2017, Kemper et al.
  2015) stammen überwiegend aus Männer- bzw. Jungenmannschaften. Für Mädchen- und Frauenteams (früherer, meist
  schwächerer Wachstumsschub) sind die Schwellen nicht geprüft; die App rechnet trotzdem gleich und unterscheidet nicht
  nach Geschlecht.
- **Amateurbereich.** Viele Quellen stammen aus dem Leistungssport mit täglichem Training. Bei zwei bis drei Einheiten
  pro Woche schwankt das 7-Tage-Mittel stark; die Schutzregeln (15 Prozent, persönliche Baseline, Wiedereinstieg)
  dämpfen das, die Matrix zeigt im Normalrhythmus keine Fehlalarme.
- **U20/U21.** Das Wachstum ist meist abgeschlossen (keine Datenlücke ohne Messung ab 17 Jahren); dafür werden
  Mehrfachbelastung durch Schule, Ausbildung, Arbeit oder zweites Team nicht erfasst (Befund 5).
- **Kleine Stichprobe.** Ein Kader von 20 bis 25 Spielern reicht nicht, um Schwellen statistisch zu bestätigen. Es gibt
  keine behauptete klinische Validierung und keine individuelle Prognose.

### Was dieses Ticket nicht leisten konnte

- **Vergleich Alt/Neu mit echten Verläufen.** Ohne Zugriff auf echte Daten (Datenschutz) ist der Vorher/Nachher-Vergleich
  nur über die erfundenen Szenarien gemacht. Ein Vergleich mit echten Verläufen bräuchte einen vom PO freigegebenen,
  anonymisierten, nur lesenden Auszug.
- **Saisonbeobachtung.** Ob die Hinweise im Alltag zu oft oder zu selten kommen und ob gemeldete Beschwerden vorher
  angezeigt wurden, lässt sich nur über mindestens eine Saison beobachten – mit Datensparsamkeit (z. B. nur Anzahl
  Hinweise je Stufe und Woche, ohne Namen). Dafür braucht es eine eigene PO-Entscheidung.
- **Fachliche Freigabe.** Die Befunde oben sind bis auf Befund 2 nicht behoben; jede Regeländerung braucht vorher die Freigabe des PO und
  einen neuen Eintrag in der Matrix.

### Änderungshistorie des Regelwerks

| Version | Ticket | Änderung |
| --- | --- | --- |
| 1.0 | SCRUM-137 | Ampel mit festen Wochenfenstern, Punktwert |
| 1.x | SCRUM-176 | Belastungsspitze aus abklingenden Mitteln (7/28 Tage) statt fester Wochenfenster |
| 1.x | SCRUM-260, SCRUM-305 | Wachstumsschub nur aus gültigen Messpaaren mit 90–365 Tagen Abstand |
| 1.x | SCRUM-269 | Drei Handlungsstufen plus „Noch nicht beurteilbar“ (keine Entwarnung bei fehlenden Daten) |
| 1.x | SCRUM-271, SCRUM-275 | eingetragene Minuten vor geschätzten; 48 Stunden in echten Stunden |
| 2.0 | SCRUM-272 | getrennte Signale mit Rollen, persönliche Baseline, Wachstum allein nur Beobachtung, Erholung/Schmerzen in Kombination |
| 2.0 (Matrix 1) | SCRUM-277 | keine Regeländerung: Szenario-Matrix U13–U21, Vorher/Nachher, Befunde, Gültigkeitsgrenzen; Korrektur einer Zeile im Vergleich 1.x/2.0 |
| 2.1 (Matrix 2) | SCRUM-454 | doppelt eingetragene Termine zählen in der Belastung einmal (neue Info, S05b: GH → WP); Schwellen und Kombinationen unverändert |
| 2.2 (Matrix 2) | SCRUM-510 | Spiele gegen verschiedene Gegner zählen auch dann alle, wenn ein gleichzeitiger Eintrag ohne Gegner die höhere Belastung hat; Schwellen, Kombinationen und Szenario-Erwartungen unverändert |

Wer eine Regel ändert, erhöht `LOAD_RULES_VERSION`, trägt die neuen Erwartungen in die Matrix ein (der Test
„Matrix ist gegen das aktuelle Regelwerk geprüft“ schlägt sonst fehl), ergänzt diese Tabelle und holt die fachliche
Freigabe des PO vor dem Merge ein.

## Erklärung in Alltagssprache (SCRUM-276)

Profil, Teamübersicht („Belastung im Blick“), Spielerbericht (PDF) und Belastungsprotokoll erklären die Stufe mit
demselben Wortlaut (`angular/src/app/core/analysis/load-explanation.ts`). Es wird nichts neu gerechnet: Grundlage ist
das Ergebnis von `injuryRisk`; die Erklärung selbst ändert weder Regelwerk noch Szenario-Matrix.

- **Was ist aufgefallen?** Höchstens drei Gründe ohne Zahlen und Fachbegriffe: zuerst die auslösenden Signale, dann
  weitere Hinweise (gemeldete Schmerzen vor Rückkehr nach Verletzung, harten Einheiten, Erholung, Wachstum), Infos zuletzt.
  Bei „Noch nicht beurteilbar“ stehen zuerst die fehlenden Angaben. Weitere Gründe werden gezählt (in den Berichten „in
  den technischen Details“), nie verschwiegen. Ausnahme: Die Info „Wiedereinstieg nach Pause“ erscheint bei lückenhaften Angaben nicht in
  der Kurzfassung (sie entsteht dann oft nur aus nicht eingetragener Anwesenheit, Befund 1), nur in den Details. Ohne Grund: „In den erfassten Daten ist nichts aufgefallen – das ist keine Garantie.“
- **Was kann ich als Trainer prüfen?** Je Grund ein fester Prüfschritt plus die Handlung der Stufe; der erste Schritt ist
  die empfohlene nächste Prüfung. Bei „Noch nicht beurteilbar“ zuerst „Angaben ergänzen: …“. Bei „Weiter wie geplant“ mit
  eigenem Grund (z. B. Schmerzen allein) entfällt „Plan fortsetzen …“.
- **Letzte 7 Tage im Vergleich zu den eigenen Wochen davor.** Nur aus den Ergebnissen der Spitzenrechnung
  (abklingende Mittel 7/28 Tage, SCRUM-176): Belastungsspitze → „mehr als gewohnt“, gewohnte hohe Belastung,
  Wiedereinstieg, keine Belastung, Verhältnis ab 1,5 ohne Spitze → „kein deutlicher Sprung über das Gewohnte“, sonst „kein
  deutlicher Anstieg“. Keine neuen Schwellen. **Ist die Datendeckung lückenhaft (z. B. zu wenig Vergleichswochen), steht
  dort „Noch kein persönlicher Vergleich möglich“ – nie ein Normalbereich.**
- **Alter als Kontext.** Die Einordnung nach Alter plus der feste Satz „Nur Einordnung – keine Diagnose und keine
  Trainings- oder Einsatzfreigabe. Die tatsächliche körperliche Entwicklung des Spielers (Wachstum, Reife) geht vor der
  Altersgruppe.“ Das Alter erzeugt keinen Grund und keinen Prüfschritt.
- **Wachstum.** Bei einem Wachstumsschub verweist das Profil auf den vorhandenen Verlauf „Wachstum, Belastung und
  Befinden“ (SCRUM-257), die Berichte nennen ihn; keine zweite Grafik.
- **Spielerprofil und „Mein Profil“.** Aufbau und Texte: nächster Abschnitt (SCRUM-554).
- **Technische Details** (im Profil in „Details zur Belastung“, in den Berichten unter „Technische Details“): Auslöser, jeder Grund mit
  Datengrundlage, Belastung in AU (Minuten × Anstrengung), Schnitt der 3 Wochen davor, Müdigkeit/Fitness/Verhältnis,
  gewohnte Spitzenwoche, Datengrundlage mit geschätzten Minuten, Datenlücken, Regelwerk-Version.
- Keine Prozentzahl, keine Wahrscheinlichkeit und kein Vergleich zwischen Spielern. Die Teamübersicht zeigt je Spieler
  die zwei wichtigsten Gründe und die erste Prüfung.

## Eine Einordnung für Trainer, Spieler und Eltern (SCRUM-554)

Trainerprofil (Übersicht und „Belastung“) und „Mein Profil“ zeigen dieselbe Einordnung in fester Reihenfolge: Stufe,
wichtigster Grund, **Jetzt:** nächster Schritt, dann eine weitere Warnung („Außerdem“) und/oder die Datenlücke
(„Angaben unvollständig“). Zahlen, Zeitraum, Aufteilung, Vergleich, Quelle, Stand und Regelwerk-Version stehen in
„Details zur Belastung“. Schwellen, Rechenmodell, gespeicherte Werte und Regelwerk 2.2 bleiben unverändert.

| Datei (`angular/src/app/core/analysis/`) | Aufgabe |
| --- | --- |
| `load-assessment.service.ts` | lädt nichts selbst, wartet auf alle Quellen: `loading`, `failed` oder `ready` |
| `load-assessment.ts` | was in `injuryRisk` hineingeht – für alle Rollen dasselbe |
| `load-guidance.ts` | gezeigte Stufe, Grund, Schritt, Warnung, Datenlücke |
| `load-explanation.ts` / `load-member-texts.ts` | Wortlaut für Trainer bzw. für Spieler und Eltern |

- **Datengrundlage.** Termine mit eigener Anstrengung (sonst Trainerwert), Einheiten außerhalb des Teams, Abwesenheiten,
  Messwerte und das Befinden. Früher rechnete „Mein Profil“ ohne Befinden. Nach einem Widerruf zählen Befinden und
  Einheiten außerhalb des Teams in keiner Rolle mehr, auch nicht beim Trainer; die Anzeige sagt es.
- **Gezeigte Stufe.** Sie weicht nur zweimal vom Rechenergebnis ab, nie an Schwellen: (1) Gemeldete Beschwerden oder
  schlechte Erholung stehen mindestens unter „Genauer hinschauen“. (2) „Weiter wie geplant“ gibt es nicht, solange ein Teil
  nicht geladen werden konnte oder eine Belastung von 0 nur an fehlender Anwesenheit der letzten 7 Tage liegt. Teamübersicht,
  Start-Dashboard und Berichte zeigen weiter das Rechenergebnis.
- **Belastung 0.** „Keine Belastung erfasst“ mit Grund (nicht dabei, kein Termin) ist etwas anderes als eine fehlende
  Angabe, veraltete Angaben oder ein Ladefehler; jeder Fall hat einen eigenen Satz.
- **Laden und Fehler** zeigen nie eine Stufe; bekannte Beschwerden bleiben sichtbar. „Erneut versuchen“ lädt nur das
  Fehlende, Eingaben im Formular bleiben stehen.
- **Aktionen.** „Anwesenheit nachtragen“ (jüngster Termin ohne Anwesenheit) nur für Trainer. Spieler und Eltern bekommen
  „Jetzt angeben“, wenn zu einem Termin die eigene Angabe fehlt.
- **Verfügbarkeit** steht getrennt. Wer nicht „Fit“ ist, liest nie „weiter nach Plan“.

## Einheiten außerhalb des Teams (SCRUM-274, SCRUM-463)

Auswahl, Stützpunkt, Schule, zweites Team: eingetragene Einheiten zählen mit echten Minuten × Anstrengung zur
**bekannten Gesamtlast**. Eine Rechnung (`injuryRisk` mit `extraSessions`) und ein Wortlaut (`loadWeekLabel`,
`loadSplitText` in `extra-sessions.ts`) für Profil, Teamübersicht, Belastungsprotokoll, Spielerprofil-PDF und die
automatischen Hinweise „Belastungsspitze“ und „Wachstum und Belastung“:

- geladen: „Belastung letzte 7 Tage (alles Bekannte)“, davon Termine dieses Teams / außerhalb des Teams;
- nicht geladen oder nicht lesbar: „(nur dieses Team)“ mit dem Satz, dass Einheiten außerhalb fehlen. Die Startseite sagt
  unter den Hinweisen, wenn sie bei einzelnen Spielern nicht lesbar waren;
- widerrufene Einwilligung: Zusätzliche Einheiten zählen nirgends mit;
- Belastungsprotokoll ohne Häkchen „Verletzungs- und Befindensdaten“: ohne Einheiten außerhalb des Teams, weil für sie
  dieselbe Einwilligung gilt wie für Gesundheitsdaten.

Die Teamübersicht (und damit die Hinweise) lädt je Spieler ein Abo über `EXTRA_SESSIONS_WINDOW_DAYS` (209 Tage): Ein
kürzeres Fenster ließe die Zusatzlast mittendrin beginnen und wie einen Belastungssprung aussehen.

## Datendeckung (letzte 4 Wochen, nur vergangene Termine)

- **Erfasster Termin**: Für den Spieler ist eine Anwesenheit eingetragen (anwesend, eingeschränkt, gefehlt, nicht im
  Kader). „Gefehlt“ ist eine Angabe, keine Lücke.
- **Anstrengung (RPE)**: Jeder Termin hat eine Anstrengung (Trainerwert, wo vorhanden die eigene Angabe des Spielers);
  sie fehlt daher nie. Geschätzte Minuten werden gezählt und genannt, blockieren aber nicht.

„Noch nicht beurteilbar“, wenn (ohne Hinweis) eine Bedingung zutrifft:

1. kein erfasster Termin in den letzten 4 Wochen;
2. letzter erfasster Termin älter als 14 Tage (veraltet);
3. weniger als 2 der 3 Vergleichswochen davor (Tage 7–27) mit erfasstem Termin (kein Vergleich, z. B. neuer Spieler);
4. bei mehr als der Hälfte der vergangenen Termine fehlt die Anwesenheit (lückenhaft).

Die Datengrundlage steht in jeder Anzeige als Satz, z. B. „8 Termine erfasst (letzte 4 Wochen), davon 6 mit Teilnahme ·
Vergleich aus 3 von 3 Wochen · Minuten bei 2 Teilnahmen geschätzt“.

## Für Entwickler

- `status` (`continue` / `watch` / `review` / `insufficient`) ist, was angezeigt wird; `level`, `meaning`, `action`,
  `reason`, `coverage` liefern die Texte.
- `signalStage` ist die Stufe allein aus den Hinweisen – nur Rechengröße, nie anzeigen.
- `signals` enthält jeden Hinweis mit festem Schlüssel, Rolle (`strong`/`hint`/`combo`/`info`) und Datengrundlage
  (`basis`); `trigger` die auslösende Kombination, `rulesVersion` die Version, `dataNotes` die Datenlücken bei Befinden
  und Messwerten, `ageContext` die Einordnung nach Alter. Regeln: `stageFromSignals` in `load-status.ts`.
- `injuryRisk(…, now, wellness)`: Befinden nur übergeben, wo die Ansicht es lesen darf; `null` = nicht einbezogen.
- Das frühere Feld `tier` (`unauffaellig`/`beobachten`/`anpassen`) ist entfallen; es wurde nie gespeichert.
