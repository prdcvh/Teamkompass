// SCRUM-502: Die Rechtstext-Entwuerfe muessen die Gesundheitsdaten aus dem Check-in nennen - Befinden und
// Beschwerden (mit Koerperstelle und Staerke) - passend zu angular/src/app/core/player/consent.ts.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const DRAFTS = ["docs/legal/datenschutzerklaerung.md", "docs/legal/einwilligung-eltern.md"];

test("Beide Entwürfe nennen Befinden und Beschwerden mit Stelle und Stärke", async () => {
  for (const path of DRAFTS) {
    const text = await read(path);
    const words = ["Befinden", "Müdigkeit", "Schlaf", "Muskelkater", "Stress", "Beschwerden", "Schmerzen", "Krankheit",
      "Körperstelle", "Stärke", "0 bis 10", "Zusatz-Einwilligung", "Medizin", "automatisch", "gelöscht", "vor Nutzung anwaltlich prüfen"];
    for (const word of words) assert.ok(text.includes(word), `${path}: „${word}“ fehlt`);
  }
});

test("Die Eltern-Vorlage hat für Beschwerden ein eigenes Ankreuzfeld", async () => {
  const text = await read("docs/legal/einwilligung-eltern.md");
  assert.match(text, /- \[ \] \*\*c\)\*\* Frage nach Schmerzen oder Krankheit/);
});
