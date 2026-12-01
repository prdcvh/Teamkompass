// Emulator-Tests: weitere Vereinsadmins per Admincode (SCRUM-289). Ein Admin legt fuer den eigenen Verein einen Code
// "admin" an; wer ihn einloest, wird Vereinsadmin OHNE Team (kein Trainer, keine Teammitgliedschaft). Niemand ernennt
// sich selbst, ein Code gilt nur einmal, nur fuer seinen Verein und nur, solange der Einladende Admin ist. Ein Admin
// ohne Team liest genau das, was die Vereinsuebersicht zeigt - und nichts von fremden Vereinen.
// Starten: siehe tests/rules/README.md. Nur erfundene Testdaten im Emulator.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { Timestamp, collection, collectionGroup, doc, getDoc, getDocs, query, setDoc, deleteDoc, updateDoc, where, writeBatch, serverTimestamp } from "firebase/firestore";

const FAR = Timestamp.fromMillis(Date.now() + 7 * 24 * 3600 * 1000);
const PAST = Timestamp.fromMillis(Date.now() - 60 * 1000);
const CODE = "ADMXNCODE2ABCDEF";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-club-admin-invite",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

const adminInvite = (extra = {}) => ({ kind: "admin", clubId: "A", teamId: "", expiresAt: FAR, createdAt: Timestamp.now(), email: null, createdBy: "adminA", ...extra });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const club of ["A", "B"]) {
      await setDoc(doc(db, `clubs/${club}`), { name: `Verein ${club}`, logoUrl: null });
      await setDoc(doc(db, `clubs/${club}/admins/admin${club}`), { uid: `admin${club}`, role: "admin" });
      const team = `${club}1`;
      await setDoc(doc(db, `teams/${team}`), { clubId: club, name: `Team ${team}`, label: "U14", hasTrainer: true });
      await setDoc(doc(db, `teams/${team}/members/coach${club}`), { role: "trainer", uid: `coach${club}`, email: `coach${club}@example.test` });
      await setDoc(doc(db, `teams/${team}/members/player${club}`), { role: "player", uid: `player${club}`, playerId: "p1", expiresAt: null });
      await setDoc(doc(db, `teams/${team}/players/p1`), { name: "Spieler", status: "Verletzt" });
      await setDoc(doc(db, `teams/${team}/players/p1/absences/a1`), { playerId: "p1", label: "krank" });
      await setDoc(doc(db, `teams/${team}/events/e1`), { title: "Training", date: "2026-10-01" });
      await setDoc(doc(db, `teams/${team}/events/e1/ratings/p1`), { playerId: "p1", effort: 2, note: "intern" });
      await setDoc(doc(db, `teams/${team}/playerStats/p1`), { playerId: "p1", version: 1, events: {} });
      await setDoc(doc(db, `teams/${team}/meta/clubOverview`), { version: 1, playerCount: 1, consentPending: 0, consentRevoked: 0, players: [{}], updatedAt: Timestamp.now() });
    }
    await setDoc(doc(db, `clubInvites/${CODE}`), adminInvite());
    await setDoc(doc(db, "clubInvites/ADMXNBOUND2ABCDE"), adminInvite({ email: "neu@example.test" }));
    await setDoc(doc(db, "clubInvites/ADMXNOLD2ABCDEFG"), adminInvite({ expiresAt: PAST }));
    await setDoc(doc(db, "clubInvites/ADMXNBEE2ABCDEFG"), adminInvite({ clubId: "B", createdBy: "adminB" }));
    await setDoc(doc(db, "clubInvites/TRAINERCODE2ABCD"), { kind: "trainer", clubId: "A", teamId: "A1", teamName: "Team A1", expiresAt: FAR, createdAt: Timestamp.now(), email: null, createdBy: "adminA" });
  });
});

