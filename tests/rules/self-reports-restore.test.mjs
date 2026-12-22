// Emulator-Tests: Trainer legen Anstrengung und Befinden nie an, auch nicht "aus einer Sicherung" (SCRUM-417,
// PO-Entscheidung 22.12.2026; bis dahin war das seit SCRUM-280 mit Vermerk restoredBy/restoredAt erlaubt). Die Regeln
// koennen nicht pruefen, ob Werte wirklich aus einer Sicherung stammen. Unveraendert: Spieler/Eltern tragen in der Frist
// ein und aendern, Trainer lesen und loeschen. Frueher wiederhergestellte Angaben (mit Vermerk) bleiben lesbar und
// loeschbar, und Spieler/Eltern ueberschreiben sie in der Frist.
// Starten: siehe tests/rules/README.md. Es werden nur erfundene Testdaten im Emulator verwendet.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch } from "firebase/firestore";

const TEAM = "TESTTEAM";
const OTHER = "FREMDTEAM";
const t = (path, team = TEAM) => `teams/${team}/${path}`;
const iso = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const TODAY = iso(0);
const OLD = iso(-3);
// Urspruenglicher Zeitpunkt: Termintag 20:00 UTC (in der Frist).
const savedAt = (date, hours = 20) => Timestamp.fromMillis(Date.parse(`${date}T00:00:00Z`) + hours * 3_600_000);
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-self-reports-restore",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "clubs/A"), { name: "Verein A", logoUrl: null });
    await setDoc(doc(db, "clubs/A/admins/adminA"), { uid: "adminA", role: "admin" });
    await setDoc(doc(db, t("")), { clubId: "A", name: "Testteam", label: "U14", hasTrainer: true });
    const members = {
      coach: { role: "trainer" },
      medic: { role: "physio" },
      scout: { role: "scout" },
      pl1: { role: "player", playerId: "p1", expiresAt: null },
      parent1: { role: "parent", playerId: "p1", expiresAt: null },
      oldcoach: { role: "trainer", expiresAt: Timestamp.fromMillis(Date.now() - 86_400_000) }
    };
    for (const [uid, data] of Object.entries(members)) await setDoc(doc(db, t(`members/${uid}`)), data);
    await setDoc(doc(db, t("members/othercoach", OTHER)), { role: "trainer" });
    // Einwilligung: p1 dokumentiert, p2 offen, p3 widerrufen, p4 dokumentiert mit Zusatz-Einwilligung fuer Beschwerden.
    await setDoc(doc(db, t("players/p1")), { name: "Eins", consentStatus: "granted" });
    await setDoc(doc(db, t("players/p2")), { name: "Zwei", consentStatus: "pending" });
    await setDoc(doc(db, t("players/p3")), { name: "Drei", consentStatus: "revoked" });
    await setDoc(doc(db, t("players/p4")), { name: "Vier", consentStatus: "granted", complaintConsent: true });
    for (const [id, date] of [["alt", OLD], ["heute", TODAY]]) {
      await setDoc(doc(db, t(`events/${id}`)), { title: "Training", date, exertion: 5 });
      for (const p of ["p1", "p2", "p3", "p4"]) await setDoc(doc(db, t(`events/${id}/ratings/${p}`)), { playerId: p, attendance: "present" });
    }
    // Gleiche Daten im fremden Team (anderer Trainer).
    await setDoc(doc(db, t("players/p1", OTHER)), { name: "Eins", consentStatus: "granted" });
    await setDoc(doc(db, t("events/alt", OTHER)), { title: "Training", date: OLD, exertion: 5 });
    await setDoc(doc(db, t("events/alt/ratings/p1", OTHER)), { playerId: "p1", attendance: "present" });
    // Vor SCRUM-417 vom Trainer wiederhergestellte Angaben (mit Vermerk): p1 zum heutigen, p4 zum alten Termin.
    for (const [p, id, date] of [["p1", "heute", TODAY], ["p4", "alt", OLD]]) {
      await setDoc(doc(db, t(`players/${p}/selfReports/${id}`)), restoredExertion("coach", {}, p, id, date));
      await setDoc(doc(db, t(`players/${p}/wellness/${id}`)), restoredWellness("coach", {}, p, id, date));
    }
  });
});

