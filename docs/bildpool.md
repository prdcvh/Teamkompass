# Bildpool für Termin- und Kaderkarten

Stand: SCRUM-486. Die Bilder liegen unter `angular/public/assets/coach/` und werden mit der App ausgeliefert. Es gibt
keine fremden Bildadressen und keinen Aufruf eines Bild- oder KI-Dienstes, während die App läuft.

**Alle Bilder sind mit KI erzeugt.** Die Dateien tragen keine Zusatzdaten (auch keine KI-Kennzeichnung), deshalb steht
es hier.

## Freigabe durch den Product Owner

Antwort vom 23.12.2026 in SCRUM-486: „Ja, das passt so. Auch die Änderung am Ball ist gut. Erstelle nur mehrere Bilder,
damit etwas mehr Abwechslung rein kommt in die App. Die Bilder sollen dann zufällig angezeigt werden“

- Das gilt für das erste Motiv (`training-pitch`, samt Retusche am Ball) und als Auftrag für weitere.
- **Die sieben neuen Motive hat er bei dieser Antwort noch nicht gesehen.**

## Motive

| Dateiname | Anlass | Werkzeug, Datum | Bildbeschreibung (Vorgabe an das Werkzeug) |
| --- | --- | --- | --- |
| `training-pitch` | Training, Kader | aus der Figma-Datei des Product Owners (siehe unten); erzeugt mit Google-KI, Datum unbekannt | unbekannt. Zu sehen: Ball an der Linie, Platz am Abend mit Flutlicht |
| `training-cones` | Training, Kader | Figma „generate image“ (voreingestelltes Bildmodell), 23.12.2026 | P1 |
| `training-balls` | Training, Kader | wie oben | P2 |
| `matchday-goal` | Spieltag | wie oben | P3 |
| `matchday-centre` | Spieltag | wie oben | P4 |
| `matchday-corner` | Spieltag | wie oben | P5 |
| `break-locker` | Pause | wie oben | P6 |
| `break-winter` | Pause | wie oben | P7 |

Die Vorgaben im Wortlaut (nur allgemeine Beschreibungen, keine Namen, Team- oder Projektdaten):

- **P1:** Cinematic photograph of an empty amateur football training pitch at blue hour under one floodlight. A short slalom line of plain orange and yellow training cones on dark grass in the right half, shallow depth of field, a white pitch line. Small goal far in the background, dark tree line. Left third of the frame very dark and empty. Moody, low-key exposure, deep blue sky, warm floodlight glow. Absolutely no people, no silhouettes, no mannequins, no text, no letters, no numbers, no logos, no brand marks, no banners.
- **P2:** Cinematic photograph, close low angle: three plain white footballs with simple solid dark panels resting on wet dark grass in the right half of the frame, an empty amateur pitch behind them at dusk, one warm floodlight, blurred empty goal and dark tree line. Left third of the frame very dark and empty. Moody, low-key exposure, deep blue sky. The balls are completely unbranded: no lettering, no logos, no stripes of any brand. Absolutely no people, no text, no numbers, no banners.
- **P3:** Cinematic photograph of an empty football goal with a white net seen at a slight angle from the pitch, placed in the right half of the frame, floodlit on a match evening, dark grass, white goal line and penalty area lines, deep blue night sky, dark trees behind. Left third of the frame very dark and empty. Moody low-key exposure. Absolutely no people, no spectators, no text, no letters, no numbers, no logos, no advertising boards, no banners.
- **P4:** Cinematic low angle photograph of a plain white unbranded football with simple solid dark panels on the centre spot of an empty football pitch just before kick-off, centre circle line curving through the frame, ball in the right half, two floodlights glowing in the night, slight mist. Left third of the frame very dark and empty. Moody low-key exposure. The ball has no lettering and no logo. Absolutely no people, no referee, no text, no numbers, no logos, no advertising boards.
- **P5:** Cinematic photograph of a plain red corner flag on the corner of an empty football pitch on a floodlit match evening, white corner arc and touchlines, flag in the right half of the frame, dark grass, deep blue sky, dark tree line. Left third of the frame very dark and empty. Moody low-key exposure. Absolutely no people, no text, no letters, no numbers, no logos, no emblem on the flag, no advertising boards.
- **P6:** Cinematic photograph of an empty, quiet amateur football changing room in the evening: a simple wooden bench and empty coat hooks in the right half of the frame, one plain unbranded white football under the bench, soft warm light from a small window, deep shadows. Left third of the frame very dark and empty. Calm, low-key exposure. Absolutely no people, no jerseys with numbers, no text, no letters, no numbers, no logos, no posters, no signs.
- **P7:** Cinematic photograph of a resting amateur football pitch at twilight with the floodlights switched off: an empty goal with its net in the right half of the frame, frosty dark grass, faint white lines, calm deep blue sky with a last warm glow on the horizon behind dark trees. Left third of the frame very dark and empty. Quiet off-season mood, low-key exposure. Absolutely no people, no ball, no text, no letters, no numbers, no logos, no banners.

Die Originale (1536 × 1024, PNG) liegen in der privaten Figma-Datei `KzWkuyLrae281xprgJzNxA` („TeamKompass – Bildpool
Motive“) im Figma-Team des Product Owners. Jedes Bild wurde angesehen: keine Menschen, keine Schrift, keine Logos, keine
Wappen.

