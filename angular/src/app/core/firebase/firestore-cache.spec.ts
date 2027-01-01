import type { FirebaseApp } from 'firebase/app';
import type { Firestore } from 'firebase/firestore';
import { CLEAR_TIMEOUT_MS, type FirestoreSdk, openFirestore, stillPendingAfter, wipeFirestore } from './firestore-cache';

describe('Lokaler Firestore-Speicher (SCRUM-199)', () => {
  const app = { name: 'test' } as FirebaseApp;
  const db = { type: 'db' } as unknown as Firestore;
  const fallback = { type: 'fallback' } as unknown as Firestore;

  function sdk(overrides: Partial<FirestoreSdk> = {}) {
    const calls: string[] = [];
    const fake = {
      initializeFirestore: vi.fn((_app: FirebaseApp, settings: unknown) => {
        calls.push('initializeFirestore');
        expect(settings).toEqual({ localCache: { kind: 'persistent', tabManager: 'multi-tab' } });
        return db;
      }),
      getFirestore: vi.fn(() => fallback),
      persistentLocalCache: vi.fn((settings: unknown) => ({
        kind: 'persistent',
        tabManager: (settings as { tabManager: string }).tabManager,
      })),
      persistentMultipleTabManager: vi.fn(() => 'multi-tab'),
      terminate: vi.fn(async () => void calls.push('terminate')),
      clearIndexedDbPersistence: vi.fn(async () => void calls.push('clear')),
      ...overrides,
    };
    return { fake: fake as unknown as FirestoreSdk, calls, mocks: fake };
  }

  afterEach(() => vi.restoreAllMocks());

  it('startet Firestore mit dauerhaftem lokalem Speicher für mehrere Tabs', () => {
    const { fake } = sdk();
    expect(openFirestore(app, fake)).toBe(db);
  });

  it('fällt ohne nutzbaren Browser-Speicher auf Firestore ohne Speicher zurück', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { fake, mocks } = sdk({
      initializeFirestore: vi.fn(() => {
        throw new Error('indexeddb nicht verfügbar');
      }),
    });
    expect(openFirestore(app, fake)).toBe(fallback);
    expect(mocks.getFirestore).toHaveBeenCalledWith(app);
  });

  it('beendet Firestore und leert danach den Speicher (in dieser Reihenfolge)', async () => {
    const { fake, calls } = sdk();
    expect(await wipeFirestore(db, fake)).toBe(true);
    expect(calls).toEqual(['terminate', 'clear']);
  });

  it('meldet, wenn der Speicher nicht geleert werden konnte (z. B. anderer Tab), und wirft nicht', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { fake } = sdk({
      clearIndexedDbPersistence: vi.fn(async () => {
        throw { code: 'failed-precondition' };
      }),
    });
    expect(await wipeFirestore(db, fake)).toBe(false);
  });

  it('wartet nicht endlos, wenn ein eingefrorener Tab das Löschen aufhält (SCRUM-573)', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { fake } = sdk({ clearIndexedDbPersistence: vi.fn(() => new Promise<void>(() => undefined)) });
    const result = wipeFirestore(db, fake);
    await vi.advanceTimersByTimeAsync(CLEAR_TIMEOUT_MS);
    expect(await result).toBe(false);
    vi.useRealTimers();
  });
});

describe('stillPendingAfter (Abmelden ohne Netz, SCRUM-220)', () => {
  afterEach(() => vi.useRealTimers());

  it('alles abgeliefert: nichts steht aus', async () => {
    expect(await stillPendingAfter(Promise.resolve(), 1000)).toBe(false);
  });

  it('ohne Netz kommt die Bestätigung nie: nach Ablauf der Zeit steht noch etwas aus', async () => {
    vi.useFakeTimers();
    let done = false;
    const result = stillPendingAfter(new Promise(() => undefined), 1500);
    void result.then(() => (done = true));
    await vi.advanceTimersByTimeAsync(1499);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe(true);
  });

  it('reicht Fehler weiter (der Aufrufer entscheidet)', async () => {
    await expect(stillPendingAfter(Promise.reject(new Error('weg')), 1000)).rejects.toThrow('weg');
  });
});
