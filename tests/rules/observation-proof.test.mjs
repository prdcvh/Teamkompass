// Emulator-Tests: Nachweis "wer und wann" bei Verhaltens- und Kompetenzbeobachtungen und Bestaetigungen markierter Messungen
// (SCRUM-493, gleiche Loesung wie bei Wachstums-Pruefungen, SCRUM-397):
// - Zeitpunkt nur Serverzeit, Name nur der des eigenen Kontos (E-Mail vor dem "@"), eigenes Konto;
// - Wiederherstellen aus einer Sicherung: alter Name und Zeitpunkt nur gekennzeichnet (originalCreatedAt / originalAt);
// - alte Eintraege (Text-Zeitpunkt) bleiben les-, aender- (Messungen) und loeschbar;
// - Uebergang: Eintraege alter App-Versionen (Text-Zeitpunkt) gehen bis zum Stichtag in den Regeln, danach nie mehr.
// Der Stichtag wird im Test ersetzt, damit das Ergebnis nicht vom heutigen Datum abhaengt.
// Starten: siehe tests/rules/README.md. Es werden nur erfundene Testdaten im Emulator verwendet.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { Timestamp, deleteDoc, deleteField, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";

const TEAM = "U17";
const t = (path) => `teams/${TEAM}/${path}`;
const rules = readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8");
const DEADLINE = "request.time < timestamp.date(2027, 3, 1)";
const withDeadline = (year) => rules.replace(DEADLINE, `request.time < timestamp.date(${year}, 1, 1)`);
/** Nach dem Stichtag (Endzustand) und im Uebergang. */
let strict;
let transition;

before(async () => {
  assert.equal(rules.split(DEADLINE).length, 2, "Stichtag steht genau einmal in den Regeln");
  strict = await initializeTestEnvironment({ projectId: "demo-observation-proof", firestore: { rules: withDeadline(2020) } });
  transition = await initializeTestEnvironment({ projectId: "demo-observation-proof-transition", firestore: { rules: withDeadline(2099) } });
});
after(async () => { await strict.cleanup(); await transition.cleanup(); });

const OLD_TIME = "2026-09-02T10:00:00.000Z";
const behavior = (change = {}) => ({
  playerId: "p1", framework: "anker-1", criterionId: "afterMistake", value: 4, date: "2026-11-20", periodFrom: "2026-10-24", periodTo: "2026-11-20",
  opportunities: 5, eventId: null, evidence: "", source: "trainer", by: "trainer.test", byUid: "coach", createdAt: serverTimestamp(), ...change
});
const competence = (change = {}) => ({
  playerId: "p1", framework: "raster-1", criterionId: "tactics.scanning", value: 3, date: "2026-11-20", occasion: "training", eventId: null,
  position: null, source: "trainer", note: "", by: "trainer.test", byUid: "coach", createdAt: serverTimestamp(), ...change
});
const COLLECTIONS = [["behaviorObservations", behavior], ["competenceObservations", competence]];
const measurement = (extra = {}) => ({ playerId: "p1", date: "2026-10-10", height: "149", weight: "", quality: "flagged", flags: ["height-drop"], ...extra });
const oldReview = { at: OLD_TIME, by: "Trainer Test", byUid: "formerCoach" };

beforeEach(async () => {
  for (const env of [strict, transition]) {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `teams/${TEAM}`), { name: "Team", label: "U17", hasTrainer: true });
      await setDoc(doc(db, t("members/coach")), { role: "trainer" });
      await setDoc(doc(db, t("members/medic")), { role: "physio" });
      await setDoc(doc(db, t("players/p1")), { name: "p1", number: 1, status: "Fit", consentStatus: "pending" });
      await setDoc(doc(db, t("players/p1/behaviorObservations/old")), behavior({ by: "Trainer Test", createdAt: OLD_TIME }));
      await setDoc(doc(db, t("players/p1/competenceObservations/old")), competence({ by: "Trainer Test", createdAt: OLD_TIME }));
      await setDoc(doc(db, t("players/p1/measurements/flagged")), measurement());
      await setDoc(doc(db, t("players/p1/measurements/done")), measurement({ review: oldReview }));
    });
  }
});

