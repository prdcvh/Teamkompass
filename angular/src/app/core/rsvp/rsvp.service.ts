import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import type { Role } from '../auth/role';
import { SessionScope } from '../auth/session-scope.service';
import { SessionService } from '../auth/session.service';
import { type TeamEvent, formatDate } from '../events/event';
import { EventWriteErrors } from '../events/event-write-errors';
import { EventsService } from '../events/events.service';
import { RatingsApi } from '../firebase/ratings.api';
import { RsvpApi } from '../firebase/rsvp.api';
import type { RawDoc } from '../firebase/types';
import type { Player } from '../player/player';
import { SquadService } from '../player/squad.service';
import { hidesHealthReason, mayGiveReason } from '../player/consent';
import { CurrentTeam } from '../team/current-team.service';
import { docFromRating, ratingFromDoc } from '../ratings/rating';
import { AbsenceSyncService } from '../records/absence-sync.service';
import { todayIso } from '../shared/dates';
import { SyncService } from '../shell/sync.service';
import {
  type EventResponses,
  type RsvpAnswer,
  type RsvpResponse,
  RSVP_TRAINER_LOOKBACK_DAYS,
  buildRsvpResponse,
  responseFromDoc,
  responseKey,
  rsvpAbsenceRating,
  rsvpEventIds,
  splitWeekEvents,
  upcomingRsvpEvents,
} from './rsvp';
import { type PendingAnswer, RsvpPending } from './rsvp-pending';

type Mode = { readonly kind: 'trainer' } | { readonly kind: 'own'; readonly playerId: string; readonly role: Role };

/**
 * Zu- und Absagen (SCRUM-205, wie SCRUM-175 in der bisherigen App):
 * - Spieler/Eltern: liest die eigene Rückmeldung zu den nächsten Terminen und speichert Zu-/Absagen.
 * - Trainer: liest alle Rückmeldungen der kommenden Termine (und der letzten {@link RSVP_TRAINER_LOOKBACK_DAYS} Tage)
 *   und überträgt sie in die Bewertung: Absage → „Fehlt“, Zusage nach Absage → „Offen“ (nur unbearbeitete
 *   Bewertungen, Markierung `rsvpAbsence`). Spieler dürfen keine Bewertungen schreiben, deshalb macht das der
 *   Trainer-Client, sobald er offen ist – genau wie die bisherige App. Beide Apps rechnen gleich; schreiben beide
 *   gleichzeitig, kommt dasselbe heraus.
 * Medizin und Scouts lesen keine Rückmeldungen (die Regeln verbieten es; der Grund kann ein Gesundheitsdatum sein).
 */
@Injectable({ providedIn: 'root' })
export class RsvpService {
  private readonly api = inject(RsvpApi);
  private readonly ratingsApi = inject(RatingsApi);
  private readonly session = inject(SessionService);
  private readonly events = inject(EventsService);
  private readonly squad = inject(SquadService);
  private readonly absences = inject(AbsenceSyncService);
  private readonly sync = inject(SyncService);
  private readonly team = inject(CurrentTeam);
  private readonly writeErrors = inject(EventWriteErrors);
  private readonly scope = inject(SessionScope);

  /** Rückmeldungen je Event-ID (nur Events, deren erste Antwort schon da ist). */
  readonly responses = signal<ReadonlyMap<string, EventResponses>>(new Map());
  private readonly pending = new RsvpPending();
  /** Siehe {@link RsvpPending.errors} und {@link RsvpPending.waiting}. */
  readonly errors = this.pending.errors;
  readonly waiting = this.pending.waiting;
  /** Termine, auf die Spieler/Eltern antworten können (heute und später, höchstens 10). */
  readonly upcoming = computed<readonly TeamEvent[]>(() => upcomingRsvpEvents(this.events.events().filter((event) => !event.deleting), this.today()));
  /** Dieselben Termine für die Anzeige: diese Woche sofort, die übrigen auf Wunsch (SCRUM-401). */
  readonly weekView = computed(() => splitWeekEvents(this.upcoming(), this.today()));
  readonly canAnswer = computed(() => {
    const role = this.session.role();
    return (role === 'player' || role === 'parent') && !!this.session.playerId();
  });

