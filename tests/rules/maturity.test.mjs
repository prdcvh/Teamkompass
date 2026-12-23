// Emulator-Tests: Reife-Kompass (SCRUM-190, PO-Entscheidung 02.11.2026).
// Dokument teams/{team}/players/{id}/maturity/parents (Geschlecht, Einverstaendnis der Eltern, Groesse der Eltern):
// - lesen nur Trainer und Medizin (Medizin nicht bei widerrufener Einwilligung), nie Spieler, Eltern oder Scouts;
// - schreiben nur Trainer, nur erlaubte Felder, Groessen nur mit Haekchen "Eltern sind einverstanden";
// - fremde Vereine nur mit dokumentierter Einwilligung.
// Starten: siehe tests/rules/README.md. Es werden nur erfundene Testdaten im Emulator verwendet.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { Timestamp, collection, collectionGroup, deleteDoc, deleteField, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where, writeBatch } from "firebase/firestore";

const OWN = "U17";
const OTHER_OWN = "U15";
const CLUB = "club-koenigstein";
const FOREIGN = "Xy7Fremd0000Verein01";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-maturity",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

const members = {
  coach: { role: "trainer" },
  medic: { role: "physio" },
  scout: { role: "scout" },
  oldMedical: { role: "medical" },
  pl1: { role: "player", playerId: "p1", expiresAt: null },
  parent1: { role: "parent", playerId: "p1", expiresAt: null }
};
// p1: offen, p2: widerrufen, p3: dokumentiert.
const consents = { p1: "pending", p2: "revoked", p3: "granted" };
const valid = (playerId, change = {}) => ({
  playerId, sex: "m", parentsConsent: true, motherHeight: 167.6, fatherHeight: 182, updatedAt: "2026-11-03T20:00:00.000Z", ...change
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `clubs/${CLUB}/admins/clubadmin`), { role: "admin" });
    // Trainer eines anderen Teams (gleicher Verein) - darf im Team U17 nichts.
    await setDoc(doc(db, `teams/${OTHER_OWN}/members/otherCoach`), { role: "trainer" });
    for (const team of [OWN, FOREIGN]) {
      await setDoc(doc(db, `teams/${team}`), { clubId: CLUB, name: `Team ${team}`, label: "U17", hasTrainer: true });
      for (const [uid, data] of Object.entries(members)) await setDoc(doc(db, `teams/${team}/members/${uid}`), data);
      for (const [id, consentStatus] of Object.entries(consents)) {
        await setDoc(doc(db, `teams/${team}/players/${id}`), { name: id, number: 1, status: "Fit", consentStatus });
        await setDoc(doc(db, `teams/${team}/players/${id}/maturity/parents`), valid(id));
      }
    }
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();
const path = (team, playerId) => `teams/${team}/players/${playerId}/maturity/parents`;

test("Lesen: Trainer und Medizin ja; Spieler, Eltern, Scouts und Fremde nie", async () => {
  await assertSucceeds(getDoc(doc(as("coach"), path(OWN, "p1"))));
  await assertSucceeds(getDocs(collection(as("coach"), `teams/${OWN}/players/p1/maturity`)));
  await assertSucceeds(getDoc(doc(as("medic"), path(OWN, "p1"))));
  await assertSucceeds(getDoc(doc(as("medic"), path(OWN, "p3"))));
  for (const uid of ["pl1", "parent1", "scout", "oldMedical"]) {
    await assertFails(getDoc(doc(as(uid), path(OWN, "p1"))));
    await assertFails(getDocs(collection(as(uid), `teams/${OWN}/players/p1/maturity`)));
  }
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), path(OWN, "p1"))));
  await assertFails(getDoc(doc(as("stranger"), path(OWN, "p1"))));
});

test("Widerrufene Einwilligung: Medizin liest nicht mehr, der Trainer schon", async () => {
  await assertFails(getDoc(doc(as("medic"), path(OWN, "p2"))));
  await assertSucceeds(getDoc(doc(as("coach"), path(OWN, "p2"))));
});

test("Schreiben: nur Trainer, nur Dokument 'parents'", async () => {
  await assertSucceeds(setDoc(doc(as("coach"), path(OWN, "p1")), valid("p1", { sex: "f", motherHeight: 160, fatherHeight: 175 })));
  for (const uid of ["medic", "pl1", "parent1", "scout"]) {
    await assertFails(setDoc(doc(as(uid), path(OWN, "p1")), valid("p1")));
    await assertFails(deleteDoc(doc(as(uid), path(OWN, "p1"))));
  }
  await assertFails(setDoc(doc(as("coach"), `teams/${OWN}/players/p1/maturity/percent`), valid("p1")));
  await assertSucceeds(deleteDoc(doc(as("coach"), path(OWN, "p1"))));
});

