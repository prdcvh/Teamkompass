// SCRUM-278: Logik des Einmal-Skripts scripts/clean-orphans.mjs (verwaiste Unterdaten geloeschter Spieler).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parseArgs, planCleanup, planMeasurementCleanup, removeMeasurementEntries, summarize } from "../scripts/clean-orphans-lib.mjs";

test("clean-orphans: Probelauf ist Standard, geloescht wird nur mit --apply", () => {
  assert.deepEqual(parseArgs(["U17"]), { teamId: "U17", apply: false });
  assert.deepEqual(parseArgs(["U17", "--apply"]), { teamId: "U17", apply: true });
  assert.throws(() => parseArgs([]));
  assert.throws(() => parseArgs(["U17", "U15"]));
  assert.throws(() => parseArgs(["U17", "--force"]));
  assert.throws(() => parseArgs(["../U17"]));
});

test("clean-orphans: nur Unterdaten nicht mehr vorhandener Spieler werden geplant", () => {
  const orphans = planCleanup([
    { id: "p1", exists: true, collections: { wellness: ["teams/U17/players/p1/wellness/e1"] } },
    {
      id: "gone",
      exists: false,
      collections: {
        wellness: ["teams/U17/players/gone/wellness/e1", "teams/U17/players/gone/wellness/e2"],
        selfReports: ["teams/U17/players/gone/selfReports/e1"],
        absences: [],
      },
    },
    { id: "empty", exists: false, collections: {} },
  ]);
  assert.equal(orphans.length, 1);
  assert.equal(orphans[0].id, "gone");
  assert.deepEqual(orphans[0].counts, { wellness: 2, selfReports: 1 });
  assert.equal(orphans[0].paths.length, 3);
  assert.ok(orphans[0].paths.every((path) => path.startsWith("teams/U17/players/gone/")));
});

test("clean-orphans: Ausgabe sagt im Probelauf, dass nichts veraendert wurde", () => {
  const orphans = [{ id: "gone", counts: { wellness: 2 }, paths: ["a", "b"] }];
  const dry = summarize("U17", orphans, false).join("\n");
  assert.match(dry, /\[Probelauf\] Wuerde loeschen: teams\/U17\/players\/gone/);
  assert.match(dry, /Nichts veraendert/);
  assert.doesNotMatch(summarize("U17", orphans, true).join("\n"), /Probelauf|Nichts veraendert/);
  assert.match(summarize("U17", [], false).join("\n"), /keine verwaisten Unterdaten/);
});

test("clean-orphans: Skript loescht nur mit --apply und nur unter nicht vorhandenen Spielern", async () => {
  const script = await readFile(new URL("../scripts/clean-orphans.mjs", import.meta.url), "utf8");
  assert.match(script, /if \(apply && orphans\.length\)/, "Loeschen nur mit --apply");
  assert.match(script, /planCleanup\(players\)/);
  assert.doesNotMatch(script, /recursiveDelete/, "kein rekursives Loeschen ganzer Teams");
});

test("clean-orphans: Messplan – nur Eintraege ohne Spieler werden gewaehlt (beide Dokumente)", () => {
  const docs = {
    measurementPlan: { measurementPlan: { p1: { paused: true }, gone: {}, "a.b": {} } },
    settings: { measurementPlan: { p1: {}, old: {} }, other: 1 },
  };
  const plan = planMeasurementCleanup(docs, ["p1", "a"]);
  assert.deepEqual(plan.entries, [{ doc: "settings", id: "old" }, { doc: "measurementPlan", id: "gone" }, { doc: "measurementPlan", id: "a.b" }]);
  assert.equal(plan.blocked, false);
  assert.deepEqual(plan.unexpected, []);
});

test("clean-orphans: Messplan – leere Spielerliste loescht nichts", () => {
  const plan = planMeasurementCleanup({ measurementPlan: { measurementPlan: { p1: {}, p2: {} } } }, []);
  assert.deepEqual(plan.entries, []);
  assert.equal(plan.blocked, true);
  assert.match(summarize("u17", [], false, plan).join("\n"), /kein einziger Spieler/);
  assert.equal(planMeasurementCleanup({}, []).blocked, false);
});

