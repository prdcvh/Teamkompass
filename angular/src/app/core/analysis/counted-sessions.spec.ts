import { describe, expect, it } from 'vitest';
import { comparisonFromTeam, playerAttendanceRate } from '../club/club-comparison';
import { playerSummaries } from '../club/club-overview';
import type { TeamEvent } from '../events/event';
import { opponentRecord } from '../opponents/opponent';
import type { Player } from '../player/player';
import { type EventRating, attendanceCount, availability, gameStats, profileFigures } from '../profile/profile';
import { profileReportHtml } from '../profile/profile-report';
import { buildSeasonReport } from '../profile/season-report';
import { type Attendance, BLANK_RATING, type Rating } from '../ratings/rating';
import { buildScoutProfiles, scoutViewFromDocs } from '../scout/scout-profile';
import { buildPlayerStats, ratingsFromPlayerStats } from '../team/player-stats';
import { type PlayerData, dashboardFigures, itemsFor, leaders } from '../team/team';
import { teamStats, teamTrend, trainingFocusCounts } from './analysis';
import { developmentView } from './development-view';
import { duplicateSessions } from './risk';

/** Doppelt eingetragene Termine zählen in Spielstatistik, Anwesenheit und Noten nur einmal (SCRUM-497, Regel aus SCRUM-454). */
const TODAY = '2026-10-16';
const GRADES = { effort: 2, technique: 2, tactics: 2, comprehension: 2 } as const;

const player: Player = {
  id: 'p', name: 'Testspieler', positions: ['ST'], number: 9, birthdate: '2012-03-01', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '',
};

function game(id: string, change: Partial<TeamEvent> = {}): TeamEvent {
  return {
    id, type: 'Spiel', title: 'Spiel', date: '2026-10-15', startTime: '15:00', exertion: 8, matchDuration: 70, durationMinutes: null, opponent: 'Gegner', goalsFor: null, goalsAgainst: null, trainingFocus: '', ...change,
  } as TeamEvent;
}
const training = (id: string, change: Partial<TeamEvent> = {}) =>
  game(id, { type: 'Training', title: 'Training', matchDuration: null, durationMinutes: 90, opponent: '', trainingFocus: 'Umschalten', ...change });

const rated = (attendance: Attendance, change: Partial<Rating> = {}): Rating => ({ ...BLANK_RATING, attendance, ...change });
const item = (event: TeamEvent, rating: Rating | null): EventRating => ({ event, rating });
const ratingsOf = (items: readonly EventRating[], playerId = 'p') => new Map(items.map(({ event, rating }) => [event.id, new Map(rating ? [[playerId, rating]] : [])]));
const dataOf = (items: readonly EventRating[]): PlayerData => ({ player, items, absences: [], measurements: [] });
const both = <T>(items: readonly T[]): (readonly T[])[] => [items, [...items].reverse()];

/** Dasselbe Spiel doppelt angelegt und beide Male gleich ausgefüllt. */
const full = rated('present', { ...GRADES, minutes: 60, goals: 2, assists: 1 });
const doubled = [item(game('a', { goalsFor: 3, goalsAgainst: 1 }), full), item(game('b', { goalsFor: 3, goalsAgainst: 1 }), full)];

