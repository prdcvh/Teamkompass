import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { SessionScope } from '../auth/session-scope.service';
import { SessionService } from '../auth/session.service';
import type { TeamEvent } from '../events/event';
import type { EventNote } from '../profile/profile';
import { EventsService } from '../events/events.service';
import { RatingsApi } from '../firebase/ratings.api';
import { RsvpApi } from '../firebase/rsvp.api';
import { addDays } from '../shared/dates';
import { ProfileService } from '../profile/profile.service';
import { type Rating, docFromRating } from '../ratings/rating';
import { responseFromDoc } from '../rsvp/rsvp';
import { needsCommentCheck, ratingWithoutReason } from './health-reasons';
import { OlderSeasonsService, type ResponseReason } from './older-seasons.service';

/** Bewertung mit einem automatisch eingetragenen Grund in der Rückmeldung. */
export interface RatingReason {
  readonly event: TeamEvent;
  readonly note: string;
  /** Dieselbe Bewertung ohne Grund. */
  readonly cleaned: Rating;
  /** Die bisherige Bewertung (damit unveränderte Noten veröffentlicht bleiben, SCRUM-115). */
  readonly previous?: Rating;
}

/** `changed`: Der Text lautet inzwischen anders, es wurde nichts entfernt. */
export type CommentRemoval = 'removed' | 'changed' | 'failed';

/**
 * Gründe in Bewertungen und Absagen eines Spielers finden und – nur nach Rückfrage – entfernen (SCRUM-248, Teil der
 * Aufgabe „Gesundheitsdaten prüfen und löschen“ bei widerrufener Einwilligung). Nur Trainer. Die Bewertungen kommen aus
 * dem geladenen Profil; die Absagen werden je Termin einmal gelesen (der Trainer abonniert sonst nur die letzten Tage).
 * Entfernt wird nur der Grund: „Fehlt“ bzw. die Absage selbst bleiben stehen. Ob in einem selbst geschriebenen Kommentar
 * etwas zur Gesundheit steht, erkennt die App nicht: Solche Kommentare (SCRUM-536) und die internen Notizen
 * (SCRUM-542) entfernt der Trainer nur einzeln. Die Notizen stehen im Trainer-Dokument, das das Profil für die Punkte
 * ohnehin abonniert – dafür wird nichts zusätzlich gelesen. Ist nur die laufende Saison geladen, kommen frühere
 * Saisons auf Knopfdruck aus {@link OlderSeasonsService} dazu (SCRUM-546).
 */
@Injectable({ providedIn: 'root' })
export class HealthReasonsService {
  private readonly profile = inject(ProfileService);
  private readonly events = inject(EventsService);
  private readonly ratingsApi = inject(RatingsApi);
  private readonly rsvpApi = inject(RsvpApi);
  private readonly session = inject(SessionService);
  private readonly scope = inject(SessionScope);
  private readonly older = inject(OlderSeasonsService);

  /** Spieler, für den die Absagen gelesen wurden bzw. werden. */
  private readonly playerId = signal<string | null>(null);
  readonly responseState = signal<'idle' | 'loading' | 'ready'>('idle');
  /** Events, deren Absage der Server beantwortet hat bzw. für die ein Lesen begonnen wurde (SCRUM-525). */
  private readonly checked = signal<ReadonlySet<string>>(new Set());
  private readonly requested = new Set<string>();
  /** Mindestens eine Absage ließ sich nicht vom Server lesen. */
  readonly responsesFailed = signal(false);
  /** Wie oft „Erneut versuchen“ für diesen Spieler; bleibt, wenn das Profil dabei neu geladen wird. */
  readonly retries = signal(0);
  private readonly seasonResponses = signal<readonly ResponseReason[]>([]);
  private generation = 0;
  /** `stamp()` beim Lesen: Die Absagen gelten nur für dieses Team und Konto (SCRUM-523). */
  private loadedFor = '';

