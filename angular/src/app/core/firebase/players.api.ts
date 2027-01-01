import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { PlayerStatsMode } from '../team/player-stats-mode';
import { PlayerViewMode } from '../ratings/player-view-mode';
import { FirebaseConnection } from './firebase-connection';
import type { RawDoc, SnapshotMeta } from './types';

/**
 * Unterkollektionen eines Spielers, die beim Löschen mitgehen: Entwicklungspläne, Abwesenheiten, Messwerte, die
 * Angaben aus dem Check-in nach dem Termin (SCRUM-138: Anstrengung `selfReports`, Befinden `wellness` – ein
 * Gesundheitsdatum, SCRUM-278) und die Angaben zum Reife-Kompass (`maturity`, SCRUM-190) sowie die Beobachtungen des Entwicklungsrasters
 * (`competenceObservations`, SCRUM-266); Trainerbeobachtungen mit Verhaltensankern
 * (`behaviorObservations`, SCRUM-268) und die Selbsteinschätzung des Spielers (`selfAssessments`, SCRUM-406); zusätzliche Einheiten außerhalb des Teams (`extraSessions`, SCRUM-274). Muss jede
 * `players/{playerId}/…`-Sammlung aus firestore.rules enthalten (geprüft in tests/project.test.mjs).
 */
const PLAYER_SUBCOLLECTIONS = ['developmentPlans', 'absences', 'measurements', 'growthReviews', 'selfReports', 'wellness', 'maturity', 'competenceObservations', 'behaviorObservations', 'selfAssessments', 'extraSessions'] as const;

