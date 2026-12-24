import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routerMotion } from '../../app.config';
import { LayoutService } from '../shell/layout.service';
import { PageOrigin } from '../shell/page-origin.service';

@Component({ template: '' })
class Page {}

/** Nachgestellter Browser mit View Transitions: merkt sich je Übergang die Richtung oder dass er übersprungen wurde. */
function fakeTransitions() {
  const seen: string[] = [];
  const running: { end: () => void }[] = [];
  const start = (update: () => Promise<void>) => {
    let end!: () => void;
    const finished = new Promise<void>((done) => (end = done));
    const at = seen.push('?') - 1;
    running.push({ end });
    // Der Router ruft `start()` des Dienstes, bevor er die Seite tauscht.
    queueMicrotask(() => {
      if (seen[at] === '?') seen[at] = document.documentElement.dataset['pageMove'] ?? '-';
      void update();
    });
    return { finished, ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), skipTransition: () => { if (seen[at] === '?') seen[at] = 'none'; end(); } };
  };
  Object.assign(document, { startViewTransition: start });
  return { seen, running };
}

async function setup() {
  const browser = fakeTransitions();
  TestBed.configureTestingModule({ providers: [provideRouter(['kader', 'events', 'profile/:id'].map((path) => ({ path, component: Page })), routerMotion)] });
  TestBed.inject(LayoutService).isMobile.set(true);
  const origin = TestBed.inject(PageOrigin);
  TestBed.inject(Router).setUpLocationChangeListener();
  const harness = await RouterTestingHarness.create('/kader');
  browser.seen.length = browser.running.length = 0;
  await harness.navigateByUrl('/profile/p1');
  return { ...browser, origin, harness, router: TestBed.inject(Router), location: TestBed.inject(Location) };
}

describe('Seitenwechsel mit Bewegung (SCRUM-315)', () => {
  afterEach(() => {
    delete (document as Partial<Document>).startViewTransition;
    delete document.documentElement.dataset['pageMove'];
    vi.restoreAllMocks();
  });

  it('tiefer und mit „‹“ zurück: je Richtung ein Übergang', async () => {
    const { seen, origin, router } = await setup();
    expect(seen).toEqual(['forward']);
    origin.go(origin.target('/kader'));
    await vi.waitFor(() => expect(router.url).toBe('/kader'));
    expect(seen).toEqual(['forward', 'back']);
  });

  it('das Ende eines abgebrochenen Wechsels löscht die Richtung des neuen nicht', async () => {
    const { running, harness } = await setup();
    await harness.navigateByUrl('/events');
    running[0].end();
    await Promise.resolve();
    expect(document.documentElement.dataset['pageMove']).toBe('fade');
    running[1].end();
    await vi.waitFor(() => expect(document.documentElement.dataset['pageMove']).toBeUndefined());
  });

  it('iPhone: „Zurück“ des Browsers (Wischgeste) ohne, „‹“ der App mit Übergang', async () => {
    vi.spyOn(navigator, 'vendor', 'get').mockReturnValue('Apple Computer, Inc.');
    const { seen, origin, harness, router, location } = await setup();
    location.back();
    await vi.waitFor(() => expect(router.url).toBe('/kader'));
    expect(seen).toEqual(['forward', 'none']);
    await harness.navigateByUrl('/profile/p1');
    origin.go(origin.target('/kader'));
    await vi.waitFor(() => expect(router.url).toBe('/kader'));
    expect(seen).toEqual(['forward', 'none', 'forward', 'back']);
  });

  it('andere Browser: „Zurück“ des Geräts geht mit Übergang zurück', async () => {
    vi.spyOn(navigator, 'vendor', 'get').mockReturnValue('Google Inc.');
    const { seen, router, location } = await setup();
    location.back();
    await vi.waitFor(() => expect(router.url).toBe('/kader'));
    expect(seen).toEqual(['forward', 'back']);
  });

  it('meldet der Browser eine eigene Bewegung, startet die App keine', async () => {
    const { seen, router } = await setup();
    // So reicht Angulars Location das Ereignis des Browsers weiter; jsdom kennt `hasUAVisualTransition` nicht.
    const location = TestBed.inject(Location) as unknown as { _subject: { next: (event: unknown) => void } };
    location._subject.next({ url: '/kader', pop: true, type: 'popstate', state: { navigationId: 1 }, hasUAVisualTransition: true });
    await vi.waitFor(() => expect(router.url).toBe('/kader'));
    expect(seen).toEqual(['forward']);
  });

  it('ein Tipp während des Wechsels beendet ihn sofort', async () => {
    const { running, harness } = await setup();
    running[0].end();
    await harness.navigateByUrl('/events');
    expect(document.documentElement.dataset['pageMove']).toBe('fade');
    window.dispatchEvent(new MouseEvent('pointerdown'));
    await vi.waitFor(() => expect(document.documentElement.dataset['pageMove']).toBeUndefined());
  });
});