  constructor() {
    // Ohne Anmeldung (auch beim Teamwechsel) dürfen keine Gründe im Speicher bleiben.
    effect(() => {
      if (this.session.role() !== null) return;
      this.generation += 1;
      this.playerId.set(null);
      this.reset();
      this.older.reset();
      this.responseState.set('idle');
    });
    // Sind alle Saisons geladen (z. B. über „Termine“), deckt die laufende Prüfung auch die älteren ab.
    effect(() => {
      if (this.events.scope() === 'all') untracked(() => this.older.reset());
    });
    // Termine, die der Server erst nach dem Lesen nachliefert, werden ebenfalls geprüft (SCRUM-525).
    effect(() => {
      const events = this.events.events();
      const playerId = this.playerId();
      if (playerId === null || this.responseState() !== 'ready') return;
      untracked(() => {
        const added = events.filter((event) => !this.requested.has(event.id));
        if (added.length > 0 && this.scope.isCurrent(this.loadedFor)) void this.read(playerId, added);
      });
    });
  }

  private reset(): void {
    this.seasonResponses.set([]);
    this.checked.set(new Set());
    this.requested.clear();
    this.responsesFailed.set(false);
  }

  /** Alle Saisons sind geladen: Es gibt nichts Älteres extra zu prüfen. */
  private readonly allLoaded = computed(() => this.events.scope() === 'all');
  /** Nur die laufende Saison ist geprüft, die älteren lassen sich auf Knopfdruck prüfen (SCRUM-546). */
  readonly seasonOnly = computed(() => !this.allLoaded() && this.older.state() === 'idle');
  readonly olderLoading = computed(() => !this.allLoaded() && this.older.state() === 'loading');
  /** Die älteren Saisons wurden auf Knopfdruck vollständig geprüft. */
  readonly olderChecked = computed(() => !this.allLoaded() && this.older.state() === 'done' && this.older.complete());
  private readonly olderFailed = computed(() => !this.allLoaded() && this.older.state() === 'done' && !this.older.complete());
  /** Ein Lesen ist gescheitert oder unbestätigt geblieben. */
  readonly readFailed = computed(() => this.responsesFailed() || this.olderFailed());

  private readonly eventIds = computed(() => new Set(this.events.events().map((event) => event.id)));
  /** Absagen mit Grund (neueste zuerst). */
  readonly responses = computed<readonly ResponseReason[]>(() => [
    ...this.seasonResponses().filter(({ event }) => this.eventIds().has(event.id)),
    ...(this.allLoaded() ? [] : this.older.responses()),
  ]);

  /** Bewertungen des Spielers: die geladenen aus dem Profil, danach die aus früheren Saisons. */
  private readonly items = computed(() =>
    this.profile.playerId() === this.playerId() ? [...this.profile.items(), ...(this.allLoaded() ? [] : this.older.ratings())] : [],
  );

  /** Bewertungen mit einem erkannten Grund im Kommentar (neueste zuerst). */
  readonly ratings = computed<readonly RatingReason[]>(() => {
    const list: RatingReason[] = [];
    for (const { event, rating } of this.items()) {
      const cleaned = rating ? ratingWithoutReason(rating) : null;
      if (rating && cleaned) list.push({ event, note: rating.note, cleaned, previous: rating });
    }
    return list;
  });

  /** Alle übrigen Kommentare bei „Fehlt“ (neueste zuerst). */
  readonly comments = computed<readonly EventNote[]>(() =>
    this.items().flatMap(({ event, rating }) => (rating && needsCommentCheck(rating) ? [{ event, note: rating.note }] : [])),
  );

  /** Interne Notizen (neueste zuerst), unabhängig von der Anwesenheit (SCRUM-542). */
  readonly privateNotes = computed<readonly EventNote[]>(() =>
    this.profile.playerId() === this.playerId() ? [...this.profile.privateNotes(), ...(this.allLoaded() ? [] : this.older.notes())] : [],
  );
  /** false = ohne Antwort des Servers: Es können Notizen fehlen. */
  readonly privateNotesConfirmed = computed(() => this.profile.playerId() === this.playerId() && this.profile.privateNotesConfirmed());

