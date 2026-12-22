// Emulator-Tests: Feldtests und Wachstumsmessungen in teams/{team}/players/{id}/measurements (SCRUM-404).
// - Feldtest (kind "fieldTest"): genau das Schema der App, eigener Spieler, bekannte Protokollversion mit Einheit/Methode,
//   zulässige Versuche, Zeiten nicht in der Zukunft;
// - Wachstumsmessung: bestehende Formate (alte Einträge, Korrektur, Prüfvermerk, Sicherung) gehen weiter;
// - die Art eines Dokuments lässt sich nicht nachträglich wechseln;
// - Rollen (Trainer, Medizin, Spieler/Eltern, Scout), Widerruf und fremde Teams.
// Starten: siehe tests/rules/README.md. Nur erfundene Testdaten im Emulator.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { deleteDoc, deleteField, doc, getDoc, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { FIELD_TEST_PROTOCOLS } from "../../angular/src/app/core/records/field-test-protocols.ts";

const OWN = "U17";
const FOREIGN = "Xy7Fremd0000Verein01";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-field-tests",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

const HOUR = 3_600_000;
const at = (offset) => new Date(Date.now() + offset).toISOString();
const berlinToday = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());

// So schreibt die App (docFromFieldTest + playerId).
const sprint = (extra = {}) => ({
  kind: "fieldTest", date: "2026-10-12", sessionId: "ft-s1", protocolId: "sprint-10", protocolVersion: "1.0", unit: "s",
  method: "light-gate", tester: "Test Person", surface: "grass", conditions: "trocken",
  attempts: [{ n: 1, value: 1.87, valid: true }, { n: 2, value: null, valid: false }, { n: 3, value: 2, valid: true }],
  recordedAt: "2026-10-12T17:05:09.123Z", playerId: "p1", ...extra
});
const attempts = (...list) => ({ attempts: list });
const without = (key) => { const copy = sprint(); delete copy[key]; return copy; };

const legacy = { playerId: "p1", date: "2025-07-01", height: "150", weight: "40", altesFeld: "x" };
const full = {
  id: "neu", playerId: "p1", date: "2026-11-01", height: "151.2", weight: "41", time: "17:30", station: "Halle", protocol: "1.0",
  heightReadings: [151.1, 151.3], weightReadings: [41], sittingReadings: [118], sittingBoxCm: 40, sittingHeight: 78, quality: "flagged",
  flags: ["height-drop"], changes: [{ at: "2026-11-02T10:00:00.000Z", reason: "Tippfehler", before: { height: 150, weight: null, sittingHeight: null } }],
  review: { at: "2026-11-02T10:00:00.000Z", by: "Test Person", byUid: "coach" }
};

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const members = {
      coach: { role: "trainer" }, medic: { role: "physio" }, scout: { role: "scout" },
      pl1: { role: "player", playerId: "p1", expiresAt: null }, parent1: { role: "parent", playerId: "p1", expiresAt: null },
      pl2: { role: "player", playerId: "p2", expiresAt: null }
    };
    for (const team of [OWN, FOREIGN]) {
      for (const [uid, data] of Object.entries(members)) await setDoc(doc(db, `teams/${team}/members/${team === OWN ? uid : `f-${uid}`}`), data);
      for (const [id, consentStatus] of Object.entries({ p1: "pending", p2: "revoked", p3: "granted" })) {
        await setDoc(doc(db, `teams/${team}/players/${id}`), { name: id, number: 1, status: "Fit", consentStatus });
        await setDoc(doc(db, `teams/${team}/players/${id}/measurements/ft`), sprint({ playerId: id }));
      }
    }
    await setDoc(doc(db, `teams/${OWN}/players/p1/measurements/alt`), legacy);
    // Feldtest aus der Zeit vor dieser Regel, der sie nicht erfüllt.
    await setDoc(doc(db, `teams/${OWN}/players/p1/measurements/ftAlt`), { kind: "fieldTest", playerId: "p1", date: "2026-09-01", extra: 1 });
  });
});