test("Ohne Haekchen der Eltern keine Groessen; Haekchen weg = Groessen geloescht", async () => {
  await assertFails(setDoc(doc(as("coach"), path(OWN, "p1")), valid("p1", { parentsConsent: false })));
  await assertFails(setDoc(doc(as("coach"), path(OWN, "p1")), valid("p1", { parentsConsent: false, fatherHeight: null })));
  await assertSucceeds(setDoc(doc(as("coach"), path(OWN, "p1")), valid("p1", { parentsConsent: false, motherHeight: null, fatherHeight: null })));
  // Geschlecht darf ohne Elterngroesse gespeichert werden.
  await assertSucceeds(setDoc(doc(as("coach"), path(OWN, "p1")), valid("p1", { sex: "f", parentsConsent: false, motherHeight: null, fatherHeight: null })));
});

test("Format: nur erlaubte Felder, gueltige Werte, passende playerId", async () => {
  const coach = doc(as("coach"), path(OWN, "p1"));
  await assertFails(setDoc(coach, valid("p1", { percent: 93.4 })));
  await assertFails(setDoc(coach, valid("p1", { band: "early" })));
  await assertFails(setDoc(coach, valid("p2")));
  await assertFails(setDoc(coach, valid("p1", { sex: "x" })));
  await assertFails(setDoc(coach, valid("p1", { parentsConsent: "ja" })));
  await assertFails(setDoc(coach, valid("p1", { motherHeight: "170" })));
  await assertFails(setDoc(coach, valid("p1", { motherHeight: 99 })));
  await assertFails(setDoc(coach, valid("p1", { fatherHeight: 251 })));
  await assertSucceeds(setDoc(coach, valid("p1", { motherHeight: 100, fatherHeight: 250 })));
  await assertSucceeds(setDoc(coach, valid("p1", { sex: "", motherHeight: null })));
});

test("Herkunft der Elterngroesse (SCRUM-303): nur measured/reported, nur mit Groesse, weg ohne Haekchen", async () => {
  const coach = doc(as("coach"), path(OWN, "p1"));
  await assertSucceeds(setDoc(coach, valid("p1", { motherHeightSource: "measured", fatherHeightSource: "reported" })));
  await assertSucceeds(setDoc(coach, valid("p1", { motherHeightSource: null })));
  await assertSucceeds(setDoc(coach, valid("p1"))); // Bestand ohne Felder
  await assertFails(setDoc(coach, valid("p1", { motherHeightSource: "geraten" })));
  await assertFails(setDoc(coach, valid("p1", { fatherHeightSource: 1 })));
  await assertFails(setDoc(coach, valid("p1", { motherHeight: null, motherHeightSource: "measured" })));
  // Haekchen weg: Herkunft muss mit den Groessen verschwinden.
  await assertFails(setDoc(coach, valid("p1", { parentsConsent: false, motherHeight: null, fatherHeight: null, motherHeightSource: "measured" })));
  await assertSucceeds(setDoc(coach, valid("p1", { parentsConsent: false, motherHeight: null, fatherHeight: null })));
  // Nur Trainer.
  for (const uid of ["medic", "pl1", "parent1", "scout"]) {
    await assertFails(setDoc(doc(as(uid), path(OWN, "p1")), valid("p1", { motherHeightSource: "measured" })));
  }
  // Fremder Verein: nur mit dokumentierter Einwilligung.
  await assertFails(setDoc(doc(as("coach"), path(FOREIGN, "p1")), valid("p1", { motherHeightSource: "measured" })));
  await assertSucceeds(setDoc(doc(as("coach"), path(FOREIGN, "p3")), valid("p3", { motherHeightSource: "measured" })));
});

test("Widerruf: Herkunft der Elterngroesse darf nicht neu geschrieben werden, nur leeren (SCRUM-303)", async () => {
  const ref = doc(as("coach"), path(OWN, "p2"));
  await assertFails(setDoc(ref, valid("p2", { motherHeight: null, fatherHeight: null, motherHeightSource: "measured" })));
  await assertSucceeds(setDoc(ref, valid("p2", { motherHeight: null, fatherHeight: null })));
});

