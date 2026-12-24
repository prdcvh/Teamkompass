import { Location } from '@angular/common';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { LayoutService } from '../../core/shell/layout.service';
import { ListFilters } from '../../core/shell/list-filters';
import { Profile } from './profile';
import { q, qa, text } from './testing/profile-fixture';

@Component({ template: 'Kader' })
class Squad {}

/** Reiter, Unteransichten, Spielerwechsel und Sprungziele mit echter Adresse (SCRUM-326). */
describe('Profil: Wege durch die Bereiche', () => {
  const scrolled = vi.fn();
  beforeEach(() => {
    scrolled.mockClear();
    Element.prototype.scrollIntoView = scrolled;
  });
  afterEach(() => document.querySelectorAll('[ng-version]').forEach((element) => element.remove()));

  async function open(url: string, options: { mobile?: boolean; setup?: (firebase: FakeFirebase) => void } = {}) {
    const firebase = new FakeFirebase();
    const player = (name: string, number: number, extra: Record<string, unknown> = {}) => ({ name, number, positions: ['ZM'], birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted', ...extra });
    firebase.players.players.set('p1', player('Anton Acht', 8));
    firebase.players.players.set('p2', player('Zeno Zwei', 2));
    firebase.players.players.set('p3', player('Ben Neun', 9, { status: 'Verletzt' }));
    firebase.events.events.set('e1', { type: 'Training', title: 'Training', date: '2026-09-01', intensity: 2 });
    options.setup?.(firebase);
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        provideRouter([{ path: 'kader', component: Squad }, { path: 'profile', component: Profile }, { path: 'profile/:id', component: Profile }]),
        { provide: LayoutService, useValue: { isMobile: signal(options.mobile ?? true) } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    TestBed.inject(SessionService).uid.set('uid-trainer');
    // Wie beim App-Start: Ohne das bleibt „Zurück“ im Test ohne Wirkung.
    TestBed.inject(Router).setUpLocationChangeListener();
    const harness = await RouterTestingHarness.create();
    const host = harness.fixture;
    // Im Dokument, sonst gibt es keinen Fokus.
    document.body.appendChild(host.nativeElement as HTMLElement);
    await harness.navigateByUrl(url);
    const until = (check: () => void) =>
      vi.waitFor(() => {
        host.detectChanges();
        check();
      });
    await until(() => expect(q(host, 'tk-profile-hero')).not.toBeNull());
    const view = () => q(host, '.area-panel')?.getAttribute('data-view');
    const name = () => text(q(host, '.hero-title'));
    const click = async (selector: string) => {
      const element = q<HTMLElement>(host, selector);
      expect(element, selector).not.toBeNull();
      element!.focus();
      element!.click();
      await host.whenStable();
      host.detectChanges();
    };
    const url$ = () => TestBed.inject(Router).url;
    return { host, harness, until, view, name, click, url: url$, firebase };
  }

  const TAB = (value: string) => `#profile-area-${value}`;
  const NEXT = 'tk-profile-hero .next';
  const PREVIOUS = 'tk-profile-hero .previous';

  it('drei Reiter; der offene steht in der Adresse und ist mit der Fläche darunter verbunden', async () => {
    const page = await open('/profile/p1');
    expect(qa(page.host, '.area-bar [role="tab"]').map(text)).toEqual(['Übersicht', 'Entwicklung', 'Belastung']);
    expect(page.view()).toBe('uebersicht');
    await page.click(TAB('belastung'));
    expect(page.view()).toBe('belastung');
    expect(page.url()).toBe('/profile/p1?bereich=belastung');
    expect(q(page.host, TAB('belastung'))!.getAttribute('aria-selected')).toBe('true');
    expect(q(page.host, '.area-panel')!.getAttribute('aria-labelledby')).toBe('profile-area-belastung');
    await page.click(TAB('uebersicht'));
    expect(page.url()).toBe('/profile/p1');
  });

  it('beim Spielerwechsel bleibt der Bereich, auch eine Unteransicht; Pfeile folgen der Reihenfolge im Kader', async () => {
    const page = await open('/profile/p1?bereich=messwerte');
    expect(page.name()).toBe('Anton Acht');
    await page.click(NEXT); // nach Rückennummer: 2, 8, 9
    await page.until(() => expect(page.name()).toBe('Ben Neun'));
    expect(page.view()).toBe('messwerte');
    expect(page.url()).toBe('/profile/p3?bereich=messwerte');
    // Am Ende gesperrt, aber weiter erreichbar: Der Fokus geht nicht verloren.
    expect(q(page.host, NEXT)!.getAttribute('aria-disabled')).toBe('true');
    expect(q(page.host, NEXT)!.getAttribute('aria-label')).toBe('Nächster Spieler: keiner');
    await page.click(NEXT);
    expect(page.name()).toBe('Ben Neun');
    expect(q(page.host, PREVIOUS)!.getAttribute('aria-label')).toBe('Vorheriger Spieler: Anton Acht');
  });

  it.each([
    ['name', ['Anton Acht', 'Ben Neun', 'Zeno Zwei']],
    ['status', ['Zeno Zwei', 'Anton Acht', 'Ben Neun']],
  ] as const)('Sortierung im Kader „%s“ gilt auch für die Pfeile, Filter dort nicht', async (sort, order) => {
    const page = await open('/profile/p1');
    const filters = TestBed.inject(ListFilters);
    filters.squadSort.set(sort);
    page.host.detectChanges();
    while (q(page.host, PREVIOUS)!.getAttribute('aria-disabled') !== 'true') {
      const before = page.name();
      await page.click(PREVIOUS);
      await page.until(() => expect(page.name()).not.toBe(before));
    }
    const seen = [page.name()];
    while (q(page.host, NEXT)!.getAttribute('aria-disabled') !== 'true') {
      await page.click(NEXT);
      await page.until(() => expect(page.name()).not.toBe(seen.at(-1)));
      seen.push(page.name());
    }
    expect(seen).toEqual(order);
  });

  it('Unteransicht: „‹“ und die Zurück-Geste führen zum Reiter, der Fokus steht wieder auf der Zeile', async () => {
    const page = await open('/profile/p1?bereich=belastung');
    await page.click('#open-messwerte');
    expect(page.view()).toBe('messwerte');
    expect(page.url()).toBe('/profile/p1?bereich=messwerte');
    expect(text(q(page.host, '[data-testid="view-up"]'))).toBe('Belastung');
    await vi.waitFor(() => expect(document.activeElement?.id).toBe('profile-area-panel'));
    await page.click('[data-testid="view-up"]');
    await page.until(() => expect(page.view()).toBe('belastung'));
    await vi.waitFor(() => expect(document.activeElement?.id).toBe('open-messwerte'));

    await page.click('#open-messwerte');
    TestBed.inject(Location).back();
    await page.until(() => expect(page.view()).toBe('belastung'));
    expect(page.url()).toBe('/profile/p1?bereich=belastung');
  });

  it('direkt geöffnete Unteransicht: „‹“ führt trotzdem zum Reiter und nicht aus dem Profil', async () => {
    const page = await open('/profile/p1?bereich=historie');
    await page.click('[data-testid="view-up"]');
    await page.until(() => expect(page.view()).toBe('leistung'));
    await page.click('[data-testid="view-up"]');
    await page.until(() => expect(page.view()).toBe('uebersicht'));
    expect(page.url()).toBe('/profile/p1');
  });

  it.each([
    ['einwilligung', 'verwaltung', 'einwilligung'],
    ['gl-title', 'wachstum', 'gl-title'],
    ['plans-title', 'entwicklung', 'plans-title'],
    ['absences-title', 'abwesenheiten', 'absences-title'],
    ['measurements-title', 'messwerte', 'measurements-title'],
  ])('bisheriger Link „#%s“ öffnet „%s“ und springt an die Stelle', async (fragment, view, id) => {
    const page = await open(`/profile/p1#${fragment}`);
    expect(page.view()).toBe(view);
    await page.until(() => expect(document.activeElement?.id).toBe(id));
    expect(scrolled.mock.contexts).toContain(document.getElementById(id));
  });

  it('Sprung zur Einwilligung geht auch aus dem offenen Profil und nach einem Reiterwechsel erneut', async () => {
    const page = await open('/profile/p1?bereich=belastung');
    for (let round = 0; round < 2; round++) {
      scrolled.mockClear();
      await page.harness.navigateByUrl('/profile/p1#einwilligung');
      await page.until(() => expect(page.view()).toBe('verwaltung'));
      await vi.waitFor(() => expect(scrolled.mock.contexts).toContain(q(page.host, '#einwilligung')));
      await page.click(TAB('entwicklung'));
      expect(page.url()).toBe('/profile/p1?bereich=entwicklung');
    }
  });

  it('Wachstumshinweis der Belastung führt zum Verlauf „Wachstum, Belastung und Befinden“ (SCRUM-257)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-02T12:00:00') });
    try {
      const page = await open('/profile/p1?bereich=belastung', {
        setup: (firebase) => firebase.records.playerRecords.set('p1/measurements', new Map([['m1', { date: '2026-06-20', height: '150', weight: '40' }], ['m2', { date: '2026-10-01', height: '155', weight: '42' }]])),
      });
      await page.until(() => expect(q(page.host, '[data-test="lx-growth-link"]')).not.toBeNull());
      await page.click('[data-test="lx-growth-link"]');
      expect(page.view()).toBe('wachstum');
      await page.until(() => expect(document.activeElement?.id).toBe('gl-title'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('Unbekanntes in der Adresse führt zur Übersicht', async () => {
    expect((await open('/profile/p1?bereich=gibtsnicht#sonstwo')).view()).toBe('uebersicht');
  });

  it('am Handy: „‹ Kader“ und Pfeile statt Auswahlliste; auf „Profile“ ohne Spieler in der Adresse bleibt die Auswahl', async () => {
    const page = await open('/profile/p1');
    expect(q(page.host, 'tk-page-head a')!.getAttribute('href')).toBe('/kader');
    expect(q(page.host, '.picker')).toBeNull();
    await page.harness.navigateByUrl('/profile');
    await page.until(() => expect(q(page.host, '.picker')).not.toBeNull());
    expect(page.name()).toBe('Zeno Zwei'); // kleinste Nummer
  });

  it('nur wer Trainer ist, sieht „Verwaltung“, Taktik und Trainingspunkte; die Adresse hilft nicht', async () => {
    const page = await open('/profile/p1?bereich=verwaltung');
    expect(q(page.host, 'tk-profile-admin')).not.toBeNull();
    TestBed.inject(SessionService).role.set('physio');
    await page.until(() => expect(page.view()).toBe('uebersicht'));
    expect(q(page.host, 'tk-profile-admin')).toBeNull();
    expect(q(page.host, '#open-verwaltung')).toBeNull();
    for (const [view, card] of [['taktik', 'tk-tactic-diagnostics-card'], ['punkte', 'tk-training-points-card']]) {
      await page.harness.navigateByUrl(`/profile/p1?bereich=${view}`);
      await page.until(() => expect(page.view()).toBe('entwicklung'));
      expect(q(page.host, card), view).toBeNull();
      expect(q(page.host, `#open-${view}`), view).toBeNull();
    }
  });
});
