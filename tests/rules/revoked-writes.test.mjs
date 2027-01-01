// Emulator-Tests: Nach dem Widerruf keine neuen oder geaenderten Gesundheitsdaten (SCRUM-578).
// Abwesenheiten, Messwerte, Feldtests und Status/"verletzt bis/seit" am Spieler - in eigenen und fremden Teams.
// "offen" in eigenen Teams bleibt wie bisher. Nur erfundene Testdaten im Emulator.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { deleteDoc, deleteField, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { eventBlocks, ruleReadKey } from "../../angular/src/app/core/firebase/event-blocks.ts";

const OWN = "U17";
const FOREIGN = "Xy7Fremd0000Verein01";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-revoked-writes",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

const members = { coach: { role: "trainer" }, medic: { role: "physio" }, pl1: { role: "player", playerId: "revoked", expiresAt: null }, parent1: { role: "parent", playerId: "revoked", expiresAt: null } };
const consents = { revoked: "revoked", pending: "pending", granted: "granted" };
const injured = { status: "Verletzt", injuryUntil: "2026-12-01", injuredSince: "2026-11-01" };
const player = (id, consentStatus, extra = {}) => ({ name: id, number: 1, status: "Fit", injuryUntil: "", injuredSince: "", consentStatus, ...(consentStatus === "granted" ? { consentByUid: "coach" } : {}), ...extra });
const absence = (playerId, extra = {}) => ({ playerId, type: "injury", label: "Knie", from: "2026-11-01", to: "", ...extra });
const growth = (playerId, extra = {}) => ({ playerId, date: "2026-11-01", height: 170, weight: 60, ...extra });
const review = { at: "2026-11-02T10:00:00.000Z", by: "coach", byUid: "coach" };
const sprint = (playerId) => ({
  playerId, kind: "fieldTest", date: "2026-11-01", sessionId: "s1", protocolId: "sprint-10", protocolVersion: "1.0", unit: "s", method: "light-gate",
  tester: "coach", surface: "grass", conditions: "", attempts: [{ n: 1, value: 2.01, valid: true }], recordedAt: "2026-11-01T10:00:00.000Z"
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const team of [OWN, FOREIGN]) {
      const t = (path) => doc(db, `teams/${team}/${path}`);
      for (const [uid, data] of Object.entries(members)) await setDoc(t(`members/${uid}`), data);
      for (const [id, consentStatus] of Object.entries(consents)) {
        await setDoc(t(`players/${id}`), player(id, consentStatus));
        await setDoc(t(`players/${id}/absences/a1`), absence(id));
        await setDoc(t(`players/${id}/measurements/m1`), growth(id, { quality: "flagged", review }));
        await setDoc(t(`players/${id}/measurements/ft1`), sprint(id));
      }
      // Widerrufen, aber noch mit Gesundheitsangaben aus der Zeit davor (der Trainer hat noch nicht geloescht).
      await setDoc(t("players/old"), player("old", "revoked", injured));
    }
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();
const ref = (team, path, uid = "coach") => doc(as(uid), `teams/${team}/${path}`);

test("Widerrufen: keine neuen oder geaenderten Abwesenheiten, Messwerte und Feldtests - in jedem Team", async () => {
  for (const team of [OWN, FOREIGN]) {
    await assertFails(setDoc(ref(team, "players/revoked/absences/neu"), absence("revoked")));
    await assertFails(updateDoc(ref(team, "players/revoked/absences/a1"), { label: "anders" }));
    await assertFails(updateDoc(ref(team, "players/revoked/absences/a1"), { to: "2026-12-01" }));
    await assertFails(updateDoc(ref(team, "players/revoked/absences/a1"), { to: deleteField() }));
    await assertFails(setDoc(ref(team, "players/revoked/measurements/neu"), growth("revoked")));
    await assertFails(updateDoc(ref(team, "players/revoked/measurements/m1"), { height: 171 }));
    await assertFails(updateDoc(ref(team, "players/revoked/measurements/m1"), { height: deleteField() }));
    await assertFails(updateDoc(ref(team, "players/revoked/measurements/m1"), { review: { at: serverTimestamp(), by: "coach", byUid: "coach" } }));
    await assertFails(setDoc(ref(team, "players/revoked/measurements/neu2"), sprint("revoked")));
    await assertFails(updateDoc(ref(team, "players/revoked/measurements/ft1"), { tester: "Andere Person" }));
  }
});

test("Widerrufen: Loeschen und die Bestaetigung zuruecknehmen gehen weiter", async () => {
  for (const team of [OWN, FOREIGN]) {
    // Unveraendertes Zurueckschreiben speichert nichts Neues.
    await assertSucceeds(setDoc(ref(team, "players/revoked/absences/a1"), absence("revoked")));
    await assertSucceeds(updateDoc(ref(team, "players/revoked/measurements/m1"), { review: deleteField() }));
    await assertSucceeds(deleteDoc(ref(team, "players/revoked/absences/a1")));
    await assertSucceeds(deleteDoc(ref(team, "players/revoked/measurements/m1")));
    await assertSucceeds(deleteDoc(ref(team, "players/revoked/measurements/ft1")));
  }
});

test("Offen und dokumentiert im eigenen Team wie bisher, fremdes Team nur dokumentiert", async () => {
  for (const [team, id, allowed] of [[OWN, "pending", true], [OWN, "granted", true], [FOREIGN, "pending", false], [FOREIGN, "granted", true]]) {
    const check = allowed ? assertSucceeds : assertFails;
    await check(setDoc(ref(team, `players/${id}/absences/neu`), absence(id)));
    await check(updateDoc(ref(team, `players/${id}/absences/a1`), { label: "anders" }));
    await check(setDoc(ref(team, `players/${id}/measurements/neu`), growth(id)));
    await check(updateDoc(ref(team, `players/${id}/measurements/m1`), { height: 171 }));
    await check(setDoc(ref(team, `players/${id}/measurements/neu2`), sprint(id)));
    await check(updateDoc(ref(team, `players/${id}`), { status: "Verletzt", injuryUntil: "2026-12-24", injuredSince: "2026-11-24" }));
  }
});

test("Ohne Spielerdokument speichert das eigene Team wie bisher, ein fremdes nicht", async () => {
  await assertSucceeds(setDoc(ref(OWN, "players/weg/absences/a1"), absence("weg")));
  await assertFails(setDoc(ref(FOREIGN, "players/weg/absences/a1"), absence("weg")));
});

test("Neue Einwilligung und Eintrag im selben Schreibvorgang gehen, Widerruf und Eintrag nicht", async () => {
  for (const team of [OWN, FOREIGN]) {
    const db = as("coach");
    const grant = writeBatch(db);
    grant.set(doc(db, `teams/${team}/players/revoked`), { consentStatus: "granted", consentByUid: "coach" }, { merge: true });
    grant.set(doc(db, `teams/${team}/players/revoked/absences/neu`), absence("revoked"));
    await assertSucceeds(grant.commit());

    const revoke = writeBatch(db);
    revoke.set(doc(db, `teams/${team}/players/granted`), { consentStatus: "revoked" }, { merge: true });
    revoke.set(doc(db, `teams/${team}/players/granted/absences/neu`), absence("granted"));
    await assertFails(revoke.commit());
  }
});

test("Widerrufen: keine neuen oder geaenderten Gesundheitsangaben am Spieler - in jedem Team", async () => {
  for (const team of [OWN, FOREIGN]) {
    for (const data of [{ status: "Verletzt" }, { status: "Angeschlagen" }, { injuryUntil: "2026-12-24" }, { injuredSince: "2026-11-24" }]) {
      await assertFails(updateDoc(ref(team, "players/revoked"), data));
    }
    await assertFails(setDoc(ref(team, "players/neu"), player("neu", "revoked", { status: "Angeschlagen" })));
    await assertSucceeds(setDoc(ref(team, "players/neu"), player("neu", "revoked")));
    await assertSucceeds(updateDoc(ref(team, "players/revoked"), { name: "Neuer Name" }));
  }
  await assertFails(updateDoc(ref(OWN, "players/old"), { injuryUntil: "2027-01-31" }));
  await assertFails(updateDoc(ref(OWN, "players/old"), { status: "Angeschlagen" }));
  // Widerruf und gleichzeitig neue Angaben: nein. Widerruf bei unveraenderten Angaben: ja (eigenes Team).
  await assertFails(updateDoc(ref(OWN, "players/pending"), { consentStatus: "revoked", status: "Verletzt" }));
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `teams/${OWN}/players/pending`), player("pending", "pending", injured)));
  await assertSucceeds(updateDoc(ref(OWN, "players/pending"), { consentStatus: "revoked" }));
});

