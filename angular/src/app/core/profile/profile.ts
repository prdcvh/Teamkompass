/**
 * Auswertungen im Spielerprofil: Notenschnitt, Kompetenzprofil, Verfügbarkeit, Spielstatistik und Verlauf.
 * Alle Werte rechnen wie die bisherige App (Alt-App app.js: playerRatings, playerAverageGrade,
 * profileSkillAverages, profileAvailability, playerGameStats, renderAnalyticsCards). Noten sind Schulnoten:
 * kleiner ist besser. Wichtig für die Kernzahlen (siehe CLAUDE.md „wrong core numbers“): Anwesenheits- und
 * Einsatzquote zählen nur Events, die nicht in der Zukunft liegen und deren Anwesenheit schon gesetzt ist (SCRUM-20).
 * Ein doppelt eingetragener Termin zählt in allen Kennzahlen einmal (SCRUM-497, `countedItems`).
 */
import { countedItems } from '../analysis/counted-sessions';
import { type TeamEvent } from '../events/event';
import { evaluableGrade } from '../ratings/evaluable';
import { GRADE_FIELDS, GRADE_LABELS, type GradeField, type Rating, roundGrade } from '../ratings/rating';
import { type RatingScale } from '../ratings/rating-scale';
import { type DevelopmentPeriodKey, type DevelopmentSummary, type StepChange, developmentPeriod, developmentSummary, lastStep } from './development';

/** Ein Event samt der Bewertung eines Spielers (die Bewertung kann fehlen). */
export interface EventRating {
  readonly event: TeamEvent;
  readonly rating: Rating | null;
  /** `event.exertion` ist die eigene Angabe (Spieler/Eltern) statt des Trainerwerts (`withSelfExertion`, SCRUM-499). */
  readonly selfExertion?: boolean;
}

/** Freitext zu einem Spieler bei einem Event (Kommentar oder interne Notiz). */
export interface EventNote {
  readonly event: TeamEvent;
  readonly note: string;
}

/** Ein benotetes Event des Spielers. */
export interface GradedEvent {
  readonly event: TeamEvent;
  readonly rating: Rating;
  readonly grade: number;
}

/**
 * Benotete und auswertbare Events bis zum Stichtag `today` (JJJJ-MM-TT), älteste zuerst (SCRUM-261, `evaluableGrade`):
 * nur Events mit gültigem Datum bis heute, Anwesenheit „Anwesend“/„Teilweise“ und Gesamtnote. Künftige, undatierte und
 * noch offene Bewertungen zählen nicht, ebenso wenig „Fehlt“ und „Nicht im Kader“. Doppelt eingetragene Termine einmal.
 */
export function gradedEvents(items: readonly EventRating[], today: string): GradedEvent[] {
  return gradedHistory(countedItems(items), today);
}

/** Wie {@link gradedEvents}, aber jeder Eintrag einzeln, auch Doppeleinträge – für Listen, nicht für Kennzahlen. */
export function gradedHistory(items: readonly EventRating[], today: string): GradedEvent[] {
  const graded: GradedEvent[] = [];
  for (const { event, rating } of items) {
    const grade = evaluableGrade(event, rating, today);
    if (grade !== null && rating) graded.push({ event, rating, grade });
  }
  return graded.sort((a, b) => a.event.date.localeCompare(b.event.date) || a.event.title.localeCompare(b.event.title, 'de'));
}

/**
 * Skala für die Anzeige der Werte eines Spielers (SCRUM-188): die Skala seiner jüngsten benoteten Bewertung, ohne
 * Bewertung `fallback`. Für Spieler und Eltern, die die Teameinstellungen nicht lesen dürfen – so sehen sie Schnitt und
 * Verlauf in der Skala, mit der der Trainer zuletzt bewertet hat.
 */
export function displayScaleFor(items: readonly EventRating[], fallback: RatingScale, today: string): RatingScale {
  const last = gradedEvents(items, today).at(-1);
  return last ? (last.rating.scale ?? 'grades') : fallback;
}

