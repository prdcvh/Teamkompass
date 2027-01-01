import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { FirebaseConnection } from './firebase-connection';
import type { RawDoc, SnapshotMeta } from './types';

/** Unterkollektionen eines Spielers, die das Profil verwaltet. */
/** `behaviorObservations`: Trainerbeobachtungen mit Verhaltensankern (SCRUM-268), nur Trainer. */
export type PlayerRecordKind = 'developmentPlans' | 'absences' | 'measurements' | 'growthReviews' | 'behaviorObservations' | 'competenceObservations';

/** Neue Markierung einer Messung nach einer Neuberechnung (SCRUM-306). */
export interface MeasurementFlagUpdate {
  readonly id: string;
  readonly quality: 'verified' | 'flagged';
  readonly flags: readonly string[];
  /** Bestätigung entfernen, weil ein neuer Prüfgrund dazugekommen ist. */
  readonly dropReview: boolean;
}

/** Unterdaten eines Spielers: Förderpläne (mit Selbstreflexion), Abwesenheiten und Messwerte. */
@Injectable({ providedIn: 'root' })
export class PlayerRecordsApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);

  /**
   * Echtzeit-Abo auf eine Unterkollektion eines Spielers (Förderpläne, Abwesenheiten, Messwerte). Lesen dürfen
   * Trainer, der Spieler selbst (und seine Eltern); Abwesenheiten und Messwerte zusätzlich die medizinische Rolle.
   */
  async watchPlayerRecords(
    playerId: string,
    name: PlayerRecordKind,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
    options: { readonly ownOnly?: boolean } = {},
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { collection, onSnapshot, query, where } = await import('firebase/firestore');
    const records = collection(db, 'teams', this.team.id(), 'players', playerId, name);
    // Spieler und Eltern: die Regeln prüfen das Feld `playerId` der Dokumente, deshalb muss die Abfrage exakt danach filtern.
    return onSnapshot(
      options.ownOnly ? query(records, where('playerId', '==', playerId)) : records,
      { includeMetadataChanges: true },
      (snapshot) =>
        onData(
          snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })),
          { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites },
        ),
      onError,
    );
  }

  /**
   * Echtzeit-Abo auf die Abwesenheiten eines Spielers, die für Übersichten (Kader, Aufstellung, Start) zählen: alles,
   * was am Stichtag `since` oder später endet, plus Einträge ohne Ende (`to` leer). Ältere Einträge ändern weder den
   * heutigen Status noch die Belastungsampel (SCRUM-200); die volle Historie lädt erst das Profil. Nur Trainer
   * (Abfrage ohne `playerId`-Filter wie in {@link watchPlayerRecords}).
   */
  async watchRecentAbsences(
    playerId: string,
    since: string,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { collection, onSnapshot, or, query, where } = await import('firebase/firestore');
    const records = collection(db, 'teams', this.team.id(), 'players', playerId, 'absences');
    return onSnapshot(
      query(records, or(where('to', '>=', since), where('to', '==', ''))),
      { includeMetadataChanges: true },
      (snapshot) => onData(snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })), { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /** Echtzeit-Abo auf die Messwerte ab dem Stichtag `since` (die Belastungsampel braucht nur ein begrenztes Fenster). */
  async watchRecentMeasurements(
    playerId: string,
    since: string,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { collection, onSnapshot, query, where } = await import('firebase/firestore');
    const records = collection(db, 'teams', this.team.id(), 'players', playerId, 'measurements');
    return onSnapshot(
      query(records, where('date', '>=', since)),
      { includeMetadataChanges: true },
      (snapshot) => onData(snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })), { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /**
   * Echtzeit-Abo auf höchstens ein Dokument, ohne Zeitfenster: reicht für „ist noch etwas gespeichert?“ nach einem
   * Widerruf (SCRUM-509). Nur Trainer (Abfrage ohne `playerId`-Filter).
   */
  async watchAnyRecord(
    playerId: string,
    name: PlayerRecordKind,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-520)
    const { db } = await this.connection.get();
    const { collection, limit, onSnapshot, query } = await import('firebase/firestore');
    return onSnapshot(
      query(collection(db, 'teams', teamId, 'players', playerId, name), limit(1)),
      { includeMetadataChanges: true },
      (snapshot) => onData(snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })), { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /** Einmaliges Lesen einer Unterkollektion eines Spielers (Förderpläne, Abwesenheiten, Messwerte). */
  async readPlayerRecords(playerId: string, name: PlayerRecordKind): Promise<RawDoc[]> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-520)
    const { db } = await this.connection.get();
    const { collection, getDocs } = await import('firebase/firestore');
    const snapshot = await getDocs(collection(db, 'teams', teamId, 'players', playerId, name));
    return snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() }));
  }

  /** Schreibt einen Eintrag vollständig (wie die bisherige App, mit `playerId` für Abfragen und Regeln). */
  async savePlayerRecord(playerId: string, name: PlayerRecordKind, id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, 'teams', this.team.id(), 'players', playerId, name, id), { ...data, playerId });
  }

  /** Wachstums-Prüfung anlegen; `createdAt` ist die Server-Zeit, die Regeln lassen nichts anderes zu (SCRUM-397). */
  async saveGrowthReview(playerId: string, id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, serverTimestamp, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, 'teams', this.team.id(), 'players', playerId, 'growthReviews', id), { ...data, playerId, createdAt: serverTimestamp() });
  }

  /**
   * Bestätigung einer markierten Messung setzen (`review`) oder zurücknehmen (`null`) – ändert nur dieses eine Feld
   * (SCRUM-387); so erlauben es die Regeln auch der Medizin.
   */
  async saveMeasurementReview(playerId: string, id: string, review: Readonly<Record<string, unknown>> | null): Promise<void> {
    const { db } = await this.connection.get();
    const { deleteField, doc, updateDoc } = await import('firebase/firestore');
    await updateDoc(doc(db, 'teams', this.team.id(), 'players', playerId, 'measurements', id), { review: review ?? deleteField() });
  }

  /**
   * Neu berechnete Markierungen anderer Messungen speichern (SCRUM-306): nur `quality`, `flags` und – wenn die
   * Bestätigung nicht mehr passt – `review` entfernen; Messwerte und übrige Felder bleiben unberührt. Alles in einem
   * Schreibvorgang, damit nie nur ein Teil der Messungen neu markiert ist.
   */
  async saveMeasurementFlags(playerId: string, updates: readonly MeasurementFlagUpdate[]): Promise<void> {
    if (updates.length === 0) return;
    const { db } = await this.connection.get();
    const { deleteField, doc, writeBatch } = await import('firebase/firestore');
    const batch = writeBatch(db);
    for (const update of updates) {
      batch.update(doc(db, 'teams', this.team.id(), 'players', playerId, 'measurements', update.id), {
        quality: update.quality,
        flags: update.flags.length ? [...update.flags] : deleteField(),
        ...(update.dropReview ? { review: deleteField() } : {}),
      });
    }
    await batch.commit();
  }

  async deletePlayerRecord(playerId: string, name: PlayerRecordKind, id: string): Promise<void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const { deleteDoc, doc } = await import('firebase/firestore');
    await deleteDoc(doc(db, 'teams', teamId, 'players', playerId, name, id));
  }

  /** Viele Einträge einer Unterkollektion auf einmal löschen, in Blöcken (Limit 500 je Schreibvorgang). */
  async deletePlayerRecords(playerId: string, name: PlayerRecordKind, ids: readonly string[]): Promise<void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const { doc, writeBatch } = await import('firebase/firestore');
    for (let offset = 0; offset < ids.length; offset += 450) {
      const batch = writeBatch(db);
      for (const id of ids.slice(offset, offset + 450)) batch.delete(doc(db, 'teams', teamId, 'players', playerId, name, id));
      await batch.commit();
    }
  }

  /** Selbstreflexion: ändert nur diese beiden Felder des Förderplans (so erlauben es die Regeln dem Spieler). */
  async saveSelfReflection(playerId: string, planId: string, text: string, at: string): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, setDoc } = await import('firebase/firestore');
    await setDoc(
      doc(db, 'teams', this.team.id(), 'players', playerId, 'developmentPlans', planId),
      { selfReflection: text, selfReflectionAt: at },
      { merge: true },
    );
  }
}
