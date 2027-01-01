import { TestBed } from '@angular/core/testing';
import { PlayerViewMode } from '../ratings/player-view-mode';
import { CurrentTeam } from '../team/current-team.service';
import { PlayerStatsMode } from '../team/player-stats-mode';
import { EventsApi } from './events.api';
import { FirebaseConnection } from './firebase-connection';
import { LineupApi } from './lineup.api';
import { LiveTeamsApi } from './live-teams.api';
import { PlanningApi } from './planning.api';
import { PlayerRecordsApi } from './player-records.api';
import { PlayersApi } from './players.api';
import { RatingsApi } from './ratings.api';
import { RsvpApi } from './rsvp.api';

/** Nachgebautes Firestore: merkt sich nur, unter welchem Pfad gelesen oder geschrieben wurde. */
const store = vi.hoisted(() => ({ paths: [] as string[] }));

vi.mock('firebase/firestore', () => {
  const join = (_db: unknown, ...segments: string[]) => ({ path: segments.join('/') });
  const touch = async (target: { path: string }) => void store.paths.push(target.path);
  const snapshot = { exists: () => true, data: () => ({}), get: () => ({}), metadata: { fromCache: false } };
  const read = async (target: { path: string }) => (await touch(target), { empty: true, docs: [] });
  return {
    doc: join,
    collection: join,
    query: (target: unknown) => target,
    where: () => null,
    limit: () => null,
    deleteField: () => null,
    FieldPath: class {},
    setDoc: touch,
    updateDoc: touch,
    deleteDoc: touch,
    getDoc: async (target: { path: string }) => (await touch(target), snapshot),
    getDocFromServer: async (target: { path: string }) => (await touch(target), snapshot),
    getDocs: read,
    getDocsFromServer: read,
    runTransaction: async (_db: unknown, work: (transaction: unknown) => Promise<unknown>) =>
      work({ get: async (target: { path: string }) => (await touch(target), { ...snapshot, data: () => ({ deleting: 'x' }) }), update: touch, delete: touch }),
    writeBatch: () => ({ set: touch, update: touch, delete: touch, commit: async () => undefined }),
  };
});

/** SCRUM-523: Gelesen und geschrieben wird immer im Team vom Beginn des Aufrufs, auch wenn währenddessen gewechselt wird. */
describe('Zugriffsklassen halten das Team beim Aufruf fest', () => {
  let team = 'A';

  beforeEach(() => {
    team = 'A';
    store.paths = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: FirebaseConnection, useValue: { get: async () => ({ db: {} }) } },
        { provide: CurrentTeam, useValue: { id: () => team } },
        { provide: PlayerStatsMode, useValue: { writesSummary: async () => true } },
        { provide: PlayerViewMode, useValue: { writesCopies: async () => true } },
      ],
    });
  });

  const calls: Record<string, () => Promise<unknown>> = {
    saveEvent: () => TestBed.inject(EventsApi).saveEvent('e1', {}),
    updateEvent: () => TestBed.inject(EventsApi).updateEvent('e1', {}),
    saveEventsBatch: () => TestBed.inject(EventsApi).saveEventsBatch([{ id: 'e1', data: {} }]),
    findEventsWithRecords: () => TestBed.inject(EventsApi).findEventsWithRecords(['e1']),
    readEventsBetween: () => TestBed.inject(EventsApi).readEventsBetween('2026-01-01', '2026-01-02'),
    deleteUnratedEvents: () => TestBed.inject(EventsApi).deleteUnratedEvents(['e1']),
    deleteEvent: () => TestBed.inject(EventsApi).deleteEvent('e1'),
    keepEvent: () => TestBed.inject(EventsApi).keepEvent('e1'),
    saveLiveTeam: () => TestBed.inject(LiveTeamsApi).save('e1', { id: 'rot', update: { name: 'Neu' }, assign: ['p1'], release: ['p2'] }),
    deleteLiveTeams: () => TestBed.inject(LiveTeamsApi).deleteTeams('e1', ['rot']),
    saveSeries: () => TestBed.inject(PlanningApi).saveSeries('s1', {}),
    deleteSeries: () => TestBed.inject(PlanningApi).deleteSeries('s1'),
    markSkipped: () => TestBed.inject(PlanningApi).markSkipped('s1', '2026-01-01'),
    saveBreak: () => TestBed.inject(PlanningApi).saveBreak('b1', {}),
    deleteBreak: () => TestBed.inject(PlanningApi).deleteBreak('b1'),
    readResponse: () => TestBed.inject(RsvpApi).readResponse('e1', 'p1'),
    clearReason: () => TestBed.inject(RsvpApi).clearReason('e1', 'p1'),
    deleteEventLineup: () => TestBed.inject(LineupApi).deleteEventLineup('e1'),
    deletePlayerRecord: () => TestBed.inject(PlayerRecordsApi).deletePlayerRecord('p1', 'absences', 'a1'),
    deletePlayerRecords: () => TestBed.inject(PlayerRecordsApi).deletePlayerRecords('p1', 'behaviorObservations', ['o1']),
    savePlayer: () => TestBed.inject(PlayersApi).savePlayer('p1', {}),
    deletePlayer: () => TestBed.inject(PlayersApi).deletePlayer('p1'),
    clearNote: () => TestBed.inject(RatingsApi).clearNote('e1', 'p1', 'Urlaub'),
    clearPrivateNote: () => TestBed.inject(RatingsApi).clearPrivateNote('e1', 'p1', 'Urlaub'),
  };

  it.each(Object.keys(calls))('%s', async (name) => {
    const pending = calls[name]();
    team = 'B';
    await pending;
    expect(store.paths.length).toBeGreaterThan(0);
    expect(store.paths.filter((path) => !path.startsWith('teams/A/'))).toEqual([]);
  });

  it('beginnt nach dem Wechsel weder einen Block noch ein Löschen', async () => {
    let current = true;
    const api = TestBed.inject(EventsApi);
    const saving = api.saveEventsBatch([{ id: 'e1', data: {} }], () => current);
    current = false;
    await saving;
    current = true;
    const deleting = api.deleteUnratedEvents(['e1'], () => current);
    current = false;
    await deleting;
    expect(store.paths).toEqual([]);
  });
});