test("Fremder Verein: speichern nur mit dokumentierter Einwilligung", async () => {
  await assertFails(setDoc(doc(as("coach"), path(FOREIGN, "p1")), valid("p1")));
  await assertSucceeds(setDoc(doc(as("coach"), path(FOREIGN, "p3")), valid("p3")));
  // Loeschen geht immer.
  await assertSucceeds(deleteDoc(doc(as("coach"), path(FOREIGN, "p1"))));
});

// -------------------------------------------------------------------------------------------------
// SCRUM-252: Rollen- und Vereinsmatrix, Nachweis des Einverstaendnisses, Widerruf.
// -------------------------------------------------------------------------------------------------

test("Matrix: Vereinsadmin und Trainer anderer Teams lesen und schreiben nichts", async () => {
  for (const uid of ["clubadmin", "otherCoach"]) {
    for (const team of [OWN, FOREIGN]) {
      await assertFails(getDoc(doc(as(uid), path(team, "p1"))));
      await assertFails(getDocs(collection(as(uid), `teams/${team}/players/p1/maturity`)));
      await assertFails(setDoc(doc(as(uid), path(team, "p1")), valid("p1")));
      await assertFails(deleteDoc(doc(as(uid), path(team, "p1"))));
    }
  }
});

test("Suche ueber alle Teams (collectionGroup) ist fuer niemanden freigegeben", async () => {
  for (const uid of ["coach", "medic", "scout", "pl1", "parent1", "clubadmin", "otherCoach"]) {
    await assertFails(getDocs(collectionGroup(as(uid), "maturity")));
    await assertFails(getDocs(query(collectionGroup(as(uid), "maturity"), where("playerId", "==", "p1"))));
  }
});

test("Nachweis: wer das Haekchen neu setzt, traegt sich selbst mit Tag ein", async () => {
  const ref = (playerId) => doc(as("coach"), path(OWN, playerId));
  const record = { parentsConsentDate: "2026-11-10", parentsConsentBy: "coach@example.test", parentsConsentByUid: "coach" };
  // Ausgangslage ohne Haekchen.
  await env.withSecurityRulesDisabled((ctx) =>
    setDoc(doc(ctx.firestore(), path(OWN, "p1")), valid("p1", { parentsConsent: false, motherHeight: null, fatherHeight: null })));
  // Haekchen neu: ohne Nachweis, mit fremdem Konto, mit falschem Datum -> abgelehnt.
  await assertFails(setDoc(ref("p1"), valid("p1")));
  await assertFails(setDoc(ref("p1"), valid("p1", { ...record, parentsConsentByUid: "medic" })));
  await assertFails(setDoc(ref("p1"), valid("p1", { ...record, parentsConsentDate: "10.11.2026" })));
  await assertSucceeds(setDoc(ref("p1"), valid("p1", record)));
  // Haekchen bleibt: Nachweis bleibt unveraendert (nicht ueberschreibbar, auch nicht vom selben Trainer).
  await assertFails(setDoc(ref("p1"), valid("p1", { ...record, parentsConsentDate: "2026-11-11" })));
  await assertSucceeds(setDoc(ref("p1"), valid("p1", { ...record, motherHeight: 170 })));
  // Haekchen weg: Groessen und Nachweis weg (die App laesst die Felder dann ganz weg; null ist auch erlaubt).
  await assertFails(setDoc(ref("p1"), valid("p1", { ...record, parentsConsent: false, motherHeight: null, fatherHeight: null })));
  await assertSucceeds(setDoc(ref("p1"), valid("p1", { parentsConsent: false, motherHeight: null, fatherHeight: null })));
  // Altbestand (Haekchen ohne Nachweis, vor SCRUM-252) bleibt gueltig und aenderbar.
  await assertSucceeds(setDoc(ref("p3"), valid("p3", { motherHeight: 171 })));
});

test("Widerruf: keine neuen Groessen der Eltern, nur loeschen/leeren; Medizin liest nicht", async () => {
  const ref = doc(as("coach"), path(OWN, "p2"));
  await assertFails(setDoc(ref, valid("p2", { motherHeight: 160 })));
  await assertFails(setDoc(ref, valid("p2")));
  // Leeren (Groessen weg) und loeschen gehen.
  await assertSucceeds(setDoc(ref, valid("p2", { motherHeight: null, fatherHeight: null })));
  await assertSucceeds(deleteDoc(ref));
  await assertFails(getDoc(doc(as("medic"), path(OWN, "p2"))));
  // Fremder Verein: gleiches Verhalten.
  await assertFails(setDoc(doc(as("coach"), path(FOREIGN, "p2")), valid("p2")));
  await assertSucceeds(deleteDoc(doc(as("coach"), path(FOREIGN, "p2"))));
});

