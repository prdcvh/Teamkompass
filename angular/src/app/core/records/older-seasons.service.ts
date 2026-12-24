import { Injectable, inject, signal } from '@angular/core';
import { errorCode } from '../auth/auth-errors';
import { type TeamEvent, eventFromDoc } from '../events/event';
import { EventsApi } from '../firebase/events.api';
import { RatingsApi } from '../firebase/ratings.api';
import { RsvpApi } from '../firebase/rsvp.api';
import type { EventNote, EventRating } from '../profile/profile';
import { type Rating, ratingFromDoc } from '../ratings/rating';
import { responseFromDoc } from '../rsvp/rsvp';
import { needsCommentCheck, ratingWithoutReason } from './health-reasons';

/** Absage mit Grund. */
export interface ResponseReason {
  readonly event: TeamEvent;
  readonly reason: string;
}

export type OlderState = 'idle' | 'loading' | 'done';

/** So viele Termine werden gleichzeitig gelesen. */
const BLOCK = 10;

const newestFirst = <T extends { readonly event: TeamEvent }>(list: readonly T[]) => [...list].sort((a, b) => b.event.date.localeCompare(a.event.date));

/**
 * Gründe, Kommentare und Notizen eines Spielers aus früheren Saisons (SCRUM-546), nur auf Knopfdruck: je älterem Termin
 * Bewertung, interne Notiz und Absage einmal vom Server. Bewusst an {@link EventsService} vorbei – lüde man dort alle
 * Saisons, rechneten Profil und Team-Ansichten mit anderen Zahlen. Die Prüfung von Rolle, Team und Spieler liegt beim
 * {@link HealthReasonsService}, der den Stand auch wieder verwirft.
 */
@Injectable({ providedIn: 'root' })
export class OlderSeasonsService {
  private readonly eventsApi = inject(EventsApi);
  private readonly ratingsApi = inject(RatingsApi);
  private readonly rsvpApi = inject(RsvpApi);

  readonly state = signal<OlderState>('idle');
  /** true = der Server hat alles beantwortet. */
  readonly complete = signal(false);
  /** Nur Einträge, an denen es etwas zu prüfen gibt, neueste zuerst. */
  readonly ratings = signal<readonly EventRating[]>([]);
  readonly notes = signal<readonly EventNote[]>([]);
  readonly responses = signal<readonly ResponseReason[]>([]);
  private playerId: string | null = null;
  private generation = 0;

  reset(): void {
    this.generation += 1;
    this.playerId = null;
    this.state.set('idle');
    this.complete.set(false);
    this.ratings.set([]);
    this.notes.set([]);
    this.responses.set([]);
  }

  /** Liest die Termine bis einschließlich `lastDay`. Sagt `current` nein (Abmelden, Teamwechsel), wird nicht weitergelesen. */
  async read(playerId: string, lastDay: string, current: () => boolean): Promise<void> {
    this.reset();
    const generation = this.generation;
    const alive = () => generation === this.generation && current();
    this.playerId = playerId;
    this.state.set('loading');
    let failure: unknown;
    const attempt = async <T>(read: Promise<T>): Promise<T | undefined> => {
      try {
        return await read;
      } catch (error) {
        failure = error;
        return undefined;
      }
    };
    const ratings: EventRating[] = [];
    const notes: EventNote[] = [];
    const responses: ResponseReason[] = [];
    let confirmed = true;
    const docs = (await attempt(this.eventsApi.readEventsBetween('', lastDay))) ?? [];
    const events = docs.map((entry) => eventFromDoc(entry.id, entry.data));
    // Ohne Verbindung nicht jeden Termin einzeln scheitern lassen.
    for (let start = 0; start < events.length && alive() && errorCode(failure) !== 'unavailable'; start += BLOCK) {
      await Promise.all(
        events.slice(start, start + BLOCK).map(async (event) => {
          const [rating, note, response] = await Promise.all([
            attempt(this.ratingsApi.readFromServer('ratings', event.id, playerId)),
            attempt(this.ratingsApi.readFromServer('privateNotes', event.id, playerId)),
            attempt(this.rsvpApi.readResponse(event.id, playerId)),
          ]);
          if (rating && relevant(ratingFromDoc(rating))) ratings.push({ event, rating: ratingFromDoc(rating) });
          const text = note?.['note'];
          if (typeof text === 'string' && text.trim()) notes.push({ event, note: text });
          if (response && !response.confirmed) confirmed = false;
          const answer = response ? responseFromDoc(response.data) : null;
          if (answer?.status === 'no' && answer.reason.trim()) responses.push({ event, reason: answer.reason });
        }),
      );
    }
    if (!alive()) return;
    if (failure !== undefined) console.error(failure);
    this.ratings.set(newestFirst(ratings));
    this.notes.set(newestFirst(notes));
    this.responses.set(newestFirst(responses));
    this.complete.set(failure === undefined && confirmed);
    this.state.set('done');
  }

  /** Die Bewertung frisch vom Server: Der gelesene Stand kann alt sein und darf keine Noten zurückschreiben. */
  async refreshRating(eventId: string, playerId: string): Promise<Rating | null> {
    const generation = this.generation;
    const data = await this.ratingsApi.readFromServer('ratings', eventId, playerId);
    const rating = data ? ratingFromDoc(data) : null;
    // Inzwischen verworfen: Im neuen Team kann derselbe Spieler offen sein, dort hat die Antwort nichts zu suchen.
    if (generation === this.generation) this.setRating(playerId, eventId, rating);
    return rating;
  }

  /** Nach dem Entfernen bzw. neuen Lesen: `null` = es gibt keine Bewertung mehr. */
  setRating(playerId: string, eventId: string, rating: Rating | null): void {
    if (playerId !== this.playerId) return;
    this.ratings.update((list) =>
      list.flatMap((item) => (item.event.id !== eventId ? [item] : rating && relevant(rating) ? [{ event: item.event, rating }] : [])),
    );
  }

  /** Eine Notiz ließ sich nicht entfernen, weil sie anders lautet: den neuen Text holen. */
  async refreshNote(eventId: string, playerId: string): Promise<void> {
    const generation = this.generation;
    const text = (await this.ratingsApi.readFromServer('privateNotes', eventId, playerId))?.['note'];
    if (generation === this.generation) this.setNote(playerId, eventId, typeof text === 'string' ? text : '');
  }

  setNote(playerId: string, eventId: string, note: string): void {
    if (playerId !== this.playerId) return;
    this.notes.update((list) => list.flatMap((item) => (item.event.id !== eventId ? [item] : note.trim() ? [{ event: item.event, note }] : [])));
  }

  dropResponse(playerId: string, eventId: string): void {
    if (playerId === this.playerId) this.responses.update((list) => list.filter((entry) => entry.event.id !== eventId));
  }
}

function relevant(rating: Rating): boolean {
  return ratingWithoutReason(rating) !== null || needsCommentCheck(rating);
}
