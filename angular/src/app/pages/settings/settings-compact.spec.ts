import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { visibleText } from '../../core/testing/visible-text';
import { Settings } from './settings';

// SCRUM-453 (Teil 5 von SCRUM-426): Einstellungen ohne lange Dauertexte. Pflichthinweise (Geltungsbereich, Standardwerte,
// Datenschutz, Vorsicht beim Neuberechnen) bleiben sichtbar; nur die ausführliche Erklärung steht hinter dem „?“.
describe('Settings: kompakte Darstellung (SCRUM-453)', () => {
  async function render() {
    const firebase = new FakeFirebase();
    await TestBed.configureTestingModule({ imports: [Settings], providers: [...provideFakeFirebase(firebase)] }).compileComponents();
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(Settings);
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[data-testid="alert-rule-pain"]')?.disabled).toBe(false);
    });
    return fixture.nativeElement as HTMLElement;
  }
  const section = (page: HTMLElement, id: string) => page.querySelector(`#${id}`)!;
  const infoText = (scope: Element) => [...scope.querySelectorAll('tk-info')].map((entry) => entry.textContent).join(' ');

  it('Automatische Hinweise: je Regel Kurzfassung und Zielgruppe sichtbar, die Bedingung hinter dem Info-Knopf', async () => {
    const page = await render();
    const rules = [...section(page, 'hinweise').querySelectorAll('.rule-row')];
    expect(rules).toHaveLength(7);
    for (const rule of rules) {
      expect(visibleText(rule)).toMatch(/Hinweis an Trainer/);
      expect(visibleText(rule)).not.toContain('Wenn:');
      expect(rule.querySelector('tk-info button.trigger')).not.toBeNull();
      expect(infoText(rule)).toContain('Wenn:');
    }
    const visible = visibleText(section(page, 'hinweise'));
    expect(visible).toContain('erscheint auf der Startseite ein Hinweis');
    expect(visible).not.toContain('E-Mails dazu');
    expect(infoText(section(page, 'hinweise'))).toContain('E-Mails dazu gibt es noch nicht. Später stehen darin keine Gesundheitsdaten');
    expect(infoText(section(page, 'hinweise'))).toContain('Wer einen Medizin-Zugang hat, sieht');
  });

  it('der Schalter einer Regel gehört weiter zu ihrem Titel (Beschriftung per for/id)', async () => {
    const page = await render();
    const toggle = page.querySelector<HTMLInputElement>('[data-testid="alert-rule-pain"]')!;
    expect(toggle.id).toBe('alert-rule-pain');
    expect(page.querySelector('label[for="alert-rule-pain"]')?.textContent).toContain('Schmerz wiederholt');
    // Der Info-Knopf liegt nicht im Label und schaltet deshalb nichts um.
    expect(page.querySelector('label[for="alert-rule-pain"] tk-info')).toBeNull();
  });

  it('Spielform und Bundesland: Standardwert bleibt sichtbar, Zusatzwissen steht hinter dem Info-Knopf', async () => {
    const page = await render();
    expect(visibleText(section(page, 'spielform'))).toContain('Ohne Auswahl gilt 11:11');
    expect(visibleText(section(page, 'spielform'))).not.toContain('ohne Torwart');
    expect(infoText(section(page, 'spielform'))).toContain('3:3 wird ohne Torwart gespielt');
    expect(visibleText(section(page, 'bundesland'))).toContain('Ohne Auswahl gilt Hessen');
  });

  it('Bewertungsskala und Entwicklungsraster: Grenze der Aussagekraft bleibt sichtbar', async () => {
    const page = await render();
    expect(visibleText(section(page, 'bewertungsskala'))).toContain('Bereits vergebene Bewertungen bleiben unverändert');
    expect(visibleText(section(page, 'bewertungsskala'))).not.toContain('4,5');
    expect(infoText(section(page, 'bewertungsskala'))).toContain('lernt es noch = 4,5');
    expect(visibleText(section(page, 'entwicklungsraster'))).toContain('Gültig ist Version');
    expect(visibleText(section(page, 'entwicklungsraster'))).not.toContain('getrennt von den Eventnoten');
    expect(infoText(section(page, 'entwicklungsraster'))).toContain('getrennt von den Eventnoten');
  });

  it('Kennzahlen-Zusammenfassung: Vorsicht beim Neuberechnen bleibt sichtbar, die Methode steht hinter dem Info-Knopf', async () => {
    const page = await render();
    await vi.waitFor(() => expect(section(page, 'kennzahlen-zusammenfassung').textContent).toContain('Neu berechnen'));
    const card = section(page, 'kennzahlen-zusammenfassung');
    expect(visibleText(card)).toContain('Beim Neuberechnen bitte nicht bewerten');
    expect(visibleText(card)).not.toContain('Ladezeit und Kosten');
    expect(infoText(card)).toContain('Ladezeit und Kosten');
    expect(infoText(card)).toContain('vergleicht die Zusammenfassung mit einer Neuberechnung und ändert nichts');
  });
});
