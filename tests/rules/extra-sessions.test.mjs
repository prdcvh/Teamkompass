// Emulator-Tests: zusaetzliche Einheiten ausserhalb dieses Teams (SCRUM-274) unter
// players/{playerId}/extraSessions/{sessionId}. PO-Antworten 15.12.2026: Trainer UND Spieler/Eltern tragen ein; alle Trainer
// des Teams sehen sie; Abgleich ueber Teams nur datensparsam; gekoppelt an die Einwilligung (bei Widerruf nicht speichern,
// fuer Spieler/Eltern nicht lesbar). Starten: siehe tests/rules/README.md. Nur erfundene Testdaten im Emulator.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc } from "firebase/firestore";

// TESTTEAM ist ein fremder Verein (nicht in isOwnTeam): speichern nur mit dokumentierter Einwilligung.
// U14 ist ein eigenes Team: dort reicht "offen". OTHER ist das zweite Team, in dem pl1 ebenfalls Spieler ist.
const TEAM = "TESTTEAM";
const OWN = "U14";
const OTHER = "OTHER";
const t = (path, team = TEAM) => `teams/${team}/${path}`;
const iso = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const TODAY = iso(0);
const YESTERDAY = iso(-1);
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-extra-sessions",
    firestore: { rules: readFileSync(process.env.RULES_FILE || new URL("../../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env.cleanup(); });

const stamp = Timestamp.fromDate(new Date("2026-12-01T10:00:00Z"));
const stored = (by, byUid, extra = {}) => ({
  playerId: "p1", date: YESTERDAY, kind: "match", minutes: 60, exertion: 8, setting: "selection",
  originTeamId: null, originEventId: null, by, byUid, createdAt: stamp, updatedAt: stamp, ...extra
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "clubs/c1"), { name: "Verein" });
    await setDoc(doc(db, "clubs/c1/admins/clubadmin"), { uid: "clubadmin", role: "admin" });
    await setDoc(doc(db, `teams/${TEAM}`), { clubId: "c1", name: "Test", label: "U17", hasTrainer: true });
    for (const team of [TEAM, OWN]) {
      const members = {
        coach: { role: "trainer" },
        cocoach: { role: "trainer" },
        medic: { role: "physio" },
        scout: { role: "scout" },
        pl1: { role: "player", playerId: "p1", expiresAt: null },
        parent1: { role: "parent", playerId: "p1", expiresAt: null },
        pl2: { role: "player", playerId: "p2", expiresAt: null },
        pl3: { role: "player", playerId: "p3", expiresAt: null },
        oldpl: { role: "player", playerId: "p1", expiresAt: Timestamp.fromMillis(Date.now() - 86_400_000) }
      };
      for (const [uid, data] of Object.entries(members)) await setDoc(doc(db, t(`members/${uid}`, team)), data);
      // Einwilligung: p1 dokumentiert, p2 offen, p3 widerrufen.
      await setDoc(doc(db, t("players/p1", team)), { name: "Eins", consentStatus: "granted", birthdate: "2010-04-01" });
      await setDoc(doc(db, t("players/p2", team)), { name: "Zwei", consentStatus: "pending", birthdate: "2010-05-02" });
      await setDoc(doc(db, t("players/p3", team)), { name: "Drei", consentStatus: "revoked", birthdate: "2010-06-03" });
      for (const p of ["p1", "p3"]) {
        await setDoc(doc(db, t(`players/${p}/extraSessions/vomTrainer`, team)), { ...stored("trainer", "coach"), playerId: p });
        await setDoc(doc(db, t(`players/${p}/extraSessions/vomSpieler`, team)), { ...stored("player", p === "p1" ? "pl1" : "pl3"), playerId: p, kind: "training" });
      }
    }
    // Das zweite Team: pl1 und parent1 sind dort auch dabei (gleiches Konto), pl2 nicht; othercoach ist nur dort Trainer.
    await setDoc(doc(db, t("members/pl1", OTHER)), { role: "player", playerId: "q1", expiresAt: null });
    await setDoc(doc(db, t("members/parent1", OTHER)), { role: "parent", playerId: "q1", expiresAt: Timestamp.fromMillis(Date.now() - 86_400_000) });
    await setDoc(doc(db, t("members/coach", OTHER)), { role: "trainer" });
    await setDoc(doc(db, t("members/othercoach", OTHER)), { role: "trainer" });
    await setDoc(doc(db, t("events/evB", OTHER)), { title: "Spiel", type: "Spiel", date: YESTERDAY, exertion: 7 });
    // Im anderen Team ist q1 derselbe Mensch wie p1 (gleiches Geburtsdatum); q9 ist ein Geschwisterkind.
    await setDoc(doc(db, t("players/q1", OTHER)), { name: "Eins", consentStatus: "pending", birthdate: "2010-04-01" });
    await setDoc(doc(db, t("players/q9", OTHER)), { name: "Neun", consentStatus: "granted", birthdate: "2013-09-09" });
    await setDoc(doc(db, t("members/sibparent", OTHER)), { role: "parent", playerId: "q9", expiresAt: null });
    await setDoc(doc(db, t("members/sibparent", TEAM)), { role: "parent", playerId: "p1", expiresAt: null });
  });
});

