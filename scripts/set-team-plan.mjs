#!/usr/bin/env node
// Plan eines Teams setzen (SCRUM-431) - Ausfuehrung nur durch den PO (Admin-Zugang). Trainer koennen den Plan nicht
// selbst aendern (firestore.rules); spaeter uebernimmt der Stripe-Abgleich (SCRUM-432) diese Aufgabe.
//   node scripts/set-team-plan.mjs --team <teamId> --plan free                       Probelauf (schreibt nichts)
//   node scripts/set-team-plan.mjs --team <teamId> --plan trial --until 2027-01-31 --apply
//   node scripts/set-team-plan.mjs --team <teamId> --plan premium --apply           unbefristet Premium
// Gratis blendet Premium-Funktionen nur aus; Daten werden nie geloescht und sind mit Premium wieder da.
import { describe, parseArgs, planUpdate } from "./team-plan-lib.mjs";

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

let appModule;
let firestoreModule;
try {
  appModule = await import("firebase-admin/app");
  firestoreModule = await import("firebase-admin/firestore");
} catch {
  console.error("firebase-admin fehlt. Einmalig ausfuehren: npm install --no-save firebase-admin");
  process.exit(2);
}
const useEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST); // lokaler Test ohne Zugangsdaten
if (!useEmulator && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  console.error("GOOGLE_APPLICATION_CREDENTIALS fehlt (Pfad zur Service-Account-JSON, nicht ins Repo einchecken).");
  process.exit(2);
}

appModule.initializeApp(useEmulator ? { projectId: process.env.GCLOUD_PROJECT || "demo-team-plan" } : { credential: appModule.applicationDefault() });
const db = firestoreModule.getFirestore();

const ref = db.doc(`teams/${options.teamId}`);
const snapshot = await ref.get();
const update = planUpdate({ options, teamExists: snapshot.exists, now: new Date(), deleteField: firestoreModule.FieldValue.delete() });
if (update.errors.length) {
  for (const error of update.errors) console.error(`  Fehler: ${error}`);
  console.error("Abbruch, es wurde nichts geschrieben.");
  process.exit(1);
}
const before = snapshot.get("plan") ?? "(kein Plan = Premium)";
console.log(`${options.apply ? "Setze" : "[Probelauf] Wuerde setzen"}: ${update.path}`);
console.log(`  bisher: ${before}`);
console.log(`  neu:    ${describe(options)}`);
if (!options.apply) {
  console.log("Nichts geschrieben. Fuer den echten Lauf denselben Befehl mit --apply wiederholen.");
  process.exit(0);
}
const data = { ...update.data };
if (options.until) data.planUntil = firestoreModule.Timestamp.fromDate(options.until);
await ref.update(data);
console.log("Fertig. Die App zeigt den neuen Plan beim naechsten Oeffnen des Teams.");
