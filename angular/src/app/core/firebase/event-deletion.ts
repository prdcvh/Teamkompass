import type { DocumentReference, Firestore, WriteBatch } from 'firebase/firestore';

/**
 * Termin löschen, ohne dass etwas ohne Termin zurückbleibt (SCRUM-513). Ohne Angular und ohne eigenen Import des SDK, damit
 * der Emulator-Test (`tests/rules/event-deletion.test.mjs`) genau diesen Ablauf mit zwei Trainern nachstellen kann.
 *
 * Ablauf: 1. Der Termin bekommt die Kennung des Löschlaufs (`deleting`). Ab da lehnen die Regeln neue Bewertungen, Notizen,
 * Zu-/Absagen, Szenen, Live-Teams und Spielerangaben ab. 2. Alles, was daran hängt, wird gelöscht – so oft, bis nichts mehr da ist.
 * 3. Der Termin selbst wird gelöscht. Bricht etwas ab, bleibt der Termin sichtbar und das Löschen lässt sich wiederholen.
 */
export type DeletionSdk = Pick<
  typeof import('firebase/firestore'),
  'collection' | 'deleteField' | 'doc' | 'getDocFromServer' | 'getDocsFromServer' | 'limit' | 'query' | 'runTransaction' | 'where' | 'writeBatch'
>;

export interface DeletionContext {
  readonly sdk: DeletionSdk;
  readonly db: Firestore;
  readonly teamId: string;
  /** Kopien für die Spieleransicht (SCRUM-115) mitlöschen – nur, wenn die Regeln sie kennen. */
  readonly withCopies: boolean;
  /** Version der Zusammenfassung je Spieler (SCRUM-201); null = die Regeln kennen sie noch nicht. */
  readonly statsVersion: number | null;
}

/** Feld am Termin: Kennung des laufenden Löschens. Fehlt es oder ist es null, ist der Termin aktiv. */
export const DELETING_FIELD = 'deleting';

/** Fehlercode: Der Termin wurde während des Löschens wieder freigegeben („Termin behalten“) und deshalb nicht gelöscht. */
export const EVENT_KEPT = 'event-kept';

/** Schreibvorgänge je Block (Firestore erlaubt 500). */
const BLOCK_SIZE = 450;
/** So oft wird nachgesehen, ob noch etwas da ist. Mit den Regeln aus SCRUM-513 reichen zwei Durchgänge. */
const MAX_PASSES = 5;
const PARALLEL = 10;

function eventRef({ sdk, db, teamId }: DeletionContext, id: string): DocumentReference {
  return sdk.doc(db, 'teams', teamId, 'events', id);
}

function marker(data: Readonly<Record<string, unknown>> | undefined): string | null {
  const value = data?.[DELETING_FIELD];
  return value === undefined || value === null ? null : String(value);
}

/**
 * Kennzeichnet den Termin (nur mit Verbindung). Läuft schon ein Löschen, wird dessen Kennung übernommen: Zwei Trainer, die
 * gleichzeitig löschen, helfen einander, statt sich zu blockieren. `token: null` = den Termin gibt es nicht (mehr).
 */
async function markDeleting(context: DeletionContext, id: string): Promise<{ readonly token: string | null; readonly own: boolean }> {
  const ref = eventRef(context, id);
  const token = crypto.randomUUID();
  return context.sdk.runTransaction(context.db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) return { token: null, own: false };
    const existing = marker(snapshot.data());
    if (existing !== null) return { token: existing, own: false };
    transaction.update(ref, { [DELETING_FIELD]: token });
    return { token, own: true };
  });
}

/** Gibt den Termin wieder frei, aber nur, wenn noch genau dieser Löschlauf eingetragen ist. */
async function unmark(context: DeletionContext, id: string, token: string): Promise<void> {
  const ref = eventRef(context, id);
  await context.sdk.runTransaction(context.db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.exists() && marker(snapshot.data()) === token) transaction.update(ref, { [DELETING_FIELD]: context.sdk.deleteField() });
  });
}

