// Emulator-Tests: Anstrengung und Befinden aus einer Sicherung wiederherstellen (SCRUM-280, PO-Freigabe 07.12.2026).
// Der Trainer darf eine FEHLENDE Angabe unter players/{p}/selfReports/{e} bzw. players/{p}/wellness/{e} anlegen - nur so,
// wie sie der Spieler/die Eltern damals gespeichert haben (Termin mit Teilnahme, Datum des Termins, Rolle Spieler/Eltern,
// urspruenglicher Zeitpunkt in der Frist) und mit Vermerk (restoredBy = eigenes Konto, restoredAt = Serverzeit).
// Befinden nur bei dokumentierter, nicht widerrufener Einwilligung; Beschwerden nur mit Zusatz-Einwilligung.
// Nie ueberschreiben. Spieler/Eltern behalten ihre Rechte; Medizin, Scout, Vereinsadmin, fremde Teams: nichts.
// Starten: siehe tests/rules/README.md. Es werden nur erfundene Testdaten im Emulator verwendet.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, serverTimestamp, setDoc, Timestamp, writeBatch } from "firebase/firestore";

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
    await setDoc(doc(db, t("events/fehlt")), { title: "Training", date: OLD, exertion: 5 });
    await setDoc(doc(db, t("events/fehlt/ratings/p1")), { playerId: "p1", attendance: "absent" });
    // Gleiche Daten im fremden Team (anderer Trainer).
    await setDoc(doc(db, t("players/p1", OTHER)), { name: "Eins", consentStatus: "granted" });
    await setDoc(doc(db, t("events/alt", OTHER)), { title: "Training", date: OLD, exertion: 5 });
    await setDoc(doc(db, t("events/alt/ratings/p1", OTHER)), { playerId: "p1", attendance: "present" });
    // Schon vorhandene Angabe (darf nicht ueberschrieben werden).
    await setDoc(doc(db, t("players/p1/selfReports/heute")), { playerId: "p1", eventId: "heute", date: TODAY, exertion: 7, by: "player", updatedAt: Timestamp.now() });
  });
});

const as = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
const report = (uid, playerId = "p1", eventId = "alt", team = TEAM) => doc(as(uid), t(`players/${playerId}/selfReports/${eventId}`, team));
const wellness = (uid, playerId = "p1", eventId = "alt", team = TEAM) => doc(as(uid), t(`players/${playerId}/wellness/${eventId}`, team));
const restoredExertion = (uid, extra = {}, playerId = "p1", eventId = "alt", date = OLD) =>
  ({ playerId, eventId, date, exertion: 6, by: "player", updatedAt: savedAt(date), restoredBy: uid, restoredAt: serverTimestamp(), ...extra });
const restoredWellness = (uid, extra = {}, playerId = "p1", eventId = "alt", date = OLD) =>
  ({ playerId, eventId, date, fatigue: 3, sleep: 5, soreness: null, stress: 6, by: "parent", updatedAt: savedAt(date), restoredBy: uid, restoredAt: serverTimestamp(), ...extra });

test("Trainer legt eine fehlende Anstrengung so an, wie der Spieler sie gespeichert hat (auch nach der Frist)", async () => {
  await assertSucceeds(setDoc(report("coach"), restoredExertion("coach")));
  // Eltern als urspruengliche Rolle, Spieler ohne Einwilligung (Anstrengung ist kein Gesundheitsdatum).
  await assertSucceeds(setDoc(report("coach", "p2"), restoredExertion("coach", { by: "parent" }, "p2")));
  await assertSucceeds(setDoc(report("coach", "p3"), restoredExertion("coach", {}, "p3")));
});

test("Trainer ueberschreibt nie eine bestehende Angabe", async () => {
  await assertFails(setDoc(report("coach", "p1", "heute"), restoredExertion("coach", {}, "p1", "heute", TODAY)));
  await assertSucceeds(setDoc(report("coach"), restoredExertion("coach")));
  await assertFails(setDoc(report("coach"), restoredExertion("coach", { exertion: 2 })));
});

test("Wiederherstellen nur mit Vermerk, passender Form und urspruenglichem Zeitpunkt in der Frist", async () => {
  const bad = [
    { restoredBy: "anderer" },
    { restoredBy: null },
    { restoredAt: Timestamp.fromMillis(0) },
    { by: "trainer" },
    { by: "coach" },
    { updatedAt: serverTimestamp() }, // Zeitpunkt jetzt: ausserhalb der Frist des alten Termins
    { updatedAt: savedAt(OLD, 60) }, // nach der Frist
    { updatedAt: savedAt(OLD, -5) }, // vor dem Termintag
    { updatedAt: Timestamp.fromMillis(Date.now() + 3_600_000) },
    { updatedAt: "2026-01-01T00:00:00Z" },
    { date: TODAY },
    { eventId: "heute" },
    { playerId: "p2" },
    { exertion: 11 },
    { exertion: -1 },
    { exertion: "5" },
    { exertion: 5.5 },
    { fatigue: 3 },
    { note: "erfunden" }
  ];
  for (const change of bad) await assertFails(setDoc(report("coach"), restoredExertion("coach", change)));
  const { restoredBy, ...withoutMarker } = restoredExertion("coach");
  await assertFails(setDoc(report("coach"), withoutMarker));
  const { restoredAt, ...withoutTime } = restoredExertion("coach");
  await assertFails(setDoc(report("coach"), withoutTime));
  // Ohne Teilnahme (abwesend), ohne Bewertung, ohne Termin.
  await assertFails(setDoc(report("coach", "p1", "fehlt"), restoredExertion("coach", {}, "p1", "fehlt")));
  await assertFails(setDoc(report("coach", "p5", "alt"), restoredExertion("coach", {}, "p5")));
  await assertFails(setDoc(report("coach", "p1", "gibtsnicht"), restoredExertion("coach", {}, "p1", "gibtsnicht")));
});

