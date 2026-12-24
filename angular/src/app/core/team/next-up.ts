/**
 * Seite „Heute“ (SCRUM-319): welcher Termin gerade zählt und was dort als Nächstes zu tun ist. Reine Regeln, die Uhrzeit
 * kommt von außen; „heute“ und „morgen“ gelten immer in Europe/Berlin (`berlinNow`).
 */
import { EVENT_TIME_ZONE, type TeamEvent, berlinInstant, eventEnd, eventStart, plannedMinutes } from '../events/event';
import { addDays, isIsoDate } from '../shared/dates';
import { berlinNow } from '../weather/weather';
import { daysUntil } from './team';

/** `before` = noch nicht der Tag, `today` = am Termintag bis zum Ende, `after` = heute vorbei und noch nicht fertig bewertet. */
export type NextUpPhase = 'before' | 'today' | 'after';

export interface NextUp {
  readonly event: TeamEvent;
  readonly phase: NextUpPhase;
  /** Termin hat begonnen und ist nach der geplanten Dauer noch nicht vorbei. */
  readonly running: boolean;
}

/** Wann der Termin vorbei ist: Start plus geplante Dauer; ohne Startzeit erst mit dem Ende des Tages (Europe/Berlin). */
export function plannedEnd(event: TeamEvent): Date | null {
  const start = eventStart(event);
  return start ? new Date(start.getTime() + plannedMinutes(event) * 60_000) : berlinInstant(addDays(event.date, 1), '00:00');
}

const byTime = (a: TeamEvent, b: TeamEvent) => a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? '');

/** Termine, die noch laufen oder kommen, der nächste zuerst. Termine ohne Datum und solche, die gerade gelöscht werden, zählen nicht. */
export function pendingEvents(events: readonly TeamEvent[], now: Date): TeamEvent[] {
  return events.filter((event) => isIsoDate(event.date) && !event.deleting && (plannedEnd(event)?.getTime() ?? 0) > now.getTime()).sort(byTime);
}

/** Heute (Europe/Berlin) schon beendete Termine, der früheste zuerst. */
export function finishedToday(events: readonly TeamEvent[], now: Date): TeamEvent[] {
  const today = berlinNow(now).date;
  return events.filter((event) => event.date === today && !event.deleting && (plannedEnd(event)?.getTime() ?? Infinity) <= now.getTime()).sort(byTime);
}

/**
 * Der eine Termin für die große Karte: erst was heute noch läuft oder kommt, dann ein heute beendeter Termin mit offenen
 * Bewertungen, sonst der nächste. `openRatings`: Zahl der offenen Bewertungen, `null` = noch nicht bekannt.
 */
export function nextUp(events: readonly TeamEvent[], now: Date, openRatings: (event: TeamEvent) => number | null): NextUp | null {
  const today = berlinNow(now).date;
  const next = pendingEvents(events, now)[0];
  const started = !!next && (eventStart(next)?.getTime() ?? Infinity) <= now.getTime();
  if (next && (next.date <= today || started)) return { event: next, phase: 'today', running: started };
  const done = finishedToday(events, now).filter((event) => openRatings(event) !== 0).at(-1);
  if (done) return { event: done, phase: 'after', running: false };
  return next ? { event: next, phase: 'before', running: false } : null;
}

const weekdayFormat = new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'UTC' });
const clockFormat = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: EVENT_TIME_ZONE });
const longFormat = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** „Heute“, „Morgen“ oder „Mo., 28.12.“; in einem anderen Jahr mit Jahreszahl. */
export function dayLabel(date: string, today: string): string {
  const days = daysUntil(date, today);
  if (days === 0) return 'Heute';
  if (days === 1) return 'Morgen';
  const [year, month, day] = date.split('-');
  return `${weekdayFormat.format(new Date(`${date}T00:00:00Z`)).replace(/\.?$/, '.')}, ${day}.${month}.${year === today.slice(0, 4) ? '' : year}`;
}

/** „18:00–19:30 Uhr“; ohne eingetragene Dauer und bei Spielen (Halbzeit, Nachspielzeit) nur der Beginn, ohne Startzeit leer. */
export function timeLabel(event: TeamEvent): string {
  if (event.startTime === null) return '';
  const end = event.type === 'Training' ? eventEnd(event) : null;
  return `${event.startTime}${end ? `–${clockFormat.format(end)}` : ''} Uhr`;
}


/** „Donnerstag, 24. Dezember“ (Europe/Berlin). */
export function longDate(now: Date): string {
  return longFormat.format(new Date(`${berlinNow(now).date}T00:00:00Z`));
}

/** Teile einer E-Mail-Adresse, die kein Vorname sind. */
const NOT_A_NAME = /^(trainer|trainerin|coach|team|info|kontakt|admin|office|mail|post|verein|jugend|fussball|fußball|sport|herr|frau|test|dein|mein)/;

/**
 * Vorname für die Begrüßung. Gespeichert ist keiner: Der Anzeigename ist bei Trainern der vordere Teil der E-Mail-Adresse.
 * Nur wenn der klar aus mehreren Namensteilen besteht („pascal.muster“), wird der erste genommen, sonst keiner – lieber
 * „Hallo!“ als „Hallo, U14trainer!“.
 */
export function greetingName(displayName: string): string {
  const parts = displayName.trim().split(/[\s._-]+/).filter(Boolean);
  const first = (parts[0] ?? '').toLocaleLowerCase('de');
  if (parts.length < 2 || first.length < 3 || !/^\p{L}+$/u.test(first) || NOT_A_NAME.test(first)) return '';
  return first.charAt(0).toLocaleUpperCase('de') + first.slice(1);
}
