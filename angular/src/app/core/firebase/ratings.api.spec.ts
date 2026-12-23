import { TestBed } from '@angular/core/testing';
import { PlayerViewMode } from '../ratings/player-view-mode';
import { docFromRating, ratingFromDoc } from '../ratings/rating';
import { CurrentTeam } from '../team/current-team.service';
import { PlayerStatsMode } from '../team/player-stats-mode';
import { FirebaseConnection } from './firebase-connection';
import { RatingsApi } from './ratings.api';

/** Nachgebautes Firestore (nur Pfade), wie in `players.api.spec.ts`. */
const store = vi.hoisted(() => ({ read: [] as string[], written: [] as string[] }));

vi.mock('firebase/firestore', () => {
  const join = (_db: unknown, ...segments: string[]) => ({ path: segments.join('/') });
  return {
    doc: join,
    serverTimestamp: () => 'NOW',
    getDoc: async (target: { path: string }) => (store.read.push(target.path), { exists: () => false }),
    writeBatch: () => {
      const paths: string[] = [];
      return {
        set: (target: { path: string }) => void paths.push(target.path),
        commit: async () => void store.written.push(...paths),
      };
    },
  };
});

/** SCRUM-520: Das Team gilt ab dem Aufruf, und überholte automatische Einträge werden nicht mehr geschrieben. */
describe('RatingsApi bei Teamwechsel während des Zugriffs', () => {
  let team = 'A';
  let release!: () => void;
  const data = docFromRating(ratingFromDoc({ attendance: 'absent' }));

  beforeEach(() => {
    team = 'A';
    store.read = [];
    store.written = [];
    const gate = new Promise<void>((resolve) => (release = resolve));
    TestBed.configureTestingModule({
      providers: [
        { provide: FirebaseConnection, useValue: { get: async () => ({ db: {} }) } },
        { provide: CurrentTeam, useValue: { id: () => team } },
        { provide: PlayerStatsMode, useValue: { writesSummary: () => gate.then(() => true) } },
        { provide: PlayerViewMode, useValue: { writesCopies: async () => true } },
      ],
    });
  });

  it('liest und schreibt unter dem Team, das beim Aufruf offen war', async () => {
    const api = TestBed.inject(RatingsApi);
    // Nacheinander: gleichzeitige erste `import()` der Attrappe mag Vitest nicht.
    const read = api.readRatingDoc('e1', 'p1');
    team = 'B';
    await read;
    team = 'A';
    const write = api.saveRating('e1', 'p1', data);
    team = 'B';
    release();
    await write;
    expect(store.read).toEqual(['teams/A/events/e1/ratings/p1']);
    expect(store.written.length).toBeGreaterThan(1);
    expect(store.written.filter((path) => !path.startsWith('teams/A/'))).toEqual([]);
  });

  it('schreibt nichts, wenn der Ablauf während des Wartens überholt ist', async () => {
    let current = true;
    const write = TestBed.inject(RatingsApi).saveRating('e1', 'p1', data, null, () => current);
    current = false;
    release();
    await write;
    expect(store.written).toEqual([]);
  });
});
