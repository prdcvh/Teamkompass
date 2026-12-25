import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { WakeLockService } from '../../core/device/wake-lock.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { Live } from './live';

describe('Live: Namenssuche für große Kader (SCRUM-484)', () => {
  let clock = 2_000_000;
  /** jsdom kennt kein Layout: so hoch „ist“ die Spielerliste (Bildschirm 768 px). */
  let listBottom = 2000;
  beforeEach(() => {
    localStorage.removeItem('teamkompass-live-step');
    localStorage.removeItem('teamkompass-live-outbox');
    clock = 2_000_000;
    listBottom = 2000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const rect = this.classList.contains('players') ? { bottom: listBottom, height: listBottom } : { bottom: 0, height: 56 };
      return rect as DOMRect;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  let firebase: FakeFirebase;

  async function render() {
    firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type: 'Training', title: 'Training', date: '2026-10-05', intensity: 2 });
    ['Jonas Keller', 'Elias Wagner', 'Jörg Müller', 'Ben Müller', 'Zoé Albrecht'].forEach((name, index) => {
      firebase.players.players.set(`p${index + 1}`, { name, positions: ['ST'], number: index + 1, birthdate: '2012-05-05', status: 'Fit' });
    });
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({ id: 'e1' })) } },
        { provide: WakeLockService, useValue: { keepAwake: () => Promise.resolve(true), release: () => undefined } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    TestBed.inject(SessionService).uid.set('uid-trainer');
    const fixture = TestBed.createComponent(Live);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '.players li')).not.toBeNull();
    });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    return Object.assign(fixture, { remove: () => element.remove() });
  }

  type Fixture = Awaited<ReturnType<typeof render>>;
  const q = <T extends Element>(fixture: { nativeElement: unknown }, selector: string) => (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
  const names = (fixture: Fixture) => [...(fixture.nativeElement as HTMLElement).querySelectorAll('.player .name')].map((el) => el.textContent?.trim());
  const click = (fixture: Fixture, selector: string, afterMs = 400) => {
    clock += afterMs;
    q<HTMLButtonElement>(fixture, selector)!.click();
    fixture.detectChanges();
  };
  const type = (fixture: Fixture, value: string) => {
    const input = q<HTMLInputElement>(fixture, '.search input')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const all = ['Ben', 'Elias', 'Jonas', 'Jörg', 'Zoé'];
  const pointCalls = () => firebase.calls.filter((call) => call.startsWith('addPoints'));

  it('kleiner Kader, der auf den Bildschirm passt: keine Suche, nichts Neues', async () => {
    listBottom = 600;
    const fixture = await render();
    expect(q(fixture, '.find')).toBeNull();
    expect(q(fixture, '.search')).toBeNull();
    fixture.remove();
  });

  it('Suche öffnet mit Cursor im Feld, filtert in fester Reihenfolge (auch Nachname, Umlaute, Akzente) und hebt sich mit einem Tipp auf', async () => {
    const fixture = await render();
    click(fixture, '.find');
    expect(document.activeElement).toBe(q(fixture, '.search input'));
    for (const [query, hits] of [
      ['muller', ['Ben', 'Jörg']],
      ['Mueller', ['Ben', 'Jörg']],
      ['jorg mü', ['Jörg']],
      ['zoe', ['Zoé']],
      ['kel', ['Jonas']],
      ['  ', all],
    ] as const) {
      type(fixture, query);
      expect(names(fixture), query).toEqual(hits);
    }
    type(fixture, 'xyz');
    expect(names(fixture)).toEqual([]);
    expect(q(fixture, '.note')!.textContent).toContain('Kein Treffer.');
    click(fixture, '.show-all');
    expect(names(fixture)).toEqual(all);
    expect(q(fixture, '.search')).toBeNull();
    fixture.remove();
  });

  it('Punkt, Zurücksetzen und Rückgängig treffen nie einen anderen Spieler, auch wenn er gerade weggefiltert ist', async () => {
    const fixture = await render();
    click(fixture, '.find');
    type(fixture, 'elias');
    click(fixture, 'button[aria-label="Plus 1 für Elias"]');
    expect(names(fixture)).toEqual(['Elias']); // Treffer bleiben stehen, nichts rückt unter dem Finger nach
    expect(document.activeElement).not.toBe(q(fixture, '.search input'));
    type(fixture, 'zoe');
    click(fixture, '.undo'); // Rückgängig für den weggefilterten Elias
    await vi.waitFor(() => expect(pointCalls()).toEqual(['addPoints:e1:p2:1', 'addPoints:e1:p2:-1']));
    click(fixture, '.show-all');
    const scores = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.score')].map((el) => el.textContent);
    expect(scores).toEqual(['0', '0', '0', '0', '0']);
    fixture.remove();
  });

  it('Doppeltipp beim Wechsel der Liste: Ein nachprellender Tipp ändert keine Karte, die neu unter dem Finger liegt', async () => {
    const fixture = await render();
    click(fixture, '.find');
    type(fixture, 'zoe');
    click(fixture, '.show-all');
    click(fixture, 'button[aria-label="Plus 1 für Ben"]', 100);
    expect(pointCalls()).toEqual([]);
    click(fixture, '.find');
    click(fixture, 'button[aria-label="Plus 1 für Ben"]', 100);
    type(fixture, 'zoe');
    type(fixture, ''); // × im Suchfeld
    click(fixture, 'button[aria-label="Plus 1 für Ben"]', 100);
    expect(pointCalls()).toEqual([]);
    click(fixture, 'button[aria-label="Plus 1 für Ben"]');
    await vi.waitFor(() => expect(pointCalls()).toEqual(['addPoints:e1:p4:1']));
    // Doppeltipp auf „Suchen“ schließt nicht gleich wieder.
    click(fixture, '.find');
    click(fixture, '.find');
    click(fixture, '.find', 100);
    expect(q(fixture, '.search')).not.toBeNull();
    fixture.remove();
  });
});