/** Ein Durchgang: löscht alles, was gerade am Termin hängt. Rückgabe: wie viele Dokumente gefunden wurden. */
async function removeRecords(context: DeletionContext, id: string): Promise<number> {
  const { sdk, db, teamId, withCopies, statsVersion } = context;
  const base = ['teams', teamId, 'events', id] as const;
  // Gelesen wird vom Server, damit ohne Verbindung nichts übersehen wird.
  const read = (name: string) => sdk.getDocsFromServer(sdk.collection(db, ...base, name));
  const [ratings, ...others] = await Promise.all([
    read('ratings'),
    read('privateNotes'),
    // Zu-/Absagen (SCRUM-205): der Grund kann ein Gesundheitsdatum sein und darf nicht verwaist liegen bleiben.
    read('responses'),
    withCopies ? read('ratingValues') : null,
    withCopies ? read('ratingGrades') : null,
    // Teams im Live-Modus (SCRUM-561); ältere Regeln kennen die beiden Sammlungen noch nicht.
    read('liveTeams').catch(ignorePermissionDenied),
    read('liveTeamPlayers').catch(ignorePermissionDenied),
    // Szenen der Taktikdiagnostik (SCRUM-267) zu diesem Termin; ältere Regeln kennen die Sammlung noch nicht.
    sdk.getDocsFromServer(sdk.query(sdk.collection(db, 'teams', teamId, 'tacticScenes'), sdk.where('eventId', '==', id))).catch(ignorePermissionDenied),
  ]);
  type Op = (batch: WriteBatch) => void;
  const remove = (ref: DocumentReference): Op => (batch) => batch.delete(ref);
  const found = others.flatMap((snapshot) => snapshot?.docs ?? []);
  const ops: Op[] = [
    ...ratings.docs.flatMap((entry): Op[] => [
      // Eigene Angaben des Spielers (SCRUM-474) vor der Bewertung: bricht ein Block dazwischen ab, findet der nächste
      // Versuch den Spieler noch.
      ...['selfReports', 'wellness'].map((kind) => remove(sdk.doc(db, 'teams', teamId, 'players', entry.id, kind, id))),
      remove(entry.ref),
      // Der Eintrag in der Zusammenfassung geht direkt nach der Bewertung mit (SCRUM-201).
      ...(statsVersion === null
        ? []
        : [
            (batch: WriteBatch) =>
              void batch.set(
                sdk.doc(db, 'teams', teamId, 'playerStats', entry.id),
                { playerId: entry.id, version: statsVersion, events: { [id]: sdk.deleteField() } },
                { merge: true },
              ),
          ]),
    ]),
    ...found.map((entry) => remove(entry.ref)),
  ];
  // Bewertung und Zusammenfassung eines Spielers (vier Schritte) nie auf zwei Blöcke verteilen: Blockgröße passend abrunden.
  const size = statsVersion === null ? BLOCK_SIZE : BLOCK_SIZE - (BLOCK_SIZE % 4);
  for (let offset = 0; offset < ops.length; offset += size) {
    const batch = sdk.writeBatch(db);
    ops.slice(offset, offset + size).forEach((op) => op(batch));
    await batch.commit();
  }
  return ratings.docs.length + found.length;
}

/** Aufräumen und Termin löschen, nachdem er gekennzeichnet wurde (`token: null` = es gibt ihn schon nicht mehr). */
async function finishDeletion(context: DeletionContext, id: string, token: string | null): Promise<void> {
  const ref = eventRef(context, id);
  for (let pass = 1; ; pass += 1) {
    if (pass > 1 && token !== null) {
      // Inzwischen „Termin behalten“ gewählt: neue Bewertungen nicht mehr anfassen.
      const snapshot = await context.sdk.getDocFromServer(ref);
      if (snapshot.exists() && marker(snapshot.data()) !== token) throw { code: EVENT_KEPT };
    }
    if ((await removeRecords(context, id)) === 0) break;
    if (pass === MAX_PASSES) throw { code: 'aborted' };
  }
  if (token === null) return;
  await context.sdk.runTransaction(context.db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) return;
    if (marker(snapshot.data()) !== token) throw { code: EVENT_KEPT };
    transaction.delete(ref);
  });
}

