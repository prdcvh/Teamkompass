// Emulator-Tests: Welches Konto hat Anstrengung bzw. Befinden eingetragen? (SCRUM-494, PO-Entscheidung 22.12.2026:
// nachvollziehbar machen, das Datum eines Termins bleibt aenderbar.) byUid ist, wenn angegeben, immer das eigene Konto;
// noch keine Pflicht, damit offene Tabs mit der alten App weiter speichern (Pflicht: SCRUM-501).
// Starten: siehe tests/rules/README.md. Es werden nur erfundene Testdaten im Emulator verwendet.
import assert from "node:assert/strict";
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";

const TEAM = "TESTTEAM";
const t = (path) => `teams/${TEAM}/${path}`;
const iso = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const TODAY = iso(0);
const OLD = iso(-10);
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-self-reports-origin",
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
      pl1: { role: "player", playerId: "p1", expiresAt: null },
      parent1: { role: "parent", playerId: "p1", expiresAt: null }
    };
    for (const [uid, data] of Object.entries(members)) await setDoc(doc(db, t(`members/${uid}`)), data);
    await setDoc(doc(db, t("players/p1")), { name: "Eins", consentStatus: "granted" });
    for (const [id, date] of [["heute", TODAY], ["alt", OLD]]) {
      await setDoc(doc(db, t(`events/${id}`)), { title: "Training", date, exertion: 5 });
      await setDoc(doc(db, t(`events/${id}/ratings/p1`)), { playerId: "p1", attendance: "present" });
    }
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();
const KINDS = { selfReports: { exertion: 6 }, wellness: { fatigue: 4, sleep: 5, soreness: null, stress: 6 } };
const ref = (uid, kind, eventId = "heute") => doc(as(uid), t(`players/p1/${kind}/${eventId}`));
const entry = (kind, by, extra = {}, eventId = "heute", date = TODAY) =>
  ({ playerId: "p1", eventId, date, ...KINDS[kind], by, updatedAt: serverTimestamp(), ...extra });

for (const kind of Object.keys(KINDS)) {
  test(`${kind}: das gespeicherte Konto ist immer das eigene`, async () => {
    await assertSucceeds(setDoc(ref("pl1", kind), entry(kind, "player", { byUid: "pl1" })));
    for (const byUid of ["parent1", "coach", "", null, 1]) await assertFails(setDoc(ref("pl1", kind), entry(kind, "player", { byUid })));
    // Wer ueberschreibt, steht danach als Konto drin; das alte Konto kann nicht stehen bleiben.
    await assertFails(setDoc(ref("parent1", kind), entry(kind, "parent", { byUid: "pl1" })));
    await assertFails(updateDoc(ref("parent1", kind), { by: "parent", updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(ref("parent1", kind), entry(kind, "parent", { byUid: "parent1" })));
    assert.equal((await getDoc(ref("coach", kind))).data().byUid, "parent1");
    // Trainer aendern das Konto nicht.
    await assertFails(updateDoc(ref("coach", kind), { byUid: "pl1" }));
  });

  test(`${kind}: alte App-Fassung ohne Konto speichert und aendert weiter`, async () => {
    await assertSucceeds(setDoc(ref("pl1", kind), entry(kind, "player")));
    await assertSucceeds(setDoc(ref("pl1", kind), entry(kind, "player", { byUid: "pl1" })));
    await assertSucceeds(setDoc(ref("pl1", kind), entry(kind, "player")));
    assert.equal("byUid" in (await getDoc(ref("coach", kind))).data(), false);
  });

  test(`${kind}: Trainer loest Spieler-Code mit zweitem Konto ein und verschiebt den Termin – Konto und Datum bleiben sichtbar`, async () => {
    const code = "c0de".repeat(12);
    await assertSucceeds(setDoc(doc(as("coach"), t(`invites/${code}`)), { playerId: "p1", role: "player", expiresAt: null, createdAt: serverTimestamp() }));
    const second = as("zweitkonto");
    const claim = writeBatch(second);
    claim.set(doc(second, t("members/zweitkonto")), { role: "player", playerId: "p1", claimedInviteCode: code, uid: "zweitkonto", expiresAt: null, createdAt: serverTimestamp() });
    claim.delete(doc(second, t(`invites/${code}`)));
    await assertSucceeds(claim.commit());

    // Zum alten Termin geht nichts; nach dem Verschieben auf heute schon, aber nicht unter dem Konto des Spielers.
    await assertFails(setDoc(ref("zweitkonto", kind, "alt"), entry(kind, "player", { byUid: "zweitkonto" }, "alt", OLD)));
    await assertSucceeds(updateDoc(doc(as("coach"), t("events/alt")), { date: TODAY }));
    await assertFails(setDoc(ref("zweitkonto", kind, "alt"), entry(kind, "player", { byUid: "pl1" }, "alt")));
    // Auch das alte Datum laesst sich nicht vortaeuschen.
    await assertFails(setDoc(ref("zweitkonto", kind, "alt"), entry(kind, "player", { byUid: "zweitkonto" }, "alt", OLD)));
    await assertSucceeds(setDoc(ref("zweitkonto", kind, "alt"), entry(kind, "player", { byUid: "zweitkonto" }, "alt")));
    await assertSucceeds(updateDoc(doc(as("coach"), t("events/alt")), { date: OLD }));

    // Danach laesst sich die Angabe nicht mehr anpassen: Datum und Konto verraten den Weg, auch ohne den zweiten Zugang.
    await assertFails(updateDoc(ref("zweitkonto", kind, "alt"), { date: OLD, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref("coach", kind, "alt"), { date: OLD }));
    await assertSucceeds(deleteDoc(doc(as("coach"), t("members/zweitkonto"))));
    const saved = (await getDoc(ref("coach", kind, "alt"))).data();
    assert.equal(saved.byUid, "zweitkonto");
    assert.equal(saved.date, TODAY);
    assert.equal((await getDoc(doc(as("coach"), t("events/alt")))).data().date, OLD);
  });
}

test("Spieler, Eltern und Medizin schlagen fremde Konten weiterhin nicht nach", async () => {
  await assertFails(getDoc(doc(as("pl1"), t("members/parent1"))));
  await assertFails(getDoc(doc(as("parent1"), t("members/pl1"))));
  await assertFails(getDoc(doc(as("medic"), t("members/pl1"))));
  await assertSucceeds(getDoc(doc(as("coach"), t("members/pl1"))));
});
