/**
 * Gespeicherter Zeitpunkt als ISO-Text. Ältere Einträge tragen Text vom Gerät (bleibt, wie er ist), neue einen
 * Server-Zeitstempel (SCRUM-397, SCRUM-493); `{ seconds }` steht in Sicherungen älterer App-Versionen. Alles andere –
 * auch „vom Server noch nicht vergeben“ (null) – ist leer.
 */
export function timeText(value: unknown): string {
  if (typeof value === 'string') return value;
  const stamp = value as { toDate?: () => Date; seconds?: unknown } | null | undefined;
  if (typeof stamp?.toDate === 'function') return stamp.toDate().toISOString();
  return typeof stamp?.seconds === 'number' ? new Date(stamp.seconds * 1000).toISOString() : '';
}

/** „(aus einer Sicherung)“ hinter dem Namen wiederhergestellter Einträge: Name und Zeitpunkt stammen aus der Datei. */
export function restoredNote(entry: { readonly restored?: boolean }): string {
  return entry.restored ? ' (aus einer Sicherung)' : '';
}
