import { describe, expect, it } from 'vitest';
import type { TeamEvent } from '../events/event';
import type { Player } from '../player/player';
import type { EventRating } from '../profile/profile';
import { type Attendance, BLANK_RATING } from '../ratings/rating';
import type { ExtraSession } from './extra-sessions';
import { loadReportHtml } from './load-report-html';
import { buildLoadReport } from './load-report';
import { countedItems, countedSchedule } from './counted-sessions';
import { countedSessions, duplicateSessions, injuryRisk, loadSpike, playerLoadCurve } from './risk';

/** Doppelt eingetragene Termine zählen in der Belastung nur einmal (SCRUM-454). */
const TODAY = '2026-10-16';
const NOW = new Date('2026-10-16T15:30:00');
const MATCH_DAY = '2026-10-15';

const player: Player = {
  id: 'p', name: 'Testspieler', positions: ['ST'], number: 9, birthdate: '2012-03-01', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '',
};

/** Spiel am Vortag, 15:00 Uhr, 70 Minuten eingetragen, Anstrengung 8 (= 560). */
function game(id: string, change: Partial<TeamEvent> = {}, minutes: number | null = 70, attendance: Attendance = 'present'): EventRating {
  const event = {
    id, type: 'Spiel', title: 'Spiel', date: MATCH_DAY, startTime: '15:00', exertion: 8, matchDuration: 70, durationMinutes: null, opponent: 'Gegner', ...change,
  } as TeamEvent;
  return { event, rating: { ...BLANK_RATING, attendance, minutes } };
}

const load = (...items: EventRating[]) => injuryRisk(player, items, [], [], NOW).load;
const signal = (...items: EventRating[]) => injuryRisk(player, items, [], [], NOW).signals.find((entry) => entry.key === 'duplicate-entry');

describe('Doppelt eingetragene Termine in der Belastung (SCRUM-454)', () => {
  it('gleiches Datum, gleiche Uhrzeit, gleiche Art: zählt nur einmal und wird angezeigt', () => {
    const items = [game('a'), game('b')];
    const risk = injuryRisk(player, items, [], [], NOW);
    expect([risk.load, risk.teamLoad, risk.recentEvents]).toEqual([560, 560, 1]);
    expect(loadSpike(items, TODAY).acute).toBe(560);
    expect(playerLoadCurve(items, TODAY).reduce((sum, point) => sum + point.load, 0)).toBe(560);
    expect(risk.coverage.sessions).toBe(1);
    expect(signal(...items)).toMatchObject({ role: 'info', label: 'Möglicher Doppeleintrag (Spiel am 15.10.2026, 15:00 Uhr): nur einmal gezählt' });
    expect(risk.signalStage).toBe('continue');
  });

  it('unterschiedliche Minuten oder Anstrengung: der höhere Belastungswert zählt, egal in welcher Reihenfolge', () => {
    for (const [other, expected] of [
      [game('b', {}, 40), 560],
      [game('b', { exertion: 9 }), 630],
      [game('b', { exertion: 3 }, 90, 'limited'), 560],
    ] as const) {
      expect(load(game('a'), other)).toBe(expected);
      expect(load(other, game('a'))).toBe(expected);
    }
  });

  it('nichts Echtes verschwindet: ohne Uhrzeit, andere Uhrzeit, andere Art, anderer Tag oder anderer Gegner zählen beide', () => {
    expect(load(game('a', { startTime: null }), game('b', { startTime: null }))).toBe(1120);
    expect(load(game('a'), game('b', { startTime: null }))).toBe(1120);
    expect(load(game('a'), game('b', { startTime: '17:00' }))).toBe(1120);
    expect(load(game('a'), game('b', { type: 'Training', durationMinutes: 70, matchDuration: null, opponent: '' }))).toBe(1120);
    expect(load(game('a'), game('b', { date: '2026-10-14' }))).toBe(1120);
    expect(signal(game('a'), game('b', { startTime: '17:00' }))).toBeUndefined();
    // Turnier mit gleicher „Anstoßzeit“: verschiedene Gegner sind zwei Spiele – beide zählen, der Trainer sieht den Hinweis.
    const tournament = [game('a', { opponent: 'SV Nord' }), game('b', { opponent: 'FC Süd' })];
    expect(load(...tournament)).toBe(1120);
    expect(signal(...tournament)?.label).toBe('Gleiche Anstoßzeit, verschiedene Gegner (Spiel am 15.10.2026, 15:00 Uhr): alle gezählt');
    expect(load(game('a'), game('b', { opponent: ' gegner ' }))).toBe(560);
    expect(load(game('a'), game('b', { opponent: '' }))).toBe(560);
  });

  it('nur die Teilnahme zählt: „gefehlt“ beim zweiten Eintrag nimmt nichts weg', () => {
    const items = [game('a', {}, null, 'absent'), game('b')];
    expect(load(...items)).toBe(560);
    expect(signal(...items)).toBeUndefined();
  });

  it('Einheiten außerhalb des Teams fallen durch die Regel nicht weg', () => {
    const extra: ExtraSession = {
      id: 'x', playerId: 'p', date: MATCH_DAY, kind: 'match', minutes: 60, exertion: 5, setting: 'selection', originTeamId: null, originEventId: null, by: 'trainer', byUid: 't', createdAt: null, updatedAt: null,
    };
    const risk = injuryRisk(player, [game('a'), game('b')], [], [], NOW, null, [extra]);
    expect([risk.load, risk.teamLoad, risk.extraLoad]).toEqual([860, 560, 300]);
  });

  it('„zwei sehr harte Einheiten“ sieht weiter beide Einträge: die höhere Anstrengung geht nicht verloren', () => {
    // Der Eintrag mit 90 Min. × 6 hat die höhere Belastung, der mit 60 Min. × 8 die höhere Anstrengung.
    const items = [game('a', { exertion: 6, matchDuration: 90 }, 90), game('b', { exertion: 8 }, 60), game('c', { date: '2026-10-14' })];
    const risk = injuryRisk(player, items, [], [], NOW);
    expect(risk.load).toBe(540 + 560);
    expect(risk.signals.map((entry) => entry.key)).toContain('hard-sessions');
  });

  it('Belastungsprotokoll: beide Zeilen bleiben sichtbar, Summen und Wochen zählen einmal', () => {
    const report = buildLoadReport({
      teamName: 'Team', player, items: [game('a'), game('b', {}, 40)], absences: [], measurements: [], includeHealth: true, from: '2026-09-19', to: TODAY, today: TODAY, createdBy: 'Trainer',
    });
    expect(report.rows.map((row) => [row.load, row.duplicate])).toEqual([[560, false], [null, true]]);
    expect(report.totals).toMatchObject({ sessions: 1, minutes: 70, load: 560 });
    expect(report.weeks.at(-1)).toMatchObject({ load: 560, sessions: 1 });
    expect(report.assessment.load).toBe(560);
    const html = loadReportHtml(report);
    expect(html).toContain('doppelt, zählt nicht');
    expect(html).toContain('Möglicher Doppeleintrag (Spiel am 15.10.2026, 15:00 Uhr)');
  });
});