const as = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
const session = (uid, id = "neu", playerId = "p1", team = TEAM) => doc(as(uid), t(`players/${playerId}/extraSessions/${id}`, team));
const entry = (by, byUid, extra = {}, playerId = "p1") => ({
  playerId, date: YESTERDAY, kind: "match", minutes: 60, exertion: 8, setting: "selection",
  originTeamId: null, originEventId: null, by, byUid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra
});
const fromOther = (by, byUid, extra = {}) => entry(by, byUid, { setting: "second-team", originTeamId: OTHER, originEventId: "evB", ...extra });

test("Trainer und Co-Trainer tragen ein, korrigieren und löschen – auch Einträge des anderen Trainers und der Spieler", async () => {
  await assertSucceeds(setDoc(session("coach"), entry("trainer", "coach")));
  await assertSucceeds(setDoc(session("cocoach", "zwei"), entry("trainer", "cocoach", { kind: "training", setting: "school", minutes: 300, exertion: 0 })));
  await assertSucceeds(updateDoc(session("cocoach"), { minutes: 75, exertion: 7, updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(session("coach", "vomSpieler"), { minutes: 50, updatedAt: serverTimestamp() }));
  await assertSucceeds(deleteDoc(session("cocoach")));
  await assertSucceeds(deleteDoc(session("coach", "vomSpieler")));
});

test("Spieler und Eltern tragen für den eigenen Spieler ein, korrigieren und löschen Einträge von Spieler/Eltern", async () => {
  await assertSucceeds(setDoc(session("pl1"), entry("player", "pl1")));
  await assertSucceeds(setDoc(session("parent1", "eltern"), entry("parent", "parent1", { kind: "training" })));
  // Eltern korrigieren den Eintrag des Spielers und umgekehrt; wer eingetragen hat, bleibt.
  await assertSucceeds(updateDoc(session("parent1"), { minutes: 70, updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(session("pl1", "eltern"), { exertion: 4, updatedAt: serverTimestamp() }));
  await assertSucceeds(deleteDoc(session("pl1", "eltern")));
  await assertSucceeds(deleteDoc(session("parent1", "vomSpieler")));
});

test("Spieler und Eltern ändern oder löschen keine Einträge des Trainers", async () => {
  await assertFails(updateDoc(session("pl1", "vomTrainer"), { minutes: 10, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(session("parent1", "vomTrainer"), { minutes: 10, updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(session("pl1", "vomTrainer")));
  await assertFails(deleteDoc(session("parent1", "vomTrainer")));
});

test("Niemand trägt für einen anderen Spieler ein; Medizin, Scout, Vereinsadmin, Fremde und abgelaufene Zugänge gar nicht", async () => {
  await assertFails(setDoc(session("pl2", "x", "p1"), entry("player", "pl2")));
  await assertFails(setDoc(session("pl1", "x", "p2", OWN), entry("player", "pl1", {}, "p2")));
  for (const uid of ["medic", "scout", "clubadmin", "fremd", "othercoach", "oldpl", null]) {
    await assertFails(setDoc(session(uid, "x"), entry("trainer", uid ?? "")));
    await assertFails(setDoc(session(uid, "y"), entry("player", uid ?? "")));
    await assertFails(updateDoc(session(uid, "vomSpieler"), { minutes: 10, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(session(uid, "vomTrainer")));
  }
});

test("Lesen: alle Trainer des Teams und der eigene Spieler bzw. die Eltern – sonst niemand", async () => {
  for (const uid of ["coach", "cocoach", "pl1", "parent1"]) {
    await assertSucceeds(getDoc(session(uid, "vomTrainer")));
    await assertSucceeds(getDocs(collection(as(uid), t("players/p1/extraSessions"))));
  }
  for (const uid of ["pl2", "medic", "scout", "clubadmin", "othercoach", "oldpl", "fremd", null]) {
    await assertFails(getDoc(session(uid, "vomTrainer")));
    await assertFails(getDocs(collection(as(uid), t("players/p1/extraSessions"))));
  }
});

test("Nur die erlaubten Felder und Werte", async () => {
  const bad = [
    { note: "Knie tut weh" },
    { fatigue: 3 },
    { minutes: 0 },
    { minutes: 301 },
    { minutes: 60.5 },
    { exertion: 11 },
    { exertion: -1 },
    { kind: "gym" },
    { setting: "frei" },
    { date: "15.12.2026" },
    { date: iso(2) },
    { playerId: "p2" },
    { by: "trainer" },
    { byUid: "pl2" },
    { createdAt: stamp },
    { updatedAt: stamp },
    { originTeamId: OTHER }
  ];
  for (const change of bad) await assertFails(setDoc(session("pl1"), entry("player", "pl1", change)));
  const { setting, ...withoutSetting } = entry("player", "pl1");
  void setting;
  await assertFails(setDoc(session("pl1"), withoutSetting));
  await assertSucceeds(setDoc(session("pl1"), entry("player", "pl1", { date: TODAY })));
});

test("Korrigieren lässt Autor, Anlagezeitpunkt und Ursprung unverändert", async () => {
  await assertFails(updateDoc(session("coach", "vomSpieler"), { by: "trainer", updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(session("coach", "vomSpieler"), { byUid: "coach", updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(session("pl1", "vomSpieler"), { createdAt: Timestamp.now(), updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(session("pl1", "vomSpieler"), { minutes: 61 }));
  await assertFails(updateDoc(session("pl1", "vomSpieler"), { originTeamId: OTHER, originEventId: "evB", updatedAt: serverTimestamp() }));
});

test("Einwilligung widerrufen: nichts Neues speichern, Spieler/Eltern lesen nichts; der Trainer liest und löscht", async () => {
  await assertFails(setDoc(session("coach", "neu", "p3"), entry("trainer", "coach", {}, "p3")));
  await assertFails(setDoc(session("pl3", "neu", "p3"), entry("player", "pl3", {}, "p3")));
  await assertFails(updateDoc(session("coach", "vomTrainer", "p3"), { minutes: 10, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(session("pl3", "vomSpieler", "p3"), { minutes: 10, updatedAt: serverTimestamp() }));
  await assertFails(getDoc(session("pl3", "vomSpieler", "p3")));
  await assertFails(getDocs(collection(as("pl3"), t("players/p3/extraSessions"))));
  await assertSucceeds(getDocs(collection(as("coach"), t("players/p3/extraSessions"))));
  await assertSucceeds(deleteDoc(session("coach", "vomTrainer", "p3")));
  // Der Spieler darf eigene Einträge trotzdem löschen (Datensparsamkeit).
  await assertSucceeds(deleteDoc(session("pl3", "vomSpieler", "p3")));
});

test("Fremder Verein: ohne dokumentierte Einwilligung nichts speichern; eigenes Team: auch bei offener Einwilligung", async () => {
  await assertFails(setDoc(session("coach", "neu", "p2"), entry("trainer", "coach", {}, "p2")));
  await assertFails(setDoc(session("pl2", "neu", "p2"), entry("player", "pl2", {}, "p2")));
  await assertSucceeds(setDoc(session("coach", "neu", "p2", OWN), entry("trainer", "coach", {}, "p2")));
  await assertSucceeds(setDoc(session("pl2", "spieler", "p2", OWN), entry("player", "pl2", {}, "p2")));
  // Kein Spielerdokument: nichts speichern.
  await assertFails(setDoc(session("coach", "neu", "gibtsnicht", OWN), entry("trainer", "coach", {}, "gibtsnicht")));
});

test("Einheit aus dem zweiten Team übernehmen: nur der Spieler selbst, mit Ursprungs-ID, einmal je Einheit", async () => {
  await assertSucceeds(setDoc(session("pl1", `${OTHER}__evB`), fromOther("player", "pl1")));
  // Gleiche Einheit noch einmal: nur als Korrektur desselben Dokuments (Ursprung bleibt), nie als zweites Dokument.
  await assertFails(setDoc(session("pl1", "nochmal"), fromOther("player", "pl1")));
  await assertSucceeds(updateDoc(session("pl1", `${OTHER}__evB`), { exertion: 6, updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(session("coach", `${OTHER}__evB`), { minutes: 80, updatedAt: serverTimestamp() }));
  // Datum, Art und Rahmen einer übernommenen Einheit bleiben die des Ursprungs.
  await assertFails(updateDoc(session("pl1", `${OTHER}__evB`), { date: iso(-2), updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(session("coach", `${OTHER}__evB`), { kind: "training", updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(session("pl1", `${OTHER}__evB`), { setting: "school", updatedAt: serverTimestamp() }));
});

test("Ursprung nur mit verlässlicher Verknüpfung: eigenes Konto im anderen Team, Termin dort, gleiches Datum", async () => {
  // Trainer setzen keinen Ursprung (auch nicht, wenn sie im anderen Team Trainer sind).
  await assertFails(setDoc(session("coach", `${OTHER}__evB`), fromOther("trainer", "coach")));
  // pl2 ist im anderen Team nicht dabei.
  await assertFails(setDoc(session("pl2", `${OTHER}__evB`, "p2", OWN), fromOther("player", "pl2", { playerId: "p2" })));
  // Zugang der Eltern im anderen Team ist abgelaufen.
  await assertFails(setDoc(session("parent1", `${OTHER}__evB`), fromOther("parent", "parent1")));
  // Termin gibt es dort nicht, anderes Datum, eigenes Team als Ursprung, falsche ID.
  await assertFails(setDoc(session("pl1", `${OTHER}__gibtsnicht`), fromOther("player", "pl1", { originEventId: "gibtsnicht" })));
  await assertFails(setDoc(session("pl1", `${OTHER}__evB`), fromOther("player", "pl1", { date: iso(-2) })));
  await assertFails(setDoc(session("pl1", `${TEAM}__vomTrainer`), fromOther("player", "pl1", { originTeamId: TEAM, originEventId: "vomTrainer" })));
  await assertFails(setDoc(session("pl1", "falscheId"), fromOther("player", "pl1")));
  // Eltern mit zwei Kindern: das Geschwisterkind im anderen Team ist nicht derselbe Spieler (anderes Geburtsdatum).
  await assertFails(setDoc(session("sibparent", `${OTHER}__evB`), fromOther("parent", "sibparent")));
  // Ein Eintrag ohne Ursprung darf keine Ursprungs-ID belegen.
  await assertFails(setDoc(session("pl1", `${OTHER}__evB`), entry("player", "pl1")));
});

test("Ursprung: Einwilligung im anderen Team widerrufen oder Geburtsdatum fehlt dort – nicht übernehmen", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), t("players/q1", OTHER)), { consentStatus: "revoked" });
  });
  await assertFails(setDoc(session("pl1", `${OTHER}__evB`), fromOther("player", "pl1")));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), t("players/q1", OTHER)), { consentStatus: "granted", birthdate: "" });
    await updateDoc(doc(ctx.firestore(), t("players/p1")), { birthdate: "" });
  });
  await assertFails(setDoc(session("pl1", `${OTHER}__evB`), fromOther("player", "pl1")));
});

test("Datensicherung einspielen (Trainer): übernommene Einheit ohne Ursprung unter {team}--{termin}; mit \"__\" oder Ursprung abgelehnt", async () => {
  // So schreibt backupOperations eine wiederhergestellte Einheit (extra-session-restore.ts).
  await assertSucceeds(setDoc(session("coach", `${OTHER}--evB`), entry("trainer", "coach", { setting: "second-team" })));
  await assertFails(setDoc(session("coach", `${OTHER}__evB`), entry("trainer", "coach", { setting: "second-team" })));
  await assertFails(setDoc(session("coach", `${OTHER}__evB`), fromOther("trainer", "coach")));
  // Autor bleibt beim Einspielen das Trainerteam; als „player“ einzutragen ist dem Trainer nicht erlaubt.
  await assertFails(setDoc(session("coach", "wieder"), entry("player", "coach")));
});

test("Das andere Team liest nichts: Trainer dort sehen die Einträge dieses Teams nicht", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), t(`players/p1/extraSessions/${OTHER}__evB`)), stored("player", "pl1", { originTeamId: OTHER, originEventId: "evB", setting: "second-team" }));
  });
  await assertFails(getDoc(session("othercoach", `${OTHER}__evB`)));
  await assertFails(getDocs(collection(as("othercoach"), t("players/p1/extraSessions"))));
});
