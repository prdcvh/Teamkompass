# Bildpool für Termin- und Kaderkarten

Stand: SCRUM-486. Die Bilder liegen unter `angular/public/assets/coach/` und werden mit der App ausgeliefert. Es gibt
keine fremden Bildadressen und keinen Aufruf eines Bild- oder KI-Dienstes, während die App läuft.

## Quelle und Nutzungsrecht

| Motiv | Dateien | Quelle |
| --- | --- | --- |
| Fußballplatz am Abend mit Ball | `training-{720,1200}.{avif,webp}` | Figma-Datei des Product Owners `4iguOOGSJalBiPga6brL0g`, Bildfüllung der Karten „Nächster Termin“ (Knoten 7:118 im Bildschirm 7:112) und „Kaderstatus“ (15:385 im Bildschirm 15:222); in beiden dasselbe Bild (1200 × 896, PNG) |

**Das Bild ist mit KI erzeugt.** Die Originaldatei trug die Angaben „Made with Google AI“, die Herkunftsart
`trainedAlgorithmicMedia` (IPTC/XMP) und einen Herkunftsnachweis (C2PA) von Google.

**Nutzungsrecht:** Belegt ist nur, dass das Bild aus der Figma-Datei des Product Owners stammt und das Motiv in
SCRUM-486 als freigegeben bezeichnet ist. Wer es mit welchem Konto und zu welchen Nutzungsbedingungen erzeugt hat,
ist nirgends festgehalten. **Offen (Frage an den PO).**

## Änderungen am Original

- **Marke entfernt:** Auf dem Ball standen ein Logo (drei Streifen, wie bei adidas) und zwei Schriftzüge. Beide Felder
  wurden aus der umliegenden Ballfarbe aufgefüllt. Sonst ist das Motiv unverändert.
- **Ausschnitt 5 : 3**, mittig (Zeilen 88 bis 807). Das deckt ab, was die beiden Figma-Karten zeigen. Am Rechner (ab 900 px) schneidet der Baustein breite Karten tiefer aus, damit der Ball
  sichtbar bleibt.
- **Zusatzdaten entfernt**, auch die KI-Kennzeichnung in der Datei. Dass das Bild KI-erzeugt ist, steht deshalb hier.
- Zu sehen sind keine erkennbaren Personen (hinten zwei unscharfe gelbe Figuren, der Form nach Trainingsdummys), keine
  lesbaren Texte und keine Beispieldaten.

## Zuordnung

Die Auswahl steht in `angular/src/app/core/motif/coach-motif.ts` (`coachMotif`), die Anzeige in
`angular/src/app/ui/coach-backdrop/` (`tk-coach-backdrop`).

| Anlass | Bild |
| --- | --- |
| Training | Platz am Abend |
| Kader | Platz am Abend |
| Spieltag | noch keines, neutrale dunkle Fläche |
| Pause | noch keines, neutrale dunkle Fläche |
| ohne Anlass | neutrale dunkle Fläche |

Ein gezeigter Termin geht vor: Fällt er in eine Pause, passt das Motiv trotzdem zum Termin. Lässt sich eine Datei nicht
laden, bleibt ebenfalls die neutrale Fläche.

**Neues Motiv:** nur Bilder mit geklärtem Nutzungsrecht, ohne erkennbare Personen (sonst nur mit Freigabe), ohne
Texte und Logos. Dateien als `<name>-{720,1200}.{avif,webp}` ablegen, in `coach-motif.ts` eintragen und diese Seite
ergänzen. `tests/coach-images.test.mjs` prüft Größe (höchstens 200 KB), Zusatzdaten und Vollständigkeit.

## Exportweg

1. Originalbild der Füllung aus Figma laden (Figma-Werkzeug „Assets herunterladen“, `rawImages`), kein Bildschirmfoto
   der Karte.
2. Marken und Schrift entfernen (oben beschrieben).
3. Varianten lokal mit Python und Pillow erzeugen (kein Teil der App):

```python
crop = image.crop((0, 88, 1200, 808))                 # image: Original als RGB
for width in (720, 1200):
    variant = crop.resize((width, width * 3 // 5), Image.LANCZOS)
    variant.info = {}                                 # keine Zusatzdaten mitschreiben
    variant.save(f"training-{width}.webp", quality=82, method=6)
    variant.save(f"training-{width}.avif", quality=62, speed=2)
```

Größen: AVIF rund 18 KB (720) und 37 KB (1200), WebP rund 21 KB und 45 KB.

Der Service Worker lädt die Bilder erst, wenn eine Karte sie zeigt (Gruppe `coach-images` in
`angular/ngsw-config.json`), nicht beim Start.
