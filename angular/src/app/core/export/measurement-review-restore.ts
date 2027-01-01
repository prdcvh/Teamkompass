/** Bestätigungen markierter Messungen („Messung stimmt“, SCRUM-387) beim Einspielen einer Sicherung (SCRUM-493). */
import type { PlayerRecordsApi } from '../firebase/player-records.api';
import { SERVER_TIME } from '../ratings/player-view';
import { reviewFromDoc } from '../records/measurement';
import type { Backup } from './backup-import';

type Doc = Record<string, unknown>;

/** Gespeicherte Bestätigungen („Messung stimmt“) als Rohwerte: Spieler → Messung → Feld `review`. */
export type StoredReviews = ReadonlyMap<string, ReadonlyMap<string, unknown>>;

/** Liest die gespeicherten Bestätigungen der Spieler, zu denen die Datei welche enthält. */
export async function readStoredReviews(api: Pick<PlayerRecordsApi, 'readPlayerRecords'>, backup: Backup): Promise<StoredReviews> {
  const playerIds = Object.keys(backup.measurements).filter((playerId) => backup.measurements[playerId].some((item) => item['review']));
  return new Map(
    await Promise.all(
      playerIds.map(async (playerId) => {
        const docs = await api.readPlayerRecords(playerId, 'measurements');
        return [playerId, new Map(docs.filter((entry) => entry.data['review']).map((entry) => [entry.id, entry.data['review']] as const))] as const;
      }),
    ),
  );
}

/**
 * Bestätigung einer Messung, wie die Regeln sie annehmen (SCRUM-493): Steht dieselbe schon in der Datenbank, bleibt sie
 * unverändert (samt Konto und Server-Zeitpunkt). Sonst wird sie mit dem Konto des Schreibenden und Server-Zeit
 * eingetragen; Name und ursprünglicher Zeitpunkt aus der Datei bleiben erhalten und machen sie als wiederhergestellt kenntlich.
 */
export function restoredMeasurement(item: Doc, stored: unknown, uid: string | null): Doc {
  const review = reviewFromDoc(item['review']);
  if (!review || !uid) return item;
  const current = reviewFromDoc(stored);
  if (current && current.at === review.at && current.by === review.by && current.reason === review.reason) return { ...item, review: stored };
  return { ...item, review: { at: SERVER_TIME, originalAt: review.at, by: review.by, byUid: uid, ...(review.reason ? { reason: review.reason } : {}) } };
}