test("Befinden nur bei dokumentierter, nicht widerrufener Einwilligung", async () => {
  await assertSucceeds(setDoc(wellness("coach"), restoredWellness("coach")));
  await assertFails(setDoc(wellness("coach", "p2"), restoredWellness("coach", {}, "p2")));
  await assertFails(setDoc(wellness("coach", "p3"), restoredWellness("coach", {}, "p3")));
  // Gleiche Formpruefungen wie bei der Anstrengung, Werte 1-7.
  for (const change of [{ restoredBy: "anderer" }, { by: "trainer" }, { updatedAt: serverTimestamp() }, { sleep: 8 }, { exertion: 5 }]) {
    await assertFails(setDoc(wellness("coach"), restoredWellness("coach", change)));
  }
  // Nie ueberschreiben.
  await assertFails(setDoc(wellness("coach"), restoredWellness("coach", { stress: 2 })));
});

test("Beschwerden im Befinden nur mit Zusatz-Einwilligung", async () => {
  await assertFails(setDoc(wellness("coach", "p1"), restoredWellness("coach", { complaint: "pain", painArea: "knee" })));
  await assertFails(setDoc(wellness("coach", "p4"), restoredWellness("coach", { complaint: "ill", painArea: "knee" }, "p4")));
  await assertFails(setDoc(wellness("coach", "p4"), restoredWellness("coach", { complaint: "fieber" }, "p4")));
  await assertSucceeds(setDoc(wellness("coach", "p4"), restoredWellness("coach", { complaint: "pain", painArea: "knee" }, "p4")));
});

test("Einspielen in einem Schreibvorgang: Spieler, Termin und Bewertung kommen mit, ein Widerruf wird nicht ueberspielt", async () => {
  const db = as("coach");
  const date = iso(-5);
  const batch = writeBatch(db);
  batch.set(doc(db, t("players/p9")), { name: "Neu", consentStatus: "granted", consentByUid: "coach" }, { merge: true });
  batch.set(doc(db, t("events/neu")), { title: "Training", date, exertion: 4 }, { merge: true });
  batch.set(doc(db, t("events/neu/ratings/p9")), { playerId: "p9", attendance: "limited" }, { merge: true });
  batch.set(doc(db, t("players/p9/selfReports/neu")), restoredExertion("coach", {}, "p9", "neu", date));
  batch.set(doc(db, t("players/p9/wellness/neu")), restoredWellness("coach", {}, "p9", "neu", date));
  await assertSucceeds(batch.commit());
  // p3 hat widerrufen: auch wenn derselbe Schreibvorgang die Einwilligung wieder auf "dokumentiert" setzt, kein Befinden.
  const again = writeBatch(db);
  again.set(doc(db, t("players/p3")), { consentStatus: "granted", consentByUid: "coach" }, { merge: true });
  again.set(doc(db, t("players/p3/wellness/alt")), restoredWellness("coach", {}, "p3"));
  await assertFails(again.commit());
});

test("Spieler und Eltern: Rechte unveraendert", async () => {
  // Kein Wiederherstellen ausserhalb der Frist, auch nicht mit Vermerk.
  await assertFails(setDoc(report("pl1"), restoredExertion("pl1")));
  await assertFails(setDoc(wellness("parent1"), restoredWellness("parent1")));
  // In der Frist wie bisher (ohne Vermerk); eine wiederhergestellte Angabe ueberschreiben sie in der Frist.
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), t("players/p1/wellness/heute")), restoredWellness("coach", {}, "p1", "heute", TODAY));
  });
  await assertSucceeds(setDoc(wellness("pl1", "p1", "heute"), { playerId: "p1", eventId: "heute", date: TODAY, fatigue: 4, sleep: 4, soreness: 4, stress: 4, by: "player", updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(report("parent1", "p1", "heute"), { playerId: "p1", eventId: "heute", date: TODAY, exertion: 3, by: "parent", updatedAt: serverTimestamp() }));
});

test("Medizin, Scout, Vereinsadmin, abgelaufene Zugaenge, fremde Teams und Abgemeldete duerfen nicht wiederherstellen", async () => {
  for (const uid of ["medic", "scout", "adminA", "oldcoach", "othercoach", "fremd"]) {
    await assertFails(setDoc(report(uid), restoredExertion(uid)));
    await assertFails(setDoc(wellness(uid), restoredWellness(uid)));
  }
  await assertFails(setDoc(report(null), restoredExertion(null)));
  // Der Trainer des fremden Teams darf dort (sein Team), der Trainer dieses Teams dort nicht.
  await assertSucceeds(setDoc(report("othercoach", "p1", "alt", OTHER), restoredExertion("othercoach")));
  await assertFails(setDoc(report("coach", "p1", "alt", OTHER), restoredExertion("coach")));
});
