import { EXERTIONS, EXERTION_ANCHOR_TEXT, exertionFromLegacyIntensity, exertionLabel, legacyIntensityForExertion } from './exertion';
import { WELLNESS_FIELDS, wellnessOptions } from '../self-report/self-report';

/** Wortanker der Anstrengung (SCRUM-270): nur die Anzeige ändert sich, die Werte 0–10 und 1–7 bleiben. */
describe('Anstrengungs- und Befindensskala (SCRUM-270)', () => {
  it('Anstrengung: genau die Werte 0–10, Wortanker an jedem geraden Wert', () => {
    expect(EXERTIONS.map((entry) => entry.value)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(EXERTIONS.filter((entry) => entry.anchor).map((entry) => entry.label)).toEqual([
      '0 · Ruhe',
      '2 · leicht',
      '4 · mäßig',
      '6 · anstrengend',
      '8 · sehr anstrengend',
      '10 · maximal',
    ]);
    expect(EXERTION_ANCHOR_TEXT).toBe('0 Ruhe · 2 leicht · 4 mäßig · 6 anstrengend · 8 sehr anstrengend · 10 maximal');
    // Jeder Wortanker hat eine kurze Erklärung, jeder Wert ein eigenes, eindeutiges Wort.
    expect(EXERTIONS.filter((entry) => entry.anchor).every((entry) => !!entry.hint)).toBe(true);
    expect(new Set(EXERTIONS.map((entry) => entry.word)).size).toBe(11);
  });

  it('gespeicherte Werte und Legacy-Intensität 1/2/3 bleiben lesbar', () => {
    expect(exertionLabel(7)).toBe('7 · anstrengend bis sehr anstrengend');
    expect(exertionLabel(12)).toBe('10 · maximal');
    expect(exertionLabel(-1)).toBe('0 · Ruhe');
    expect([1, 2, 3].map(exertionFromLegacyIntensity)).toEqual([3, 5, 7]);
    expect([0, 4, 5, 6, 7, 10].map(legacyIntensityForExertion)).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it('Befinden: weiter 1–7, Endpunkte und Mitte beschriftet', () => {
    for (const field of WELLNESS_FIELDS) {
      const options = wellnessOptions(field);
      expect(options.map((option) => option.value)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(options.filter((option) => option.anchor).map((option) => option.value)).toEqual([1, 4, 7]);
    }
    expect(wellnessOptions('soreness').map((option) => option.label)).toEqual(['1 · sehr stark', '2 · stark', '3 · deutlich', '4 · etwas', '5 · leicht', '6 · kaum', '7 · keiner']);
  });
});
