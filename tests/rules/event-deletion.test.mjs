// Emulator-Tests: Termin loeschen, waehrend andere speichern (SCRUM-513). Geprueft wird der echte Ablauf der App
// (angular/src/app/core/firebase/event-deletion.ts) gegen die echten Regeln, mit zwei Trainern und einem Tab ohne Netz.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import * as sdk from "firebase/firestore";
import { collection, deleteDoc, deleteField, disableNetwork, doc, enableNetwork, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { deleteEventCompletely, deleteUnratedEvents } from "../../angular/src/app/core/firebase/event-deletion.ts";
import { eventBlocks } from "../../angular/src/app/core/firebase/event-blocks.ts";

const TEAM = "U14";
const t = (path) => `teams/${TEAM}/${path}`;
const TODAY = new Date().toISOString().slice(0, 10);
const PLAYERS = Array.from({ length: 26 }, (_, index) => `p${index + 1}`);
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-event-deletion",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

const as = (uid) => env.authenticatedContext(uid).firestore();
const admin = (work) => env.withSecurityRulesDisabled((context) => work(context.firestore()));
const context = (db, overrides = {}) => ({ sdk: { ...sdk, ...overrides }, db, teamId: TEAM, withCopies: true, statsVersion: 1 });
const event = (extra = {}) => ({ type: "Training", title: "Training", date: TODAY, ...extra });

/** Genau der Schreibvorgang von RatingsApi.saveRating (auch aeltere App-Versionen): Bewertung, Zusammenfassung, beide Kopien. */
function saveRating(db, eventId, playerId, effort = 2) {
  const batch = writeBatch(db);
  batch.set(doc(db, t(`events/${eventId}/ratings/${playerId}`)), { playerId, attendance: "present", effort, note: "" }, { merge: true });
  batch.set(doc(db, t(`playerStats/${playerId}`)), { playerId, version: 1, events: { [eventId]: { attendance: "present", effort } } }, { merge: true });
  batch.set(doc(db, t(`events/${eventId}/ratingValues/${playerId}`)), { playerId, attendance: "present", minutes: "", goals: "", assists: "" });
  batch.set(doc(db, t(`events/${eventId}/ratingGrades/${playerId}`)), { playerId, grade: effort, effort, ratedAt: serverTimestamp() });
  return batch.commit();
}
const saveNote = (db, eventId, playerId) => setDoc(doc(db, t(`events/${eventId}/privateNotes/${playerId}`)), { playerId, note: "intern" }, { merge: true });
/** Schreibvorgang von LiveTeamsApi.save (SCRUM-561): neues Team samt Spieler. */
function saveTeam(db, eventId, playerId = "p1", id = "teamRot12345") {
  const batch = writeBatch(db);
  batch.set(doc(db, t(`events/${eventId}/liveTeams/${id}`)), { name: "Team Rot", color: "red", order: 1 });
  batch.set(doc(db, t(`events/${eventId}/liveTeamPlayers/${playerId}`)), { playerId, team: id });
  return batch.commit();
}
const respond = (db, eventId) => setDoc(doc(db, t(`events/${eventId}/responses/p1`)), { playerId: "p1", status: "no", reason: "krank", by: "player", updatedAt: serverTimestamp() });
const report = (db, eventId) => setDoc(doc(db, t(`players/p1/selfReports/${eventId}`)), { playerId: "p1", eventId, date: TODAY, exertion: 5, by: "player", updatedAt: serverTimestamp() });
const wellness = (db, eventId) => setDoc(doc(db, t(`players/p1/wellness/${eventId}`)), { playerId: "p1", eventId, date: TODAY, fatigue: 3, by: "player", updatedAt: serverTimestamp() });
const scene = (db, eventId, uid = "coachB", id = `s-${eventId}`) => setDoc(doc(db, t(`tacticScenes/${id}`)), {
  playerId: "p1", eventId, eventDate: TODAY, eventType: "Training", decision: "good", execution: "success", context: "Szene", byUid: uid
});

/** Alles, was zu einem Termin irgendwo gespeichert ist (Pfade), an den Regeln vorbei gelesen. */
async function traces(eventId) {
  const found = [];
  await admin(async (db) => {
    if ((await getDoc(doc(db, t(`events/${eventId}`)))).exists()) found.push("event");
    for (const name of ["ratings", "ratingValues", "ratingGrades", "privateNotes", "responses", "liveTeams", "liveTeamPlayers"]) {
      (await getDocs(collection(db, t(`events/${eventId}/${name}`)))).docs.forEach((entry) => found.push(`${name}/${entry.id}`));
    }
    (await getDocs(query(collection(db, t("tacticScenes")), where("eventId", "==", eventId)))).docs.forEach((entry) => found.push(`tacticScenes/${entry.id}`));
    (await getDocs(collection(db, t("playerStats")))).docs.filter((entry) => eventId in (entry.data().events ?? {})).forEach((entry) => found.push(`playerStats/${entry.id}`));
    for (const id of PLAYERS) for (const kind of ["selfReports", "wellness"]) if ((await getDoc(doc(db, t(`players/${id}/${kind}/${eventId}`)))).exists()) found.push(`${kind}/${id}`);
  });
  return found;
}

/** SDK, das beim ersten passenden Aufruf von `name` erst `action` ausfuehrt – damit trifft der Test die Zeitluecke genau. */
function interrupt(name, matches, action, moment = "after") {
  let done = false;
  return {
    [name]: async (...args) => {
      const now = !done && matches(...args);
      if (now) done = true;
      if (now && moment === "before") await action();
      const result = await sdk[name](...args);
      if (now && moment === "after") await action();
      return result;
    }
  };
}
const readsRatings = (target) => String(target.path ?? "").endsWith("/ratings");

beforeEach(async () => {
  await env.clearFirestore();
  await admin(async (db) => {
    for (const uid of ["coachA", "coachB"]) await setDoc(doc(db, t(`members/${uid}`)), { role: "trainer" });
    await setDoc(doc(db, t("members/player")), { role: "player", playerId: "p1", expiresAt: null });
    await setDoc(doc(db, t("members/medic")), { role: "physio" });
    const batch = writeBatch(db);
    for (const id of PLAYERS) batch.set(doc(db, t(`players/${id}`)), { name: id, consentStatus: "granted" });
    for (const id of ["e1", "e2"]) batch.set(doc(db, t(`events/${id}`)), event());
    batch.set(doc(db, t("events/weg")), event({ deleting: "lauf-1" }));
    await batch.commit();
  });
});

test("Vorhandene Termine lassen sich weiter bewerten; an geloeschten oder gerade geloeschten Terminen wird alles abgelehnt", async () => {
  const coach = as("coachB");
  const player = as("player");
  await assertSucceeds(saveRating(coach, "e1", "p1"));
  await assertSucceeds(saveNote(coach, "e1", "p1"));
  await assertSucceeds(scene(coach, "e1"));
  await assertSucceeds(respond(player, "e1"));
  await assertSucceeds(report(player, "e1"));
  await assertSucceeds(wellness(player, "e1"));
  // Zweites Speichern (Aenderung) ebenso; `deleting: null` heisst aktiv.
  await admin((db) => updateDoc(doc(db, t("events/e1")), { deleting: null }));
  await assertSucceeds(saveRating(coach, "e1", "p1", 3));
  await assertSucceeds(respond(player, "e1"));
  // Bewertung vorhanden, damit bei den Angaben der Spieler nur der Termin selbst den Ausschlag gibt.
  await admin(async (db) => {
    for (const id of ["weg", "nie"]) await setDoc(doc(db, t(`events/${id}/ratings/p1`)), { playerId: "p1", attendance: "present" });
  });
  for (const id of ["weg", "nie"]) {
    await assertFails(saveRating(coach, id, "p1"));
    await assertFails(setDoc(doc(coach, t(`events/${id}/ratings/p1`)), { playerId: "p1" }, { merge: true }));
    await assertFails(setDoc(doc(coach, t(`events/${id}/ratingValues/p1`)), { playerId: "p1" }));
    await assertFails(setDoc(doc(coach, t(`events/${id}/ratingGrades/p1`)), { playerId: "p1", ratedAt: serverTimestamp() }));
    await assertFails(saveNote(coach, id, "p1"));
    await assertFails(scene(coach, id));
    await assertFails(saveTeam(coach, id));
    await assertFails(respond(player, id));
    await assertFails(report(player, id));
    await assertFails(wellness(player, id));
    // Aufraeumen geht trotzdem, aber nur fuer Trainer.
    for (const name of ["ratings", "ratingValues", "ratingGrades", "privateNotes", "responses"]) {
      await assertFails(deleteDoc(doc(player, t(`events/${id}/${name}/p1`))));
      await assertSucceeds(deleteDoc(doc(coach, t(`events/${id}/${name}/p1`))));
    }
  }
});

test("Kennzeichen und Termine aendern nur Trainer; eine Teilaenderung legt einen geloeschten Termin nicht neu an", async () => {
  for (const uid of ["player", "medic"]) {
    await assertFails(updateDoc(doc(as(uid), t("events/e1")), { deleting: "x" }));
    await assertFails(updateDoc(doc(as(uid), t("events/weg")), { deleting: deleteField() }));
    await assertFails(deleteDoc(doc(as(uid), t("events/e1"))));
    await assertFails(setDoc(doc(as(uid), t("events/neu")), event()));
  }
  const coach = as("coachA");
  await assertSucceeds(setDoc(doc(coach, t("events/neu")), event(), { merge: true }));
  await assertSucceeds(setDoc(doc(coach, t("events/neu")), { warmup: "11+ Kids" }, { merge: true }));
  await assertFails(setDoc(doc(coach, t("events/nie")), { warmup: "11+ Kids" }, { merge: true }));
  await assertSucceeds(updateDoc(doc(coach, t("events/weg")), { deleting: deleteField() }));
  await assertSucceeds(saveRating(coach, "weg", "p1"));
});

test("Loeschen entfernt alles, auch bei 26 Spielern; andere Termine bleiben", async () => {
  const coach = as("coachB");
  await Promise.all(PLAYERS.flatMap((id) => [saveRating(coach, "e1", id), saveNote(coach, "e1", id), saveRating(coach, "e2", id), saveTeam(coach, "e1", id)]));
  await saveTeam(coach, "e2");
  await scene(coach, "e1");
  await respond(as("player"), "e1");
  await report(as("player"), "e1");
  await wellness(as("player"), "e1");
  const other = await traces("e2");
  await deleteEventCompletely(context(as("coachA")), "e1");
  assert.deepEqual(await traces("e1"), []);
  assert.deepEqual(await traces("e2"), other);
});

test("Zweiter Trainer und Spieler speichern genau zwischen Abfrage und Loeschen: abgelehnt, nichts bleibt zurueck", async () => {
  const coachB = as("coachB");
  const player = as("player");
  await saveRating(coachB, "e1", "p1");
  await saveNote(coachB, "e1", "p1");
  const meanwhile = async () => {
    await assertFails(saveRating(coachB, "e1", "p2"));
    await assertFails(saveRating(coachB, "e1", "p1", 4));
    await assertFails(saveNote(coachB, "e1", "p3"));
    await assertFails(scene(coachB, "e1"));
    await assertFails(saveTeam(coachB, "e1"));
    await assertFails(respond(player, "e1"));
    await assertFails(report(player, "e1"));
    await assertFails(wellness(player, "e1"));
  };
  await deleteEventCompletely(context(as("coachA"), interrupt("getDocsFromServer", readsRatings, meanwhile)), "e1");
  assert.deepEqual(await traces("e1"), []);
});

test("Eine Bewertung unmittelbar vor dem Kennzeichnen wird mitgeloescht", async () => {
  const coachB = as("coachB");
  await deleteEventCompletely(context(as("coachA"), interrupt("runTransaction", () => true, () => saveRating(coachB, "e1", "p2"), "before")), "e1");
  assert.deepEqual(await traces("e1"), []);
});

test("Tab ohne Netz sendet erst nach dem Loeschen: abgelehnt, lokal zurueckgenommen, der Termin entsteht nicht neu", async () => {
  const tab = as("coachB");
  await getDoc(doc(tab, t("events/e1")));
  await disableNetwork(tab);
  const outcome = (pending) => pending.then(() => "gespeichert", (error) => error.code);
  const late = [saveRating(tab, "e1", "p1"), saveNote(tab, "e1", "p1"), scene(tab, "e1"), updateDoc(doc(tab, t("events/e1")), { title: "Neu" }), setDoc(doc(tab, t("events/e1")), { warmup: "11+ Kids" }, { merge: true }), saveTeam(tab, "e1")].map(outcome);
  await deleteEventCompletely(context(as("coachA")), "e1");
  await enableNetwork(tab);
  const codes = await Promise.all(late);
  assert.deepEqual(codes, ["permission-denied", "permission-denied", "permission-denied", "not-found", "permission-denied", "permission-denied"]);
  assert.deepEqual(await traces("e1"), []);
  assert.equal((await getDocs(collection(tab, t("events/e1/ratings")))).size, 0, "lokaler Stand wieder ohne die Bewertung");
});

test("Loeschen ueber eine Pause: mehrere Termine nacheinander, dazwischen speichert ein anderer Tab", async () => {
  const ids = ["serie-s1-2026-12-22", "serie-s1-2026-12-29", "serie-s1-2027-01-05"];
  const coachB = as("coachB");
  await admin(async (db) => { for (const id of ids) await setDoc(doc(db, t(`events/${id}`)), event()); });
  for (const id of ids) await saveRating(coachB, id, "p1");
  for (const [index, id] of ids.entries()) {
    // Beim zweiten Termin bewertet Trainer B den ersten (schon weg), diesen (wird geloescht) und den dritten (noch da).
    const meanwhile = async () => {
      if (index !== 1) return;
      await assertFails(saveRating(coachB, ids[0], "p2"));
      await assertFails(saveRating(coachB, ids[1], "p2"));
      await assertSucceeds(saveRating(coachB, ids[2], "p2"));
    };
    await deleteEventCompletely(context(as("coachA"), interrupt("getDocsFromServer", readsRatings, meanwhile)), id);
  }
  for (const id of ids) assert.deepEqual(await traces(id), [], id);
  // Pause geloescht: Der Termin entsteht unter derselben ID neu – ohne alte Daten.
  await assertSucceeds(setDoc(doc(as("coachA"), t(`events/${ids[1]}`)), event(), { merge: true }));
  assert.deepEqual(await traces(ids[1]), ["event"]);
  await assertSucceeds(saveRating(coachB, ids[1], "p1"));
});

test("Unterbrochenes Loeschen: Termin bleibt sichtbar, ist wiederholbar und laesst sich auch wieder freigeben", async () => {
  const coachA = as("coachA");
  for (const id of PLAYERS) await saveRating(as("coachB"), "e1", id);
  const broken = { writeBatch: () => { throw Object.assign(new Error("Verbindung weg"), { code: "unavailable" }); } };
  await assert.rejects(deleteEventCompletely(context(coachA, broken), "e1"), { code: "unavailable" });
  assert.equal((await getDoc(doc(coachA, t("events/e1")))).data().title, "Training");
  await assertFails(saveRating(as("coachB"), "e1", "p1"));
  // „Termin behalten“
  await assertSucceeds(updateDoc(doc(coachA, t("events/e1")), { deleting: deleteField() }));
  await assertSucceeds(saveRating(as("coachB"), "e1", "p1"));
  // Erneut unterbrochen, dann vom anderen Trainer zu Ende gebracht; ein weiterer Versuch danach ist harmlos.
  await assert.rejects(deleteEventCompletely(context(coachA, broken), "e1"));
  await deleteEventCompletely(context(as("coachB")), "e1");
  await deleteEventCompletely(context(coachA), "e1");
  assert.deepEqual(await traces("e1"), []);
});

test("Altlasten ohne Termin raeumt ein erneutes Loeschen auf", async () => {
  await admin(async (db) => {
    await setDoc(doc(db, t("events/alt/ratings/p1")), { playerId: "p1", attendance: "present" });
    await setDoc(doc(db, t("events/alt/privateNotes/p2")), { playerId: "p2", note: "intern" });
    await setDoc(doc(db, t("playerStats/p1")), { playerId: "p1", version: 1, events: { alt: { attendance: "present" } } });
  });
  await deleteEventCompletely(context(as("coachA")), "alt");
  assert.deepEqual(await traces("alt"), []);
});

test("Zwei Trainer loeschen gleichzeitig: beide sind fertig, nichts bleibt", async () => {
  for (const id of PLAYERS) await saveRating(as("coachB"), "e1", id);
  await Promise.all([deleteEventCompletely(context(as("coachA")), "e1"), deleteEventCompletely(context(as("coachB")), "e1")]);
  assert.deepEqual(await traces("e1"), []);
});

test("„Termin behalten“ waehrend eines laufenden Loeschens: der Termin bleibt, neue Bewertungen werden nicht angefasst", async () => {
  const coachB = as("coachB");
  await saveRating(coachB, "e1", "p1");
  const keep = async () => {
    await updateDoc(doc(coachB, t("events/e1")), { deleting: deleteField() });
    await saveRating(coachB, "e1", "p2");
  };
  // Vor der Kontrolle am Anfang des zweiten Durchgangs.
  await assert.rejects(deleteEventCompletely(context(as("coachA"), interrupt("getDocFromServer", () => true, keep, "before")), "e1"), { code: "event-kept" });
  const left = await traces("e1");
  assert.ok(left.includes("event") && left.includes("ratings/p2") && left.includes("playerStats/p2") && !left.includes("ratings/p1"), left.join());
});

test("Serie kuerzen: inzwischen bewertete Termine bleiben und sind wieder offen, unbewertete gehen samt Zu-/Absagen", async () => {
  const ids = Array.from({ length: 25 }, (_, index) => `serie-s1-${index}`);
  await admin(async (db) => { for (const id of ids) await setDoc(doc(db, t(`events/${id}`)), event()); });
  await respond(as("player"), ids[0]);
  await saveRating(as("coachB"), ids[3], "p1"); // nach der Vorschau, vor dem Entfernen
  assert.deepEqual(await deleteUnratedEvents(context(as("coachA")), ids), [ids[3]]);
  for (const id of ids.filter((_, index) => index !== 3)) assert.deepEqual(await traces(id), [], id);
  assert.ok((await traces(ids[3])).includes("ratings/p1"));
  await assertSucceeds(saveRating(as("coachB"), ids[3], "p2"));
});

test("Alte App-Version loescht wie bisher (ohne Kennzeichen, alles in einem Block); danach kommt nichts mehr nach", async () => {
  for (const id of PLAYERS) await saveRating(as("coachB"), "e1", id);
  const old = as("coachA");
  const batch = writeBatch(old);
  for (const id of PLAYERS) {
    for (const path of [`players/${id}/selfReports/e1`, `players/${id}/wellness/e1`, `events/e1/ratings/${id}`, `events/e1/ratingValues/${id}`, `events/e1/ratingGrades/${id}`]) batch.delete(doc(old, t(path)));
    batch.set(doc(old, t(`playerStats/${id}`)), { playerId: id, version: 1, events: { e1: deleteField() } }, { merge: true });
  }
  batch.delete(doc(old, t("events/e1")));
  await assertSucceeds(batch.commit());
  await assertFails(saveRating(as("coachB"), "e1", "p1"));
  assert.deepEqual(await traces("e1"), []);
});

test("Lese-Limit der Regeln: Sicherung mit 40 neuen Terminen und je 26 Bewertungen passt in die Bloecke der App", async () => {
  const coach = as("coachA");
  const ops = Array.from({ length: 40 }, (_, index) => `b${index}`).flatMap((id) => [
    { event: id, path: `events/${id}`, data: event({ deleting: null }) },
    ...PLAYERS.flatMap((player) => [
      { event: id, path: `events/${id}/ratings/${player}`, data: { playerId: player, attendance: "present" } },
      { event: id, path: `events/${id}/ratingValues/${player}`, data: { playerId: player, attendance: "present" } },
      { event: id, path: `events/${id}/ratingGrades/${player}`, data: { playerId: player, ratedAt: serverTimestamp() } }
    ])
  ]);
  // Auch der ungünstigste Fall: viele Termine mit je einer Bewertung.
  const sparse = Array.from({ length: 60 }, (_, index) => `c${index}`).flatMap((id) => [
    { event: id, path: `events/${id}`, data: event() },
    { event: id, path: `events/${id}/ratings/p1`, data: { playerId: "p1" } }
  ]);
  for (const block of eventBlocks([...ops, ...sparse], (op) => op.event, 450)) {
    const batch = writeBatch(coach);
    for (const op of block) batch.set(doc(coach, t(op.path)), op.data, { merge: true });
    await assertSucceeds(batch.commit());
  }
  assert.equal((await getDocs(collection(coach, t("events/b39/ratings")))).size, PLAYERS.length);
});
