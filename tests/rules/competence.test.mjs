// Emulator-Tests: Entwicklungsraster (SCRUM-266, docs/bewertungsmodell.md §5, §7, §9).
// - teams/{team}/players/{id}/competenceObservations/{obs}: lesen nur Trainer; anlegen nur Trainer, eigenes Konto,
//   bestehender Spieler, nur erlaubte Felder und Werte, Termin nur ein bestehender Termin desselben Teams oder keiner
//   (SCRUM-492), nicht bei widerrufener Einwilligung; aendern nie; loeschen Trainer.
// - teams/{team}/competenceConfigs/v{n}: lesen nur Trainer; anlegen nur Trainer, eigenes Konto, ID = "v" + Version,
//   gueltige Bereiche/Gewichte; aendern und loeschen nie.
// Starten: siehe tests/rules/README.md. Es werden nur erfundene Testdaten im Emulator verwendet.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";

const TEAM = "U17";
const OTHER = "U15";
const CLUB = "club-koenigstein";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-competence",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

const members = {
  coach: { role: "trainer" },
  medic: { role: "physio" },
  scout: { role: "scout" },
  pl1: { role: "player", playerId: "p1", expiresAt: null },
  parent1: { role: "parent", playerId: "p1", expiresAt: null }
};
const observation = (playerId, change = {}) => ({
  playerId,
  framework: "raster-1",
  criterionId: "tactics.scanning",
  value: 3,
  date: "2026-11-20",
  occasion: "training",
  eventId: null,
  position: null,
  source: "trainer",
  note: "",
  // Konto ohne E-Mail im Test: Name "Trainer"; Name und Zeitpunkt im Detail: observation-proof.test.mjs.
  by: "Trainer",
  byUid: "coach",
  createdAt: serverTimestamp(),
  ...change
});
const config = (version, change = {}) => ({
  version,
  framework: "raster-1",
  domains: ["technique", "tactics", "physical", "psychological", "social"],
  weightProfile: "balanced",
  weights: { technique: 20, tactics: 20, physical: 20, psychological: 20, social: 20 },
  indexEnabled: true,
  createdAt: "2026-11-20T19:00:00.000Z",
  by: "Trainer Test",
  byUid: "coach",
  ...change
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `clubs/${CLUB}/admins/clubadmin`), { role: "admin" });
    await setDoc(doc(db, `teams/${TEAM}`), { clubId: CLUB, name: "Team", label: "U17", hasTrainer: true });
    await setDoc(doc(db, `teams/${OTHER}/members/otherCoach`), { role: "trainer" });
    await setDoc(doc(db, `teams/${TEAM}/members/expired`), { role: "trainer", expiresAt: new Date("2020-01-01") });
    for (const [uid, data] of Object.entries(members)) await setDoc(doc(db, `teams/${TEAM}/members/${uid}`), data);
    await setDoc(doc(db, `teams/${TEAM}/players/p1`), { name: "p1", number: 1, status: "Fit", consentStatus: "pending" });
    await setDoc(doc(db, `teams/${TEAM}/players/p2`), { name: "p2", number: 2, status: "Fit", consentStatus: "revoked" });
    await setDoc(doc(db, `teams/${TEAM}/players/p1/competenceObservations/old`), observation("p1"));
    await setDoc(doc(db, `teams/${TEAM}/competenceConfigs/v1`), config(1));
    await setDoc(doc(db, `teams/${TEAM}/events/e1`), { type: "Training", title: "Dienstag", date: "2026-11-20" });
    await setDoc(doc(db, `teams/${OTHER}/events/fremd`), { type: "Training", title: "Dienstag", date: "2026-11-20" });
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();
const obsPath = (playerId, id = "o1") => `teams/${TEAM}/players/${playerId}/competenceObservations/${id}`;

test("Beobachtungen lesen: nur Trainer", async () => {
  await assertSucceeds(getDoc(doc(as("coach"), obsPath("p1", "old"))));
  await assertSucceeds(getDocs(collection(as("coach"), `teams/${TEAM}/players/p1/competenceObservations`)));
  for (const uid of ["pl1", "parent1", "medic", "scout", "clubadmin", "otherCoach", "expired", "stranger"]) {
    await assertFails(getDoc(doc(as(uid), obsPath("p1", "old"))));
    await assertFails(getDocs(collection(as(uid), `teams/${TEAM}/players/p1/competenceObservations`)));
  }
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), obsPath("p1", "old"))));
});

