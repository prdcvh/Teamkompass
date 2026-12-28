import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { FirebaseConnection } from './firebase-connection';
import type { SharedAudience } from '../knowledge/knowledge';
import type { RawDoc, SnapshotMeta } from './types';

/**
 * Wissen (SCRUM-106): Einträge „nur für Trainer“ liegen als Map unter `knowledge.{id}` im Dokument `meta/settings`
 * (nur Trainer). Geschrieben wird per merge, andere Einstellungen bleiben unberührt. Freigegebene Einträge (SCRUM-366)
 * liegen einzeln unter `sharedKnowledge/{id}`; Freigeben, Zurücknehmen und Löschen ändern beide Stellen in einem
 * Schreibvorgang (lehnen die Regeln ab, bleibt alles, wie es war).
 */
@Injectable({ providedIn: 'root' })
export class KnowledgeApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);

  async watchKnowledge(
    onData: (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { doc, onSnapshot } = await import('firebase/firestore');
    return onSnapshot(
      doc(db, 'teams', this.team.id(), 'meta', 'settings'),
      { includeMetadataChanges: true },
      (snapshot) =>
        onData(snapshot.exists() ? snapshot.data() : null, { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /** Legt den Eintrag an oder ersetzt ihn; andere Einträge und Einstellungen bleiben unberührt. */
  async saveEntry(id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, 'teams', this.team.id(), 'meta', 'settings'), { knowledge: { [id]: data } }, { merge: true });
  }

  async deleteEntry(id: string): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, setDoc, deleteField } = await import('firebase/firestore');
    await setDoc(doc(db, 'teams', this.team.id(), 'meta', 'settings'), { knowledge: { [id]: deleteField() } }, { merge: true });
  }

  /**
   * Freigegebene Einträge. `audiences` null = alle (Trainer); sonst nur diese Zielgruppen – die Abfrage muss zur Regel
   * passen, sonst lehnt Firestore die ganze Liste ab.
   */
  async watchShared(
    audiences: readonly SharedAudience[] | null,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { collection, onSnapshot, query, where } = await import('firebase/firestore');
    const all = collection(db, 'teams', this.team.id(), 'sharedKnowledge');
    const source = audiences === null ? all : query(all, audiences.length === 1 ? where('audience', '==', audiences[0]) : where('audience', 'in', [...audiences]));
    return onSnapshot(
      source,
      { includeMetadataChanges: true },
      (snapshot) =>
        onData(
          snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })),
          { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites },
        ),
      onError,
    );
  }

  /** Legt den freigegebenen Eintrag an oder ersetzt ihn und nimmt ihn aus dem Trainer-Dokument. */
  async release(id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, writeBatch, deleteField } = await import('firebase/firestore');
    const batch = writeBatch(db);
    batch.set(doc(db, 'teams', this.team.id(), 'sharedKnowledge', id), data);
    batch.set(doc(db, 'teams', this.team.id(), 'meta', 'settings'), { knowledge: { [id]: deleteField() } }, { merge: true });
    await batch.commit();
  }

  /** Freigabe zurücknehmen: Eintrag zurück ins Trainer-Dokument, freigegebenes Dokument löschen. */
  async withdraw(id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, writeBatch } = await import('firebase/firestore');
    const batch = writeBatch(db);
    batch.set(doc(db, 'teams', this.team.id(), 'meta', 'settings'), { knowledge: { [id]: data } }, { merge: true });
    batch.delete(doc(db, 'teams', this.team.id(), 'sharedKnowledge', id));
    await batch.commit();
  }

  /** Löscht einen freigegebenen Eintrag (samt eines etwaigen Rests im Trainer-Dokument). */
  async deleteShared(id: string): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, writeBatch, deleteField } = await import('firebase/firestore');
    const batch = writeBatch(db);
    batch.delete(doc(db, 'teams', this.team.id(), 'sharedKnowledge', id));
    batch.set(doc(db, 'teams', this.team.id(), 'meta', 'settings'), { knowledge: { [id]: deleteField() } }, { merge: true });
    await batch.commit();
  }
}