describe('Spiel ohne Gegner neben verschiedenen Gegnern (SCRUM-510)', () => {
  const nord = game('nord', { opponent: 'SV Nord' }, 40);
  const sued = game('sued', { opponent: 'FC Süd' }, 30);
  const ohne = game('ohne', { opponent: '' }, 90);
  const ids = (items: Iterable<EventRating>) => [...items].map((item) => item.event.id).sort();

  it.each([[[ohne, nord, sued]], [[nord, ohne, sued]], [[sued, nord, ohne]]])('beide Gegner zählen, auch wenn der Eintrag ohne Gegner die höchste Belastung hat', (items) => {
    const { dropped, replacedBy, slots } = duplicateSessions(items);
    expect(ids(dropped)).toEqual(['ohne']);
    expect(replacedBy.get(ohne)).toBe(nord);
    expect(slots.map((slot) => slot.merged)).toEqual([true]);
    expect(load(...items)).toBe(320 + 240);
    expect(ids(countedItems(items))).toEqual(['nord', 'sued']);
  });

  it('zweimal gegen A, einmal gegen B, einmal ohne Gegner: je Gegner einmal, der mit der höchsten Belastung', () => {
    const items = [ohne, game('nord2', { opponent: ' sv nord ' }, 20), nord, sued];
    expect(ids(countedSessions(items))).toEqual(['nord', 'sued']);
    expect(ids(countedItems(items))).toEqual(['nord', 'sued']);
  });

  it('bei nur einem eingetragenen Gegner zählt weiter der Eintrag mit der höchsten Belastung', () => {
    expect(ids(countedSessions([nord, ohne]))).toEqual(['ohne']);
    expect(ids(countedItems([nord, ohne]))).toEqual(['ohne']);
  });

  it.each(['present', 'absent', 'excluded', 'open'] as const)('Belastung und Statistik zählen dieselben Teilnahmen, auch wenn ein Gegner „%s“ ist', (attendance) => {
    const items = [ohne, nord, game('sued', { opponent: 'FC Süd' }, null, attendance)];
    const played = (list: readonly EventRating[]) => ids(list.filter(({ rating }) => rating!.attendance === 'present'));
    expect(played(countedItems(items))).toEqual(played(countedSessions(items)));
  });

  it('Teilnahme steht nur beim Eintrag ohne Gegner: sie geht nicht in einer Fehlzeit unter', () => {
    const items = [ohne, game('nord', { opponent: 'SV Nord' }, null, 'absent'), game('sued', { opponent: 'FC Süd' }, null, 'excluded')];
    expect(ids(countedSessions(items))).toEqual(['nord', 'ohne', 'sued']);
    expect(ids(countedItems(items))).toEqual(['nord', 'ohne', 'sued']);
  });

  it.each(['nord', 'sued'])('Teamzahlen wie im Spielerprofil, wenn er nur eines der beiden Spiele gespielt hat (%s)', (missed) => {
    const items = [ohne, nord, sued].map((item) => (item.event.id === missed ? { event: item.event, rating: { ...item.rating!, attendance: 'absent' as const } } : item));
    const ratings = new Map(items.map(({ event, rating }) => [event.id, new Map([['p', rating!]])]));
    const team = countedSchedule(items.map((item) => item.event), ratings);
    expect(team.events.map((event) => event.id).sort()).toEqual(['nord', 'sued']);
    const attendance = team.events.map((event) => [event.id, team.ratings.get(event.id)!.get('p')!.attendance]).sort();
    expect(attendance).toEqual(countedItems(items).map(({ event, rating }) => [event.id, rating!.attendance]).sort());
    expect(team.ratings.has('ohne')).toBe(false);
  });
});