// Konten mit E-Mail wie in der App (Testadressen).
const EMAILS = { coach: "trainer.test@example.com", medic: "medizin.test@example.com" };
const as = (uid, env = strict) => env.authenticatedContext(uid, { email: EMAILS[uid] }).firestore();
const ref = (db, name, id = "n1") => doc(db, t(`players/p1/${name}/${id}`));

for (const [name, entry] of COLLECTIONS) {
  test(`${name}: neue Eintraege nur mit Serverzeit`, async () => {
    for (const env of [strict, transition]) await assertSucceeds(setDoc(ref(as("coach", env), name), entry()));
    for (const createdAt of [new Date().toISOString(), OLD_TIME, Timestamp.now(), Timestamp.fromDate(new Date("2020-01-01")), Date.now(), "", null]) {
      await assertFails(setDoc(ref(as("coach"), name, "n2"), entry({ createdAt })));
    }
  });

  test(`${name}: nur der Name des eigenen Kontos, nur das eigene Konto`, async () => {
    // Mit Serverzeit auch im Uebergang: der fremde Name faellt sofort weg.
    for (const env of [strict, transition]) {
      for (const by of ["Trainer Test", "anderer.trainer", "trainer.test@example.com", "Trainer", "", 7, null]) await assertFails(setDoc(ref(as("coach", env), name), entry({ by })));
      await assertFails(setDoc(ref(as("coach", env), name), entry({ byUid: "medic" })));
    }
    const noEmail = strict.authenticatedContext("coach").firestore();
    await assertFails(setDoc(ref(noEmail, name, "n2"), entry()));
    await assertSucceeds(setDoc(ref(noEmail, name, "n3"), entry({ by: "Trainer" })));
  });

  test(`${name}: aus einer Sicherung nur gekennzeichnet, mit Serverzeit und eigenem Konto`, async () => {
    const restored = (change = {}) => entry({ by: "Frueherer Trainer", originalCreatedAt: OLD_TIME, ...change });
    for (const env of [strict, transition]) {
      await assertSucceeds(setDoc(ref(as("coach", env), name), restored()));
      for (const change of [{ createdAt: OLD_TIME }, { byUid: "formerCoach" }, { originalCreatedAt: "x".repeat(41) }, { originalCreatedAt: Timestamp.now() }, { originalCreatedAt: null }, { by: "x".repeat(81) }]) {
        await assertFails(setDoc(ref(as("coach", env), name, "n2"), restored(change)));
      }
      await assertFails(setDoc(ref(as("medic", env), name, "n2"), restored({ byUid: "medic" })));
    }
  });

  test(`${name}: alte App-Version (Text-Zeitpunkt) nur im Uebergang, auch beim Einspielen einer Sicherung`, async () => {
    for (const change of [{ createdAt: new Date().toISOString() }, { createdAt: OLD_TIME, by: "Frueherer Trainer" }]) {
      await assertSucceeds(setDoc(ref(as("coach", transition), name, `n-${change.createdAt}`), entry(change)));
      await assertFails(setDoc(ref(as("coach"), name), entry(change)));
    }
    for (const change of [{ createdAt: "x".repeat(41) }, { createdAt: OLD_TIME, by: "x".repeat(81) }, { createdAt: OLD_TIME, byUid: "medic" }, { createdAt: Timestamp.fromDate(new Date("2020-01-01")) }]) {
      await assertFails(setDoc(ref(as("coach", transition), name), entry(change)));
    }
  });

  test(`${name}: alte Eintraege bleiben les- und loeschbar`, async () => {
    await assertSucceeds(getDoc(ref(as("coach"), name, "old")));
    await assertSucceeds(deleteDoc(ref(as("coach"), name, "old")));
  });
}

const review = (uid, change = {}) => ({ at: serverTimestamp(), by: EMAILS[uid].split("@")[0], byUid: uid, ...change });
const m = (db, id) => ref(db, "measurements", id);

