import { TestBed } from '@angular/core/testing';
import { SessionService } from '../auth/session.service';
import { SyncService } from '../shell/sync.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import { hold, hows, leave, settled, signInTwoTeams } from '../testing/team-switch-setup';
import { LiveTeamsService } from './live-teams.service';

const RED = { name: 'Team Rot', color: 'red', order: 1 };
const BLUE = { name: 'Team Blau', color: 'blue', order: 2 } as const;
const denied = { code: 'permission-denied' };

describe('LiveTeamsService (SCRUM-561)', () => {
  let firebase: FakeFirebase;
  let teams: LiveTeamsService;

  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  async function open(role: 'trainer' | 'player' = 'trainer') {
    firebase = new FakeFirebase();
    for (const id of ['e1', 'e2']) firebase.events.events.set(id, { type: 'Training', title: 'Training', date: '2026-10-05' });
    firebase.liveTeams.put('e1', 'rot', RED, ['p1', 'p2']);
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set(role);
    TestBed.inject(SessionService).uid.set('u1');
    teams = TestBed.inject(LiveTeamsService);
    TestBed.tick();
    teams.start('e1');
    await settled();
  }
  const labels = () => teams.teams().map((team) => team.label);
  const error = () => (TestBed.inject(SyncService).state() === 'error' ? TestBed.inject(SyncService).detail() : '');

  it('lädt die Teams und folgt den Änderungen anderer Trainer von selbst', async () => {
    await open();
    expect(teams.load()).toBe('ready');
    expect(labels()).toEqual(['Team Rot']);
    await firebase.liveTeams.save('e1', { id: 'blau', create: BLUE, assign: ['p2'], release: [] });
    expect(labels()).toEqual(['Team Rot', 'Team Blau']);
    expect([...teams.assignments()]).toEqual([['p1', 'rot'], ['p2', 'blau']]);
  });

  it('nur für Trainer', async () => {
    await open('player');
    expect(teams.load()).toBe('idle');
    expect(firebase.liveTeams.calls).toEqual([]);
  });

  it('anderer Termin und Verlassen: altes Abo endet, nichts vom alten Termin bleibt', async () => {
    await open();
    teams.start('e2');
    expect(teams.teams()).toEqual([]);
    await settled();
    expect(teams.load()).toBe('ready');
    expect(teams.assignments().size).toBe(0);
    expect(firebase.liveTeams.watchers).toBe(2);
    teams.stop();
    expect(teams.load()).toBe('idle');
    expect(firebase.liveTeams.watchers).toBe(0);
  });

  it('verspätetes Abo nach dem Wechsel: wird beendet, seine Daten zählen nicht', async () => {
    await open();
    const late = hold(firebase.liveTeams, 'watch');
    teams.start('e2');
    await late.reached();
    teams.start('e1');
    late.release();
    await settled();
    expect(labels()).toEqual(['Team Rot']);
    expect(firebase.liveTeams.watchers).toBe(2);
  });

  it('meldet sich das Abo des vorigen Termins noch einmal, ändert das nichts (Daten und Fehler)', async () => {
    await open();
    const watch = vi.spyOn(firebase.liveTeams, 'watch');
    teams.start('e2');
    const [, , onData, onError] = watch.mock.calls[0];
    teams.start('e1');
    await settled();
    onData([{ id: 'alt', data: { ...RED, name: 'Alt' } }], { fromCache: false, hasPendingWrites: true });
    onError(denied);
    expect(teams.load()).toBe('ready');
    expect(labels()).toEqual(['Team Rot']);
    expect(teams.hasPendingWrites()).toBe(false);
  });

  it('ein gelöschtes Team nimmt seine Zuordnungen aus der Anzeige, ein späteres Umsetzen bleibt', async () => {
    await open();
    firebase.liveTeams.put('e1', 'blau', BLUE);
    teams.remove(['rot']);
    await firebase.liveTeams.save('e1', { id: 'blau', assign: ['p2'], release: [] });
    expect(labels()).toEqual(['Team Blau']);
    expect([...teams.assignments()]).toEqual([['p2', 'blau']]);
  });

  it('ohne Netz: sofort sichtbar und als „wird gespeichert“ gemeldet, danach bestätigt', async () => {
    await open();
    firebase.liveTeams.goOffline();
    teams.save({ id: 'blau', create: BLUE, assign: ['p1'], release: [] });
    expect(labels()).toEqual(['Team Rot', 'Team Blau']);
    expect(teams.hasPendingWrites()).toBe(true);
    firebase.liveTeams.goOnline();
    expect(teams.hasPendingWrites()).toBe(false);
  });

  it('ohne Änderung wird nichts geschrieben', async () => {
    await open();
    const before = firebase.liveTeams.calls.length;
    teams.save({ id: 'rot', assign: [], release: [] });
    teams.remove([]);
    expect(firebase.liveTeams.calls).toHaveLength(before);
  });

  it('Team inzwischen gelöscht: verständliche Meldung', async () => {
    await open();
    firebase.liveTeams.store('liveTeams', 'e1').delete('rot');
    firebase.liveTeams.emit();
    teams.save({ id: 'rot', assign: ['p3'], release: [] });
    await vi.waitFor(() => expect(error()).toContain('Ein anderer Trainer hat das Team inzwischen gelöscht.'));
  });

  it('Laden abgelehnt (alte Regeln in der Vorschau): Hinweis nur in der Ansicht, kein Speicherfehler; erneuter Versuch geht', async () => {
    await open();
    firebase.liveTeams.fail(denied);
    expect(teams.load()).toBe('error');
    expect(teams.error()).toContain('Die Teams konnten nicht geladen werden.');
    expect(teams.teams()).toEqual([]);
    expect(error()).toBeFalsy();
    teams.start('e1');
    await settled();
    expect(labels()).toEqual(['Team Rot']);
    expect(teams.error()).toBe('');
  });

  for (const how of hows) {
    it(`${how}: Teams sind weg, ein später gemeldeter Fehler gehört nicht zum neuen Team`, async () => {
      firebase = await signInTwoTeams();
      teams = TestBed.inject(LiveTeamsService);
      TestBed.tick();
      firebase.liveTeams.put('e1', 'rot', RED, ['p1']);
      teams.start('e1');
      await settled();
      expect(teams.load()).toBe('ready');
      const write = hold(firebase.liveTeams, 'save', { error: denied });
      teams.save({ id: 'rot', update: { name: 'Neu' }, assign: [], release: [] });
      await write.reached();
      await leave[how]();
      TestBed.tick();
      write.release();
      await settled();
      expect(teams.teams()).toEqual([]);
      expect(teams.assignments().size).toBe(0);
      expect(firebase.liveTeams.watchers).toBe(0);
      expect(error()).toBeFalsy();
    });
  }
});
