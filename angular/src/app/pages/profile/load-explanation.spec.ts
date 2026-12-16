import { TestBed } from '@angular/core/testing';
import type { InjuryRisk } from '../../core/analysis/risk';
import { LoadExplanationCard } from './load-explanation';

/** Kurzfassung der Belastung im Profil (SCRUM-276): Verweis auf den vorhandenen Wachstumsverlauf statt eigener Grafik. */
describe('LoadExplanationCard', () => {
  const coverage = { observed: 8, unrecorded: 0, sessions: 8, estimatedMinutes: 0, historyWeeks: 3, lastObserved: '2026-10-15', sufficient: true, issues: [], issueText: '', summary: '' };
  const risk = (keys: readonly ('growth' | 'spike')[]): InjuryRisk =>
    ({
      status: 'watch',
      action: 'Mit dem Spieler sprechen und die nächsten Einheiten bewusst beobachten.',
      signals: keys.map((key) => ({ key, label: key, role: 'hint', basis: '' })),
      trigger: { rule: 'single', keys, text: '' },
      coverage,
      ratio: 1.1,
      ageContext: null,
    }) as unknown as InjuryRisk;

  function render(value: InjuryRisk, trainer?: boolean) {
    const fixture = TestBed.createComponent(LoadExplanationCard);
    fixture.componentRef.setInput('risk', value);
    if (trainer !== undefined) fixture.componentRef.setInput('trainer', trainer);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('bei Wachstum: Knopf springt zum Verlauf „Wachstum, Belastung und Befinden“ und setzt den Fokus dorthin', () => {
    const target = document.createElement('h2');
    target.id = 'gl-title';
    document.body.appendChild(target);
    const element = render(risk(['growth']));
    const button = element.querySelector<HTMLButtonElement>('[data-test="lx-growth-link"]');
    expect(button?.textContent).toContain('Wachstum, Belastung und Befinden');
    button?.click();
    expect(document.activeElement).toBe(target);
    target.remove();
  });

  it('ohne Wachstum kein Verweis; erster Prüfschritt als „Zuerst“ markiert', () => {
    const element = render(risk(['spike']));
    expect(element.querySelector('[data-test="lx-growth-link"]')).toBeNull();
    expect(element.querySelectorAll('[data-test="lx-checks"] li').length).toBe(2);
    expect(element.querySelector('[data-test="lx-checks"] li b')?.textContent).toBe('Zuerst: ');
    expect(element.querySelector('[data-test="lx-comparison"]')?.getAttribute('data-key')).toBe('higher');
  });

  it('Spieler/Eltern: dieselben Prüfschritte, Überschrift spricht nicht den Leser als Trainer an', () => {
    const trainerView = render(risk(['spike']));
    expect(trainerView.querySelector('[data-test="lx-checks-heading"]')?.textContent).toBe('Was kann ich als Trainer prüfen?');
    const own = render(risk(['spike']), false);
    expect(own.querySelector('[data-test="lx-checks-heading"]')?.textContent).toBe('Was der Trainer prüfen kann');
    expect(own.querySelector('[data-test="lx-checks"]')?.textContent).toBe(trainerView.querySelector('[data-test="lx-checks"]')?.textContent);
  });
});
