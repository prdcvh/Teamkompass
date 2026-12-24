// Wächter für den Bildpool (SCRUM-486, docs/bildpool.md): Bilder klein, ohne Zusatzdaten, nur aus der eigenen App,
// und erst geladen, wenn eine Karte sie zeigt.
import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import test from "node:test";

const url = (path) => new URL(`../${path}`, import.meta.url);
const folder = "angular/public/assets/coach";
const files = await readdir(url(folder));
const motifs = await readFile(url("angular/src/app/core/motif/coach-motif.ts"), "utf8");

test("Jedes Bild im Pool ist AVIF oder WebP und höchstens 200 KB groß", async () => {
  assert.ok(files.length > 0, "keine Bilder gefunden");
  for (const name of files) {
    assert.match(name, /-(720|1200)\.(avif|webp)$/);
    const { size } = await stat(url(`${folder}/${name}`));
    assert.ok(size > 1024 && size <= 200 * 1024, `${name}: ${size} Byte`);
  }
});

test("Die Bilder tragen keine Zusatzdaten (EXIF, XMP, IPTC, Herkunftsnachweis)", async () => {
  for (const name of files) {
    const text = (await readFile(url(`${folder}/${name}`))).toString("latin1");
    assert.doesNotMatch(text, /Exif|<x:xmpmeta|photoshop:|c2pa|jumbf/i, name);
  }
});

const names = [...motifs.matchAll(/coachImage\('([a-z0-9-]+)',/g)].map((match) => match[1]);

test("Jedes eingetragene Motiv liegt mit allen Größen und Formaten in der App", () => {
  assert.ok(names.length >= 8, `nur ${names.length} Motive eingetragen`);
  assert.equal(new Set(names).size, names.length, "Motiv doppelt eingetragen");
  for (const name of names) {
    for (const file of ["720.avif", "720.webp", "1200.avif", "1200.webp"]) assert.ok(files.includes(`${name}-${file}`), `${name}-${file} fehlt`);
  }
  for (const file of files) assert.ok(names.includes(file.replace(/-\d+\.\w+$/, "")), `${file} gehört zu keinem Motiv`);
});

test("Jedes Motiv ist mit Herkunft dokumentiert", async () => {
  const doc = await readFile(url("docs/bildpool.md"), "utf8");
  for (const name of names) assert.ok(doc.includes(`\`${name}\``), `${name} fehlt in docs/bildpool.md`);
});

const luminance = (channels) => {
  const [r, g, b] = channels.map((value) => (value / 255 <= 0.03928 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const channels = (hex) => hex.match(/[0-9a-f]{2}/gi).map((pair) => parseInt(pair, 16));

// Unabhängig vom Bild: Selbst über einem rein weißen Bildpunkt muss die weiße Schrift 4,5 : 1 erreichen. Zwischen zwei
// Stützstellen des Verlaufs ändert sich die Deckung gleichmäßig, deshalb reicht es, die Stützstellen zu prüfen.
test("Der Verlauf hält weiße Schrift über jedem Bild bei mindestens 4,5 : 1", async () => {
  const css = await readFile(url("angular/src/app/ui/coach-backdrop/coach-backdrop.css"), "utf8");
  const gradients = [...css.matchAll(/linear-gradient\(([^;]+)\);/g)].map((match) => match[1]);
  assert.equal(gradients.length, 2, "Verläufe für große und kompakte Karte erwartet");
  for (const gradient of gradients) {
    const stops = [...gradient.matchAll(/#([0-9a-f]{8})/gi)].map((match) => match[1].match(/../g).map((hex) => parseInt(hex, 16)));
    assert.ok(stops.length >= 2, gradient);
    assert.doesNotMatch(gradient, /transparent|rgb|var\(/, "nur Farben mit Deckung (#rrggbbaa), sonst prüft dieser Test sie nicht");
    for (const [r, g, b, a] of stops) {
      const overWhite = [r, g, b].map((value) => value * (a / 255) + 255 * (1 - a / 255));
      const ratio = 1.05 / (luminance(overWhite) + 0.05);
      assert.ok(ratio >= 4.5, `${gradient}: ${ratio.toFixed(2)} : 1`);
    }
  }
});

// SCRUM-487: Farbige Statusschrift steht auf dem dunklen Feld der Hero-Karte. Ungünstigster Fall wieder ein weißer Bildpunkt,
// darüber die schwächste Stelle des Verlaufs, darüber das Feld.
test("Statusfarben auf dem Feld der Hero-Karte erreichen über jedem Bild 4,5 : 1", async () => {
  const css = await readFile(url("angular/src/app/ui/coach-backdrop/coach-backdrop.css"), "utf8");
  const tokens = await readFile(url("angular/src/styles/tokens.css"), "utf8");
  const token = (name) => channels(tokens.match(new RegExp(`--tk-photo-${name}: #([0-9a-f]+);`))[1]);
  const over = ([r, g, b, a], below) => [r, g, b].map((value, i) => value * (a / 255) + below[i] * (1 - a / 255));
  const stops = [...css.matchAll(/#([0-9a-f]{8})/gi)].map((match) => channels(match[1]));
  assert.ok(stops.length >= 4);
  for (const stop of stops) {
    const panel = luminance(over(token("panel"), over(stop, [255, 255, 255])));
    for (const name of ["green", "amber", "red", "blue", "neutral"]) {
      const ratio = (luminance(token(name)) + 0.05) / (panel + 0.05);
      assert.ok(ratio >= 4.5, `${name}: ${ratio.toFixed(2)} : 1`);
    }
  }
});

test("Keine externen Bildadressen in Auswahl und Anzeige", async () => {
  for (const path of ["angular/src/app/core/motif/coach-motif.ts", "angular/src/app/core/motif/coach-motif.service.ts", "angular/src/app/ui/coach-backdrop/coach-backdrop.ts", "angular/src/app/ui/coach-backdrop/coach-backdrop.css"]) {
    assert.doesNotMatch(await readFile(url(path), "utf8"), /https?:\/\/|['"`(]\/\//, path);
  }
});

test("Der Service Worker lädt die Motive erst bei Bedarf, auch AVIF bleibt danach verfügbar", async () => {
  const { assetGroups } = JSON.parse(await readFile(url("angular/ngsw-config.json"), "utf8"));
  const index = assetGroups.findIndex((group) => group.resources.files.includes("/assets/coach/**"));
  assert.ok(index >= 0, "eigene Gruppe für die Motive fehlt");
  assert.equal(assetGroups[index].installMode, "lazy");
  assert.equal(assetGroups[index].updateMode, "lazy");
  // Die erste passende Gruppe gewinnt: Keine frühere darf die Bilder beim Start vorladen.
  for (const group of assetGroups.slice(0, index)) assert.ok(group.resources.files.every((pattern) => !/webp|avif|assets|\/\*\*$/.test(pattern)), group.name);
});
