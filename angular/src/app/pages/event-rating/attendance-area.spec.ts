import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { RsvpService } from '../../core/rsvp/rsvp.service';
import { addDays, todayIso } from '../../core/shared/dates';
import { LayoutService } from '../../core/shell/layout.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { ToastService } from '../../ui/toast/toast.service';
import { EventRating } from './event-rating';

/** Bereich „Anwesenheit“: ganzer Kader, ein Tipp je Spieler (SCRUM-322). */
describe('Anwesenheit in einem Rutsch (SCRUM-322)', () => {
  let firebase: FakeFirebase;
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  type Page = ComponentFixture<EventRating>;

  interface Options {
    type?: 'Training' | 'Spiel';
    players?: number;
    stored?: Record<string, Record<string, unknown>>;
    consent?: Record<string, string>;
    team?: string;
    rsvp?: Record<string, { status: 'yes' | 'no'; reason?: string }>;
  }

  function setup({ type = 'Training', players = 4, stored = {}, consent = {}, team, rsvp = {} }: Options = {}) {
    firebase = new FakeFirebase();
    const date = addDays(todayIso(), 1);
    firebase.events.events.set('e1', { type, title: 'Morgen', date });
    firebase.events.events.set('e2', { type: 'Training', title: 'Übermorgen', date: addDays(todayIso(), 2) });
    for (let n = 1; n <= players; n += 1) {
      firebase.players.players.set(`p${n}`, { name: `Spieler ${n}`, number: n, positions: ['ZM'], birthdate: '2012-05-05', status: 'Fit', ...(consent[`p${n}`] ? { consentStatus: consent[`p${n}`] } : {}) });
    }
    firebase.ratings.ratings.set('e1', new Map(Object.entries(stored).map(([id, data]) => [id, { ...data, playerId: id }])));
    for (const [id, answer] of Object.entries(rsvp)) firebase.rsvp.set('e1', id, { playerId: id, reason: '', by: 'parent', ...answer });
    params = new BehaviorSubject(convertToParamMap({ id: 'e1' }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ...provideFakeFirebase(firebase),
        { provide: LayoutService, useValue: { isMobile: signal(true) } },
        { provide: ActivatedRoute, useValue: { paramMap: params } },
      ],
    });
    if (team) vi.spyOn(TestBed.inject(CurrentTeam), 'id').mockReturnValue(team);
    TestBed.inject(SessionService).role.set('trainer');
    TestBed.inject(RsvpService); // läuft sonst über die Shell
  }

  const root = (page: Page) => page.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(page: Page, selector: string) => root(page).querySelector<T>(selector);
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const rows = (page: Page) => [...root(page).querySelectorAll('tk-attendance-area li')];
  const row = (page: Page, n: number) => rows(page).find((item) => text(item.querySelector('.number')) === String(n))!;
  const button = (page: Page, n: number, value: string) => row(page, n).querySelector<HTMLButtonElement>(`[data-value="${value}"]`)!;
  const pressed = (page: Page, n: number) => [...row(page, n).querySelectorAll('[aria-pressed="true"]')].map((item) => item.getAttribute('data-value'));
  const counts = (page: Page) => text(q(page, 'tk-attendance-area .counts'));
  const saved = (id: string, event = 'e1') => firebase.ratings.ratings.get(event)?.get(id)?.['attendance'];
  const toast = () => TestBed.inject(ToastService).current();

  async function open(): Promise<Page> {
    const page = TestBed.createComponent(EventRating);
    await vi.waitFor(() => {
      page.detectChanges();
      expect(rows(page).length).toBeGreaterThan(0);
    });
    return page;
  }

  function tap(page: Page, element: HTMLElement): void {
    element.click();
    page.detectChanges();
  }

  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['Training', ['present', 'limited', 'absent']],
    ['Spiel', ['present', 'limited', 'absent', 'excluded']],
  ] as const)('%s: jede Möglichkeit speichert mit einem Tipp, derselbe Tipp stellt auf „Offen“ zurück', async (type, values) => {
    setup({ type });
    const page = await open();
    expect([...row(page, 1).querySelectorAll('.choices button')].map((item) => item.getAttribute('data-value'))).toEqual(values);
    expect(row(page, 1).querySelector('.choices')!.getAttribute('aria-label')).toBe('Anwesenheit: Spieler 1');
    for (const value of values) {
      tap(page, button(page, 1, value));
      expect(pressed(page, 1)).toEqual([value]);
      await vi.waitFor(() => expect(saved('p1')).toBe(value));
      expect(button(page, 1, value).getAttribute('aria-label')).toContain('Spieler 1: ');
    }
    tap(page, button(page, 1, values.at(-1)!));
    expect(pressed(page, 1)).toEqual([]);
    await vi.waitFor(() => expect(saved('p1')).toBe('open'));
    expect(rows(page)).toHaveLength(4);
  });

  it('Zähler rechnen mit, „Bewertung“ zeigt den Wert sofort', async () => {
    setup({ type: 'Spiel' });
    const page = await open();
    expect(counts(page)).toBe('0 anwesend 0 fehlt 4 offen');
    tap(page, button(page, 1, 'present'));
    tap(page, button(page, 2, 'limited'));
    tap(page, button(page, 3, 'absent'));
    tap(page, button(page, 4, 'excluded'));
    expect(counts(page)).toBe('1 anwesend 1 teilweise 1 fehlt 1 nicht im Kader 0 offen');
    tap(page, q(page, '#event-area-rating')!);
    expect(q<HTMLSelectElement>(page, '.rating-card .attendance select')!.value).toBe('present');
    expect(text(q(page, '.progress-label'))).toBe('2 von 4 erfasst'); // Berechnung unverändert: „Fehlt“ und „Nicht im Kader“
  });

  it('„Nur offene“ zeigt die offenen; beim Tippen verschwindet keine Zeile unter dem Finger', async () => {
    setup({ stored: { p2: { attendance: 'present' } } });
    const page = await open();
    const filter = () => q<HTMLButtonElement>(page, '.only-open')!;
    tap(page, filter());
    expect(filter().getAttribute('aria-pressed')).toBe('true');
    expect(rows(page).map((item) => text(item.querySelector('strong')))).toEqual(['Spieler 1', 'Spieler 3', 'Spieler 4']);
    tap(page, button(page, 1, 'present'));
    expect(rows(page)).toHaveLength(3);
    tap(page, filter());
    tap(page, filter()); // neu eingeschaltet: nur noch die jetzt offenen
    expect(rows(page)).toHaveLength(2);
    tap(page, filter());
    tap(page, q(page, '.all-present')!);
    tap(page, filter());
    expect(rows(page)).toHaveLength(0);
    expect(text(q(page, 'tk-attendance-area .empty'))).toContain('Niemand ist mehr offen.');
  });

  it('„Alle anwesend“ setzt nur die offenen (25 Spieler), alles wird gespeichert; „Rückgängig“ nimmt genau diese zurück', async () => {
    setup({ players: 25, stored: { p2: { attendance: 'limited' }, p3: { attendance: 'absent' } } });
    const page = await open();
    tap(page, q(page, '.all-present')!);
    expect(counts(page)).toBe('23 anwesend 1 teilweise 1 fehlt 0 offen');
    expect(toast()?.text).toBe('23 Spieler auf anwesend gesetzt');
    expect(toast()?.action?.label).toBe('Rückgängig');
    expect(q<HTMLButtonElement>(page, '.all-present')!.disabled).toBe(true);
    await vi.waitFor(() => expect([...firebase.ratings.ratings.get('e1')!.values()].filter((data) => data['attendance'] === 'present')).toHaveLength(23));
    toast()!.action!.run();
    page.detectChanges();
    expect(counts(page)).toBe('0 anwesend 1 teilweise 1 fehlt 23 offen');
    await vi.waitFor(() => expect([...firebase.ratings.ratings.get('e1')!.values()].filter((data) => data['attendance'] === 'open')).toHaveLength(23));
    expect([saved('p2'), saved('p3')]).toEqual(['limited', 'absent']);
    expect(toast()?.text).toBe('23 Spieler wieder offen');
  });

  it('„Rückgängig“ überschreibt nichts, was danach von Hand geändert wurde – auch nicht hin und zurück', async () => {
    setup();
    const page = await open();
    tap(page, q(page, '.all-present')!);
    const undo = toast()!.action!.run;
    tap(page, button(page, 1, 'absent'));
    tap(page, button(page, 2, 'limited'));
    tap(page, button(page, 2, 'present')); // wieder anwesend, aber von Hand bestätigt
    undo();
    page.detectChanges();
    expect([pressed(page, 1), pressed(page, 2), pressed(page, 3), pressed(page, 4)]).toEqual([['absent'], ['present'], [], []]);
    expect(toast()?.text).toBe('2 Spieler wieder offen · 2 inzwischen geändert, bleibt so');
  });

  it('„Rückgängig“ nach dem Wechsel zu einem anderen Termin ändert dort nichts', async () => {
    setup();
    const page = await open();
    tap(page, q(page, '.all-present')!);
    const undo = toast()!.action!.run;
    params.next(convertToParamMap({ id: 'e2' }));
    await vi.waitFor(() => {
      page.detectChanges();
      expect(text(q(page, 'h1'))).toBe('Übermorgen');
      expect(rows(page)).toHaveLength(4);
    });
    firebase.calls.length = 0;
    undo();
    expect(firebase.calls.filter((call) => call.startsWith('saveRating'))).toEqual([]);
    expect(toast()?.tone).toBe('error');
    expect(saved('p1')).toBe('present');
  });

  it('viele schnelle Tipps: am Ende steht der letzte Wert', async () => {
    setup({ players: 25 });
    const page = await open();
    for (let n = 1; n <= 25; n += 1) {
      tap(page, button(page, n, 'present'));
      tap(page, button(page, n, 'absent'));
      tap(page, button(page, n, 'limited'));
    }
    await vi.waitFor(() => expect([...firebase.ratings.ratings.get('e1')!.values()].map((data) => data['attendance'])).toEqual(Array(25).fill('limited')));
  });

  it('fehlgeschlagenes Speichern bleibt am Spieler sichtbar, auch wenn andere danach gelingen; derselbe Tipp speichert erneut', async () => {
    setup();
    const real = firebase.ratings.saveRating.bind(firebase.ratings);
    let broken = true;
    vi.spyOn(firebase.ratings, 'saveRating').mockImplementation((...args) => (broken && args[1] === 'p2' ? Promise.reject({ code: 'unavailable' }) : real(...args)));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const page = await open();
    tap(page, q(page, '.all-present')!);
    await vi.waitFor(() => {
      page.detectChanges();
      expect(text(row(page, 2).querySelector('.unsaved'))).toContain('Nicht gespeichert');
    });
    tap(page, button(page, 1, 'limited'));
    await vi.waitFor(() => expect(saved('p1')).toBe('limited'));
    page.detectChanges();
    expect(root(page).querySelectorAll('.unsaved')).toHaveLength(1);
    expect(saved('p2')).toBeUndefined();
    broken = false;
    tap(page, button(page, 2, 'present')); // nicht „wieder offen“, sondern noch einmal speichern
    await vi.waitFor(() => expect(saved('p2')).toBe('present'));
    await vi.waitFor(() => {
      page.detectChanges();
      expect(row(page, 2).querySelector('.unsaved')).toBeNull();
    });
  });

  it('Absagen sind vorbelegt und gekennzeichnet (SCRUM-205); „Alle anwesend“ lässt sie stehen', async () => {
    setup({ rsvp: { p1: { status: 'no', reason: 'Klassenfahrt' }, p2: { status: 'yes' } } });
    const page = await open();
    await vi.waitFor(() => {
      page.detectChanges();
      expect(pressed(page, 1)).toEqual(['absent']);
    });
    expect(text(row(page, 1).querySelector('.reply'))).toBe('Abgesagt (Eltern)');
    expect(text(row(page, 1).querySelector('.reason'))).toBe('Grund oder Kommentar: Klassenfahrt');
    expect(text(row(page, 2).querySelector('.reply'))).toBe('Zugesagt (Eltern)');
    expect(row(page, 3).querySelector('.reply')).toBeNull();
    tap(page, q(page, '.all-present')!);
    expect(pressed(page, 1)).toEqual(['absent']);
    expect(toast()?.text).toBe('3 Spieler auf anwesend gesetzt');
  });

  const dialog = (page: Page) => q(page, 'tk-attendance-reason-dialog')!;

  it('lange Gründe stehen erst im Blatt: Die Zeile bleibt kurz und nichts wird abgeschnitten', async () => {
    const reason = 'Familienfeier bei den Großeltern, erst Sonntag zurück';
    setup({ rsvp: { p1: { status: 'no', reason } } });
    const page = await open();
    await vi.waitFor(() => {
      page.detectChanges();
      expect(pressed(page, 1)).toEqual(['absent']);
    });
    expect(text(row(page, 1).querySelector('.reply'))).toBe('Abgesagt (Eltern)');
    expect(text(row(page, 1).querySelector('.reason'))).toBe('Grund ansehen');
    tap(page, row(page, 1).querySelector<HTMLElement>('button.who')!);
    expect(text(dialog(page).querySelector('.reply'))).toBe(`Rückmeldung: Abgesagt (Eltern): ${reason}`);
    expect(dialog(page).querySelector<HTMLInputElement>('input[name="reason"]')!.value).toBe(`Abgesagt: ${reason}`);
    tap(page, button(page, 1, 'present'));
    expect(text(row(page, 1).querySelector('.reply'))).toBe('Abgesagt (Eltern)');
    expect(text(row(page, 1).querySelector('.reason'))).toBe('Grund ansehen');
  });

  async function giveReason(page: Page, n: number, reason: string): Promise<void> {
    tap(page, row(page, n).querySelector<HTMLElement>('button.who')!);
    const input = dialog(page).querySelector<HTMLInputElement>('input[name="reason"]')!;
    input.value = reason;
    input.dispatchEvent(new Event('input'));
    dialog(page).querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    page.detectChanges();
    await page.whenStable();
  }

  it('Grund bei „Fehlt“: zweiter Tipp auf die Zeile, gespeichert im Kommentar der Bewertung', async () => {
    setup();
    const page = await open();
    expect(row(page, 1).querySelector('button.who')).toBeNull();
    tap(page, button(page, 1, 'absent'));
    expect(text(row(page, 1).querySelector('.reason'))).toBe('Grund eintragen');
    await giveReason(page, 1, ' Urlaub ');
    await vi.waitFor(() => expect(firebase.ratings.ratings.get('e1')?.get('p1')).toMatchObject({ attendance: 'absent', note: 'Urlaub' }));
    page.detectChanges();
    expect(text(row(page, 1).querySelector('.reason'))).toBe('Grund oder Kommentar: Urlaub');
    // Spieler und Eltern lesen nur die Kopie – dort steht der Grund nicht.
    expect(JSON.stringify(firebase.ratings.values.get('e1')?.get('p1'))).not.toContain('Urlaub');
  });

  it.each([
    ['widerrufene Einwilligung', { consent: { p1: 'revoked' } }],
    ['fremder Verein ohne Einwilligung', { team: 'fremd-u15' }],
  ] as const)('kein Grund bei: %s (SCRUM-245)', async (_name, options) => {
    setup(options);
    const page = await open();
    tap(page, button(page, 1, 'absent'));
    await vi.waitFor(() => expect(saved('p1')).toBe('absent'));
    expect(row(page, 1).querySelector('button.who')).toBeNull();
    expect(row(page, 1).querySelector('.reason')).toBeNull();
    expect(row(page, 1).querySelector('.consent-chip')).not.toBeNull();
  });

  it('fremder Verein mit dokumentierter Einwilligung darf einen Grund eintragen', async () => {
    setup({ team: 'fremd-u15', consent: { p1: 'granted' } });
    const page = await open();
    tap(page, button(page, 1, 'absent'));
    expect(row(page, 1).querySelector('button.who')).not.toBeNull();
  });


  it.each([
    ['absent', 'Fehlt', { effort: 2, minutes: 40 }],
    ['excluded', 'Nicht im Kader', { goals: 1 }],
  ] as const)('„%s“ löscht Eingetragenes erst nach einer Rückfrage', async (value, label, entries) => {
    setup({ type: 'Spiel', stored: { p1: { attendance: 'present', ...entries } } });
    const page = await open();
    const ask = () => q(page, 'tk-attendance-clear-dialog')!;
    const inDialog = (name: string) => [...ask().querySelectorAll<HTMLButtonElement>('menu button')].find((item) => text(item) === name)!;
    tap(page, button(page, 1, value));
    expect(text(ask().querySelector('p'))).toContain(`Mit „${label}“ werden Noten, Minuten, Tore und Vorlagen`);
    tap(page, inDialog('Abbrechen'));
    expect(pressed(page, 1)).toEqual(['present']);
    expect(firebase.calls.filter((call) => call.startsWith('saveRating'))).toEqual([]);
    tap(page, button(page, 1, value));
    tap(page, inDialog(`Löschen und „${label}“ eintragen`));
    expect(pressed(page, 1)).toEqual([value]);
    await vi.waitFor(() => expect(firebase.ratings.ratings.get('e1')?.get('p1')).toMatchObject({ attendance: value, effort: '', minutes: '', goals: '' }));
  });

  it('„Teilweise“ und „Offen“ fragen nicht nach und behalten die Noten', async () => {
    setup({ stored: { p1: { attendance: 'present', effort: 2 } } });
    const page = await open();
    tap(page, button(page, 1, 'limited'));
    tap(page, button(page, 1, 'limited'));
    expect(pressed(page, 1)).toEqual([]);
    await vi.waitFor(() => expect(firebase.ratings.ratings.get('e1')?.get('p1')).toMatchObject({ attendance: 'open', effort: 2 }));
  });
});
