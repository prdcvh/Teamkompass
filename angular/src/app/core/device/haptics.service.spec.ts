import { TestBed } from '@angular/core/testing';
import { SyncService } from '../shell/sync.service';
import { ToastService } from '../../ui/toast/toast.service';
import { HapticsService } from './haptics.service';

describe('Vibration (SCRUM-315)', () => {
  let vibrate: ReturnType<typeof vi.fn>;
  let page: HTMLElement;

  function setup({ can = true, touch = true } = {}) {
    vibrate = vi.fn();
    if (can) Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: touch && query === '(pointer: coarse)' }));
    return { haptics: TestBed.inject(HapticsService), sync: TestBed.inject(SyncService) };
  }
  const submit = (inside: string) => page.querySelector(`${inside} form`)!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

  beforeEach(() => {
    localStorage.clear();
    page = document.createElement('div');
    page.innerHTML = '<tk-shell><form></form></tk-shell><app-login><form></form></app-login>';
    document.body.append(page);
    vi.useFakeTimers();
  });
  afterEach(() => {
    page.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'vibrate');
    localStorage.clear();
  });

  it('„Speichern“ vibriert erst, wenn die Datenbank bestätigt, und nur einmal – auch mit Kurzmeldung', () => {
    const { sync } = setup();
    submit('tk-shell');
    expect(vibrate).not.toHaveBeenCalled();
    sync.clearError();
    TestBed.inject(ToastService).show('Gespeichert');
    sync.clearError();
    expect(vibrate.mock.calls).toEqual([[30]]);
  });

  it('scheitert das Speichern, kommt nur das Fehler-Zeichen, und das einmal', () => {
    const { sync } = setup();
    submit('tk-shell');
    sync.fail('Nicht gespeichert');
    TestBed.inject(ToastService).show('Nicht gespeichert', { tone: 'error' });
    sync.clearError();
    expect(vibrate.mock.calls).toEqual([[[50, 60, 50]]]);
  });

  it('ohne Schreibvorgang (Suche, Filter), bei Anmeldung, Laden und Speichern im Hintergrund bleibt es still', () => {
    const { sync } = setup();
    sync.clearError();
    submit('app-login');
    sync.clearError();
    submit('tk-shell');
    sync.clearError(false);
    sync.fail('Laden fehlgeschlagen', 'load');
    vi.advanceTimersByTime(6000);
    sync.clearError();
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('lässt sich je Gerät abschalten und merkt sich das', () => {
    const { haptics } = setup();
    haptics.set(false);
    haptics.play('drop');
    expect(vibrate).not.toHaveBeenCalled();
    TestBed.resetTestingModule();
    expect(TestBed.inject(HapticsService).enabled()).toBe(false);
  });

  it.each([['iPhone', { can: false, touch: true }], ['Computer', { can: true, touch: false }]])('%s: nicht verfügbar, der Schalter bleibt aus', (_, device) => {
    const { haptics } = setup(device);
    haptics.set(true);
    haptics.play('error');
    expect([haptics.supported, haptics.enabled(), vibrate.mock.calls.length]).toEqual([false, false, 0]);
  });
});
