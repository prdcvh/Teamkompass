/**
 * Erholungshinweis „zwei sehr harte Einheiten“ (SCRUM-275). Gemeinsam genutzt von der Belastungsampel (risk.ts) und vom
 * Belastungsbericht (load-report.ts), damit es nur eine Rechnung gibt.
 *
 * Operativer Hinweis, keine Prognose: Die Schwelle (Anstrengung ≥ {@link HARD_EXERTION} auf der 0–10-Skala) und das
 * Fenster von {@link HARD_WINDOW_HOURS} Stunden sind eine praktische Faustregel für die Trainingsplanung, kein
 * Messwert für ein Verletzungsrisiko. Aus zwei harten Einheiten wird keine Verletzungswahrscheinlichkeit abgeleitet.
 *
 * Abstand = vom **Ende** der ersten bis zum **Beginn** der zweiten Einheit (so lange konnte sich der Spieler wirklich
 * erholen). Das Ende ist Start + Dauer (Spiel: Spieldauer, Training: Dauer; fehlt die Dauer, gilt wie bei der Belastung
 * der Standard von 90 Minuten). Gerechnet wird in echten Stunden in Europe/Berlin (`berlinInstant`), nicht in
 * Kalendertagen und nicht in Wanduhr-Stunden: Bei der Zeitumstellung ist ein „Tag“ 23 oder 25 Stunden lang.
 *
 * Zeitbasis:
 * - `hours`: beide Einheiten haben eine Startzeit; der Abstand ist in Stunden gemessen und höchstens 48 Stunden.
 * - `calendar`: bei mindestens einer Einheit fehlt die Uhrzeit (ältere Termine). Dann ist nur bekannt, dass die Einheiten
 *   an höchstens zwei Kalendertagen Abstand liegen; „48 Stunden“ wird nicht behauptet.
 *
 * Doppelte / gleichzeitige Einheiten: Überschneiden sich zwei Einheiten zeitlich (gleiche Startzeit am selben Tag,
 * Doppeleintrag oder überlappend), zählen sie als ein Block und nicht als zwei harte Einheiten. Mehrere Einheiten an
 * einem Tag mit Uhrzeit, die sich nicht überschneiden, zählen dagegen (ein zweites hartes Training am selben Tag ist
 * genau der Fall). Es werden nur aufeinanderfolgende harte Einheiten verglichen.
 */
import { type TeamEvent, berlinInstant, plannedMinutes } from '../events/event';
import { addDays, daysBetween } from '../shared/dates';

/** Ab dieser Anstrengung (0–10) gilt eine Einheit als „sehr hart“. */
export const HARD_EXERTION = 7;
/** Fenster in Stunden (gemessen vom Ende der ersten bis zum Beginn der zweiten Einheit). */
export const HARD_WINDOW_HOURS = 48;
/** Ohne Uhrzeit: höchstens so viele Kalendertage Abstand. */
export const HARD_WINDOW_CALENDAR_DAYS = 2;

/** Text bei gemessenem Abstand (beide Einheiten mit Startzeit). */
export const HARD_SESSIONS_REASON = 'Zwei sehr harte Einheiten innerhalb von 48 Stunden';
/** Text, wenn Uhrzeiten fehlen: nur Kalendertage bekannt, die 48 Stunden sind nicht gemessen. */
export const HARD_SESSIONS_CALENDAR_REASON = 'Zwei sehr harte Einheiten an höchstens zwei Kalendertagen Abstand (Uhrzeit fehlt, 48 Stunden nicht gemessen)';

export type HardSessionEvent = Pick<TeamEvent, 'id' | 'type' | 'date' | 'exertion'> & Partial<Pick<TeamEvent, 'startTime' | 'matchDuration' | 'durationMinutes'>>;

export type HardSessionBasis = 'hours' | 'calendar';

export interface HardSessionPair {
  readonly first: HardSessionEvent;
  readonly second: HardSessionEvent;
  readonly basis: HardSessionBasis;
  /** Stunden vom Ende der ersten bis zum Beginn der zweiten Einheit; null bei Zeitbasis `calendar`. */
  readonly gapHours: number | null;
}

const MS_PER_HOUR = 3600000;

/** Beginn und Ende (echte Zeitpunkte, Europe/Berlin) oder null ohne gültige Startzeit. */
function span(event: HardSessionEvent): { start: number; end: number } | null {
  if (!event.startTime) return null;
  const start = berlinInstant(event.date, event.startTime);
  if (start === null) return null;
  return { start: start.getTime(), end: start.getTime() + plannedMinutes({ type: event.type, matchDuration: event.matchDuration ?? null, durationMinutes: event.durationMinutes ?? null }) * 60000 };
}

const byTime = (a: HardSessionEvent, b: HardSessionEvent) =>
  a.date.localeCompare(b.date) || (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99') || a.id.localeCompare(b.id);

/** Alle Paare aufeinanderfolgender sehr harter Einheiten (Anstrengung ≥ 7) mit höchstens 48 Stunden bzw. zwei Kalendertagen Abstand. */
export function hardSessionPairs(events: readonly HardSessionEvent[]): HardSessionPair[] {
  const hard = events.filter((event) => event.exertion >= HARD_EXERTION).sort(byTime);
  const pairs: HardSessionPair[] = [];
  let previous: HardSessionEvent | null = null;
  // Ende des aktuellen Blocks (Einheit oder überschneidende Einheiten); −∞, wenn die vorige Einheit keine Uhrzeit hat.
  let blockEnd = Number.NEGATIVE_INFINITY;
  for (const current of hard) {
    const currentSpan = span(current);
    if (previous) {
      if (currentSpan && blockEnd > Number.NEGATIVE_INFINITY) {
        // Überschneidung = Doppeleintrag / gleichzeitig: ein Block, kein Paar.
        if (currentSpan.start < blockEnd) {
          blockEnd = Math.max(blockEnd, currentSpan.end);
          continue;
        }
        const gapHours = (currentSpan.start - blockEnd) / MS_PER_HOUR;
        if (gapHours <= HARD_WINDOW_HOURS) pairs.push({ first: previous, second: current, basis: 'hours', gapHours });
      } else if (daysBetween(previous.date, current.date) <= HARD_WINDOW_CALENDAR_DAYS) {
        pairs.push({ first: previous, second: current, basis: 'calendar', gapHours: null });
      }
    }
    previous = current;
    blockEnd = currentSpan?.end ?? Number.NEGATIVE_INFINITY;
  }
  return pairs;
}

/** Wie {@link hardSessionPairs}, aber nur für Einheiten der letzten 7 Tage bis `today` (heute und 6 Tage davor). */
export function recentHardSessionPairs(events: readonly HardSessionEvent[], today: string): HardSessionPair[] {
  const from = addDays(today, -6);
  return hardSessionPairs(events.filter((event) => event.date >= from && event.date <= today));
}

/** Der Hinweistext für die Ampel: bevorzugt die gemessene Variante; null, wenn es kein Paar gibt. */
export function hardSessionsReason(pairs: readonly HardSessionPair[]): string | null {
  if (pairs.some((pair) => pair.basis === 'hours')) return HARD_SESSIONS_REASON;
  return pairs.length ? HARD_SESSIONS_CALENDAR_REASON : null;
}
