# Belastungsstufen und Datenstatus (SCRUM-269)

Gilt für Spielerprofil, Teamanalyse („Belastung im Blick“), Start-Dashboard, Spielerbericht und Belastungsprotokoll.
Ein gemeinsames Modell: `angular/src/app/core/analysis/load-status.ts`, gerechnet in `risk.ts` (`injuryRisk`).

## Drei Handlungsstufen plus ein Datenstatus

| Anzeige | Wann | Nächster Schritt |
| --- | --- | --- |
| **Weiter wie geplant** | genügend Angaben, kein Warnhinweis | Training wie geplant fortsetzen, Anwesenheit weiter eintragen. Keine Garantie. |
| **Genauer hinschauen** | ein Hinweis (1 Gewichtspunkt) | Mit dem Spieler sprechen, nächste Einheiten bewusst beobachten. |
| **Belastung überprüfen** | mehrere Hinweise oder ein starker (ab 2 Punkten) | Umfang/Anstrengung der nächsten Einheiten überprüfen, auf Erholung achten. |
| **Noch nicht beurteilbar** | kein Hinweis und zu wenige, veraltete oder fehlende Angaben | „Angaben ergänzen: …“ mit den konkreten Schritten. Keine Entwarnung. |

Die Stufen sind Hinweise zur Trainingssteuerung – keine Verletzungswahrscheinlichkeit (keine Prozentzahl) und keine
Einsatzfreigabe. Die Verfügbarkeit (Fit / Angeschlagen / Verletzt), gemeldete Beschwerden (SCRUM-273) und eine ärztliche
Freigabe stehen getrennt daneben und ändern die Stufe nicht; es gibt keine automatische Einsatzsperre.

Hinweise, Gewichte und Schwellen sind unverändert aus SCRUM-137/176/260/271/275/305 (Belastungsspitze, zwei harte
Einheiten, Wachstumsschub, Rückkehr nach Verletzung; Infos wie „Wiedereinstieg“ zählen nicht). Liegt ein Hinweis vor,
gilt dessen Stufe auch bei lückenhaften Angaben – die Lücken werden dann zusätzlich unter „Datengrundlage“ genannt.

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
- `signals` enthält jeden Hinweis mit festem Schlüssel und Gewicht (Grundlage für die Individualisierung in SCRUM-272).
- Das frühere Feld `tier` (`unauffaellig`/`beobachten`/`anpassen`) ist entfallen; es wurde nie gespeichert.
