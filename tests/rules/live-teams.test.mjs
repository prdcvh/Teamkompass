// Emulator-Tests: Teams im Live-Modus (SCRUM-561) unter events/{e}/liveTeams und events/{e}/liveTeamPlayers. Lesen und
// schreiben duerfen nur Trainer dieses Teams; gleichzeitige Aenderungen zweier Trainer gehen nicht verloren.
// Starten: siehe tests/rules/README.md. Nur erfundene Testdaten im Emulator.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import * as sdk from "firebase/firestore";
import { Timestamp, collection, deleteDoc, deleteField, disableNetwork, doc, enableNetwork, getDoc, getDocs, onSnapshot, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { deleteEventCompletely } from "../../angular/src/app/core/firebase/event-deletion.ts";

const TEAM = "U14";
const t = (path) => `teams/${TEAM}/${path}`;
const RULES = readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8");
const [RED, BLUE, GREEN] = ["teamRot12345", "teamBlau1234", "teamGruen123"];
const past = Timestamp.fromMillis(Date.now() - 86_400_000);
let env;

before(async () => { env = await initializeTestEnvironment({ projectId: "demo-live-teams", firestore: { rules: RULES } }); });
after(async () => { await env.cleanup(); });

const as = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
const admin = (work) => env.withSecurityRulesDisabled((context) => work(context.firestore()));
const team = (extra = {}) => ({ name: "Team Rot", color: "red", order: 1_766_600_000_000, ...extra });
const teamRef = (db, id = RED, event = "e1") => doc(db, t(`events/${event}/liveTeams/${id}`));
const linkRef = (db, player = "p1", event = "e1") => doc(db, t(`events/${event}/liveTeamPlayers/${player}`));
const link = (player, id) => ({ playerId: player, team: id });
/** Schreibvorgang von LiveTeamsApi.save. */
function save(db, id, { create, update, assign = [], release = [] }, event = "e1") {
  const batch = writeBatch(db);
  if (create) batch.set(teamRef(db, id, event), create);
  else if (update) batch.update(teamRef(db, id, event), update);
  for (const player of assign) batch.set(linkRef(db, player, event), link(player, id));
  for (const player of release) batch.delete(linkRef(db, player, event));
  return batch.commit();
}
const links = async () => {
  let found;
  await admin(async (db) => { found = Object.fromEntries((await getDocs(collection(db, t("events/e1/liveTeamPlayers")))).docs.map((entry) => [entry.id, entry.data().team])); });
  return found;
};

async function seed(environment) {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "clubs/A"), { name: "Verein A" });
    await setDoc(doc(db, "clubs/A/admins/admin"), { email: "admin@example.test" });
    await setDoc(doc(db, `teams/${TEAM}`), { clubId: "A", name: "U14" });
    const members = {
      coachA: { role: "trainer" }, coachB: { role: "trainer" }, oldCoach: { role: "trainer", expiresAt: past },
      player: { role: "player", playerId: "p1", expiresAt: null }, parent: { role: "parent", playerId: "p1", expiresAt: null },
      medic: { role: "physio" }, scout: { role: "scout" }, legacy: { role: "medical" }
    };
    for (const [uid, data] of Object.entries(members)) await setDoc(doc(db, t(`members/${uid}`)), data);
    await setDoc(doc(db, "teams/U15/members/otherCoach"), { role: "trainer" });
    for (const id of ["e1", "e2"]) await setDoc(doc(db, t(`events/${id}`)), { type: "Training", title: "Training", date: "2026-12-25" });
    await setDoc(doc(db, t("events/weg")), { type: "Training", title: "Training", date: "2026-12-25", deleting: "lauf-1" });
    await setDoc(teamRef(db, RED), team());
    await setDoc(teamRef(db, BLUE), team({ name: "Team Blau", color: "blue" }));
    await setDoc(linkRef(db, "p1"), link("p1", RED));
  });
}
beforeEach(() => seed(env));