const as = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
const report = (uid, playerId = "p1", eventId = "alt", team = TEAM) => doc(as(uid), t(`players/${playerId}/selfReports/${eventId}`, team));
const wellness = (uid, playerId = "p1", eventId = "alt", team = TEAM) => doc(as(uid), t(`players/${playerId}/wellness/${eventId}`, team));
const restoredExertion = (uid, extra = {}, playerId = "p1", eventId = "alt", date = OLD) =>
  ({ playerId, eventId, date, exertion: 6, by: "player", updatedAt: savedAt(date), restoredBy: uid, restoredAt: serverTimestamp(), ...extra });
const restoredWellness = (uid, extra = {}, playerId = "p1", eventId = "alt", date = OLD) =>
  ({ playerId, eventId, date, fatigue: 3, sleep: 5, soreness: null, stress: 6, by: "parent", updatedAt: savedAt(date), restoredBy: uid, restoredAt: serverTimestamp(), ...extra });
const own = (by, extra) => ({ playerId: "p1", eventId: "heute", date: TODAY, by, updatedAt: serverTimestamp(), ...extra });

test("Trainer legt keine Anstrengung an, auch nicht mit frueher gueltigen Daten", async () => {
  await assertFails(setDoc(report("coach"), restoredExertion("coach")));
  await assertFails(setDoc(report("coach", "p2"), restoredExertion("coach", { by: "parent" }, "p2")));
  await assertFails(setDoc(report("coach", "p3"), restoredExertion("coach", {}, "p3")));
  await assertFails(setDoc(report("othercoach", "p1", "alt", OTHER), restoredExertion("othercoach")));
  // Auch nicht in der Frist, nicht ohne Vermerk und nicht unter eigener Rolle.
  await assertFails(setDoc(report("coach", "p2", "heute"), restoredExertion("coach", {}, "p2", "heute", TODAY)));
  for (const by of ["player", "parent", "trainer"]) await assertFails(setDoc(report("coach", "p2", "heute"), own(by, { playerId: "p2", exertion: 5 })));
});

test("Trainer legt kein Befinden an, auch nicht mit frueher gueltigen Daten", async () => {
  await assertFails(setDoc(wellness("coach"), restoredWellness("coach")));
  await assertFails(setDoc(wellness("coach", "p4", "heute"), restoredWellness("coach", { complaint: "pain", painArea: "knee" }, "p4", "heute", TODAY)));
  await assertFails(setDoc(wellness("othercoach", "p1", "alt", OTHER), restoredWellness("othercoach")));
  for (const by of ["player", "parent", "trainer"]) await assertFails(setDoc(wellness("coach", "p4", "heute"), own(by, { playerId: "p4", fatigue: 4, sleep: 4, soreness: 4, stress: 4 })));
});

test("Trainer aendert keine bestehende Angabe, auch keine frueher wiederhergestellte", async () => {
  await assertFails(setDoc(report("coach", "p1", "heute"), restoredExertion("coach", { exertion: 2 }, "p1", "heute", TODAY)));
  await assertFails(updateDoc(report("coach", "p1", "heute"), { exertion: 2 }));
  await assertFails(setDoc(wellness("coach", "p4"), restoredWellness("coach", { stress: 2 }, "p4")));
  await assertFails(updateDoc(wellness("coach", "p4"), { stress: 2 }));
  // Loeschen und neu anlegen ist ebenfalls kein Weg.
  await assertSucceeds(deleteDoc(report("coach", "p4")));
  await assertFails(setDoc(report("coach", "p4"), restoredExertion("coach", { exertion: 2 }, "p4")));
});

