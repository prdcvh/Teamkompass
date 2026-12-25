import { TestBed } from '@angular/core/testing';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { clickByText, q, qa, renderProfile, renderProfileExtras, settle, showView, text } from './testing/profile-fixture';
import type { ProfileView } from './profile-areas';

/** Profilabschnitte ohne Daten als Statuszeilen (SCRUM-482). */
describe('Profil: Abschnitte ohne Daten', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-24T12:00:00') }));
  afterEach(() => vi.useRealTimers());

  type Fixture = Awaited<ReturnType<typeof renderProfile>>['fixture'];
  const head = (fixture: Fixture, heading: string) => qa(fixture, 'tk-section-head').find((el) => text(el.querySelector('h2')).replaceAll('\u00ad', '') === heading); // ohne Trennstellen (SCRUM-560)
  const status = (fixture: Fixture, heading: string) => text(head(fixture, heading)?.querySelector('.status'));
  const until = (fixture: Fixture, check: () => void) =>
    vi.waitFor(() => {
      TestBed.tick();
      fixture.detectChanges();
      check();
    });
  const newPlayer = (firebase: FakeFirebase) => {
    firebase.players.players.set('neu', { name: 'Nico Neu', positions: ['ZM'], number: 15, birthdate: '2013-02-05', status: 'Fit', consentStatus: 'granted' });
  };

  it('neuer Spieler: jeder Abschnitt eine Zeile mit eigenem Status und höchstens einer Aktion, keine 0 und keine Entwarnung', async () => {
    const { fixture } = await renderProfile({ id: 'neu', setup: newPlayer });
    const expected: Partial<Record<ProfileView, Record<string, string>>> = {
      uebersicht: { 'Letzte Bewertungen': 'Noch kein benoteter Termin' },
      leistung: {
        Notenverlauf: 'Noch kein benoteter Termin',
        Verfügbarkeit: 'Noch keine Anwesenheit eingetragen',
        Statistik: 'Noch kein gewerteter Termin',
      },
      historie: { Eventhistorie: 'Noch keine Bewertung' },
      entwicklung: { 'Eventnoten im Schnitt': 'Noch kein benoteter Termin', Förderpläne: 'Noch kein Förderplan angelegt' },
      raster: { Entwicklungsraster: 'Noch keine Beobachtung · nur für Trainer sichtbar' },
      taktik: { Taktikdiagnostik: 'Noch keine Szene erfasst' },
      beobachtungen: { 'Beobachtungen mit Verhaltensankern': 'Noch keine Beobachtung · nur für Trainer sichtbar' },
      selbsteinschaetzung: { 'Selbsteinschätzung des Spielers': 'Noch keine Antwort, das Beantworten ist freiwillig' },
      punkte: { Trainingspunkte: 'Noch kein Termin mit Punkten · nur für Trainer sichtbar' },
      belastung: { 'Bekannte Belastung': 'Keine erfassten Termine in den letzten 4 Wochen' },
      abwesenheiten: { 'Abwesenheiten und Verletzungen': 'Noch nichts eingetragen' },
      befinden: { 'Anstrengung und Befinden': 'Noch keine Angaben, das ist keine Entwarnung' },
      messwerte: { Messwerte: 'Noch keine Messung von Größe und Gewicht' },
      wachstumstempo: { Wachstumsgeschwindigkeit: 'Noch keine Größenmessung' },
      reife: { 'Reife-Kompass': 'Kein Wert, Angaben fehlen · nur für Trainer und Medizin sichtbar' },
      feldtests: { Feldtests: 'Noch kein Feldtest eingetragen' },
      einheiten: { 'Einheiten außerhalb des Teams': 'Noch keine Einheit eingetragen' },
      kurve: { Belastungskurve: 'Noch keine Belastung eingetragen' },
    };
    for (const [view, lines] of Object.entries(expected)) {
      await showView(fixture, view as ProfileView);
      await until(fixture, () => {
        for (const [heading, line] of Object.entries(lines)) expect(status(fixture, heading), heading).toBe(line);
      });
      for (const el of qa(fixture, 'tk-section-head')) expect(el.querySelectorAll(':scope > :is(button, a)').length, text(el)).toBeLessThanOrEqual(1);
      expect(q(fixture, 'tk-profile-performance tk-stat-group'), view).toBeNull();
      expect(q(fixture, '.bars'), view).toBeNull();
      expect(q(fixture, 'svg.chart'), view).toBeNull();
    }
    // Kennzahlen ohne Daten: „Keine Angabe“ statt einer 0.
    await showView(fixture, 'uebersicht');
    for (const stat of qa(fixture, 'tk-stat')) expect(text(stat)).toMatch(/^– ?.+Keine Angabe$/);
    await showView(fixture, 'verwaltung');
    // Einwilligung bleibt vollständig sichtbar, nicht als Statuszeile.
    expect(text(q(fixture, 'tk-consent-panel'))).toContain('Einwilligung Gesundheitsdaten');
  });

  it('teilweise erhobene Daten: gefüllte Abschnitte wie gewohnt, nur die leeren als Zeile', async () => {
    const { fixture } = await renderProfile({ view: 'entwicklung' });
    await until(fixture, () => expect(status(fixture, 'Förderpläne')).toBe('Noch kein Förderplan angelegt'));
    expect(status(fixture, 'Eventnoten im Schnitt')).toBe('');
    expect(q(fixture, 'tk-event-grades-card .bars')).not.toBeNull();
    await showView(fixture, 'leistung');
    for (const heading of ['Notenverlauf', 'Verfügbarkeit', 'Statistik']) {
      expect(head(fixture, heading), heading).toBeDefined();
      expect(status(fixture, heading), heading).toBe('');
    }
    expect(q(fixture, 'tk-grade-trend-card svg.chart')).not.toBeNull();
    expect(qa(fixture, 'tk-profile-performance tk-stat, [data-testid="stats-more"] > div').length).toBeGreaterThan(5);
    await showView(fixture, 'historie');
    expect(qa(fixture, '.history li').length).toBeGreaterThan(0);
  });

  it('aktuelle Beschwerde: Der Abschnitt bleibt ausführlich, auch wenn alles andere leer ist', async () => {
    const { fixture } = await renderProfile({ view: 'befinden',
      id: 'neu',
      setup: (firebase) => {
        newPlayer(firebase);
        firebase.players.players.set('neu', { ...firebase.players.players.get('neu')!, painConsentStatus: 'granted' });
        firebase.selfReports.set('neu', 'wellness', 'e1', { playerId: 'neu', eventId: 'e1', date: '2026-11-24', fatigue: 5, sleep: 5, soreness: 6, stress: 4, complaint: 'pain', painArea: 'knee', painLevel: 7 });
      },
    });
    await until(fixture, () => expect(text(q(fixture, 'tk-self-report-history'))).toContain('Schmerzen'));
    expect(status(fixture, 'Anstrengung und Befinden')).toBe('');
    expect(q(fixture, 'tk-self-report-history tk-card')!.classList.contains('tk-compact')).toBe(false);
  });

  it('solange das Befinden lädt, steht dort „wird geladen“ und nicht „keine Angaben“; nicht lesbar wird benannt', async () => {
    const { fixture } = await renderProfile({ view: 'befinden', id: 'neu', setup: newPlayer });
    await until(fixture, () => expect(status(fixture, 'Anstrengung und Befinden')).not.toBe(''));
    const reports = TestBed.inject(SelfReportsService);
    reports.wellnessReadable.set(false);
    reports.wellnessFailed.set(false);
    fixture.detectChanges();
    expect(status(fixture, 'Anstrengung und Befinden')).toBe('');
    expect(text(q(fixture, 'tk-self-report-history'))).toContain('Wird geladen');
    reports.wellnessFailed.set(true);
    fixture.detectChanges();
    expect(status(fixture, 'Anstrengung und Befinden')).toContain('Befinden nicht freigegeben oder nicht lesbar');
  });

  it('widerrufene Einwilligung heißt „Nicht freigegeben“, nicht „keine Daten“; keine Aktion zum Erfassen', async () => {
    const { fixture } = await renderProfile({ view: 'raster', id: 'p2', consent: 'revoked' });
    for (const [view, heading] of [['raster', 'Entwicklungsraster'], ['beobachtungen', 'Beobachtungen mit Verhaltensankern']] as const) {
      await showView(fixture, view);
      await until(fixture, () => expect(status(fixture, heading)).toBe('Nicht freigegeben: Einwilligung widerrufen, keine neuen Beobachtungen'));
      expect(head(fixture, heading)!.querySelector(':scope > button')).toBeNull();
    }
    await showView(fixture, 'verwaltung');
    expect(text(q(fixture, 'tk-consent-panel'))).toContain('widerrufen');
  });

  it('erste Beobachtung über den Knopf der Statuszeile: Der Abschnitt füllt sich, der Knopf bleibt dasselbe Element', async () => {
    const { fixture } = await renderProfile({ view: 'beobachtungen' });
    await until(fixture, () => expect(status(fixture, 'Beobachtungen mit Verhaltensankern')).toContain('Noch keine Beobachtung'));
    const add = head(fixture, 'Beobachtungen mit Verhaltensankern')!.querySelector<HTMLButtonElement>(':scope > button')!;
    add.click();
    await settle(fixture);
    const dialog = q(fixture, 'tk-behavior-observation-dialog')!;
    dialog.querySelectorAll<HTMLInputElement>('input[name="value"]')[2].dispatchEvent(new Event('change'));
    const field = dialog.querySelector<HTMLInputElement>('input[name="opportunities"]')!;
    field.value = '6';
    field.dispatchEvent(new Event('input'));
    dialog.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await until(fixture, () => expect(q(fixture, '[data-testid="criterion-afterMistake"]')).not.toBeNull());
    expect(status(fixture, 'Beobachtungen mit Verhaltensankern')).toBe('');
    expect(head(fixture, 'Beobachtungen mit Verhaltensankern')!.querySelector(':scope > button')).toBe(add);
  });

  it('Reife-Kompass aufgeklappt: begonnene Eingaben überstehen das Einklappen', async () => {
    const { fixture } = await renderProfile({ view: 'reife', id: 'neu', setup: newPlayer });
    await until(fixture, () => expect(q(fixture, '[data-test="maturity-open"]')).not.toBeNull());
    clickByText(fixture, '[data-test="maturity-open"]', 'Angaben ergänzen');
    fixture.detectChanges();
    const input = q<HTMLInputElement>(fixture, '#maturity-body input:not([type="checkbox"]):not([type="radio"])')!;
    input.value = '172';
    clickByText(fixture, '[data-test="maturity-open"]', 'Einklappen');
    fixture.detectChanges();
    clickByText(fixture, '[data-test="maturity-open"]', 'Angaben ergänzen');
    fixture.detectChanges();
    expect(q<HTMLInputElement>(fixture, '#maturity-body input:not([type="checkbox"]):not([type="radio"])')).toBe(input);
    expect(input.value).toBe('172');
  });

  it('Medizin: leere Abschnitte ohne Knöpfe zum Eintragen', async () => {
    const { fixture } = await renderProfileExtras('physio', (firebase) => {
      firebase.records.playerRecords.delete('p1/absences');
      firebase.records.playerRecords.delete('p1/measurements');
    });
    await until(fixture, () => expect(status(fixture, 'Messwerte')).toBe('Noch keine Messung von Größe und Gewicht'));
    const buttons: string[] = [];
    for (const view of ['messwerte', 'abwesenheiten', 'wachstumstempo', 'feldtests', 'reife'] as const) {
      await showView(fixture, view);
      expect(q(fixture, 'tk-section-head'), view).not.toBeNull();
      if (view === 'abwesenheiten') expect(status(fixture, 'Abwesenheiten und Verletzungen')).toBe('Noch nichts eingetragen');
      buttons.push(...qa(fixture, 'tk-section-head > button').map(text));
    }
    expect(buttons).toEqual(['Details']); // Reife-Kompass: nur ansehen
  });
});