test("Widerruf im selben Schreibvorgang: Groessen duerfen nicht mitgeschrieben werden", async () => {
  const db = as("coach");
  const batch = writeBatch(db);
  batch.set(doc(db, `teams/${OWN}/players/p1`), { name: "p1", number: 1, status: "Fit", consentStatus: "revoked" });
  batch.set(doc(db, path(OWN, "p1")), valid("p1", { motherHeight: 165 }));
  await assertFails(batch.commit());
});

test("Sicherung einspielen (SCRUM-416 + SCRUM-280): Widerruf nur in der Datenbank – die Schreibliste der App geht durch", async () => {
  // p2 ist in der Datenbank widerrufen, die Datei sagt "dokumentiert" und enthaelt Groessen der Eltern. Die App
  // (keepRevokedConsent) schreibt den Spieler ohne Einwilligungsfelder (Zusammenfuehren) und die Reife-Angaben ohne
  // Groessen der Eltern; Haekchen und bestehender Nachweis bleiben.
  const db = as("coach");
  const batch = writeBatch(db);
  batch.set(doc(db, `teams/${OWN}/players/p2`), { name: "p2 neu", number: 2 }, { merge: true });
  batch.set(doc(db, path(OWN, "p2")), valid("p2", { sex: "f", motherHeight: null, fatherHeight: null }));
  await assertSucceeds(batch.commit());
  const player = (await getDoc(doc(db, `teams/${OWN}/players/p2`))).data();
  if (player?.consentStatus !== "revoked") throw new Error("Widerruf darf durch das Einspielen nicht verschwinden");

  // Ohne den Schutz (Groessen aus der Datei) lehnen die Regeln den ganzen Schreibvorgang ab.
  const unsafe = writeBatch(db);
  unsafe.set(doc(db, `teams/${OWN}/players/p2`), { name: "p2 neu", number: 2 }, { merge: true });
  unsafe.set(doc(db, path(OWN, "p2")), valid("p2", { motherHeight: 170, motherHeightSource: "measured" }));
  await assertFails(unsafe.commit());

  // Fremder Verein: Reife-Angaben eines widerrufenen Spielers lassen die Regeln gar nicht zu - die App laesst sie weg,
  // der Spieler selbst (ohne Einwilligungs- und Gesundheitsfelder) geht durch.
  const foreign = writeBatch(db);
  foreign.set(doc(db, `teams/${FOREIGN}/players/p2`), { name: "p2 neu", number: 2 }, { merge: true });
  await assertSucceeds(foreign.commit());
  await assertFails(setDoc(doc(db, path(FOREIGN, "p2")), valid("p2", { motherHeight: null, fatherHeight: null })));
});

// -------------------------------------------------------------------------------------------------
// SCRUM-388: Wachstumsspitze von Hand (Feld growthSpurt). Geschrieben wird genau wie in der App: nur die eigenen Felder
// (mergeFields), Zeitpunkt vom Server.
// -------------------------------------------------------------------------------------------------

