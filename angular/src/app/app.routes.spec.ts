import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type ActivatedRouteSnapshot, provideRouter, Router, RouterOutlet, type Route, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';
import type { Role } from './core/auth/role';
import { SessionService } from './core/auth/session.service';
import { Shell } from './shell/shell';

/**
 * Router-Regressionstests mit dem echten Routenbaum und den echten Guards (SCRUM-224). Nur die Seiten werden durch
 * Platzhalter ersetzt, damit kein Firebase nötig ist; Anmeldung und Rolle kommen aus gemockten Diensten.
 */
@Component({ selector: 'tk-stub-shell', imports: [RouterOutlet], template: '<p>SHELL</p><router-outlet />' })
class StubShell {}

@Component({ selector: 'tk-stub-page', template: '<p>PAGE</p>' })
class StubPage {}

/** Echte Routen, aber Seiten → Platzhalter (Shell bleibt erkennbar, damit „ohne Shell“ prüfbar ist). */
function withStubs(list: Routes): Routes {
  return list.map((route): Route => {
    const copy: Route = { ...route };
    if (copy.component === Shell) copy.component = StubShell;
    if (copy.loadComponent) {
      delete copy.loadComponent;
      copy.component = StubPage;
    }
    if (copy.children) copy.children = withStubs(copy.children);
    return copy;
  });
}