test("Beobachtung anlegen: Trainer mit gültigen Angaben (auch mit Termin, Position, Notiz)", async () => {
  await assertSucceeds(setDoc(doc(as("coach"), obsPath("p1")), observation("p1")));
  await assertSucceeds(setDoc(doc(as("coach"), obsPath("p1", "o2")), observation("p1", { eventId: "e1", position: "ZM", note: "Schulterblick", occasion: "match", value: 4 })));
});

// SCRUM-492: Der angegebene Termin muss im selben Team existieren (nach dem Schreiben).
test("Termin: vorhandener Termin und ohne Termin angenommen, fehlender und fremder abgelehnt", async () => {
  const coach = as("coach");
  await assertSucceeds(setDoc(doc(coach, obsPath("p1", "mit")), observation("p1", { eventId: "e1" })));
  await assertSucceeds(setDoc(doc(coach, obsPath("p1", "ohne")), observation("p1", { eventId: null })));
  for (const eventId of ["gibtsnicht", "fremd", "E1", "e1/x", 7, false]) {
    await assertFails(setDoc(doc(coach, obsPath("p1")), observation("p1", { eventId })));
  }
});

// Der Tag darf vom Termin-Datum abweichen: die App uebernimmt ihn beim Waehlen, er bleibt aenderbar, und Termine lassen sich
// verschieben (docs/bewertungsmodell.md §5).
test("Termin: Tag der Beobachtung darf vom Termin-Datum abweichen", async () => {
  for (const [i, date] of ["2026-11-19", "2026-11-21", "2026-09-01"].entries()) {
    await assertSucceeds(setDoc(doc(as("coach"), obsPath("p1", `tag${i}`)), observation("p1", { eventId: "e1", date })));
  }
});

test("Termin nachträglich gelöscht: vorhandene Beobachtung bleibt les- und löschbar", async () => {
  const coach = as("coach");
  await assertSucceeds(setDoc(doc(coach, obsPath("p1")), observation("p1", { eventId: "e1" })));
  await assertSucceeds(deleteDoc(doc(coach, `teams/${TEAM}/events/e1`)));
  await assertSucceeds(getDoc(doc(coach, obsPath("p1"))));
  await assertFails(setDoc(doc(coach, obsPath("p1", "neu")), observation("p1", { eventId: "e1" })));
  await assertSucceeds(deleteDoc(doc(coach, obsPath("p1"))));
});

// Die App speichert alle eingestuften Kriterien (höchstens 15) in einem Schreibvorgang.
test("Speichern aus der App: 15 Kriterien mit Termin in einem Schreibvorgang", async () => {
  const coach = as("coach");
  const batch = writeBatch(coach);
  for (let i = 0; i < 15; i++) batch.set(doc(coach, obsPath("p1", `k${i}`)), observation("p1", { eventId: "e1" }));
  await assertSucceeds(batch.commit());
});

test("Termin und Beobachtung im selben Schreibvorgang; Termin im selben Schreibvorgang gelöscht: abgelehnt", async () => {
  const coach = as("coach");
  const create = writeBatch(coach);
  create.set(doc(coach, `teams/${TEAM}/events/neu`), { type: "Training", title: "Neu", date: "2026-11-20" });
  create.set(doc(coach, obsPath("p1")), observation("p1", { eventId: "neu" }));
  await assertSucceeds(create.commit());
  const remove = writeBatch(coach);
  remove.delete(doc(coach, `teams/${TEAM}/events/e1`));
  remove.set(doc(coach, obsPath("p1", "o2")), observation("p1", { eventId: "e1" }));
  await assertFails(remove.commit());
});

// Einspielen einer Sicherung (BackupApi.writeAll): erst die Termine in Blöcken, dann jede Beobachtung einzeln, je 10 gleichzeitig.
// So bleibt jeder Schreibvorgang unter dem Zugriffs-Limit der Regeln, auch mit vielen verschiedenen Terminen.
test("Große Sicherung: 120 Termine, danach 360 wiederhergestellte Beobachtungen einzeln", async () => {
  const coach = as("coach");
  const events = writeBatch(coach);
  for (let i = 0; i < 120; i++) events.set(doc(coach, `teams/${TEAM}/events/s${i}`), { type: "Training", title: "Sicherung", date: "2026-11-20", deleting: null }, { merge: true });
  await assertSucceeds(events.commit());
  const restored = (i) => observation("p1", { eventId: i % 4 === 0 ? null : `s${i % 120}`, by: "Frueherer Trainer", originalCreatedAt: "2026-09-02T10:00:00.000Z" });
  for (let offset = 0; offset < 360; offset += 10) {
    await assertSucceeds(Promise.all(Array.from({ length: 10 }, (_, n) => setDoc(doc(coach, obsPath("p1", `r${offset + n}`)), restored(offset + n)))));
  }
});

