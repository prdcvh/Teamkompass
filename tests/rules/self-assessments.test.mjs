// Emulator-Tests: Selbsteinschaetzung des Spielers (SCRUM-406, docs/beobachtungsanker.md §7) unter
// players/{playerId}/selfAssessments/{criterionId}. PO-Antwort "1a, 2a, 3a": lesen Trainer und der Spieler selbst (nicht die
// Eltern), ab 12 Jahren, nur mit dokumentierter Einwilligung. Starten: siehe tests/rules/README.md. Nur erfundene Testdaten.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch } from "firebase/firestore";

const OWN = "U17";
const CLUB = "club-koenigstein";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-self-assessments",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

/** Geburtsdatum: heute vor `years` Jahren, um `days` Tage verschoben. */
const born = (years, days = 0) => {
  const date = new Date(Date.now() + days * 86_400_000);
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date.toISOString().slice(0, 10);
};
const players = {
  p1: { consentStatus: "granted", birthdate: born(14) },
  pending: { consentStatus: "pending", birthdate: born(14) },
  noconsent: { birthdate: born(14) },
  revoked: { consentStatus: "revoked", birthdate: born(14) },
  young: { consentStatus: "granted", birthdate: born(12, 3) },
  twelve: { consentStatus: "granted", birthdate: born(12, -3) },
  nobirth: { consentStatus: "granted" },
  emptybirth: { consentStatus: "granted", birthdate: "" },
  badbirth: { consentStatus: "granted", birthdate: "05.05.2010" },
  numberbirth: { consentStatus: "granted", birthdate: 2010 }
};
const entry = (playerId, uid = `pl-${playerId}`, change = {}) => ({ playerId, framework: "selbst-1", answer: "often", byUid: uid, updatedAt: serverTimestamp(), ...change });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `clubs/${CLUB}/admins/clubadmin`), { role: "admin" });
    await setDoc(doc(db, `teams/${OWN}`), { clubId: CLUB, name: "Team U17", label: "U17", hasTrainer: true });
    await setDoc(doc(db, "teams/U15/members/otherCoach"), { role: "trainer" });
    const members = {
      coach: { role: "trainer" },
      oldCoach: { role: "trainer", expiresAt: new Date("2020-01-01T00:00:00Z") },
      medic: { role: "physio" },
      scout: { role: "scout" },
      parent1: { role: "parent", playerId: "p1", expiresAt: null },
      oldPlayer: { role: "player", playerId: "p1", expiresAt: new Date("2020-01-01T00:00:00Z") },
      ...Object.fromEntries(Object.keys(players).map((id) => [`pl-${id}`, { role: "player", playerId: id, expiresAt: null }]))
    };
    for (const [uid, data] of Object.entries(members)) await setDoc(doc(db, `teams/${OWN}/members/${uid}`), data);
    for (const [id, data] of Object.entries(players)) {
      await setDoc(doc(db, `teams/${OWN}/players/${id}`), { name: id, number: 1, status: "Fit", ...data });
      await setDoc(doc(db, path(id, "learning")), entry(id, `pl-${id}`, { updatedAt: Timestamp.now() }));
    }
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();
const path = (playerId, id = "afterMistake") => `teams/${OWN}/players/${playerId}/selfAssessments/${id}`;
const list = (uid, playerId) => getDocs(collection(as(uid), `teams/${OWN}/players/${playerId}/selfAssessments`));

test("Lesen: Trainer und der Spieler selbst; Eltern, andere Spieler, Medizin, Scout, Vereinsadmin, abgelaufene Zugänge und Fremde nie", async () => {
  for (const uid of ["coach", "pl-p1"]) {
    await assertSucceeds(getDoc(doc(as(uid), path("p1", "learning"))));
    await assertSucceeds(list(uid, "p1"));
  }
  for (const uid of ["parent1", "pl-twelve", "medic", "scout", "clubadmin", "otherCoach", "oldCoach", "oldPlayer", "stranger"]) {
    await assertFails(getDoc(doc(as(uid), path("p1", "learning"))));
    await assertFails(list(uid, "p1"));
    await assertFails(getDocs(query(collection(as(uid), `teams/${OWN}/players/p1/selfAssessments`), where("playerId", "==", "p1"))));
  }
  await assertFails(getDocs(query(collectionGroup(as("coach"), "selfAssessments"), where("playerId", "==", "p1"))));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), path("p1", "learning"))));
});

