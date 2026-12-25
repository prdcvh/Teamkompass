import { TestBed } from '@angular/core/testing';
import { LOAD_NOW, type LoadSetup, extraDoc, setupLoad, wellnessDoc } from '../testing/load-setup';
import type { Role } from '../auth/role';
import { SelfReportsService } from '../self-report/self-reports.service';
import { type LoadState, LoadAssessmentService } from './load-assessment.service';
import { loadGuidance } from './load-guidance';

/** Trainer und Spieler laden aus denselben Quellen und kommen zum selben Ergebnis (SCRUM-554). */
describe('LoadAssessmentService', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(LOAD_NOW);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.useRealTimers());

  async function stateFor(role: Role, setup: LoadSetup = {}, until: LoadState['kind'] = 'ready') {
    TestBed.resetTestingModule();
    const { player, firebase } = setupLoad(role, setup);
    const service = TestBed.inject(LoadAssessmentService);
    const read = () => service.state(player, LOAD_NOW);
    await vi.waitFor(() => {
      TestBed.tick();
      expect(read().kind).toBe(until);
    });
    return { firebase, service, read };
  }
  const ready = (state: LoadState) => {
    if (state.kind !== 'ready') throw new Error(state.kind);
    return state.assessment;
  };

  const SAME: [string, LoadSetup, string][] = [
    ['ruhige Wochen', {}, 'nothing'],
    ['harte Einheiten dicht', { sessions: { 1: 1, 3: 8, 4: 8 } }, 'hard-sessions'],
    ['eigene Anstrengung statt Trainerwert', { mutate: (f) => [3, 4].forEach((day) => {
      f.events.events.set(`t${day}`, { ...f.events.events.get('t4')!, date: day === 3 ? '2026-11-01' : '2026-10-31' });
      f.ratings.ratings.set(`t${day}`, new Map([['p1', { attendance: 'present', playerId: 'p1', minutes: 90 }]]));
      f.selfReports.set('p1', 'selfReports', `t${day}`, { playerId: 'p1', eventId: `t${day}`, date: day === 3 ? '2026-11-01' : '2026-10-31', exertion: 9, by: 'player' });
    }) }, 'hard-sessions'],
    ['Schmerzen im Befinden', { mutate: (f) => f.selfReports.set('p1', 'wellness', 't1', wellnessDoc(1, 5, { complaint: 'pain', painArea: 'knee', painLevel: 5 })) }, 'complaint'],
    ['Einheiten außerhalb des Teams', { mutate: (f) => [1, 2, 3].forEach((day) => f.extraSessions.set('p1', `x${day}`, extraDoc(day, 120, 6))) }, 'spike'],
    ['fehlende Anwesenheit', { mutate: (f) => ['t1', 't4'].forEach((id) => f.ratings.ratings.delete(id)) }, 'week'],
    ['widerrufene Einwilligung', { consent: 'revoked', mutate: (f) => {
      f.selfReports.set('p1', 'wellness', 't1', wellnessDoc(1, 2, { complaint: 'pain', painArea: 'knee', painLevel: 5 }));
      f.extraSessions.set('p1', 'x1', extraDoc(1, 120, 9));
    } }, 'nothing'],
  ];

  it.each(SAME)('%s: Trainer, Spieler und Eltern bekommen dieselbe Rechnung, Stufe und Begründung', async (_, setup, key) => {
    const [trainer, player, parent] = [ready((await stateFor('trainer', setup)).read()), ready((await stateFor('player', setup)).read()), ready((await stateFor('parent', setup)).read())];
    expect(player).toEqual(trainer);
    expect(parent).toEqual(trainer);
    const shown = loadGuidance(player, 'player');
    expect(shown.reason.key).toBe(key);
    expect([shown.status, shown.reason.key]).toEqual([loadGuidance(trainer, 'trainer').status, loadGuidance(trainer, 'trainer').reason.key]);
  });

  it('Einheiten außerhalb des Teams noch nicht geladen: keine Stufe, gemeldete Schmerzen stehen schon da', async () => {
    const { read } = await stateFor('player', {
      mutate: (f) => {
        f.selfReports.set('p1', 'wellness', 't1', wellnessDoc(1, 5, { complaint: 'pain', painArea: 'knee', painLevel: 5 }));
        vi.spyOn(f.extraSessions, 'watchExtraSessions').mockReturnValue(new Promise(() => undefined));
      },
    }, 'loading');
    await vi.waitFor(() => {
      TestBed.tick();
      expect(read()).toMatchObject({ kind: 'loading', complaint: { state: 'reported' } });
    });
    expect(read()).not.toHaveProperty('assessment');
  });

  it('Zusatzdaten nicht lesbar: „nicht geladen“ ohne Stufe', async () => {
    const { read } = await stateFor('player', { mutate: (f) => (f.records.watchPlayerRecordsError = { code: 'unavailable' }) }, 'failed');
    expect(read()).toEqual({ kind: 'failed', complaint: null });
  });

  it.each([
    ['wellness', (f: Parameters<NonNullable<LoadSetup['mutate']>>[0]) => f.selfReports.watchErrors.set('wellness', { code: 'unavailable' })],
    ['own', (f) => f.selfReports.watchErrors.set('selfReports', { code: 'unavailable' })],
    ['extra', (f) => f.extraSessions.watchErrors.set('p1', { code: 'unavailable' })],
  ] satisfies [string, NonNullable<LoadSetup['mutate']>][])('%s nicht geladen: keine Entwarnung; ein neuer Versuch lädt nur das Fehlende', async (source, mutate) => {
    const { read, service, firebase } = await stateFor('player', { mutate: mutate as LoadSetup['mutate'] });
    expect(ready(read()).failed).toEqual([source]);
    expect(loadGuidance(ready(read()), 'player').status).toBe('insufficient');

    firebase.selfReports.watchErrors.clear();
    firebase.extraSessions.watchErrors.clear();
    const reports = TestBed.inject(SelfReportsService).reports;
    const before = reports();
    const calls = firebase.calls.length;
    service.retry();
    await vi.waitFor(() => {
      TestBed.tick();
      expect(ready(read()).failed).toEqual([]);
    });
    expect(loadGuidance(ready(read()), 'player').status).toBe('continue');
    expect(firebase.calls.slice(calls).filter((call) => call.startsWith('watchRating') || call.startsWith('watchEvents'))).toEqual([]);
    if (source !== 'own') expect(reports()).toBe(before);
  });
});
