import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { PLAYER_STATS_VERSION } from '../team/player-stats';
import { PlayerStatsMode } from '../team/player-stats-mode';
import { PlayerViewMode } from '../ratings/player-view-mode';
import { DELETING_FIELD, type DeletionContext, deleteEventCompletely, deleteUnratedEvents, hasRecords } from './event-deletion';
import { FirebaseConnection } from './firebase-connection';
import type { RawDoc, SnapshotMeta } from './types';

/** Stand eines Termins auf dem Server: vorhanden, wird gerade gelöscht oder gibt es nicht (mehr). */
export type EventState = 'active' | 'deleting' | 'missing';

/** Events des Teams (nur Metadaten; Bewertungen und Notizen liegen in Unterkollektionen). */
@Injectable({ providedIn: 'root' })
export class EventsApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);
  private readonly statsMode = inject(PlayerStatsMode);
  private readonly viewMode = inject(PlayerViewMode);

  /**
   * Echtzeit-Abo auf die Events des Teams (nur Metadaten: Bewertungen und interne Notizen liegen in
   * Unterkollektionen). Lesen dürfen alle Teammitglieder; ein Fehler kommt über `onError`.
   * Mit `fromDate` (ISO-Datum) nur Events ab diesem Tag (Firestore zählt jeden gelesenen Datensatz, SCRUM-199);
   * ohne `fromDate` alle Events aller Saisons.
   */
  async watchEvents(
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
    fromDate: string | null = null,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { collection, onSnapshot, query, where } = await import('firebase/firestore');
    const events = collection(db, 'teams', this.team.id(), 'events');
    return onSnapshot(
      fromDate ? query(events, where('date', '>=', fromDate)) : events,
      { includeMetadataChanges: true },
      (snapshot) =>
        onData(
          snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })),
          { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites },
        ),
      onError,
    );
  }

  /** Legt ein Event an oder aktualisiert es (merge: Felder älterer Versionen bleiben erhalten). Nur Metadaten, nie Bewertungen. */
  async saveEvent(id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const { doc, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, 'teams', teamId, 'events', id), data, { merge: true });
  }

  /**
   * Ändert ein bestehendes Event (nur die genannten Felder). Hat es inzwischen jemand gelöscht, scheitert das mit
   * `not-found`, statt den gelöschten Termin wieder anzulegen (SCRUM-513).
   */
  updateEvent(id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    return this.update(this.team.id(), id, data);
  }

  private async update(teamId: string, id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, updateDoc } = await import('firebase/firestore');
    await updateDoc(doc(db, 'teams', teamId, 'events', id), data);
  }

  /** Gibt es das Event noch, und wird es gerade gelöscht? Frisch vom Server. */
  async readEventState(id: string): Promise<EventState> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-520)
    const { db } = await this.connection.get();
    const { doc, getDocFromServer } = await import('firebase/firestore');
    const snapshot = await getDocFromServer(doc(db, 'teams', teamId, 'events', id));
    if (!snapshot.exists()) return 'missing';
    return (snapshot.data()[DELETING_FIELD] ?? null) === null ? 'active' : 'deleting';
  }

  /**
   * Legt mehrere Events in einem Schreibvorgang an (ein Block, höchstens 500). Wie {@link saveEvent} mit merge;
   * gedacht für Events mit festen IDs, die zwei Trainer gleichzeitig mit demselben Inhalt schreiben dürfen.
   * Sagt `current` unmittelbar vor dem Schreiben false (Abmelden, Teamwechsel), wird nichts geschrieben (SCRUM-523).
   */
  async saveEventsBatch(entries: readonly { readonly id: string; readonly data: Readonly<Record<string, unknown>> }[], current?: () => boolean): Promise<void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const { doc, writeBatch } = await import('firebase/firestore');
    if (current && !current()) return;
    const batch = writeBatch(db);
    for (const entry of entries) batch.set(doc(db, 'teams', teamId, 'events', entry.id), entry.data, { merge: true });
    await batch.commit();
  }

  /**
   * Welche dieser Events haben Bewertungen/Anwesenheit oder interne Notizen (mindestens ein Dokument in einer der
   * Unterkollektionen)? Je Event zwei kleine Abfragen, in Gruppen parallel. Ein Fehler wird weitergereicht: wer
   * danach löscht oder überschreibt, muss die Antwort kennen. Gelesen wird deshalb immer vom Server: ohne Verbindung
   * käme sonst ein leerer Zwischenspeicher als „nicht bewertet“ zurück (SCRUM-474).
   */
  async findEventsWithRecords(ids: readonly string[]): Promise<ReadonlySet<string>> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const context = { sdk: await import('firebase/firestore'), db, teamId };
    const found = new Set<string>();
    for (let offset = 0; offset < ids.length; offset += 10) {
      await Promise.all(
        ids.slice(offset, offset + 10).map(async (id) => {
          if (await hasRecords(context, id)) found.add(id);
        }),
      );
    }
    return found;
  }

  /**
   * Alle Events zwischen zwei Tagen (beide eingeschlossen), einmalig und frisch vom Server – auch aus älteren Saisons, die
   * das Abo nicht lädt (SCRUM-199), und nie aus dem Zwischenspeicher: danach wird gelöscht (Pausen, SCRUM-474).
   */
  async readEventsBetween(from: string, to: string): Promise<RawDoc[]> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const { collection, getDocsFromServer, query, where } = await import('firebase/firestore');
    const snapshot = await getDocsFromServer(query(collection(db, 'teams', teamId, 'events'), where('date', '>=', from), where('date', '<=', to)));
    return snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() }));
  }

  /**
   * Löscht mehrere unbewertete Events (Serien-Trainings). Wurde eines davon inzwischen bewertet, bleibt es bestehen; die IDs
   * dieser Events kommen zurück (SCRUM-513). Zu-/Absagen zu den gelöschten Events gehen mit. Sagt `current` false (Abmelden,
   * Teamwechsel), beginnt kein weiteres Löschen; angefangene werden im alten Team fertig (SCRUM-523).
   */
  async deleteUnratedEvents(ids: readonly string[], current?: () => boolean): Promise<readonly string[]> {
    return deleteUnratedEvents(await this.deletionContext(), ids, current);
  }

  /**
   * Löscht das Event samt Bewertungen (und ihren Kopien für die Spieleransicht), internen Notizen, Zu-/Absagen, Taktikszenen,
   * den Einträgen in den Zusammenfassungen (SCRUM-201) und den Angaben der Spieler zu Anstrengung und Befinden (SCRUM-474).
   * Neue Eingaben sind währenddessen gesperrt, siehe `event-deletion.ts` (SCRUM-513).
   */
  async deleteEvent(id: string): Promise<void> {
    await deleteEventCompletely(await this.deletionContext(), id);
  }

  /** Bricht ein hängen gebliebenes Löschen ab: Das Event bleibt und nimmt wieder Eingaben an. */
  async keepEvent(id: string): Promise<void> {
    const teamId = this.team.id();
    const { deleteField } = await import('firebase/firestore');
    await this.update(teamId, id, { [DELETING_FIELD]: deleteField() });
  }

  private async deletionContext(): Promise<DeletionContext> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const [{ db }, sdk, withCopies, withSummary] = await Promise.all([
      this.connection.get(),
      import('firebase/firestore'),
      this.viewMode.writesCopies(),
      this.statsMode.writesSummary(),
    ]);
    return { sdk, db, teamId, withCopies, statsVersion: withSummary ? PLAYER_STATS_VERSION : null };
  }
}
