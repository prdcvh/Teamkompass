import { Injectable } from '@angular/core';
import { berlinNow } from '../../core/weather/weather';
import type { SegmentOption } from '../../ui/segmented/segmented';

/** Die drei Bereiche der Event-Seite (SCRUM-321). */
export type EventArea = 'attendance' | 'rating' | 'details';

export const EVENT_AREAS: readonly SegmentOption<EventArea>[] = [
  { value: 'attendance', label: 'Anwesenheit' },
  { value: 'rating', label: 'Bewertung' },
  { value: 'details', label: 'Details' },
];

/** Vorwahl nach dem Datum (Europe/Berlin): bis einschließlich Termintag „Anwesenheit“, danach „Bewertung“. */
export function defaultArea(eventDate: string, now: Date): EventArea {
  return eventDate >= berlinNow(now).date ? 'attendance' : 'rating';
}

/**
 * Zuletzt selbst gewählter Bereich je Event, solange die App offen ist. Bewusst nicht dauerhaft gespeichert: Eine vor dem
 * Termin getroffene Wahl soll Tage später nicht die Vorwahl „Bewertung“ verdrängen.
 */
@Injectable({ providedIn: 'root' })
export class EventAreaMemory {
  private readonly chosen = new Map<string, EventArea>();

  recall(eventId: string): EventArea | undefined {
    return this.chosen.get(eventId);
  }

  remember(eventId: string, area: EventArea): void {
    this.chosen.set(eventId, area);
  }
}
