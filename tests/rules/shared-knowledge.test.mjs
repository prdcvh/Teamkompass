// Emulator-Tests: freigegebenes Wissen (SCRUM-366) unter teams/{teamId}/sharedKnowledge/{id}. Geprüft wird: Spieler und
// Eltern-Zugänge lesen nur `audience` „members“ („Spieler und Eltern“), sonst niemand ohne Recht; Listenabfragen nur mit
// passendem Filter; schreiben nur der Trainer im festen Format; Zurücknehmen und Löschen wirken sofort; nie freigegebene
// Einträge „nur Trainer“ (Map in meta/settings) lesen nur Trainer und Vereinsadmin.
// Starten: siehe tests/rules/README.md. Es werden nur erfundene Testdaten im Emulator verwendet.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, collectionGroup, deleteDoc, deleteField, doc, getDoc, getDocs, onSnapshot, query, setDoc, Timestamp, updateDoc, where, writeBatch } from "firebase/firestore";

const TEAM = "TESTTEAM";
const OTHER = "ANDERESTEAM";
const t = (path, team = TEAM) => `teams/${team}/${path}`;
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-shared-knowledge",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

const past = () => Timestamp.fromMillis(Date.now() - 86_400_000);
const entry = { type: "link", title: "Hallenplan", url: "https://example.com/plan", description: "", category: "Termine" };
const shared = (audience) => ({ ...entry, audience, releasedOn: "2026-12-28" });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, t("")), { clubId: "club1", name: "Test", createdAt: Timestamp.now() });
    await setDoc(doc(db, "clubs/club1"), { name: "Testverein" });
    await setDoc(doc(db, "clubs/club1/admins/boss"), { uid: "boss", role: "admin" });
    await setDoc(doc(db, "clubs/club2/admins/otherBoss"), { uid: "otherBoss", role: "admin" });
    const members = {
      coach: { role: "trainer" },
      oldCoach: { role: "trainer", expiresAt: past() },
      medic: { role: "physio" },
      scout: { role: "scout" },
      legacyScout: { role: "medical" },
      pl1: { role: "player", playerId: "p1", expiresAt: null },
      parent1: { role: "parent", playerId: "p1", expiresAt: null },
      oldPlayer: { role: "player", playerId: "p2", expiresAt: past() },
      oldParent: { role: "parent", playerId: "p2", expiresAt: past() }
    };
    for (const [uid, data] of Object.entries(members)) await setDoc(doc(db, t(`members/${uid}`)), data);
    await setDoc(doc(db, t("members/otherCoach", OTHER)), { role: "trainer" });
    await setDoc(doc(db, t("members/otherPlayer", OTHER)), { role: "player", playerId: "x" });
    await setDoc(doc(db, t("meta/settings")), { knowledge: { intern: { ...entry, title: "Nur Trainer" } } });
    await setDoc(doc(db, t("sharedKnowledge/all")), shared("members"));
    // Unbekannte bzw. fehlende Zielgruppe (an der App vorbei angelegt): nie für Spieler und Eltern.
    await setDoc(doc(db, t("sharedKnowledge/unbekannt")), shared("parents"));
    await setDoc(doc(db, t("sharedKnowledge/ohne")), { ...entry, releasedOn: "2026-12-28" });
  });
});

const as = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
const list = (db, team = TEAM) => collection(db, t("sharedKnowledge", team));
const forMembers = (db, team = TEAM) => query(list(db, team), where("audience", "==", "members"));
const ids = async (q) => (await getDocs(q)).docs.map((d) => d.id).sort();

for (const [label, uid] of [["Spieler", "pl1"], ["Eltern-Zugang", "parent1"]]) {
  test(`${label}: nur „Spieler und Eltern“, als Einzelabruf und als Liste mit genau diesem Filter`, async () => {
    const db = as(uid);
    assert.deepEqual(await ids(forMembers(db)), ["all"]);
    await assertSucceeds(getDoc(doc(db, t("sharedKnowledge/all"))));
    await assertFails(getDoc(doc(db, t("sharedKnowledge/unbekannt"))));
    await assertFails(getDoc(doc(db, t("sharedKnowledge/ohne"))));
    await assertFails(getDocs(list(db)));
    await assertFails(getDocs(query(list(db), where("audience", "==", "parents"))));
    await assertFails(getDocs(query(list(db), where("audience", "in", ["members", "parents"]))));
    await assertFails(getDocs(query(list(db), where("type", "==", "link"))));
  });
}

test("„Nur Trainer“ (meta/settings): Trainer und Vereinsadmin lesen, Spieler und Eltern nicht; nur der Trainer ändert", async () => {
  await assertSucceeds(getDoc(doc(as("coach"), t("meta/settings"))));
  await assertSucceeds(getDoc(doc(as("boss"), t("meta/settings"))));
  for (const uid of ["pl1", "parent1", "medic", "scout", "legacyScout", "oldCoach", "oldPlayer", "oldParent", "otherCoach", "otherPlayer", "otherBoss", "fremd", null]) {
    await assertFails(getDoc(doc(as(uid), t("meta/settings"))));
  }
  for (const uid of ["boss", "pl1", "parent1"]) {
    await assertFails(setDoc(doc(as(uid), t("meta/settings")), { knowledge: { intern: entry } }, { merge: true }));
  }
});

