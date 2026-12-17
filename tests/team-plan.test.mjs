// SCRUM-431: Logik des Skripts scripts/set-team-plan.mjs (Plan Gratis/Premium/Testphase je Team) und Abgleich mit der App.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PLANS, describe, parseArgs, planUpdate } from "../scripts/team-plan-lib.mjs";

const DELETE = Symbol("delete");
const now = new Date("2026-12-15T12:00:00Z");

test("team-plan: Probelauf ist Standard, Optionen werden geprueft", () => {
  const options = parseArgs(["--team", "Abcdefghij0123456789", "--plan", "free"]);
  assert.deepEqual(options, { teamId: "Abcdefghij0123456789", plan: "free", until: null, apply: false });
  assert.equal(parseArgs(["--team", "U17", "--plan", "premium", "--apply"]).apply, true);
  const trial = parseArgs(["--team", "U17", "--plan", "trial", "--until", "2027-01-31"]);
  assert.equal(trial.until.toISOString(), "2027-01-31T23:59:59.000Z");
  assert.throws(() => parseArgs(["--plan", "free"]), /--team fehlt/);
  assert.throws(() => parseArgs(["--team", "a/b", "--plan", "free"]), /Team-ID/);
  assert.throws(() => parseArgs(["--team", "U17", "--plan", "gold"]), /free, premium oder trial/);
  assert.throws(() => parseArgs(["--team", "U17", "--plan", "free", "--until", "2027-01-31"]), /kein Ablaufdatum/);
  assert.throws(() => parseArgs(["--team", "U17", "--plan", "trial", "--until", "31.01.2027"]), /JJJJ-MM-TT/);
  assert.throws(() => parseArgs(["--team", "U17", "--plan", "trial", "--until", "2027-02-30"]), /kein gueltiges Datum/);
  assert.throws(() => parseArgs(["--team", "U17", "--plan", "trial", "--until"]), /braucht einen Wert/);
  assert.throws(() => parseArgs(["--team", "U17", "--plan", "free", "--force"]), /Unbekannte Option/);
});

test("team-plan: schreibt nur plan und planUntil, nie in Altteams ohne Team-Dokument", () => {
  const free = planUpdate({ options: parseArgs(["--team", "T1", "--plan", "free"]), teamExists: true, now, deleteField: DELETE });
  assert.deepEqual(free, { errors: [], path: "teams/T1", data: { plan: "free", planUntil: DELETE } });
  const trial = planUpdate({ options: parseArgs(["--team", "T1", "--plan", "trial", "--until", "2027-01-31"]), teamExists: true, now, deleteField: DELETE });
  assert.equal(trial.data.planUntil.toISOString(), "2027-01-31T23:59:59.000Z");
  assert.match(planUpdate({ options: parseArgs(["--team", "mein-team", "--plan", "free"]), teamExists: false, now, deleteField: DELETE }).errors[0], /gibt es nicht/);
  assert.match(planUpdate({ options: parseArgs(["--team", "T1", "--plan", "premium", "--until", "2026-12-01"]), teamExists: true, now, deleteField: DELETE }).errors[0], /Vergangenheit/);
  assert.equal(describe(parseArgs(["--team", "T1", "--plan", "trial", "--until", "2027-01-31"])), "Testphase bis 2027-01-31");
  assert.equal(describe(parseArgs(["--team", "T1", "--plan", "free"])), "Gratis");
});

test("team-plan: Skript und App kennen dieselben Plaene und Feldnamen", async () => {
  const app = await readFile(new URL("../angular/src/app/core/plan/plan.ts", import.meta.url), "utf8");
  assert.match(app, /export type PlanId = 'free' \| 'premium' \| 'trial';/);
  assert.deepEqual(PLANS, ["free", "premium", "trial"]);
  assert.match(app, /data\?\.\['planUntil'\]/);
  assert.match(app, /export const DEFAULT_PLAN: TeamPlan = \{ id: 'premium', until: null \};/);
});

test("team-plan: Trainer und Vereinsadmins koennen am Team-Dokument nur Name/Bezeichnung aendern (nie plan/planUntil)", async () => {
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(\['name', 'label', 'hasTrainer', 'firstTrainerUid'\]\)/);
  assert.match(rules, /keys\(\)\.hasOnly\(\['clubId', 'name', 'label', 'hasTrainer', 'createdAt'\]\)/);
  assert.doesNotMatch(rules, /hasOnly\(\[[^\]]*'plan(Until)?'/);
});
