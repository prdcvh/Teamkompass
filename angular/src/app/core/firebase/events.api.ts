import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { PLAYER_STATS_VERSION } from '../team/player-stats';
import { PlayerStatsMode } from '../team/player-stats-mode';
import { PlayerViewMode } from '../ratings/player-view-mode';
import { FirebaseConnection } from './firebase-connection';
import type { RawDoc, SnapshotMeta } from './types';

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
    const { db } = await this.connection.get();
    const { doc, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, 'teams', this.team.id(), 'events', id), data, { merge: true });
  }

  /**
   * Legt mehrere Events in einem Schreibvorgang an (ein Block, höchstens 500). Wie {@link saveEvent} mit merge;
   * gedacht für Events mit festen IDs, die zwei Trainer gleichzeitig mit demselben Inhalt schreiben dürfen.
   */
  async saveEventsBatch(entries: readonly { readonly id: string; readonly data: Readonly<Record<string, unknown>> }[]): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, writeBatch } = await import('firebase/firestore');
    const batch = writeBatch(db);
    for (const entry of entries) batch.set(doc(db, 'teams', this.team.id(), 'events', entry.id), entry.data, { merge: true });
    await batch.commit();
  }

  /**
   * Welche dieser Events haben Bewertungen/Anwesenheit oder interne Notizen (mindestens ein Dokument in einer der
   * Unterkollektionen)? Je Event zwei kleine Abfragen, in Gruppen parallel. Ein Fehler wird weitergereicht: wer
   * danach löscht oder überschreibt, muss die Antwort kennen. Gelesen wird deshalb immer vom Server: ohne Verbindung
   * käme sonst ein leerer Zwischenspeicher als „nicht bewertet“ zurück (SCRUM-474).
   */
  async findEventsWithRecords(ids: readonly string[]): Promise<ReadonlySet<string>> {
    const { db } = await this.connection.get();
    const { collection, getDocsFromServer: getDocs, limit, query, where } = await import('firebase/firestore');
    const found = new Set<string>();
    for (let offset = 0; offset < ids.length; offset += 10) {
      await Promise.all(
        ids.slice(offset, offset + 10).map(async (id) => {
          for (const name of ['ratings', 'privateNotes'] as const) {
            const snapshot = await getDocs(query(collection(db, 'teams', this.team.id(), 'events', id, name), limit(1)));
            if (!snapshot.empty) found.add(id);
          }
          // Szenen der Taktikdiagnostik (SCRUM-267) hängen über eventId am Termin. Ältere Regeln kennen die Sammlung
          // noch nicht (permission-denied) – dann gibt es dort auch nichts.
          if (!found.has(id)) {
            const scenes = await getDocs(query(collection(db, 'teams', this.team.id(), 'tacticScenes'), where('eventId', '==', id), limit(1))).catch(ignorePermissionDenied);
            if (scenes && !scenes.empty) found.add(id);
          }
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
    const { db } = await this.connection.get();
    const { collection, getDocsFromServer, query, where } = await import('firebase/firestore');
    const snapshot = await getDocsFromServer(query(collection(db, 'teams', this.team.id(), 'events'), where('date', '>=', from), where('date', '<=', to)));
    return snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() }));
  }

  /**
   * Löscht mehrere Event-Dokumente in einem Schreibvorgang (höchstens 500). Anders als {@link deleteEvent} werden
   * keine Unterkollektionen angefasst: gedacht für Events, bei denen vorher geprüft wurde, dass es dort nichts gibt.
   */
  async deleteEventsBatch(ids: readonly string[]): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, writeBatch } = await import('firebase/firestore');
    const batch = writeBatch(db);
    for (const id of ids) batch.delete(doc(db, 'teams', this.team.id(), 'events', id));
    await batch.commit();
  }

  /**
   * Löscht das Event samt Bewertungen (und ihren Kopien für die Spieleransicht), internen Notizen und Zu-/Absagen (in Blöcken, Limit 500 je Schreibvorgang). Der Eintrag des
   * Events in der Zusammenfassung jedes bewerteten Spielers geht im selben Block wie seine Bewertung mit (SCRUM-201), ebenso
   * seine eigenen Angaben zu Anstrengung und Befinden (SCRUM-474; möglich nur mit Anwesenheit, also mit Bewertungsdokument).
   * Gelesen wird vom Server, damit ohne Verbindung nichts übersehen wird und verwaist zurückbleibt.
   */
  async deleteEvent(id: string): Promise<void> {
    const { db } = await this.connection.get();
    const { collection, deleteField, doc, getDocsFromServer: getDocs, query, where, writeBatch } = await import('firebase/firestore');
    const base = ['teams', this.team.id(), 'events', id] as const;
    const withCopies = await this.viewMode.writesCopies();
    const [ratings, privateNotes, responses, withSummary, values, grades, scenes] = await Promise.all([
      getDocs(collection(db, ...base, 'ratings')),
      getDocs(collection(db, ...base, 'privateNotes')),
      // Zu-/Absagen (SCRUM-205): der Grund kann ein Gesundheitsdatum sein und darf nicht verwaist liegen bleiben.
      getDocs(collection(db, ...base, 'responses')),
      this.statsMode.writesSummary(),
      // Kopien für die Spieleransicht (SCRUM-115) – nur, wenn die Regeln sie kennen.
      withCopies ? getDocs(collection(db, ...base, 'ratingValues')) : null,
      withCopies ? getDocs(collection(db, ...base, 'ratingGrades')) : null,
      // Szenen der Taktikdiagnostik (SCRUM-267) zu diesem Termin; ältere Regeln kennen die Sammlung noch nicht.
      getDocs(query(collection(db, 'teams', this.team.id(), 'tacticScenes'), where('eventId', '==', id))).catch(ignorePermissionDenied),
    ]);
    type Op = (batch: ReturnType<typeof writeBatch>) => void;
    const remove = (ref: Parameters<ReturnType<typeof writeBatch>['delete']>[0]): Op => (batch) => batch.delete(ref);
    const ops: Op[] = [
      ...ratings.docs.flatMap((entry): Op[] => [
        // Vor der Bewertung: bricht ein Block dazwischen ab, findet der nächste Versuch den Spieler noch.
        ...(['selfReports', 'wellness'] as const).map((kind) => remove(doc(db, 'teams', this.team.id(), 'players', entry.id, kind, id))),
        remove(entry.ref),
        ...(withSummary
          ? [
              (batch: ReturnType<typeof writeBatch>) =>
                batch.set(
                  doc(db, 'teams', this.team.id(), 'playerStats', entry.id),
                  { playerId: entry.id, version: PLAYER_STATS_VERSION, events: { [id]: deleteField() } },
                  { merge: true },
                ),
            ]
          : []),
      ]),
      ...privateNotes.docs.map((entry) => remove(entry.ref)),
      ...responses.docs.map((entry) => remove(entry.ref)),
      ...(values?.docs ?? []).map((entry) => remove(entry.ref)),
      ...(grades?.docs ?? []).map((entry) => remove(entry.ref)),
      ...(scenes?.docs ?? []).map((entry) => remove(entry.ref)),
      remove(doc(db, ...base)), // zuletzt: bricht ein Block ab, bleibt das Event sichtbar und der Löschversuch wiederholbar
    ];
    for (let offset = 0; offset < ops.length; offset += 450) {
      const batch = writeBatch(db);
      ops.slice(offset, offset + 450).forEach((op) => op(batch));
      await batch.commit();
    }
  }
}

/** Abfrage einer Sammlung, die ältere Regeln noch nicht kennen: permission-denied heißt „nichts da“, alles andere wird weitergereicht. */
function ignorePermissionDenied(error: unknown): null {
  if ((error as { code?: unknown } | null)?.code !== 'permission-denied') throw error;
  return null;
}
