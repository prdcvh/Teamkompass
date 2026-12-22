import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { PageLoadService } from './core/device/page-load.service';
import { provideFakeFirebase, FakeFirebase } from './core/testing/fake-firebase';

@Component({ template: '<h1>Trainerregistrierung</h1>' })
class TargetPage {}

@Component({ template: '<p>Anmeldung</p>' })
class StartPage {}

/** SCRUM-457: Scheitert das Nachladen einer Seite, sagt die App das und bietet einen neuen Versuch an. */
describe('App – Seite kann nicht nachgeladen werden', () => {
  let online: boolean;
  /** Manche Browser merken sich einen gescheiterten Import bis zum nächsten vollen Laden. */
  let importCached: boolean;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    online = false;
    importCached = false;
    fetchSpy = vi.fn(async () => {
      if (!online) throw new TypeError('Failed to fetch');
      return { ok: true };
    });
    vi.stubGlobal('fetch', fetchSpy);
    const loadTarget = async () => {
      if (!online || importCached) throw new TypeError('Failed to fetch dynamically imported module');
      return TargetPage;
    };
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([
          { path: 'anmelden', component: StartPage },
          { path: 'registrieren', loadComponent: loadTarget },
        ]),
        ...provideFakeFirebase(new FakeFirebase()),
      ],
    }).compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function failToOpen() {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/anmelden');
    await router.navigateByUrl('/registrieren?team=U14').catch(() => false);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const alert = () => root.querySelector('[role="alert"].update');
    const retry = async () => {
      (alert()!.querySelector('button') as HTMLButtonElement).click();
      await fixture.whenStable();
    };
    return { fixture, router, alert, retry };
  }

  it('zeigt einen Hinweis mit Grund und „Erneut versuchen“', async () => {
    const { alert } = await failToOpen();
    expect(alert()?.textContent).toContain('konnte nicht geladen werden');
    expect(alert()?.textContent).toContain('Internetverbindung');
    expect(alert()?.querySelector('button')?.textContent?.trim()).toBe('Erneut versuchen');
  });

  it('öffnet nach der Wiederverbindung die Seite und entfernt den Hinweis', async () => {
    const { router, alert, retry, fixture } = await failToOpen();
    const assign = vi.spyOn(TestBed.inject(PageLoadService), 'loadFresh').mockImplementation(() => undefined);
    online = true;
    await retry();
    await vi.waitFor(() => expect(router.url).toBe('/registrieren?team=U14'));
    await fixture.whenStable();
    expect(alert()).toBeNull();
    expect(assign).not.toHaveBeenCalled();
  });

  it('bleibt ohne Netz bei der Anmeldung, sagt das und lädt nicht neu', async () => {
    const { router, alert, retry } = await failToOpen();
    const assign = vi.spyOn(TestBed.inject(PageLoadService), 'loadFresh').mockImplementation(() => undefined);
    await retry();
    await vi.waitFor(() => expect(alert()?.textContent).toContain('Noch keine Verbindung'));
    expect(router.url).toBe('/anmelden');
    expect(assign).not.toHaveBeenCalled();
  });

  it('lädt die Seite ganz neu, wenn der erneute Versuch trotz Verbindung scheitert', async () => {
    const { retry } = await failToOpen();
    const assign = vi.spyOn(TestBed.inject(PageLoadService), 'loadFresh').mockImplementation(() => undefined);
    online = true;
    importCached = true;
    await retry();
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/registrieren?team=U14'));
    // Erreichbarkeit am Service Worker und am Browser-Cache vorbei prüfen.
    const [url, init] = fetchSpy.mock.calls.at(-1) as unknown as [string, RequestInit];
    expect(url).toContain('ngsw-bypass');
    expect(init.cache).toBe('no-store');
  });

  it('springt nicht zurück, wenn man während der Verbindungsprüfung woandershin geht', async () => {
    const { router, retry } = await failToOpen();
    const assign = vi.spyOn(TestBed.inject(PageLoadService), 'loadFresh').mockImplementation(() => undefined);
    let answer!: () => void;
    fetchSpy.mockImplementation(() => new Promise((resolve) => (answer = () => resolve({ ok: true }))));
    await retry();
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    await router.navigateByUrl('/anmelden?weiter=1');
    answer();
    await vi.waitFor(() => expect(TestBed.inject(PageLoadService).retrying()).toBe(false));
    expect(assign).not.toHaveBeenCalled();
  });

  it('räumt den Hinweis weg, sobald eine andere Navigation gelingt', async () => {
    const { router, alert, fixture } = await failToOpen();
    online = true;
    await router.navigateByUrl('/registrieren');
    await fixture.whenStable();
    expect(alert()).toBeNull();
  });
});
