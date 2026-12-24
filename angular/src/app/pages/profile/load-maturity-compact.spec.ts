import { TestBed } from '@angular/core/testing';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { q, renderProfile, renderProfileExtras, settle, text } from './testing/profile-fixture';

/**
 * Belastungskurve, Wachstum/Belastung/Befinden und Reife-Kompass entschlackt (SCRUM-451, Teil 3 von SCRUM-426):
 * Kennzahlen, Status und Handlungsbedarf stehen sofort da; Methodik liegt hinter „?“ oder einer Aufklappzeile und
 * bleibt vollständig erreichbar. Fehlende oder alte Daten und Grenzen der Aussagekraft bleiben als Kurzfassung sichtbar.
 */
describe('Profil: Belastung, Wachstum und Reife kompakt (SCRUM-451)', () => {
  /** Was ohne Tippen zu sehen ist: ohne geschlossene Info-Dialoge und ohne zugeklappte Bereiche. */
  const visible = (element: Element | null | undefined) => {
    if (!element) return '';
    const copy = element.cloneNode(true) as Element;
    copy.querySelectorAll('dialog:not([open]), [hidden]').forEach((node) => node.remove());
    return text(copy);
  };
  const infoButton = (host: Element | null | undefined, topic: string) => host?.querySelector<HTMLButtonElement>(`tk-info button[aria-label="Erklärung: ${topic}"]`) ?? null;
  const toggle = (host: Element | null | undefined, label: string) =>
    [...(host?.querySelectorAll<HTMLButtonElement>('tk-disclosure > button.toggle') ?? [])].find((button) => text(button).startsWith(label)) ?? null;

  describe('Belastungskurve', () => {
    it('Werte, Diagramm und die Lesehilfe „Form unter 0“ sichtbar, die Berechnung hinter „?“', async () => {
      const { fixture } = await renderProfile({ view: 'kurve' });
      await settle(fixture);
      const card = q(fixture, 'tk-load-curve-card')!;
      expect(visible(card.querySelector('.legend'))).toMatch(/Müdigkeit \(7 Tage\) \d+/);
      expect(card.querySelector('svg')).not.toBeNull();
      expect(visible(card)).toContain('Form unter 0: gerade mehr belastet als gewohnt.');
      expect(visible(card)).not.toContain('abklingende Mittel');
      expect(text(card)).toContain('abklingende Mittel');
      expect(infoButton(card, 'Wie wird die Belastungskurve berechnet?')).not.toBeNull();
    });

    it('ohne Belastung ein kurzer Status in Bernstein statt eines Absatzes', async () => {
      const { fixture } = await renderProfile({ view: 'kurve', withData: false });
      await settle(fixture);
      const head = q(fixture, 'tk-load-curve-card tk-section-head')!;
      expect(visible(head.querySelector('.status'))).toBe('Noch keine Belastung eingetragen');
      expect(head.getAttribute('data-kind')).toBe('missing');
      expect(q(fixture, 'tk-load-curve-card svg')).toBeNull();
    });
  });

  describe('Wachstum, Belastung und Befinden', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-20T12:00:00') }));
    afterEach(() => vi.useRealTimers());

    const withLoad = (firebase: FakeFirebase) => {
      firebase.records.playerRecords.set('p1/measurements', new Map([
        ['me1', { date: '2026-06-01', height: '150' }],
        ['me2', { date: '2026-10-01', height: '154' }],
      ]));
      firebase.events.events.set('e1', { type: 'Training', title: 'Training', date: '2026-09-01', exertion: 5, durationMinutes: 60 });
      firebase.ratings.ratings.set('e1', new Map([['p1', { attendance: 'present', effort: 3, technique: 3, tactics: 3, comprehension: 3 }]]));
    };

    it('„keine Bewertung, keine Sperre“ und die Grenze „keine Angaben ≠ unauffällig“ sichtbar, Methodik hinter „?“', async () => {
      const { fixture } = await renderProfileExtras('trainer', withLoad, 'wachstum');
      await vi.waitFor(() => {
        TestBed.tick();
        fixture.detectChanges();
        expect(q(fixture, '[data-testid="growth-load-none"]')).not.toBeNull();
      });
      const card = q(fixture, 'tk-growth-load-card')!;
      expect(visible(card.querySelector('[data-testid="growth-load-disclaimer"]'))).toBe('Keine Bewertung – nur ein Hinweis zum Besprechen, keine Diagnose und keine Sperre.');
      expect(visible(card.querySelector('[data-testid="growth-load-limits"]'))).toContain('„keine Angaben“ heißt nicht „unauffällig“');
      expect(visible(card.querySelector('[data-testid="growth-load-none"]'))).toBe('Gerade kein offener Hinweis');
      // Lange Erklärungen nur noch auf Abruf, aber vollständig vorhanden.
      for (const sentence of ['Drei vorhandene Auswertungen', 'Ein Zeitraum zählt die Tage', 'zwei sehr harte Einheiten innerhalb von 48 Stunden']) {
        expect(visible(card)).not.toContain(sentence);
        expect(text(card)).toContain(sentence);
      }
      expect(infoButton(card, 'Was zeigt „Wachstum, Belastung und Befinden“?')).not.toBeNull();
    });

    it('Wachstumshinweis mit Rate sichtbar, Intervall und Aktualität aufklappbar; „Messung prüfen“ bleibt sichtbar', async () => {
      const { fixture } = await renderProfileExtras('trainer', withLoad, 'wachstum');
      await settle(fixture);
      const card = q(fixture, 'tk-growth-load-card')!;
      const hint = toggle(card, 'Wachstumshinweis:')!;
      expect(text(hint)).toMatch(/Wachstumshinweis: [\d,]+ cm\/Jahr/);
      expect(hint.getAttribute('aria-expanded')).toBe('false');
      expect(visible(card)).not.toContain('Aktualität');
      expect(visible(card)).toContain('Messung prüfen');
      hint.click();
      fixture.detectChanges();
      expect(visible(card)).toContain('Aktualität');
    });

    it('Werte je Messintervall in einer Aufklappzeile mit Anzahl', async () => {
      const { fixture } = await renderProfileExtras('trainer', withLoad, 'wachstum');
      await settle(fixture);
      const card = q(fixture, 'tk-growth-load-card')!;
      const rows = toggle(card, 'Werte je Messintervall')!;
      expect(text(rows)).toContain('1');
      expect(visible(card)).not.toContain('01.06.2026 – 01.10.2026');
      rows.click();
      fixture.detectChanges();
      expect(visible(card)).toContain('01.06.2026 – 01.10.2026');
    });

    it('zu alte Messung: Grund bleibt als Status in Bernstein sichtbar, nicht wie eine Entwarnung', async () => {
      const { fixture } = await renderProfileExtras('trainer', (firebase) =>
        firebase.records.playerRecords.set('p1/measurements', new Map([
          ['me1', { date: '2026-01-01', height: '150' }],
          ['me2', { date: '2026-05-01', height: '153' }],
        ])), 'wachstum');
      await settle(fixture);
      const status = q(fixture, 'tk-growth-load-card [data-testid="growth-no-hint"]')!;
      expect(visible(status)).toMatch(/^Kein aktueller Wachstumshinweis: Letzte gültige Messung \d+ Tage alt/);
      expect(status.getAttribute('data-tone')).toBe('missing');
    });
  });

  describe('Reife-Kompass', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-03T12:00:00') }));
    afterEach(() => vi.useRealTimers());

    const measurements = (firebase: FakeFirebase) =>
      firebase.records.playerRecords.set('p1/measurements', new Map([
        ['me1', { date: '2026-04-01', height: '160', weight: '47' }],
        ['me2', { date: '2026-10-01', height: '165', weight: '51' }],
      ]));
    const parents = { playerId: 'p1', sex: 'm', parentsConsent: true, motherHeight: 168, fatherHeight: 182, updatedAt: '2026-11-01T10:00:00.000Z' };

    it('mit Wert: Prozent, Einordnung, Fehlerbreite und Grenze zur Wachstumsspitze sichtbar; Methode, Datengrundlage und Verlauf auf Abruf', async () => {
      const { fixture } = await renderProfile({ view: 'reife',
        setup: (firebase) => {
          measurements(firebase);
          firebase.maturity.docs.set('p1', parents);
        },
      });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(q(fixture, '.maturity-percent')).not.toBeNull();
      });
      const card = q(fixture, 'tk-maturity-card')!;
      expect(visible(card)).toContain('nur für Trainer und Medizin sichtbar');
      expect(visible(card)).toContain('der geschätzten Erwachsenengröße');
      expect(visible(card.querySelector('[data-test="maturity-range"]'))).toMatch(/^Fehlerbreite: ungefähr .+ – keine Sicherheitsangabe für diesen Spieler\./);
      expect(visible(card.querySelector('[data-test="maturity-phv"]'))).toContain('ordnet die App nicht automatisch ein');
      expect(visible(card)).toContain('Noten und Tests im Licht des Reifestands lesen');
      // Methode und Lesehilfe hinter „?“ am Titel.
      expect(infoButton(card, 'So liest du den Reife-Kompass')).not.toBeNull();
      expect(visible(card)).not.toContain('kein Knochenalter');
      expect(text(card)).toContain('kein Knochenalter');
      expect(visible(card)).not.toContain('Khamis & Roche (1994)');
      expect(visible(card)).not.toContain('Sitzhöhe (Moore)');
      expect(text(card)).toContain('Sitzhöhe (Moore)');
      // Datengrundlage zu, aber mit Kurzstand; danach vollständig.
      const basis = toggle(card, 'Datengrundlage')!;
      expect(text(basis)).toContain('2 Messungen · vor 33 Tagen');
      expect(visible(card)).not.toContain('Eingabestand');
      basis.click();
      fixture.detectChanges();
      expect(visible(card)).toContain('Eingabestand');
      expect(visible(card)).toContain('Mutter: Herkunft nicht angegeben');
      const history = toggle(card, 'Verlauf')!;
      expect(text(history)).toContain('2');
      expect(history.getAttribute('aria-expanded')).toBe('false');
    });

    it('ohne Angaben: „es fehlt …“ als Status in Bernstein, Datengrundlage mit Warnpunkt', async () => {
      const { fixture } = await renderProfile({ view: 'reife', setup: measurements });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(q(fixture, '[data-test="maturity-missing"]')).not.toBeNull();
      });
      // Zunächst nur die Statuszeile (SCRUM-482); „Angaben ergänzen“ klappt den Inhalt auf.
      const head = q(fixture, 'tk-maturity-card tk-section-head')!;
      expect(head.getAttribute('data-kind')).toBe('missing');
      expect(visible(head.querySelector('.status'))).toBe('Kein Wert, Angaben fehlen · nur für Trainer und Medizin sichtbar');
      expect(q<HTMLElement>(fixture, '#maturity-body')!.hidden).toBe(true);
      const open = q<HTMLButtonElement>(fixture, '[data-test="maturity-open"]')!;
      expect(text(open)).toBe('Angaben ergänzen');
      open.focus();
      open.click();
      fixture.detectChanges();
      expect(q<HTMLElement>(fixture, '#maturity-body')!.hidden).toBe(false);
      expect(open.getAttribute('aria-expanded')).toBe('true');
      const missing = q(fixture, '[data-test="maturity-missing"]')!;
      expect(visible(missing.querySelector('.text'))).toBe('Kein Wert berechnet – es fehlt: Geschlecht für die Berechnung, Einverständnis der Eltern zur Speicherung ihrer Größe');
      expect(missing.querySelector('tk-info button[aria-label="Erklärung: Warum gibt es keinen Wert?"]')).not.toBeNull();
      expect(missing.getAttribute('data-tone')).toBe('missing');
      expect(q(fixture, 'tk-maturity-card [data-test="maturity-basis-toggle"]')?.getAttribute('data-tone')).toBe('warn');
      expect(visible(q(fixture, 'tk-maturity-card'))).toContain('nicht eingeordnet');
    });

    it('Altersgrenze bleibt sichtbar', async () => {
      const { fixture } = await renderProfile({ view: 'reife',
        setup: (firebase) => {
          measurements(firebase);
          firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2010-05-05', status: 'Fit', consentStatus: 'granted' });
        },
      });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(q(fixture, '[data-test="maturity-age"]')).not.toBeNull();
      });
      expect(visible(q(fixture, '[data-test="maturity-age"]'))).toContain('nur für Spieler von 12 bis 15 Jahren');
    });
  });
});
