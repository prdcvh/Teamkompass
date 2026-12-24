/**
 * Doppelt eingetragene Termine in Spielstatistik, Anwesenheit und Noten (SCRUM-497). Welche Termine als doppelt gelten und
 * welcher zählt, entscheidet dieselbe Regel wie in der Belastung (duplicate-sessions.ts, SCRUM-454): Es zählt die
 * Teilnahme mit der höchsten Belastung. Hier zählen auch Termine ohne Teilnahme, deshalb gilt zusätzlich: Teilnahme vor
 * „Fehlt“ vor „Nicht im Kader“; „Offen“ und fehlende Bewertungen bleiben außen vor.
 *
 * Steht eine Angabe (Minuten, Tore, Vorlagen, Note, Ergebnis, Aufwärmprogramm) nur im anderen Eintrag, wird sie übernommen,
 * damit nichts Erfasstes verloren geht. Das passiert nur beim Rechnen; gespeicherte Daten und Terminlisten bleiben unverändert.
 */
import { type TeamEvent, plannedMinutes } from '../events/event';
import type { EventRating } from '../profile/profile';
import { type Rating, calculatedGrade } from '../ratings/rating';
import { DUPLICATE_CHECK, type DuplicateSessions, duplicateSessionsText, findDuplicateSessions } from './duplicate-sessions';
import { sessionLoad, sessionMinutes } from './risk';

const tookPart = (rating: Rating | null) => rating?.attendance === 'present' || rating?.attendance === 'limited';
/** Fallen zwei Bewertungen auf denselben Termin: Teilnahme vor Fehlzeit vor „Offen“ (zählt nirgends). */
const precedence = (rating: Rating) => (tookPart(rating) ? 2 : rating.attendance === 'open' ? 0 : 1);

/** @param unrated Auch Einträge ohne Bewertung oder „Offen“ zusammenfassen (ersetzen nie eine Teilnahme oder Fehlzeit). */
function findForPlayer(items: readonly EventRating[], unrated = false) {
  return findDuplicateSessions(items, ({ event, rating }) => {
    if (!event.date) return null;
    if (!rating || rating.attendance === 'open') return unrated ? { load: -3, minutes: 0 } : null;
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
  const noWarmup = !event.warmup && !!other.warmup;
  if (!noResult && !noOpponent && !noWarmup) return event;
  return {
    ...event,
    ...(noResult ? { goalsFor: other.goalsFor, goalsAgainst: other.goalsAgainst } : {}),
    ...(noOpponent ? { opponent: other.opponent, ...(other.opponentId ? { opponentId: other.opponentId } : {}) } : {}),
    ...(noWarmup ? { warmup: other.warmup } : {}),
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

/**
 * Für Angaben, die an der Termin-ID hängen (Check-ins, SCRUM-511): ID eines doppelten Eintrags → ID des Termins, der für ihn
 * zählt; andere IDs stehen nicht darin. Hier gehören auch unbewertete Einträge dazu, weil die Angabe bei ihnen stehen kann.
 */
export function countedEventIds(items: readonly EventRating[]): ReadonlyMap<string, string> {
  return new Map([...findForPlayer(items, true).replacedBy].map(([dropped, kept]) => [dropped.event.id, kept.event.id]));
}

/** Termine des Teams für Kennzahlen (Spiele, Bilanz, Trainings): Doppeleinträge einmal. */
export function countedEvents(events: readonly TeamEvent[]): readonly TeamEvent[] {
  return countedSchedule(events, new Map()).events;
}

/**
 * Weitere Einträge, die mit `event` nach derselben Regel doppelt sind (Rückfrage beim Löschen, SCRUM-544). Verglichen wird
 * paarweise: Ein Spiel ohne Gegner findet so jedes Spiel zur selben Zeit, verschiedene Gegner finden sich nicht.
 */
export function duplicatesOf(event: TeamEvent, events: readonly TeamEvent[]): readonly TeamEvent[] {
  return events.filter((other) => other.id !== event.id && findForTeam([event, other]).replacedBy.size > 0);
}

type Ratings = ReadonlyMap<string, ReadonlyMap<string, Rating>>;

/** Wie {@link countedEvents}, dazu die Bewertungen: Die der doppelten Termine stehen je Spieler zusammengeführt beim gezählten. */
export function countedSchedule(events: readonly TeamEvent[], ratings: Ratings): { readonly events: readonly TeamEvent[]; readonly ratings: Ratings } {
  const { replacedBy } = findForTeam(events);
  if (!replacedBy.size) return { events, ratings };
  const groups = new Map<TeamEvent, TeamEvent[]>();
  for (const [dropped, kept] of replacedBy) groups.set(kept.event, [...(groups.get(kept.event) ?? []), dropped.event]);
  const targets = new Map([...replacedBy].map(([dropped, kept]) => [dropped.event.id, kept.event.id]));
  const merged = new Map([...ratings].filter(([eventId]) => !targets.has(eventId)));
  const slotOf = ({ date, startTime, type }: TeamEvent) => `${date}|${startTime}|${type}`;
  for (const key of new Set([...replacedBy.keys()].map(({ event }) => slotOf(event)))) {
    const slot = events.filter((event) => slotOf(event) === key);
    const byEvent = new Map(slot.filter((event) => !targets.has(event.id)).map((event) => [event.id, new Map<string, Rating>()]));
    for (const playerId of new Set(slot.flatMap((event) => [...(ratings.get(event.id)?.keys() ?? [])]))) {
      // Je Spieler über alle Einträge des Zeitpunkts zusammenführen wie im Spielerprofil (SCRUM-510): Bei verschiedenen
      // Gegnern kann der Eintrag ohne Gegner für ihn zu einem anderen Spiel gehören als im Terminplan des Teams.
      for (const { event, rating } of countedItems(slot.map((event) => ({ event, rating: ratings.get(event.id)?.get(playerId) ?? null })))) {
        if (!rating) continue;
        const byPlayer = byEvent.get(targets.get(event.id) ?? event.id)!;
        const current = byPlayer.get(playerId);
        if (!current || precedence(rating) > precedence(current)) byPlayer.set(playerId, rating);
      }
    }
    for (const [eventId, byPlayer] of byEvent) merged.set(eventId, byPlayer);
  }
  return { events: events.filter((event) => !targets.has(event.id)).map((event) => (groups.get(event) ?? []).reduce(fillEvent, event)), ratings: merged };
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