describe('Doppelt eingetragene Termine in Statistik und Anwesenheit (SCRUM-497)', () => {
  it('Spielerprofil: Spiele, Einsätze, Minuten, Tore, Teilnahmen und Noten zählen einmal', () => {
    expect(gameStats(doubled, TODAY)).toMatchObject({ games: 1, appearances: 1, minutes: 60, possibleMinutes: 70, goals: 2, assists: 1 });
    expect(profileFigures(doubled, TODAY)).toMatchObject({ attendances: 1, ratedEvents: 1, average: 2 });
    expect(availability(doubled, TODAY)[0]).toMatchObject({ display: '1/1', percent: 100 });
  });

  it('einmal anwesend, einmal gefehlt oder nicht im Kader: die Teilnahme zählt, wie bei der Belastung', () => {
    for (const other of ['absent', 'excluded'] as const) {
      for (const items of both([item(game('a'), rated(other)), item(game('b'), full)])) {
        expect(availability(items, TODAY).map((row) => row.display)).toEqual(['1/1', '0/1', '0/1', '0/1']);
        expect(gameStats(items, TODAY)).toMatchObject({ games: 1, appearances: 1, minutes: 60, goals: 2 });
        expect(duplicateSessions(items).dropped.size).toBe(0);
      }
    }
    for (const items of both([item(game('a'), rated('absent')), item(game('b'), rated('excluded'))])) {
      expect(availability(items, TODAY).map((row) => row.display)).toEqual(['0/1', '0/1', '1/1', '0/1']);
    }
  });

  it('einmal ausgefüllt, einmal leer: der leere Eintrag nimmt nichts weg', () => {
    for (const empty of [null, rated('open')]) {
      for (const items of both([item(game('a'), empty), item(game('b'), full)])) {
        expect(gameStats(items, TODAY)).toMatchObject({ games: 1, minutes: 60, goals: 2 });
        expect(attendanceCount(items, TODAY)).toBe(1);
      }
    }
    // Nur „Anwesend“ gesetzt: der Eintrag hat (geschätzt 70 Min.) die höhere Belastung, Minuten, Tore und Note stehen im anderen.
    for (const items of both([item(game('a'), rated('present')), item(game('b'), full)])) {
      expect(gameStats(items, TODAY)).toMatchObject({ games: 1, appearances: 1, minutes: 60, goals: 2, assists: 1 });
      expect(profileFigures(items, TODAY)).toMatchObject({ ratedEvents: 1, average: 2, attendances: 1 });
    }
  });

  it('beide unterschiedlich ausgefüllt: es zählt der Eintrag, der auch in der Belastung zählt', () => {
    const less = rated('present', { effort: 4, technique: 4, tactics: 4, comprehension: 4, minutes: 30, goals: 1, assists: 0 });
    for (const items of both([item(game('a'), less), item(game('b'), full)])) {
      expect([...duplicateSessions(items).dropped].map((entry) => entry.event.id)).toEqual(['a']);
      expect(gameStats(items, TODAY)).toMatchObject({ games: 1, minutes: 60, goals: 2 });
      expect(profileFigures(items, TODAY).average).toBe(2);
    }
  });

  it('nichts Echtes verschwindet: ohne Uhrzeit, andere Uhrzeit, andere Art, anderer Tag oder anderer Gegner zählen beide', () => {
    const count = (a: TeamEvent, b: TeamEvent) => attendanceCount([item(a, full), item(b, full)], TODAY);
    expect(count(game('a', { startTime: null }), game('b', { startTime: null }))).toBe(2);
    expect(count(game('a'), game('b', { startTime: '17:00' }))).toBe(2);
    expect(count(game('a'), training('b'))).toBe(2);
    expect(count(game('a'), game('b', { date: '2026-10-14' }))).toBe(2);
    const tournament = [item(game('a', { opponent: 'SV Nord' }), full), item(game('b', { opponent: 'FC Süd' }), full)];
    expect(gameStats(tournament, TODAY)).toMatchObject({ games: 2, minutes: 120, goals: 4 });
    expect(teamStats(tournament.map((entry) => entry.event), ratingsOf(tournament), TODAY).games).toBe(2);
  });

  it('Teamanalyse und Startseite: Spiele, Bilanz, Teilnahmequote, Trainings und Teamform zählen einmal', () => {
    const items = [...doubled, item(training('t1'), rated('present')), item(training('t2'), rated('absent')), item(training('t3', { date: '2026-10-14' }), rated('absent'))];
    const events = [...items.map((entry) => entry.event), game('f1', { date: '2026-10-20' }), game('f2', { date: '2026-10-20' })];
    const stats = teamStats(events, ratingsOf(items), TODAY);
    expect(stats).toMatchObject({ games: 1, gamesPlanned: 1, attendanceRate: 67, record: { wins: 1, goalsFor: 3, goalsAgainst: 1 } });
    expect(trainingFocusCounts(events, TODAY)['Umschalten']).toBe(2);
    expect(teamTrend(events, ratingsOf(items), TODAY).points).toHaveLength(1);
    expect(dashboardFigures([dataOf(items)], events, TODAY)).toMatchObject({ events: 4, record: { wins: 1, goalsFor: 3 } });
    expect(leaders([dataOf(items)], 3, TODAY)[0]).toMatchObject({ events: 2, recent: [2] });
    // Dieselbe Quote je Spieler und im Vereinsvergleich.
    expect(playerAttendanceRate(items, TODAY)).toBe(67);
    const comparison = comparisonFromTeam('Team', [dataOf(items)], events, ratingsOf(items), TODAY);
    expect(comparison.team).toMatchObject({ games: 1, trainings: 2, attendanceRate: 67 });
    expect(comparison.players[0]).toMatchObject({ rated: 1, attendanceRate: 67 });
  });

  it('Ergebnis oder Bewertungen nur im anderen Eintrag: Bilanz und Teamquote verlieren nichts', () => {
    const events = [game('a', { exertion: 9 }), game('b', { goalsFor: 2, goalsAgainst: 0 })];
    const ratings = new Map([
      ['a', new Map([['p', rated('present')]])],
      ['b', new Map([['q', rated('absent')]])],
    ]);
    for (const list of both(events)) {
      expect(teamStats(list, ratings, TODAY)).toMatchObject({ games: 1, attendanceRate: 50, record: { wins: 1, goalsFor: 2 } });
    }
    const opponent = { id: 'g', name: 'Gegner' } as Parameters<typeof opponentRecord>[0];
    expect(opponentRecord(opponent, doubled.map((entry) => entry.event), [opponent], TODAY)).toMatchObject({ wins: 1, goalsFor: 3 });
  });

  it('Entwicklungsansicht: Einsatzminuten und Spiele-Plätze einmal', () => {
    const view = developmentView({
      players: [player], data: new Map(), events: doubled.map((entry) => entry.event), ratings: ratingsOf(doubled), filter: { from: '2026-07-01', to: TODAY, cohort: 'all' }, today: TODAY,
    });
    expect(view.games).toBe(1);
    expect(view.total).toMatchObject({ minutes: 60, gameSlots: 1 });
  });

  it('gespeicherte Zusammenfassungen (SCRUM-201), Vereinsübersicht und Scout-Sicht liefern dieselben Zahlen', () => {
    const events = doubled.map((entry) => entry.event);
    const docs = [...buildPlayerStats(events.map((event) => event.id), ratingsOf(doubled))].map(([id, data]) => ({ id, data: data as unknown as Record<string, unknown> }));
    expect(Object.keys(docs[0].data['events'] as object)).toEqual(['a', 'b']);
    expect(gameStats(itemsFor('p', events, ratingsFromPlayerStats(docs, events)), TODAY)).toMatchObject({ games: 1, minutes: 60 });
    expect(playerSummaries(docs, events, TODAY).get('p')).toEqual({ appearances: 1, goals: 2, assists: 1, average: 2 });
    const scout = scoutViewFromDocs([...buildScoutProfiles([player], events, ratingsOf(doubled))].map(([id, data]) => ({ id, data: data as unknown as Record<string, unknown> })));
    expect(profileFigures(scout.items.get('p')!, TODAY)).toMatchObject({ attendances: 1, ratedEvents: 1, games: { games: 1, minutes: 60, goals: 2 } });
  });

  it('Berichte: Profilbericht und Saisonbericht zählen einmal', () => {
    const html = profileReportHtml({ teamName: 'Team', player, items: doubled, absences: [], today: TODAY });
    expect(html).toContain('<span>Spiele</span><strong>1/1</strong>');
    expect(html).toContain('<span>Tore + Vorlagen</span><strong>2 + 1</strong>');
    const report = buildSeasonReport({
      teamName: 'Team', teamLabel: 'U14', player, items: doubled, plans: [], absences: [], paths: [], progress: {} as never, scale: 'grades', comment: '', includeHealth: false, from: '2026-07-01', to: TODAY, today: TODAY,
    });
    expect(report.attendance).toMatchObject({ counted: 1, took: 1, games: 1 });
    expect(report.months[0].events).toBe(1);
  });
});