const denied = (label, promise) => assertFails(promise).catch((error) => { throw new Error(`${label}: ${error.message}`); });
const as = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
const verified = (uid, email = `${uid}@example.test`) => env.authenticatedContext(uid, { email, email_verified: true, firebase: { sign_in_provider: "password" } }).firestore();
const unverified = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.test`, email_verified: false, firebase: { sign_in_provider: "password" } }).firestore();

// Einloesen wie die App: Code loeschen + eigener Admin-Eintrag mit dem Code, in einem Schreibvorgang.
function redeem(db, uid, code = CODE, { clubId = "A", target = uid, email = `${uid}@example.test`, extra = {}, deleteCode = true } = {}) {
  const batch = writeBatch(db);
  if (deleteCode) batch.delete(doc(db, `clubInvites/${code}`));
  batch.set(doc(db, `clubs/${clubId}/admins/${target}`), { uid: target, role: "admin", createdAt: serverTimestamp(), inviteCode: code, email, ...extra });
  return batch.commit();
}

test("A1. Admincode anlegen: nur Admin des Vereins, nur fuer den eigenen Verein, ohne Team", async () => {
  const code = (data = {}) => ({ ...adminInvite({ createdAt: serverTimestamp() }), ...data });
  await assertSucceeds(setDoc(doc(as("adminA"), "clubInvites/ADMXNNEW2ABCDEFG"), code()));
  await assertSucceeds(setDoc(doc(as("adminA"), "clubInvites/ADMXNNEW2ABCDEFH"), code({ email: "x@example.test" })));
  for (const [label, data] of [
    ["fremder Verein", { clubId: "B" }], ["mit Team", { teamId: "A1" }], ["mit Teamname", { teamName: "x" }],
    ["fremder Ersteller", { createdBy: "adminB" }], ["abgelaufen", { expiresAt: PAST }], ["Zusatzfeld", { role: "admin" }],
    ["E-Mail gross", { email: "X@example.test" }]
  ]) await denied(label, setDoc(doc(as("adminA"), "clubInvites/ADMXNNEW2ABCDEFJ"), code(data)));
  for (const uid of ["coachA", "playerA", "adminB", "fremd"]) {
    await denied(uid, setDoc(doc(verified(uid), "clubInvites/ADMXNNEW2ABCDEFK"), code({ createdBy: uid })));
  }
  // Admins sehen und ziehen Admincodes nur im eigenen Verein zurueck.
  const list = await assertSucceeds(getDocs(query(collection(as("adminA"), "clubInvites"), where("clubId", "==", "A"))));
  assert.ok(list.docs.some((entry) => entry.data().kind === "admin"));
  for (const uid of ["adminB", "coachA", "playerA"]) await denied(`${uid} revoke`, deleteDoc(doc(as(uid), `clubInvites/${CODE}`)));
  await assertSucceeds(deleteDoc(doc(as("adminA"), `clubInvites/${CODE}`)));
});

test("A2. Admincode einloesen: neuer Admin ohne Team, genau einmal", async () => {
  await assertSucceeds(redeem(verified("neu"), "neu"));
  await assertSucceeds(getDoc(doc(as("neu"), "clubs/A/admins/neu")));
  const mine = await assertSucceeds(getDocs(query(collectionGroup(as("neu"), "admins"), where("uid", "==", "neu"))));
  assert.deepEqual(mine.docs.map((entry) => entry.ref.path), ["clubs/A/admins/neu"]);
  // Kein Trainer geworden: keine Teammitgliedschaft.
  const teams = await assertSucceeds(getDocs(query(collectionGroup(as("neu"), "members"), where("uid", "==", "neu"))));
  assert.equal(teams.size, 0);
  // Verbraucht: auch kein zweites Konto kommt damit rein.
  await denied("zweiter", redeem(verified("zweiter"), "zweiter"));
});

test("A3. Niemand ernennt sich selbst - weder ohne Code noch mit fremdem, abgelaufenem oder falschem Code", async () => {
  for (const uid of ["neu", "coachA", "playerA", "adminB"]) {
    await denied(`${uid} ohne Code`, setDoc(doc(verified(uid), `clubs/A/admins/${uid}`), { uid, role: "admin", createdAt: serverTimestamp() }));
    await denied(`${uid} erfundener Code`, redeem(verified(uid), uid, "ADMXNFAKE2ABCDEF", { deleteCode: false }));
  }
  await denied("unbestaetigt", redeem(unverified("neu"), "neu"));
  await denied("anonym/ohne E-Mail", redeem(as("neu"), "neu"));
  await denied("abgemeldet", redeem(as(null), "neu"));
  await denied("abgelaufen", redeem(verified("neu"), "neu", "ADMXNOLD2ABCDEFG"));
  await denied("andere E-Mail", redeem(verified("anders"), "anders", "ADMXNBOUND2ABCDE"));
  await assertSucceeds(redeem(verified("neu", "neu@example.test"), "neu", "ADMXNBOUND2ABCDE", { email: "neu@example.test" }));
});

test("A4. Code nur fuer den eigenen Verein und nur in der festen Form", async () => {
  // Code von Verein A in Verein B einloesen - oder ein Code von B in A.
  await denied("A-Code in B", redeem(verified("neu"), "neu", CODE, { clubId: "B" }));
  await denied("B-Code in A", redeem(verified("neu"), "neu", "ADMXNBEE2ABCDEFG", { clubId: "A" }));
  // Trainercode taugt nicht als Admincode, Admincode nicht als Trainercode.
  await denied("Trainercode", redeem(verified("neu"), "neu", "TRAINERCODE2ABCD"));
  const neu = verified("neu");
  const batch = writeBatch(neu);
  batch.delete(doc(neu, `clubInvites/${CODE}`));
  batch.set(doc(neu, "teams/A1/members/neu"), { role: "trainer", email: "neu@example.test", uid: "neu", createdAt: serverTimestamp(), claimedInviteCode: CODE });
  await denied("als Trainer", batch.commit());
  // Code nicht loeschen, fuer ein anderes Konto, fremde E-Mail, Zusatzfelder.
  await denied("Code bleibt", redeem(verified("neu"), "neu", CODE, { deleteCode: false }));
  await denied("fuer anderes Konto", redeem(verified("neu"), "neu", CODE, { target: "opfer" }));
  await denied("fremde E-Mail", redeem(verified("neu"), "neu", CODE, { email: "jemand@example.test" }));
  await denied("ohne E-Mail", redeem(verified("neu"), "neu", CODE, { email: null }));
  await denied("Zusatzfeld", redeem(verified("neu"), "neu", CODE, { extra: { teamId: "A1" } }));
  await denied("andere Rolle", redeem(verified("neu"), "neu", CODE, { extra: { role: "owner" } }));
  // Nur den Code loeschen (ohne Admin-Eintrag) geht ebenfalls nicht.
  await denied("nur loeschen", deleteDoc(doc(verified("neu"), `clubInvites/${CODE}`)));
});

test("A5. Ein entfernter Admin kommt ueber einen vorher erzeugten Code nicht zurueck", async () => {
  await assertSucceeds(redeem(verified("zweit"), "zweit"));
  // zweit erzeugt einen Code (fuer sich oder einen Komplizen) und wird dann von adminA entfernt.
  await assertSucceeds(setDoc(doc(as("zweit"), "clubInvites/ADMXNZWEXT2ABCDE"), adminInvite({ createdBy: "zweit", createdAt: serverTimestamp() })));
  await assertSucceeds(deleteDoc(doc(as("adminA"), "clubs/A/admins/zweit")));
  await denied("zurueck", redeem(verified("zweit"), "zweit", "ADMXNZWEXT2ABCDE"));
  await denied("Komplize", redeem(verified("komplize"), "komplize", "ADMXNZWEXT2ABCDE"));
});

test("A6. Entfernen: Admins entfernen andere Admins des eigenen Vereins, nie sich selbst", async () => {
  await assertSucceeds(redeem(verified("neu"), "neu"));
  await denied("sich selbst", deleteDoc(doc(as("neu"), "clubs/A/admins/neu")));
  await denied("adminA sich selbst", deleteDoc(doc(as("adminA"), "clubs/A/admins/adminA")));
  for (const uid of ["coachA", "playerA", "adminB"]) await denied(uid, deleteDoc(doc(as(uid), "clubs/A/admins/neu")));
  await assertSucceeds(deleteDoc(doc(as("neu"), "clubs/A/admins/adminA")));
  // Admin-Eintraege aendern (z. B. Rolle) geht nie.
  await denied("aendern", updateDoc(doc(as("neu"), "clubs/A/admins/neu"), { role: "owner" }));
});

test("A7. Admin ohne Team liest nur, was die Vereinsuebersicht zeigt - nichts aus fremden Vereinen, keine Gesundheitsdaten", async () => {
  await assertSucceeds(redeem(verified("neu"), "neu"));
  const db = as("neu");
  // Eigener Verein: Teams, Trainerliste, Termine, Kennzahlen, Kurzfassung (wie bisher fuer Vereinsadmins).
  await assertSucceeds(getDoc(doc(db, "clubs/A")));
  await assertSucceeds(getDocs(query(collection(db, "teams"), where("clubId", "==", "A"))));
  for (const name of ["members", "events", "playerStats"]) await assertSucceeds(getDocs(collection(db, `teams/A1/${name}`)));
  await assertSucceeds(getDoc(doc(db, "teams/A1/meta/clubOverview")));
  await assertSucceeds(getDocs(collection(db, "clubs/A/admins")));
  // Keine Gesundheitsdaten, keine Bewertungsnotizen, nichts schreiben.
  for (const path of ["players/p1", "players/p1/absences/a1", "events/e1/ratings/p1"]) await denied(path, getDoc(doc(db, `teams/A1/${path}`)));
  await denied("schreiben", setDoc(doc(db, "teams/A1/events/e9"), { title: "x" }));
  await denied("Trainer werden", setDoc(doc(db, "teams/A1/members/neu"), { role: "trainer", uid: "neu", email: "neu@example.test", createdAt: serverTimestamp() }));
  // Fremder Verein: nichts ausser dem oeffentlichen Vereinsnamen.
  await denied("Teams B", getDocs(query(collection(db, "teams"), where("clubId", "==", "B"))));
  for (const path of ["teams/B1", "teams/B1/members/coachB", "teams/B1/events/e1", "teams/B1/meta/clubOverview", "teams/B1/playerStats/p1"]) await denied(path, getDoc(doc(db, path)));
  await denied("Admins B", getDocs(collection(db, "clubs/B/admins")));
  await denied("Codes B", getDocs(query(collection(db, "clubInvites"), where("clubId", "==", "B"))));
  await denied("Verein B aendern", updateDoc(doc(db, "clubs/B"), { name: "x" }));
  await denied("Admincode fuer B", setDoc(doc(db, "clubInvites/ADMXNNEW2ABCDEFG"), adminInvite({ clubId: "B", createdBy: "neu", createdAt: serverTimestamp() })));
});
