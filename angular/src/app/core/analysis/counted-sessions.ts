/**
 * Doppelt eingetragene Termine in Spielstatistik, Anwesenheit und Noten (SCRUM-497). Welche Termine als doppelt gelten und
 * welcher zählt, entscheidet dieselbe Regel wie in der Belastung (duplicate-sessions.ts, SCRUM-454): Es zählt die
 * Teilnahme mit der höchsten Belastung. Hier zählen auch Termine ohne Teilnahme, deshalb gilt zusätzlich: Teilnahme vor
 * „Fehlt“ vor „Nicht im Kader“; „Offen“ und fehlende Bewertungen bleiben außen vor.
 *
 * Steht eine Angabe (Minuten, Tore, Vorlagen, Note, Ergebnis) nur im anderen Eintrag, wird sie übernommen, damit nichts
 * Erfasstes verloren geht. Das passiert nur beim Rechnen; gespeicherte Daten und Terminlisten bleiben unverändert.
 */
import { type TeamEvent, plannedMinutes } from '../events/event';
import type { EventRating } from '../profile/profile';
import { type Rating, calculatedGrade } from '../ratings/rating';
import { DUPLICATE_CHECK, type DuplicateSessions, duplicateSessionsText, findDuplicateSessions } from './duplicate-sessions';
import { sessionLoad, sessionMinutes } from './risk';

const tookPart = (rating: Rating | null) => rating?.attendance === 'present' || rating?.attendance === 'limited';

function findForPlayer(items: readonly EventRating[]) {
  return findDuplicateSessions(items, ({ event, rating }) => {
    if (!event.date || !rating || rating.attendance === 'open') return null;
    if (tookPart(rating)) return { load: sessionLoad(event, rating), minutes: sessionMinutes(event, rating) };
    return { load: rating.attendance === 'absent' ? -1 : -2, minutes: 0 };
  });
}

function findForTeam(events: readonly TeamEvent[]) {
  return findDuplicateSessions(events.map((event) => ({ event })), ({ event }) =>
    event.date ? { load: event.exertion * plannedMinutes(event), minutes: plannedMinutes(event) } : null,
  );
}

/** Ergebnis und Gegner aus dem doppelten Termin ergänzen, wenn sie fehlen. */
function fillEvent(event: TeamEvent, other: TeamEvent): TeamEvent {
  const noResult = event.goalsFor === null || event.goalsAgainst === null;
  const noOpponent = event.type === 'Spiel' && !event.opponent?.trim() && !event.opponentId;
  if (!noResult && !noOpponent) return event;
  return {
    ...event,
    ...(noResult ? { goalsFor: other.goalsFor, goalsAgainst: other.goalsAgainst } : {}),
    ...(noOpponent ? { opponent: other.opponent, ...(other.opponentId ? { opponentId: other.opponentId } : {}) } : {}),
  };
}

/** Fehlende Werte aus der anderen Teilnahme ergänzen; die Note nur als Ganzes, nie Teilnoten aus zwei Bewertungen. */
function fillRating(rating: Rating, other: Rating): Rating {
  if (!tookPart(rating) || !tookPart(other)) return rating;
  const filled = { ...rating, minutes: rating.minutes ?? other.minutes, goals: rating.goals ?? other.goals, assists: rating.assists ?? other.assists };
  if (calculatedGrade(rating) !== null || calculatedGrade(other) === null) return filled;
  const { effort, technique, tactics, comprehension, scale, legacyGrade } = other;
  return { ...filled, effort, technique, tactics, comprehension, scale, legacyGrade };
}

/** Termine eines Spielers für Kennzahlen: Doppeleinträge einmal, sonst unverändert und in derselben Reihenfolge. */
export function countedItems(items: readonly EventRating[]): readonly EventRating[] {
  const { replacedBy } = findForPlayer(items);
  if (!replacedBy.size) return items;
  const filled = new Map<EventRating, EventRating>();
  for (const [dropped, kept] of replacedBy) {
    const { event, rating } = filled.get(kept) ?? kept;
    filled.set(kept, { event: fillEvent(event, dropped.event), rating: fillRating(rating!, dropped.rating!) });
  }
  return items.filter((item) => !replacedBy.has(item)).map((item) => filled.get(item) ?? item);
}

/** Termine des Teams für Kennzahlen (Spiele, Bilanz, Trainings): Doppeleinträge einmal. */
export function countedEvents(events: readonly TeamEvent[]): readonly TeamEvent[] {
  return countedSchedule(events, new Map()).events;
}

type Ratings = ReadonlyMap<string, ReadonlyMap<string, Rating>>;

/** Wie {@link countedEvents}, dazu die Bewertungen: Die der doppelten Termine stehen je Spieler zusammengeführt beim gezählten. */
export function countedSchedule(events: readonly TeamEvent[], ratings: Ratings): { readonly events: readonly TeamEvent[]; readonly ratings: Ratings } {
  const { replacedBy } = findForTeam(events);
  if (!replacedBy.size) return { events, ratings };
  const groups = new Map<TeamEvent, TeamEvent[]>();
  for (const [dropped, kept] of replacedBy) groups.set(kept.event, [...(groups.get(kept.event) ?? []), dropped.event]);
  const droppedIds = new Set([...replacedBy.keys()].map(({ event }) => event.id));
  const merged = new Map([...ratings].filter(([eventId]) => !droppedIds.has(eventId)));
  for (const [kept, others] of groups) {
    const group = [kept, ...others];
    const byPlayer = new Map<string, Rating>();
    for (const playerId of new Set(group.flatMap((event) => [...(ratings.get(event.id)?.keys() ?? [])]))) {
      const items = group.map((event) => ({ event, rating: ratings.get(event.id)?.get(playerId) ?? null })).filter(({ rating }) => rating);
      const counted = countedItems(items);
      // „Offen“ zählt nirgends; es steht nur dann beim gezählten Termin, wenn es nichts anderes gibt.
      byPlayer.set(playerId, (counted.find(({ rating }) => rating!.attendance !== 'open') ?? counted[0]).rating!);
    }
    merged.set(kept.id, byPlayer);
  }
  return { events: events.filter((event) => !droppedIds.has(event.id)).map((event) => (groups.get(event) ?? []).reduce(fillEvent, event)), ratings: merged };
}

/** Nur Zusammengefasstes nennen: Spiele gegen verschiedene Gegner zählen in der Statistik ohnehin alle. */
function mergedText({ slots }: Pick<DuplicateSessions, 'slots'>): string {
  const text = duplicateSessionsText(slots.filter((slot) => slot.merged));
  return text && `${text}. ${DUPLICATE_CHECK}`;
}

/** Hinweis für den Trainer im Spielerprofil (Termine bis `today`); leer ohne Doppeleintrag. */
export function duplicateItemsHint(items: readonly EventRating[], today: string): string {
  return mergedText(findForPlayer(items.filter(({ event }) => event.date <= today)));
}

/** Hinweis für den Trainer in der Teamanalyse; leer ohne Doppeleintrag. */
export function duplicateEventsHint(events: readonly TeamEvent[]): string {
  return mergedText(findForTeam(events));
}
