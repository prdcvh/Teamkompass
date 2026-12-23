// Emulator-Tests: Beschwerden im Check-in (SCRUM-273) unter players/{playerId}/wellness/{eventId} (Felder complaint,
// painArea und painLevel = Schmerzstaerke 0-10, SCRUM-296). Nur mit dokumentierter Einwilligung UND gesonderter Zusatz-Einwilligung (complaintConsent) speicherbar,
// nur feste Werte, Stelle und Staerke nur bei Schmerzen. Lesen und Loeschen wie das uebrige Befinden. Starten: siehe
// tests/rules/README.md. Es werden nur erfundene Testdaten im Emulator verwendet.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, Timestamp } from "firebase/firestore";

const TEAM = "TESTTEAM";
const t = (path) => `teams/${TEAM}/${path}`;
const TODAY = new Date().toISOString().slice(0, 10);
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-complaint",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const members = {
      coach: { role: "trainer" },
      medic: { role: "physio" },
      scout: { role: "scout" },
      pl1: { role: "player", playerId: "p1", expiresAt: null },
      parent1: { role: "parent", playerId: "p1", expiresAt: null },
      pl2: { role: "player", playerId: "p2", expiresAt: null },
      pl3: { role: "player", playerId: "p3", expiresAt: null },
      pl4: { role: "player", playerId: "p4", expiresAt: null }
    };
    for (const [uid, data] of Object.entries(members)) await setDoc(doc(db, t(`members/${uid}`)), data);
    // p1: Einwilligung + Zusatz; p2: nur Einwilligung; p3: Zusatz, aber Einwilligung widerrufen; p4: Zusatz ausgetragen.
    await setDoc(doc(db, t("players/p1")), { name: "Eins", consentStatus: "granted", complaintConsent: true });
    await setDoc(doc(db, t("players/p2")), { name: "Zwei", consentStatus: "granted" });
    await setDoc(doc(db, t("players/p3")), { name: "Drei", consentStatus: "revoked", complaintConsent: true });
    await setDoc(doc(db, t("players/p4")), { name: "Vier", consentStatus: "granted", complaintConsent: false });
    await setDoc(doc(db, t("events/heute")), { title: "Training", date: TODAY, exertion: 5 });
    for (const p of ["p1", "p2", "p3", "p4"]) {
      await setDoc(doc(db, t(`events/heute/ratings/${p}`)), { playerId: p, attendance: "present" });
      await setDoc(doc(db, t(`players/${p}/wellness/alt`)), { playerId: p, eventId: "alt", date: TODAY, fatigue: 4, sleep: 4, soreness: 4, stress: 4, complaint: "pain", painArea: "knee", by: "player", updatedAt: Timestamp.now() });
    }
  });
});

const as = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
const wellness = (uid, playerId = "p1", eventId = "heute") => doc(as(uid), t(`players/${playerId}/wellness/${eventId}`));
const answers = (by, extra = {}, playerId = "p1") =>
  ({ playerId, eventId: "heute", date: TODAY, fatigue: null, sleep: null, soreness: null, stress: null, by, updatedAt: serverTimestamp(), ...extra });

test("Beschwerden mit Einwilligung und Zusatz-Einwilligung: feste Werte, Stelle bei Schmerzen", async () => {
  await assertSucceeds(setDoc(wellness("pl1"), answers("player", { complaint: "none" })));
  await assertSucceeds(setDoc(wellness("pl1"), answers("player", { complaint: "ill" })));
  await assertSucceeds(setDoc(wellness("pl1"), answers("player", { complaint: "pain" })));
  await assertSucceeds(setDoc(wellness("pl1"), answers("player", { complaint: "pain", painArea: "heelFoot", soreness: 6 })));
  await assertSucceeds(setDoc(wellness("parent1"), answers("parent", { complaint: "pain", painArea: "other" })));
});

