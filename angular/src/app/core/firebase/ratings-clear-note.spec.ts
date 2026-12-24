import { TestBed } from '@angular/core/testing';
import { CurrentTeam } from '../team/current-team.service';
import { FirebaseConnection } from './firebase-connection';
import { RatingsApi } from './ratings.api';

/** Nachgebautes Firestore: ein Bewertungsdokument, gemerkt wird jeder Schreibzugriff. */
const store = vi.hoisted(() => ({ doc: null as Record<string, unknown> | null, writes: [] as unknown[] }));

vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...segments: string[]) => ({ path: segments.join('/') }),
  runTransaction: async (_db: unknown, work: (transaction: unknown) => Promise<unknown>) =>
    work({
      get: async () => ({ exists: () => store.doc !== null, data: () => store.doc }),
      update: (target: { path: string }, data: unknown) => store.writes.push([target.path, data]),
    }),
}));

/** SCRUM-536: Beim Entfernen eines Kommentars wird an der Bewertung sonst nichts geschrieben. */
describe('RatingsApi.clearNote', () => {
  const clear = (current?: () => boolean) => TestBed.inject(RatingsApi).clearNote('e1', 'p1', 'Grippe', current);

  beforeEach(() => {
    store.doc = { attendance: 'absent', note: 'Grippe', effort: 2, grade: '', minutes: 30, autoAbsence: false, playerId: 'p1' };
    store.writes = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: FirebaseConnection, useValue: { get: async () => ({ db: {} }) } },
        { provide: CurrentTeam, useValue: { id: () => 'A' } },
      ],
    });
  });

  it('leert nur das Feld „note“ der Bewertung, ohne Kopien und Zusammenfassung', async () => {
    expect(await clear()).toBe(true);
    expect(store.writes).toEqual([['teams/A/events/e1/ratings/p1', { note: '' }]]);
  });

  it('schreibt nichts, wenn der Text inzwischen anders ist, die Bewertung fehlt oder die Sitzung gewechselt hat', async () => {
    expect(await clear(() => false)).toBe(false);
    store.doc = { ...store.doc, note: 'Grippe und Fieber' };
    expect(await clear()).toBe(false);
    store.doc = null;
    expect(await clear()).toBe(false);
    expect(store.writes).toEqual([]);
  });
});

/** SCRUM-542: Im Trainer-Dokument stehen auch die Punkte; geleert wird nur die Notiz. */
describe('RatingsApi.clearPrivateNote', () => {
  const clear = (current?: () => boolean) => TestBed.inject(RatingsApi).clearPrivateNote('e1', 'p1', 'Asthma', current);

  beforeEach(() => {
    store.doc = { playerId: 'p1', note: 'Asthma', points: 4, live: { c1: 2 } };
    store.writes = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: FirebaseConnection, useValue: { get: async () => ({ db: {} }) } },
        { provide: CurrentTeam, useValue: { id: () => 'A' } },
      ],
    });
  });

  it('leert nur das Feld „note“ unter privateNotes', async () => {
    expect(await clear()).toBe(true);
    expect(store.writes).toEqual([['teams/A/events/e1/privateNotes/p1', { note: '' }]]);
  });

  it('schreibt nichts, wenn der Text inzwischen anders ist, das Dokument fehlt oder die Sitzung gewechselt hat', async () => {
    expect(await clear(() => false)).toBe(false);
    store.doc = { ...store.doc, note: 'Asthma und Allergie' };
    expect(await clear()).toBe(false);
    store.doc = null;
    expect(await clear()).toBe(false);
    expect(store.writes).toEqual([]);
  });
});