/** Löscht den Termin mit allem, was daran hängt. Wiederholbar, auch wenn ein früherer Lauf mittendrin abgebrochen ist. */
export async function deleteEventCompletely(context: DeletionContext, id: string): Promise<void> {
  const { token } = await markDeleting(context, id);
  await finishDeletion(context, id, token);
}

/** Hat der Termin Bewertungen/Anwesenheit, interne Notizen oder Szenen der Taktikdiagnostik? Gelesen wird vom Server. */
export async function hasRecords({ sdk, db, teamId }: Pick<DeletionContext, 'sdk' | 'db' | 'teamId'>, id: string): Promise<boolean> {
  for (const name of ['ratings', 'privateNotes']) {
    const snapshot = await sdk.getDocsFromServer(sdk.query(sdk.collection(db, 'teams', teamId, 'events', id, name), sdk.limit(1)));
    if (!snapshot.empty) return true;
  }
  // Szenen (SCRUM-267) hängen über eventId am Termin. Ältere Regeln kennen die Sammlung noch nicht (permission-denied) –
  // dann gibt es dort auch nichts.
  const scenes = await sdk
    .getDocsFromServer(sdk.query(sdk.collection(db, 'teams', teamId, 'tacticScenes'), sdk.where('eventId', '==', id), sdk.limit(1)))
    .catch(ignorePermissionDenied);
  return scenes !== null && !scenes.empty;
}

/** Löscht einen Termin nur, wenn er unbewertet ist. Geprüft wird nach dem Kennzeichnen, also kommt nichts mehr dazu. */
async function deleteIfUnrated(context: DeletionContext, id: string): Promise<boolean> {
  const { token, own } = await markDeleting(context, id);
  try {
    if (await hasRecords(context, id)) {
      // Bewertet, seit nachgesehen wurde: Der Termin bleibt. Ein fremdes Löschen (nicht `own`) läuft unverändert weiter.
      if (own && token !== null) await unmark(context, id, token);
      return false;
    }
  } catch (error) {
    // Nicht prüfbar (z. B. Verbindung weg): nach Möglichkeit wieder freigeben, sonst hilft „Termin behalten“.
    if (own && token !== null) await unmark(context, id, token).catch(() => undefined);
    throw error;
  }
  await finishDeletion(context, id, token);
  return true;
}

/**
 * Löscht die unbewerteten unter diesen Terminen. Rückgabe: die IDs der Termine, die bleiben, weil sie inzwischen bewertet sind.
 * Sagt `current` false (Abmelden, Teamwechsel, SCRUM-523), beginnt keine weitere Gruppe.
 */
export async function deleteUnratedEvents(context: DeletionContext, ids: readonly string[], current: () => boolean = () => true): Promise<string[]> {
  const kept: string[] = [];
  for (let offset = 0; offset < ids.length && current(); offset += PARALLEL) {
    const group = ids.slice(offset, offset + PARALLEL);
    const results = await Promise.allSettled(group.map((id) => deleteIfUnrated(context, id)));
    results.forEach((result, index) => {
      if (result.status === 'fulfilled' && !result.value) kept.push(group[index]);
    });
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
  return kept;
}

/** Abfrage einer Sammlung, die ältere Regeln noch nicht kennen: permission-denied heißt „nichts da“, alles andere wird weitergereicht. */
function ignorePermissionDenied(error: unknown): null {
  if ((error as { code?: unknown } | null)?.code !== 'permission-denied') throw error;
  return null;
}
