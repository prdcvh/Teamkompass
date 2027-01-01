/**
 * Bewertungen vieler Termine in Blöcke teilen (SCRUM-513). Die Regeln schauen bei jeder Bewertung, Kopie und Notiz nach, ob es
 * den Termin gibt; je Schreibvorgang sind höchstens 20 solcher Zugriffe erlaubt (jeder Termin zählt einmal, dazu der eigene
 * Zugang). Deshalb stehen in einem Block höchstens {@link MAX_EVENTS_PER_BLOCK} verschiedene Termine.
 */
export const MAX_EVENTS_PER_BLOCK = 8;

/** `eventOf` nennt den Termin eines Schreibvorgangs; null = gehört zu keinem Termin. Die Reihenfolge bleibt erhalten. */
export function eventBlocks<T>(items: readonly T[], eventOf: (item: T) => string | null, maxItems: number): T[][] {
  const blocks: T[][] = [];
  let events = new Set<string>();
  for (const item of items) {
    const event = eventOf(item);
    const block = blocks.at(-1);
    if (!block || block.length >= maxItems || (event !== null && !events.has(event) && events.size >= MAX_EVENTS_PER_BLOCK)) {
      blocks.push([item]);
      events = new Set();
    } else block.push(item);
    if (event !== null) events.add(event);
  }
  return blocks;
}

/**
 * Wozu die Regeln bei diesem Dokument (Pfad unterhalb des Teams) nachschlagen: Bewertungen und Notizen beim Termin;
 * Abwesenheiten, Messwerte und Reife-Angaben beim Spielerdokument (Einwilligung, SCRUM-578). null = kein Nachschlagen.
 * Termine und Spieler zählen gemeinsam zur Grenze {@link MAX_EVENTS_PER_BLOCK}; ein Spieler kostet dabei bis zu zwei Zugriffe.
 */
export function ruleReadKey(path: readonly string[]): string | null {
  if (path[0] === 'events') return `events/${path[1]}`;
  return path[0] === 'players' && ['absences', 'measurements', 'maturity'].includes(path[2]) ? `players/${path[1]}` : null;
}