test("Spieler und Eltern schreiben, ändern und löschen nichts – auch nicht die Zielgruppe", async () => {
  for (const uid of ["pl1", "parent1"]) {
    const db = as(uid);
    await assertFails(setDoc(doc(db, t("sharedKnowledge/neu")), shared("members")));
    await assertFails(updateDoc(doc(db, t("sharedKnowledge/all")), { title: "x" }));
    await assertFails(updateDoc(doc(db, t("sharedKnowledge/unbekannt")), { audience: "members" }));
    await assertFails(deleteDoc(doc(db, t("sharedKnowledge/all"))));
  }
});

test("Medizin, Scouts, abgelaufene Zugänge, Fremde, andere Teams und Nicht-Angemeldete lesen und schreiben nichts", async () => {
  for (const uid of ["medic", "scout", "legacyScout", "oldCoach", "oldPlayer", "oldParent", "otherCoach", "otherPlayer", "otherBoss", "fremd", null]) {
    const db = as(uid);
    for (const q of [list(db), forMembers(db)]) await assertFails(getDocs(q));
    await assertFails(getDoc(doc(db, t("sharedKnowledge/all"))));
    await assertFails(setDoc(doc(db, t("sharedKnowledge/neu")), shared("members")));
    await assertFails(deleteDoc(doc(db, t("sharedKnowledge/all"))));
  }
});

test("Niemand liest teamübergreifend (collectionGroup)", async () => {
  for (const uid of ["pl1", "parent1", "coach", "boss"]) {
    await assertFails(getDocs(query(collectionGroup(as(uid), "sharedKnowledge"), where("audience", "==", "members"))));
  }
});

test("Vereinsadmin des Vereins liest mit, ändert aber nichts", async () => {
  const db = as("boss");
  assert.deepEqual(await ids(list(db)), ["all", "ohne", "unbekannt"]);
  await assertSucceeds(getDoc(doc(db, t("sharedKnowledge/all"))));
  await assertFails(setDoc(doc(db, t("sharedKnowledge/neu")), shared("members")));
  await assertFails(updateDoc(doc(db, t("sharedKnowledge/all")), { title: "x" }));
  await assertFails(deleteDoc(doc(db, t("sharedKnowledge/all"))));
});

test("Trainer: Freigeben, Zurücknehmen und Löschen als ein Schreibvorgang mit meta/settings (wie die App)", async () => {
  const db = as("coach");
  const settings = doc(db, t("meta/settings"));
  const ref = doc(db, t("sharedKnowledge/intern"));
  const release = writeBatch(db);
  release.set(ref, shared("members"));
  release.set(settings, { knowledge: { intern: deleteField() } }, { merge: true });
  await assertSucceeds(release.commit());
  for (const uid of ["pl1", "parent1"]) assert.deepEqual(await ids(forMembers(as(uid))), ["all", "intern"]);
  assert.equal((await getDoc(settings)).data().knowledge.intern, undefined);
  assert.deepEqual(await ids(list(db)), ["all", "intern", "ohne", "unbekannt"]);

  const withdraw = writeBatch(db);
  withdraw.set(settings, { knowledge: { intern: entry } }, { merge: true });
  withdraw.delete(ref);
  await assertSucceeds(withdraw.commit());
  assert.deepEqual(await ids(forMembers(as("pl1"))), ["all"]);

  await assertSucceeds(deleteDoc(doc(db, t("sharedKnowledge/all"))));
  assert.deepEqual(await ids(forMembers(as("pl1"))), []);
});

test("Rücknahme, Löschen und Ändern kommen beim offenen Abo eines Spielers sofort an", async () => {
  const seen = [];
  const stop = onSnapshot(forMembers(as("pl1")), (snapshot) => seen.push(snapshot.docs.map((d) => d.data().title).join(",")));
  const until = async (value) => {
    for (let i = 0; i < 100 && seen.at(-1) !== value; i++) await new Promise((done) => setTimeout(done, 50));
    assert.equal(seen.at(-1), value);
  };
  const ref = doc(as("coach"), t("sharedKnowledge/all"));
  await until("Hallenplan");
  await setDoc(ref, { ...shared("members"), title: "Hallenplan neu" });
  await until("Hallenplan neu");
  await deleteDoc(ref);
  await until("");
  await setDoc(ref, shared("members"));
  await until("Hallenplan");
  await deleteDoc(ref);
  await until("");
  stop();
});

test("Nur das feste Format: https-Link, Zielgruppe „members“, keine weiteren Felder", async () => {
  const db = as("coach");
  const ref = doc(db, t("sharedKnowledge/neu"));
  await assertFails(setDoc(ref, shared("parents")));
  await assertSucceeds(setDoc(ref, shared("members")));
  await assertFails(updateDoc(ref, { audience: "parents" }));
  await assertSucceeds(setDoc(ref, { ...shared("members"), type: "glossary", url: null, description: "Regel 11" }));
  const bad = [
    { audience: "parents" },
    { audience: "trainer" },
    { audience: "alle" },
    { audience: ["members"] },
    { url: "http://example.com" },
    { url: "javascript:alert(1)" },
    { url: 5 },
    { title: "" },
    { title: "x".repeat(121) },
    { description: "x".repeat(2001) },
    { category: "x".repeat(41) },
    { type: "datei" },
    { releasedOn: null },
    { releasedOn: "heute" },
    { extra: "geheim" }
  ];
  for (const change of bad) await assertFails(setDoc(ref, { ...shared("members"), ...change }));
  for (const field of ["releasedOn", "audience"]) {
    const missing = { ...shared("members") };
    delete missing[field];
    await assertFails(setDoc(doc(db, t("sharedKnowledge/unvollstaendig")), missing));
  }
});