const as = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
const m = (db, id = "neu", player = "p1", team = OWN) => doc(db, `teams/${team}/players/${player}/measurements/${id}`);
const accepted = (data, id) => assertSucceeds(setDoc(m(as("coach"), id), data));
const rejected = (data, id) => assertFails(setDoc(m(as("coach"), id), data));

test("Trainer speichert gültige Feldtests: jedes Protokoll mit jeder Methode, kleinstem und größtem Wert", async () => {
  await accepted(sprint());
  for (const p of FIELD_TEST_PROTOCOLS) {
    for (const method of p.methods) {
      for (const value of [p.min, p.max]) {
        const list = Array.from({ length: p.attempts }, (_, index) => ({ n: index + 1, value, valid: true }));
        await accepted(sprint({ protocolId: p.id, protocolVersion: p.version, unit: p.unit, method, attempts: list, surface: "", conditions: "" }));
      }
    }
  }
});

test("Alle zweistelligen Dezimalwerte gehen durch (keine Rundungsfehler)", async () => {
  const db = as("coach");
  const batch = writeBatch(db);
  for (let cents = 100; cents <= 400; cents += 1) batch.set(m(db, `ft${cents}`), sprint(attempts({ n: 1, value: Number((cents / 100).toFixed(2)), valid: true })));
  await assertSucceeds(batch.commit());
});

test("Fremde, fehlende und falsch typisierte Felder werden abgewiesen", async () => {
  await rejected(sprint({ extra: 1 }));
  await rejected(sprint({ height: "150" }));
  await rejected(sprint({ review: full.review }));
  for (const key of Object.keys(sprint())) if (key !== "kind") await rejected(without(key));
  for (const key of Object.keys(sprint())) if (key !== "kind") for (const wrong of [7, null, { a: 1 }, ["x"]]) await rejected(sprint({ [key]: wrong }));
  await rejected(sprint({ tester: "x".repeat(61) }));
  await rejected(sprint({ tester: "" }));
  await rejected(sprint({ conditions: "x".repeat(121) }));
  await rejected(sprint({ sessionId: "x".repeat(81) }));
  await rejected(sprint({ surface: "mond" }));
  await rejected(sprint({ id: "andere" }));
  for (const kind of ["fieldtest", "growth", 1, true]) await rejected(sprint({ kind }));
});

test("Falsche playerId wird abgewiesen (Feldtest und Wachstumsmessung)", async () => {
  await rejected(sprint({ playerId: "p2" }));
  await rejected({ playerId: "p2", date: "2026-11-01", height: "150", weight: "" });
});

test("Unbekannte Protokolle, Versionen, Einheiten und Methoden werden abgewiesen", async () => {
  await rejected(sprint({ protocolId: "sprint-99" }));
  await rejected(sprint({ protocolVersion: "1.1" }));
  await rejected(sprint({ protocolVersion: "" }));
  await rejected(sprint({ protocolId: "sprint-10@1.0", protocolVersion: "" }));
  await rejected(sprint({ unit: "cm" }));
  await rejected(sprint({ method: "audio" }));
  await rejected(sprint({ protocolId: "cmj", unit: "cm" }));
});