  /**
   * Darf bei einer Absage ein Grund angegeben werden (SCRUM-245)? Nicht bei widerrufener Einwilligung und in fremden
   * Vereinen nur mit dokumentierter Einwilligung – der Grund kann ein Gesundheitsdatum sein. Die Regeln prüfen dasselbe.
   */
  readonly reasonAllowed = computed(() => {
    const own = this.squad.players().find((player) => player.id === this.session.playerId());
    return mayGiveReason(own ?? null, this.team.id());
  });

  private readonly today = signal(todayIso());
  private mode: Mode | null = null;
  private listeners = new Map<string, () => void>();
  private generation = 0;
  /** Zuletzt in die Bewertung übertragene Rückmeldung je „eventId/playerId“ (nur Trainer). */
  private processed = new Map<string, string>();
  private running = false;
  private again = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.pending.reset());
    effect(() => {
      const role = this.session.role();
      const playerId = this.session.playerId();
      const events = this.events.events();
      untracked(() => this.follow(role, playerId, events));
    });
    // Trainer: jede neue oder geänderte Rückmeldung in die Bewertung übertragen, sobald der Kader geladen ist.
    effect(() => {
      if (this.session.role() !== 'trainer') return;
      this.responses();
      this.squad.players();
      if (this.squad.load() !== 'ready') return;
      untracked(() => void this.reconcile());
    });
  }

  responsesFor(eventId: string): EventResponses | undefined {
    return this.responses().get(eventId);
  }

  /** Eigene Rückmeldung zu einem Termin (Spieler/Eltern). */
  own(eventId: string): RsvpResponse | null {
    const playerId = this.session.playerId();
    return playerId ? (this.responses().get(eventId)?.get(playerId) ?? null) : null;
  }

  /**
   * Speichert die Zu- oder Absage des eigenen Spielers. Nur Spieler und Eltern, nur für einen der angezeigten Termine.
   * Ohne Netz bestätigt die Datenbank erst später (SCRUM-575): Deshalb sperrt hier nichts, weitere Antworten dürfen sofort
   * folgen. Firestore sendet sie in dieser Reihenfolge, die letzte gewinnt; bei einer Ablehnung zeigt das Abo von selbst
   * wieder den gespeicherten Stand. Rückgabe (erst mit der Bestätigung): gespeichert?
   */
  answer(eventId: string, status: RsvpAnswer, reason: string): Promise<boolean> {
    const playerId = this.session.playerId();
    const payload = buildRsvpResponse(playerId, status, this.reasonAllowed() ? reason : '', this.session.role());
    const event = this.upcoming().find((entry) => entry.id === eventId);
    if (!payload || !playerId || !event) return Promise.resolve(false);
    const key = JSON.stringify([this.scope.stamp(), payload]);
    const running = this.pending.running(eventId, key);
    if (running) return running;
    const answer = this.pending.begin(eventId, key, this.upcoming().map((entry) => entry.id));
    answer.result = this.send(event, playerId, payload, answer);
    return answer.result;
  }

  private async send(event: TeamEvent, playerId: string, payload: NonNullable<ReturnType<typeof buildRsvpResponse>>, answer: PendingAnswer): Promise<boolean> {
    const startedAt = this.scope.stamp();
    // Nach Abmelden, Team- oder Spielerwechsel und nach einer neueren Antwort zu diesem Termin gibt es nichts mehr zu melden.
    const current = () => this.scope.isCurrent(startedAt) && this.session.playerId() === playerId && this.pending.isLatest(event.id, answer);
    try {
      await this.api.saveResponse(event.id, playerId, payload);
      // Ein noch offener Fehler eines anderen Termins bleibt in der Kopfzeile stehen.
      if (current() && this.errors().size === 0) this.sync.clearError();
      this.pending.settle(event.id, answer);
      return true;
    } catch (error) {
      console.error(error);
      this.pending.settle(event.id, answer);
      if (!current()) return false;
      const reason = await this.writeErrors.text(event.id, error);
      if (!current()) return false;
      const title = `„${event.title || event.type}“ am ${formatDate(event.date)}`;
      this.pending.fail(event.id, { title, text: `Rückmeldung zu ${title} konnte nicht gespeichert werden. ${reason}` });
      // Auch in der Kopfzeile: Man kann inzwischen in einem anderen Bereich sein.
      this.sync.fail(`Rückmeldung zu ${title}.`);
      return false;
    }
  }

  /** Folgt Rolle und Eventliste: startet Abos für neue Termine und beendet sie für entfallene. */
  private follow(role: Role | null, playerId: string | null, events: readonly TeamEvent[]): void {
    this.today.set(todayIso());
    const mode: Mode | null =
      role === 'trainer' ? { kind: 'trainer' } : (role === 'player' || role === 'parent') && playerId ? { kind: 'own', playerId, role } : null;
    if (!sameMode(mode, this.mode)) {
      this.stop();
      this.mode = mode;
      // Nur starten, was noch gar nicht läuft (ein laufendes oder gerade geladenes Abo bleibt unangetastet).
      if (mode && this.events.load() === 'idle') this.events.start();
      if (mode?.kind === 'trainer' && this.squad.load() === 'idle') this.squad.start();
    }
    if (!mode) return;
    const ids =
      mode.kind === 'trainer'
        ? rsvpEventIds(events, this.today(), RSVP_TRAINER_LOOKBACK_DAYS)
        : upcomingRsvpEvents(events, this.today()).map((event) => event.id);
    this.syncListeners(mode, new Set(ids));
  }

  private syncListeners(mode: Mode, ids: ReadonlySet<string>): void {
    for (const [eventId, unsubscribe] of this.listeners) {
      if (ids.has(eventId)) continue;
      unsubscribe();
      this.listeners.delete(eventId);
      this.pending.setUnsent(eventId, false);
      this.responses.update((map) => {
        const next = new Map(map);
        next.delete(eventId);
        return next;
      });
    }
    const generation = this.generation;
    for (const eventId of ids) {
      if (this.listeners.has(eventId)) continue;
      // Platzhalter, bis das Abo steht (verhindert doppelte Abos bei schnellen Änderungen der Eventliste).
      let active = true;
      let stopper: (() => void) | null = null;
      this.listeners.set(eventId, () => {
        active = false;
        stopper?.();
      });
      const onError = (error: unknown) => {
        if (generation !== this.generation || !active) return;
        console.error(error);
      };
      const opened =
        mode.kind === 'trainer'
          ? this.api.watchResponses(eventId, (docs) => active && generation === this.generation && this.setEvent(eventId, mapFromDocs(docs)), onError)
          : this.api.watchOwnResponse(
              eventId,
              mode.playerId,
              (data, meta) => {
                if (!active || generation !== this.generation) return;
                this.pending.setUnsent(eventId, meta.hasPendingWrites);
                const response = responseFromDoc(data);
                this.setEvent(eventId, new Map(response ? [[mode.playerId, response]] : []));
              },
              onError,
            );
      opened
        .then((unsubscribe) => {
          if (!active || generation !== this.generation) unsubscribe();
          else stopper = unsubscribe;
        })
        .catch(onError);
    }
  }

  private setEvent(eventId: string, responses: EventResponses): void {
    this.responses.update((map) => new Map(map).set(eventId, responses));
  }

  private stop(): void {
    this.generation += 1;
    this.listeners.forEach((unsubscribe) => unsubscribe());
    this.listeners.clear();
    this.responses.set(new Map());
    this.processed.clear();
    this.pending.reset();
    this.mode = null;
    this.again = false;
  }

  /**
   * Überträgt neue oder geänderte Rückmeldungen in die Bewertungen (nur Trainer). Je Spieler wird die Bewertung nur
   * gelesen, wenn sich seine Rückmeldung seit dem letzten Abgleich geändert hat. Läuft nie doppelt (öffentlich für Tests).
   */
  async reconcile(): Promise<number> {
    if (this.session.role() !== 'trainer') return 0;
    if (this.running) {
      this.again = true;
      return 0;
    }
    this.running = true;
    let changed = 0;
    try {
      do {
        this.again = false;
        const generation = this.generation;
        const startedAt = this.absences.stamp();
        const players = this.squad.players();
        const events = this.events.events();
        for (const [eventId, responses] of this.responses()) {
          const event = events.find((entry) => entry.id === eventId);
          if (!event || event.deleting) continue;
          for (const player of players) {
            // `generation` zählt erst im Effektlauf, `isCurrent` sofort beim Abmelden oder Teamwechsel (SCRUM-520).
            if (generation !== this.generation || !this.absences.isCurrent(startedAt)) return changed;
            changed += await this.reconcilePlayer(event, player, responses.get(player.id) ?? null, startedAt);
          }
        }
      } while (this.again);
    } finally {
      this.running = false;
    }
    return changed;
  }

  private async reconcilePlayer(event: TeamEvent, player: Player, response: RsvpResponse | null, startedAt: string): Promise<number> {
    const id = `${event.id}/${player.id}`;
    // Widerrufene Einwilligung (SCRUM-248): der Absagegrund kommt nicht in den Kommentar der Bewertung.
    const hideReason = hidesHealthReason(player);
    const key = responseKey(hideReason && response ? { ...response, reason: '' } : response);
    const before = this.processed.get(id);
    // Unverändert, oder es gab nie eine Rückmeldung: nichts zu lesen.
    if (before === key || (before === undefined && key === 'open')) return 0;
    const current = () => this.absences.isCurrent(startedAt);
    try {
      const doc = await this.ratingsApi.readRatingDoc(event.id, player.id);
      if (!current()) return 0;
      const next = rsvpAbsenceRating(doc ? ratingFromDoc(doc) : null, response, { hideReason });
      if (next) {
        await this.ratingsApi.saveRating(event.id, player.id, docFromRating(next, { clearAuto: true }), doc, current);
        // Nach einer Zusage greift die normale Abwesenheits-Automatik wieder (z. B. inzwischen verletzt gemeldet).
        if (next.attendance === 'open') await this.absences.reconcilePlayer(player, [event], { startedAt });
      }
      if (!current()) return 0; // `processed` gehört inzwischen zum neuen Stand
      this.processed.set(id, key);
      return next ? 1 : 0;
    } catch (error) {
      if (current() && (await this.writeErrors.isGone(event.id, error))) return 0; // Termin inzwischen gelöscht (SCRUM-513): nichts zu tun
      // Beim nächsten Abgleich erneut versuchen (der Eintrag in `processed` bleibt alt).
      console.error(error);
      if (!current()) return 0; // keine Meldung beim neuen Team oder nach dem Abmelden
      this.sync.fail(`Rückmeldung konnte nicht in die Bewertung übernommen werden. ${authErrorMessage(errorCode(error), this.session.role())}`);
      return 0;
    }
  }
}

function sameMode(a: Mode | null, b: Mode | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  return a.kind === 'trainer' || (b.kind === 'own' && a.playerId === b.playerId && a.role === b.role);
}

function mapFromDocs(docs: readonly RawDoc[]): EventResponses {
  const map = new Map<string, RsvpResponse>();
  for (const entry of docs) {
    const response = responseFromDoc(entry.data);
    if (response) map.set(entry.id, response);
  }
  return map;
}
