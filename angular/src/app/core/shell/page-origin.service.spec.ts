import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type Route, Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { pageLabel } from './navigation';
import { PageOrigin } from './page-origin.service';

@Component({ template: '' })
class Page {}

const PATHS = ['start', 'kader', 'events', 'events/:id', 'events/:id/live', 'profile', 'profile/:id', 'einstellungen', 'zugaenge', 'team-waehlen', 'ansicht', 'verein', 'verein/:teamId'];

async function setup(...urls: string[]) {
  TestBed.configureTestingModule({
    providers: [provideRouter([...PATHS.map((path) => ({ path, component: Page })), { path: '', pathMatch: 'full', redirectTo: 'start' }])],
  });
  const origin = TestBed.inject(PageOrigin);
  // Macht sonst der Start der App: auf „Zurück“ und „Vor“ im Browser hören.
  TestBed.inject(Router).setUpLocationChangeListener();
  const harness = await RouterTestingHarness.create();
  for (const url of urls) await harness.navigateByUrl(url);
  return { origin, harness, router: TestBed.inject(Router), location: TestBed.inject(Location) };
}

describe('PageOrigin: Ziel von „‹ …“ (SCRUM-317)', () => {
  it('direkt über einen Link geöffnet: übergeordnete Seite', async () => {
    const { origin } = await setup('/profile/p1');
    expect(origin.target('/kader')).toEqual({ url: '/kader', label: 'Kader', steps: 0 });
  });

  it('nennt die Seite, von der man kam, nicht die übergeordnete', async () => {
    const { origin } = await setup('/start', '/events/e1');
    expect(origin.target('/events')).toEqual({ url: '/start', label: 'Heute', steps: 1 });
  });

  it('eine andere Seite derselben Art zählt nicht als Herkunft (Spielerwechsel)', async () => {
    const { origin } = await setup('/kader', '/profile/p1', '/profile/p2', '/profile/p3');
    expect(origin.target('/kader')).toEqual({ url: '/kader', label: 'Kader', steps: 3 });
  });

  it('überspringt den Live-Modus', async () => {
    const { origin } = await setup('/events', '/events/e1', '/events/e1/live', '/events/e1');
    expect(origin.target('/events')).toMatchObject({ url: '/events', steps: 3 });
  });

  it('führt nie vor Anmeldung oder Teamwechsel zurück', async () => {
    const { origin } = await setup('/kader', '/team-waehlen', '/einstellungen');
    expect(origin.target('/start')).toEqual({ url: '/start', label: 'Heute', steps: 0 });
  });

  it('ersetzte Einträge zählen nicht doppelt', async () => {
    const { origin, router } = await setup('/kader', '/profile/p1');
    await router.navigateByUrl('/profile/p2', { replaceUrl: true });
    expect(origin.target('/kader')).toMatchObject({ url: '/kader', steps: 1 });
  });

  it('kennt nach „Zurück“ und „Vor“ im Browser die richtige Stelle', async () => {
    const { origin, location } = await setup('/start', '/kader', '/profile/p1');
    location.back();
    await vi.waitFor(() => expect(origin.target('/x')).toMatchObject({ url: '/start', steps: 1 }));
    location.forward();
    await vi.waitFor(() => expect(origin.target('/x')).toMatchObject({ url: '/kader', steps: 1 }));
  });

  it('go: mit Herkunft im Verlauf zurück, ohne ersetzt die übergeordnete Seite den Eintrag', async () => {
    const { origin, router, location } = await setup('/kader', '/profile/p1');
    origin.go(origin.target('/start'));
    await vi.waitFor(() => expect(router.url).toBe('/kader'));
    const navigate = vi.spyOn(router, 'navigateByUrl');
    const back = vi.spyOn(location, 'historyGo');
    origin.go({ url: '/start', label: 'Heute', steps: 0 });
    expect(back).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/start', { replaceUrl: true });
  });
});

describe('pageLabel', () => {
  it('kennt einen Namen für jede Seite im App-Rahmen', () => {
    const paths: string[] = [];
    const walk = (list: readonly Route[], prefix = '') => {
      for (const route of list) {
        if (route.redirectTo !== undefined) continue;
        const path = route.path ? `${prefix}/${route.path}` : prefix;
        if (route.children) walk(route.children, path);
        else paths.push(path.replace(/:\w+/, 'x'));
      }
    };
    walk(routes);
    const outside = ['/anmelden', '/registrieren', '/team-waehlen', '/abmelden', '/styleguide', '/events/x/live'];
    const inside = paths.filter((path) => !outside.includes(path));
    expect(inside.length).toBeGreaterThan(20);
    expect(inside.filter((path) => pageLabel(path) === 'Zurück')).toEqual([]);
  });

  it('hält lange Namen kurz', () => {
    expect(pageLabel('/einstellungen')).toBe('Einstellungen');
    expect(pageLabel('/zugaenge')).toBe('Zugänge');
    expect(pageLabel('/mehr')).toBe('Mehr');
    expect(pageLabel('/events')).toBe('Termine');
    expect(pageLabel('/events/e1')).toBe('Termin');
  });
});
