import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { FirebaseConnection } from './firebase-connection';
import type { RawDoc, SnapshotMeta } from './types';

/**
 * Selbsteinschätzung eines Spielers (SCRUM-406) unter `teams/{teamId}/players/{playerId}/selfAssessments/{criterionId}`.
 * Antworten werden einmalig gelesen statt abonniert (höchstens 4 Dokumente je Aufruf) und immer vom Server: Nach einem Widerruf
 * oder auf einem gemeinsam genutzten Gerät darf nichts aus dem Zwischenspeicher erscheinen. Das Abo in
 * {@link watchAnySelfAssessment} dient nur der Frage „ist noch etwas gespeichert?“.
 */
@Injectable({ providedIn: 'root' })
export class SelfAssessmentsApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);

  async readSelfAssessments(playerId: string): Promise<RawDoc[]> {
    const { db } = await this.connection.get();
    const { collection, getDocsFromServer } = await import('firebase/firestore');
    const snapshot = await getDocsFromServer(collection(db, 'teams', this.team.id(), 'players', playerId, 'selfAssessments'));
    return snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() }));
  }

  /** Echtzeit-Abo auf höchstens ein Dokument: „ist noch etwas gespeichert?“ nach einem Widerruf (SCRUM-586). Nur Trainer. */
  async watchAnySelfAssessment(playerId: string, onData: (docs: RawDoc[], meta: SnapshotMeta) => void, onError: (error: unknown) => void): Promise<() => void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-520)
    const { db } = await this.connection.get();
    const { collection, limit, onSnapshot, query } = await import('firebase/firestore');
    return onSnapshot(
      query(collection(db, 'teams', teamId, 'players', playerId, 'selfAssessments'), limit(1)),
      { includeMetadataChanges: true },
      (snapshot) => onData(snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })), { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /** Schreibt (Daten, mit Server-Zeitpunkt) bzw. löscht (`null`) die genannten Antworten in einem Schreibvorgang. */
  async writeSelfAssessments(playerId: string, changes: ReadonlyMap<string, Readonly<Record<string, unknown>> | null>): Promise<void> {
    if (changes.size === 0) return;
    const { db } = await this.connection.get();
    const { doc, serverTimestamp, writeBatch } = await import('firebase/firestore');
    const batch = writeBatch(db);
    for (const [id, data] of changes) {
      const ref = doc(db, 'teams', this.team.id(), 'players', playerId, 'selfAssessments', id);
      if (data) batch.set(ref, { ...data, updatedAt: serverTimestamp() });
      else batch.delete(ref);
    }
    await batch.commit();
  }
}