function average(values: readonly number[]): number | null {
  return values.length ? roundGrade(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}

export function averageGrade(graded: readonly GradedEvent[]): number | null {
  return average(graded.map((entry) => entry.grade));
}

/** Schnitt je Teilnote (Einsatz, Fehlerquote, Spielwirkung, Lernfähigkeit). */
export function skillAverages(graded: readonly GradedEvent[]): { field: GradeField; label: string; value: number | null }[] {
  return GRADE_FIELDS.map((field) => ({
    field,
    label: GRADE_LABELS[field],
    value: average(graded.map((entry) => entry.rating[field]).filter((value): value is number => value !== null)),
  }));
}

/** Balkenbreite in Prozent: Note 1 = 100 %, Note 6 = 0 %; ohne Note 0. */
export function gradeToPercent(grade: number | null): number {
  if (!grade) return 0;
  return Math.max(0, Math.min(100, Math.round(((6 - grade) / 5) * 100)));
}

/**
 * Ein Event zählt für Anwesenheits- und Einsatzquote nur, wenn es nicht in der Zukunft liegt und die
 * Anwesenheit des Spielers schon gesetzt ist (nicht „Offen“). Im Voraus angelegte oder noch nicht bewertete
 * Termine dürfen die Quote nicht verwässern.
 */
export function countsForStats(event: Pick<TeamEvent, 'date'>, rating: Rating | null, today: string): boolean {
  if (!rating || rating.attendance === 'open') return false;
  return event.date !== '' && event.date <= today;
}

export interface AvailabilityRow {
  readonly label: string;
  readonly percent: number;
  readonly display: string;
}

export function availability(items: readonly EventRating[], today: string): AvailabilityRow[] {
  const relevant = countedItems(items).filter(({ event, rating }) => countsForStats(event, rating, today)).map(({ rating }) => rating!.attendance);
  const total = Math.max(relevant.length, 1);
  const row = (label: string, key: string): AvailabilityRow => {
    const count = relevant.filter((value) => value === key).length;
    return { label, percent: Math.round((count / total) * 100), display: `${count}/${total}` };
  };
  return [row('Anwesend', 'present'), row('Teilweise', 'limited'), row('Fehlt', 'absent'), row('Nicht im Kader', 'excluded')];
}

/**
 * Tatsächliche Teilnahmen (SCRUM-262): Events mit „Anwesend“ oder „Teilweise“, deren gültiges Datum nicht nach dem Stichtag
 * `today` liegt (gleiche Datumsgrenze wie `countsForStats`). Vorab eingetragene („vorgemerkt anwesend“) Termine in der
 * Zukunft und Events ohne Datum zählen nicht; „Offen“, „Fehlt“ und „Nicht im Kader“ ebenfalls nicht.
 */
export function attendanceCount(items: readonly EventRating[], today: string): number {
  return countedItems(items).filter(({ event, rating }) => countsForStats(event, rating, today) && (rating!.attendance === 'present' || rating!.attendance === 'limited')).length;
}

export interface GameStats {
  readonly games: number;
  readonly appearances: number;
  readonly minutes: number;
  readonly possibleMinutes: number;
  readonly goals: number;
  readonly assists: number;
  readonly appearanceRate: number;
  readonly scorersPerGame: number | null;
  readonly minutesPerGame: number;
  readonly minutesPerScorer: number | null;
}

/** Spielstatistik; „Nicht im Kader“ zählt weder als mögliche Einsatzzeit noch als Spiel. */
export function gameStats(items: readonly EventRating[], today: string): GameStats {
  const games = countedItems(items).filter(({ event, rating }) => event.type === 'Spiel' && countsForStats(event, rating, today) && rating!.attendance !== 'excluded');
  const played = games.filter(({ rating }) => rating!.attendance !== 'absent');
  const appearances = played.filter(({ rating }) => (rating!.minutes ?? 0) > 0 || rating!.attendance === 'present' || rating!.attendance === 'limited').length;
  const sum = (pick: (rating: Rating) => number | null) => played.reduce((total, { rating }) => total + (pick(rating!) ?? 0), 0);
  const minutes = sum((rating) => rating.minutes);
  const goals = sum((rating) => rating.goals);
  const assists = sum((rating) => rating.assists);
  const possibleMinutes = games.reduce((total, { event }) => total + (event.matchDuration ?? 90), 0);
  const scorers = goals + assists;
  return {
    games: games.length,
    appearances,
    minutes,
    possibleMinutes,
    goals,
    assists,
    appearanceRate: possibleMinutes ? Math.round((minutes / possibleMinutes) * 100) : 0,
    scorersPerGame: appearances ? roundGrade(scorers / appearances) : null,
    minutesPerGame: appearances ? Math.round(minutes / appearances) : 0,
    minutesPerScorer: scorers ? Math.round(minutes / scorers) : null,
  };
}

export interface ProfileFigures {
  readonly average: number | null;
  readonly gameAverage: number | null;
  readonly trainingAverage: number | null;
  readonly ratedEvents: number;
  readonly attendances: number;
  /** Letzte Note minus vorletzte, umgekehrt zur Rechnung: positiv = besser geworden. */
  readonly trend: number | null;
  /** Dieselbe Veränderung mit Zeitabstand und Skalenwechsel (SCRUM-265). */
  readonly lastStep: StepChange | null;
  readonly recentIntensity: number | null;
  /**
   * Entwicklung im Beobachtungszeitraum (Standard: laufende Saison) mit Mindestdaten und Unsicherheit (SCRUM-265);
   * Rechnung in development.ts.
   */
  readonly development: DevelopmentSummary;
  readonly best: GradedEvent | null;
  readonly games: GameStats;
}

export function profileFigures(items: readonly EventRating[], today: string, period: DevelopmentPeriodKey = 'season'): ProfileFigures {
  const graded = gradedEvents(items, today);
  const last = graded.at(-1)?.grade;
  const previous = graded.at(-2)?.grade;
  const recent = graded.slice(-3).map((entry) => entry.event.exertion);
  return {
    average: averageGrade(graded),
    gameAverage: averageGrade(graded.filter((entry) => entry.event.type === 'Spiel')),
    trainingAverage: averageGrade(graded.filter((entry) => entry.event.type === 'Training')),
    ratedEvents: graded.length,
    attendances: attendanceCount(items, today),
    trend: last !== undefined && previous !== undefined ? roundGrade(previous - last) : null,
    lastStep: lastStep(graded),
    recentIntensity: recent.length ? roundGrade(recent.reduce((sum, value) => sum + value, 0) / recent.length) : null,
    development: developmentSummary(graded, developmentPeriod(period, today, graded), today),
    best: graded.length ? graded.reduce((best, entry) => (entry.grade < best.grade ? entry : best), graded[0]) : null,
    games: gameStats(items, today),
  };
}

/** „2,3“, ohne Wert „–“; mit `signed` ein „+“ vor positiven Werten. */
export function numberLabel(value: number | null, options: { signed?: boolean } = {}): string {
  if (value === null) return '–';
  const text = String(value).replace('.', ',');
  return options.signed && value > 0 ? `+${text}` : text;
}

// Notendiagramm (Zeitachse, SCRUM-265) steht in grade-chart.ts; hier weiter exportiert für bestehende Importe.
export {
  type AxisTick,
  CHART_HEIGHT,
  CHART_WIDTH,
  type ChartGap,
  type ChartMarker,
  type ChartPoint,
  type GridLine,
  type PlotChart,
  type PlotOptions,
  type PlotPoint,
  type PlottedPoint,
  type TrendChart,
  noteWord,
  plotChart,
  trendChart,
} from './grade-chart';
