import { TestBed } from '@angular/core/testing';
import { OFFLINE_AFTER_MS, SyncService } from './sync.service';

describe('SyncService Fehlertext', () => {
  it('nennt bei einem Ladefehler das Laden, nicht das Speichern', () => {
    const sync = TestBed.inject(SyncService);
    sync.fail('Das Profil konnte nicht geladen werden.', 'load');
    expect(sync.state()).toBe('error');
    expect(sync.label()).toBe('Laden fehlgeschlagen – bitte erneut versuchen');
    expect(sync.label()).not.toContain('Speichern');
  });

  it('behält bei einem Speicherfehler den bisherigen Text', () => {
    const sync = TestBed.inject(SyncService);
    sync.fail('Termin konnte nicht gespeichert werden.');
    expect(sync.label()).toBe('Nicht gespeichert – bitte erneut versuchen');
  });

  it('setzt die Fehlerart mit reset zurück', () => {
    const sync = TestBed.inject(SyncService);
    sync.fail('x', 'load');
    sync.reset();
    sync.fail('y');
    expect(sync.label()).toBe('Nicht gespeichert – bitte erneut versuchen');
  });
});

describe('SyncService Kurztext für die Kopfzeile (SCRUM-317)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const meta = (fromCache: boolean, hasPendingWrites = false) => ({ fromCache, hasPendingWrites });

  it('bleibt still, solange alles gespeichert ist, und nennt keine Uhrzeit', () => {
    const sync = TestBed.inject(SyncService);
    expect(sync.short()).toBe('');
    sync.applySnapshot(meta(false));
    expect(sync.short()).toBe('');
    expect(sync.label()).toBe('Gespeichert');
  });

  it('nennt Speichern und Fehler sofort', () => {
    const sync = TestBed.inject(SyncService);
    sync.applySnapshot(meta(false, true));
    expect(sync.short()).toBe('Speichert …');
    sync.fail('Spieler konnte nicht gespeichert werden.');
    expect(sync.short()).toBe('Nicht gespeichert');
    sync.fail('Kader konnte nicht geladen werden.', 'load');
    expect(sync.short()).toBe('Laden fehlgeschlagen');
  });

  it('zeigt „Offline“ erst, wenn der Zwischenspeicher nicht nur beim Öffnen kurz einspringt', () => {
    const sync = TestBed.inject(SyncService);
    sync.applySnapshot(meta(true));
    expect(sync.short()).toBe('');
    vi.advanceTimersByTime(OFFLINE_AFTER_MS - 1);
    sync.applySnapshot(meta(true));
    expect(sync.short()).toBe('');
    vi.advanceTimersByTime(1);
    expect(sync.short()).toBe('Offline');
    // Eine Änderung ohne Netz: danach steht sofort wieder „Offline“ da.
    sync.state.set('syncing');
    sync.applySnapshot(meta(true, true));
    expect(sync.short()).toBe('Offline');
    sync.applySnapshot(meta(false));
    expect(sync.short()).toBe('');
  });

  it('zeigt „Offline“ nicht, wenn die Antwort vom Server rechtzeitig kommt', () => {
    const sync = TestBed.inject(SyncService);
    sync.applySnapshot(meta(true));
    vi.advanceTimersByTime(OFFLINE_AFTER_MS / 2);
    sync.applySnapshot(meta(false));
    vi.advanceTimersByTime(OFFLINE_AFTER_MS * 2);
    expect(sync.shown()).toBe('saved');
  });

  it('zeigt „Offline“ sofort, wenn das Gerät kein Netz meldet', () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const sync = TestBed.inject(SyncService);
    sync.applySnapshot(meta(true));
    expect(sync.short()).toBe('Offline');
    online.mockRestore();
  });
});
