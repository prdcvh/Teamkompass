import { swipeIntent, swipeOpens, swipeShift } from './swipe-physics';

const width = 184;

describe('Wischzeile: Absicht erkennen (SCRUM-325)', () => {
  it.each([
    ['unter der Schwelle bleibt es offen', -9, 4, false, 'wait'],
    ['waagerecht nach links wischt', -10, 4, false, 'swipe'],
    ['senkrecht scrollt', -8, 14, false, 'ignore'],
    ['schräg genau dazwischen scrollt', -12, 12, false, 'ignore'],
    ['nach rechts bei geschlossener Zeile gehört ihr nicht', 20, 2, false, 'ignore'],
    ['nach rechts schließt die offene Zeile', 20, 2, true, 'swipe'],
  ] as const)('%s', (_, dx, dy, open, intent) => {
    expect(swipeIntent(dx, dy, open)).toBe(intent);
  });
});

describe('Wischzeile: Weg und Einrasten', () => {
  it('folgt 1:1, gibt über dem Anschlag nur zäh nach und läuft nie nach rechts hinaus', () => {
    expect(swipeShift(70, width)).toBe(70);
    expect(swipeShift(-30, width)).toBe(0);
    expect(swipeShift(width + 100, width)).toBeGreaterThan(width);
    expect(swipeShift(width + 100, width)).toBeLessThan(width + 55);
  });

  it.each([
    ['langsam, weniger als halb', 80, 0, false],
    ['langsam, mehr als halb', 100, 0, true],
    ['kurzer kräftiger Wisch', 30, 600, true],
    ['weit offen, aber wieder nach rechts gewischt', 170, -300, false],
    ['weit offen, Finger zittert nur', 170, -20, true],
  ])('%s', (_, shift, velocity, open) => {
    expect(swipeOpens({ shift, velocity, width })).toBe(open);
  });

  it('ohne Aktionen rastet nichts ein', () => {
    expect(swipeOpens({ shift: 50, velocity: 900, width: 0 })).toBe(false);
  });
});