test("Beschwerden: keine anderen Werte, keine Stelle ohne Schmerzen, kein Freitext", async () => {
  for (const value of ["krank", "PAIN", 1, true, ""]) await assertFails(setDoc(wellness("pl1"), answers("player", { complaint: value })));
  await assertFails(setDoc(wellness("pl1"), answers("player", { complaint: "ill", painArea: "knee" })));
  await assertFails(setDoc(wellness("pl1"), answers("player", { complaint: "none", painArea: "knee" })));
  await assertFails(setDoc(wellness("pl1"), answers("player", { painArea: "knee" })));
  for (const area of ["Knie links", "kopf", 3]) await assertFails(setDoc(wellness("pl1"), answers("player", { complaint: "pain", painArea: area })));
  await assertFails(setDoc(wellness("pl1"), answers("player", { complaint: "pain", note: "seit Montag" })));
});

test("Schmerzstaerke (SCRUM-296): freiwillig, ganze Zahl 0-10, nur bei Schmerzen", async () => {
  for (const level of [0, 1, 6, 10]) await assertSucceeds(setDoc(wellness("pl1"), answers("player", { complaint: "pain", painLevel: level })));
  await assertSucceeds(setDoc(wellness("pl1"), answers("player", { complaint: "pain", painArea: "knee", painLevel: 7 })));
  await assertSucceeds(setDoc(wellness("parent1"), answers("parent", { complaint: "pain", painLevel: 3 })));
  await assertSucceeds(setDoc(wellness("pl1"), answers("player", { complaint: "pain", painLevel: null })));
  for (const level of [-1, 11, 5.5, "7", true]) await assertFails(setDoc(wellness("pl1"), answers("player", { complaint: "pain", painLevel: level })));
  for (const complaint of ["ill", "none"]) await assertFails(setDoc(wellness("pl1"), answers("player", { complaint, painLevel: 7 })));
  await assertFails(setDoc(wellness("pl1"), answers("player", { painLevel: 7 })));
});

test("Schmerzstaerke: ohne Zusatz-Einwilligung, bei Widerruf oder von anderen nicht speicherbar", async () => {
  for (const [uid, p] of [["pl2", "p2"], ["pl4", "p4"], ["pl3", "p3"]]) {
    await assertFails(setDoc(wellness(uid, p), answers("player", { complaint: "pain", painLevel: 7 }, p)));
    await assertFails(setDoc(wellness(uid, p), answers("player", { painLevel: 7 }, p)));
  }
  for (const uid of [null, "coach", "medic", "scout", "pl2"]) await assertFails(setDoc(wellness(uid), answers("player", { complaint: "pain", painLevel: 7 })));
});

test("Ohne Zusatz-Einwilligung keine Beschwerden – die übrigen Befindensfragen gehen weiter", async () => {
  for (const [uid, p] of [["pl2", "p2"], ["pl4", "p4"]]) {
    await assertFails(setDoc(wellness(uid, p), answers("player", { complaint: "none" }, p)));
    await assertFails(setDoc(wellness(uid, p), answers("player", { complaint: "pain", painArea: "knee" }, p)));
    await assertSucceeds(setDoc(wellness(uid, p), answers("player", { fatigue: 3 }, p)));
  }
  // Einwilligung widerrufen: auch mit Zusatz nichts (Befinden insgesamt gesperrt).
  await assertFails(setDoc(wellness("pl3", "p3"), answers("player", { complaint: "ill" }, "p3")));
});

test("Fremde und andere Rollen schreiben keine Beschwerden", async () => {
  await assertFails(setDoc(wellness("pl2", "p1"), answers("player", { complaint: "ill" })));
  for (const uid of [null, "coach", "medic", "scout"]) await assertFails(setDoc(wellness(uid), answers("player", { complaint: "ill" })));
});

test("Beschwerden lesen wie das Befinden; löschen nur das Trainerteam", async () => {
  for (const uid of ["coach", "medic", "pl1", "parent1"]) await assertSucceeds(getDoc(wellness(uid, "p1", "alt")));
  await assertSucceeds(getDoc(wellness("coach", "p3", "alt")));
  for (const uid of ["medic", "pl3"]) await assertFails(getDoc(wellness(uid, "p3", "alt")));
  for (const uid of [null, "scout", "pl2"]) await assertFails(getDoc(wellness(uid, "p1", "alt")));
  for (const uid of ["pl1", "parent1", "medic"]) await assertFails(deleteDoc(wellness(uid, "p1", "alt")));
  await assertSucceeds(deleteDoc(wellness("coach", "p3", "alt")));
});
