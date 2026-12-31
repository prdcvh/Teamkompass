import { TestBed } from '@angular/core/testing';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { playerFromDoc } from '../../core/player/player';
import { type RankingEntry, monthPeriod, weekPeriod } from '../../core/points/ranking';
import { RankingService } from '../../core/points/ranking.service';
import { todayIso } from '../../core/shared/dates';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { MemberRanking } from './member-ranking';

const entry = (rank: number, name: string, points: number): RankingEntry => ({ rank, name, points });
const SEVEN = ['Jonas Keller', 'Elias Wagner', 'Jan Braun', 'Noah Becker', 'Luca Schneider', 'Finn Hoffmann', 'Ben Schäfer'].map((name) => entry(1, name, 22));

describe('Rangliste der Spieleransicht (SCRUM-559)', () => {
  let firebase: FakeFirebase;

  async function render(options: { week?: readonly RankingEntry[]; month?: readonly RankingEntry[]; role?: Role; name?: string; error?: boolean; legacy?: boolean; stale?: boolean; noDoc?: boolean } = {}) {
    firebase = new FakeFirebase();
    const today = todayIso();
    const complete = options.legacy ? {} : { complete: true };
    firebase.ranking.doc = options.noDoc
      ? null
      : {
          week: { ...(options.stale ? { from: '2020-01-06', to: '2020-01-12' } : weekPeriod(today)), entries: options.week ?? [], ...complete },
          month: { ...monthPeriod(today), entries: options.month ?? [], ...complete },
          updatedAt: 'x',
        };
    if (options.error) firebase.ranking.readError = { code: 'unavailable' };
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set(options.role ?? 'player');
    const fixture = TestBed.createComponent(MemberRanking);
    fixture.componentRef.setInput('player', playerFromDoc('p1', { name: options.name ?? 'Jonas Keller' }));
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      TestBed.tick();
      await fixture.whenStable();
    };
    await settle();
    await vi.waitFor(() => expect(TestBed.inject(RankingService).load()).not.toBe('loading'));
    await settle();
    const clean = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const all = (selector: string) => [...root.querySelectorAll(selector)].map(clean);
    const radio = (value: string) => root.querySelector<HTMLButtonElement>(`#member-ranking-${value}`)!;
    const checked = () => [...root.querySelectorAll('[role=radio][aria-checked=true]')].map(clean);
    const select = async (value: 'week' | 'month') => {
      radio(value).click();
      await settle();
    };
    return { fixture, root, all, clean, radio, checked, select, settle, text: () => clean(root) };
  }

  describe('Umschalter', () => {
    const week = [entry(1, 'Elias Wagner', 9), entry(2, 'Jonas Keller', 4)];
    const month = [entry(1, 'Jan Braun', 30)];

    it('zeigt immer nur eine Liste, zuerst die Woche, mit dem Zeitraum darunter', async () => {
      const view = await render({ week, month });
      expect(view.checked()).toEqual(['Woche']);
      expect(view.clean(view.root.querySelector('.range'))).toMatch(/^\d{2}\.\d{2}\. – \d{2}\.\d{2}\.$/);
      expect(view.text()).toContain('Elias Wagner');
      expect(view.text()).not.toContain('Jan Braun');

      await view.select('month');
      expect(view.checked()).toEqual(['Monat']);
      expect(view.clean(view.root.querySelector('.range'))).toMatch(/^[A-ZÄ][a-zä]+ \d{4}$/);
      expect(view.text()).toContain('Jan Braun');
      expect(view.text()).not.toContain('Elias Wagner');
    });

    it('beginnt mit dem Monat, wenn nur er Punkte hat, und lässt eine eigene Wahl stehen', async () => {
      const view = await render({ month });
      expect(view.checked()).toEqual(['Monat']);
      await view.select('week');
      expect(view.checked()).toEqual(['Woche']);
      await TestBed.inject(RankingService).retry();
      await view.settle();
      expect(view.checked()).toEqual(['Woche']);
      expect(view.text()).toContain('Noch keine Spieler im Kader');
    });

    it('zeigt bei leerem Kader einen Satz statt leerer Karte', async () => {
      const view = await render();
      expect(view.checked()).toEqual(['Woche']);
      expect(view.all('tk-empty')).toEqual(['Noch keine Spieler im Kader']);
      expect(view.root.querySelector('tk-card')).toBeNull();
      await view.select('month');
      expect(view.all('tk-empty')).toEqual(['Noch keine Spieler im Kader']);
      expect(view.root.querySelector('tk-card')).toBeNull();
    });
  });

  describe('Plätze', () => {
    it('fasst sieben Spieler auf Platz 1 in einen MVP-Bereich: einmal „MVP“, einmal die Punkte', async () => {
      const view = await render({ week: SEVEN });
      expect(view.root.querySelectorAll('.mvp')).toHaveLength(1);
      expect(view.all('.mvp-label')).toEqual(['MVP']);
      expect(view.all('.mvp .points')).toEqual(['22 Punkte']);
      expect(view.all('.mvp-names .name')).toEqual(SEVEN.map((e) => e.name));
      expect(view.text().match(/22 Punkte/g)).toHaveLength(1);
      expect(view.root.querySelector('.places')).toBeNull();
    });

    it('zeigt die weiteren Plätze als Zeilen mit Platz, Name und Punkten, Gleichstand unverändert (1, 1, 3)', async () => {
      const view = await render({ week: [entry(1, 'Elias Wagner', 9), entry(1, 'Jan Braun', 9), entry(3, 'Noah Becker', 1)] });
      expect(view.all('.mvp-names .name')).toEqual(['Elias Wagner', 'Jan Braun']);
      expect(view.all('.places tk-trophy .tk-sr-only')).toEqual(['Bronzepokal, Platz 3']);
      expect(view.all('.places .name')).toEqual(['Noah Becker']);
      expect(view.all('.places .points')).toEqual(['1 Punkt']);
    });

    it('erklärt die Punkte hinter dem Info-Knopf', async () => {
      const view = await render();
      expect(view.root.querySelector('tk-info button')?.getAttribute('aria-label')).toBe('Erklärung: Wofür gibt es Punkte?');
      expect(view.clean(view.root.querySelector('tk-info'))).toContain('Trainings zählen immer');
    });
  });

  describe('Pokale und ganze Mannschaft (SCRUM-571)', () => {
    const trophies = (root: Element) => [...root.querySelectorAll('tk-trophy')].map((el) => el.getAttribute('data-trophy'));
    const places = (view: Awaited<ReturnType<typeof render>>) =>
      [...view.root.querySelectorAll('.places li')].map(
        (li) => `${view.clean(li.querySelector('.rank'))} | ${[...li.querySelectorAll('.name, tk-chip, .points')].map(view.clean).join(' ')}`,
      );

    it('gibt Gold, Silber und Bronze mit der Platzzahl und zeigt mehr als fünf Spieler samt 0 und negativen Punkten', async () => {
      const month = [entry(1, 'Ali', 9), entry(2, 'Ben', 7), entry(3, 'Cem', 5), entry(4, 'Dan', 3), entry(5, 'Eva', 1), entry(6, 'Fin', 0), entry(6, 'Gil', 0), entry(8, 'Hal', -1), entry(9, 'Ida', -4)];
      const view = await render({ week: month });
      expect(trophies(view.root)).toEqual(['gold', 'silver', 'bronze']);
      expect([...view.root.querySelectorAll('tk-trophy .digit')].map((el) => el.getAttribute('data-place'))).toEqual(['1', '2', '3']);
      expect(view.all('tk-trophy .tk-sr-only')).toEqual(['Goldpokal, Platz 1', 'Silberpokal, Platz 2', 'Bronzepokal, Platz 3']);
      // Bei den Pokalzeilen steht im Text nur, was Screenreader lesen; die Ziffer auf dem Kelch ist gezeichnet.
      expect(places(view)).toEqual([
        'Silberpokal, Platz 2 | Ben 7 Punkte',
        'Bronzepokal, Platz 3 | Cem 5 Punkte',
        'Platz 4 | Dan 3 Punkte',
        'Platz 5 | Eva 1 Punkt',
        'Platz 6 | Fin 0 Punkte',
        'Platz 6 | Gil 0 Punkte',
        'Platz 8 | Hal -1 Punkt',
        'Platz 9 | Ida -4 Punkte',
      ]);
      expect(view.root.querySelector('.note')).toBeNull();
      expect(view.text()).not.toContain('Mehr anzeigen');
    });

    it('färbt nach dem Platz: 1, 1, 3 ohne Silber, 1, 2, 2 ohne Bronze', async () => {
      const view = await render({
        week: [entry(1, 'Ali', 9), entry(1, 'Ben', 9), entry(3, 'Cem', 5)],
        month: [entry(1, 'Ali', 9), entry(2, 'Ben', 7), entry(2, 'Cem', 7), entry(4, 'Dan', 1)],
      });
      expect(trophies(view.root)).toEqual(['gold', 'bronze']);
      await view.select('month');
      expect(trophies(view.root)).toEqual(['gold', 'silver', 'silver']);
    });

    it('zeigt ohne Punkte die ganze Mannschaft mit 0, ohne Pokal, MVP und Platzzahl', async () => {
      const view = await render({ week: [entry(1, 'Ali', 0), entry(1, 'Jonas Keller', 0)] });
      expect(places(view)).toEqual(['–ohne Platz | Ali 0 Punkte', '–ohne Platz | Jonas Keller Du 0 Punkte']);
      expect(view.root.querySelector('.mvp')).toBeNull();
      expect(trophies(view.root)).toEqual([]);
      expect(view.clean(view.root.querySelector('.note'))).toBe('Noch keine Punkte in dieser Woche');
    });

    it('gibt Spielern mit 0 hinter einem Punktesammler keinen Silberpokal', async () => {
      const view = await render({ week: [entry(1, 'Ali', 2), entry(2, 'Ben', 0)] });
      expect(trophies(view.root)).toEqual(['gold']);
      expect(places(view)).toEqual(['Platz 2 | Ben 0 Punkte']);
    });

    it('erfindet in einer noch nicht berechneten Woche keine Punkte: Namen ohne Platz und ein Hinweis', async () => {
      const view = await render({ stale: true, week: [entry(1, 'Alt', 9)], month: [entry(1, 'Zoe', 9), entry(2, 'Jonas Keller', 4)] });
      // Der Monat hat Punkte: Er ist zuerst gewählt.
      expect(view.checked()).toEqual(['Monat']);
      await view.select('week');
      expect(places(view)).toEqual(['–ohne Platz | Jonas Keller Du', '–ohne Platz | Zoe']);
      expect(view.text()).not.toContain('Alt');
      expect(view.root.querySelector('.points')).toBeNull();
      expect(trophies(view.root)).toEqual([]);
      expect(view.clean(view.root.querySelector('.note'))).toContain('Punkte in dieser Woche noch nicht berechnet');
    });

    it('sagt bei einem älteren Dokument, dass noch nicht die ganze Mannschaft da ist', async () => {
      const view = await render({ legacy: true, week: [entry(1, 'Ali', 9), entry(2, 'Ben', 4)] });
      expect(trophies(view.root)).toEqual(['gold', 'silver']);
      expect(view.clean(view.root.querySelector('.note'))).toContain('Noch nicht die ganze Mannschaft');
    });

    it('sagt ohne jedes Dokument, wann die Rangliste erscheint', async () => {
      const view = await render({ noDoc: true });
      expect(view.all('tk-empty')).toEqual(['Punkte in dieser Woche noch nicht berechnet. Sie erscheinen, sobald ein Trainer die Seite „Heute“ öffnet.']);
    });
  });

  describe('eigene Zeile', () => {
    const week = [entry(1, 'Elias Wagner', 9), entry(2, 'Jonas Keller', 4)];
    const marked = (root: HTMLElement) => [...root.querySelectorAll('li.own')].map((li) => li.querySelector('.name')!.textContent!.trim());

    it('markiert den Spieler mit „Du“', async () => {
      const view = await render({ week });
      expect(marked(view.root)).toEqual(['Jonas Keller']);
      expect(view.all('tk-chip')).toEqual(['Du']);
    });

    it('markiert für Eltern mit dem Namen des Kindes, auch im MVP-Bereich', async () => {
      const view = await render({ week: SEVEN, role: 'parent' });
      expect(marked(view.root)).toEqual(['Jonas Keller']);
      expect(view.all('tk-chip')).toEqual(['Jonas']);
    });

    it('sagt nichts, wenn das eigene Kind nicht in der Liste steht', async () => {
      const view = await render({ week, name: 'Nico Neu' });
      expect(marked(view.root)).toEqual([]);
      expect(view.root.querySelector('tk-chip')).toBeNull();
      expect(view.text()).not.toContain('Nico');
      expect(view.text()).not.toMatch(/nicht dabei|\bDu\b/);
    });

    it('markiert bei gleichen Namen nichts – auch nicht in der anderen Liste', async () => {
      const twice = [entry(1, 'Jonas Keller', 9), entry(2, 'Jonas Keller', 4)];
      const view = await render({ week, month: twice });
      expect(marked(view.root)).toEqual([]);
      await view.select('month');
      expect(marked(view.root)).toEqual([]);
      expect(view.root.querySelector('tk-chip')).toBeNull();
    });
  });

  it('zeigt das Laden und bietet bei einem Fehler „Erneut versuchen“ an', async () => {
    const view = await render({ week: SEVEN, error: true });
    expect(view.root.querySelector('[role=alert]')).not.toBeNull();
    expect(view.root.querySelector('tk-segmented')).toBeNull();
    firebase.ranking.readError = null;
    const retry = [...view.root.querySelectorAll('button')].find((button) => button.textContent?.includes('Erneut versuchen'))!;
    retry.click();
    TestBed.tick();
    expect(view.root.querySelector('[role=status]')?.textContent).toContain('Rangliste wird geladen');
    await vi.waitFor(() => expect(TestBed.inject(RankingService).load()).toBe('ready'));
    await view.settle();
    expect(view.root.querySelector('tk-segmented')).not.toBeNull();
    expect(firebase.calls.filter((call) => call.startsWith('readPrivateNotes'))).toEqual([]);
  });
});