test("Beobachtung anlegen: andere Rollen, fremdes Konto, fehlender Spieler, Widerruf abgelehnt", async () => {
  for (const uid of ["pl1", "parent1", "medic", "scout", "clubadmin", "otherCoach", "expired"]) {
    await assertFails(setDoc(doc(as(uid), obsPath("p1")), observation("p1", { byUid: uid })));
  }
  await assertFails(setDoc(doc(as("coach"), obsPath("p1")), observation("p1", { byUid: "someoneElse" })));
  await assertFails(setDoc(doc(as("coach"), obsPath("p9")), observation("p9")));
  await assertFails(setDoc(doc(as("coach"), obsPath("p1")), observation("p2")));
  await assertFails(setDoc(doc(as("coach"), obsPath("p2")), observation("p2")));
});

test("Beobachtung anlegen: nur erlaubte Felder und Werte", async () => {
  const bad = [
    { value: 0 }, { value: 5 }, { value: 2.5 }, { value: "3" },
    { date: "20.11.2026" }, { occasion: "party" }, { source: "parent" }, { framework: "eventnoten-1" },
    { criterionId: "../x" }, { criterionId: "" }, { note: "x".repeat(301) }, { position: "" }, { eventId: "" },
    { by: "x".repeat(81) }, { personality: "mental stark" }, { grade: 2 }
  ];
  for (const change of bad) await assertFails(setDoc(doc(as("coach"), obsPath("p1")), observation("p1", change)));
  const { note, ...withoutNote } = observation("p1");
  await assertFails(setDoc(doc(as("coach"), obsPath("p1")), withoutNote));
});

test("Beobachtung ändern nie, löschen nur Trainer", async () => {
  await assertFails(updateDoc(doc(as("coach"), obsPath("p1", "old")), { value: 4 }));
  await assertFails(setDoc(doc(as("coach"), obsPath("p1", "old")), observation("p1", { value: 1 })));
  for (const uid of ["pl1", "parent1", "medic", "scout", "clubadmin", "otherCoach"]) await assertFails(deleteDoc(doc(as(uid), obsPath("p1", "old"))));
  await assertSucceeds(deleteDoc(doc(as("coach"), obsPath("p1", "old"))));
});

const cfgPath = (id) => `teams/${TEAM}/competenceConfigs/${id}`;

test("Konfiguration lesen: nur Trainer", async () => {
  await assertSucceeds(getDoc(doc(as("coach"), cfgPath("v1"))));
  await assertSucceeds(getDocs(collection(as("coach"), `teams/${TEAM}/competenceConfigs`)));
  for (const uid of ["pl1", "parent1", "medic", "scout", "clubadmin", "otherCoach", "stranger"]) {
    await assertFails(getDoc(doc(as(uid), cfgPath("v1"))));
  }
});

test("Konfiguration anlegen: neue Version mit eigenem Konto; ohne Profil ohne Index", async () => {
  await assertSucceeds(setDoc(doc(as("coach"), cfgPath("v2")), config(2, { weights: { technique: 30, tactics: 10, physical: 20, psychological: 20, social: 20 } })));
  await assertSucceeds(setDoc(doc(as("coach"), cfgPath("v3")), config(3, { domains: ["technique"], weightProfile: null, weights: {}, indexEnabled: false })));
});

test("Konfiguration: ungültige Versionen, Bereiche, Gewichte und Rollen abgelehnt", async () => {
  const bad = [
    ["v5", config(2)], ["2", config(2)], ["v0", config(0)],
    ["v2", config(2, { domains: [] })], ["v2", config(2, { domains: ["technique", "charakter"] })],
    ["v2", config(2, { weightProfile: "talent" })], ["v2", config(2, { weights: { technique: 101 } })],
    ["v2", config(2, { weights: { technique: -1 } })], ["v2", config(2, { weights: { technique: 2.5 } })],
    ["v2", config(2, { weights: { charakter: 10 } })], ["v2", config(2, { weightProfile: null, indexEnabled: true })],
    ["v2", config(2, { byUid: "someoneElse" })], ["v2", config(2, { extra: true })]
  ];
  for (const [id, data] of bad) await assertFails(setDoc(doc(as("coach"), cfgPath(id)), data));
  for (const uid of ["pl1", "parent1", "medic", "scout", "clubadmin", "otherCoach"]) {
    await assertFails(setDoc(doc(as(uid), cfgPath("v2")), config(2, { byUid: uid })));
  }
});

