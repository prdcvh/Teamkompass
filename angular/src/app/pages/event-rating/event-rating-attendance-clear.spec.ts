import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { EventRating } from './event-rating';

/** Rückfrage im Bereich „Bewertung“, bevor die Auswahlliste „Anwesenheit“ etwas löscht (SCRUM-535). */
describe('Bewertung: Rückfrage vor „Fehlt“ und „Nicht im Kader“ (SCRUM-535)', () => {
  let firebase: FakeFirebase;
  type Page = ComponentFixture<EventRating>;

  async function open(mobile: boolean, stored: Record<string, unknown> = {}, players = 1): Promise<Page> {
    firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type: 'Spiel', title: 'Heimspiel', date: '2026-10-10' });
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit' });
    firebase.ratings.ratings.set('e1', new Map([['p1', { attendance: 'present', playerId: 'p1', ...stored }]]));
    if (players > 1) {
      firebase.players.players.set('p2', { name: 'Elias Wagner', positions: ['RV'], number: 2, birthdate: '2012-06-06', status: 'Fit' });
      firebase.ratings.ratings.get('e1')!.set('p2', { attendance: 'present', playerId: 'p2' });
    }
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ...provideFakeFirebase(firebase),
        { provide: LayoutService, useValue: { isMobile: signal(mobile) } },
        { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({ id: 'e1' })) } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const page = TestBed.createComponent(EventRating);
    mounted = page.nativeElement as HTMLElement;
    document.body.append(mounted); // nur so lässt sich der Fokus prüfen
    await vi.waitFor(() => {
      page.detectChanges();
      expect(q(page, 'tk-rating-area select[aria-label="Anwesenheit: Jonas Keller"]')).not.toBeNull();
    });
    return page;
  }

  let mounted: HTMLElement | null = null;
  afterEach(() => mounted?.remove());

  const q = <T extends Element>(page: Page, selector: string) => (page.nativeElement as HTMLElement).querySelector<T>(selector)!;
  const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const list = (page: Page) => q<HTMLSelectElement>(page, 'tk-rating-area select[aria-label="Anwesenheit: Jonas Keller"]');
  const ask = (page: Page) => q(page, 'tk-rating-area tk-attendance-clear-dialog');
  const inDialog = (page: Page, name: string) => [...ask(page).querySelectorAll<HTMLButtonElement>('menu button')].find((item) => text(item) === name)!;
  const writes = () => firebase.calls.filter((call) => call.startsWith('saveRating'));
  const stored = () => firebase.ratings.ratings.get('e1')?.get('p1');

  function pick(page: Page, value: string): void {
    list(page).value = value;
    list(page).dispatchEvent(new Event('change'));
    page.detectChanges();
  }

  function act(page: Page, action: () => void): void {
    action();
    page.detectChanges();
  }

  it('gefilterte Karte: Nach dem Wechsel zeigt die Liste den Wert des nächsten Spielers, nicht die alte Wahl', async () => {
    const page = await open(true, {}, 2);
    const view = q<HTMLSelectElement>(page, 'tk-rating-area .toolbar select');
    view.value = 'present';
    view.dispatchEvent(new Event('change'));
    page.detectChanges();
    pick(page, 'absent');
    expect(q<HTMLSelectElement>(page, 'tk-rating-area select[aria-label="Anwesenheit: Elias Wagner"]').value).toBe('present');
  });

  const dismissals: Readonly<Record<string, (page: Page) => void>> = {
    Abbrechen: (page) => inDialog(page, 'Abbrechen').click(),
    Escape: (page) => ask(page).querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true })),
    'Tipp daneben': (page) => ask(page).querySelector('dialog')!.click(),
  };

  describe.each([
    ['Handy', true],
    ['Tabelle', false],
  ])('%s', (_name, mobile) => {
    it.each([
      ['absent', 'Fehlt'],
      ['excluded', 'Nicht im Kader'],
    ])('„%s“: fragt erst, löscht nach dem Bestätigen', async (value, label) => {
      const page = await open(mobile, { effort: 2, technique: 3, minutes: 40, goals: 1, assists: 1 });
      list(page).focus();
      pick(page, value);
      expect(text(ask(page).querySelector('p'))).toContain(`Mit „${label}“ werden Noten, Minuten, Tore und Vorlagen`);
      expect(list(page).value).toBe('present');
      expect(writes()).toEqual([]);
      act(page, () => inDialog(page, `Löschen und „${label}“ eintragen`).click());
      expect(list(page).value).toBe(value);
      expect(document.activeElement).toBe(list(page));
      await vi.waitFor(() => expect(stored()).toMatchObject({ attendance: value, effort: '', technique: '', minutes: '', goals: '', assists: '' }));
    });

    it.each(Object.keys(dismissals))('%s: nichts geändert, die Liste zeigt den alten Wert und hat den Fokus', async (way) => {
      const page = await open(mobile, { effort: 2, minutes: 40 });
      list(page).focus();
      pick(page, 'absent');
      expect(inDialog(page, 'Abbrechen')).toBeDefined();
      act(page, () => dismissals[way](page));
      await page.whenStable();
      expect(ask(page).querySelector('p')).toBeNull();
      expect(list(page).value).toBe('present');
      expect(list(page).selectedOptions[0].textContent?.trim()).toBe('Anwesend');
      expect(document.activeElement).toBe(list(page));
      expect(writes()).toEqual([]);
      expect(stored()).toMatchObject({ attendance: 'present', effort: 2, minutes: 40 });
    });

    it('nichts eingetragen: ein Schritt ohne Rückfrage', async () => {
      const page = await open(mobile);
      pick(page, 'absent');
      expect(ask(page).querySelector('p')).toBeNull();
      expect(list(page).value).toBe('absent');
      await vi.waitFor(() => expect(stored()).toMatchObject({ attendance: 'absent' }));
    });
  });
});