test("Sicherung in einem Schreibvorgang: mit diesen Angaben abgelehnt, alles andere geht durch", async () => {
  const db = as("coach");
  const date = iso(-5);
  const base = () => {
    const batch = writeBatch(db);
    batch.set(doc(db, t("players/p9")), { name: "Neu", consentStatus: "granted", consentByUid: "coach" }, { merge: true });
    batch.set(doc(db, t("events/neu")), { title: "Training", date, exertion: 4 }, { merge: true });
    batch.set(doc(db, t("events/neu/ratings/p9")), { playerId: "p9", attendance: "limited" }, { merge: true });
    return batch;
  };
  await assertFails(base().set(doc(db, t("players/p9/selfReports/neu")), restoredExertion("coach", {}, "p9", "neu", date)).commit());
  await assertFails(base().set(doc(db, t("players/p9/wellness/neu")), restoredWellness("coach", {}, "p9", "neu", date)).commit());
  // Die Schreibliste der App (ohne Anstrengung und Befinden).
  await assertSucceeds(base().commit());
});

test("Frueher wiederhergestellte Angaben: lesen und loeschen wie bisher", async () => {
  for (const uid of ["coach", "medic", "pl1", "parent1"]) {
    await assertSucceeds(getDoc(report(uid, "p1", "heute")));
    await assertSucceeds(getDoc(wellness(uid, "p1", "heute")));
    await assertSucceeds(getDocs(collection(as(uid), t("players/p1/selfReports"))));
    await assertSucceeds(getDocs(collection(as(uid), t("players/p1/wellness"))));
  }
  for (const uid of ["pl1", "parent1", "medic", "scout"]) {
    await assertFails(deleteDoc(report(uid, "p1", "heute")));
    await assertFails(deleteDoc(wellness(uid, "p1", "heute")));
  }
  await assertSucceeds(deleteDoc(report("coach", "p1", "heute")));
  await assertSucceeds(deleteDoc(wellness("coach", "p1", "heute")));
});

test("Spieler und Eltern: ueberschreiben eine wiederhergestellte Angabe in der Frist, legen neue an, sonst nichts", async () => {
  await assertSucceeds(setDoc(report("parent1", "p1", "heute"), own("parent", { exertion: 3 })));
  await assertSucceeds(setDoc(wellness("pl1", "p1", "heute"), own("player", { fatigue: 4, sleep: 4, soreness: 4, stress: 4 })));
  const saved = (await getDoc(report("pl1", "p1", "heute"))).data();
  if ("restoredBy" in saved || "restoredAt" in saved || saved.exertion !== 3) throw new Error("Die eigene Angabe ersetzt die wiederhergestellte vollstaendig");
  // Neu anlegen in der Frist.
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), t("players/p1/selfReports/heute")));
    await deleteDoc(doc(ctx.firestore(), t("players/p1/wellness/heute")));
  });
  await assertSucceeds(setDoc(report("pl1", "p1", "heute"), own("player", { exertion: 6 })));
  await assertSucceeds(setDoc(wellness("parent1", "p1", "heute"), own("parent", { fatigue: 4, sleep: null, soreness: 4, stress: 4 })));
  // Nicht nach der Frist und nie mit Vermerk.
  await assertFails(setDoc(report("pl1"), restoredExertion("pl1")));
  await assertFails(setDoc(wellness("parent1"), restoredWellness("parent1")));
  await assertFails(setDoc(report("pl1", "p1", "heute"), own("player", { exertion: 6, restoredBy: "pl1", restoredAt: serverTimestamp() })));
  await assertFails(setDoc(wellness("pl1", "p1", "heute"), own("player", { fatigue: 4, restoredBy: "pl1", restoredAt: serverTimestamp() })));
});

test("Medizin, Scout, Vereinsadmin, abgelaufene Zugaenge, fremde Teams und Abgemeldete legen nichts an", async () => {
  for (const uid of ["medic", "scout", "adminA", "oldcoach", "othercoach", "fremd"]) {
    await assertFails(setDoc(report(uid), restoredExertion(uid)));
    await assertFails(setDoc(wellness(uid), restoredWellness(uid)));
  }
  await assertFails(setDoc(report(null), restoredExertion(null)));
});