test("Schreiben: nur der Spieler selbst – anlegen, ändern, mehrere Antworten mit Löschen in einem Schreibvorgang", async () => {
  const db = as("pl-p1");
  await assertSucceeds(setDoc(doc(db, path("p1")), entry("p1")));
  await assertSucceeds(setDoc(doc(db, path("p1")), entry("p1", "pl-p1", { answer: "rarely" })));
  const batch = writeBatch(db);
  batch.set(doc(db, path("p1", "communication")), entry("p1", "pl-p1", { answer: "sometimes" }));
  batch.set(doc(db, path("p1", "responsibility")), entry("p1", "pl-p1", { answer: "mostly" }));
  batch.delete(doc(db, path("p1", "learning")));
  await assertSucceeds(batch.commit());
  for (const uid of ["coach", "parent1", "pl-twelve", "medic", "scout", "clubadmin", "otherCoach", "oldCoach", "oldPlayer", "stranger"]) {
    await assertFails(setDoc(doc(as(uid), path("p1")), entry("p1", uid)));
    await assertFails(updateDoc(doc(as(uid), path("p1", "communication")), { answer: "often", byUid: uid, updatedAt: serverTimestamp() }));
  }
});

test("Schreiben: falsches Konto, falscher Zeitpunkt, fremde Felder, Werte oder Kriterien werden abgelehnt", async () => {
  const db = as("pl-p1");
  const bad = [
    { byUid: "coach" }, { playerId: "twelve" }, { answer: "gut" }, { answer: 4 }, { answer: null }, { framework: "anker-1" }, { framework: 1 },
    { updatedAt: Timestamp.fromMillis(Date.now() - 86_400_000) }, { updatedAt: "2026-12-22" }, { text: "Freitext" }, { value: 5 }
  ];
  for (const change of bad) await assertFails(setDoc(doc(db, path("p1")), entry("p1", "pl-p1", change)));
  for (const field of ["playerId", "framework", "answer", "byUid", "updatedAt"]) {
    const data = entry("p1");
    delete data[field];
    await assertFails(setDoc(doc(db, path("p1")), data));
  }
  await assertFails(setDoc(doc(db, path("p1", "talent")), entry("p1")));
});

test("Einwilligung und Alter: ohne „dokumentiert“, unter 12 oder ohne brauchbares Geburtsdatum liest und schreibt der Spieler nichts", async () => {
  await assertSucceeds(setDoc(doc(as("pl-twelve"), path("twelve")), entry("twelve")));
  await assertSucceeds(list("pl-twelve", "twelve"));
  for (const id of ["pending", "noconsent", "revoked", "young", "nobirth", "emptybirth", "badbirth", "numberbirth"]) {
    await assertFails(setDoc(doc(as(`pl-${id}`), path(id)), entry(id)));
    await assertFails(getDoc(doc(as(`pl-${id}`), path(id, "learning"))));
    await assertFails(list(`pl-${id}`, id));
    // Der Trainer liest weiter, um löschen zu können.
    await assertSucceeds(list("coach", id));
  }
});

test("Widerruf nach der Antwort: Spieler sieht nichts mehr; löschen können Trainer und der Spieler selbst, sonst niemand", async () => {
  await assertSucceeds(updateDoc(doc(as("coach"), `teams/${OWN}/players/p1`), { consentStatus: "revoked" }));
  await assertFails(list("pl-p1", "p1"));
  for (const uid of ["parent1", "pl-twelve", "medic", "scout", "clubadmin", "otherCoach", "oldCoach", "oldPlayer"]) {
    await assertFails(deleteDoc(doc(as(uid), path("p1", "learning"))));
  }
  await assertSucceeds(deleteDoc(doc(as("pl-p1"), path("p1", "learning"))));
  await assertSucceeds(deleteDoc(doc(as("coach"), path("revoked", "learning"))));
});
