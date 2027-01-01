// Reine Logik fuer scripts/clean-orphans.mjs (SCRUM-278, SCRUM-587; ohne firebase-admin, damit testbar).

const TEAM_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Dokumente unter teams/<team>/meta mit einer Map `measurementPlan.{playerId}` (settings: erste Fassung, SCRUM-392). */
export const PLAN_DOCS = ["settings", "measurementPlan"];

export function parseArgs(argv) {
  const flags = new Set(argv.filter((arg) => arg.startsWith("--")));
  const positional = argv.filter((arg) => !arg.startsWith("--"));
  const unknown = [...flags].filter((flag) => flag !== "--apply");
  if (unknown.length) throw new Error(`Unbekannte Option: ${unknown.join(", ")}`);
  if (positional.length !== 1) throw new Error("Aufruf: node scripts/clean-orphans.mjs <teamId> [--apply]");
  const [teamId] = positional;
  if (!TEAM_ID.test(teamId)) throw new Error(`Ungueltige teamId: "${teamId}"`);
  return { teamId, apply: flags.has("--apply") };
}

/**
 * Verwaiste Unterdaten: Eintraege unter teams/<team>/players/<id>/..., deren Spielerdokument es nicht mehr gibt
 * (Spieler geloescht, aber z. B. selfReports/wellness blieben zurueck, SCRUM-278).
 * `players` = [{ id, exists, collections: { <name>: [<docPath>, ...] } }] -> zu loeschende Pfade je Spieler.
 * Bestehende Spieler werden nie angefasst.
 */
export function planCleanup(players) {
  const orphans = [];
  for (const player of players) {
    if (player.exists) continue;
    const paths = Object.values(player.collections).flat();
    if (!paths.length) continue;
    const counts = Object.fromEntries(Object.entries(player.collections).filter(([, list]) => list.length).map(([name, list]) => [name, list.length]));
    orphans.push({ id: player.id, counts, paths });
  }
  return orphans;
}

const isMap = (value) => value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;

/** Nur was eine Dokument-ID sein kann, kann auch eine Spieler-ID sein. */
const isPlayerId = (id) => id !== "" && id !== "." && id !== ".." && !id.includes("/") && !/^__.*__$/.test(id);

/**
 * Messplan-Eintraege ohne Spieler (SCRUM-587).
 * `docs` = { <name aus PLAN_DOCS>: Dokumentdaten oder undefined }, `playerIds` = IDs der vorhandenen Spielerdokumente.
 * Ist die Spielerliste leer, gilt NICHTS als verwaist (falsches Team oder unvollstaendig geladen): `blocked`.
 * Unerwartete Formate werden nur gemeldet (`unexpected`), nie geloescht.
 */
export function planMeasurementCleanup(docs, playerIds) {
  const known = new Set(playerIds);
  const entries = [];
  const unexpected = [];
  for (const name of PLAN_DOCS) {
    const map = docs[name]?.measurementPlan;
    if (map === undefined) continue;
    if (!isMap(map)) {
      unexpected.push(`meta/${name}: measurementPlan ist keine Liste je Spieler`);
      continue;
    }
    for (const id of Object.keys(map)) {
      if (known.has(id)) continue;
      if (isPlayerId(id)) entries.push({ doc: name, id });
      else unexpected.push(`meta/${name}: ungueltiger Schluessel ${JSON.stringify(id)}`);
    }
  }
  const blocked = !known.size && entries.length > 0;
  return { entries: blocked ? [] : entries, unexpected, blocked };
}

/**
 * Entfernt die geplanten Messplan-Eintraege in einer Transaktion: Dokumente und Spieler werden dabei neu gelesen, ein
 * inzwischen wieder vorhandener Spieler oder entfernter Eintrag wird uebersprungen. `update` mit FieldPath trifft nur
 * genau diese Schluessel (auch IDs mit Punkten) und legt nie ein Dokument an. Liefert die wirklich entfernten Eintraege.
 */
export async function removeMeasurementEntries(db, { FieldPath, FieldValue }, teamId, entries) {
  if (!entries.length) return [];
  return db.runTransaction(async (transaction) => {
    const ids = [...new Set(entries.map((entry) => entry.id))];
    const playerSnapshots = await transaction.getAll(...ids.map((id) => db.doc(`teams/${teamId}/players/${id}`)));
    const gone = new Set(ids.filter((_, index) => !playerSnapshots[index].exists));
    const refs = PLAN_DOCS.map((name) => db.doc(`teams/${teamId}/meta/${name}`));
    const snapshots = await transaction.getAll(...refs);
    const removed = [];
    PLAN_DOCS.forEach((name, index) => {
      const map = snapshots[index].data()?.measurementPlan;
      if (!isMap(map)) return;
      const found = entries.filter((entry) => entry.doc === name && gone.has(entry.id) && Object.hasOwn(map, entry.id));
      if (!found.length) return;
      const [first, ...rest] = found.map((entry) => [new FieldPath("measurementPlan", entry.id), FieldValue.delete()]);
      transaction.update(refs[index], ...first, ...rest.flat());
      removed.push(...found);
    });
    return removed;
  });
}

/** `measurement` = Ergebnis von planMeasurementCleanup; beim echten Lauf mit den wirklich entfernten `entries`. */
export function summarize(teamId, orphans, apply, measurement = { entries: [], unexpected: [], blocked: false }) {
  const lines = [];
  const verb = apply ? "Geloescht" : "[Probelauf] Wuerde loeschen";
  if (!orphans.length) lines.push(`teams/${teamId}: keine verwaisten Unterdaten geloeschter Spieler gefunden.`);
  for (const orphan of orphans) {
    const detail = Object.entries(orphan.counts).sort().map(([name, count]) => `${name}: ${count}`).join(", ");
    lines.push(`${verb}: teams/${teamId}/players/${orphan.id} (Spieler existiert nicht mehr) – ${detail}`);
  }
  if (orphans.length) {
    const total = orphans.reduce((sum, orphan) => sum + orphan.paths.length, 0);
    lines.push(`${apply ? "Insgesamt geloescht" : "Insgesamt wuerden geloescht"}: ${total} Dokument(e) von ${orphans.length} Spieler(n).`);
  }

  for (const entry of measurement.entries) {
    lines.push(`${verb}: Messplan-Eintrag von Spieler ${JSON.stringify(entry.id)} in teams/${teamId}/meta/${entry.doc} (Spieler existiert nicht mehr)`);
  }
  for (const note of measurement.unexpected) lines.push(`Achtung, nicht angefasst: teams/${teamId}/${note}`);
  if (measurement.blocked) {
    lines.push(`Achtung: unter teams/${teamId}/players wurde kein einziger Spieler gefunden. Der Messplan bleibt unveraendert (teamId richtig geschrieben?).`);
  } else if (!measurement.entries.length) {
    lines.push(`teams/${teamId}: keine Messplan-Eintraege ohne Spieler ${apply ? "geloescht" : "gefunden"}.`);
  }

  if (!apply && (orphans.length || measurement.entries.length)) lines.push("Nichts veraendert. Zum Loeschen denselben Aufruf mit --apply wiederholen.");
  return lines;
}
