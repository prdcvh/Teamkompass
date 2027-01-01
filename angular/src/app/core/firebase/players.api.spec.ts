import { TestBed } from '@angular/core/testing';
import { CurrentTeam } from '../team/current-team.service';
import { PlayerStatsMode } from '../team/player-stats-mode';
import { FirebaseConnection } from './firebase-connection';
import { PlayerRecordsApi } from './player-records.api';
import { PlayersApi } from './players.api';

/**
 * Nachgebautes Firestore (nur Pfade): jede Sammlung enthält die hier eingetragenen Dokumente, `writeBatch` merkt sich
 * alle gelöschten Pfade. So prüft der Test, was `deletePlayer` wirklich löscht – ohne Server.
 */
const store = vi.hoisted(() => ({ docs: new Map<string, string[]>(), deleted: [] as string[], data: new Map<string, Record<string, Record<string, unknown>>>(), batches: [] as number[] }));

vi.mock('firebase/firestore', () => {
  const ref = (path: string) => ({ path });
  const join = (_db: unknown, ...segments: string[]) => segments.join('/');
  class FieldPath {
    readonly segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  }
  return {
    FieldPath,
    deleteField: () => 'delete',
    getDoc: async (target: { path: string }) => ({ data: () => structuredClone(store.data.get(target.path)) }),
    // Wie Firestore: ändert nur den genannten Schlüssel und legt nie ein Dokument an (`not-found`).
    updateDoc: async (target: { path: string }, field: FieldPath, value: unknown) => {
      const current = store.data.get(target.path);
      if (!current) throw Object.assign(new Error('kein Dokument'), { code: 'not-found' });
      expect(value).toBe('delete');
      const [map, key] = field.segments;
      delete current[map]?.[key];
    },
    collection: (db: unknown, ...segments: string[]) => ({ path: join(db, ...segments) }),
    doc: (db: unknown, ...segments: string[]) => ref(join(db, ...segments)),
    query: (collection: { path: string }) => collection,
    where: () => null,
    getDocs: async (collection: { path: string }) => ({
      docs: (store.docs.get(collection.path) ?? []).map((id) => ({ id, ref: ref(`${collection.path}/${id}`) })),
    }),
    // Einzel-Löschen (z. B. Lernpfad-Stand, SCRUM-192) zählt wie ein Löschen im Block.
    deleteDoc: async (target: { path: string }) => void store.deleted.push(target.path),
    writeBatch: () => {
      const pending: string[] = [];
      return {
        delete: (target: { path: string }) => void pending.push(target.path),
        commit: async () => {
          store.batches.push(pending.length);
          store.deleted.push(...pending);
        },
      };
    },
  };
});