test("Jeder Trainer des Teams liest, legt an, aendert und loescht die gemeinsamen Teams", async () => {
  for (const uid of ["coachA", "coachB"]) {
    const db = as(uid);
    await assertSucceeds(getDocs(collection(db, t("events/e1/liveTeams"))));
    await assertSucceeds(getDocs(collection(db, t("events/e1/liveTeamPlayers"))));
    await assertSucceeds(save(db, GREEN, { create: team({ name: "Team Grün", color: "green" }), assign: ["p1", "p2"] }));
    await assertSucceeds(save(db, GREEN, { update: { name: "Die Grünen" }, release: ["p2"] }));
    await assertSucceeds(updateDoc(teamRef(db, GREEN), { color: "orange" }));
    await assertSucceeds(deleteDoc(teamRef(db, GREEN)));
    await assertSucceeds(deleteDoc(linkRef(db, "p1")));
  }
});

test("Spieler, Eltern, Medizin, Scout, Vereinsadmin, fremde und abgelaufene Trainer, Fremde und nicht Angemeldete: kein Zugriff", async () => {
  for (const uid of ["player", "parent", "medic", "scout", "legacy", "admin", "otherCoach", "oldCoach", "stranger", null]) {
    const db = as(uid);
    for (const [ref, data] of [[teamRef(db), team()], [linkRef(db), link("p1", RED)]]) {
      await assertFails(getDoc(ref));
      await assertFails(getDocs(ref.parent));
      await assertFails(setDoc(ref, data));
      await assertFails(updateDoc(ref, data));
      await assertFails(deleteDoc(ref));
    }
    await assertFails(getDoc(teamRef(db, GREEN)), "auch ein nicht vorhandenes Team");
    await assertFails(setDoc(teamRef(db, GREEN), team()));
    await assertFails(setDoc(linkRef(db, "p2"), link("p2", RED)));
    await assertFails(getDocs(sdk.collectionGroup(db, "liveTeamPlayers")));
    await assertFails(getDocs(sdk.collectionGroup(db, "liveTeams")));
  }
  // Gegenprobe: Der Vereinsadmin liest den Termin selbst, die Rolle ist also richtig angelegt.
  await assertSucceeds(getDoc(doc(as("admin"), t("events/e1"))));
});

test("Team: nur Name, Farbe und Reihenfolge, nur gueltige Werte", async () => {
  const db = as("coachA");
  for (const good of [team({ name: "x" }), team({ name: "ä".repeat(20) }), ...["blue", "yellow", "green", "orange", "purple", "white", "black"].map((color) => team({ color }))]) {
    await assertSucceeds(setDoc(teamRef(db, GREEN), good));
  }
  const { order, ...withoutOrder } = team();
  const bad = {
    "leerer Name": team({ name: "" }), "nur Leerzeichen": team({ name: "   " }), "zu langer Name": team({ name: "x".repeat(21) }), "Name keine Zeichen": team({ name: 7 }),
    "unbekannte Farbe": team({ color: "#ff0000" }), "Farbe fehlt": { name: "Team Rot", order }, "Name fehlt": { color: "red", order }, "Reihenfolge fehlt": withoutOrder,
    "Reihenfolge kein int": team({ order: 1.5 }), "Reihenfolge Text": team({ order: "1" }), "Reihenfolge 0": team({ order: 0 }),
    "Spielernamen dabei": team({ players: ["Max"] }), leer: {}
  };
  for (const [name, data] of Object.entries(bad)) await assertFails(setDoc(teamRef(db, "teamNeu12345"), data), name);
  await assertFails(updateDoc(teamRef(db), { note: "x" }));
  await assertFails(updateDoc(teamRef(db), { color: deleteField() }));
  for (const id of ["kurz", "mit-Strich-123", "x".repeat(41)]) await assertFails(setDoc(teamRef(db, id), team()), id);
});

test("Zuordnung: nur die eigene Kennung und ein vorhandenes Team", async () => {
  const db = as("coachA");
  await assertSucceeds(setDoc(linkRef(db, "p2"), link("p2", BLUE)));
  const bad = {
    "andere Kennung": link("p9", RED), "Name dabei": { ...link("p2", RED), name: "Max" }, "ohne Team": { playerId: "p2" }, "ohne Kennung": { team: RED },
    "Team ist kein Text": link("p2", 5), "mehrere Teams": link("p2", [RED, BLUE]), "Team gibt es nicht": link("p2", GREEN), "Team mit Pfad": link("p2", `${RED}/x/y`), "Team leer": link("p2", "")
  };
  for (const [name, data] of Object.entries(bad)) await assertFails(setDoc(linkRef(db, "p2"), data), name);
  await assertFails(setDoc(linkRef(db, "p2", "e2"), link("p2", RED)), "Team eines anderen Termins");
});

