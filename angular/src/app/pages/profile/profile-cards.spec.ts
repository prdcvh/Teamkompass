import { type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { TeamEvent } from '../../core/events/event';
import type { InjuryRisk } from '../../core/analysis/risk';
import { injuryRisk } from '../../core/analysis/risk';
import type { Player } from '../../core/player/player';
import type { EventRating, GradedEvent } from '../../core/profile/profile';
import { BLANK_RATING } from '../../core/ratings/rating';
import { visibleText } from '../../core/testing/visible-text';
import { assessLoad } from '../../core/analysis/load-assessment';
import type { LoadState } from '../../core/analysis/load-assessment.service';
import { LoadSummaryCard } from './load-summary-card';
import { RecentGradesCard } from './recent-grades-card';
import { TeamLoadCard } from './team-load-card';
import { q, qa, renderProfile, text } from './testing/profile-fixture';

/** Neue Karten im Spielerprofil (SCRUM-326): zeigen vorhandene Werte, rechnen nichts neu. */
describe('Profil: Kurzkarten', () => {
  function render<T>(component: Type<T>, inputs: Record<string, unknown>) {
    TestBed.resetTestingModule();
    const fixture = TestBed.createComponent(component);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture;
  }

  describe('Letzte Bewertungen', () => {
    const graded = (id: string, date: string, grade: number, gradingScale?: string) =>
      ({ event: { id, date, type: 'Training', title: id } as TeamEvent, rating: { ...BLANK_RATING, ...(gradingScale ? { gradingScale } : {}) }, grade }) as unknown as GradedEvent;

    it('höchstens fünf, neueste rechts, hoher Balken = gute Note', () => {
      const all = [1, 2, 3, 4, 5, 6].map((grade) => graded(`e${grade}`, `2026-09-0${grade}`, grade));
      const fixture = render(RecentGradesCard, { graded: all, scale: 'school' });
      expect(qa(fixture, 'li .value').map(text)).toEqual(['2,0', '3,0', '4,0', '5,0', '6,0']);
      expect(q(fixture, 'li:last-child')!.classList.contains('latest')).toBe(true);
      const heights = qa<HTMLElement>(fixture, '.track > span').map((bar) => parseFloat(bar.style.height));
      expect([...heights].sort((a, b) => b - a)).toEqual(heights);
      expect(heights.at(-1)).toBeGreaterThan(0); // auch die 6 bleibt zu sehen
      expect(text(q(fixture, '[data-testid="recent-scale"]'))).toBe('1 = beste Note');
    });

    it('ohne Note eine Statuszeile statt leerer Balken', () => {
      const fixture = render(RecentGradesCard, { graded: [], scale: 'school' });
      expect(q(fixture, 'ol')).toBeNull();
      expect(text(q(fixture, '.status'))).toBe('Noch kein benoteter Termin');
    });
  });

  const NOW = new Date('2026-10-16T15:30:00');
  const player = { id: 'p', name: 'Test', positions: ['ST'], number: 9, birthdate: '2012-01-01', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '' } as unknown as Player;
  const entry = (day: string, exertion = 5): EventRating => ({
    event: { id: day, type: 'Training', title: 'T', date: day, exertion, intensity: 2, durationMinutes: 90, goalsFor: null, goalsAgainst: null, matchDuration: null, startTime: null, notes: '' } as unknown as TeamEvent,
    rating: { ...BLANK_RATING, attendance: 'present' },
  });
  const riskOf = (items: EventRating[], who = player): InjuryRisk => injuryRisk(who, items, [], [], NOW);

  const stateOf = (items: EventRating[], who = player): LoadState => ({
    kind: 'ready',
    assessment: assessLoad({ player: who, items, absences: [], measurements: [], wellness: [], extraSessions: [], failed: [] }, NOW),
  });

  describe('Belastung in Kurzform', () => {
    it('zu wenig Daten: „Noch nicht beurteilbar“ neutral, nie grün, mit Pflichthinweis und nächstem Schritt', () => {
      const fixture = render(LoadSummaryCard, { load: stateOf([]) });
      const level = q(fixture, '[data-testid="load-level"]')!;
      expect(text(level)).toBe('Noch nicht beurteilbar');
      expect(level.getAttribute('data-tone')).toBe('neutral');
      const shown = visibleText(q(fixture, 'tk-card')!);
      expect(shown).toContain('Jetzt:');
      expect(shown).toContain('keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe');
    });

    it('Verfügbarkeit steht getrennt und ändert die Stufe nicht', () => {
      const items = ['2026-10-14', '2026-10-07', '2026-09-30', '2026-09-23'].map((day) => entry(day));
      const levels = [player, { ...player, status: 'Verletzt' } as Player].map((who) => {
        const fixture = render(LoadSummaryCard, { load: stateOf(items, who) });
        return [text(q(fixture, '[data-testid="load-level"]')), text(q(fixture, '.availability'))];
      });
      expect(levels[0][0]).toBe(levels[1][0]);
      expect(levels[0][1]).toBe('Verfügbarkeit (getrennt von der Belastung): Fit');
      expect(levels[1][1]).toContain('Verletzt – Nicht einsetzen');
    });

    it('solange nichts geladen ist, steht keine Stufe da', () => {
      const fixture = render(LoadSummaryCard, { load: { kind: 'loading', complaint: null } satisfies LoadState });
      expect(q(fixture, '[data-testid="load-level"]')).toBeNull();
      expect(text(q(fixture, '[role="status"]'))).toBe('Belastung wird geladen …');
    });
  });

  describe('Teamdaten', () => {
    it('zeigt dieselben Werte wie die Belastungsrechnung, längster Balken = größter Wert', () => {
      const risk = riskOf([entry('2026-10-14', 8), entry('2026-10-07', 4), entry('2026-09-30', 4), entry('2026-09-23', 4)]);
      const fixture = render(TeamLoadCard, { risk });
      expect(text(q(fixture, 'h2'))).toBe('Teamdaten');
      const bars = qa(fixture, '.bar').map((bar) => bar.getAttribute('aria-label'));
      expect(bars[0]).toContain('Letzte 7 Tage');
      expect(bars[1]).toContain('Ø der 3 Wochen davor');
      const widths = qa<HTMLElement>(fixture, '.bar > span').map((bar) => parseFloat(bar.style.width));
      expect(Math.max(...widths)).toBe(100);
      expect(widths[1] / widths[0]).toBeCloseTo(risk.baseline / risk.load, 2);
    });

    it('ohne erfassten Termin keine Balken und keine 0', () => {
      const fixture = render(TeamLoadCard, { risk: riskOf([]) });
      expect(q(fixture, '.bars')).toBeNull();
      expect(text(q(fixture, '.status'))).toBe('Keine erfassten Termine in den letzten 4 Wochen');
      expect(visibleText(q(fixture, 'tk-card')!)).not.toMatch(/\b0\b/);
    });
  });

  it('Übersicht nennt den nächsten Schritt aus dem Förderplan; sind alle Ziele erreicht, steht das da', async () => {
    const plan = (status: string, dueDate: string, focus: string) => ({ focus, goal: `Ziel ${focus}`, status, dueDate, createdAt: '2026-09-01' });
    const { fixture, firebase } = await renderProfile({
      id: 'p1',
      setup: (fb) => fb.records.playerRecords.set('p1/developmentPlans', new Map([['a', plan('Offen', '2026-12-24', 'Später')], ['b', plan('In Arbeit', '2026-11-01', 'Zuerst')], ['c', plan('Erreicht', '2026-10-01', 'Fertig')]])),
    });
    expect(text(q(fixture, '[data-testid="next-step"]'))).toContain('Zuerst');
    expect(text(q(fixture, '[data-testid="next-step"]'))).toContain('Nächster Schritt: Ziel Zuerst · bis 01.11.2026');
    for (const id of ['a', 'b']) await firebase.records.savePlayerRecord('p1', 'developmentPlans', id, plan('Erreicht', '', id));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-testid="next-step"]'))).toContain('Alle Ziele erreicht');
    });
  });

  it('Zusatzdaten nicht lesbar: Meldung mit neuem Versuch statt einer Aussage zur Belastung', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { fixture } = await renderProfile({ id: 'p1', setup: (fb) => (fb.records.watchPlayerRecordsError = { code: 'permission-denied' }) });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '.notice'))).toContain('Zusatzdaten konnten nicht geladen werden');
    });
    expect(q(fixture, 'tk-load-summary-card')).toBeNull();
    expect(q(fixture, '[data-testid="next-step"]')).toBeNull();
  });
});