**Nutzungsrecht:** Die sieben neuen Motive wurden mit dem Figma-Konto des Product Owners erzeugt; für die Nutzung gelten
die Bedingungen von Figma für KI-Funktionen. Beim ersten Motiv ist nicht festgehalten, wer es mit welchem Konto erzeugt
hat; der Product Owner hat die Verwendung am 23.12.2026 freigegeben.

## Das erste Motiv (`training-pitch`)

Bildfüllung der Karten „Nächster Termin“ (Knoten 7:118 im Bildschirm 7:112) und „Kaderstatus“ (15:385 im Bildschirm
15:222) der Figma-Datei `4iguOOGSJalBiPga6brL0g`; in beiden dasselbe Bild (1200 × 896, PNG). Die Originaldatei trug die
Angaben „Made with Google AI“, die Herkunftsart `trainedAlgorithmicMedia` (IPTC/XMP) und einen Herkunftsnachweis (C2PA).

- **Marke entfernt:** Auf dem Ball standen ein Logo (drei Streifen, wie bei adidas) und zwei Schriftzüge. Beide Felder
  wurden aus der umliegenden Ballfarbe aufgefüllt. Sonst ist das Motiv unverändert.
- **Ausschnitt 5 : 3**, mittig (Zeilen 88 bis 807).
- Hinten stehen zwei unscharfe gelbe Figuren, der Form nach Trainingsdummys.

## Auswahl und Anzeige

Pools und Regeln stehen in `angular/src/app/core/motif/coach-motif.ts`, die Ziehung in `coach-motif.service.ts`, die
Anzeige in `angular/src/app/ui/coach-backdrop/` (`tk-coach-backdrop`).

| Anlass | Pool |
| --- | --- |
| Training | 3 Motive (`training-…`) |
| Kader | dieselben 3 wie Training |
| Spieltag | 3 Motive (`matchday-…`) |
| Pause | 2 Motive (`break-…`) |
| ohne Anlass | keines, neutrale dunkle Fläche |

- Jede Karte bekommt ein **zufälliges** Bild ihres Pools und behält es, solange die App läuft (auch bei Seitenwechsel
  und neuen Daten). Neu gezogen wird beim nächsten Öffnen oder Neuladen.
- Zwei nacheinander vergebene Karten desselben Pools bekommen nicht dasselbe Bild. Über das Neuladen hinweg wird nichts
  gemerkt (nichts wird auf dem Gerät gespeichert); dasselbe Bild kann dann wieder kommen.
- Ein gezeigter Termin geht vor: Fällt er in eine Pause, passt das Motiv trotzdem zum Termin.
- Lässt sich eine Datei nicht laden, bleibt die neutrale dunkle Fläche.
- Über jedem Bild liegt ein dunkler Verlauf, der weiße Schrift auch über hellen Stellen lesbar hält (mindestens
  4,5 : 1, `tests/coach-images.test.mjs`). Er ist rechts dunkler als im Figma-Entwurf; dafür hellt die Anzeige die
  Bilder etwas auf (`brightness(1.4)`). Die Dateien selbst bleiben unverändert.
- Breite Karten am Rechner zeigen nur einen Streifen des Bildes. Wo er liegt, steht je Motiv in `coach-motif.ts`
  (Blickpunkt in Prozent).

**Neues Motiv:** nur Bilder mit geklärtem Nutzungsrecht, ohne erkennbare Personen (sonst nur mit Freigabe), ohne
Texte und Logos. Dateien als `<name>-{720,1200}.{avif,webp}` ablegen, in `coach-motif.ts` in den Pool eintragen und
diese Seite ergänzen (beim Eintragen den Blickpunkt für breite Karten mitgeben). `tests/coach-images.test.mjs` prüft Größe (höchstens 200 KB), Zusatzdaten, Vollständigkeit und
Dokumentation.

## Exportweg

1. Originalbild laden (Download-Adresse des Bildwerkzeugs bzw. beim ersten Motiv „Assets herunterladen“, `rawImages`),
   kein Bildschirmfoto der Karte.
2. Ansehen; Marken und Schrift entfernen oder das Bild verwerfen.
3. Varianten lokal mit Python und Pillow erzeugen (kein Teil der App):

```python
# 5 : 3; TOP ist die erste Zeile des Ausschnitts: cones 80, balls 70, goal 40, centre 70, corner 70, locker 80, winter 60
crop = image.crop((0, TOP, 1536, TOP + 922))          # image: Original als RGB; training-pitch: (0, 88, 1200, 808)
for width in (720, 1200):
    variant = crop.resize((width, width * 3 // 5), Image.LANCZOS)
    variant.info = {}                                 # keine Zusatzdaten mitschreiben
    variant.save(f"{name}-{width}.webp", quality=82, method=6)
    variant.save(f"{name}-{width}.avif", quality=62, speed=2)
```

Größen je Datei: 8 bis 26 KB (720) und 21 bis 77 KB (1200).

Der Service Worker lädt ein Bild erst, wenn eine Karte es zeigt (Gruppe `coach-images` in `angular/ngsw-config.json`),
nicht beim Start und nicht den ganzen Pool auf Vorrat.
