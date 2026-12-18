import { eventFromDoc } from '../events/event';
import { ratingFromDoc } from '../ratings/rating';
import { IMPORT_WINDOW_DAYS, type OtherTeamSession, importCandidates, inputFromCandidate } from './extra-session-import';
import { type ExtraSession, extraSessionFromDoc } from './extra-sessions';

/** Einheiten aus dem eigenen anderen TeamKompass-Team übernehmen (SCRUM-274, PO-Antwort 3). */
describe('Übernahme aus dem anderen Team (SCRUM-274)', () => {
  const today = '2026-12-16';
  const game = (id: string, date: string, extra: Record<string, unknown> = {}) => eventFromDoc(id, { type: 'Spiel', title: 'Geheimer Titel', opponent: 'Gegner', date, exertion: 7, matchDuration: 80, ...extra });
  const training = (id: string, date: string) => eventFromDoc(id, { type: 'Training', title: 'Training', date, exertion: 5, durationMinutes: 75 });
  const sessions: OtherTeamSession[] = [
    { event: game('g1', '2026-12-14'), rating: ratingFromDoc({ attendance: 'present', minutes: 60 }), selfExertion: 8 },
    { event: training('t1', '2026-12-15'), rating: null, selfExertion: null },
    { event: training('t2', '2026-12-12'), rating: ratingFromDoc({ attendance: 'absent' }), selfExertion: null },
    { event: game('g0', '2026-11-20'), rating: ratingFromDoc({ attendance: 'present', minutes: 80 }), selfExertion: 6 },
    { event: training('t9', '2026-12-17'), rating: null, selfExertion: null },
  ];
  const imported = extraSessionFromDoc('OTHER__g1', {
    playerId: 'p1', date: '2026-12-14', kind: 'match', minutes: 60, exertion: 8, setting: 'second-team', originTeamId: 'OTHER', originEventId: 'g1', by: 'player', byUid: 'u1',
  }) as ExtraSession;

  it('bietet vergangene Termine der letzten 14 Tage mit Teilnahme (oder noch ohne Bewertung) an, neueste zuerst', () => {
    const list = importCandidates('OTHER', 'U19', sessions, [], today);
    expect(IMPORT_WINDOW_DAYS).toBe(14);
    expect(list.map((entry) => entry.originEventId)).toEqual(['t1', 'g1']);
  });

  it('nimmt die eigene Anstrengung von dort (keine zweite Abfrage) und die eingetragenen Minuten: 60 × 8 = 480', () => {
    const [, gameCandidate] = importCandidates('OTHER', 'U19', sessions, [], today);
    expect(gameCandidate).toMatchObject({ kind: 'match', minutes: 60, exertion: 8, exertionSource: 'self', date: '2026-12-14', teamLabel: 'U19' });
    expect(gameCandidate.minutes * gameCandidate.exertion).toBe(480);
  });

  it('ohne Bewertung und ohne eigene Angabe: geplante Dauer und Anstrengung des Trainerteams dort', () => {
    const [trainingCandidate] = importCandidates('OTHER', 'U19', sessions, [], today);
    expect(trainingCandidate).toMatchObject({ kind: 'training', minutes: 75, exertion: 5, exertionSource: 'team' });
  });

  it('markiert schon übernommene Einheiten (gleicher Ursprung), damit sie nicht doppelt kommen', () => {
    const list = importCandidates('OTHER', 'U19', sessions, [imported], today);
    expect(list.find((entry) => entry.originEventId === 'g1')?.imported).toBe(true);
    expect(list.find((entry) => entry.originEventId === 't1')?.imported).toBe(false);
  });

  it('übernimmt nur Datum, Art, Minuten, Anstrengung und Ursprung – keinen Titel, Gegner oder Note', () => {
    const [, gameCandidate] = importCandidates('OTHER', 'U19', sessions, [], today);
    const input = inputFromCandidate(gameCandidate);
    expect(input).toEqual({ date: '2026-12-14', kind: 'match', minutes: 60, exertion: 8, setting: 'second-team', originTeamId: 'OTHER', originEventId: 'g1' });
    expect(JSON.stringify(input)).not.toContain('Geheimer');
  });
});
