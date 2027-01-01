import { TestBed } from '@angular/core/testing';
import { SERVER_TIME } from '../ratings/player-view';
import { CurrentTeam } from '../team/current-team.service';
import { BackupApi } from './backup.api';
import { CompetenceApi } from './competence.api';
import { FirebaseConnection } from './firebase-connection';
import { PlayerRecordsApi } from './player-records.api';

/** Nachgebautes Firestore: merkt sich Pfad und Daten jedes Schreibvorgangs; `SERVER` steht für `serverTimestamp()`. */
const store = vi.hoisted(() => ({ writes: {} as Record<string, unknown> }));

vi.mock('firebase/firestore', () => {
  const write = (target: string, data: unknown) => void (store.writes[target.split('/').slice(2).join('/')] = data);
  return {
    doc: (_db: unknown, ...segments: string[]) => segments.join('/'),
    serverTimestamp: () => 'SERVER',
    deleteField: () => 'DELETE',
    setDoc: async (target: string, data: unknown) => write(target, data),
    updateDoc: async (target: string, data: unknown) => write(target, data),
    writeBatch: () => ({ set: write, commit: async () => undefined }),
  };
});

/** SCRUM-493: Den Zeitpunkt „wann eingetragen“ vergibt der Server – ein mitgegebener Zeitpunkt vom Gerät zählt nie. */
describe('Zeitpunkt vom Server beim Schreiben', () => {
  beforeEach(() => {
    store.writes = {};
    TestBed.configureTestingModule({
      providers: [
        { provide: FirebaseConnection, useValue: { get: async () => ({ db: {} }) } },
        { provide: CurrentTeam, useValue: { id: () => 'A' } },
      ],
    });
  });

  it('Verhaltens- und Kompetenzbeobachtungen', async () => {
    await TestBed.inject(PlayerRecordsApi).saveStampedRecord('p1', 'behaviorObservations', 'b1', { by: 'a', createdAt: 'Handy' });
    await TestBed.inject(CompetenceApi).addObservations('p1', [{ id: 'c1', data: { by: 'a', createdAt: 'Handy' } }]);
    expect(store.writes).toEqual({
      'players/p1/behaviorObservations/b1': { by: 'a', playerId: 'p1', createdAt: 'SERVER' },
      'players/p1/competenceObservations/c1': { by: 'a', createdAt: 'SERVER' },
    });
  });

  it('Bestätigung einer Messung setzen und zurücknehmen', async () => {
    const api = TestBed.inject(PlayerRecordsApi);
    await api.saveMeasurementReview('p1', 'm1', { by: 'a', byUid: 'u', at: 'Handy' });
    await api.saveMeasurementReview('p1', 'm2', null);
    expect(store.writes).toEqual({
      'players/p1/measurements/m1': { review: { by: 'a', byUid: 'u', at: 'SERVER' } },
      'players/p1/measurements/m2': { review: 'DELETE' },
    });
  });

  it('Sicherung einspielen: Platzhalter auch in der Bestätigung, gespeicherte Zeitstempel bleiben dasselbe Objekt', async () => {
    class Stamp {
      seconds = 1;
    }
    const stored = { at: new Stamp(), by: 'a' };
    await TestBed.inject(BackupApi).writeAll([
      { path: ['players', 'p1', 'measurements', 'm1'], data: { height: '150', review: { at: SERVER_TIME, originalAt: 'alt' } }, merge: false },
      { path: ['players', 'p1', 'measurements', 'm2'], data: { review: stored, flags: ['x'] }, merge: false },
      { path: ['players', 'p1', 'behaviorObservations', 'b1'], data: { createdAt: SERVER_TIME }, merge: false, alone: true },
    ]);
    expect(store.writes['players/p1/measurements/m1']).toEqual({ height: '150', review: { at: 'SERVER', originalAt: 'alt' } });
    expect((store.writes['players/p1/measurements/m2'] as { review: unknown }).review).toBe(stored);
    expect(store.writes['players/p1/behaviorObservations/b1']).toEqual({ createdAt: 'SERVER' });
  });
});
