# Belastungsstufen und Datenstatus (SCRUM-269, Warnlogik 2.0: SCRUM-272)

Gilt für Spielerprofil, Teamanalyse („Belastung im Blick“), Start-Dashboard, Spielerbericht und Belastungsprotokoll.
Ein gemeinsames Modell: `angular/src/app/core/analysis/load-status.ts`, gerechnet in `risk.ts` (`injuryRisk`).

## Drei Handlungsstufen plus ein Datenstatus

| Anzeige | Wann | Nächster Schritt |
| --- | --- | --- |
| **Weiter wie geplant** | genügend Angaben, kein Warnhinweis | Training wie geplant fortsetzen, Anwesenheit weiter eintragen. Keine Garantie. |
| **Genauer hinschauen** | ein Hinweis (z. B. Wachstumsschub zur Beobachtung) | Mit dem Spieler sprechen, nächste Einheiten bewusst beobachten. |
| **Belastung überprüfen** | starke Belastungsspitze oder zwei Hinweise aus verschiedenen Bereichen | Umfang/Anstrengung der nächsten Einheiten überprüfen, auf Erholung achten. |
| **Noch nicht beurteilbar** | kein Hinweis und zu wenige, veraltete oder fehlende Angaben | „Angaben ergänzen: …“ mit den konkreten Schritten. Keine Entwarnung. |

Die Stufen sind Hinweise zur Trainingssteuerung – keine Verletzungswahrscheinlichkeit (keine Prozentzahl) und keine
Einsatzfreigabe. Die Verfügbarkeit (Fit / Angeschlagen / Verletzt) und eine ärztliche Freigabe stehen getrennt daneben
und ändern die Stufe nicht; gemeldete Beschwerden (SCRUM-273) haben ihren eigenen Prüfhinweis und zählen für die Stufe nur
in Kombination mit einem anderen Hinweis (Regelwerk 2.0). Es gibt keine automatische Einsatzsperre.

Welche Hinweise zu welcher Stufe führen, regelt das Regelwerk unten (Version 2.0, SCRUM-272). Liegt ein Hinweis vor,
gilt dessen Stufe auch bei lückenhaften Angaben – die Lücken werden dann zusätzlich unter „Datengrundlage“ genannt.

## Regelwerk Version 2.0 (SCRUM-272)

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
Beschwerden im Blick behalten, 17–21 Jahre zusätzlich Mehrfachbelastung und Übergang in den Seniorenbereich.

Es gibt keine automatische Trainings- oder Einsatzsperre; die Verfügbarkeit bleibt getrennt.

### Was sich gegenüber Version 1.x geändert hat

Version 1.x (SCRUM-137 bis SCRUM-269) zählte Punkte: Hinweis 1, „stark“ 2 (Spitze ab 2-fach, Wachstum ab 1,2 cm/Monat),
ab 2 Punkten „Belastung überprüfen“. Diese Gewichte waren nicht validiert; ein schneller Wachstumsschub allein löste
schon eine Anpassung aus, und ein an hohe Last gewöhnter Spieler galt nach einer leichteren Phase als „Spitze“.

| Szenario | 1.x | 2.0 | Grund |
| --- | --- | --- | --- |
| Starker Wachstumsschub (1,3 cm/Monat) allein | Belastung überprüfen | Genauer hinschauen | Wachstum allein ist Beobachtung |
| Wachstumsschub + Schmerzen (Knie) | Genauer hinschauen | Belastung überprüfen | Kombination Wachstum + lokaler Schmerz |
| Wachstumsschub + zwei harte Einheiten | Belastung überprüfen | Belastung überprüfen | Kombination unverändert |
| Hohe, gewohnte Last nach leichterer Phase (Spitze 1,5–2-fach) | Genauer hinschauen | Weiter wie geplant (Info „gewohnte hohe Belastung“) | persönliche Baseline |
| Echte Spitze 1,6-fach ohne solche Vorgeschichte | Genauer hinschauen | Genauer hinschauen | unverändert |
| Turnier, Spitze 2,2-fach | Belastung überprüfen | Belastung überprüfen | starke Spitze |
| Lastsprung nach 6 Wochen Pause | Info „Wiedereinstieg“ | Info „Wiedereinstieg“ | unverändert, ausdrücklich keine Prognose |
| Zwei harte Einheiten + schlechte Erholung | Genauer hinschauen | Belastung überprüfen | hohe Last + schlechte Erholung |
| Schlechte Erholung allein / Schmerzen allein | Weiter wie geplant | Weiter wie geplant (Grund sichtbar) | eigene Prüfhinweise bleiben vorrangig |
| Rückkehr nach Verletzung + Schmerzen | Genauer hinschauen | Belastung überprüfen | Kombination |

Die Fälle sind in `angular/src/app/core/analysis/risk-rules.spec.ts` als Tests abgesichert.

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
