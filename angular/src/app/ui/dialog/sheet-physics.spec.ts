import { fingerOffset, projectMomentum, releaseVelocity, rubberband, sheetOffset, shouldClose } from './sheet-physics';

const height = 600;

describe('Blatt: schließen oder zurück (SCRUM-316)', () => {
  it('rechnet den Schwung wie beim Scrollen voraus', () => {
    expect(projectMomentum(1000)).toBeCloseTo(499);
    expect(projectMomentum(-1000)).toBeCloseTo(-499);
    expect(projectMomentum(0)).toBe(0);
  });

  it.each([
    ['langsam losgelassen, kaum gezogen', 60, 0, false],
    ['langsam losgelassen, weit unten', 400, 0, true],
    ['kurzer kräftiger Wisch nach unten', 40, 1200, true],
    ['kurzer schwacher Wisch nach unten', 40, 200, false],
    ['weit unten, aber Wisch nach oben', 500, -300, false],
    ['weit unten, Finger zittert nur', 400, -20, true],
    ['über den Anschlag nach oben gezogen', -40, 0, false],
  ])('%s', (_, offset, velocity, close) => {
    expect(shouldClose({ offset, velocity, height })).toBe(close);
  });
});

describe('Blatt: Gummiband', () => {
  it('gibt anfangs gut halb so weit nach wie der Finger und dann immer weniger', () => {
    expect(rubberband(10, height)).toBeGreaterThan(5);
    expect(rubberband(10, height)).toBeLessThan(5.5);
    const steps = [0, 100, 200, 300, 400].map((finger) => rubberband(finger, height));
    const gains = steps.slice(1).map((value, i) => value - steps[i]);
    for (let i = 1; i < gains.length; i++) expect(gains[i]).toBeLessThan(gains[i - 1]);
    expect(gains.at(-1)).toBeGreaterThan(0);
  });

  it('überschreitet die Höhe nie und wirkt in beide Richtungen gleich', () => {
    expect(rubberband(1e6, height)).toBeLessThan(height);
    expect(rubberband(-80, height)).toBe(-rubberband(80, height));
    expect(rubberband(80, 0)).toBe(0);
  });

  it('nach unten folgt das Blatt 1:1, nach oben mit Gummiband – und Greifen lässt es nicht springen', () => {
    expect(sheetOffset(123, height)).toBe(123);
    expect(sheetOffset(-100, height)).toBe(-rubberband(100, height));
    for (const offset of [200, 0, -5, -60]) expect(sheetOffset(fingerOffset(offset, height), height)).toBeCloseTo(offset);
  });
});

describe('Blatt: Geschwindigkeit beim Loslassen', () => {
  const samples = [0, 16, 32, 48].map((time) => ({ time, value: time * 1.5 }));

  it('kommt aus den letzten Bewegungen', () => {
    expect(releaseVelocity(samples, 50)).toBeCloseTo(1500);
  });

  it('ist null, wenn der Finger vor dem Loslassen stillhält oder sich nie bewegt hat', () => {
    expect(releaseVelocity(samples, 400)).toBe(0);
    expect(releaseVelocity([samples[0]], 5)).toBe(0);
    expect(releaseVelocity([], 5)).toBe(0);
  });
});