test("Unzulässige Versuche werden abgewiesen", async () => {
  const ok = { n: 1, value: 1.9, valid: true };
  await accepted(sprint(attempts(ok)));
  await accepted(sprint(attempts({ n: 3, value: null, valid: false })));
  await rejected(sprint(attempts()));
  await rejected(sprint(attempts(ok, { ...ok, n: 2 }, { ...ok, n: 3 }, { ...ok, n: 4 })));
  await rejected(sprint(attempts(ok, ok)));
  await rejected(sprint(attempts({ ...ok, n: 2 }, ok)));
  for (const change of [
    { value: 0.99 }, { value: 4.01 }, { value: -1 }, { value: Number.NaN }, { value: Number.POSITIVE_INFINITY }, { value: "1.9" }, { value: null }, { value: 1.905 },
    { n: 0 }, { n: 4 }, { n: 1.5 }, { n: "1" }, { valid: "ja" }, { valid: null }, { extra: 1 }
  ]) {
    await rejected(sprint(attempts({ ...ok, ...change })));
    await rejected(sprint(attempts(ok, { ...ok, n: 2 }, { ...ok, n: 3, ...change })));
  }
  await rejected(sprint(attempts("1.9")));
  await rejected(sprint(attempts({ n: 1, value: 1.9 })));
  const yoyo = (value) => sprint({ protocolId: "yoyo-ir1", unit: "m", method: "audio", ...attempts({ n: 1, value, valid: true }) });
  await accepted(yoyo(1240));
  await rejected(yoyo(1250));
  await rejected(yoyo(0));
  await rejected(yoyo(1240.5));
});

test("Testtag und Erfassungszeitpunkt: heute, nachgetragen, offline nachgesendet und leicht vorgehende Uhr ja; Zukunft und Unsinn nein", async () => {
  await accepted(sprint({ date: berlinToday(), recordedAt: at(0) }));
  await accepted(sprint({ date: berlinToday(), recordedAt: at(0.5 * HOUR) }));
  await accepted(sprint({ date: "2026-08-01", recordedAt: at(-48 * HOUR) }));
  // kurz nach Mitternacht in Berlin: UTC ist noch der Vortag
  await accepted(sprint({ date: "2026-10-12", recordedAt: "2026-10-11T22:05:00.000Z" }));
  await rejected(sprint({ recordedAt: at(2 * HOUR) }));
  await rejected(sprint({ date: at(30 * HOUR).slice(0, 10), recordedAt: at(0) }));
  await rejected(sprint({ date: "2099-01-01", recordedAt: "2099-01-01T10:00:00.000Z" }));
  await rejected(sprint({ recordedAt: "2026-10-10T17:00:00.000Z" }));
  await rejected(sprint({ date: "1999-12-31" }));
  for (const date of ["", "12.10.2026", "2026-13-01", "2026-10-32", "2026-10-12T00:00"]) await rejected(sprint({ date }));
  for (const recordedAt of ["", "2026-10-12", "2026-10-12T25:00:00.000Z", "2026-10-12T17:05:09+02:00", "gestern"]) await rejected(sprint({ recordedAt }));
});

test("Wachstumsmessungen bleiben möglich: neu, alt ändern, korrigieren, Markierung und Bestätigung, einspielen", async () => {
  const db = as("coach");
  await assertSucceeds(setDoc(m(db, "schlicht"), { id: "schlicht", playerId: "p1", date: "2026-11-01", height: "150", weight: "" }));
  await assertSucceeds(setDoc(m(db), full));
  // altes Dokument mit einem heute unbekannten Feld: Markierung ändern und vollständig überschreiben
  await assertSucceeds(updateDoc(m(db, "alt"), { quality: "flagged", flags: ["height-jump"] }));
  await assertSucceeds(updateDoc(m(db, "alt"), { quality: "verified", flags: deleteField(), review: deleteField() }));
  await assertSucceeds(setDoc(m(db, "alt"), { ...full, id: "alt" }));
  await assertSucceeds(deleteDoc(m(db, "alt")));
});

test("Wachstumsmessung und Feldtest lassen sich nicht vermischen oder umwandeln", async () => {
  const db = as("coach");
  await rejected(without("kind"));
  await rejected({ ...full, kind: "fieldTest" });
  await rejected({ ...full, attempts: [] });
  await rejected({ ...full, protocolId: "sprint-10" });
  await assertFails(updateDoc(m(db, "alt"), { kind: "fieldTest" }));
  await assertFails(updateDoc(m(db, "alt"), { attempts: [] }));
  await assertFails(setDoc(m(db, "alt"), sprint()));
  await assertFails(updateDoc(m(db, "ft"), { kind: deleteField() }));
  await assertFails(setDoc(m(db, "ft"), { ...full, id: "ft" }));
});

