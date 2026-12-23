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

test("Jedes eingetragene Motiv liegt mit allen Größen und Formaten in der App", () => {
  const names = [...motifs.matchAll(/coachImage\('([a-z0-9-]+)'\)/g)].map((match) => match[1]);
  assert.ok(names.length > 0, "kein Motiv gefunden");
  for (const name of names) {
    for (const file of ["720.avif", "720.webp", "1200.avif", "1200.webp"]) assert.ok(files.includes(`${name}-${file}`), `${name}-${file} fehlt`);
  }
  for (const file of files) assert.ok(names.includes(file.replace(/-\d+\.\w+$/, "")), `${file} gehört zu keinem Motiv`);
});

test("Keine externen Bildadressen in Auswahl und Anzeige", async () => {
  for (const path of ["angular/src/app/core/motif/coach-motif.ts", "angular/src/app/ui/coach-backdrop/coach-backdrop.ts", "angular/src/app/ui/coach-backdrop/coach-backdrop.css"]) {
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
