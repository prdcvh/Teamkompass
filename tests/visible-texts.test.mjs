// Wächter für die sichtbaren Texte (SCRUM-339): Technik-Wörter, abgelöste Begriffe und Pluszeichen kommen nicht zurück.
// Die Begriffe stehen in docs/wortliste.md, Spalte „Nicht mehr verwenden“.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { codeTexts, templateTexts, visibleTexts } from "./visible-texts-lib.mjs";

const glossary = await readFile(new URL("../docs/wortliste.md", import.meta.url), "utf8");
const retired = glossary
  .split("\n")
  .filter((line) => line.startsWith("| ") && line.split("|").length === 5)
  .flatMap((line) => [...line.split("|")[3].matchAll(/„([^“]+)“/g)].map((match) => match[1]));

const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const RETIRED = new RegExp(`(?<![\\p{L}\\d])(${retired.sort((a, b) => b.length - a.length).map(escape).join("|")})(?![\\p{L}\\d])`, "u");
/** Dateiendungen und zusammengesetzte Technik-Wörter, die als ganzes Wort nicht zu fassen sind. */
const TECHNICAL = /\.(ics|json)\b|\bCloud|\b[Ss]ynchron|permission-denied|\bfirestore\b/;

/** Begründete Ausnahmen: genau diese Stelle, genau dieser Text. */
const ALLOWED = [
  // Dateiendung, damit man die richtige Datei erkennt – steht hinter dem „?“.
  { file: "pages/events/schedule-import-dialog.html", text: "Kalenderdatei (Endung .ics)," },
  // Dateiname des Kalenders.
  { file: "core/events/ical.ts", text: "teamkompass-….ics" },
  // Fehlercode zum Weitergeben, nur für Trainer; der Satz davor sagt, was zu tun ist (SCRUM-235).
  { file: "core/auth/auth-errors.ts", text: "Zugriff verweigert. Bitte lade die Seite neu. Hilft das nicht, sind die Zugriffsrechte der App noch nicht aktuell (Fehlercode: permission-denied)." },
];

const isAllowed = (entry) => ALLOWED.some((rule) => rule.file === entry.file && rule.text === entry.text);
/** Im Code sind einzelne Wörter meist Schlüssel (`permission-denied`, `syncing`); Texte beginnen groß oder haben Leerzeichen. */
const isText = (entry) => entry.file.endsWith(".html") || entry.button || /\s|^\p{Lu}/u.test(entry.text);
const forbidden = (entry) => isText(entry) && (RETIRED.test(entry.text) || TECHNICAL.test(entry.text)) && !isAllowed(entry);
/** Pluszeichen vor einem Wort. Punkte wie „+3“ und der reine Notiz-Marker „+“ (mit Vorlesetext) sind keine Beschriftung. */
const plusLabel = (entry) => /^\+\s*[\p{L}…]/u.test(entry.text) && !(entry.file === "pages/live/live.html" && entry.text === "+…");
const show = (entries) => entries.map((entry) => `${entry.file}:${entry.line} „${entry.text}“`).join("\n");

const texts = await visibleTexts();

test("Wortliste: Tabelle ist lesbar und nennt die Technik-Wörter", () => {
  for (const word of ["Cloud", "JSON", "ICS", "ID", "Team-ID", "Dashboard", "Zwischenspeicher"]) assert.ok(retired.includes(word), `„${word}“ fehlt in docs/wortliste.md`);
});

test("Sichtbare Texte enthalten keine Technik-Wörter und keine abgelösten Begriffe", () => {
  assert.ok(texts.length > 3000, `nur ${texts.length} Texte gefunden – liest der Wächter noch alle Vorlagen?`);
  const hits = texts.filter(forbidden);
  assert.equal(hits.length, 0, `Bitte nach docs/wortliste.md umformulieren:\n${show(hits)}`);
});

test("Knöpfe und Links tragen kein Pluszeichen im Text", () => {
  const hits = texts.filter(plusLabel);
  assert.equal(hits.length, 0, `Bitte nur die Tätigkeit nennen („Spieler anlegen“):\n${show(hits)}`);
});

test("Jede Ausnahme wird noch gebraucht", () => {
  for (const rule of ALLOWED) assert.ok(texts.some((entry) => entry.file === rule.file && entry.text === rule.text), `überflüssig: ${rule.file} „${rule.text}“`);
});

test("Der Wächter findet Verstöße in Vorlagen, Attributen, Ausdrücken und Code", () => {
  const html = (source) => templateTexts(source, "x.html").map((entry) => ({ file: "x.html", ...entry }));
  const code = (source) => codeTexts(source, "x.ts").map((entry) => ({ file: "x.ts", ...entry }));
  assert.equal(html("<h2>Bundesland (Cloud, für das Team)</h2>").filter(forbidden).length, 1);
  assert.equal(html("<p>Team-ID {{ id() }}</p>").filter(forbidden).length, 1);
  assert.equal(html("<input placeholder='Datei (JSON)' />").filter(forbidden).length, 1);
  assert.equal(html("@if (a) { <b>{{ a ? 'Dashboard' : 'Start' }}</b> }").filter(forbidden).length, 1);
  assert.equal(html("<button tkButton (click)='a()'>+ Spieler anlegen</button>").filter(plusLabel).length, 1);
  assert.equal(html("<a tkButton>+ {{ label() }}</a>").filter(plusLabel).length, 1);
  assert.equal(code("const label = `Cloud synchronisiert ${time}`;").filter(forbidden).length, 1);
  assert.equal(code("@Component({ template: `<p>Lokale Daten</p>` }) class A {}").filter(forbidden).length, 1);
  // Kein Fehlalarm: Kommentare, Klassen, Vergleiche, Schlüssel, Meldungen für Entwickler, Wortteile.
  assert.deepEqual(html("<!-- Cloud --><p class='cloud' id='ID'>{{ state() === 'Cloud' ? 'Gut' : 'Idee' }}</p>").filter(forbidden), []);
  assert.deepEqual(code("// Cloud\nif (code === 'permission-denied') console.warn('Firestore fehlt'); state.set('syncing');").filter(forbidden), []);
});
