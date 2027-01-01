import { TestBed } from '@angular/core/testing';
import { CurrentTeam } from '../team/current-team.service';
import { BackupApi } from './backup.api';
import { FirebaseConnection } from './firebase-connection';

/** Nachgebautes Firestore: je Schreibvorgang (Batch) die Pfade. */
const store = vi.hoisted(() => ({ batches: [] as string[][] }));

vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...segments: string[]) => segments.slice(2).join('/'),
  serverTimestamp: () => 'SERVER',
  setDoc: async () => undefined,
  writeBatch: () => {
    const paths: string[] = [];
    return { set: (target: string) => void paths.push(target), commit: async () => void store.batches.push(paths) };
  },
}));

describe('BackupApi: Gruppen eines Einspielens', () => {
  it('SCRUM-576: Rätsel und Lösung stehen gemeinsam in einem eigenen Schreibvorgang, auch nach mehr als 450 Dokumenten', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: FirebaseConnection, useValue: { get: async () => ({ db: {} }) } },
        { provide: CurrentTeam, useValue: { id: () => 'U14' } },
      ],
    });
    const op = (path: string[], together?: string) => ({ path, data: {}, merge: false, together });
    await TestBed.inject(BackupApi).writeAll([
      ...Array.from({ length: 449 }, (_, i) => op(['opponents', `o${i}`])),
      op(['puzzles', 'r1'], 'puzzle:r1'),
      op(['puzzleSolutions', 'r1'], 'puzzle:r1'),
      op(['puzzles', 'r2'], 'puzzle:r2'),
    ]);
    expect(store.batches.map((batch) => batch.length)).toEqual([449, 2, 1]);
    expect(store.batches[1]).toEqual(['puzzles/r1', 'puzzleSolutions/r1']);
  });
});
