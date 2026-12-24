import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { TeamEvent } from '../../core/events/event';
import type { Player } from '../../core/player/player';
import type { EventRating } from '../../core/profile/profile';
import { BLANK_RATING } from '../../core/ratings/rating';
import { latestUnrecorded } from '../../core/analysis/load-status';
import { type InjuryRisk, countedSessions, injuryRisk } from '../../core/analysis/risk';
import { infoText } from '../../core/testing/info-text';
import { visibleText } from '../../core/testing/visible-text';
import { EventAreaMemory } from '../event-rating/event-areas';
import { LoadExplanationCard } from './load-explanation';

/**
 * Belastungsübersicht im Spielerprofil (SCRUM-276, verdichtet mit SCRUM-512): sichtbar sind Status, Grund und nächste
 * Aktion, alles Weitere steht hinter „?“. Die Zustände entstehen aus `injuryRisk` mit erfundenen Terminen.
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
  const riskOf = (items: EventRating[]) => injuryRisk(player, items, [], [], NOW);
  const normalWeeks = [8, 10, 15, 17, 22, 24].map((ago) => entry(ago));
  /** Beispiel des PO: bei 4 von 7 Terminen der letzten 4 Wochen fehlt die Anwesenheit. */
  const gapItems = [entry(8), entry(15), entry(22), open(2), open(4), open(10), open(17)];
  const gaps = () => riskOf(gapItems);
  const openId = (items: EventRating[]) => latestUnrecorded(countedSessions(items), dayAgo(0))?.event.id ?? null;

  function render(risk: InjuryRisk, trainer = true, openEventId: string | null = null) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(LoadExplanationCard);
    fixture.componentRef.setInput('risk', risk);
    fixture.componentRef.setInput('trainer', trainer);
    fixture.componentRef.setInput('openEventId', openEventId);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const all = (selector: string) => [...element.querySelectorAll(selector)].map((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim());
    return {
      fixture,
      element,
      visible: visibleText(element),
      details: infoText(element),
      reasons: all('[data-test="lx-noticed"] li'),
      steps: all('[data-test="risk-next"]'),
      backfill: element.querySelector<HTMLAnchorElement>('[data-test="risk-backfill"]'),
    };
  }

  it('fehlende Anwesenheit: Status, ein Grund, Knopf zum jüngsten offenen Termin – nichts doppelt', () => {
    const risk = gaps();
    expect(risk).toMatchObject({ status: 'insufficient', coverage: { observed: 3, unrecorded: 4 } });
    const view = render(risk, true, openId(gapItems));
    expect(view.reasons).toEqual(['Bei 4 von 7 Terminen fehlt die Anwesenheit.']);
    expect(view.steps).toEqual([]);
    expect(view.backfill?.textContent?.trim()).toBe('Anwesenheit nachtragen');
    expect(view.backfill?.getAttribute('href')).toBe('/events/e2');
    // Der Termin liegt zurück, gesucht ist trotzdem die Anwesenheit, nicht die vorgewählte „Bewertung“ (SCRUM-321).
    // Mit Strg-Taste: nur der eigene Klick-Handler läuft, die Attrappe muss nicht navigieren.
    view.backfill!.dispatchEvent(new MouseEvent('click', { ctrlKey: true, cancelable: true }));
    expect(TestBed.inject(EventAreaMemory).recall('e2')).toBe('attendance');
    expect(view.visible).toBe(
      'BelastungNoch nicht beurteilbarBei 4 von 7 Terminen fehlt die Anwesenheit.Anwesenheit nachtragen' +
        'Hinweis zur Trainingssteuerung – keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe.Verfügbarkeit (getrennt von der Belastung): Fit',
    );
  });

  it('Erklärung, Vergleich, Alter, Werte und Regelwerk vollständig hinter „?“; Zahlen unverändert aus der Berechnung', () => {
    const risk = gaps();
    const view = render(risk);
    for (const part of [
      'Zu wenige, veraltete oder fehlende Angaben – das ist keine Entwarnung.',
      'Die Stufe zeigt, ob die Belastung gerade deutlich über dem Gewohnten liegt',
      'Angaben ergänzen: Fehlende Anwesenheit nachtragen.',
      'Noch kein persönlicher Vergleich möglich (Bei 4 von 7 Terminen fehlt die Anwesenheit)',
      'keine Diagnose und keine Trainings- oder Einsatzfreigabe',
      '3 Termine erfasst (letzte 4 Wochen), davon 3 mit Teilnahme · 4 ohne Anwesenheit · Vergleich aus 3 von 3 Wochen',
      `Belastung letzte 7 Tage (nur dieses Team)${risk.load} AU`,
      'Schnitt der 3 Wochen davor450 AU',
      'Regelwerk Version 2.1',
    ]) {
      expect(view.details).toContain(part);
    }
    for (const hidden of ['Vergleich', 'Alter', 'Regelwerk', 'Müdigkeit', 'AU', 'Datengrundlage']) expect(view.visible).not.toContain(hidden);
  });

  it('der Info-Knopf ist benannt, öffnet die Details und schließt sie wieder', () => {
    const view = render(gaps());
    const button = view.element.querySelector<HTMLButtonElement>('tk-info > button.trigger')!;
    expect(button.getAttribute('aria-label')).toBe('Erklärung: Details zur Belastung');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    view.fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    view.element.querySelector<HTMLButtonElement>('tk-info button.done')!.click();
    view.fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('unauffällig: kein Grund heißt „keine Garantie“, ein nächster Schritt, kein Nachtragen bei einer einzelnen Lücke', () => {
    const view = render(riskOf([...normalWeeks, entry(1), entry(4), open(3)]), true, 'e3');
    expect(view.element.querySelector('.risk')?.getAttribute('data-status')).toBe('continue');
    expect(view.reasons).toEqual(['In den erfassten Daten ist nichts aufgefallen – das ist keine Garantie.']);
    expect(view.steps).toEqual(['Als Nächstes: Training wie geplant fortsetzen und Anwesenheit weiter eintragen.']);
    expect(view.backfill).toBeNull();
  });

  it('auffällig: alle Gründe sichtbar, nur der erste Prüfschritt; die übrigen in den Details', () => {
    const risk = riskOf([...normalWeeks, entry(0, 10), entry(1, 10), entry(2, 10), entry(3, 10)]);
    expect(risk.status).toBe('review');
    const view = render(risk);
    expect(view.reasons).toEqual(['Die Belastung der letzten 7 Tage ist sehr viel höher als für diesen Spieler gewohnt.', 'Zwei sehr anstrengende Einheiten kurz hintereinander.']);
    expect(view.steps).toHaveLength(1);
    expect(view.steps[0]).toContain('Als Nächstes: Nachfragen, wie sich die letzten Einheiten angefühlt haben');
    expect(view.visible).not.toContain('Vor der nächsten harten Einheit');
    expect(view.details).toContain('Vor der nächsten harten Einheit');
  });

  it('Hinweis trotz Lücken: die Datenlage bleibt sichtbar und lässt sich nachtragen', () => {
    const items = [entry(1, 10), entry(2, 10), open(4), open(9), open(16), open(23)];
    const risk = riskOf(items);
    expect(risk.status).not.toBe('insufficient');
    const view = render(risk, true, openId(items));
    expect(view.visible).toContain('Datenlage lückenhaft: Bei 4 von 6 Terminen fehlt die Anwesenheit.');
    expect(view.backfill?.getAttribute('href')).toBe('/events/e4');
  });

  it('nichts nachzutragen: statt des Knopfs steht, was hilft', () => {
    const view = render(riskOf([entry(1)]));
    expect(view.reasons).toEqual(['Zu wenig Vergleich: erfasste Termine nur in 0 der 3 Wochen davor.']);
    expect(view.steps).toEqual(['Als Nächstes: Anwesenheit weiter eintragen – beurteilbar, sobald es genug Vergleichswochen gibt']);
    expect(view.backfill).toBeNull();
  });

  it('Spieler/Eltern: kein Knopf zum Nachtragen und keine Ansprache als Trainer', () => {
    const view = render(gaps(), false, 'e2');
    expect(view.backfill).toBeNull();
    expect(view.steps).toEqual(['Der Trainer kann prüfen: Fehlende Anwesenheit nachtragen']);
    expect(view.element.querySelector('[data-test="lx-checks-heading"]')?.textContent).toBe('Was der Trainer prüfen kann');
    expect(view.element.querySelector('[data-test="lx-checks"]')?.textContent).toBe(render(gaps()).element.querySelector('[data-test="lx-checks"]')?.textContent);
  });

  it('markierte Messung: eigener Status und Prüfschritt, der Grund steht nicht noch einmal da', () => {
    const base = riskOf([...normalWeeks, entry(1), entry(4)]);
    const view = render({ ...base, flaggedMeasurementDates: ['2026-10-01'], signals: [{ key: 'measurement-check', label: 'Messung prüfen', role: 'info', basis: '' }] });
    expect(view.visible).toContain('Einordnung unsicher – Messung prüfen');
    expect(view.reasons).toEqual([]);
    expect(view.visible).not.toContain('nichts aufgefallen');
    expect(view.steps[0]).toContain('Die markierte Größenmessung prüfen');
  });

  // Den Sprung selbst (andere Ansicht, Fokus) prüft profile-navigation.spec.ts.
  it('bei Wachstum: Knopf fordert den Verlauf „Wachstum, Belastung und Befinden“ an', () => {
    const base = riskOf([...normalWeeks, entry(1), entry(4)]);
    const { element, fixture } = render({ ...base, signals: [{ key: 'growth', label: 'Wachstumsschub', role: 'hint', basis: '' }] });
    const requested = vi.fn();
    fixture.componentInstance.growthRequested.subscribe(requested);
    const button = element.querySelector<HTMLButtonElement>('[data-test="lx-growth-link"]');
    expect(button?.textContent).toContain('Wachstum, Belastung und Befinden');
    button?.click();
    expect(requested).toHaveBeenCalledOnce();
  });
});
