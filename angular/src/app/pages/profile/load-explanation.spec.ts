import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { TeamEvent } from '../../core/events/event';
import type { Player } from '../../core/player/player';
import type { EventRating } from '../../core/profile/profile';
import { BLANK_RATING } from '../../core/ratings/rating';
import { type LoadAssessment, type LoadInputs, assessLoad } from '../../core/analysis/load-assessment';
import { LoadAssessmentService } from '../../core/analysis/load-assessment.service';
import { visibleText } from '../../core/testing/visible-text';
import { EventAreaMemory } from '../event-rating/event-areas';
import { LoadExplanationCard } from './load-explanation';

/**
 * Belastung im Spielerprofil des Trainers (SCRUM-276/512, Aufbau seit SCRUM-554): sichtbar sind Stufe, Grund, nächster
 * Schritt und Warnung oder Datenlücke, alles Weitere in „Details zur Belastung“. Erfundene Termine.
 */
describe('LoadExplanationCard', () => {
  const NOW = new Date('2026-10-16T15:30:00');
  const player: Player = { id: 'p', name: 'Test Spieler', positions: ['ST'], number: 9, birthdate: '2012-01-01', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '' } as Player;
  const dayAgo = (n: number): string => {
    const date = new Date(2026, 9, 16 - n);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  /** Training vor `ago` Tagen; ohne `attended` fehlt die Anwesenheit. */
  const entry = (ago: number, exertion = 5, attended = true): EventRating => ({
    event: {
      id: `e${ago}`, type: 'Training', title: 'T', date: dayAgo(ago), exertion, intensity: 2, location: '', trainingFocus: '', opponent: '',
      goalsFor: null, goalsAgainst: null, matchDuration: null, startTime: null, durationMinutes: 90, locationCoords: null, notes: '',
    } as TeamEvent,
    rating: attended ? { ...BLANK_RATING, attendance: 'present' } : null,
  });
  const open = (ago: number) => entry(ago, 5, false);
  const assess = (items: EventRating[], more: Partial<LoadInputs> = {}): LoadAssessment =>
    assessLoad({ player, items, absences: [], measurements: [], wellness: [], extraSessions: [], failed: [], ...more }, NOW);
  const normalWeeks = [8, 10, 15, 17, 22, 24].map((ago) => entry(ago));
  /** Beispiel des PO: bei 4 von 7 Terminen der letzten 4 Wochen fehlt die Anwesenheit. */
  const gapItems = [entry(8), entry(15), entry(22), open(2), open(4), open(10), open(17)];
  const gaps = () => assess(gapItems);

  function render(assessment: LoadAssessment, trainer = true) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(LoadExplanationCard);
    fixture.componentRef.setInput('assessment', assessment);
    fixture.componentRef.setInput('trainer', trainer);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const all = (selector: string) => [...element.querySelectorAll(selector)].map((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim());
    return {
      fixture,
      element,
      visible: visibleText(element),
      details: all('tk-disclosure .panel').join(' '),
      reasons: all('[data-test="load-reason"]'),
      steps: all('[data-test="load-step"]'),
      also: all('[data-test="load-also"], [data-test="load-gap"]'),
      backfill: element.querySelector<HTMLAnchorElement>('[data-test="risk-backfill"]'),
    };
  }

  it('fehlende Anwesenheit: Stufe, ein Grund, Knopf zum jüngsten offenen Termin – nichts doppelt', () => {
    const assessment = gaps();
    expect(assessment.risk).toMatchObject({ status: 'insufficient', coverage: { observed: 3, unrecorded: 4 } });
    const view = render(assessment);
    expect(view.reasons).toEqual(['In den letzten 7 Tagen fehlt bei 2 Terminen die Anwesenheit.']);
    expect(view.steps).toEqual([]);
    expect(view.backfill?.textContent?.trim()).toBe('Anwesenheit nachtragen');
    expect(view.backfill?.getAttribute('href')).toBe('/events/e2');
    // Der Termin liegt zurück, gesucht ist trotzdem die Anwesenheit, nicht die vorgewählte „Bewertung“ (SCRUM-321).
    // Mit Strg-Taste: nur der eigene Klick-Handler läuft, die Attrappe muss nicht navigieren.
    view.backfill!.dispatchEvent(new MouseEvent('click', { ctrlKey: true, cancelable: true }));
    expect(TestBed.inject(EventAreaMemory).recall('e2')).toBe('attendance');
    expect(view.visible).toBe(
      'BelastungEinordnung: Noch nicht beurteilbarIn den letzten 7 Tagen fehlt bei 2 Terminen die Anwesenheit.Anwesenheit nachtragenDetails zur Belastung' +
        'Hinweis zur Trainingssteuerung – keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe.Verfügbarkeit (getrennt von der Belastung): Fit',
    );
  });

  it('Werte, Vergleich, Alter, Quelle, Stand und Regelwerk stehen vollständig in den Details; Zahlen unverändert aus der Berechnung', () => {
    const assessment = gaps();
    const view = render(assessment);
    for (const part of [
      'Zu wenige, veraltete oder fehlende Angaben – das ist keine Entwarnung.',
      'Bei 4 von 7 Terminen fehlt die Anwesenheit. Schritt: Fehlende Anwesenheit nachtragen.',
      'Noch kein persönlicher Vergleich möglich (Bei 4 von 7 Terminen fehlt die Anwesenheit)',
      'keine Diagnose und keine Trainings- oder Einsatzfreigabe',
      '3 Termine erfasst (letzte 4 Wochen), davon 3 mit Teilnahme · 4 ohne Anwesenheit · Vergleich aus 3 von 3 Wochen',
      `Belastung letzte 7 Tage (alles Bekannte)${assessment.risk.load} AU`,
      'Schnitt der 3 Wochen davor450 AU',
      'Belastung = Minuten × Anstrengung',
      'Stand: 16.10.2026, 15:30 Uhr · Regelwerk Version 2.2',
    ]) {
      expect(view.details).toContain(part);
    }
    for (const hidden of ['Vergleich', 'Alter', 'Regelwerk', 'Müdigkeit', 'AU', 'Schnitt']) expect(view.visible).not.toContain(hidden);
    expect(view.visible).not.toMatch(/\d{3}/);
  });

  it('die Details gehen mit einem Tipp auf und wieder zu, per Tastatur bedienbar (echter Knopf)', () => {
    const view = render(gaps());
    const button = view.element.querySelector<HTMLButtonElement>('tk-disclosure button')!;
    expect(button.textContent).toContain('Details zur Belastung');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    view.fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(visibleText(view.element)).toContain('Schnitt der 3 Wochen davor');
    button.click();
    view.fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('unauffällig: kein Grund heißt „keine Garantie“, ein nächster Schritt, kein Nachtragen bei einer einzelnen Lücke', () => {
    const view = render(assess([...normalWeeks, entry(1), entry(4), open(3)]));
    expect(view.element.querySelector('.risk')?.getAttribute('data-status')).toBe('continue');
    expect(view.reasons).toEqual(['In den erfassten Daten ist nichts aufgefallen – das ist keine Garantie.']);
    expect(view.steps).toEqual(['Jetzt: Plan fortsetzen und Rückmeldungen weiter beobachten.']);
    expect(view.backfill).toBeNull();
  });

  it('auffällig: wichtigster Grund mit Schritt, der zweite als „Außerdem“; sein Schritt steht in den Details', () => {
    const assessment = assess([...normalWeeks, entry(0, 10), entry(1, 10), entry(2, 10), entry(3, 10)]);
    expect(assessment.risk.status).toBe('review');
    const view = render(assessment);
    expect(view.reasons).toEqual(['Zuletzt sehr viel mehr Belastung als für diesen Spieler gewohnt.']);
    expect(view.steps).toEqual(['Jetzt: Vor der nächsten harten Einheit nach Erholung fragen und Umfang bzw. Anstrengung gemeinsam überprüfen.']);
    expect(view.also).toEqual(['Außerdem: Zwei sehr anstrengende Einheiten kurz hintereinander.']);
    expect(view.visible).not.toContain('eine lockere Einheit dazwischen');
    expect(view.details).toContain('eine lockere Einheit dazwischen');
  });

  it('Hinweis trotz Lücken: beides sichtbar, und die Lücke lässt sich nachtragen', () => {
    const assessment = assess([entry(1, 10), entry(2, 10), open(4), open(9), open(16), open(23)]);
    expect(assessment.risk.status).not.toBe('insufficient');
    const view = render(assessment);
    expect(view.reasons).toEqual(['Zwei sehr anstrengende Einheiten kurz hintereinander.']);
    expect(view.also).toContain('Angaben unvollständig: Bei 4 von 6 Terminen fehlt die Anwesenheit.');
    expect(view.backfill?.getAttribute('href')).toBe('/events/e4');
  });

  it('nichts nachzutragen: statt des Knopfs steht, was hilft', () => {
    const view = render(assess([entry(1)]));
    expect(view.reasons).toEqual(['Zu wenig Vergleich: erfasste Termine nur in 0 der 3 Wochen davor.']);
    expect(view.steps).toEqual(['Jetzt: Weiter Anwesenheit und Rückmeldungen erfassen.']);
    expect(view.backfill).toBeNull();
  });

  it('ohne Trainerrechte: kein Knopf zum Nachtragen, der Schritt steht als Satz da', () => {
    const view = render(gaps(), false);
    expect(view.backfill).toBeNull();
    expect(view.steps).toEqual(['Jetzt: Fehlende Anwesenheit nachtragen.']);
  });

  it('nicht geladene Angaben: keine Entwarnung, Knopf lädt nur das Fehlende neu', () => {
    const view = render(assess([...normalWeeks, entry(1), entry(4)], { failed: ['extra'] }));
    expect(view.element.querySelector('[data-testid="load-level"]')?.textContent).toBe('Noch nicht beurteilbar');
    expect(view.reasons).toEqual(['Nicht geladen: Einheiten außerhalb des Teams. Das ist keine Entwarnung.']);
    expect(view.details).toContain('Nur mit den geladenen Angaben:');
    const retry = vi.spyOn(TestBed.inject(LoadAssessmentService), 'retry').mockImplementation(() => undefined);
    view.element.querySelector<HTMLButtonElement>('[data-test="load-retry"]')!.click();
    expect(retry).toHaveBeenCalledOnce();
  });

  it('markierte Messung: eigener Hinweis neben der Stufe, Schritt in den Details', () => {
    const base = assess([...normalWeeks, entry(1), entry(4)]);
    const view = render({ ...base, risk: { ...base.risk, flaggedMeasurementDates: ['2026-10-01'], signals: [{ key: 'measurement-check', label: 'Messung prüfen', role: 'info', basis: '' }] } });
    expect(view.visible).toContain('Einordnung unsicher – Messung prüfen');
    expect(view.details).toContain('Die markierte Größenmessung prüfen');
  });

  // Den Sprung selbst (andere Ansicht, Fokus) prüft profile-navigation.spec.ts.
  it('bei Wachstum: Knopf fordert den Verlauf „Wachstum, Belastung und Befinden“ an', () => {
    const base = assess([...normalWeeks, entry(1), entry(4)]);
    const { element, fixture } = render({ ...base, risk: { ...base.risk, signals: [{ key: 'growth', label: 'Wachstumsschub', role: 'hint', basis: '' }] } });
    const requested = vi.fn();
    fixture.componentInstance.growthRequested.subscribe(requested);
    const button = element.querySelector<HTMLButtonElement>('[data-test="lx-growth-link"]');
    expect(button?.textContent).toContain('Wachstum, Belastung und Befinden');
    button?.click();
    expect(requested).toHaveBeenCalledOnce();
  });
});
