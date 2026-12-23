import { TestBed } from '@angular/core/testing';
import { BAR_COLORS, ThemeService } from './theme.service';

describe('ThemeService: Farbe der Browser-/Statusleiste (SCRUM-313)', () => {
  const colors = () => [...document.querySelectorAll('meta[name="theme-color"]')].map((meta) => meta.getAttribute('content'));

  beforeEach(() => {
    localStorage.clear();
    for (const scheme of ['light', 'dark'] as const) {
      const meta = document.createElement('meta');
      meta.name = 'theme-color';
      meta.media = `(prefers-color-scheme: ${scheme})`;
      meta.content = BAR_COLORS[scheme];
      document.head.append(meta);
    }
  });

  afterEach(() => {
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.remove());
    delete document.documentElement.dataset['theme'];
    localStorage.clear();
  });

  it('folgt ohne Auswahl dem System: beide Angaben bleiben stehen', () => {
    TestBed.inject(ThemeService);
    expect(colors()).toEqual([BAR_COLORS.light, BAR_COLORS.dark]);
  });

  it('zeigt nach einer Auswahl die Farbe des gewählten Designs, auch gegen das System', () => {
    const theme = TestBed.inject(ThemeService);
    theme.set(true);
    expect(colors()).toEqual([BAR_COLORS.dark, BAR_COLORS.dark]);
    theme.toggle();
    expect(colors()).toEqual([BAR_COLORS.light, BAR_COLORS.light]);
  });

  it('übernimmt die gemerkte Auswahl beim Start', () => {
    localStorage.setItem('teamkompass-theme', 'dark');
    TestBed.inject(ThemeService);
    expect(colors()).toEqual([BAR_COLORS.dark, BAR_COLORS.dark]);
  });
});
