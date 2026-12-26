import { Injectable, inject } from '@angular/core';
import type { LiveTeamChange, LiveTeamDraft } from '../live/live-teams';
import { CurrentTeam } from '../team/current-team.service';
import { FirebaseConnection } from './firebase-connection';
import type { RawDoc, SnapshotMeta } from './types';

/** Sammlungen unter `events/{eventId}`: die Teams und je Spieler seine Zuordnung. */
export type LiveTeamsCollection = 'liveTeams' | 'liveTeamPlayers';

/**
 * Teams im Live-Modus (SCRUM-561) unter `teams/{teamId}/events/{eventId}`; nur Trainer lesen und schreiben.
 * `liveTeams/{id}`: name, color, order · `liveTeamPlayers/{playerId}`: playerId, team (Kennung; keine Spielernamen).
 * Ohne Netz merkt sich Firestore die Änderungen im Gerätespeicher und sendet sie später.
 */
@Injectable({ providedIn: 'root' })
export class LiveTeamsApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);

  async watch(
    name: LiveTeamsCollection,
    eventId: string,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const { collection, onSnapshot } = await import('firebase/firestore');
    return onSnapshot(
      collection(db, 'teams', teamId, 'events', eventId, name),
      { includeMetadataChanges: true },
      (snapshot) =>
        onData(
          snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })),
          { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites },
        ),
      onError,
    );
  }

  /** Team und Spieler in einem Schreibvorgang. Ein vorhandenes Team wird nur geändert, nie nach dem Löschen neu angelegt. */
  async save(eventId: string, change: LiveTeamChange): Promise<void> {
    const teamId = this.team.id();
    const { db } = await this.connection.get();
    const { doc, writeBatch } = await import('firebase/firestore');
    const base = ['teams', teamId, 'events', eventId] as const;
    const batch = writeBatch(db);
    const team = doc(db, ...base, 'liveTeams', change.id);
    if (change.create) batch.set(team, { ...change.create });
    else if (change.update) batch.update(team, { ...change.update });
    for (const playerId of change.assign) batch.set(doc(db, ...base, 'liveTeamPlayers', playerId), { playerId, team: change.id });
    for (const playerId of change.release) batch.delete(doc(db, ...base, 'liveTeamPlayers', playerId));
    await batch.commit();
  }

  /**
   * Ausgeloste Teams (SCRUM-563): alte Teams löschen, neue anlegen und Spieler zuordnen in EINEM Schreibvorgang, damit nie ein
   * halber Stand entsteht. Alte Zuordnungen Abwesender dürfen bleiben (wie beim Löschen), Punkte sind nie betroffen.
   */
  async replaceTeams(eventId: string, removeIds: readonly string[], drafts: readonly LiveTeamDraft[]): Promise<void> {
    const teamId = this.team.id();
    const { db } = await this.connection.get();
    const { doc, writeBatch } = await import('firebase/firestore');
    const base = ['teams', teamId, 'events', eventId] as const;
    const batch = writeBatch(db);
    for (const id of removeIds) batch.delete(doc(db, ...base, 'liveTeams', id));
    for (const draft of drafts) {
      batch.set(doc(db, ...base, 'liveTeams', draft.id), { ...draft.create });
      for (const playerId of draft.members) batch.set(doc(db, ...base, 'liveTeamPlayers', playerId), { playerId, team: draft.id });
    }
    await batch.commit();
  }

  /** Löscht nur die Teams selbst (warum die Zuordnungen bleiben dürfen: `core/live/live-teams.ts`). Punkte sind nie betroffen. */
  async deleteTeams(eventId: string, ids: readonly string[]): Promise<void> {
    const teamId = this.team.id();
    const { db } = await this.connection.get();
    const { doc, writeBatch } = await import('firebase/firestore');
    const batch = writeBatch(db);
    for (const id of ids) batch.delete(doc(db, 'teams', teamId, 'events', eventId, 'liveTeams', id));
    await batch.commit();
  }
}
