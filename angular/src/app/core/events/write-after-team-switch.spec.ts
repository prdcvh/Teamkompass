import { TestBed } from '@angular/core/testing';
import { draftFromPlayer } from '../player/player';
import { SquadService } from '../player/squad.service';
import { MeasurementsService } from '../records/measurements.service';
import { RecordsStateService } from '../records/records-state.service';
import { SyncService } from '../shell/sync.service';
import type { FakeFirebase } from '../testing/fake-firebase';
import { hold, hows, leave, settled, signInTwoTeams } from '../testing/team-switch-setup';
import { draftFromEvent } from './event';
import { EventsService } from './events.service';

/** SCRUM-523: Ergebnis eines Speicherns oder Löschens, das erst nach Teamwechsel oder Abmelden eintrifft. */
describe('Verspätete Antworten nach Teamwechsel und Abmelden', () => {
  let firebase: FakeFirebase;
  let events: EventsService;
  let squad: SquadService;
  const denied = { code: 'permission-denied' };

  beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    firebase = await signInTwoTeams();
    firebase.events.events.set('e1', { type: 'Training', title: 'Training', date: '2026-10-05', intensity: 2 });
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted' });
    firebase.records.playerRecords.set('p1/measurements', new Map([['me1', { date: '2026-07-01', height: '150', weight: '40' }], ['me2', { date: '2026-08-01', height: '151', weight: '41' }]]));
    events = TestBed.inject(EventsService);
    squad = TestBed.inject(SquadService);
    await squad.whenLoaded();
    await events.whenLoaded();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const actions = {
    'Termin speichern': { hold: (error: unknown) => hold(firebase.events, 'updateEvent', { error }), run: () => events.save({ ...draftFromEvent(events.events()[0]), title: 'Neu' }) },
    Aufwärmprogramm: { hold: (error: unknown) => hold(firebase.events, 'updateEvent', { error }), run: () => events.setWarmup('e1', '11+') },
    'Spielplan anlegen': { hold: (error: unknown) => hold(firebase.events, 'saveEventsBatch', { error }), run: () => events.importGames([{ ...draftFromEvent(events.events()[0]), id: null }]) },
    'Termin löschen': { hold: (error: unknown) => hold(firebase.events, 'deleteEvent', { error }), run: () => events.remove('e1') },
    'Termin behalten': { hold: (error: unknown) => hold(firebase.events, 'keepEvent', { error }), run: () => events.keep('e1') },
    'Spieler speichern': { hold: (error: unknown) => hold(firebase.players, 'savePlayer', { error }), run: () => squad.save({ ...draftFromPlayer(squad.players()[0]), name: 'Neu Name' }) },
    'Spieler löschen': { hold: (error: unknown) => hold(firebase.players, 'deletePlayer', { error }), run: () => squad.remove('p1') },
  };
  const names = Object.keys(actions) as (keyof typeof actions)[];

  it.each(names)('%s: ohne Wechsel wird ein Fehler gemeldet', async (name) => {
    const held = actions[name].hold(denied);
    void actions[name].run();
    await held.reached();
    held.release();
    await vi.waitFor(() => expect(TestBed.inject(SyncService).isFailed()).toBe(true));
  });

  it.each(names.flatMap((name) => hows.map((how) => [name, how] as const)))('%s, %s: weder Meldung noch Nachsehen im neuen Team', async (name, how) => {
    const held = actions[name].hold(denied);
    void actions[name].run();
    await held.reached();
    await leave[how]();
    const fail = vi.spyOn(TestBed.inject(SyncService), 'fail');
    firebase.calls.length = 0;
    held.release();
    await settled();
    expect(fail).not.toHaveBeenCalled();
    expect(firebase.calls.filter((call) => call.startsWith('readEventState'))).toEqual([]);
  });

  it.each(names)('%s: ein verspäteter Erfolg nimmt dem neuen Team keine Fehlermeldung weg', async (name) => {
    const held = actions[name].hold(undefined);
    void actions[name].run();
    await held.reached();
    await leave.Teamwechsel();
    TestBed.inject(SyncService).fail('Fehler im neuen Team');
    held.release();
    await settled();
    expect(TestBed.inject(SyncService).detail()).toBe('Fehler im neuen Team');
  });

  it('Teamwechsel während des Nachsehens: auch dann keine Meldung', async () => {
    const write = hold(firebase.events, 'updateEvent', { error: denied });
    const look = hold(firebase.events, 'readEventState');
    events.setWarmup('e1', '11+');
    write.release();
    await look.reached();
    await leave.Teamwechsel();
    const fail = vi.spyOn(TestBed.inject(SyncService), 'fail');
    look.release();
    await settled();
    expect(fail).not.toHaveBeenCalled();
  });

  describe('Eintrag eines Spielers löschen', () => {
    async function openRecords() {
      const state = TestBed.inject(RecordsStateService);
      state.start('p1');
      await vi.waitFor(() => expect(state.ready()).toBe(true));
      return state;
    }

    it.each(hows.flatMap((how) => [undefined, denied].map((error) => [how, error ? 'Fehler' : 'Erfolg', error] as const)))('%s, verspäteter %s: alte Liste und Meldung erscheinen nicht', async (how, _result, error) => {
      const state = await openRecords();
      const held = hold(firebase.records, 'deletePlayerRecord', { error });
      const pending = TestBed.inject(MeasurementsService).deleteMeasurement('me1');
      await held.reached();
      await leave[how]();
      const fail = vi.spyOn(TestBed.inject(SyncService), 'fail');
      const set = vi.spyOn(state.measurementList, 'set');
      firebase.calls.length = 0;
      held.release();
      expect(await pending).toBe(false);
      expect(set).not.toHaveBeenCalled();
      expect(fail).not.toHaveBeenCalled();
      expect(firebase.calls).toEqual([]);
    });

    it('ohne Wechsel verschwindet nur dieser Eintrag', async () => {
      const state = await openRecords();
      expect(await TestBed.inject(MeasurementsService).deleteMeasurement('me1')).toBe(true);
      expect(state.measurementList().map((entry) => entry.id)).toEqual(['me2']);
    });
  });
});
