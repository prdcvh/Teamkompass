import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { defaultArea } from './event-areas';
import { EventRating } from './event-rating';

/** Die Bereiche „Anwesenheit · Bewertung · Details“ der Event-Seite (SCRUM-321). */

describe('Vorwahl des Bereichs nach dem Datum (Europe/Berlin)', () => {
  it.each([
    ['vorher', '2026-10-10', '2026-10-09T12:00:00Z', 'attendance'],
    ['am Tag', '2026-10-10', '2026-10-10T08:00:00Z', 'attendance'],
    ['am Tag, kurz nach Mitternacht (Sommerzeit)', '2026-10-10', '2026-10-09T22:00:00Z', 'attendance'],
    ['am Tag, 23:59 Uhr (Sommerzeit)', '2026-10-10', '2026-10-10T21:59:00Z', 'attendance'],
    ['danach, ab Mitternacht (Sommerzeit)', '2026-10-10', '2026-10-10T22:00:00Z', 'rating'],
    ['am Tag, 23:59 Uhr (Winterzeit)', '2026-12-10', '2026-12-10T22:59:00Z', 'attendance'],
    ['danach, ab Mitternacht (Winterzeit)', '2026-12-10', '2026-12-10T23:00:00Z', 'rating'],
    ['danach', '2026-10-10', '2026-10-13T08:00:00Z', 'rating'],
  ])('%s', (_name, date, now, area) => {
    expect(defaultArea(date, new Date(now))).toBe(area);
  });
});

