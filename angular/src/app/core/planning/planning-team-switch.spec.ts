import { TestBed } from '@angular/core/testing';
import { EventsService } from '../events/events.service';
import { base, finished, herbst, idle, saveBreak } from '../testing/breaks-setup';
import type { FakeFirebase } from '../testing/fake-firebase';
import { type How, hold, hows, leave, settled, signInTwoTeams } from '../testing/team-switch-setup';
import { SyncService } from '../shell/sync.service';
import { BreaksService } from './breaks.service';
import { PlanningService } from './planning.service';
import { seriesEventId } from './series-events';

/** SCRUM-523: Eine vor Teamwechsel oder Abmelden begonnene Serie oder Pause macht danach keinen weiteren Schritt. */
describe('Serien und Pausen brechen nach Teamwechsel und Abmelden ab', () => {
  let firebase: FakeFirebase;
  let planning: PlanningService;
  let breaks: BreaksService;
  const denied = { code: 'permission-denied' };
  const daily = { ...base, startDate: '2026-10-15', endDate: '2027-12-31' }; // 63 Dienstage = zwei Blöcke
  const WRITES = /^(save|delete|markSkipped)/;
  const writes = () => firebase.calls.filter((call) => WRITES.test(call));

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-14T12:00:00Z'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    firebase = await signInTwoTeams();
    planning = TestBed.inject(PlanningService);
    breaks = TestBed.inject(BreaksService);
    await open();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
  });

  /** Öffnet Planung und Termine wie die Planungsseite. */
  async function open() {
    planning.start();
    await vi.waitFor(() => expect(planning.load()).toBe('ready'));
    await TestBed.inject(EventsService).whenLoaded();
  }

  async function withSeries(draft = base) {
    planning.saveSeries(draft);
    await finished(planning);
    idle(planning);
    return planning.series()[0];
  }

  /** Meldungen zur Planung; ohne vorherigen Effektlauf darf nur noch das Leeren beim Verlassen kommen. */
  const messages = (run: { mock: { calls: unknown[][] } }, how: How) => run.mock.calls.filter(([value]) => how !== 'Teamwechsel ohne Effektlauf' || (value as { state: string }).state !== 'idle');

  /** Verlässt das Team, während `held` wartet, öffnet dort die Planung und lässt den alten Vorgang weiterlaufen. */
  async function leaveDuring(held: ReturnType<typeof hold>, how: How) {
    await held.reached();
    await leave[how]();
    if (how === 'Teamwechsel' || how === 'Wechsel hin und zurück') await open();
    const fail = vi.spyOn(TestBed.inject(SyncService), 'fail');
    const clearError = vi.spyOn(TestBed.inject(SyncService), 'clearError');
    const run = vi.spyOn(planning.run, 'set');
    firebase.calls.length = 0;
    held.release();
    await settled();
    await settled();
    expect(writes()).toEqual([]);
    expect(fail).not.toHaveBeenCalled();
    expect(clearError).not.toHaveBeenCalled();
    expect(messages(run, how)).toEqual([]);
  }

  describe('Serie speichern', () => {
    it('ohne Wechsel entstehen alle Termine in beiden Blöcken', async () => {
      await withSeries(daily);
      expect(firebase.calls.filter((call) => call.startsWith('saveEventsBatch'))).toEqual(['saveEventsBatch:50', 'saveEventsBatch:13']);
    });

    it.each(hows)('%s, während die Serie gespeichert wird: keine Termine geprüft oder angelegt', async (how) => {
      const held = hold(firebase.planning, 'saveSeries');
      planning.saveSeries(daily);
      await leaveDuring(held, how);
      expect(firebase.calls.some((call) => call.startsWith('findEventsWithRecords'))).toBe(false);
    });

    it.each(hows)('%s, während die Termine geprüft werden: nichts angelegt', async (how) => {
      const held = hold(firebase.events, 'findEventsWithRecords');
      planning.saveSeries(daily);
      await leaveDuring(held, how);
    });

    it.each(hows)('%s nach dem ersten Block: der zweite beginnt nicht', async (how) => {
      const held = hold(firebase.events, 'saveEventsBatch');
      planning.saveSeries(daily);
      await leaveDuring(held, how);
      expect(firebase.events.events.size).toBe(50);
    });

    it.each(['saveSeries', 'findEventsWithRecords', 'saveEventsBatch'] as const)('scheitert %s erst nach dem Wechsel, erscheint keine Meldung', async (method) => {
      const target = method === 'saveSeries' ? hold(firebase.planning, method, { error: denied }) : hold(firebase.events, method, { error: denied });
      planning.saveSeries(daily);
      await leaveDuring(target, 'Teamwechsel');
    });
  });

  it.each(hows)('Serie löschen, %s während des Entfernens: die Serie des neuen Teams bleibt', async (how) => {
    const saved = await withSeries();
    const held = hold(firebase.events, 'deleteUnratedEvents');
    planning.deleteSeries(saved.id);
    await leaveDuring(held, how);
    expect(firebase.planning.series[saved.id]).toBeDefined();
  });

  it.each(hows)('Prüfung vor dem Ändern einer Serie, %s: kein altes Ergebnis', async (how) => {
    const saved = await withSeries();
    const held = hold(firebase.events, 'findEventsWithRecords');
    const pending = planning.loadProtection(saved.id);
    await held.reached();
    await leave[how]();
    const set = vi.spyOn(planning.protection, 'set');
    held.release();
    await pending;
    expect(set).not.toHaveBeenCalled();
  });

  describe('Pausen', () => {
    it.each(hows)('Prüfung, %s: kein Ergebnis, der alte Dialog kann im neuen Team nichts speichern', async (how) => {
      await withSeries();
      const held = hold(firebase.events, 'findEventsWithRecords');
      const pending = breaks.checkBreak(herbst);
      await held.reached();
      await leave[how]();
      held.release();
      expect(await pending).toBeNull();
      expect(breaks.shownImpact(herbst)).toBeNull();
    });

    it.each(hows)('%s, während die Pause gespeichert wird: kein Training gelöscht', async (how) => {
      await withSeries();
      const impact = (await breaks.checkBreak(herbst))!;
      expect(impact.removals).toHaveLength(2);
      const held = hold(firebase.planning, 'saveBreak');
      expect(breaks.saveBreak(herbst, impact)).toEqual({});
      await leaveDuring(held, how);
    });

    it.each([1, 2].flatMap((call) => hows.map((how) => [how, call] as const)))('%s beim Löschen von Training %i: danach nichts gelöscht und kein Abschluss geschrieben', async (how, call) => {
      const saved = await withSeries();
      const impact = (await breaks.checkBreak(herbst))!;
      const held = hold(firebase.events, 'deleteEvent', { call });
      const lineup = vi.spyOn(firebase.lineup, 'deleteEventLineup');
      breaks.saveBreak(herbst, impact);
      await held.reached();
      await leave[how]();
      const run = vi.spyOn(planning.run, 'set');
      firebase.calls.length = 0;
      held.release();
      await settled();
      // Das begonnene Training wird samt Aufstellung im alten Team fertig gelöscht, sonst passiert nichts mehr.
      expect(writes()).toEqual([expect.stringMatching(/^deleteEventLineup:/)]);
      expect((lineup.mock.lastCall as unknown[])[1]).toBe('gast-a');
      expect(messages(run, how)).toEqual([]);
      expect(firebase.events.events.has(seriesEventId(saved.id, '2026-11-03'))).toBe(call === 1);
      expect(Object.values(firebase.planning.breaks)).toEqual([expect.objectContaining({ cleanup: [{ from: '2026-10-26', to: '2026-11-08' }] })]);
    });

    it.each(hows)('Pause löschen, %s während des Wiederanlegens: die Pause bleibt', async (how) => {
      await withSeries();
      await saveBreak(breaks, herbst);
      await finished(planning);
      idle(planning);
      const held = hold(firebase.events, 'saveEventsBatch');
      expect(breaks.deleteBreak(planning.breaks()[0].id)).toBe(true);
      await leaveDuring(held, how);
      expect(Object.keys(firebase.planning.breaks)).toHaveLength(1);
    });
  });
});