test("clean-orphans: Messplan – fehlende Dokumente und unerwartete Formate bleiben unangetastet", () => {
  for (const docs of [{}, { settings: undefined, measurementPlan: {} }, { settings: { theme: "x" } }]) {
    assert.deepEqual(planMeasurementCleanup(docs, ["p1"]), { entries: [], unexpected: [], blocked: false });
  }
  for (const value of [null, "p9", 3, ["p9"]]) {
    const plan = planMeasurementCleanup({ measurementPlan: { measurementPlan: value } }, ["p1"]);
    assert.deepEqual(plan.entries, []);
    assert.equal(plan.unexpected.length, 1);
  }
  const plan = planMeasurementCleanup({ measurementPlan: { measurementPlan: { "": {}, "a/b": {}, "..": {}, __x__: {} } } }, ["p1"]);
  assert.deepEqual(plan.entries, []);
  assert.equal(plan.unexpected.length, 4);
});

/** Kleiner Ersatz fuer Firestore: Dokumente als Map, update() mit [Pfad, Wert]-Paaren. */
function fakeDb(documents) {
  const writes = [];
  const transaction = {
    getAll: async (...refs) => refs.map((ref) => ({ exists: ref in documents, data: () => documents[ref] })),
    update: (ref, ...args) => {
      assert.ok(ref in documents, "kein Dokument anlegen");
      for (let i = 0; i < args.length; i += 2) writes.push([ref, args[i].segments, args[i + 1]]);
    },
  };
  return { writes, doc: (path) => path, runTransaction: (run) => run(transaction) };
}
const admin = {
  FieldPath: class {
    constructor(...segments) {
      this.segments = segments;
    }
  },
  FieldValue: { delete: () => "DELETE" },
};

test("clean-orphans: Messplan – entfernt genau die Schluessel und prueft beim Loeschen neu", async () => {
  const db = fakeDb({
    "teams/U17/players/back": {},
    "teams/U17/meta/measurementPlan": { measurementPlan: { p1: {}, "a.b": {}, gone: {}, back: {} } },
  });
  const removed = await removeMeasurementEntries(db, admin, "U17", [
    { doc: "measurementPlan", id: "a.b" },
    { doc: "measurementPlan", id: "gone" },
    { doc: "measurementPlan", id: "back" }, // Spieler inzwischen wieder da
    { doc: "measurementPlan", id: "schon-weg" }, // Eintrag inzwischen entfernt
    { doc: "settings", id: "gone" }, // Dokument fehlt
  ]);
  assert.deepEqual(removed.map((entry) => entry.id), ["a.b", "gone"]);
  assert.deepEqual(db.writes, [
    ["teams/U17/meta/measurementPlan", ["measurementPlan", "a.b"], "DELETE"],
    ["teams/U17/meta/measurementPlan", ["measurementPlan", "gone"], "DELETE"],
  ]);
});

test("clean-orphans: Messplan – Ausgabe und Aufruf im Skript", async () => {
  const measurement = { entries: [{ doc: "measurementPlan", id: "gone" }], unexpected: [], blocked: false };
  const dry = summarize("U17", [], false, measurement).join("\n");
  assert.match(dry, /\[Probelauf\] Wuerde loeschen: Messplan-Eintrag von Spieler "gone" in teams\/U17\/meta\/measurementPlan/);
  assert.match(dry, /Nichts veraendert/);
  assert.doesNotMatch(summarize("U17", [], true, measurement).join("\n"), /Probelauf|Nichts veraendert/);
  const script = await readFile(new URL("../scripts/clean-orphans.mjs", import.meta.url), "utf8");
  assert.match(script, /if \(apply\) \{\s*try \{\s*measurement\.entries = await removeMeasurementEntries\(/, "Messplan nur mit --apply");
  assert.ok(script.indexOf("planDocs[name] =") < script.indexOf("listDocuments()) {"), "Messplan vor der Spielerliste lesen");
});