test("Bestehenden Feldtest ändern nur gültig; alte ungültige Feldtests lassen sich löschen oder gültig überschreiben", async () => {
  const db = as("coach");
  await assertSucceeds(setDoc(m(db, "ft"), sprint({ id: "ft", tester: "Andere Person" })));
  await assertFails(updateDoc(m(db, "ft"), { attempts: [{ n: 1, value: 99, valid: true }] }));
  await assertFails(updateDoc(m(db, "ft"), { extra: 1 }));
  await assertSucceeds(setDoc(m(db, "ftAlt"), sprint()));
  await assertSucceeds(deleteDoc(m(db, "ftAlt")));
});

test("Sicherung einspielen: 450 Einträge mit Feldtests und Messungen vieler Spieler in einem Schreibvorgang", async () => {
  const db = as("coach");
  const batch = writeBatch(db);
  for (let index = 0; index < 450; index += 1) {
    const [id, playerId] = [`b${index}`, `s${index % 30}`];
    if (index < 30) batch.set(doc(db, `teams/${OWN}/players/${playerId}`), { name: playerId, consentStatus: "pending" }, { merge: true });
    else batch.set(m(db, id, playerId), index % 5 === 0 ? { ...full, id, playerId } : sprint({ id, playerId, protocolId: "dribbling", ...attempts({ n: 1, value: 12.34, valid: true }, { n: 2, value: 11.9, valid: true }) }));
  }
  await assertSucceeds(batch.commit());
});

test("Nur Trainer schreiben Feldtests; Medizin, Spieler, Eltern, Scout und Fremde nicht", async () => {
  for (const uid of ["medic", "pl1", "parent1", "scout", "f-coach", "fremd", null]) {
    const db = as(uid);
    await assertFails(setDoc(m(db), sprint()));
    await assertFails(updateDoc(m(db, "ft"), { tester: "Ich" }));
    await assertFails(deleteDoc(m(db, "ft")));
  }
});

test("Lesen: Trainer, Medizin, eigener Spieler und Eltern; andere nicht", async () => {
  for (const uid of ["coach", "medic", "pl1", "parent1"]) await assertSucceeds(getDoc(m(as(uid), "ft")));
  for (const uid of ["pl2", "scout", "f-coach", "f-medic", "f-pl1", null]) await assertFails(getDoc(m(as(uid), "ft")));
});

test("Widerruf und fremder Verein: speichern nur mit zulässiger Einwilligung, löschen immer, Medizin und Spieler lesen nicht mehr", async () => {
  // Fremder Verein: nur mit dokumentierter Einwilligung
  const foreign = as("f-coach");
  await assertSucceeds(setDoc(m(foreign, "neu", "p3", FOREIGN), sprint({ playerId: "p3" })));
  for (const id of ["p1", "p2"]) await assertFails(setDoc(m(foreign, "neu", id, FOREIGN), sprint({ playerId: id })));
  await assertSucceeds(deleteDoc(m(foreign, "ft", "p2", FOREIGN)));
  // Eigenes Team: wie bei allen Messwerten bleibt das Einspielen einer Sicherung möglich (die App bietet Neues nicht an)
  await assertSucceeds(setDoc(m(as("coach"), "neu", "p2"), sprint({ playerId: "p2" })));
  for (const uid of ["medic", "pl2"]) await assertFails(getDoc(m(as(uid), "ft", "p2")));
  await assertSucceeds(getDoc(m(as("coach"), "ft", "p2")));
  await assertSucceeds(deleteDoc(m(as("coach"), "ft", "p2")));
});
