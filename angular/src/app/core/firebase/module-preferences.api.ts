import { Injectable, inject } from '@angular/core';
import { FirebaseConnection } from './firebase-connection';
import type { SnapshotMeta } from './types';

/**
 * Persönliche Modulauswahl eines Trainers (`teams/{teamId}/modulePreferences/{uid}`, SCRUM-479), nur das Feld `hidden`.
 * Lesen und schreiben darf nur der Trainer selbst (firestore.rules). Team und Konto gibt der Aufrufer vor: so landet
 * eine Änderung auch bei einem Teamwechsel während des Speicherns im richtigen Team.
 */
@Injectable({ providedIn: 'root' })
export class ModulePreferencesApi {
  private readonly connection = inject(FirebaseConnection);

  async watchModules(
    teamId: string,
    uid: string,
    onData: (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { doc, onSnapshot } = await import('firebase/firestore');
    return onSnapshot(
      doc(db, 'teams', teamId, 'modulePreferences', uid),
      { includeMetadataChanges: true },
      (snapshot) =>
        onData(snapshot.exists() ? snapshot.data() : null, { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  async saveModules(teamId: string, uid: string, hidden: readonly string[]): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, 'teams', teamId, 'modulePreferences', uid), { hidden: [...hidden] });
  }
}
