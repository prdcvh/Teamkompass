import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { EventRating } from './event-rating';

/** Kompakter Arbeitsbereich am Desktop (SCRUM-480). */
describe('Eventbewertung am Desktop (SCRUM-480)', () => {
  let firebase: FakeFirebase;
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  const isMobile = signal(false);

  async function render(options: { mobile?: boolean } = {}) {
    isMobile.set(options.mobile ?? false);
    firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type: 'Spiel', title: 'Heimspiel', date: '2026-10-10', opponent: 'SV Nord', matchDuration: 70, pointsEnabled: true });
    firebase.events.events.set('e2', { type: 'Training', title: 'Training', date: '2026-10-12' });
    ['Jonas Keller', 'Elias Wagner', 'Jan Braun'].forEach((name, i) =>
      firebase.players.players.set(`p${i + 1}`, { name, positions: ['ZM'], number: i + 1, birthdate: '2012-05-05', status: 'Fit' }),
    );
    firebase.ratings.ratings.set('e1', new Map([
      ['p1', { attendance: 'present', effort: 1, technique: 2, tactics: 3, comprehension: 4, grade: 2.3, note: 'Starkes Spiel', playerId: 'p1' }],
      ['p2', { attendance: 'absent', effort: 2, minutes: 5, note: '', autoAbsence: true, playerId: 'p2' }],
    ]));
    firebase.ratings.privateNotes.set('e1', new Map([['p1', { playerId: 'p1', note: 'Vertraulich' }], ['p3', { playerId: 'p3', note: 'Gespräch' }]]));
    params = new BehaviorSubject(convertToParamMap({ id: 'e1' }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ...provideFakeFirebase(firebase),
        { provide: LayoutService, useValue: { isMobile } },
        { provide: ActivatedRoute, useValue: { paramMap: params } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(EventRating);
    document.body.append(fixture.nativeElement as HTMLElement); // für den Fokus
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, 'tbody tr, .rating-card')).not.toBeNull();
    });
    return fixture;
  }

  type Page = ComponentFixture<EventRating>;
  const root = (fixture: Page) => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(fixture: Page, selector: string) => root(fixture).querySelector<T>(selector);
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const settle = async (fixture: Page) => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const click = async (fixture: Page, selector: string) => {
    q(fixture, selector)!.click();
    await settle(fixture);
  };
  const row = (fixture: Page, name: string) => [...root(fixture).querySelectorAll<HTMLElement>('tbody tr')].find((entry) => text(entry).includes(name))!;
  const notesOf = (name: string) => `button[aria-label^="Notizen zu ${name}"]`;
  const comment = (fixture: Page, name: string) => q<HTMLInputElement>(fixture, `input[aria-label="Kommentar zu ${name}"]`);
  const type = async (fixture: Page, input: HTMLInputElement, value: string) => {
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle(fixture);
  };
  const saves = () => firebase.calls.filter((call) => call.startsWith('saveRating'));
  const stored = (id: string) => firebase.ratings.ratings.get('e1')?.get(id);

  afterEach(() => document.querySelectorAll('app-event-rating, body > div').forEach((element) => element.remove()));

  it('zeigt standardmäßig nur Spieler, Anwesenheit, Gesamt- und Teilnoten; Spielwerte auf Knopfdruck', async () => {
    const fixture = await render();
    const headers = () => [...root(fixture).querySelectorAll('thead th')].map((th) => text(th).replace(/\u00AD/g, ''));
    expect(headers()).toEqual(['Spieler', 'Anwesenheit', 'Gesamtnote', 'Einsatz', 'Fehlerquote', 'Spielwirkung', 'Lernfähigkeit', 'Notizen']);
    expect(q(fixture, 'tbody input')).toBeNull();
    await click(fixture, '.columns button:nth-child(2)');
    expect(headers()).toEqual(['Spieler', 'Anwesenheit', 'Gesamtnote', 'Min.', 'Tore', 'Vorlagen', 'Punkte', 'Notizen']);
    expect(q(fixture, '.columns [aria-pressed="true"]')?.textContent).toContain('Spielwerte');
  });

  it('Speicherstatus, Filter und Warnhinweis stehen zusammen in der Leiste vor der Tabelle, der Fortschritt darüber', async () => {
    const fixture = await render();
    const bar = q(fixture, '.toolbar')!;
    expect(root(fixture).querySelectorAll('.sync')).toHaveLength(1);
    for (const part of ['.sync[role="status"]', '.view select', 'tk-match-check .warn']) expect(bar.querySelector(part), part).not.toBeNull();
    expect(q(fixture, '.area-bar .progress')).not.toBeNull();
    expect(bar.nextElementSibling?.querySelector('table')).not.toBeNull();
  });

  it('markiert vorhandene Kommentare und interne Notizen, zeigt den Text aber erst nach dem Aufklappen', async () => {
    const fixture = await render();
    expect(q(fixture, notesOf('Jonas Keller'))?.getAttribute('aria-label')).toBe('Notizen zu Jonas Keller – Kommentar vorhanden, interne Notiz vorhanden');
    expect(q(fixture, notesOf('Jan Braun'))?.title).toBe('interne Notiz vorhanden');
    expect(q(fixture, notesOf('Elias Wagner'))?.classList.contains('has-note')).toBe(false);
    expect(text(root(fixture))).not.toContain('Vertraulich');
    await click(fixture, notesOf('Jonas Keller'));
    expect(q(fixture, notesOf('Jonas Keller'))?.getAttribute('aria-expanded')).toBe('true');
    expect(comment(fixture, 'Jonas Keller')?.value).toBe('Starkes Spiel');
    expect(q<HTMLInputElement>(fixture, 'input[aria-label="Interne Notiz für Jonas Keller"]')?.value).toBe('Vertraulich');
    await click(fixture, notesOf('Jonas Keller'));
    expect(comment(fixture, 'Jonas Keller')).toBeNull();
    expect(saves()).toEqual([]); // Auf- und Zuklappen schreibt nichts
  });

  it('ohne Trainerrecht gibt es keinen Hinweis auf Kommentare oder interne Notizen', async () => {
    const fixture = await render();
    expect(root(fixture).querySelectorAll('.has-note')).toHaveLength(2);
    TestBed.inject(SessionService).role.set('physio');
    await settle(fixture);
    expect(root(fixture).querySelectorAll('.note-toggle')).toHaveLength(3);
    expect(q(fixture, '.has-note')).toBeNull();
    expect(root(fixture).innerHTML).not.toContain('vorhanden');
  });

  it('speichert Kommentar und interne Notiz getrennt', async () => {
    const fixture = await render();
    await click(fixture, notesOf('Elias Wagner'));
    const change = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('change'));
    };
    change(comment(fixture, 'Elias Wagner')!, 'Gute Laufwege');
    change(q<HTMLInputElement>(fixture, 'input[aria-label="Interne Notiz für Elias Wagner"]')!, 'Gespräch nötig');
    await vi.waitFor(() => {
      expect(stored('p2')?.['note']).toBe('Gute Laufwege');
      expect(firebase.ratings.privateNotes.get('e1')?.get('p2')?.['note']).toBe('Gespräch nötig');
    });
    expect(JSON.stringify([...firebase.ratings.ratings.get('e1')!.values()])).not.toContain('Gespräch nötig');
  });

  it('nicht anwesend: eine schmale Zelle statt der Felder, ohne etwas zu ändern; „Trotzdem eintragen“ zeigt die Felder', async () => {
    const fixture = await render();
    expect(row(fixture, 'Elias Wagner').querySelectorAll('select')).toHaveLength(1); // nur Anwesenheit
    expect(text(q(fixture, '.not-needed'))).toContain('Gespeichert: Einsatz gut');
    await click(fixture, '.columns button:nth-child(2)');
    expect(text(q(fixture, '.not-needed'))).toContain('Gespeichert: 5 Min.');
    await click(fixture, '.columns button:nth-child(1)');
    expect(saves()).toEqual([]);
    expect(stored('p2')).toMatchObject({ attendance: 'absent', effort: 2, minutes: 5, autoAbsence: true });

    await click(fixture, 'button[aria-label="Trotzdem eintragen: Elias Wagner"]');
    expect(row(fixture, 'Elias Wagner').querySelectorAll('select')).toHaveLength(5);
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Einsatz: Elias Wagner'));
    expect(saves()).toEqual([]);
  });

  it('„Offen“ und „Teilweise“ behalten alle Felder; nach „Anwesend“ sind sie wieder da', async () => {
    const fixture = await render();
    expect(row(fixture, 'Jan Braun').querySelectorAll('select')).toHaveLength(5);
    const attendance = q<HTMLSelectElement>(fixture, 'select[aria-label="Anwesenheit: Elias Wagner"]')!;
    attendance.value = 'limited';
    attendance.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(row(fixture, 'Elias Wagner').querySelectorAll('select')).toHaveLength(5);
  });

  describe('getippte, noch nicht gespeicherte Kommentare', () => {
    it('überstehen neue Live-Daten, auch wenn der Spieler nicht mehr zum Filter passt', async () => {
      const fixture = await render();
      const view = q<HTMLSelectElement>(fixture, '.view select')!;
      view.value = 'present';
      view.dispatchEvent(new Event('change'));
      await settle(fixture);
      await click(fixture, notesOf('Jonas Keller'));
      const input = comment(fixture, 'Jonas Keller')!;
      await type(fixture, input, 'Halb getippt');
      // Ein anderer Trainer ändert währenddessen Anwesenheit und Kommentar.
      await firebase.ratings.saveRating('e1', 'p1', { attendance: 'open', note: 'Von nebenan' });
      await settle(fixture);
      expect(comment(fixture, 'Jonas Keller')).toBe(input);
      expect(input.value).toBe('Halb getippt');
      expect(document.activeElement).toBe(input);
      input.blur();
      await settle(fixture);
      expect(stored('p1')).toMatchObject({ note: 'Halb getippt', attendance: 'open' });
    });

    it('werden beim Zuklappen mit Escape gespeichert, der Fokus geht zurück auf den Knopf', async () => {
      const fixture = await render();
      await click(fixture, notesOf('Jan Braun'));
      await type(fixture, comment(fixture, 'Jan Braun')!, 'Pünktlich');
      comment(fixture, 'Jan Braun')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle(fixture);
      expect(comment(fixture, 'Jan Braun')).toBeNull();
      expect(document.activeElement).toBe(q(fixture, notesOf('Jan Braun')));
      expect(stored('p3')).toMatchObject({ note: 'Pünktlich' });
    });

    it('werden beim Filtern, beim Wechsel zur Karte, zum nächsten Event und beim Verlassen der Seite gespeichert', async () => {
      const fixture = await render();
      await click(fixture, notesOf('Jan Braun'));
      const draft = (value: string) => type(fixture, comment(fixture, 'Jan Braun')!, value);
      await draft('Filter');
      const view = q<HTMLSelectElement>(fixture, '.view select')!;
      view.value = 'present';
      view.dispatchEvent(new Event('change'));
      await settle(fixture);
      expect(stored('p3')).toMatchObject({ note: 'Filter' });
      view.value = 'all';
      view.dispatchEvent(new Event('change'));
      await settle(fixture);
      expect(comment(fixture, 'Jan Braun')?.value).toBe('Filter'); // bleibt aufgeklappt

      await draft('Karte');
      isMobile.set(true);
      await settle(fixture);
      expect(stored('p3')).toMatchObject({ note: 'Karte' });
      isMobile.set(false);
      await settle(fixture);

      await draft('Nächstes Event');
      params.next(convertToParamMap({ id: 'e2' }));
      await settle(fixture);
      expect(stored('p3')).toMatchObject({ note: 'Nächstes Event' });
      expect(firebase.ratings.ratings.get('e2')?.get('p3')).toBeUndefined();

      params.next(convertToParamMap({ id: 'e1' }));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(q(fixture, notesOf('Jan Braun'))).not.toBeNull();
      });
      await click(fixture, notesOf('Jan Braun'));
      await draft('Seite verlassen');
      fixture.destroy();
      await vi.waitFor(() => expect(stored('p3')).toMatchObject({ note: 'Seite verlassen' }));
    });

    it('zurückgenommen: schreibt nichts und lässt die automatische Abwesenheit unangetastet', async () => {
      const fixture = await render();
      await click(fixture, notesOf('Elias Wagner'));
      const input = comment(fixture, 'Elias Wagner')!;
      await type(fixture, input, 'x');
      await type(fixture, input, '');
      input.blur();
      await settle(fixture);
      expect(saves()).toEqual([]);
      expect(stored('p2')).toMatchObject({ autoAbsence: true });
    });
  });

  it('Handy: weder Spaltenwahl noch Notiz-Knopf, Status oben, Notizfelder auf der Karte wie bisher', async () => {
    const fixture = await render({ mobile: true });
    for (const selector of ['.columns', '.note-toggle', '.toolbar .sync', '.toolbar tk-match-check']) expect(q(fixture, selector), selector).toBeNull();
    expect(q(fixture, '.page > tk-page-head .sync')).not.toBeNull();
    expect(q(fixture, '.rating-card input[placeholder="Nur für Trainer"]')).not.toBeNull();
  });
});
