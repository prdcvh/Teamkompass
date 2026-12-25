import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import { EventsService } from '../events/events.service';
import { RatingsApi } from '../firebase/ratings.api';
import { playerRating } from '../ratings/player-view';
import { MemberGrades } from './member-grades';
import { type EventNote, type EventRating } from './profile';
import type { SnapshotMeta } from '../firebase/types';
import { type Rating, isRated, ratingFromDoc } from '../ratings/rating';
import { type PointsEntry, pointsFromDoc } from '../points/points';
import { SessionService } from '../auth/session.service';
import { SyncService } from '../shell/sync.service';
import { withSelfExertion } from '../self-report/self-report';
import { SelfReportsService } from '../self-report/self-reports.service';

interface TrainerDoc {
  readonly data: Readonly<Record<string, unknown>> | null;
  readonly confirmed: boolean;
}

/**
 * Bewertungen EINES Spielers über alle Events (Grundlage des Profils). Je Event wird nur das Bewertungsdokument
 * dieses Spielers abonniert (nie die Bewertungen anderer Spieler); neue und gelöschte Events folgen automatisch.
 * Beim Abmelden werden Abos und Daten sofort verworfen.
 *
 * Spieler und Eltern (SCRUM-115) lesen statt der Bewertung die Werte-Kopie je Event und – nur solange eine Freigabe
 * gilt – die Noten-Kopie. Noten, die die Regeln (noch) nicht herausgeben, fehlen einfach; einen Kommentar gibt es für
 * sie nie. Der Trainer liest wie bisher die vollständige Bewertung.
 */
