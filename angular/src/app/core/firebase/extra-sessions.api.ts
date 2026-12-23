import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { FirebaseConnection } from './firebase-connection';
import type { RawDoc, SnapshotMeta } from './types';

/** Felder, die beim Korrigieren geändert werden dürfen (Autor, Anlagezeitpunkt und Ursprung bleiben, Regeln). */
export type ExtraSessionChanges = Readonly<Partial<Record<'date' | 'kind' | 'minutes' | 'exertion' | 'setting', unknown>>>;

/** Was der Spieler im anderen Team selbst lesen darf (Termine, Werte-Kopie der Bewertung, eigene Anstrengung). */
export interface OtherTeamDocs {
  readonly events: readonly RawDoc[];
  /** Event-ID → Werte-Kopie `ratingValues/{playerId}` (fehlt = noch nicht bewertet oder nicht lesbar). */
  readonly values: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
  /** Event-ID → eigene Angabe `selfReports/{eventId}`. */
  readonly selfReports: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
}

/**
 * Zusätzliche Einheiten außerhalb dieses Teams (SCRUM-274) unter `teams/{teamId}/players/{playerId}/extraSessions`.
 * Lesen: Trainer und der eigene Spieler bzw. die Eltern (nicht bei widerrufener Einwilligung). Schreiben: Trainer und
 * Spieler/Eltern; Zeitpunkte setzt der Server. Siehe firestore.rules und core/analysis/extra-sessions.ts.
 */
@Injectable({ providedIn: 'root' })
export class ExtraSessionsApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);

  /** Echtzeit-Abo; mit `since` nur Einheiten ab diesem Tag (Teamübersicht). */
  async watchExtraSessions(
    playerId: string,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
    since?: string,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { collection, onSnapshot, query, where } = await import('firebase/firestore');
    const records = collection(db, 'teams', this.team.id(), 'players', playerId, 'extraSessions');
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

  /** Höchstens eine Einheit, ohne Zeitfenster: ist noch etwas gespeichert? (SCRUM-509, nur Trainer) */
  async watchAnyExtraSession(playerId: string, onData: (docs: RawDoc[], meta: SnapshotMeta) => void, onError: (error: unknown) => void): Promise<() => void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-520)
    const { db } = await this.connection.get();
    const { collection, limit, onSnapshot, query } = await import('firebase/firestore');
    return onSnapshot(
      query(collection(db, 'teams', teamId, 'players', playerId, 'extraSessions'), limit(1)),
      { includeMetadataChanges: true },
      (snapshot) => onData(snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })), { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /**
   * Legt eine Einheit an. `id` nur für eine übernommene Einheit (`{teamId}__{eventId}`, eine je Ursprung); sonst
   * vergibt Firestore die ID. Gibt die ID zurück.
   */
  async createExtraSession(playerId: string, id: string | null, data: Readonly<Record<string, unknown>>): Promise<string> {
    const { db } = await this.connection.get();
    const { collection, doc, serverTimestamp, setDoc } = await import('firebase/firestore');
    const records = collection(db, 'teams', this.team.id(), 'players', playerId, 'extraSessions');
    const ref = id ? doc(records, id) : doc(records);
    await setDoc(ref, { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    return ref.id;
  }

  /** Einmaliges Lesen aller Einheiten eines Spielers (Datensicherung; nur Trainer dürfen alle lesen). */
  async readExtraSessions(playerId: string): Promise<RawDoc[]> {
    const { db } = await this.connection.get();
    const { collection, getDocs } = await import('firebase/firestore');
    const snapshot = await getDocs(collection(db, 'teams', this.team.id(), 'players', playerId, 'extraSessions'));
    return snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() }));
  }

  /** Korrigiert eine Einheit (nur die erlaubten Felder, mit Server-Zeitpunkt). */
  async updateExtraSession(playerId: string, id: string, changes: ExtraSessionChanges): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, serverTimestamp, updateDoc } = await import('firebase/firestore');
    await updateDoc(doc(db, 'teams', this.team.id(), 'players', playerId, 'extraSessions', id), { ...changes, updatedAt: serverTimestamp() });
  }

  async deleteExtraSession(playerId: string, id: string): Promise<void> {
    const { db } = await this.connection.get();
    const { deleteDoc, doc } = await import('firebase/firestore');
    await deleteDoc(doc(db, 'teams', this.team.id(), 'players', playerId, 'extraSessions', id));
  }

  /**
   * Eigene Termine im anderen Team `teamId` ab `since` (nur für Spieler/Eltern, die dort selbst Zugang haben – die
   * Regeln dort entscheiden). Werte-Kopien und eigene Angaben je Termin; was nicht lesbar ist, fehlt still.
   */
  async readOtherTeam(teamId: string, playerId: string, since: string): Promise<OtherTeamDocs> {
    const { db } = await this.connection.get();
    const { collection, doc, getDoc, getDocs, query, where } = await import('firebase/firestore');
    const [events, reports] = await Promise.all([
      getDocs(query(collection(db, 'teams', teamId, 'events'), where('date', '>=', since))),
      getDocs(query(collection(db, 'teams', teamId, 'players', playerId, 'selfReports'), where('date', '>=', since))).catch(() => null),
    ]);
    const values = new Map<string, Readonly<Record<string, unknown>>>();
    await Promise.all(
      events.docs.map(async (event) => {
        const value = await getDoc(doc(db, 'teams', teamId, 'events', event.id, 'ratingValues', playerId)).catch(() => null);
        if (value?.exists()) values.set(event.id, value.data());
      }),
    );
    return {
      events: events.docs.map((entry) => ({ id: entry.id, data: entry.data() })),
      values,
      selfReports: new Map((reports?.docs ?? []).map((entry) => [entry.id, entry.data()])),
    };
  }
}