// SCRUM-407: Gewichte gehören genau zu den erhobenen Bereichen und ergeben 100 (docs/bewertungsmodell.md §7).
const DOMAINS = ["technique", "tactics", "physical", "psychological", "social"];
const subsets = DOMAINS.reduce((lists, domain) => [...lists, ...lists.map((list) => [...list, domain])], [[]]).slice(1);
/** 100 in ganzen Zahlen auf die Bereiche verteilt, der Rest geht an den ersten. */
const evenWeights = (domains) =>
  Object.fromEntries(domains.map((domain, i) => [domain, Math.floor(100 / domains.length) + (i === 0 ? 100 % domains.length : 0)]));

test("Konfiguration: Gewichte für fremde oder fehlende Bereiche und Summen ≠ 100 abgelehnt (mit und ohne Index)", async () => {
  const bad = [
    // Extra-Bereich, obwohl die Summe stimmt (das Beispiel aus dem Ticket).
    { domains: ["technique"], weights: { technique: 20, social: 80 } },
    { domains: ["technique", "tactics"], weights: { technique: 50, tactics: 50, social: 0 } },
    // Erhobener Bereich ohne Gewicht, obwohl die Summe stimmt.
    { weights: { technique: 100 } },
    { weights: { technique: 25, tactics: 25, physical: 25, psychological: 25 } },
    { domains: ["technique", "tactics"], weights: {} },
    // Gleich viele Schlüssel, aber ein falscher.
    { domains: ["technique", "tactics"], weights: { technique: 50, social: 50 } },
    // Summe nicht 100.
    { weights: { technique: 20, tactics: 20, physical: 20, psychological: 20, social: 19 } },
    { weights: { technique: 21, tactics: 20, physical: 20, psychological: 20, social: 20 } },
    { weights: { technique: 0, tactics: 0, physical: 0, psychological: 0, social: 0 } },
    { domains: ["technique"], weights: { technique: 20 } }
  ];
  for (const change of bad) {
    for (const indexEnabled of [true, false]) await assertFails(setDoc(doc(as("coach"), cfgPath("v2")), config(2, { ...change, indexEnabled })));
  }
});

test("Konfiguration ohne Profil: Gewichte müssen leer sein", async () => {
  for (const weights of [{ technique: 20, tactics: 20, physical: 20, psychological: 20, social: 20 }, { technique: 100 }, { social: 0 }]) {
    await assertFails(setDoc(doc(as("coach"), cfgPath("v2")), config(2, { weightProfile: null, indexEnabled: false, weights })));
  }
});

// Alles, was das Formular schreiben kann: jede Auswahl erhobener Bereiche, ohne Profil oder mit Gewichten für genau
// diese Bereiche (Summe 100, auch 0 %), Index an oder aus.
test("Konfiguration: jede Auswahl erhobener Bereiche wird in den Formen des Formulars angenommen", async () => {
  let version = 1;
  const accept = async (change) => {
    version += 1;
    await assertSucceeds(setDoc(doc(as("coach"), cfgPath(`v${version}`)), config(version, change)));
  };
  for (const domains of subsets) {
    await accept({ domains, weightProfile: null, weights: {}, indexEnabled: false });
    await accept({ domains, weights: evenWeights(domains), indexEnabled: true });
    await accept({ domains, weightProfile: "foundation", weights: evenWeights(domains), indexEnabled: false });
  }
  await accept({ weightProfile: "foundation", weights: { technique: 40, tactics: 20, physical: 0, psychological: 20, social: 20 } });
  await accept({ weightProfile: "buildup", weights: { technique: 35, tactics: 35, physical: 5, psychological: 10, social: 15 } });
});

test("Konfiguration ändern und löschen nie (Versionen bleiben rekonstruierbar)", async () => {
  await assertFails(updateDoc(doc(as("coach"), cfgPath("v1")), { indexEnabled: false }));
  await assertFails(setDoc(doc(as("coach"), cfgPath("v1")), config(1, { indexEnabled: false })));
  await assertFails(deleteDoc(doc(as("coach"), cfgPath("v1"))));
});
