// SCRUM-252: Reifedaten (Groesse der Eltern, Geschlecht fuer die Formel, abgeleiteter Reifestand, Bio-Banding) bleiben
// in Trainer-/Medizin-Ansichten. Dieser Test listet jede App-Datei, die die Reife-Module einbindet oder die Sammlung
// "maturity" anspricht, und vergleicht sie mit einer festen Liste. Kommt eine neue Stelle dazu (Export, Suche,
// Spielerkarte, Rangliste, Noten/Punkte, Scout-Ansicht ...), schlaegt der Test fehl: dann bewusst pruefen, ob die
// Stelle die Rollen- und Widerrufsregeln aus docs/legal/reife-kompass.md einhaelt, und die Liste hier ergaenzen.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../angular/src/app/", import.meta.url));
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

async function sourceFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "testing") out.push(...(await sourceFiles(path)));
    } else if ((entry.name.endsWith(".ts") && !entry.name.endsWith(".spec.ts")) || entry.name.endsWith(".html")) {
      out.push(path);
    }
  }
  return out;
}

const MATURITY_IMPORT = /from '[^']*\/(maturity|maturity\.api|maturity\.service|bio-banding|bio-banding\.service|maturity-card|growth-spurt|growth-spurt-entry)'/;
const MATURITY_PATH = /'maturity'/;

// Erlaubte Stellen und warum (das Rechen-Modul core/records/maturity.ts selbst bindet sich nicht ein).
const ALLOWED = {
  "core/alerts/alert-rules.ts": "Hinweis Einwilligung widerrufen (SCRUM-304): zaehlt uebrig gebliebene Reife-Angaben nur als Loeschaufgabe, kein Inhalt im Hinweis",
  "core/alerts/alerts.service.ts": "laedt maturity/parents nur fuer Trainer und nur fuer Spieler mit widerrufener Einwilligung (SCRUM-304)",
  "core/firebase/maturity.api.ts": "Lesen/Schreiben/Loeschen des Dokuments maturity/parents",
  "core/analysis/development-view.ts": "Entwicklungsansicht (SCRUM-258), rechnet ueber maturityInputsForCalculation, nur Zaehlungen, keine Namen",
  "core/analysis/development-view.service.ts": "nur Trainer, ohne widerrufene Spieler",
  "core/firebase/players.api.ts": "Spieler loeschen loescht maturity mit",
  "core/records/maturity.ts": "Angaben aus maturity/parents, liest auch die Wachstumsspitze (SCRUM-388)",
  "core/records/maturity.service.ts": "nur Trainer/Medizin",
  "core/records/maturity-data.ts": "einmaliges Lesen der Angaben und Messwerte fuer Bio-Banding, Entwicklungsansicht und Team-Vergleich (deren Rollen gelten)",
  "core/records/maturity-comparison.ts": "Team-Vergleich (SCRUM-386), rechnet ueber maturityInputsForCalculation, nur erteilte Einwilligung",
  "core/records/maturity-comparison.service.ts": "nur Trainer/Medizin, nur Spieler mit erteilter Einwilligung",
  "core/records/maturity-assessment.ts": "Erklaerung der Einordnung (SCRUM-256), rechnet nur mit den Angaben aus maturityInputsForCalculation",
  "core/records/bio-banding.ts":"Vorschlag, rechnet ueber maturityInputsForCalculation",
  "core/records/bio-banding.service.ts": "nur Trainer/Medizin, ohne widerrufene Spieler",
  "core/firebase/event-blocks.ts": "nur der Pfadname: zaehlt beim Einspielen die Spieler je Schreibblock (SCRUM-578), liest keine Angaben",
  "core/export/backup-import.ts": "Sicherung einspielen (SCRUM-280, PO 04.11.2026): Reife-Angaben zurueckschreiben, nur Trainer, Widerruf ohne Groessen",
  "core/export/backup-check.ts": "Sicherung einspielen: prueft nur den Aufbau des Abschnitts Reife-Angaben in der Datei (aus backup-import.ts ausgelagert, SCRUM-274)",
  "core/export/revoked-consent.ts": "Sicherung einspielen (SCRUM-416): Widerruf in der Datenbank – Reife-Angaben ohne Groessen der Eltern, fremde Vereine gar nicht",
  "core/export/export.ts": "Datensicherung (SCRUM-280, PO 04.11.2026): Reife-Angaben je Spieler, Export nur fuer Trainer",
  "core/export/export-reports.ts": "Datensicherung (nur Trainer): Lesen der Angaben je Spieler, unveraendert aus pages/export/export.ts verschoben (Zeilengrenze, SCRUM-576); keine Auswertung und kein Bericht",
  "core/export/backup-coverage.ts": "Liste, was die Datensicherung abdeckt (SCRUM-576): nennt nur den Pfad players/*/maturity, liest und schreibt keine Daten",
  "pages/export/export.ts": "liest die Reife-Angaben fuer Sicherung und Einspielen (nur Trainer)",
  "pages/event-rating/event-details.ts": "Bio-Banding bei Trainings, nur Trainer/Medizin",
  "pages/team-analysis/development-view-card.ts": "nur Trainer; Hinweistext zum Team-Vergleich (SCRUM-386)",
  "pages/profile/maturity-card.ts": "Karte im Profil, nur Trainer/Medizin",
  "pages/profile/growth-spurt-entry.ts": "Wachstumsspitze von Hand (SCRUM-388) in der Karte, nur Trainer/Medizin",
  "pages/profile/maturity-explanation.ts": "Erklaerung in der Karte (SCRUM-256), bekommt die fertige Einschaetzung von der Karte",
  "pages/profile/profile-extras.ts":"bindet die Karte ein",
  "pages/profile/consent-panel.ts": "Aufgabe Gesundheitsdaten pruefen und loeschen (nur Trainer)"
};

