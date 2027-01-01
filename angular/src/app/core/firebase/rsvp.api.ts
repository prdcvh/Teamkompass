import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { FirebaseConnection } from './firebase-connection';
import type { RawDoc, SnapshotMeta } from './types';

export interface ResponseRead {
  readonly data: Readonly<Record<string, unknown>> | null;
  readonly confirmed: boolean;
}

/**
 * Zu- und Absagen (SCRUM-205, Datenablage wie SCRUM-175): `teams/{teamId}/events/{eventId}/responses/{playerId}`.
 * Der Trainer liest je Event die ganze Unterkollektion, Spieler und Eltern nur das eigene Dokument (gezielter Get –
 * eine Liste lassen die Regeln für sie nicht zu). Schreiben dürfen nur Spieler/Eltern für den eigenen Spieler; der
 * Trainer darf nur den Grund leeren (SCRUM-248).
 */
@Injectable({ providedIn: 'root' })
export class RsvpApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);

  /** Echtzeit-Abo auf alle Rückmeldungen eines Events (nur Trainer). */
  async watchResponses(eventId: string, onData: (docs: RawDoc[]) => void, onError: (error: unknown) => void): Promise<() => void> {
    const { db } = await this.connection.get();
    const { collection, onSnapshot } = await import('firebase/firestore');
    return onSnapshot(
      collection(db, 'teams', this.team.id(), 'events', eventId, 'responses'),
      (snapshot) => onData(snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() }))),
      onError,
    );
  }

  /**
   * Echtzeit-Abo auf die eigene Rückmeldung zu einem Event (Spieler/Eltern); null = noch keine. `meta.hasPendingWrites` =
   * die angezeigte Rückmeldung ist noch nicht beim Server (auch nach einem Neustart der App, SCRUM-575).
   */
  async watchOwnResponse(
    eventId: string,
    playerId: string,
    onData: (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { doc, onSnapshot } = await import('firebase/firestore');
    return onSnapshot(
      doc(db, 'teams', this.team.id(), 'events', eventId, 'responses', playerId),
      { includeMetadataChanges: true },
      (snapshot) => onData(snapshot.exists() ? snapshot.data() : null, { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /**
   * Einmaliges Lesen der Rückmeldung eines Spielers zu einem Event (nur Trainer, SCRUM-248); `data` null = keine.
   * `confirmed` = die Antwort kam vom Server (SCRUM-525). Ohne Verbindung liefert Firestore ein gespeichertes Dokument
   * aus dem Zwischenspeicher (`confirmed` false) und wirft `unavailable`, wenn dort keins liegt.
   */
  async readResponse(eventId: string, playerId: string): Promise<ResponseRead> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const { doc, getDoc } = await import('firebase/firestore');
    const snapshot = await getDoc(doc(db, 'teams', teamId, 'events', eventId, 'responses', playerId));
    return { data: snapshot.exists() ? snapshot.data() : null, confirmed: !snapshot.metadata.fromCache };
  }

  /**
   * Entfernt nur den Absagegrund (nur Trainer, nach Rückfrage, SCRUM-248). Die Absage selbst, wer sie gegeben hat und
   * der Zeitstempel bleiben; die Regeln erlauben dem Trainer genau diese eine Änderung.
   */
  async clearReason(eventId: string, playerId: string): Promise<void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const { doc, updateDoc } = await import('firebase/firestore');
    await updateDoc(doc(db, 'teams', teamId, 'events', eventId, 'responses', playerId), { reason: '' });
  }

  /** Speichert die eigene Rückmeldung (ganzes Dokument, Zeitstempel vom Server – so verlangen es die Regeln). */
  async saveResponse(eventId: string, playerId: string, data: { readonly playerId: string; readonly status: string; readonly reason: string; readonly by: string }): Promise<void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const { doc, serverTimestamp, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, 'teams', teamId, 'events', eventId, 'responses', playerId), { ...data, updatedAt: serverTimestamp() });
  }
}