test("Messbestaetigung: Trainer und Medizin nur mit Serverzeit, eigenem Namen und eigenem Konto", async () => {
  for (const env of [strict, transition]) {
    for (const uid of ["coach", "medic"]) await assertSucceeds(updateDoc(m(as(uid, env), "flagged"), { review: review(uid, { reason: "Nachgemessen" }) }));
  }
  for (const uid of ["coach", "medic"]) {
    const db = as(uid);
    for (const at of [new Date().toISOString(), OLD_TIME, Timestamp.now(), Timestamp.fromDate(new Date("2020-01-01")), Date.now(), "", null]) {
      await assertFails(updateDoc(m(db, "flagged"), { review: review(uid, { at }) }));
    }
    for (const change of [{ by: "Andere Person" }, { by: EMAILS[uid] }, { by: "" }, { by: 7 }, { byUid: "formerCoach" }, { reason: "x".repeat(201) }, { extra: 1 }]) {
      await assertFails(updateDoc(m(db, "flagged"), { review: review(uid, change) }));
    }
  }
  // Auch beim Anlegen und beim vollstaendigen Schreiben der Messung.
  await assertSucceeds(setDoc(m(as("coach"), "neu"), measurement({ review: review("coach") })));
  await assertFails(setDoc(m(as("coach"), "neu2"), measurement({ review: oldReview })));
  await assertFails(setDoc(m(as("coach"), "flagged"), measurement({ review: oldReview })));
});

test("Messbestaetigung: vorhandene bleibt beim Aendern der Messung unveraendert, laesst sich entfernen, aber nicht umschreiben", async () => {
  const db = as("coach");
  await assertSucceeds(updateDoc(m(db, "done"), { flags: ["height-drop", "weight-spread"] }));
  await assertSucceeds(setDoc(m(db, "done"), measurement({ height: "150", review: oldReview })));
  await assertFails(updateDoc(m(db, "done"), { "review.by": "Andere Person" }));
  await assertFails(updateDoc(m(db, "done"), { "review.at": "2026-01-01T00:00:00.000Z" }));
  await assertSucceeds(updateDoc(m(db, "flagged"), { review: review("coach") }));
  // Gespeicherter Server-Zeitstempel, unveraendert zurueckgeschrieben (Einspielen einer Sicherung).
  const stored = (await getDoc(m(db, "flagged"))).data();
  await assertSucceeds(setDoc(m(db, "flagged"), { ...stored, height: "151" }));
  await assertSucceeds(updateDoc(m(as("medic"), "flagged"), { review: deleteField() }));
  await assertSucceeds(updateDoc(m(db, "done"), { review: deleteField() }));
  await assertSucceeds(deleteDoc(m(db, "done")));
});

test("Messbestaetigung aus einer Sicherung: nur Trainer, gekennzeichnet, mit Serverzeit und eigenem Konto", async () => {
  const restored = (uid, change = {}) => review(uid, { by: "Frueherer Trainer", originalAt: OLD_TIME, ...change });
  await assertSucceeds(setDoc(m(as("coach"), "neu"), measurement({ review: restored("coach") })));
  for (const change of [{ at: OLD_TIME }, { byUid: "formerCoach" }, { originalAt: "x".repeat(41) }, { originalAt: Timestamp.now() }, { by: "x".repeat(81) }]) {
    await assertFails(setDoc(m(as("coach"), "neu2"), measurement({ review: restored("coach", change) })));
  }
  for (const env of [strict, transition]) await assertFails(updateDoc(m(as("medic", env), "flagged"), { review: restored("medic") }));
});

test("Messbestaetigung der alten App-Version (Text-Zeitpunkt) nur im Uebergang", async () => {
  for (const uid of ["coach", "medic"]) {
    const old = { review: review(uid, { at: new Date().toISOString() }) };
    await assertSucceeds(updateDoc(m(as(uid, transition), "flagged"), old));
    await assertFails(updateDoc(m(as(uid), "flagged"), old));
  }
  // Einspielen einer Sicherung mit der alten Version schreibt das Konto aus der Datei; die Medizin darf das nie.
  await assertSucceeds(setDoc(m(as("coach", transition), "neu"), measurement({ review: oldReview })));
  await assertFails(updateDoc(m(as("medic", transition), "flagged"), { review: oldReview }));
});

test("Grosse Sicherung: 450 Messungen mit Bestaetigung in einem Schreibvorgang", async () => {
  const db = as("coach");
  const batch = writeBatch(db);
  for (let i = 0; i < 450; i++) batch.set(m(db, `b${i}`), measurement({ review: review("coach", { by: "Frueherer Trainer", originalAt: OLD_TIME }) }));
  await assertSucceeds(batch.commit());
});