test("Kein Termin, geloeschter oder gerade geloeschter Termin: keine Teams mehr, Aufraeumen geht weiter", async () => {
  const db = as("coachA");
  for (const event of ["nie", "weg"]) {
    await assertFails(save(db, GREEN, { create: team(), assign: ["p1"] }, event));
    await assertFails(setDoc(teamRef(db, GREEN, event), team()));
    await assertSucceeds(deleteDoc(teamRef(db, GREEN, event)));
    await assertSucceeds(deleteDoc(linkRef(db, "p1", event)));
  }
});

test("Ein grosses Team (40 Spieler) und vier Teams auf einmal passen in das Lese-Limit der Regeln", async () => {
  const db = as("coachA");
  await assertSucceeds(save(db, GREEN, { create: team(), assign: Array.from({ length: 40 }, (_, index) => `k${index}`) }));
  // So speichert spaeter „Teams auslosen“ (SCRUM-563).
  const batch = writeBatch(db);
  for (let number = 0; number < 4; number++) {
    batch.set(teamRef(db, `losTeam0000${number}`), team({ order: number + 1 }));
    for (let index = 0; index < 8; index++) batch.set(linkRef(db, `l${number}x${index}`), link(`l${number}x${index}`, `losTeam0000${number}`));
  }
  await assertSucceeds(batch.commit());
  // Punkte fuer ein Team gehen in einem Schreibvorgang raus.
  const points = writeBatch(db);
  for (let index = 0; index < 40; index++) points.set(doc(db, t(`events/e1/privateNotes/k${index}`)), { playerId: `k${index}`, live: { change123: 3 } }, { merge: true });
  await assertSucceeds(points.commit());
});

test("Ausgeloste Teams ersetzen die alten: loeschen, anlegen und zuordnen in einem Schreibvorgang", async () => {
  const db = as("coachA");
  await assertSucceeds(save(db, GREEN, { create: team({ name: "Team Gruen", color: "green", order: 3 }), assign: ["p3"] }));
  // Schreibvorgang von LiveTeamsApi.replaceTeams.
  const replace = (own, old, drafts) => {
    const batch = writeBatch(own);
    for (const id of old) batch.delete(teamRef(own, id));
    for (const [id, create, members] of drafts) {
      batch.set(teamRef(own, id), create);
      for (const player of members) batch.set(linkRef(own, player), link(player, id));
    }
    return batch.commit();
  };
  const drafts = [["losTeam00001", team({ order: 4 }), ["p1", "p3"]], ["losTeam00002", team({ name: "Team Blau", color: "blue", order: 5 }), ["p2"]]];
  await assertFails(replace(as("player"), [RED, BLUE, GREEN], drafts));
  assert.deepEqual(await links(), { p1: RED, p3: GREEN });
  await assertSucceeds(replace(db, [RED, BLUE, GREEN], drafts));
  assert.deepEqual((await getDocs(collection(db, t("events/e1/liveTeams")))).docs.map((entry) => entry.id), ["losTeam00001", "losTeam00002"]);
  assert.deepEqual(await links(), { p1: "losTeam00001", p2: "losTeam00002", p3: "losTeam00001" });
});

test("Zwei Trainer gleichzeitig: verschiedene Spieler und Felder bleiben beide, beim selben Spieler gilt der letzte", async () => {
  const [a, b] = [as("coachA"), as("coachB")];
  await Promise.all([
    save(a, RED, { update: { name: "Die Roten" }, assign: ["p2", "p3"] }),
    save(b, RED, { update: { color: "orange" }, assign: ["p4"] }),
    save(b, GREEN, { create: team({ name: "Team Grün", color: "green" }), assign: ["p5"] })
  ]);
  const red = (await getDoc(teamRef(a))).data();
  assert.deepEqual([red.name, red.color], ["Die Roten", "orange"]);
  assert.deepEqual(await links(), { p1: RED, p2: RED, p3: RED, p4: RED, p5: GREEN });
  await save(a, BLUE, { assign: ["p1"] });
  await save(b, GREEN, { assign: ["p1"] });
  assert.equal((await links()).p1, GREEN);
  await Promise.all([save(a, RED, { assign: ["p1"] }), save(b, BLUE, { assign: ["p1"] })]);
  assert.ok([RED, BLUE].includes((await links()).p1), "genau ein Team");
});

