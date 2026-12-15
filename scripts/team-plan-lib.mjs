// Reine Logik fuer scripts/set-team-plan.mjs (SCRUM-431, ohne firebase-admin, damit testbar).
// Der Plan eines Teams (Gratis, Premium, Testphase) steht im Team-Dokument teams/{teamId} in den Feldern
// "plan" ('free' | 'premium' | 'trial') und "planUntil" (Timestamp, fehlt = unbefristet). Trainer und Vereinsadmins
// koennen beides nicht aendern (firestore.rules) - nur dieses Skript (Admin-Zugang) und spaeter der Stripe-Abgleich.
// Ohne gespeicherten Plan gilt Premium (angular/src/app/core/plan/plan.ts) - "--plan premium" ohne Datum entfernt
// deshalb nichts, sondern setzt den Plan ausdruecklich.

export const PLANS = ["free", "premium", "trial"];
export const PLAN_LABELS = { free: "Gratis", premium: "Premium", trial: "Testphase" };

const USAGE = [
  "Aufruf: node scripts/set-team-plan.mjs --team <teamId> --plan <free|premium|trial> [--until JJJJ-MM-TT] [--apply]",
  "  --until   Ablaufdatum fuer Premium oder Testphase (gilt einschliesslich dieses Tages, bis 23:59 UTC)",
  "  --apply   wirklich schreiben (ohne: Probelauf)"
].join("\n");

export function parseArgs(argv) {
  const options = { teamId: null, plan: null, until: null, apply: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = () => {
      const next = argv[index + 1];
      if (next === undefined || next.startsWith("--")) throw new Error(`${arg} braucht einen Wert.\n${USAGE}`);
      index += 1;
      return next;
    };
    if (arg === "--team") options.teamId = value();
    else if (arg === "--plan") options.plan = value();
    else if (arg === "--until") options.until = value();
    else if (arg === "--apply") options.apply = true;
    else throw new Error(`Unbekannte Option ${arg}.\n${USAGE}`);
  }
  if (!options.teamId) throw new Error(`--team fehlt.\n${USAGE}`);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(options.teamId)) throw new Error("Ungueltige Team-ID.");
  if (!PLANS.includes(options.plan)) throw new Error(`--plan muss free, premium oder trial sein.\n${USAGE}`);
  if (options.until !== null) {
    if (options.plan === "free") throw new Error("Gratis hat kein Ablaufdatum - --until weglassen.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(options.until)) throw new Error("--until im Format JJJJ-MM-TT angeben.");
    const date = new Date(`${options.until}T23:59:59Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== options.until) throw new Error("--until ist kein gueltiges Datum.");
    options.until = date;
  }
  return options;
}

/**
 * Was geschrieben wird. `teamExists`: gibt es teams/{teamId}? Altteams ohne Team-Dokument (vor scripts/assign-clubs.mjs)
 * bekommen keinen Plan - sie laufen ohnehin mit Premium; erst Team-Dokument anlegen.
 * `deleteField`: Platzhalter zum Entfernen von planUntil (FieldValue.delete() im Skript).
 */
export function planUpdate({ options, teamExists, now, deleteField }) {
  const errors = [];
  if (!teamExists) errors.push(`teams/${options.teamId} gibt es nicht (Altteam ohne Team-Dokument laeuft ohnehin mit Premium).`);
  if (options.until && options.until.getTime() <= now.getTime()) errors.push("--until liegt in der Vergangenheit - das Team waere sofort Gratis.");
  const data = { plan: options.plan, planUntil: options.until ?? deleteField };
  return { errors, path: `teams/${options.teamId}`, data };
}

export function describe(options) {
  const until = options.until ? ` bis ${options.until.toISOString().slice(0, 10)}` : " (unbefristet)";
  return `${PLAN_LABELS[options.plan]}${options.plan === "free" ? "" : until}`;
}
