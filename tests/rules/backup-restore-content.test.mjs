// Emulator-Tests (SCRUM-576): Die Schreibvorgänge, mit denen eine Sicherung Wissen, Lernpfade, bestätigte Stufen und Rätsel
// wieder einspielt (angular/src/app/core/export/team-content.ts), nehmen die Regeln an – in eigenen und in fremden Vereinen,
// auch bei widerrufener Einwilligung und auch bei vielen Rätseln. Rätsel und Lösung gehen gemeinsam in einem Schreibvorgang.
// Starten: siehe tests/rules/README.md. Es werden nur erfundene Testdaten im Emulator verwendet.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, serverTimestamp, setDoc, writeBatch } from "firebase/firestore";

const TEAM = "TESTTEAM";
const t = (path) => `teams/${TEAM}/${path}`;
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-backup-content",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, t("members/coach")), { role: "trainer" });
    await setDoc(doc(db, t("members/pl1")), { role: "player", playerId: "p1", expiresAt: null });
    await setDoc(doc(db, t("players/p1")), { name: "Test", consentStatus: "revoked" });
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();
const entry = { type: "glossary", title: "Pressing", url: null, description: "Früh stören", category: "" };
const puzzle = (answers) => ({ title: "Ecke", question: "Wohin?", media: "image", mediaUrl: "https://example.org/e.png", videoStart: null, answers, level: 2, updatedAt: serverTimestamp() });
const solution = (correct) => ({ correct, explanation: "Darum", updatedAt: serverTimestamp() });
const pair = (db, id, answers, correct) => {
  const batch = writeBatch(db);
  batch.set(doc(db, t(`puzzles/${id}`)), puzzle(answers));
  batch.set(doc(db, t(`puzzleSolutions/${id}`)), solution(correct));
  return batch.commit();
};

// Wie BackupApi: alles außer den Rätseln in einem gemeinsamen Schreibvorgang.
const content = (db) => {
  const batch = writeBatch(db);
  batch.set(doc(db, t("sharedKnowledge/k2")), { ...entry, audience: "members", releasedOn: "2026-11-01" });
  batch.set(doc(db, t("meta/settings")), { knowledge: { k1: entry } }, { merge: true });
  batch.set(doc(db, t("learningPaths/pf1")), { title: "Flügel", position: "", ageGroup: "", levels: [{ id: "l1", title: "Flanke", unit: "Üben", minutes: 5, url: null, homeTask: "" }], updatedAt: serverTimestamp() });
  batch.set(doc(db, t("learningProgress/p1")), { playerId: "p1", paths: { pf1: { l1: "2026-11-02" } }, updatedAt: serverTimestamp() }, { merge: true });
  return batch.commit();
};

test("Trainer: Wissen, Lernpfad und bestätigte Stufen – neu und erneut über vorhandenen Stand", async () => {
  const db = as("coach");
  await assertSucceeds(content(db));
  await assertSucceeds(content(db));
});

test("Spieler können eine Sicherung nicht einspielen", async () => {
  await assertFails(content(as("pl1")));
});

test("Trainer: viele Rätsel, je Rätsel und Lösung gemeinsam – auch über vorhandene mit mehr Antworten", async () => {
  const db = as("coach");
  const ids = Array.from({ length: 40 }, (_, i) => `r${i}`);
  await assertSucceeds(Promise.all(ids.map((id) => pair(db, id, ["A", "B", "C", "D"], 3))));
  // Die Sicherung hat weniger Antworten als der Stand: Nur zusammen mit der Lösung bleibt sie gültig.
  await assertSucceeds(Promise.all(ids.map((id) => pair(db, id, ["A", "B"], 1))));
});

test("Trainer: ein neues Rätsel ohne Lösung lässt sich anlegen", async () => {
  await assertSucceeds(setDoc(doc(as("coach"), t("puzzles/ohne")), puzzle(["A", "B"])));
});
