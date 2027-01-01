const CHANNEL = 'teamkompass-device-data';
/** Der Sender hört den Kanal auch selbst (eigenes Kanal-Objekt); seine eigene Meldung überhört er. */
const TAB = crypto.randomUUID();

/** Sagt allen anderen offenen Tabs der App, dass die Gerätedaten gelöscht wurden (SCRUM-573). */
export function announceCleared(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(TAB);
  channel.close();
}

/**
 * Wird der lokale Speicher in einem Tab gelöscht, beendet Firestore sich auch in allen anderen: Sie zeigen dann einen alten
 * Stand und können nichts mehr speichern. Deshalb laden sie neu. Gibt die Funktion zum Beenden zurück.
 */
export function onClearedElsewhere(action: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event) => {
    if (event.data !== TAB) action();
  };
  return () => channel.close();
}
