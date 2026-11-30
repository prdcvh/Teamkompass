/**
 * Teamanalyse: Auswertungen über alle Events und Spieler. Rechnet wie die bisherige App
 * (Alt-App app.js: teamStats, teamAverageGradeForEvent, birthQuarterCounts, positionCoverage,
 * trainingFocusCounts, renderTeamAnalysis). Noten sind Schulnoten: kleiner ist besser.
 */
import { type TeamEvent, TRAINING_FOCUSES } from '../events/event';
import { type Player, parsePositions } from '../player/player';
import { type PlotChart, plotChart } from '../profile/profile';
import { evaluableGrade } from '../ratings/evaluable';
import { type Rating, roundGrade } from '../ratings/rating';
import { type RatingsByEvent, type TeamRecord, teamRecord } from '../team/team';

/**
 * Durchschnittsnote eines Events über alle Spieler mit auswertbarer Note (SCRUM-261, `evaluableGrade`: Event mit
 * gültigem Datum bis `today`, Anwesenheit „Anwesend“/„Teilweise“); sonst null. Künftige, undatierte Events und noch
 * offene Bewertungen ergeben keine Teamnote.
 */
export function eventTeamGrade(event: TeamEvent, ratings: ReadonlyMap<string, Rating> | undefined, today: string): number | null {
  const grades: number[] = [];
  for (const rating of ratings?.values() ?? []) {
    const grade = evaluableGrade(event, rating, today);
    if (grade !== null) grades.push(grade);
  }
  return grades.length ? roundGrade(grades.reduce((sum, grade) => sum + grade, 0) / grades.length) : null;
}

export interface TeamStats {
  /** Spiele bis heute (Datum heute oder früher). */
  readonly games: number;
  /** Kommende Spiele (Datum nach heute); Spiele ohne Datum zählen nirgends. */
  readonly gamesPlanned: number;
  /** Bilanz nur aus Spielen bis heute. */
  readonly record: TeamRecord;
  /** Mittel der Event-Durchschnitte von Events bis heute; null ohne Noten. */
  readonly avgGrade: number | null;
  /**
   * Anteil „Anwesend“/„Teilweise“ an allen gesetzten Anwesenheiten (ohne „Offen“ und „Nicht im Kader“)
   * von Events bis heute, in Prozent. Im Voraus vorbelegtes „Fehlt“ (Verletzung/Abwesenheit) bei kommenden
   * Events zählt nicht.
   */
  readonly attendanceRate: number;
  /** Ø Anstrengung der Events bis heute; null ohne solche Events. */
  readonly avgIntensity: number | null;
}

/**
 * Event hat schon stattgefunden (Datum heute oder früher; `today` als JJJJ-MM-TT, lokaler Kalendertag).
 * Einheitliche Grenze „bis heute“ der ganzen Teamanalyse (wie im Spielerprofil): Events ohne Datum zählen nicht.
 */
export function isPastOrToday(event: TeamEvent, today: string): boolean {
  return !!event.date && event.date <= today;
}

export function teamStats(events: readonly TeamEvent[], ratings: RatingsByEvent, today: string): TeamStats {
  const past = events.filter((event) => isPastOrToday(event, today));
  const eventGrades = past.map((event) => eventTeamGrade(event, ratings.get(event.id), today)).filter((grade): grade is number => grade !== null);
  const attendances = past
    .flatMap((event) => [...(ratings.get(event.id)?.values() ?? [])].map((rating) => rating.attendance))
    .filter((attendance) => attendance !== 'excluded' && attendance !== 'open');
  const attended = attendances.filter((attendance) => attendance === 'present' || attendance === 'limited').length;
  return {
    games: past.filter((event) => event.type === 'Spiel').length,
    gamesPlanned: events.filter((event) => event.type === 'Spiel' && !!event.date && event.date > today).length,
    record: teamRecord(past, today),
    avgGrade: eventGrades.length ? roundGrade(eventGrades.reduce((sum, grade) => sum + grade, 0) / eventGrades.length) : null,
    attendanceRate: attendances.length ? Math.round((attended / attendances.length) * 100) : 0,
    avgIntensity: past.length ? roundGrade(past.reduce((sum, event) => sum + event.exertion, 0) / past.length) : null,
  };
}

export type Quarter = 'Q1' | 'Q2' | 'Q3' | 'Q4';

/** Geborene Spieler je Quartal (Januar–März = Q1); Spieler ohne gültiges Datum fehlen. */
export function birthQuarterCounts(players: readonly Player[]): Record<Quarter, number> {
  const counts: Record<Quarter, number> = { Q1: 0, Q2: 0, Q3: 0, Q4: 0 };
  for (const player of players) {
    const month = Number(player.birthdate.slice(5, 7));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(player.birthdate) || month < 1 || month > 12) continue;
    counts[`Q${Math.floor((month - 1) / 3) + 1}` as Quarter] += 1;
  }
  return counts;
}

/** Spieler je Position (ein Spieler kann mehrere Positionen abdecken), meiste zuerst, dann alphabetisch. */
export function positionCoverage(players: readonly Player[]): [string, number][] {
  const coverage = new Map<string, number>();
  for (const player of players) {
    for (const position of parsePositions(player.positions)) coverage.set(position, (coverage.get(position) ?? 0) + 1);
  }
  return [...coverage].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
}

/** Positionen, die höchstens ein Spieler abdeckt (höchstens `limit`). */
export function thinPositions(coverage: readonly [string, number][], limit = 6): string[] {
  return coverage.filter(([, count]) => count <= 1).map(([position]) => position).slice(0, limit);
}

/**
 * Trainingseinheiten je Spielphase; Einheiten ohne Angabe zählen zu „Eigener Ballbesitz“.
 * Nur bereits stattgefundene Trainings (Datum heute oder früher, `today` als JJJJ-MM-TT) zählen.
 */
export function trainingFocusCounts(events: readonly TeamEvent[], today: string): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(TRAINING_FOCUSES.map((focus) => [focus, 0]));
  for (const event of events) {
    if (event.type !== 'Training' || !isPastOrToday(event, today)) continue;
    const focus = event.trainingFocus || TRAINING_FOCUSES[0];
    counts[focus] = (counts[focus] ?? 0) + 1;
  }
  return counts;
}

/** Teamnote je Event bis heute (älteste links); Spiele und Trainings sind unterscheidbar (`kind`). */
export function teamTrend(events: readonly TeamEvent[], ratings: RatingsByEvent, today: string): PlotChart {
  const points = events
    .filter((event) => isPastOrToday(event, today))
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'de'))
    .map((event) => ({ event, grade: eventTeamGrade(event, ratings.get(event.id), today) }))
    .filter((entry): entry is { event: TeamEvent; grade: number } => entry.grade !== null)
    .map(({ event, grade }) => ({
      grade,
      label: event.date.slice(5),
      title: `${event.title}: Ø Note ${String(grade).replace('.', ',')}`,
      kind: event.type,
      date: event.date,
    }));
  return plotChart(points);
}
