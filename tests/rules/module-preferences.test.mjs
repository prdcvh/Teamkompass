// Emulator-Tests: persoenliche Modulauswahl teams/{teamId}/modulePreferences/{uid} (SCRUM-479). Nur erfundene Testdaten.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc, Timestamp } from "firebase/firestore";

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-module-preferences",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

const past = () => Timestamp.fromMillis(Date.now() - 86_400_000);
const path = (team, uid) => `teams/${team}/modulePreferences/${uid}`;
const as = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    // "coach" trainiert U14 und U15; "other" ist zweiter Trainer der U14; "coachB" nur Trainer der U15.
    const members = {
      U14: {
        coach: { role: "trainer" }, other: { role: "trainer" }, oldcoach: { role: "trainer", expiresAt: past() },
        medic: { role: "physio" }, scout: { role: "scout" }, pl1: { role: "player", playerId: "p1", expiresAt: null }, parent1: { role: "parent", playerId: "p1", expiresAt: null }
      },
      U15: { coach: { role: "trainer" }, coachB: { role: "trainer" } }
    };
    for (const [team, list] of Object.entries(members)) {
      await setDoc(doc(db, `teams/${team}`), { clubId: "A", name: team, label: team, hasTrainer: true });
      for (const [uid, data] of Object.entries(list)) await setDoc(doc(db, `teams/${team}/members/${uid}`), { ...data, uid });
    }
    await setDoc(doc(db, "clubs/A"), { name: "Verein A", logoUrl: null });
    await setDoc(doc(db, "clubs/A/admins/admin"), { uid: "admin", role: "admin" });
    await setDoc(doc(db, path("U14", "coach")), { hidden: ["knowledge"] });
  });
});

test("Trainer liest und speichert seine eigene Auswahl, je Team getrennt", async () => {
  const db = as("coach");
  await assertSucceeds(getDoc(doc(db, path("U14", "coach"))));
  // Noch nichts gespeichert: lesen ist erlaubt (leer), damit die App den Standard zeigt.
  await assertSucceeds(getDoc(doc(db, path("U15", "coach"))));
  await assertSucceeds(setDoc(doc(db, path("U14", "coach")), { hidden: ["reifekompass", "opponents", "knowledge", "teamAnalysis", "fieldTests"] }));
  await assertSucceeds(setDoc(doc(db, path("U14", "coach")), { hidden: [] }));
  await assertSucceeds(setDoc(doc(db, path("U15", "coach")), { hidden: ["reifekompass"] }));
});

test("Nur das Feld hidden mit bekannten Kennungen", async () => {
  const mine = doc(as("coach"), path("U14", "coach"));
  for (const data of [
    {}, { hidden: "knowledge" }, { hidden: { knowledge: true } }, { hidden: null }, { hidden: ["settings"] }, { hidden: ["maturity"] }, { hidden: ["knowledge", 1] },
    { hidden: ["knowledge", "irgendein freier Text"] }, { hidden: [], email: "coach@example.test" }, { visible: [] },
    { hidden: ["knowledge", "knowledge", "knowledge", "knowledge", "knowledge", "knowledge"] }
  ]) await assertFails(setDoc(mine, data));
  await assertFails(updateDoc(mine, { role: "trainer" }));
});

test("Andere Trainer, Rollen, Vereinsadmin, Abgelaufene und Fremde kommen nicht heran", async () => {
  for (const uid of ["other", "coachB", "oldcoach", "medic", "scout", "pl1", "parent1", "admin", "fremd", null]) {
    const db = as(uid);
    await assertFails(getDoc(doc(db, path("U14", "coach"))));
    await assertFails(setDoc(doc(db, path("U14", "coach")), { hidden: [] }));
    await assertFails(deleteDoc(doc(db, path("U14", "coach"))));
    await assertFails(getDocs(collection(db, "teams/U14/modulePreferences")));
  }
  // Auch das eigene Dokument bleibt ohne gueltige Trainer-Rolle in DIESEM Team gesperrt.
  for (const uid of ["coachB", "oldcoach", "medic", "scout", "pl1", "parent1", "admin", "fremd"]) {
    await assertFails(getDoc(doc(as(uid), path("U14", uid))));
    await assertFails(setDoc(doc(as(uid), path("U14", uid)), { hidden: [] }));
  }
});

test("Auch der Trainer selbst listet und loescht nicht", async () => {
  const db = as("coach");
  await assertFails(getDocs(collection(db, "teams/U14/modulePreferences")));
  await assertFails(deleteDoc(doc(db, path("U14", "coach"))));
});

test("Die Auswahl aendert keine Rechte: ausgeblendete Bereiche bleiben les- und schreibbar, fremde bleiben gesperrt", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, path("U14", "coach")), { hidden: ["reifekompass", "opponents", "knowledge", "teamAnalysis", "fieldTests"] });
    await setDoc(doc(db, "teams/U14/opponents/o1"), { name: "Gegner" });
  });
  await assertSucceeds(getDoc(doc(as("coach"), "teams/U14/opponents/o1")));
  await assertSucceeds(setDoc(doc(as("coach"), "teams/U14/opponents/o2"), { name: "Neu" }));
  await assertFails(getDoc(doc(as("medic"), "teams/U14/opponents/o1")));
});