test("Widerrufen mit alten Angaben: eigenes Team darf anderes aendern, auf Fit setzen und neu dokumentieren", async () => {
  await assertSucceeds(setDoc(ref(OWN, "players/old"), player("old", "revoked", { ...injured, name: "Umbenannt" }), { merge: true }));
  await assertSucceeds(updateDoc(ref(OWN, "players/old"), { injuryUntil: "" }));
  await assertSucceeds(updateDoc(ref(OWN, "players/old"), { status: "Fit", injuredSince: "" }));
  for (const team of [OWN, FOREIGN]) {
    await assertSucceeds(updateDoc(ref(team, "players/revoked"), { consentStatus: "granted", consentByUid: "coach", status: "Verletzt" }));
  }
  // Fremdes Team: wie bisher nur zusammen mit dem Zuruecksetzen.
  await assertFails(updateDoc(ref(FOREIGN, "players/old"), { name: "Umbenannt" }));
  await assertSucceeds(updateDoc(ref(FOREIGN, "players/old"), { status: "Fit", injuryUntil: "", injuredSince: "" }));
});

test("Medizin, Spieler und Eltern schreiben wie bisher nichts davon", async () => {
  for (const uid of ["medic", "pl1", "parent1"]) {
    await assertFails(setDoc(ref(OWN, "players/revoked/absences/neu", uid), absence("revoked")));
    await assertFails(setDoc(ref(OWN, "players/revoked/measurements/neu", uid), growth("revoked")));
    await assertFails(updateDoc(ref(OWN, "players/revoked/measurements/m1", uid), { review: deleteField() }));
  }
});