test("Aenderungen erscheinen beim anderen Trainer von selbst", async () => {
  const seen = [];
  const stop = onSnapshot(collection(as("coachB"), t("events/e1/liveTeams")), (snapshot) => seen.push(snapshot.docs.map((entry) => entry.data().name).sort().join()));
  const wait = async (text) => { for (let tries = 0; tries < 100 && seen.at(-1) !== text; tries++) await new Promise((done) => setTimeout(done, 50)); assert.equal(seen.at(-1), text); };
  await wait("Team Blau,Team Rot");
  await save(as("coachA"), GREEN, { create: team({ name: "Team Grün", color: "green" }) });
  await wait("Team Blau,Team Grün,Team Rot");
  await deleteDoc(teamRef(as("coachA"), RED));
  await wait("Team Blau,Team Grün");
  stop();
});

test("Team geloescht, waehrend ein anderer Trainer ohne Netz daran arbeitet: Es entsteht nicht neu, andere Aenderungen kommen an", async () => {
  const tab = as("coachB");
  await getDocs(collection(tab, t("events/e1/liveTeams")));
  await disableNetwork(tab);
  const outcome = (pending) => pending.then(() => "gespeichert", (error) => error.code);
  const late = [
    save(tab, RED, { update: { name: "Umbenannt" }, assign: ["p2"] }),
    save(tab, RED, { assign: ["p3"] }),
    save(tab, BLUE, { assign: ["p1"] }) // p1 war in Rot
  ].map(outcome);
  await deleteDoc(teamRef(as("coachA"), RED));
  await enableNetwork(tab);
  assert.deepEqual(await Promise.all(late), ["permission-denied", "permission-denied", "gespeichert"]);
  assert.equal((await getDoc(teamRef(as("coachA"), RED))).exists(), false);
  assert.deepEqual(await links(), { p1: BLUE });
});

test("Teams loeschen laesst die Punkte stehen; Termin loeschen raeumt die Einteilung mit auf", async () => {
  const db = as("coachA");
  await setDoc(doc(db, t("events/e1/privateNotes/p1")), { playerId: "p1", live: { change123: 3 } });
  await deleteDoc(teamRef(db, RED));
  assert.deepEqual((await getDoc(doc(db, t("events/e1/privateNotes/p1")))).data(), { playerId: "p1", live: { change123: 3 } });
  await deleteEventCompletely({ sdk, db, teamId: TEAM, withCopies: true, statsVersion: 1 }, "e1");
  assert.deepEqual(await links(), {});
  assert.equal((await getDocs(collection(db, t("events/e1/liveTeams")))).size, 0);
});

test("Alte Regeln (vor dem Livegang, z. B. Vorschau): Termine lassen sich weiter loeschen", async () => {
  const cut = (text, name) => {
    const start = text.indexOf(`        match /${name}/{`);
    assert.ok(start > 0, name);
    return text.slice(0, start) + text.slice(text.indexOf("\n        }\n", start) + 11);
  };
  const old = await initializeTestEnvironment({ projectId: "demo-live-teams-old", firestore: { rules: cut(cut(RULES, "liveTeams"), "liveTeamPlayers") } });
  try {
    await seed(old);
    const db = old.authenticatedContext("coachA").firestore();
    await assertFails(getDocs(collection(db, t("events/e1/liveTeams"))));
    await deleteEventCompletely({ sdk, db, teamId: TEAM, withCopies: true, statsVersion: 1 }, "e2");
    assert.equal((await getDoc(doc(db, t("events/e2")))).exists(), false);
  } finally {
    await old.cleanup();
  }
});