  /**
   * Hat der Server alles bestätigt, was geprüft werden sollte – Terminliste, Bewertungen, interne Notizen und Absagen
   * (SCRUM-525), nach dem Knopfdruck auch die früheren Saisons? Sonst kann ein Eintrag fehlen.
   */
  readonly confirmed = computed(
    () => this.events.confirmed() && this.profileConfirmed() && this.events.events().every((event) => this.checked().has(event.id)) && !this.olderFailed(),
  );
  private readonly profileConfirmed = computed(() => this.privateNotesConfirmed() && this.profile.ratingsConfirmed());

  readonly ready = computed(() => !this.profile.loading() && this.responseState() !== 'loading' && this.responseState() !== 'idle');

  /** Liest die Absagen mit Grund des Spielers über alle Termine (einmal je Spieler; `force` liest neu). */
  async load(playerId: string, force = false): Promise<void> {
    if (this.session.role() !== 'trainer') return;
    const startedAt = this.scope.stamp();
    if (!force && this.loadedFor === startedAt && this.playerId() === playerId) return;
    const generation = ++this.generation;
    const current = () => generation === this.generation && this.scope.isCurrent(startedAt);
    if (this.loadedFor !== startedAt || this.playerId() !== playerId) this.older.reset();
    this.loadedFor = startedAt;
    if (!force) this.retries.set(0);
    this.playerId.set(playerId);
    this.reset();
    this.responseState.set('loading');
    const events = await this.events.whenLoaded();
    if (!current()) return;
    await this.read(playerId, events);
    if (current()) this.responseState.set('ready');
  }

  /** Jede Absage für sich: Scheitert eine (ohne Internet, abgelehnt), bleiben die gefundenen sichtbar. */
  private async read(playerId: string, events: readonly TeamEvent[]): Promise<void> {
    const generation = this.generation;
    const startedAt = this.loadedFor;
    const current = () => generation === this.generation && this.scope.isCurrent(startedAt);
    events.forEach((event) => this.requested.add(event.id));
    let failure: unknown;
    const found = await Promise.all(
      events.map(async (event) => {
        try {
          const { data, confirmed } = await this.rsvpApi.readResponse(event.id, playerId);
          return { event, response: responseFromDoc(data), confirmed };
        } catch (error) {
          failure = error;
          return { event, response: null, confirmed: false };
        }
      }),
    );
    if (!current()) return;
    if (failure !== undefined) {
      console.error(failure);
      this.responsesFailed.set(true);
    }
    this.checked.update((set) => new Set([...set, ...found.filter((entry) => entry.confirmed).map((entry) => entry.event.id)]));
    const reasons = found.flatMap(({ event, response }) => (response?.status === 'no' && response.reason.trim() ? [{ event, reason: response.reason }] : []));
    this.seasonResponses.update((list) => [...list, ...reasons].sort((a, b) => b.event.date.localeCompare(a.event.date)));
  }

  /** „Erneut versuchen“: liest die Absagen neu und, falls unbestätigt, auch Bewertungen und Notizen. */
  retry(playerId: string): void {
    const profileMissing = !this.profileConfirmed();
    const olderMissing = this.olderFailed();
    void this.load(playerId, true);
    this.retries.update((count) => count + 1);
    if (profileMissing) this.profile.retry();
    if (olderMissing) void this.checkOlder(playerId);
  }

  /** „Ältere Saisons prüfen“: liest die Termine vor der laufenden Saison (SCRUM-546), nur auf Knopfdruck. */
  async checkOlder(playerId: string): Promise<void> {
    const startedAt = this.scope.stamp();
    if (this.session.role() !== 'trainer' || this.playerId() !== playerId || this.loadedFor !== startedAt) return;
    if (this.allLoaded() || this.older.state() === 'loading') return;
    await this.older.read(playerId, addDays(this.events.seasonStart(), -1), () => this.scope.isCurrent(startedAt));
  }

  /** Leert genau diesen Kommentar, nur nach Rückfrage und nur, solange dort noch `note` steht (SCRUM-536). */
  async removeComment(playerId: string, eventId: string, note: string): Promise<CommentRemoval> {
    const result = await this.remove(playerId, (current) => this.ratingsApi.clearNote(eventId, playerId, note, current));
    const entry = this.older.ratings().find((item) => item.event.id === eventId);
    if (entry?.rating && result === 'removed') this.older.setRating(playerId, eventId, { ...entry.rating, note: '' });
    else if (entry && result === 'changed') await this.older.refreshRating(eventId, playerId).catch((error) => console.error(error));
    return result;
  }