// Lese-Limit der Regeln (20 Zugriffe je Schreibvorgang): Die Pruefung liest je Spieler das Spielerdokument. Das Einspielen
// einer Sicherung teilt deshalb in Bloecke mit hoechstens 8 verschiedenen Terminen oder Spielern (backup.api.ts).
test("Grosse Sicherung: Abwesenheiten und Messungen von 40 Spielern und 10 Termine in den Bloecken der App", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (let i = 0; i < 40; i++) await setDoc(doc(ctx.firestore(), `teams/${OWN}/players/s${i}`), player(`s${i}`, "pending"));
  });
  const ops = [];
  for (let e = 0; e < 10; e++) ops.push({ path: `events/e${e}`, data: { title: "Training", date: "2026-11-01" } }, { path: `events/e${e}/ratings/s0`, data: { playerId: "s0" } });
  for (let i = 0; i < 40; i++) {
    ops.push({ path: `players/s${i}/absences/a`, data: absence(`s${i}`) });
    ops.push({ path: `players/s${i}/measurements/m`, data: growth(`s${i}`) });
  }
  const db = as("coach");
  for (const block of eventBlocks(ops, (op) => ruleReadKey(op.path.split("/")), 450)) {
    const batch = writeBatch(db);
    for (const op of block) batch.set(doc(db, `teams/${OWN}/${op.path}`), op.data);
    await assertSucceeds(batch.commit());
  }
});

// Eine noch offene aeltere App-Fassung teilt nur nach Terminen: Unveraendertes Zurueckschreiben braucht kein Nachschlagen,
// neu angelegte Eintraege gehen fuer bis zu 18 Spieler je Schreibvorgang. Mehr lehnt die Datenbank ab, bis die App neu laedt.
test("Aeltere App-Fassung: unveraendert zurueckschreiben fuer 40 Spieler, neu anlegen fuer 18 Spieler in einem Schreibvorgang", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (let i = 0; i < 40; i++) {
      await setDoc(doc(ctx.firestore(), `teams/${OWN}/players/s${i}`), player(`s${i}`, "pending"));
      await setDoc(doc(ctx.firestore(), `teams/${OWN}/players/s${i}/absences/a`), absence(`s${i}`));
      await setDoc(doc(ctx.firestore(), `teams/${OWN}/players/s${i}/measurements/m`), growth(`s${i}`));
    }
  });
  const db = as("coach");
  const again = writeBatch(db);
  for (let i = 0; i < 40; i++) {
    again.set(doc(db, `teams/${OWN}/players/s${i}/absences/a`), absence(`s${i}`));
    again.set(doc(db, `teams/${OWN}/players/s${i}/measurements/m`), growth(`s${i}`));
  }
  await assertSucceeds(again.commit());
  const fresh = writeBatch(db);
  for (let i = 0; i < 18; i++) fresh.set(doc(db, `teams/${OWN}/players/s${i}/absences/neu`), absence(`s${i}`));
  await assertSucceeds(fresh.commit());
});