@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly ratingsApi = inject(RatingsApi);
  private readonly session = inject(SessionService);
  private readonly sync = inject(SyncService);
  private readonly events = inject(EventsService);
  private readonly selfReports = inject(SelfReportsService);

  readonly playerId = signal<string | null>(null);
  /** Bewertung (Trainer) bzw. Werte-Kopie (Spieler/Eltern) je Event-ID; `null` = gibt es (noch) nicht. */
  private readonly docs = signal<ReadonlyMap<string, Readonly<Record<string, unknown>> | null>>(new Map());
  /** Events, deren Antwort in {@link docs} vom Server stammt (SCRUM-525). */
  private readonly confirmedDocs = signal<ReadonlySet<string>>(new Set());
  /** Freigabe und Noten-Kopien (nur Spieler/Eltern, SCRUM-115). */
  private readonly grades = inject(MemberGrades);
  readonly release = this.grades.release;
  readonly gradesReleased = this.grades.released;
  readonly releaseStatus = this.grades.status;
  /** Spieler- oder Eltern-Zugang: liest die Kopien statt der Bewertung. */
  private readonly memberView = computed(() => {
    const role = this.session.role();
    return role === 'player' || role === 'parent';
  });
  /** Rating je Event-ID; `null` = für dieses Event gibt es (noch) keine Bewertung dieses Spielers. */
  private readonly byEvent = computed<ReadonlyMap<string, Rating | null>>(() => {
    const docs = this.docs();
    if (!this.memberView()) return new Map([...docs].map(([id, data]) => [id, data ? ratingFromDoc(data) : null]));
    const grades = this.gradesReleased() ? this.grades.docs() : new Map<string, Readonly<Record<string, unknown>> | null>();
    return new Map([...docs].map(([id, data]) => [id, playerRating(data, grades.get(id) ?? null)]));
  });
  /**
   * Trainer-Dokument (Punkte und interne Notiz) je Event-ID; nur für Trainer gefüllt. `confirmed` = der Server hat
   * geantwortet: Ein leerer Stand nur aus dem Zwischenspeicher heißt nicht „keine Notiz“ (SCRUM-542).
   */
  private readonly trainerDocs = signal<ReadonlyMap<string, TrainerDoc>>(new Map());
  /** Anzahl der Events, deren erste Antwort noch aussteht. */
  private readonly waiting = signal(0);
  readonly error = signal('');

  readonly loading = computed(() => this.playerId() !== null && !this.error() && (this.events.load() !== 'ready' || this.waiting() > 0));
  /**
   * Alle Events mit der Bewertung des Spielers (oder null), neueste zuerst. Hat der Spieler seine Anstrengung selbst
   * angegeben (SCRUM-138), steht sie in `event.exertion` statt des Trainerwerts – so rechnen Belastungsampel,
   * Protokoll und Kennzahlen überall mit dem Spielerwert. Den Trainerwert zeigt die Eventliste ({@link EventsService}).
   */
  readonly items = computed<EventRating[]>(() => {
    const playerId = this.playerId();
    const items = [...this.events.events()]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((event) => ({ event, rating: this.byEvent().get(event.id) ?? null }));
    return playerId ? withSelfExertion(items, this.selfReports.reportsFor(playerId)) : items;
  });

  /** Alle Events mit den gespeicherten Punkten des Spielers (ob das Event sie zählt, entscheidet `points.ts`). Nur Trainer. */
  readonly pointItems = computed<PointsEntry[]>(() =>
    this.session.role() === 'trainer' ? this.events.events().map((event) => {
        const rating = this.byEvent().get(event.id) ?? null;
        return { event, points: pointsFromDoc(this.trainerDocs().get(event.id)?.data), rated: rating !== null && isRated(rating) };
      }) : [],
  );

  /** Interne Notizen zum Spieler, neueste zuerst (SCRUM-542). Nur Trainer. */
  readonly privateNotes = computed<readonly EventNote[]>(() =>
    this.items().flatMap(({ event }) => {
      const note = this.trainerDocs().get(event.id)?.data?.['note'];
      return typeof note === 'string' && note.trim() ? [{ event, note }] : [];
    }),
  );
  /** Hat der Server die Bewertung zu jedem Event beantwortet? Sonst kann ein Kommentar fehlen (SCRUM-525). */
  readonly ratingsConfirmed = computed(() => this.events.load() === 'ready' && this.events.events().every((event) => this.confirmedDocs().has(event.id)));
  /** Hat der Server zu jedem Event geantwortet? Sonst kann eine Notiz fehlen. */
  readonly privateNotesConfirmed = computed(() => this.events.load() === 'ready' && this.events.events().every((event) => this.trainerDocs().get(event.id)?.confirmed === true));

  private unsubscribers = new Map<string, () => void>();
  private pending = new Set<string>();
  private generation = 0;

  constructor() {
    // Folgt der Eventliste: für neue Events ein Abo anlegen, für gelöschte beenden.
    effect(() => {
      const playerId = this.playerId();
      const ids = this.events.events().map((event) => event.id);
      if (playerId !== null) untracked(() => this.reconcile(playerId, ids));
    });
    // Ohne Anmeldung dürfen keine Teamdaten im Speicher bleiben.
    effect(() => {
      if (this.session.role() === null) this.stop();
    });
  }

  /** Startet die Abos für den Spieler (ein anderer Spieler beendet die bisherigen). */
  start(playerId: string): void {
    if (this.playerId() === playerId) return;
    this.stop();
    this.generation += 1;
    this.playerId.set(playerId);
    if (this.memberView()) this.grades.start(playerId);
    this.events.start();
  }

  stop(): void {
    this.generation += 1;
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers.clear();
    this.pending.clear();
    this.grades.stop();
    this.playerId.set(null);
    this.docs.set(new Map());
    this.confirmedDocs.set(new Set());
    this.trainerDocs.set(new Map());
    this.waiting.set(0);
    this.error.set('');
  }

  private reconcile(playerId: string, ids: readonly string[]): void {
    const wanted = new Set(ids);
    const generation = this.generation;
    for (const [key, unsubscribe] of this.unsubscribers) {
      const eventId = key.startsWith('p:') ? key.slice(2) : key;
      if (wanted.has(eventId)) continue;
      unsubscribe();
      this.unsubscribers.delete(key);
      this.pending.delete(key);
      const drop = (map: ReadonlyMap<string, unknown>) => {
        const next = new Map(map);
        next.delete(eventId);
        return next;
      };
      if (key.startsWith('p:')) this.trainerDocs.update((map) => drop(map) as Map<string, TrainerDoc>);
      else {
        this.docs.update((map) => drop(map) as Map<string, Readonly<Record<string, unknown>> | null>);
        this.confirmedDocs.update((set) => new Set([...set].filter((id) => id !== eventId)));
      }
    }
    const trainer = this.session.role() === 'trainer';
    for (const eventId of ids) {
      if (this.unsubscribers.has(eventId) || this.pending.has(`open:${eventId}`)) continue;
      this.pending.add(`open:${eventId}`);
      this.pending.add(eventId);
      this.watch(playerId, eventId, generation);
      if (trainer) {
        this.pending.add(`p:${eventId}`);
        this.watchTrainerDoc(playerId, eventId, generation);
      }
    }
    if (this.memberView()) this.grades.follow(ids);
    this.waiting.set([...this.pending].filter((key) => !key.startsWith('open:')).length);
  }

  private watch(playerId: string, eventId: string, generation: number): void {
    const answered = () => {
      this.pending.delete(eventId);
      this.waiting.set([...this.pending].filter((key) => !key.startsWith('open:')).length);
    };
    const onData = (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => {
      if (generation !== this.generation) return;
      this.docs.update((map) => new Map(map).set(eventId, data));
      this.confirmedDocs.update((set) => {
        const next = new Set(set);
        if (meta.fromCache) next.delete(eventId);
        else next.add(eventId);
        return next;
      });
      answered();
      this.sync.applySnapshot(meta);
    };
    const onError = (error: unknown) => {
      if (generation === this.generation) this.fail(error);
    };
    // Spieler und Eltern: Werte-Kopie (SCRUM-115); Trainer: die vollständige Bewertung.
    const subscription = this.memberView()
      ? this.ratingsApi.watchValuesDoc(eventId, playerId, onData, onError)
      : this.ratingsApi.watchRatingDoc(eventId, playerId, onData, onError);
    subscription
      .then((unsubscribe) => {
        this.pending.delete(`open:${eventId}`);
        if (generation !== this.generation || this.error()) unsubscribe();
        else this.unsubscribers.set(eventId, unsubscribe);
      })
      .catch((error) => {
        this.pending.delete(`open:${eventId}`);
        if (generation === this.generation) this.fail(error);
      });
  }

  /** Punkte und Notiz aus dem Trainer-Dokument des Spielers (nur Trainer dürfen den Pfad lesen). */
  private watchTrainerDoc(playerId: string, eventId: string, generation: number): void {
    const key = `p:${eventId}`;
    this.ratingsApi
      .watchPrivateDoc(
        eventId,
        playerId,
        (data, meta) => {
          if (generation !== this.generation) return;
          this.trainerDocs.update((map) => new Map(map).set(eventId, { data, confirmed: !meta.fromCache }));
          this.pending.delete(key);
          this.waiting.set([...this.pending].filter((entry) => !entry.startsWith('open:')).length);
          this.sync.applySnapshot(meta);
        },
        (error) => {
          if (generation === this.generation) this.fail(error);
        },
      )
      .then((unsubscribe) => {
        if (generation !== this.generation || this.error()) unsubscribe();
        else this.unsubscribers.set(key, unsubscribe);
      })
      .catch((error) => {
        if (generation === this.generation) this.fail(error);
      });
  }

  private fail(error: unknown): void {
    console.error(error);
    this.error.set(`Das Profil konnte nicht geladen werden. ${authErrorMessage(errorCode(error), this.session.role())}`);
    this.sync.fail('Laden fehlgeschlagen', 'load');
  }

  /** Erneut versuchen nach einem Fehler. */
  retry(): void {
    const playerId = this.playerId();
    this.stop();
    if (playerId) this.start(playerId);
  }
}
