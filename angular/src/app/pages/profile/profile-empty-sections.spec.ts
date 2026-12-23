import { TestBed } from '@angular/core/testing';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { clickByText, q, qa, renderProfile, renderProfileExtras, settle, text } from './testing/profile-fixture';

/** Profilabschnitte ohne Daten als Statuszeilen (SCRUM-482). */
describe('Profil: Abschnitte ohne Daten', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-24T12:00:00') }));
  afterEach(() => vi.useRealTimers());

  type Fixture = Awaited<ReturnType<typeof renderProfile>>['fixture'];
  const head = (fixture: Fixture, heading: string) => qa(fixture, 'tk-section-head').find((el) => text(el.querySelector('h2')) === heading);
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
    const expected: Record<string, string> = {
      Notenverlauf: 'Noch kein benoteter Termin',
      'Eventnoten im Schnitt': 'Noch kein benoteter Termin',
      Verfügbarkeit: 'Noch keine Anwesenheit eingetragen',
      Entwicklungsraster: 'Noch keine Beobachtung · nur für Trainer sichtbar',
      Taktikdiagnostik: 'Noch keine Szene erfasst',
      'Beobachtungen mit Verhaltensankern': 'Noch keine Beobachtung · nur für Trainer sichtbar',
      'Selbsteinschätzung des Spielers': 'Noch keine Antwort, das Beantworten ist freiwillig',
      'Einheiten außerhalb des Teams': 'Noch keine Einheit eingetragen',
      Belastungskurve: 'Noch keine Belastung eingetragen',
      Statistik: 'Noch kein gewerteter Termin',
      Trainingspunkte: 'Noch kein Termin mit Punkten · nur für Trainer sichtbar',
      'Anstrengung und Befinden': 'Noch keine Angaben, das ist keine Entwarnung',
      Eventhistorie: 'Noch keine Bewertung',
      Förderpläne: 'Noch kein Förderplan angelegt',
      'Abwesenheiten und Verletzungen': 'Noch nichts eingetragen',
      Messwerte: 'Noch keine Messung von Größe und Gewicht',
      Feldtests: 'Noch kein Feldtest eingetragen',
      Wachstumsgeschwindigkeit: 'Noch keine Größenmessung',
      'Reife-Kompass': 'Kein Wert, Angaben fehlen · nur für Trainer und Medizin sichtbar',
    };
    await until(fixture, () => {
      for (const [heading, line] of Object.entries(expected)) expect(status(fixture, heading), heading).toBe(line);
    });
    for (const el of qa(fixture, 'tk-section-head')) expect(el.querySelectorAll(':scope > :is(button, a)').length, text(el)).toBeLessThanOrEqual(1);
    expect(q(fixture, '.cards')).toBeNull();
    expect(q(fixture, '.bars')).toBeNull();
    expect(q(fixture, 'svg.chart')).toBeNull();
    // Einwilligung bleibt vollständig sichtbar, nicht als Statuszeile.
    expect(text(q(fixture, 'tk-consent-panel'))).toContain('Einwilligung Gesundheitsdaten');
  });

  it('teilweise erhobene Daten: gefüllte Abschnitte wie gewohnt, nur die leeren als Zeile', async () => {
    const { fixture } = await renderProfile();
    await until(fixture, () => expect(status(fixture, 'Förderpläne')).toBe('Noch kein Förderplan angelegt'));
    for (const heading of ['Notenverlauf', 'Eventnoten im Schnitt', 'Verfügbarkeit', 'Statistik']) expect(status(fixture, heading), heading).toBe('');
    expect(q(fixture, 'tk-grade-trend-card svg.chart')).not.toBeNull();
    expect(qa(fixture, '.cards > *').length).toBeGreaterThan(5);
    expect(q(fixture, '.history-fold')).not.toBeNull();
  });

  it('aktuelle Beschwerde: Der Abschnitt bleibt ausführlich, auch wenn alles andere leer ist', async () => {
    const { fixture } = await renderProfile({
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
    const { fixture } = await renderProfile({ id: 'neu', setup: newPlayer });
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
    const { fixture } = await renderProfile({ id: 'p2', consent: 'revoked' });
    await until(fixture, () => {
      for (const heading of ['Entwicklungsraster', 'Beobachtungen mit Verhaltensankern']) {
        expect(status(fixture, heading)).toBe('Nicht freigegeben: Einwilligung widerrufen, keine neuen Beobachtungen');
        expect(head(fixture, heading)!.querySelector(':scope > button')).toBeNull();
      }
    });
    expect(text(q(fixture, 'tk-consent-panel'))).toContain('widerrufen');
  });

  it('erste Beobachtung über den Knopf der Statuszeile: Der Abschnitt füllt sich, der Knopf bleibt dasselbe Element', async () => {
    const { fixture } = await renderProfile();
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
    const { fixture } = await renderProfile({ id: 'neu', setup: newPlayer });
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
    expect(status(fixture, 'Abwesenheiten und Verletzungen')).toBe('Noch nichts eingetragen');
    expect(qa(fixture, 'tk-section-head > button').map(text)).toEqual(['Details']); // Reife-Kompass: nur ansehen
  });
});
