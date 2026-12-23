import { TestBed } from '@angular/core/testing';
import { PlayerViewMode } from '../ratings/player-view-mode';
import { CurrentTeam } from '../team/current-team.service';
import { PlayerStatsMode } from '../team/player-stats-mode';
import { EventsApi } from './events.api';
import { FirebaseConnection } from './firebase-connection';

/**
 * Nachgebautes Firestore (nur Pfade), wie in `players.api.spec.ts`: So prüft der Test, was `deleteEvent` wirklich löscht.
 * `getDocs` fehlt mit Absicht – vor dem Löschen darf nie aus dem Zwischenspeicher gelesen werden (SCRUM-474).
 */
const store = vi.hoisted(() => ({
  docs: new Map<string, string[]>(),
  blocks: [] as string[][],
  summary: [] as string[],
  failBlock: 0,
  offline: false,
}));

vi.mock('firebase/firestore', () => {
  const join = (_db: unknown, ...segments: string[]) => ({ path: segments.join('/') });
  return {
    collection: join,
    doc: join,
    query: (collection: { path: string }) => collection,
    where: () => null,
    limit: () => null,
    deleteField: () => 'DELETE',
    getDocsFromServer: async (collection: { path: string }) => {
      if (store.offline) throw { code: 'unavailable' };
      const ids = store.docs.get(collection.path) ?? [];
      return { empty: ids.length === 0, docs: ids.map((id) => ({ id, ref: { path: `${collection.path}/${id}` } })) };
    },
    writeBatch: () => {
      const paths: string[] = [];
      return {
        delete: (target: { path: string }) => void paths.push(target.path),
        set: (target: { path: string }) => void store.summary.push(target.path),
        commit: async () => {
          if (store.blocks.length + 1 === store.failBlock) throw { code: 'unavailable' };
          store.blocks.push(paths);
        },
      };
    },
  };
});

describe('EventsApi.deleteEvent (SCRUM-474)', () => {
  beforeEach(() => {
    store.docs.clear();
    store.blocks = [];
    store.summary = [];
    store.failBlock = 0;
    store.offline = false;
    TestBed.configureTestingModule({
      providers: [
        { provide: FirebaseConnection, useValue: { get: async () => ({ db: {} }) } },
        { provide: CurrentTeam, useValue: { id: () => 'T1' } },
        { provide: PlayerStatsMode, useValue: { writesSummary: async () => true } },
        { provide: PlayerViewMode, useValue: { writesCopies: async () => true } },
      ],
    });
  });

  it('löscht Bewertungen, Kopien, Notizen, Zu-/Absagen, Szenen, Zusammenfassung und die Angaben der Spieler mit', async () => {
    for (const name of ['ratings', 'privateNotes', 'responses', 'ratingValues', 'ratingGrades']) store.docs.set(`teams/T1/events/e1/${name}`, ['p1']);
    store.docs.set('teams/T1/tacticScenes', ['s1']);
    await TestBed.inject(EventsApi).deleteEvent('e1');
    const deleted = store.blocks.flat();
    expect([...deleted].sort()).toEqual(
      [
        'teams/T1/events/e1',
        ...['ratings', 'privateNotes', 'responses', 'ratingValues', 'ratingGrades'].map((name) => `teams/T1/events/e1/${name}/p1`),
        'teams/T1/tacticScenes/s1',
        'teams/T1/players/p1/selfReports/e1',
        'teams/T1/players/p1/wellness/e1',
      ].sort(),
    );
    expect(deleted.at(-1)).toBe('teams/T1/events/e1');
    expect(store.summary).toEqual(['teams/T1/playerStats/p1']);
  });

  it('teilt große Mengen auf; bricht ein Block ab, bleibt das Event und keine Angabe verliert ihre Bewertung', async () => {
    const players = Array.from({ length: 200 }, (_, index) => `p${index}`);
    store.docs.set('teams/T1/events/e1/ratings', players);
    store.failBlock = 2;
    await expect(TestBed.inject(EventsApi).deleteEvent('e1')).rejects.toEqual({ code: 'unavailable' });
    const deleted = new Set(store.blocks.flat());
    expect(deleted.has('teams/T1/events/e1')).toBe(false);
    for (const id of players) {
      if (deleted.has(`teams/T1/events/e1/ratings/${id}`)) expect(deleted.has(`teams/T1/players/${id}/wellness/e1`)).toBe(true);
    }
  });

  it('löscht ohne Verbindung nichts', async () => {
    store.offline = true;
    const api = TestBed.inject(EventsApi);
    await expect(api.deleteEvent('e1')).rejects.toEqual({ code: 'unavailable' });
    await expect(api.readEventsBetween('2026-12-20', '2027-01-10')).rejects.toEqual({ code: 'unavailable' });
    await expect(api.findEventsWithRecords(['e1'])).rejects.toEqual({ code: 'unavailable' });
    expect(store.blocks).toEqual([]);
  });
});
