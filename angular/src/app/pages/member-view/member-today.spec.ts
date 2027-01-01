import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { MemberView } from './member-view';
import { ANY_ROUTE, openTab } from './testing/member-tabs';

/** „Heute“ (SCRUM-558): große Karte mit dem nächsten Termin, darunter nur, was zu tun ist. Mittwoch, 04.11.2026. */
describe('Spieleransicht: „Heute“ mit Terminkarte und Aufgaben (SCRUM-558)', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-04T10:00:00+01:00') }));
  afterEach(() => vi.useRealTimers());

  const training = (date: string, more: Record<string, unknown> = {}) => ({ type: 'Training', title: 'Passspiel', date, startTime: '18:00', durationMinutes: 90, location: 'Kunstrasen', exertion: 4, ...more });
  const yes = { playerId: 'p1', status: 'yes', reason: '', by: 'player' };

  async function render(role: Role, seed: (firebase: FakeFirebase) => void) {
    const firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted' });
    firebase.players.readablePlayerDocs = new Set(['p1']);
    seed(firebase);
    TestBed.configureTestingModule({ providers: [provideRouter(ANY_ROUTE), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(true) } }] });
    const session = TestBed.inject(SessionService);
    session.role.set(role);
    session.uid.set('u1');
    session.playerId.set('p1');
    const fixture = TestBed.createComponent(MemberView);
    const root = fixture.nativeElement as HTMLElement;
    const until = (check: () => void) =>
      vi.waitFor(() => {
        TestBed.tick();
        fixture.detectChanges();
        check();
      });
    await until(() => expect(root.querySelector('tk-member-today')).not.toBeNull());
    return { firebase, root, until, hero: () => text(root.querySelector('tk-member-next tk-hero')), answer: () => text(root.querySelector('tk-member-next .rsvp-state')), summary: () => text(root.querySelector('[data-testid="todo-summary"]')) };
  }
  const text = (element: Element | null | undefined) => element?.textContent?.replaceAll('\u00ad', '').replace(/\s+/g, ' ').trim() ?? '';
  /** Gestern dabei gewesen, der Check-in ist offen. */
  const yesterday = (f: FakeFirebase) => {
    f.events.events.set('g', training('2026-11-03'));
    f.ratings.ratings.set('g', new Map([['p1', { playerId: 'p1', attendance: 'present' }]]));
  };

  it('Karte nennt Art, Tag, Uhrzeit, Gegner, Ort und den eigenen Stand; eine Zusage ändert ihn sofort', async () => {
    const { root, until, hero, answer, summary } = await render('player', (f) => f.events.events.set('s', { type: 'Spiel', title: 'Heimspiel', opponent: 'SV Nord', date: '2026-11-07', startTime: '11:00', location: 'Platz 1' }));
    await until(() => expect(answer()).toBe('Noch offen'));
    // Der Stand steht groß unter dem Bild (SCRUM-329), nicht noch einmal darin.
    expect(hero()).not.toContain('Noch offen');
    for (const part of ['Nächstes Spiel · in 3 Tagen', 'Sa., 07.11. · 11:00 Uhr', 'Heimspiel', 'gegen SV Nord · Platz 1']) expect(hero()).toContain(part);
    await until(() => expect(summary()).toBe('Nur deine Antwort zum nächsten Termin fehlt noch.'));
    root.querySelector<HTMLButtonElement>('tk-member-next button[value="yes"]')!.click();
    await until(() => expect(answer()).toBe('Zugesagt'));
    await until(() => expect(summary()).toBe('Alles erledigt. Gerade ist nichts offen.'));
    expect(root.querySelector('tk-member-today tk-card .sr')).toBeNull();
  });

  it('nach dem Training steht abends schon der folgende Termin da', async () => {
    vi.setSystemTime(new Date('2026-11-04T20:00:00+01:00'));
    const { until, hero } = await render('player', (f) => {
      f.events.events.set('h', training('2026-11-04', { title: 'Schon vorbei' }));
      f.events.events.set('m', training('2026-11-05', { title: 'Zweikampf' }));
    });
    await until(() => expect(hero()).toContain('Zweikampf'));
    expect(hero()).toContain('Morgen · 18:00 Uhr');
    expect(hero()).not.toContain('Schon vorbei');
  });

  it('offener Check-in: Die Terminkarte ist flach, damit er ohne Scrollen geht; sonst groß', async () => {
    const size = (root: HTMLElement) => root.querySelector('tk-member-next .next-card')?.getAttribute('data-size');
    const next = (f: FakeFirebase) => f.events.events.set('m', training('2026-11-05'));
    const open = await render('player', (f) => (yesterday(f), next(f)));
    await open.until(() => expect(open.root.querySelector('tk-member-today .sr')).not.toBeNull());
    await open.until(() => expect(size(open.root)).toBe('compact'));
    TestBed.resetTestingModule();
    const quiet = await render('player', next);
    await quiet.until(() => expect(quiet.hero()).toContain('Morgen'));
    expect(size(quiet.root)).toBe('hero');
  });

  it('kein Termin: kurze Karte und ein Satz statt leerer Karten', async () => {
    const { root, until, hero, summary } = await render('parent', () => undefined);
    await until(() => expect(summary()).toBe('Alles erledigt. Gerade ist nichts offen.'));
    expect(hero()).toBe('Kein Termin geplant');
    expect(root.querySelectorAll('tk-member-today tk-card')).toHaveLength(0);
    expect(root.querySelector('tk-member-today tk-rsvp-panel')).toBeNull();
  });

  it('offener Check-in und fehlende Antworten stehen darunter, dann ist nicht „alles erledigt“', async () => {
    const { root, until, summary } = await render('player', (f) => {
      yesterday(f);
      f.events.events.set('a', training('2026-11-05'));
      f.events.events.set('b', training('2026-11-06'));
      f.events.events.set('c', training('2026-11-07'));
      f.events.events.set('d', training('2026-11-20'));
      f.rsvp.set('a', 'p1', yes);
      f.rsvp.set('b', 'p1', yes);
    });
    await until(() => expect(text(root.querySelector('[data-testid="todo-rsvp"]'))).toContain('Noch 1 Termin diese Woche'));
    expect(root.querySelector('[data-testid="todo-rsvp"]')!.getAttribute('href')).toBe('/ansicht/termine');
    expect(root.querySelector('tk-member-today .sr-form')).not.toBeNull();
    expect(summary()).toBe('');
  });

  it('eigene Angaben nicht geladen: kein „Alles erledigt“', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { until, summary } = await render('player', (f) => f.selfReports.watchErrors.set('selfReports', { code: 'unavailable' }));
    await until(() => expect(summary()).toBe('Nicht alles konnte geprüft werden.'));
  });

  it('Belastung mit eigenem Schritt: Zeile unter „Heute“ öffnet die Einordnung unter „Ich“', async () => {
    const { root, until, summary } = await render('player', (f) => {
      yesterday(f);
      [1, 4, 8, 11, 15, 18, 22, 25, 29, 32].forEach((ago) => {
        const date = new Date(Date.UTC(2026, 10, 4 - ago)).toISOString().slice(0, 10);
        f.events.events.set(`t${ago}`, training(date, { exertion: ago < 7 ? 9 : 2 }));
        f.ratings.ratings.set(`t${ago}`, new Map([['p1', { playerId: 'p1', attendance: 'present', minutes: 90 }]]));
      });
    });
    const row = () => root.querySelector<HTMLAnchorElement>('[data-testid="todo-load"]');
    await until(() => expect(text(row())).toContain('Genauer hinschauen'));
    expect(text(row())).toContain('Sprich vor der nächsten');
    expect(row()!.getAttribute('href')).toBe('/ansicht/ich#belastung');
    expect(summary()).toBe('');
    expect(root.querySelector('[data-tab="heute"] tk-member-load-card')).toBeNull();
    await openTab('/ansicht/ich');
    await TestBed.inject(Router).navigateByUrl('/ansicht/ich#belastung');
    await until(() => expect(root.querySelector('#belastung > .toggle')?.getAttribute('aria-expanded')).toBe('true'));
    expect(text(root.querySelector('#belastung > .toggle'))).toContain('Genauer hinschauen');
  });

  it('„Jetzt angeben“ unter „Ich“ führt zu „Zu erledigen“ unter „Heute“, mit Fokus', async () => {
    const { root, until } = await render('player', yesterday);
    document.body.append(root);
    await openTab('/ansicht/ich');
    await until(() => expect(root.querySelector('[data-test="load-report"]')).not.toBeNull());
    root.querySelector<HTMLButtonElement>('[data-test="load-report"]')!.click();
    await until(() => expect(TestBed.inject(Router).url).toBe('/ansicht#check-in'));
    await until(() => expect(document.activeElement?.id).toBe('todo-title'));
    root.remove();
  });
});
