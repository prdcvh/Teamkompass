import { Injectable, inject } from '@angular/core';
import type { GrowthSpurtChoice } from '../records/growth-spurt';
import { MATURITY_PARENT_FIELDS } from '../records/maturity';
import { CurrentTeam } from '../team/current-team.service';
import { FirebaseConnection } from './firebase-connection';
import type { SnapshotMeta } from './types';

/** Dokument-ID der Angaben für den Reife-Kompass unter `players/{id}/maturity`. */
export const MATURITY_DOC_ID = 'parents';

/**
 * Angaben für den Reife-Kompass (SCRUM-190): `teams/{team}/players/{id}/maturity/parents` mit Geschlecht für die
 * Berechnung, Einverständnis der Eltern und Größe von Mutter und Vater, dazu die von Hand eingeordnete Wachstumsspitze
 * (`growthSpurt`, SCRUM-388). Lesen: nur Trainer und Medizin (Medizin nicht bei widerrufener Einwilligung); Spieler,
 * Eltern und Scouts nicht. Schreiben: Angaben nur Trainer, Wachstumsspitze Trainer und Medizin (firestore.rules).
 */
@Injectable({ providedIn: 'root' })
export class MaturityApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);

  async watchMaturity(
    playerId: string,
    onData: (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { doc, onSnapshot } = await import('firebase/firestore');
    return onSnapshot(
      doc(db, 'teams', this.team.id(), 'players', playerId, 'maturity', MATURITY_DOC_ID),
      { includeMetadataChanges: true },
      // `estimate`: der eigene, noch nicht bestätigte Eintrag zeigt schon ein Datum.
      (snapshot) => onData(snapshot.exists() ? snapshot.data({ serverTimestamps: 'estimate' }) : null, { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /** Einmaliges Lesen der Angaben eines Spielers (Bio-Banding, SCRUM-191); null = noch nichts erfasst. */
  async readMaturity(playerId: string): Promise<Readonly<Record<string, unknown>> | null> {
    const { db } = await this.connection.get();
    const { doc, getDoc } = await import('firebase/firestore');
    const snapshot = await getDoc(doc(db, 'teams', this.team.id(), 'players', playerId, 'maturity', MATURITY_DOC_ID));
    return snapshot.exists() ? snapshot.data() : null;
  }

  /** Schreibt alle Angaben für die Berechnung (fehlende werden entfernt); die Wachstumsspitze bleibt stehen. */
  async saveMaturity(playerId: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    const { db } = await this.connection.get();
    const { deleteField, doc, setDoc } = await import('firebase/firestore');
    const fields = Object.fromEntries(MATURITY_PARENT_FIELDS.map((field) => [field, field in data ? data[field] : deleteField()]));
    await setDoc(doc(db, 'teams', this.team.id(), 'players', playerId, 'maturity', MATURITY_DOC_ID), fields, { mergeFields: [...MATURITY_PARENT_FIELDS] });
  }

  /**
   * Schreibt nur die Einordnung zur Wachstumsspitze (SCRUM-388); null entfernt sie. Den Zeitpunkt setzt der Server, die
   * übrigen Angaben bleiben unverändert.
   */
  async saveGrowthSpurt(playerId: string, entry: (GrowthSpurtChoice & { readonly by: string; readonly byUid: string }) | null): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, serverTimestamp, setDoc } = await import('firebase/firestore');
    const data = { playerId, growthSpurt: entry ? { ...entry, at: serverTimestamp() } : null };
    await setDoc(doc(db, 'teams', this.team.id(), 'players', playerId, 'maturity', MATURITY_DOC_ID), data, { mergeFields: ['playerId', 'growthSpurt'] });
  }

  /** Löscht das Dokument (Trainer; Aufgabe „Gesundheitsdaten prüfen und löschen“, SCRUM-252). */
  async deleteMaturity(playerId: string): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, deleteDoc } = await import('firebase/firestore');
    await deleteDoc(doc(db, 'teams', this.team.id(), 'players', playerId, 'maturity', MATURITY_DOC_ID));
  }
}
