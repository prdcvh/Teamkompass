import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { FirebaseConnection } from './firebase-connection';
import type { RawDoc, SnapshotMeta } from './types';

/** Angaben eines Spielers nach einem Termin (SCRUM-138): Anstrengung bzw. Befinden, Dokument-ID = Event-ID. */
export type SelfReportKind = 'selfReports' | 'wellness';

/**
 * Lesen und Schreiben der Spielerangaben unter `teams/{teamId}/players/{playerId}/{selfReports|wellness}`.
 * Schreiben dürfen nur der Spieler selbst und seine Eltern (Regeln), auch beim Einspielen einer Sicherung nicht der
 * Trainer (SCRUM-417). Lesen: Trainer, Medizin und der eigene Spieler.
 */
@Injectable({ providedIn: 'root' })
export class SelfReportsApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);

  /** Echtzeit-Abo; mit `since` nur Angaben zu Terminen ab diesem Tag (Übersichten des Trainers). */
  async watchSelfReports(
    playerId: string,
    kind: SelfReportKind,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
    since?: string,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { collection, onSnapshot, query, where } = await import('firebase/firestore');
    const records = collection(db, 'teams', this.team.id(), 'players', playerId, kind);
    return onSnapshot(
      since ? query(records, where('date', '>=', since)) : records,
      { includeMetadataChanges: true },
      (snapshot) =>
        onData(
          snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })),
          { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites },
        ),
      onError,
    );
  }

  /** Höchstens eine Angabe, ohne Zeitfenster: ist noch etwas gespeichert? (SCRUM-509, nur Trainer) */
  async watchAnySelfReport(
    playerId: string,
    kind: SelfReportKind,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-520)
    const { db } = await this.connection.get();
    const { collection, limit, onSnapshot, query } = await import('firebase/firestore');
    return onSnapshot(
      query(collection(db, 'teams', teamId, 'players', playerId, kind), limit(1)),
      { includeMetadataChanges: true },
      (snapshot) => onData(snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })), { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /** Einmaliges Lesen aller Angaben eines Spielers (Datenexport, SCRUM-280); nur Trainer dürfen alle lesen. */
  async readSelfReports(playerId: string, kind: SelfReportKind): Promise<RawDoc[]> {
    const { db } = await this.connection.get();
    const { collection, getDocs } = await import('firebase/firestore');
    const snapshot = await getDocs(collection(db, 'teams', this.team.id(), 'players', playerId, kind));
    return snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() }));
  }

  /** Schreibt die Angabe vollständig, mit Server-Zeitpunkt (die Regeln prüfen Frist und Teilnahme). */
  async saveSelfReport(playerId: string, kind: SelfReportKind, eventId: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, serverTimestamp, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, 'teams', this.team.id(), 'players', playerId, kind, eventId), { ...data, updatedAt: serverTimestamp() });
  }

  /** Löscht eine Angabe (nur Trainer, Regeln): z. B. das Befinden eines Spielers nach Widerruf der Einwilligung (SCRUM-281). */
  async deleteSelfReport(playerId: string, kind: SelfReportKind, eventId: string): Promise<void> {
    const { db } = await this.connection.get();
    const { deleteDoc, doc } = await import('firebase/firestore');
    await deleteDoc(doc(db, 'teams', this.team.id(), 'players', playerId, kind, eventId));
  }
}
