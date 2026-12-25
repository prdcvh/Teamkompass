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

  async function render(options: { week?: readonly RankingEntry[]; month?: readonly RankingEntry[]; role?: Role; name?: string; error?: boolean } = {}) {
    firebase = new FakeFirebase();
    const today = todayIso();
    firebase.ranking.doc = {
      week: { ...weekPeriod(today), entries: options.week ?? [] },
      month: { ...monthPeriod(today), entries: options.month ?? [] },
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
      expect(view.text()).toContain('Noch keine Punkte in dieser Woche');
    });

    it('bleibt bei „Woche“, wenn beide leer sind: ein Satz statt leerer Karte', async () => {
      const view = await render();
      expect(view.checked()).toEqual(['Woche']);
      expect(view.all('tk-empty')).toEqual(['Noch keine Punkte in dieser Woche']);
      expect(view.root.querySelector('tk-card')).toBeNull();
      await view.select('month');
      expect(view.all('tk-empty')).toEqual(['Noch keine Punkte in diesem Monat']);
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
      expect(view.all('.places .rank')).toEqual(['Platz 3']);
      expect(view.all('.places .name')).toEqual(['Noah Becker']);
      expect(view.all('.places .points')).toEqual(['1 Punkt']);
    });

    it('erklärt die Punkte hinter dem Info-Knopf', async () => {
      const view = await render();
      expect(view.root.querySelector('tk-info button')?.getAttribute('aria-label')).toBe('Erklärung: Wofür gibt es Punkte?');
      expect(view.clean(view.root.querySelector('tk-info'))).toContain('Trainings zählen immer');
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