describe('App-Routen (SCRUM-224)', () => {
  const state = { status: 'ready', role: 'trainer' as Role | null };

  async function open(url: string) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(withStubs(routes)),
        { provide: AuthService, useValue: { whenResolved: () => Promise.resolve(), status: () => state.status } },
      ],
    });
    TestBed.inject(SessionService).role.set(state.role);
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    const router = TestBed.inject(Router);
    return { harness, router, text: (harness.routeNativeElement?.textContent ?? '').trim() };
  }

  function leaf(router: Router): ActivatedRouteSnapshot {
    let node: ActivatedRouteSnapshot = router.routerState.snapshot.root;
    while (node.firstChild) node = node.firstChild;
    return node;
  }

  /** Pfad der tiefsten aktiven Route, z. B. „events/:id/live“. */
  function leafPath(router: Router): string {
    return leaf(router).pathFromRoot.map((node) => node.routeConfig?.path).filter(Boolean).join('/');
  }

  beforeEach(() => {
    state.status = 'ready';
    state.role = 'trainer';
  });

  it('„/“ führt den angemeldeten Trainer zur Startseite in der Shell statt zu einer leeren Seite', async () => {
    const { router, text } = await open('/');
    expect(router.url).toBe('/start');
    expect(text).toContain('SHELL');
    expect(text).toContain('PAGE');
  });

  it('„/“ führt Spieler, Eltern, Medizin und Scouts zu ihrer Ansicht', async () => {
    state.role = 'player';
    const { router, text } = await open('/');
    expect(router.url).toBe('/ansicht');
    expect(text).toContain('PAGE');
  });

  it('„/“ ohne Anmeldung führt zur Anmeldeseite', async () => {
    state.status = 'signedOut';
    state.role = null;
    const { router, text } = await open('/');
    expect(router.url).toBe('/anmelden');
    expect(text).toContain('PAGE');
  });

  it('„/start“ bleibt direkt erreichbar', async () => {
    const { router, text } = await open('/start');
    expect(router.url).toBe('/start');
    expect(text).toContain('SHELL');
    expect(text).toContain('PAGE');
  });

  it('„/events/:id/live“ öffnet den Live-Modus ohne Shell', async () => {
    const { router, text } = await open('/events/abc/live');
    expect(router.url).toBe('/events/abc/live');
    expect(leafPath(router)).toBe('events/:id/live');
    // Die Live-Seite liest die Event-Kennung von ihrer eigenen Route.
    expect(leaf(router).paramMap.get('id')).toBe('abc');
    expect(text).toContain('PAGE');
    expect(text).not.toContain('SHELL');
  });

  it('Live-Modus bleibt nur für Trainer: andere Rollen landen in ihrer Ansicht', async () => {
    state.role = 'player';
    const { router } = await open('/events/abc/live');
    expect(router.url).toBe('/ansicht');
  });

  it('Live-Modus ohne Anmeldung führt zur Anmeldeseite', async () => {
    state.status = 'signedOut';
    state.role = null;
    const { router } = await open('/events/abc/live');
    expect(router.url).toBe('/anmelden');
  });

  it('„/wissen“ (SCRUM-106) ist nur für Trainer: Spieler, Eltern, Medizin und Scouts landen in ihrer Ansicht', async () => {
    expect((await open('/wissen')).router.url).toBe('/wissen');
    for (const role of ['player', 'parent', 'physio', 'scout'] as const) {
      TestBed.resetTestingModule();
      state.role = role;
      expect((await open('/wissen')).router.url).toBe('/ansicht');
    }
  });

  describe('Tabs unter „/ansicht“ (SCRUM-328)', () => {
    const TABS = ['/ansicht', '/ansicht/termine', '/ansicht/wissen', '/ansicht/rangliste', '/ansicht/ich'];
    const landing = async (role: Role | null, url: string, status = 'ready') => {
      TestBed.resetTestingModule();
      Object.assign(state, { role, status });
      return (await open(url)).router.url;
    };

    it.each(['player', 'parent'] as const)('%s: jede Adresse bleibt, auch direkt aufgerufen (Neuladen, Lesezeichen)', async (role) => {
      for (const url of TABS) expect(await landing(role, url)).toBe(url);
    });

    it.each(['physio', 'scout'] as const)('%s: weiter nur die eine Ansicht', async (role) => {
      for (const url of TABS) expect(await landing(role, url)).toBe('/ansicht');
    });

    it('Trainer gehen zu ihrer Startseite, Vereinsadmins zur Vereinsübersicht, ohne Anmeldung zur Anmeldung', async () => {
      for (const url of TABS) {
        expect(await landing('trainer', url)).toBe('/start');
        expect(await landing(null, url, 'clubAdmin')).toBe('/verein');
        expect(await landing(null, url, 'signedOut')).toBe('/anmelden');
      }
    });

    it('alte Sprungmarken führen in den passenden Tab, bei Medizin und Scout bleibt alles, wie es war', async () => {
      expect(await landing('player', '/ansicht#bereich-woche')).toBe('/ansicht#bereich-woche');
      expect(await landing('player', '/ansicht#bereich-entwicklung')).toBe('/ansicht/ich');
      expect(await landing('parent', '/ansicht?as=x#bereich-mitmachen')).toBe('/ansicht/wissen?as=x');
      expect(await landing('player', '/ansicht#bereich-rueckblick')).toBe('/ansicht/termine');
      expect(await landing('scout', '/ansicht#bereich-entwicklung')).toBe('/ansicht#bereich-entwicklung');
    });

    it('Geräte-Einstellungen (SCRUM-572): für Spieler und Eltern erreichbar, die Trainerseite bleibt gesperrt', async () => {
      const own = '/ansicht/ich/einstellungen';
      for (const role of ['player', 'parent'] as const) {
        expect(await landing(role, own)).toBe(own);
        expect(await landing(role, '/einstellungen')).toBe('/ansicht');
      }
      for (const role of ['physio', 'scout'] as const) {
        expect(await landing(role, own)).toBe('/ansicht');
        expect(await landing(role, '/einstellungen')).toBe('/ansicht');
      }
      expect(await landing('trainer', own)).toBe('/start');
      expect(await landing('trainer', '/einstellungen')).toBe('/einstellungen');
      expect(await landing(null, own, 'clubAdmin')).toBe('/verein');
      expect(await landing(null, own, 'signedOut')).toBe('/anmelden');
    });

    it('die Ansicht bleibt beim Tab-Wechsel stehen; Zurück führt in den Tab davor', async () => {
      state.role = 'player';
      const { harness, router } = await open('/ansicht');
      router.setUpLocationChangeListener(); // macht sonst der Start der App
      const page = harness.fixture.nativeElement.querySelector('tk-stub-page') as HTMLElement;
      await router.navigateByUrl('/ansicht/wissen');
      await router.navigateByUrl('/ansicht/ich');
      expect(harness.fixture.nativeElement.querySelector('tk-stub-page')).toBe(page);
      TestBed.inject(Location).back();
      await vi.waitFor(() => expect(router.url).toBe('/ansicht/wissen'));
    });
  });

  it('„/events/:id“ (Bewertung) bleibt in der Shell', async () => {
    const { router, text } = await open('/events/abc');
    expect(router.url).toBe('/events/abc');
    expect(text).toContain('SHELL');
  });
});
