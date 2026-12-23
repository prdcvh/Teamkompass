import { contrastRatio } from './contrast';

describe('contrastRatio', () => {
  it('rechnet nach WCAG', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#fff', '#ffffff')).toBe(1);
    // Bekannter Grenzfall: #767676 ist das hellste Grau, das auf Weiß noch reicht.
    expect(contrastRatio('#767676', '#fff')).toBeCloseTo(4.54, 2);
  });

  it('meldet null, wenn eine Angabe keine Hex-Farbe ist', () => {
    expect(contrastRatio('', '#fff')).toBeNull();
    expect(contrastRatio('#fff', 'rgba(0, 0, 0, 0.5)')).toBeNull();
  });
});
