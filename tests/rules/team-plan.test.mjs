// Emulator-Tests: Plan Gratis/Premium/Testphase je Team (SCRUM-431). Der Plan steht im Team-Dokument (plan, planUntil)
// und wird nur vom Backend geschrieben (Admin-Skript scripts/set-team-plan.mjs, spaeter der Stripe-Abgleich - beide
// umgehen die Regeln). Kein Konto in der App - Trainer, Vereinsadmin, Spieler, Eltern, Medizin, Scout - kann ihn setzen,
// aendern oder entfernen. Starten: siehe tests/rules/README.md. Nur erfundene Testdaten im Emulator.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteField, serverTimestamp, Timestamp } from "firebase/firestore";

const TEAM = "Abcdefghij0123456789";
const NEW_TEAM = "Zyxwvutsrq9876543210";
const LEGACY = "U17"; // Altteam ohne Team-Dokument
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-team-plan",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "clubs/A"), { name: "Verein A", logoUrl: null });
    await setDoc(doc(db, "clubs/A/admins/admin"), { uid: "admin", role: "admin" });
    await setDoc(doc(db, `teams/${TEAM}`), { clubId: "A", name: "Verein A U14", label: "U14", hasTrainer: true, plan: "free" });
    for (const teamId of [TEAM, LEGACY]) {
      await setDoc(doc(db, `teams/${teamId}/members/coach`), { uid: "coach", role: "trainer" });
      await setDoc(doc(db, `teams/${teamId}/members/player`), { uid: "player", role: "player", playerId: "p1", expiresAt: null });
      await setDoc(doc(db, `teams/${teamId}/members/parent`), { uid: "parent", role: "parent", playerId: "p1", expiresAt: null });
      await setDoc(doc(db, `teams/${teamId}/members/physio`), { uid: "physio", role: "physio" });
      await setDoc(doc(db, `teams/${teamId}/members/scout`), { uid: "scout", role: "scout" });
    }
  });
});

const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.test`, email_verified: true }).firestore();
const UIDS = ["coach", "admin", "player", "parent", "physio", "scout", "stranger"];
const future = Timestamp.fromDate(new Date("2099-01-01T00:00:00Z"));

test("Plan: Teammitglieder lesen ihn mit dem Team-Dokument (die App blendet danach aus)", async () => {
  for (const uid of ["coach", "player", "parent", "physio", "scout", "admin"]) {
    await assertSucceeds(getDoc(doc(as(uid), `teams/${TEAM}`)));
  }
  await assertFails(getDoc(doc(as("stranger"), `teams/${TEAM}`)));
});

test("Plan: niemand in der App kann ihn auf Premium/Testphase setzen, verlaengern oder entfernen", async () => {
  for (const uid of UIDS) {
    const ref = doc(as(uid), `teams/${TEAM}`);
    await assertFails(updateDoc(ref, { plan: "premium" }));
    await assertFails(updateDoc(ref, { plan: "trial", planUntil: future }));
    await assertFails(updateDoc(ref, { planUntil: future }));
    await assertFails(updateDoc(ref, { plan: deleteField() }));
    // Auch nicht versteckt in einer erlaubten Aenderung des Namens.
    await assertFails(updateDoc(ref, { name: "Neuer Name", plan: "premium" }));
    await assertFails(setDoc(ref, { clubId: "A", name: "Verein A U14", label: "U14", hasTrainer: true, plan: "premium" }));
  }
  // Der Trainer darf weiter den Namen aendern - der Plan bleibt dabei unveraendert.
  await assertSucceeds(updateDoc(doc(as("coach"), `teams/${TEAM}`), { name: "Verein A U14 neu" }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    const snapshot = await getDoc(doc(ctx.firestore(), `teams/${TEAM}`));
    if (snapshot.get("plan") !== "free" || snapshot.get("planUntil") !== undefined) throw new Error("Plan wurde veraendert");
  });
});

test("Plan: kein Team entsteht mit eigenem Plan (Vereinsadmin, Altteam ohne Team-Dokument)", async () => {
  await assertFails(setDoc(doc(as("admin"), `teams/${NEW_TEAM}`), {
    clubId: "A", name: "Neu", label: "U9", hasTrainer: false, createdAt: serverTimestamp(), plan: "premium"
  }));
  await assertSucceeds(setDoc(doc(as("admin"), `teams/${NEW_TEAM}`), {
    clubId: "A", name: "Neu", label: "U9", hasTrainer: false, createdAt: serverTimestamp()
  }));
  // Altteams (mein-team, U14, U15, U17) haben kein Team-Dokument und laufen ohne Plan mit Premium - anlegen kann es
  // niemand (Team-ID muss eine zufaellige 20-stellige ID sein), also auch keinen Plan hineinschreiben.
  for (const uid of UIDS) {
    await assertFails(setDoc(doc(as(uid), `teams/${LEGACY}`), { name: "U17", label: "U17", plan: "free", createdAt: serverTimestamp() }));
  }
});
