// SCRUM-404: firestore.rules prüft Feldtests und Wachstumsmessungen gegen feste Listen. Dieselben Listen stehen in der
// App. Dieser Test hält beide gleich - sonst würde die App z. B. eine neue Protokollversion anbieten, die die Regeln ablehnen.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { FIELD_TEST_PROTOCOLS, SURFACE_LABELS } from "../angular/src/app/core/records/field-test-protocols.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const quoted = (text) => [...text.matchAll(/'([^']*)'/g)].map((match) => match[1]);
const rules = await read("firestore.rules");
const measurements = rules.match(/match \/measurements\/\{measurementId\} \{([\s\S]*?)\n        \}/)[1];

test("Feldtest-Protokolle sind in Regeln und App gleich (Einheit, Methoden, Versuche, Wertebereich, Nachkommastellen, Schrittweite)", () => {
  const table = measurements.match(/function fieldTestProtocol\(key\) \{([\s\S]*?)\n          \}/)[1];
  const fromRules = Object.fromEntries([...table.matchAll(/key == '([^']+)' \? (\{.*?\})/g)].map((match) => [match[1], JSON.parse(match[2].replaceAll("'", '"'))]));
  const fromApp = Object.fromEntries(
    FIELD_TEST_PROTOCOLS.map((p) => [
      `${p.id}@${p.version}`,
      { unit: p.unit, methods: [...p.methods], attempts: p.attempts, min: p.min, max: p.max, scale: 10 ** p.decimals, step: p.step ?? 0 }
    ])
  );
  assert.deepEqual(fromRules, fromApp);
  assert.ok(FIELD_TEST_PROTOCOLS.every((p) => p.attempts <= 3), "fieldTestValuesOk prüft höchstens 3 Versuche - Regeln erweitern");
});

test("Untergründe, Textlängen und Felder eines Feldtests sind in Regeln und App gleich", async () => {
  const app = await read("angular/src/app/core/records/field-test.ts");
  assert.deepEqual(quoted(measurements.match(/data\.surface in \[([^\]]*)\]/)[1]).sort(), ["", ...Object.keys(SURFACE_LABELS)].sort());
  assert.match(measurements, new RegExp(`data\\.tester\\.size\\(\\) <= ${app.match(/TESTER_MAX = (\d+)/)[1]}\\b`));
  assert.match(measurements, new RegExp(`data\\.conditions\\.size\\(\\) <= ${app.match(/CONDITIONS_MAX = (\d+)/)[1]}\\b`));
  const doc = app.match(/export function docFromFieldTest[\s\S]*?return \{([\s\S]*?)\n  \};/)[1];
  const keys = [...doc.matchAll(/^    (\w+):/gm)].map((match) => match[1]);
  const block = measurements.match(/function fieldTestOk\(data\) \{([\s\S]*?)\n          \}/)[1];
  assert.deepEqual(quoted(block.match(/hasAll\(\[([^\]]*)\]/)[1]).sort(), ["playerId", ...keys].sort());
  assert.deepEqual(quoted(block.match(/hasOnly\(\[([^\]]*)\]/)[1]).sort(), ["id", "playerId", ...keys].sort());
});

test("Alle Felder einer Wachstumsmessung aus der App sind in den Regeln erlaubt", async () => {
  const app = await read("angular/src/app/core/records/measurement.ts");
  const body = app.match(/export function docFromMeasurement[\s\S]*?\n\}/)[0];
  const literal = body.match(/= \{([\s\S]*?)\n  \};/)[1];
  const keys = [...[...literal.matchAll(/^    (\w+):/gm)].map((match) => match[1]), ...[...body.matchAll(/doc\['(\w+)'\]/g)].map((match) => match[1])];
  const block = measurements.match(/function growthMeasurementOk\(data\) \{([\s\S]*?)\n          \}/)[1];
  assert.deepEqual(quoted(block.match(/hasOnly\(\[([^\]]*)\]/)[1]).sort(), ["playerId", ...keys].sort());
});
