// SCRUM-245: Die eigenen Teams (ohne Einwilligungs-Sperre fremder Vereine) stehen zweimal im Repo - in den Regeln
// (isOwnTeam) und in der App (OWN_TEAM_IDS). Beide Listen muessen gleich sein und zu den Team-Builds passen.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const ids = (text) => [...text.matchAll(/'([^']+)'/g)].map((match) => match[1]).sort();

test("Eigene Teams sind in Regeln und App gleich", async () => {
  const rules = await read("firestore.rules");
  const app = await read("angular/src/app/core/player/consent.ts");
  const ruleList = rules.match(/function isOwnTeam\(\) \{\s*return teamId in \[([^\]]*)\];/);
  const appList = app.match(/export const OWN_TEAM_IDS: readonly string\[\] = \[([^\]]*)\];/);
  assert.ok(ruleList, "isOwnTeam() fehlt in firestore.rules");
  assert.ok(appList, "OWN_TEAM_IDS fehlt in consent.ts");
  assert.deepEqual(ids(ruleList[1]), ids(appList[1]));
});

test("Jeder Team-Build gehört zu den eigenen Teams", async () => {
  const app = await read("angular/src/app/core/player/consent.ts");
  const own = ids(app.match(/OWN_TEAM_IDS: readonly string\[\] = \[([^\]]*)\]/)[1]);
  // Alle Environment-Dateien, nicht eine feste Liste: ein neuer Team-Build (wie U19, SCRUM-507) faellt sonst nicht auf.
  const files = (await readdir(new URL("../angular/src/environments/", import.meta.url))).filter((name) => /^environment(\..+)?\.ts$/.test(name));
  assert.ok(files.includes("environment.u19.ts"), "Team-Builds nicht gefunden");
  for (const file of files) {
    const env = await read(`angular/src/environments/${file}`);
    const teamId = env.match(/teamId: '([^']+)'/)[1];
    assert.ok(own.includes(teamId), `${file}: ${teamId} fehlt in OWN_TEAM_IDS`);
  }
});

test("Spieler, Eltern und Medizin lesen bei widerrufener Einwilligung keine Gesundheitsdaten", async () => {
  const rules = await read("firestore.rules");
  for (const path of ["absences", "measurements"]) {
    const block = rules.match(new RegExp(`match /${path}/\\{[a-zA-Z]+\\} \\{([\\s\\S]*?)\\n        \\}`))[1];
    assert.match(block, /!consentRevoked\(playerId\)/, `${path}: Widerruf nicht geprüft`);
    assert.match(block, /mayStoreRecord\(playerId\)/, `${path}: Sperre fehlt (fremde Vereine, Widerruf SCRUM-578)`);
  }
  assert.match(rules, /function mayStoreRecord\(playerId\) \{\s+return mayStoreHealth\(playerId\) && !revokedAfter\(playerId\);/);
  assert.match(rules, /match \/playerCards\/\{playerId\}/);
});

test("Trainerpruefungen Wachstum und Belastung (SCRUM-257): nur Trainer, kein Speichern bei Widerruf, nie aendern", async () => {
  const rules = await read("firestore.rules");
  const block = rules.match(/match \/growthReviews\/\{reviewId\} \{([\s\S]*?)\n        \}/)[1];
  assert.match(block, /allow read: if isTrainer\(\);/);
  assert.match(block, /mayStoreHealth\(playerId\)/);
  assert.match(block, /!consentRevoked\(playerId\)/);
  assert.ok(!/allow (update|write)/.test(block), "Pruefungen duerfen nicht geaendert werden");
});

test("Beobachtungen mit Verhaltensankern (SCRUM-268): nur Trainer lesen, kein Speichern bei Widerruf, nie aendern, nur Quelle Trainer", async () => {
  const rules = await read("firestore.rules");
  const block = rules.match(/match \/behaviorObservations\/\{observationId\} \{([\s\S]*?)\n        \}/)[1];
  assert.match(block, /allow read: if isTrainer\(\);/);
  assert.match(block, /!consentRevoked\(playerId\)/);
  assert.match(block, /request\.resource\.data\.byUid == request\.auth\.uid/);
  assert.match(block, /request\.resource\.data\.source == 'trainer'/);
  assert.ok(!/allow (update|write)/.test(block), "Beobachtungen duerfen nicht geaendert werden");
  assert.ok(!/isClubAdminOfTeam|isScout|isPhysio|isPlayerFor/.test(block), "Nur Trainer duerfen Beobachtungen lesen");
});

test("Selbsteinschaetzung (SCRUM-406): Kriterien und Antworten in Regeln und App gleich, Eltern ausgeschlossen, Alter und Einwilligung geprueft", async () => {
  const rules = await read("firestore.rules");
  const block = rules.match(/match \/selfAssessments\/\{criterionId\} \{([\s\S]*?)\n        \}/)[1];
  const app = await read("angular/src/app/core/self-assessment/self-assessment.ts");
  const criteria = await read("angular/src/app/core/observations/behavior-observation.ts");
  assert.deepEqual(ids(block.match(/criterionId in \[([^\]]*)\]/)[1]), [...criteria.matchAll(/^    id: '(\w+)'/gm)].map((match) => match[1]).sort());
  assert.deepEqual(ids(block.match(/data\.answer in \[([^\]]*)\]/)[1]), ids(app.match(/SELF_ANSWERS = \[([^\]]*)\]/)[1]));
  const age = app.match(/SELF_ASSESSMENT_MIN_AGE = (\d+)/)[1];
  assert.ok(block.includes(`split('-')[0]) + ${age},`), "Altersgrenze in Regeln und App verschieden");
  assert.match(block, /'consentStatus', 'pending'\) == 'granted'/);
  assert.match(block, /memberDoc\(\)\.data\.role == 'player'/);
  assert.ok(!/isPhysio|isScout|isClubAdminOfTeam|'parent'/.test(block), "Nur Trainer und der Spieler selbst");
});