describe('Event-Seite: drei Bereiche (SCRUM-321)', () => {
  let firebase: FakeFirebase;
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  const isMobile = signal(true);

  interface Options {
    now?: string;
    mobile?: boolean;
    role?: 'trainer' | 'physio';
    type?: 'Training' | 'Spiel';
  }

  function setup({ now = '2026-10-10T08:00:00Z', mobile = true, role = 'trainer', type = 'Training' }: Options = {}) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    isMobile.set(mobile);
    firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type, title: 'Erster Termin', date: '2026-10-10', startTime: '18:00', location: 'Platz 1' });
    firebase.events.events.set('e2', { type: 'Training', title: 'Früherer Termin', date: '2026-10-01' });
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit' });
    firebase.players.players.set('p2', { name: 'Elias Wagner', positions: ['RV'], number: 2, birthdate: '2012-06-06', status: 'Fit', consentStatus: 'revoked' });
    firebase.ratings.ratings.set('e1', new Map([['p1', { attendance: 'absent', playerId: 'p1' }]]));
    params = new BehaviorSubject(convertToParamMap({ id: 'e1' }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ...provideFakeFirebase(firebase),
        { provide: LayoutService, useValue: { isMobile } },
        { provide: ActivatedRoute, useValue: { paramMap: params } },
      ],
    });
    TestBed.inject(SessionService).role.set(role);
  }

  afterEach(() => vi.useRealTimers());

  type Page = ComponentFixture<EventRating>;
  const root = (page: Page) => page.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(page: Page, selector: string) => root(page).querySelector<T>(selector);
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const selected = (page: Page) => text(q(page, 'tk-segmented [aria-selected="true"]'));
  const visible = (page: Page) =>
    ['tk-attendance-area', 'tk-rating-area', 'tk-details-area'].filter((name) => q(page, name) && !q(page, name)!.hidden);

  async function open(): Promise<Page> {
    const page = TestBed.createComponent(EventRating);
    await vi.waitFor(() => {
      page.detectChanges();
      expect(q(page, 'tk-segmented')).not.toBeNull();
    });
    return page;
  }

  async function choose(page: Page, area: 'attendance' | 'rating' | 'details') {
    q(page, `#event-area-${area}`)!.click();
    page.detectChanges();
    await page.whenStable();
  }

  it.each([
    ['am Tag', '2026-10-10T08:00:00Z', 'Anwesenheit', 'tk-attendance-area'],
    ['vorher', '2026-10-09T08:00:00Z', 'Anwesenheit', 'tk-attendance-area'],
    ['danach', '2026-10-11T08:00:00Z', 'Bewertung', 'tk-rating-area'],
  ])('%s ist „%3$s“ vorgewählt und nur dieser Bereich sichtbar', async (_name, now, label, area) => {
    setup({ now });
    const page = await open();
    expect(selected(page)).toBe(label);
    expect(visible(page)).toEqual([area]);
    const panel = q(page, '[role="tabpanel"]')!;
    expect(q(page, '[aria-selected="true"]')!.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(q(page, '[aria-selected="true"]')!.id);
  });

  it('wechselt auf Tipp; der Fortschritt steht unter dem Umschalter, „Anwesenheit“ hat eigene Zähler (SCRUM-322)', async () => {
    setup();
    const page = await open();
    for (const area of ['attendance', 'rating', 'details'] as const) {
      await choose(page, area);
      expect(visible(page)).toEqual([`tk-${area}-area`]);
      const bar = q(page, '.area-bar')!;
      const own = area === 'attendance'; // dort zählt die Anwesenheit selbst – nie zwei Fortschritte übereinander
      expect([...bar.children].map((child) => child.tagName + '.' + child.className)).toEqual(own ? ['TK-SEGMENTED.'] : ['TK-SEGMENTED.', 'DIV.progress']);
      if (own) expect(text(q(page, 'tk-attendance-area .counts'))).toBe('0 anwesend 1 fehlt 1 offen');
      else expect(text(bar.querySelector('.progress-label'))).toBe('1 von 2 erfasst');
    }
  });

  it('mitten im Ansehen wechselt der Bereich nicht, auch wenn Mitternacht vorbeigeht', async () => {
    setup({ now: '2026-10-10T21:59:00Z' });
    const page = await open();
    vi.setSystemTime(new Date('2026-10-10T22:01:00Z'));
    firebase.events.events.set('e1', { ...firebase.events.events.get('e1'), notes: 'neu' });
    firebase.events.emitEvents();
    page.detectChanges();
    await page.whenStable();
    expect(selected(page)).toBe('Anwesenheit');
  });

  it('behält die eigene Wahl je Event, wenn man zurückkommt', async () => {
    setup();
    const first = await open();
    await choose(first, 'details');
    params.next(convertToParamMap({ id: 'e2' }));
    await vi.waitFor(() => {
      first.detectChanges();
      expect(text(q(first, 'h1'))).toBe('Früherer Termin');
    });
    expect(selected(first)).toBe('Bewertung'); // anderes Event: eigene Vorwahl
    first.destroy();

    params.next(convertToParamMap({ id: 'e1' }));
    const again = await open();
    expect(selected(again)).toBe('Details');
  });

  it('Anwesenheit: alle Spieler mit Umschalter, Hinweis zur widerrufenen Einwilligung am Spieler, speichert sofort', async () => {
    setup();
    const page = await open();
    const rows = [...root(page).querySelectorAll('tk-attendance-area li')];
    expect(rows.map((row) => text(row.querySelector('strong')))).toEqual(['Jonas Keller', 'Elias Wagner']);
    expect(rows[0].getAttribute('data-tone')).toBe('red');
    expect(text(rows[1].querySelector('.consent-chip'))).toContain('Einwilligung widerrufen');
    expect(text(rows[1].querySelector('.consent-note'))).toContain('Die Datennutzung für Elias Wagner');
    expect(rows[0].querySelector('.consent-chip')).toBeNull();
    const buttons = [...rows[1].querySelectorAll<HTMLButtonElement>('.choices button')];
    expect(buttons.map((button) => button.title)).toEqual(['Anwesend', 'Teilweise', 'Fehlt']);
    buttons[0].click();
    await vi.waitFor(() => expect(firebase.ratings.ratings.get('e1')?.get('p2')).toMatchObject({ attendance: 'present' }));
    // „Bewertung“ zeigt den Wert sofort.
    await choose(page, 'rating');
    q<HTMLButtonElement>(page, '.stepper-nav button:last-of-type')!.click();
    page.detectChanges();
    expect(q<HTMLSelectElement>(page, '.rating-card select')!.value).toBe('present');
  });

  it('Anwesenheit bei Spielen: zusätzlich „Nicht im Kader“', async () => {
    setup({ type: 'Spiel' });
    const page = await open();
    expect([...root(page).querySelectorAll<HTMLButtonElement>('tk-attendance-area li:first-child .choices button')].map((button) => button.title)).toContain('Nicht im Kader');
  });

  it('„Bewertung“ bleibt beim Umschalten erhalten (Spielerkarte)', async () => {
    setup();
    const page = await open();
    await choose(page, 'rating');
    q<HTMLButtonElement>(page, '.stepper-nav button:last-of-type')!.click();
    page.detectChanges();
    await choose(page, 'details');
    await choose(page, 'rating');
    expect(text(q(page, '.position'))).toBe('2 / 2');
  });

  it.each([true, false])('„Live-Modus“ ist beim Training eine eigene Hauptaktion (Handy: %s)', async (mobile) => {
    setup({ mobile });
    const page = await open();
    const live = q<HTMLAnchorElement>(page, '.live-start')!;
    expect(live.getAttribute('href')).toBe('/events/e1/live');
    expect(live.getAttribute('data-variant') ?? live.className).toContain('primary');
    expect(root(page).querySelectorAll('.live-start')).toHaveLength(1);
    // Am Handy ein eigener Knopf unter dem Kopf, am Computer rechts im Kopf.
    expect(live.parentElement?.classList.contains(mobile ? 'page' : 'head-actions')).toBe(true);
  });

  it('kein „Live-Modus“ bei Spielen und für die Medizin', async () => {
    setup({ type: 'Spiel' });
    expect(q(await open(), '.live-start')).toBeNull();
    TestBed.resetTestingModule();
    setup({ role: 'physio' });
    expect(q(await open(), '.live-start')).toBeNull();
  });
});