describe('PlayersApi.deletePlayer (SCRUM-278)', () => {
  beforeEach(() => {
    store.docs.clear();
    store.deleted = [];
    store.data.clear();
    store.batches = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: FirebaseConnection, useValue: { get: async () => ({ db: {} }) } },
        { provide: CurrentTeam, useValue: { id: () => 'T1' } },
        { provide: PlayerStatsMode, useValue: { writesSummary: async () => true } },
      ],
    });
  });

  it('löscht auch die Angaben aus dem Check-in (Anstrengung und Befinden)', async () => {
    store.docs.set('teams/T1/events', ['e1']);
    store.docs.set('teams/T1/players/p1/selfReports', ['e1', 'e2']);
    store.docs.set('teams/T1/players/p1/wellness', ['e1']);
    // Ein anderer Spieler bleibt unberührt.
    store.docs.set('teams/T1/players/p2/wellness', ['e1']);

    await TestBed.inject(PlayersApi).deletePlayer('p1');

    expect(store.deleted).toEqual(
      expect.arrayContaining([
        'teams/T1/players/p1/selfReports/e1',
        'teams/T1/players/p1/selfReports/e2',
        'teams/T1/players/p1/wellness/e1',
      ]),
    );
    expect(store.deleted.some((path) => path.includes('/p2'))).toBe(false);
  });

  it('löscht die Einteilung in Live-Teams aller Termine (SCRUM-561)', async () => {
    store.docs.set('teams/T1/events', ['e1', 'e2']);
    await TestBed.inject(PlayersApi).deletePlayer('p1');
    expect(store.deleted).toEqual(expect.arrayContaining(['teams/T1/events/e1/liveTeamPlayers/p1', 'teams/T1/events/e2/liveTeamPlayers/p1']));
    expect(store.deleted.at(-1)).toBe('teams/T1/players/p1');
  });

  describe('Messplan (SCRUM-579)', () => {
    const plan = 'teams/T1/meta/measurementPlan';
    const settings = 'teams/T1/meta/settings';

    it('entfernt nur den Eintrag dieses Spielers, auch mit Punkt in der ID', async () => {
      store.data.set(plan, { measurementPlan: { 'p.1': { intervalWeeks: 6 }, p2: { pausedUntil: '2027-03-01' }, p: { intervalWeeks: 4 } } });
      await TestBed.inject(PlayersApi).deletePlayer('p.1');
      expect(store.data.get(plan)).toEqual({ measurementPlan: { p2: { pausedUntil: '2027-03-01' }, p: { intervalWeeks: 4 } } });
      expect(store.deleted.at(-1)).toBe('teams/T1/players/p.1');
    });

    it('ohne Messplan-Dokument wird der Spieler gelöscht und kein Dokument angelegt', async () => {
      await TestBed.inject(PlayersApi).deletePlayer('p1');
      expect(store.data.size).toBe(0);
      expect(store.deleted).toContain('teams/T1/players/p1');
    });

    it('entfernt auch einen alten Eintrag in den Teameinstellungen, sonst käme er mit der Übernahme zurück', async () => {
      store.data.set(settings, { measurementPlan: { p1: { intervalWeeks: 6 }, p2: { intervalWeeks: 8 } } });
      await TestBed.inject(PlayersApi).deletePlayer('p1');
      expect(store.data.get(settings)).toEqual({ measurementPlan: { p2: { intervalWeeks: 8 } } });
      expect(store.data.has(plan)).toBe(false);
    });
  });

  it('löscht viele Beobachtungen in Blöcken unter dem Limit von 500 (SCRUM-579)', async () => {
    const ids = Array.from({ length: 1001 }, (_, index) => `o${index}`);
    await TestBed.inject(PlayerRecordsApi).deletePlayerRecords('p1', 'competenceObservations', ids);
    expect(store.batches).toEqual([450, 450, 101]);
    expect(store.deleted).toEqual(ids.map((id) => `teams/T1/players/p1/competenceObservations/${id}`));
  });

  it('löscht alle Unterdaten, Bewertungen und Notizen und das Spielerdokument zuletzt', async () => {
    store.docs.set('teams/T1/events', ['e1']);
    store.docs.set('teams/T1/players/p1/developmentPlans', ['d1']);
    store.docs.set('teams/T1/players/p1/absences', ['a1']);
    store.docs.set('teams/T1/players/p1/measurements', ['m1']);
    store.docs.set('teams/T1/players/p1/selfReports', ['e1']);
    store.docs.set('teams/T1/players/p1/wellness', ['e1']);

    await TestBed.inject(PlayersApi).deletePlayer('p1');

    expect(store.deleted).toEqual(
      expect.arrayContaining([
        'teams/T1/players/p1/developmentPlans/d1',
        'teams/T1/players/p1/absences/a1',
        'teams/T1/players/p1/measurements/m1',
        'teams/T1/events/e1/ratings/p1',
        'teams/T1/events/e1/privateNotes/p1',
        'teams/T1/events/e1/responses/p1',
        'teams/T1/playerStats/p1',
        'teams/T1/playerCards/p1',
      ]),
    );
    expect(store.deleted.at(-1)).toBe('teams/T1/players/p1');
  });
});
