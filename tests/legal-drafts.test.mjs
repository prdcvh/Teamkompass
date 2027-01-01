// SCRUM-502: Die Rechtstext-Entwuerfe muessen die Gesundheitsdaten aus dem Check-in nennen - Befinden und
// Beschwerden (mit Koerperstelle und Staerke) - passend zu angular/src/app/core/player/consent.ts.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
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

// SCRUM-508: Alle Datenarten und Rollen, die die App kennt, stehen in den Entwuerfen.
const ALL_TEXTS = [...DRAFTS, "docs/legal/avv.md", "docs/legal/README.md"];

test("SCRUM-508: Alle Entwürfe nennen die neuen Datenarten und den Vereinsadmin", async () => {
  const words = ["Reife-Kompass", "Geschlecht", "Wachstumsspitze", "Wachstum und Belastung", "eobachtungen",
    "Selbsteinschätzung", "Anstrengung", "inheiten außerhalb", "eldtests", "Lernpfade", "Situationsrätsel", "Taktikszenen",
    "Befinden", "Beschwerden", "Rangliste", "Vereinsadmin", "Vereinsvergleich"];
  for (const path of ALL_TEXTS) {
    const text = await read(path);
    for (const word of words) assert.ok(text.includes(word), `${path}: „${word}“ fehlt`);
    assert.match(text, /Zu-(\/| und )Absagen/, `${path}: Zu-/Absagen fehlen`);
    assert.match(text, /(Größe|Körpergröße)(\*\*)? von Mutter/, `${path}: Größe der Eltern fehlt`);
  }
});

test("SCRUM-508: Die Eltern-Vorlage trennt den Reife-Kompass und die eigene Körpergröße der Eltern ab", async () => {
  const text = await read("docs/legal/einwilligung-eltern.md");
  assert.match(text, /- \[ \] \*\*d\)\*\* Reife-Kompass/);
  assert.equal(text.match(/- \[ \] Ich bin mit der Speicherung \*\*meiner eigenen Körpergröße\*\* einverstanden/g)?.length, 2);
});

test("SCRUM-508: Offene Entscheidungen sind sichtbar markiert und die Altersangabe stimmt mit der App überein", async () => {
  for (const path of DRAFTS) assert.match(await read(path), /OFFEN/, path);
  const quote = /Bei Spielern unter 16 Jahren geben die Eltern die Einwilligung, ab 16 geben sie Spieler und Eltern gemeinsam\./;
  assert.match(await read("docs/legal/einwilligung-eltern.md"), quote);
  assert.match(await read("angular/src/app/core/player/consent.ts"), quote);
});

test("SCRUM-508: Jeder Entwurf bleibt als Entwurf gekennzeichnet, keine erfundene Aufbewahrungs-Einstellung", async () => {
  const files = (await readdir(new URL("../docs/legal/", import.meta.url))).filter((name) => name.endsWith(".md"));
  assert.ok(files.length >= 6);
  for (const name of files) {
    const text = await read(`docs/legal/${name}`);
    assert.match(text.slice(0, 600), /entwurf, keine rechtsberatung[.,]\s+vor (jeder )?nutzung anwaltlich prüfen/i, name);
    assert.doesNotMatch(text, /Aufbewahrungsdauer/, name);
  }
});