// Konten mit E-Mail: Der Name im Vermerk muss der Teil vor dem "@" sein.
const account = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.test` }).firestore();
const entry = (uid, change = {}) => ({ status: "mid", reason: "Wachstumskurve angesehen", by: uid, byUid: uid, at: serverTimestamp(), ...change });
const writeSpurt = (uid, growthSpurt, team = OWN, playerId = "p1") =>
  setDoc(doc(account(uid), path(team, playerId)), { playerId, growthSpurt }, { mergeFields: ["playerId", "growthSpurt"] });
// Speichern der Angaben wie in der App: alle Angaben-Felder, fehlende werden entfernt.
const FIELDS = ["playerId", "sex", "parentsConsent", "motherHeight", "fatherHeight", "motherHeightSource", "fatherHeightSource", "parentsConsentDate", "parentsConsentBy", "parentsConsentByUid", "updatedAt"];
const saveParents = (data, team = OWN, playerId = "p1") =>
  setDoc(doc(account("coach"), path(team, playerId)), Object.fromEntries(FIELDS.map((f) => [f, f in data ? data[f] : deleteField()])), { mergeFields: FIELDS });
const stored = async (team = OWN, playerId = "p1") => {
  let data;
  await env.withSecurityRulesDisabled(async (ctx) => { data = (await getDoc(doc(ctx.firestore(), path(team, playerId)))).data(); });
  return data;
};
const seed = (team, playerId, data) => env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path(team, playerId)), data));
const oldEntry = (change = {}) => ({ status: "pre", reason: "frueher", by: "coach", byUid: "coach", at: Timestamp.fromDate(new Date("2026-11-01T10:00:00Z")), ...change });

test("Wachstumsspitze: Trainer und Medizin tragen ein, aendern und entfernen; es gilt der letzte Eintrag", async () => {
  await assertSucceeds(writeSpurt("coach", entry("coach", { status: "pre" })));
  await assertSucceeds(writeSpurt("medic", entry("medic", { status: "post", reason: "Kurve flacht ab" })));
  const data = await stored();
  if (data.growthSpurt.by !== "medic" || data.growthSpurt.status !== "post") throw new Error("letzter Eintrag gilt");
  // Die Angaben der Eltern bleiben dabei unveraendert.
  if (data.motherHeight !== 167.6 || data.sex !== "m") throw new Error("Angaben duerfen sich nicht aendern");
  await assertSucceeds(writeSpurt("medic", null));
  await assertSucceeds(writeSpurt("coach", entry("coach")));
  await assertSucceeds(writeSpurt("coach", null));
});

test("Wachstumsspitze: auch ohne vorhandenes Dokument (nur playerId + growthSpurt)", async () => {
  await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), path(OWN, "p1"))));
  await assertFails(writeSpurt("medic", null));
  await assertSucceeds(writeSpurt("medic", entry("medic")));
  // Danach speichert der Trainer die Angaben - die Einordnung bleibt.
  await assertSucceeds(saveParents(valid("p1", { parentsConsentDate: "2026-12-22", parentsConsentBy: "coach@example.test", parentsConsentByUid: "coach" })));
  if ((await stored()).growthSpurt.by !== "medic") throw new Error("Einordnung weg");
  // Unbekannter Spieler: nichts anlegen.
  await assertFails(writeSpurt("coach", entry("coach"), OWN, "gibtesnicht"));
});

test("Wachstumsspitze: Spieler, Eltern, Scouts, Vereinsadmin und andere Trainer weder lesen noch schreiben", async () => {
  await assertSucceeds(writeSpurt("coach", entry("coach")));
  for (const uid of ["pl1", "parent1", "scout", "oldMedical", "clubadmin", "otherCoach", "stranger"]) {
    await assertFails(getDoc(doc(account(uid), path(OWN, "p1"))));
    await assertFails(writeSpurt(uid, entry(uid)));
    await assertFails(writeSpurt(uid, null));
  }
});

test("Wachstumsspitze: Konto, Name, Zeitpunkt und Format prueft der Server", async () => {
  for (const uid of ["coach", "medic"]) {
    const other = uid === "coach" ? "medic" : "coach";
    for (const change of [
      { byUid: other },
      { by: other },
      { by: "Dr. Erfunden" },
      { at: Timestamp.fromDate(new Date("2026-01-01T00:00:00Z")) },
      { at: Timestamp.fromDate(new Date("2099-01-01T00:00:00Z")) },
      { at: "2026-12-22T10:00:00.000Z" },
      { status: "during" },
      { reason: "" },
      { reason: "   " },
      { reason: "x".repeat(301) },
      { reason: 7 },
      { extra: true },
    ]) {
      await assertFails(writeSpurt(uid, entry(uid, change)));
    }
    const { reason, ...withoutReason } = entry(uid);
    await assertFails(writeSpurt(uid, withoutReason));
    await assertFails(writeSpurt(uid, "mid"));
    await assertSucceeds(writeSpurt(uid, entry(uid, { reason: "x".repeat(300) })));
  }
  // Einen fremden Eintrag nur "weitergeben" (unveraendert) geht nicht als neuer Eintrag.
  await seed(OWN, "p1", { ...valid("p1"), growthSpurt: oldEntry() });
  await assertFails(writeSpurt("medic", oldEntry({ reason: "umgeschrieben", by: "coach" })));
});

test("Wachstumsspitze: Medizin aendert sonst nichts im Dokument", async () => {
  const ref = doc(account("medic"), path(OWN, "p1"));
  await assertFails(setDoc(ref, { playerId: "p1", growthSpurt: entry("medic"), motherHeight: 170 }, { mergeFields: ["playerId", "growthSpurt", "motherHeight"] }));
  await assertFails(setDoc(ref, { sex: "f" }, { merge: true }));
  await assertFails(setDoc(ref, { playerId: "p1", growthSpurt: entry("medic") })); // ganzes Dokument ersetzen
  await assertFails(deleteDoc(ref));
  // Auch der Trainer mischt beides nicht in einem Schreibvorgang.
  await assertFails(setDoc(doc(account("coach"), path(OWN, "p1")), { ...valid("p1", { sex: "f" }), growthSpurt: entry("coach") }));
});

test("Speichern der Angaben loescht die Einordnung nicht - auch nicht durch eine aeltere App-Version", async () => {
  await seed(OWN, "p3", { ...valid("p3", { motherHeightSource: "measured" }), growthSpurt: oldEntry() });
  await assertSucceeds(saveParents(valid("p3", { motherHeight: 170 }), OWN, "p3"));
  const data = await stored(OWN, "p3");
  if (data.growthSpurt?.reason !== "frueher" || data.motherHeight !== 170 || "motherHeightSource" in data) throw new Error("Zusammenfuehren falsch");
  // Ganzes Dokument ohne das Feld ueberschreiben (alte App): abgelehnt statt still geloescht.
  await assertFails(setDoc(doc(account("coach"), path(OWN, "p3")), valid("p3")));
  // Veraendert mitschreiben geht nicht, unveraendert (Sicherung einspielen) schon.
  await assertFails(setDoc(doc(account("coach"), path(OWN, "p3")), { ...valid("p3"), growthSpurt: oldEntry({ status: "post" }) }));
  await assertFails(setDoc(doc(account("coach"), path(OWN, "p3")), { ...valid("p3"), growthSpurt: null }));
  await assertSucceeds(setDoc(doc(account("coach"), path(OWN, "p3")), { ...valid("p3"), growthSpurt: oldEntry() }));
  // Nach dem Entfernen (null) speichert die App weiter normal.
  await assertSucceeds(writeSpurt("coach", null, OWN, "p3"));
  await assertSucceeds(saveParents(valid("p3"), OWN, "p3"));
  // Alte Dokumente ohne das Feld bleiben gueltig, auch mit vollstaendigem Ueberschreiben.
  await assertSucceeds(setDoc(doc(account("coach"), path(OWN, "p1")), valid("p1", { motherHeight: 171 })));
  await assertSucceeds(saveParents(valid("p1")));
});

test("Wachstumsspitze nach Widerruf: nichts Neues; Medizin gar nicht, der Trainer kann entfernen und loeschen", async () => {
  await seed(OWN, "p2", { ...valid("p2"), growthSpurt: oldEntry() });
  await assertFails(getDoc(doc(account("medic"), path(OWN, "p2"))));
  await assertFails(writeSpurt("medic", entry("medic"), OWN, "p2"));
  await assertFails(writeSpurt("medic", null, OWN, "p2"));
  await assertFails(writeSpurt("coach", entry("coach"), OWN, "p2"));
  await assertSucceeds(writeSpurt("coach", null, OWN, "p2"));
  await assertSucceeds(deleteDoc(doc(account("coach"), path(OWN, "p2"))));
  // Widerruf im selben Schreibvorgang.
  const db = account("coach");
  const batch = writeBatch(db);
  batch.set(doc(db, `teams/${OWN}/players/p1`), { name: "p1", number: 1, status: "Fit", consentStatus: "revoked" });
  batch.set(doc(db, path(OWN, "p1")), { playerId: "p1", growthSpurt: entry("coach") }, { mergeFields: ["playerId", "growthSpurt"] });
  await assertFails(batch.commit());
});

test("Wachstumsspitze in fremden Vereinen: nur mit dokumentierter Einwilligung", async () => {
  for (const uid of ["coach", "medic"]) {
    await assertFails(writeSpurt(uid, entry(uid), FOREIGN, "p1"));
    await assertSucceeds(writeSpurt(uid, entry(uid), FOREIGN, "p3"));
  }
  // Entfernen geht auch ohne Einwilligung.
  await seed(FOREIGN, "p1", { ...valid("p1"), growthSpurt: oldEntry() });
  await assertSucceeds(writeSpurt("medic", null, FOREIGN, "p1"));
});