  /** Wie {@link removeComment} für die interne Notiz; Punkte und Bewertung bleiben (SCRUM-542). */
  async removePrivateNote(playerId: string, eventId: string, note: string): Promise<CommentRemoval> {
    const result = await this.remove(playerId, (current) => this.ratingsApi.clearPrivateNote(eventId, playerId, note, current));
    if (result === 'removed') this.older.setNote(playerId, eventId, '');
    else if (result === 'changed' && this.older.notes().some((item) => item.event.id === eventId)) {
      await this.older.refreshNote(eventId, playerId).catch((error) => console.error(error));
    }
    return result;
  }

  private async remove(playerId: string, clear: (current: () => boolean) => Promise<boolean>): Promise<CommentRemoval> {
    const startedAt = this.scope.stamp();
    const current = () => this.scope.isCurrent(startedAt);
    if (this.session.role() !== 'trainer' || this.playerId() !== playerId || this.loadedFor !== startedAt) return 'failed';
    try {
      const removed = await clear(current);
      if (!current()) return 'failed';
      return removed ? 'removed' : 'changed';
    } catch (error) {
      console.error(error);
      return 'failed';
    }
  }

  /**
   * Entfernt alle gefundenen Gründe des Spielers: Kommentar in der Bewertung → „Fehlt“ bzw. „Abgesagt“, Absagegrund →
   * leer. Rückgabe: alles geklappt? Was schon entfernt ist, bleibt entfernt; ein erneuter Versuch macht den Rest.
   * Nach Abmelden oder Teamwechsel beginnt kein weiterer Schritt, und die Rückgabe ist false: Der Rest steht noch da und wird
   * beim nächsten Öffnen des Profils wieder angeboten (SCRUM-523).
   */
  async removeAll(playerId: string): Promise<boolean> {
    const startedAt = this.scope.stamp();
    const current = () => this.scope.isCurrent(startedAt);
    if (this.session.role() !== 'trainer' || this.playerId() !== playerId || this.loadedFor !== startedAt) return false;
    let ok = true;
    // Alles vorab festhalten: Ein Spielerwechsel währenddessen ändert die Listen.
    const olderIds = new Set(this.older.ratings().map((item) => item.event.id));
    const responses = this.responses();
    for (const reason of this.ratings()) {
      if (!current()) return false;
      try {
        if (olderIds.has(reason.event.id)) await this.removeOlderReason(playerId, reason.event, current);
        else await this.saveCleaned(playerId, reason, current);
      } catch (error) {
        console.error(error);
        ok = false;
      }
    }
    if (!current()) return false; // sonst wären das schon die Absagen des neuen Teams
    for (const { event } of responses) {
      if (!current()) return false;
      try {
        await this.rsvpApi.clearReason(event.id, playerId);
        if (!current()) continue;
        this.seasonResponses.update((list) => list.filter((entry) => entry.event.id !== event.id));
        this.older.dropResponse(playerId, event.id);
      } catch (error) {
        console.error(error);
        ok = false;
      }
    }
    return ok && current();
  }

  private saveCleaned(playerId: string, { event, cleaned, previous }: Pick<RatingReason, 'event' | 'cleaned' | 'previous'>, current: () => boolean): Promise<void> {
    return this.ratingsApi.saveRating(event.id, playerId, docFromRating(cleaned), previous ? docFromRating(previous) : undefined, current);
  }

  /** Frühere Saisons wurden nur einmal gelesen: vor dem Schreiben den aktuellen Stand holen. */
  private async removeOlderReason(playerId: string, event: TeamEvent, current: () => boolean): Promise<void> {
    const rating = await this.older.refreshRating(event.id, playerId);
    const cleaned = rating ? ratingWithoutReason(rating) : null;
    if (!rating || !cleaned || !current()) return;
    await this.saveCleaned(playerId, { event, cleaned, previous: rating }, current);
    if (current()) this.older.setRating(playerId, event.id, cleaned);
  }
}