test("Reifedaten werden nur an den bekannten Stellen verwendet (Datensicherung nur fuer Trainer, keine Suche, keine Noten/Punkte)", async () => {
  const found = [];
  for (const file of await sourceFiles(root)) {
    const text = await readFile(file, "utf8");
    // Team-Vergleich (SCRUM-386): seine Module zählen mit.
    const comparison = /from '[^']*\/(maturity-data|maturity-comparison|maturity-comparison\.service)'/.test(text);
    if (comparison || MATURITY_IMPORT.test(text) || MATURITY_PATH.test(text)) found.push(relative(root, file).split("\\").join("/"));
  }
  assert.deepEqual(found.sort(), Object.keys(ALLOWED).sort());
});

test("Profil-PDF, Suche und Spielerkarte kennen keine Reifedaten (die Datensicherung ausgenommen, SCRUM-280)", async () => {
  for (const path of [
    "angular/src/app/core/shell/search.ts",
    "angular/src/app/core/profile/profile-report.ts",
    "angular/src/app/core/player/consent-card.service.ts"
  ]) {
    const text = await read(path);
    for (const word of ["maturity", "motherHeight", "fatherHeight", "parentsConsent", "bioBand", "growthSpurt"]) {
      assert.ok(!text.includes(word), `${path} enthaelt ${word}`);
    }
  }
});

test("Regeln: maturity nur fuer Trainer und Medizin, Widerruf sperrt neue Groessen der Eltern", async () => {
  const rules = await read("firestore.rules");
  const block = rules.slice(rules.indexOf("match /maturity/{docId}"), rules.indexOf("match /selfReports/{eventId}"));
  assert.match(block, /allow read: if isTrainer\(\) \|\| \(isPhysio\(\) && !consentRevoked\(playerId\)\);/);
  assert.match(block, /!revokedAfterWrite\(\) \|\| noParentHeights\(request\.resource\.data\)/);
  assert.match(block, /parentsConsentRecordOk\(request\.resource\.data\)/);
  assert.ok(!/collectionGroup|\{path=\*\*\}\/maturity/.test(rules.replace(/\/\/.*$/gm, "")), "kein collectionGroup-Zugriff auf maturity");
});

test("Entwicklungsansicht (SCRUM-258): nur Trainer, Widerruf und Rechenweg ueber die gemeinsamen Funktionen", async () => {
  const logic = await read("angular/src/app/core/analysis/development-view.ts");
  const service = await read("angular/src/app/core/analysis/development-view.service.ts");
  assert.match(logic, /maturityInputsForCalculation\(/);
  assert.match(logic, /assessMaturity\(/);
  assert.match(logic, /isConsentRevoked\(player\)/);
  assert.match(service, /role\(\) === 'trainer'/);
  assert.ok(!/physio/.test(service), "Medizin bekommt die Teamauswertung nicht");
  assert.match(service, /\.filter\(\(player\) => !isConsentRevoked\(player\)\)/);
});

test("Team-Vergleich (SCRUM-386): nur Trainer/Medizin lesen Werte anderer, nur mit erteilter Einwilligung", async () => {
  const logic = await read("angular/src/app/core/records/maturity-comparison.ts");
  const service = await read("angular/src/app/core/records/maturity-comparison.service.ts");
  assert.match(logic, /consentStatus !== 'granted'/);
  assert.match(logic, /maturityInputsForCalculation\(/);
  assert.match(service, /role\(\) === 'trainer' \|\| this\.session\.role\(\) === 'physio'/);
  assert.match(service, /if \(!this\.visible\(\)\) return;/);
  assert.match(service, /consentStatus === 'granted'/);
});

test("Hinweise (SCRUM-304): Reife-Angaben nur fuer Trainer und nur bei widerrufener Einwilligung laden", async () => {
  const service = await read("angular/src/app/core/alerts/alerts.service.ts");
  assert.match(service, /this\.audience\(\) === 'trainer' \? this\.squad\.players\(\)\.filter\(\(player\) => player\.consentStatus === 'revoked'\)/);
});

test("Wachstumsspitze (SCRUM-388): das Speichern der Angaben schreibt genau die Angaben-Felder der Regeln, nie growthSpurt", async () => {
  const code = await read("angular/src/app/core/records/maturity.ts");
  const rules = await read("firestore.rules");
  const list = (text) => [...text.matchAll(/'([A-Za-z]+)'/g)].map((match) => match[1]).sort();
  const fields = list(code.slice(code.indexOf("MATURITY_PARENT_FIELDS = ["), code.indexOf("] as const", code.indexOf("MATURITY_PARENT_FIELDS = ["))));
  const block = rules.slice(rules.indexOf("function parentsWrite()"), rules.indexOf("growthSpurtKept()\n", rules.indexOf("function parentsWrite()")));
  const allowed = list(block.slice(block.indexOf("hasOnly([")));
  assert.deepEqual([...fields, "growthSpurt"].sort(), allowed);
});
