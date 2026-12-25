import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { PlayerStatsMode } from '../team/player-stats-mode';
import { hasStatsSource, statsUpdate } from '../team/player-stats';
import { FirebaseConnection } from './firebase-connection';
import { LIVE_POINTS_FIELD } from '../points/points';
import { PlayerViewMode } from '../ratings/player-view-mode';
import { gradesChanged, gradesDoc, valuesDoc } from '../ratings/player-view';
import type { RawDoc, SnapshotMeta } from './types';

/**
 * Bewertungen je Event und Spieler sowie die internen Trainer-Notizen (getrennt gespeichert, nur Trainer lesen sie).
 * Spieler und Eltern lesen nur die Kopien `ratingValues`/`ratingGrades` (SCRUM-115, siehe `ratings/player-view.ts`).
 */
@Injectable({ providedIn: 'root' })
export class RatingsApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);
  private readonly statsMode = inject(PlayerStatsMode);
  private readonly viewMode = inject(PlayerViewMode);

  /** Echtzeit-Abo auf die Bewertungen eines Events (Dokument je Spieler). Nur Trainer. */
  async watchRatings(
    eventId: string,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    return this.watchEventSubcollection(eventId, 'ratings', onData, onError);
  }

  /** Echtzeit-Abo auf die internen Trainer-Notizen eines Events. Nur Trainer dürfen den Pfad lesen (SCRUM-14). */
  async watchPrivateNotes(
    eventId: string,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    return this.watchEventSubcollection(eventId, 'privateNotes', onData, onError);
  }

  private async watchEventSubcollection(
    eventId: string,
    name: 'ratings' | 'privateNotes',
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { collection, onSnapshot } = await import('firebase/firestore');
    return onSnapshot(
      collection(db, 'teams', this.team.id(), 'events', eventId, name),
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
   * Echtzeit-Abo auf die vollständige Bewertung eines einzelnen Spielers in einem Event (Dokument oder „gibt es nicht“ =
   * null). Nur Trainer (seit SCRUM-115); Spieler und Eltern lesen {@link watchValuesDoc} und {@link watchGradesDoc}.
   */
  async watchRatingDoc(
    eventId: string,
    playerId: string,
    onData: (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    return this.watchPlayerDoc('ratings', eventId, playerId, onData, onError);
  }

  /** Werte-Kopie (Anwesenheit, Minuten, Tore, Vorlagen) für die Spieleransicht (SCRUM-115). */
  async watchValuesDoc(
    eventId: string,
    playerId: string,
    onData: (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    return this.watchPlayerDoc('ratingValues', eventId, playerId, onData, onError);
  }

  /** Noten-Kopie für die Spieleransicht; die Regeln geben sie nur bei gültiger Freigabe heraus (SCRUM-115). */
  async watchGradesDoc(
    eventId: string,
    playerId: string,
    onData: (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    return this.watchPlayerDoc('ratingGrades', eventId, playerId, onData, onError);
  }

  private async watchPlayerDoc(
    name: 'ratings' | 'ratingValues' | 'ratingGrades',
    eventId: string,
    playerId: string,
    onData: (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { doc, onSnapshot } = await import('firebase/firestore');
    return onSnapshot(
      doc(db, 'teams', this.team.id(), 'events', eventId, name, playerId),
      { includeMetadataChanges: true },
      (snapshot) =>
        onData(snapshot.exists() ? snapshot.data() : null, { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /** Einmaliges Lesen der Bewertung eines Spielers in einem Event (null = es gibt keine). */
  async readRatingDoc(eventId: string, playerId: string): Promise<Readonly<Record<string, unknown>> | null> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-520)
    const { db } = await this.connection.get();
    const { doc, getDoc } = await import('firebase/firestore');
    const snapshot = await getDoc(doc(db, 'teams', teamId, 'events', eventId, 'ratings', playerId));
    return snapshot.exists() ? snapshot.data() : null;
  }

  /**
   * Bewertung bzw. Trainer-Dokument eines Spielers einmalig und frisch vom Server (null = es gibt keins). Ohne Verbindung
   * ein Fehler statt eines leeren Zwischenspeichers: Damit wird geprüft, ob etwas gespeichert ist (SCRUM-546).
   */
  async readFromServer(name: 'ratings' | 'privateNotes', eventId: string, playerId: string): Promise<Readonly<Record<string, unknown>> | null> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten
    const { db } = await this.connection.get();
    const { doc, getDocFromServer } = await import('firebase/firestore');
    const snapshot = await getDocFromServer(doc(db, 'teams', teamId, 'events', eventId, name, playerId));
    return snapshot.exists() ? snapshot.data() : null;
  }

  /**
   * Schreibt die Bewertung eines Spielers (merge, mit `playerId` für die Regeln) und im selben atomaren Schreibvorgang
   * - den Eintrag dieses Events in der Zusammenfassung des Spielers (SCRUM-201) und
   * - die Kopien für die Spieleransicht (SCRUM-115): die Werte immer, die Noten nur, wenn sie sich gegenüber `previous`
   *   geändert haben (dann mit neuem Server-Zeitpunkt – sie sind für Spieler erst nach der nächsten Veröffentlichung
   *   sichtbar). `previous` ist die bisherige Bewertung (Dokumentfelder), `null` = es gab keine, weggelassen = unbekannt
   *   (dann werden die Noten sicherheitshalber neu geschrieben).
   * So kann keine Kopie von der Bewertung abweichen. `data` muss alle Felder einer Bewertung enthalten (siehe
   * `docFromRating`). Kennen die Regeln Zusammenfassung oder Kopien noch nicht, entfällt der jeweilige Teil, damit das
   * Speichern nicht scheitert.
   * Geschrieben wird immer unter dem Team, das beim Aufruf offen war. Automatische Einträge geben `current` mit: Sagt es
   * unmittelbar vor dem Schreiben false (Abmelden, Teamwechsel), wird nichts geschrieben (SCRUM-520).
   */
  async saveRating(eventId: string, playerId: string, data: Readonly<Record<string, unknown>>, previous?: Readonly<Record<string, unknown>> | null, current?: () => boolean): Promise<void> {
    if (!hasStatsSource(data)) throw new Error('saveRating: unvollständige Bewertung, Zusammenfassung kann nicht gebildet werden.');
    const teamId = this.team.id();
    const [withSummary, withCopies] = await Promise.all([this.statsMode.writesSummary(), this.viewMode.writesCopies()]);
    const { db } = await this.connection.get();
    const { doc, serverTimestamp, writeBatch } = await import('firebase/firestore');
    if (current && !current()) return;
    const batch = writeBatch(db);
    const base = ['teams', teamId, 'events', eventId] as const;
    batch.set(doc(db, ...base, 'ratings', playerId), { ...data, playerId }, { merge: true });
    if (withSummary) batch.set(doc(db, 'teams', teamId, 'playerStats', playerId), statsUpdate(playerId, eventId, data), { merge: true });
    if (withCopies) {
      batch.set(doc(db, ...base, 'ratingValues', playerId), valuesDoc(playerId, data));
      if (gradesChanged(previous, data)) batch.set(doc(db, ...base, 'ratingGrades', playerId), { ...gradesDoc(playerId, data), ratedAt: serverTimestamp() });
    }
    await batch.commit();
  }

  /**
   * Leert nur den Kommentar einer Bewertung (SCRUM-536), und nur, solange dort noch `expected` steht. Anwesenheit, Noten
   * und Markierungen bleiben; die Kopien für Spieler und die Zusammenfassung enthalten den Kommentar nicht. Als
   * Transaktion: Ohne Verbindung schlägt sie fehl, statt den Text nur auf diesem Gerät zu entfernen.
   * false = nichts geschrieben (inzwischen anders, oder `current` sagt nach Abmelden bzw. Teamwechsel nein).
   */
  async clearNote(eventId: string, playerId: string, expected: string, current: () => boolean = () => true): Promise<boolean> {
    return this.clearNoteIn('ratings', eventId, playerId, expected, current);
  }

  /** Wie {@link clearNote} für die interne Notiz (SCRUM-542): Punkte und Live-Änderungen im selben Dokument bleiben. */
  async clearPrivateNote(eventId: string, playerId: string, expected: string, current: () => boolean = () => true): Promise<boolean> {
    return this.clearNoteIn('privateNotes', eventId, playerId, expected, current);
  }

  private async clearNoteIn(name: 'ratings' | 'privateNotes', eventId: string, playerId: string, expected: string, current: () => boolean): Promise<boolean> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten
    const { db } = await this.connection.get();
    const { doc, runTransaction } = await import('firebase/firestore');
    const ref = doc(db, 'teams', teamId, 'events', eventId, name, playerId);
    return runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!current() || !snapshot.exists() || snapshot.data()['note'] !== expected) return false;
      transaction.update(ref, { note: '' });
      return true;
    });
  }

  /** Echtzeit-Abo auf das Trainer-Dokument (Notiz und Punkte) eines Spielers in einem Event; null = es gibt keins. Nur Trainer. */
  async watchPrivateDoc(
    eventId: string,
    playerId: string,
    onData: (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { doc, onSnapshot } = await import('firebase/firestore');
    return onSnapshot(
      doc(db, 'teams', this.team.id(), 'events', eventId, 'privateNotes', playerId),
      { includeMetadataChanges: true },
      (snapshot) =>
        onData(snapshot.exists() ? snapshot.data() : null, { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /**
   * Schreibt die Trainingspunkte (SCRUM-104) ins Trainer-Dokument des Spielers (merge: die Notiz bleibt erhalten).
   * Wie die interne Notiz bewusst im Pfad, den Spieler und Eltern nie lesen. `points` ist der Grundwert; Live-Änderungen
   * (`live`) kommen dazu – wer einen Endwert eintragen will, übergibt deshalb Endwert minus Summe der Live-Änderungen.
   */
  async savePoints(eventId: string, playerId: string, points: number): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, 'teams', this.team.id(), 'events', eventId, 'privateNotes', playerId), { playerId, points }, { merge: true });
  }

  /**
   * Live-Modus (SCRUM-213/216): legt eine einzelne Punkte-Änderung unter ihrer Kennung im Trainer-Dokument ab
   * (`live.<changeId> = delta`, merge). Mehrfaches Senden derselben Änderung (Funkloch, Neustart) schreibt denselben
   * Eintrag mit demselben Wert und zählt daher genau einmal; Änderungen anderer Trainer haben eigene Kennungen und werden
   * addiert. Die Punkte ergeben sich aus `points` + Summe aller Einträge (`pointsFromDoc`). Regeln unverändert (Trainer-Pfad).
   */
  async addPoints(eventId: string, playerId: string, changeId: string, delta: number): Promise<void> {
    await this.addPointsToAll(eventId, [{ id: changeId, playerId, delta }]);
  }

  /**
   * Wie {@link addPoints} für mehrere Spieler auf einmal (Team-Tipp, SCRUM-561), alle in einem Schreibvorgang. Jede Änderung
   * hat ihre eigene Kennung: Auch einzeln noch einmal gesendet zählt sie genau einmal.
   */
  async addPointsToAll(eventId: string, changes: readonly { readonly id: string; readonly playerId: string; readonly delta: number }[]): Promise<void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const { doc, writeBatch } = await import('firebase/firestore');
    const batch = writeBatch(db);
    for (const { id, playerId, delta } of changes) {
      batch.set(doc(db, 'teams', teamId, 'events', eventId, 'privateNotes', playerId), { playerId, [LIVE_POINTS_FIELD]: { [id]: delta } }, { merge: true });
    }
    await batch.commit();
  }

  /** Schreibt die interne Notiz (Trainer-Pfad, getrennt von der Bewertung). */
  async savePrivateNote(eventId: string, playerId: string, note: string): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, 'teams', this.team.id(), 'events', eventId, 'privateNotes', playerId), { playerId, note }, { merge: true });
  }
}