/** Spieler des Teams (players): Echtzeit-Abo, Speichern und Löschen samt aller Unterdaten. */
@Injectable({ providedIn: 'root' })
export class PlayersApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);
  private readonly statsMode = inject(PlayerStatsMode);
  private readonly viewMode = inject(PlayerViewMode);

  /**
   * Echtzeit-Abo auf alle Spieler des Teams. Die Regeln erlauben Lesen für Trainer und Medizin
   * (Spieler/Eltern nur das eigene Profil); ein Fehler (z. B. permission-denied) kommt über `onError`.
   */
  async watchPlayers(
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
    options: { readonly withoutRevokedConsent?: boolean } = {},
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { collection, onSnapshot, query, where } = await import('firebase/firestore');
    const players = collection(db, 'teams', this.team.id(), 'players');
    return onSnapshot(
      // Medizin (SCRUM-245): die Regeln erlauben die Liste nur ohne Spieler mit widerrufener Einwilligung – die
      // Abfrage muss genau danach filtern.
      options.withoutRevokedConsent ? query(players, where('consentStatus', '!=', 'revoked')) : players,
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
   * Echtzeit-Abo auf EIN Spielerdokument (null = es gibt keins). Spieler und Eltern dürfen die Spielerliste nicht
   * abfragen, nur ihr eigenes Dokument lesen (Regeln: `isPlayerFor`); ein fremdes liefert permission-denied.
   */
  async watchPlayerDoc(
    playerId: string,
    onData: (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { doc, onSnapshot } = await import('firebase/firestore');
    return onSnapshot(
      doc(db, 'teams', this.team.id(), 'players', playerId),
      { includeMetadataChanges: true },
      (snapshot) =>
        onData(snapshot.exists() ? snapshot.data() : null, { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /**
   * Bereinigte Karte EINES Spielers (playerCards, SCRUM-245; null = keine). Spieler und Eltern lesen sie, wenn ihr
   * Spielerdokument wegen widerrufener Einwilligung gesperrt ist.
   */
  async watchPlayerCard(
    playerId: string,
    onData: (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    const { db } = await this.connection.get();
    const { doc, onSnapshot } = await import('firebase/firestore');
    return onSnapshot(
      doc(db, 'teams', this.team.id(), 'playerCards', playerId),
      (snapshot) => onData(snapshot.exists() ? snapshot.data() : null, { fromCache: snapshot.metadata.fromCache, hasPendingWrites: snapshot.metadata.hasPendingWrites }),
      onError,
    );
  }

  /** Alle bereinigten Karten (nur Trainer), zum Abgleich mit dem Kader. */
  async watchPlayerCards(onData: (docs: RawDoc[]) => void, onError: (error: unknown) => void): Promise<() => void> {
    const { db } = await this.connection.get();
    const { collection, onSnapshot } = await import('firebase/firestore');
    return onSnapshot(
      collection(db, 'teams', this.team.id(), 'playerCards'),
      (snapshot) => onData(snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() }))),
      onError,
    );
  }

  /** Schreibt (data) bzw. löscht (null) bereinigte Karten in einem Schreibvorgang (nur Trainer). */
  async applyPlayerCards(changes: ReadonlyMap<string, Readonly<Record<string, unknown>> | null>): Promise<void> {
    if (changes.size === 0) return;
    const { db } = await this.connection.get();
    const { doc, writeBatch } = await import('firebase/firestore');
    const batch = writeBatch(db);
    for (const [id, data] of changes) {
      const ref = doc(db, 'teams', this.team.id(), 'playerCards', id);
      if (data) batch.set(ref, data);
      else batch.delete(ref);
    }
    await batch.commit();
  }

  /**
   * Alle Spielerdokumente einmalig lesen (nur Trainer). Beim Einspielen einer Sicherung unmittelbar vor dem Schreiben,
   * damit ein gerade eingetragener Widerruf der Einwilligung sicher erkannt wird (SCRUM-416).
   */
  async readPlayers(): Promise<RawDoc[]> {
    const { db } = await this.connection.get();
    const { collection, getDocs } = await import('firebase/firestore');
    const snapshot = await getDocs(collection(db, 'teams', this.team.id(), 'players'));
    return snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() }));
  }

  /** Legt einen Spieler an oder aktualisiert ihn (merge: unbekannte Felder älterer Versionen bleiben erhalten). */
  async savePlayer(id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const { doc, setDoc } = await import('firebase/firestore');
    await setDoc(doc(db, 'teams', teamId, 'players', id), data, { merge: true });
  }

  /** Löscht den Spieler samt Unterdaten, Bewertungen, internen Notizen, Zu-/Absagen und Live-Teams in allen Events, Zusammenfassung und Eintrag im Messplan (in Blöcken, Limit 500 je Schreibvorgang). */
  async deletePlayer(id: string): Promise<void> {
    const teamId = this.team.id(); // beim Aufruf, nicht erst nach dem Warten (SCRUM-523)
    const { db } = await this.connection.get();
    const { FieldPath, collection, deleteDoc, deleteField, doc, getDoc, getDocs, query, updateDoc, where, writeBatch } = await import('firebase/firestore');
    const base = ['teams', teamId] as const;
    const [events, invites, members, ...children] = await Promise.all([
      getDocs(collection(db, ...base, 'events')),
      getDocs(query(collection(db, ...base, 'invites'), where('playerId', '==', id))),
      getDocs(query(collection(db, ...base, 'members'), where('playerId', '==', id))),
      ...PLAYER_SUBCOLLECTIONS.map((name) => getDocs(collection(db, ...base, 'players', id, name))),
    ]);
    const refs = [
      ...children.flatMap((snapshot) => snapshot.docs.map((entry) => entry.ref)),
      ...events.docs.map((event) => doc(db, ...base, 'events', event.id, 'ratings', id)),
      // Kopien für die Spieleransicht und die Freigabe der Noten (SCRUM-115) – nur, wenn die Regeln sie kennen.
      ...((await this.viewMode.writesCopies())
        ? [
            ...events.docs.flatMap((event) => [doc(db, ...base, 'events', event.id, 'ratingValues', id), doc(db, ...base, 'events', event.id, 'ratingGrades', id)]),
            doc(db, ...base, 'gradeReleases', id),
          ]
        : []),
      // Interne Trainer-Notizen (SCRUM-14) liegen getrennt von der Bewertung.
      ...events.docs.map((event) => doc(db, ...base, 'events', event.id, 'privateNotes', id)),
      // Zu-/Absagen des Spielers (SCRUM-205), wie in der bisherigen App.
      ...events.docs.map((event) => doc(db, ...base, 'events', event.id, 'responses', id)),
      // Einladungscodes und Zugänge des Spielers (SCRUM-53): sonst zeigen sie auf einen gelöschten Spieler.
      ...invites.docs.map((entry) => entry.ref),
      ...members.docs.map((entry) => entry.ref),
      // Zusammenfassung des Spielers (SCRUM-201) – nur, wenn die Regeln die Sammlung kennen.
      ...((await this.statsMode.writesSummary()) ? [doc(db, ...base, 'playerStats', id)] : []),
      // Bereinigte Karte bei widerrufener Einwilligung (SCRUM-245).
      doc(db, ...base, 'playerCards', id),
      doc(db, ...base, 'players', id), // zuletzt: bricht ein Block ab, bleibt der Spieler sichtbar und der Löschversuch wiederholbar
    ];
    // Bestätigte Lernpfad-Stufen (SCRUM-192) in einem eigenen Schreibvorgang: kennt eine ältere Regelversion den Pfad noch
    // nicht (permission-denied), darf das das Löschen des Spielers nicht verhindern.
    await deleteDoc(doc(db, ...base, 'learningProgress', id)).catch(ignorePermissionDenied);
    // Einteilung in Live-Teams (SCRUM-561), ebenso getrennt.
    for (let offset = 0; offset < events.docs.length; offset += 450) {
      const batch = writeBatch(db);
      events.docs.slice(offset, offset + 450).forEach((event) => batch.delete(doc(db, ...base, 'events', event.id, 'liveTeamPlayers', id)));
      await batch.commit().catch(ignorePermissionDenied);
    }
    // Antworten auf Situationsrätsel (SCRUM-193) und Szenen der Taktikdiagnostik (SCRUM-267), ebenso getrennt: ältere
    // Regeln kennen diese Sammlungen noch nicht.
    for (const name of ['puzzleAnswers', 'tacticScenes'] as const) {
      await getDocs(query(collection(db, ...base, name), where('playerId', '==', id)))
        .then(async (answers) => {
          for (let offset = 0; offset < answers.docs.length; offset += 450) {
            const batch = writeBatch(db);
            answers.docs.slice(offset, offset + 450).forEach((entry) => batch.delete(entry.ref));
            await batch.commit();
          }
        })
        .catch(ignorePermissionDenied);
    }
    // Eintrag im Messplan (SCRUM-579): nur den Schlüssel dieses Spielers entfernen. updateDoc statt setDoc mit merge, damit
    // bei fehlendem Dokument keines entsteht; FieldPath, weil eine Spieler-ID auch Punkte enthalten kann. Steht noch ein
    // Eintrag der ersten Fassung in meta/settings (SCRUM-392), zuerst dort: sonst käme er mit der Übernahme zurück.
    const entry = new FieldPath('measurementPlan', id);
    const settings = doc(db, ...base, 'meta', 'settings');
    const legacyPlan = (await getDoc(settings)).data()?.['measurementPlan'] as Record<string, unknown> | undefined;
    if (legacyPlan && Object.hasOwn(legacyPlan, id)) await updateDoc(settings, entry, deleteField());
    await updateDoc(doc(db, ...base, 'meta', 'measurementPlan'), entry, deleteField()).catch(ignoreNotFound);
    for (let offset = 0; offset < refs.length; offset += 450) {
      const batch = writeBatch(db);
      refs.slice(offset, offset + 450).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }
  }
}

/** Ältere Regeln kennen eine neue Sammlung noch nicht: permission-denied heißt dort „nichts da“, alles andere ist ein Fehler. */
function ignorePermissionDenied(error: unknown): void {
  if ((error as { code?: unknown } | null)?.code !== 'permission-denied') throw error;
}

/** Das Dokument gibt es nicht: dann ist auch nichts zu entfernen. */
function ignoreNotFound(error: unknown): void {
  if ((error as { code?: unknown } | null)?.code !== 'not-found') throw error;
}
