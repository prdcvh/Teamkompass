import { PAGE_SECONDS, Spring, SPRING_DEFAULT, SPRING_MOMENTUM, SpringState, springAt, springConstants, springEasing, springSettled } from './spring';

const rest = (value: number): SpringState => ({ value, velocity: 0 });

/** Werte im Abstand von 1/240 s über `seconds` Sekunden. */
function sample(spring: Spring, from: SpringState, target: number, seconds = 2): SpringState[] {
  return Array.from({ length: seconds * 240 }, (_, i) => springAt(spring, from, target, i / 240));
}

describe('Feder', () => {
  it('rechnet Steifigkeit und Dämpfung aus Dämpfungsgrad und Ansprechzeit', () => {
    const { stiffness, damping } = springConstants({ dampingRatio: 0.8, response: 0.4 });
    expect(stiffness).toBeCloseTo((2 * Math.PI / 0.4) ** 2);
    expect(damping).toBeCloseTo((4 * Math.PI * 0.8) / 0.4);
  });

  it.each([['gedämpft', 0.8], ['kritisch', 1], ['träge', 1.4]])('startet %s mit Ort und Geschwindigkeit des Anfangs', (_, dampingRatio) => {
    const spring = { dampingRatio, response: 0.35 };
    const from = { value: 40, velocity: 900 };
    expect(springAt(spring, from, 0, 0).value).toBeCloseTo(40);
    expect(springAt(spring, from, 0, 0).velocity).toBeCloseTo(900);
    // Die gemeldete Geschwindigkeit ist die Steigung der Ortskurve, und die Bewegungsgleichung stimmt.
    const { stiffness, damping } = springConstants(spring);
    const h = 1e-4;
    const [a, b, c] = [0.1 - h, 0.1, 0.1 + h].map((t) => springAt(spring, from, 0, t));
    expect(b.velocity).toBeCloseTo((c.value - a.value) / (2 * h), 1);
    expect((c.velocity - a.velocity) / (2 * h)).toBeCloseTo(-stiffness * b.value - damping * b.velocity, 0);
  });

  it('kommt normal ohne Überschwingen an, nach einer Wischgeste mit leichtem Überschwingen', () => {
    expect(Math.min(...sample(SPRING_DEFAULT, rest(300), 0).map((s) => s.value))).toBeGreaterThanOrEqual(0);
    const low = Math.min(...sample(SPRING_MOMENTUM, rest(300), 0).map((s) => s.value));
    expect(low).toBeLessThan(-1);
    expect(low).toBeGreaterThan(-15);
  });

  it('läuft nach einer Unterbrechung ohne Sprung mit neuem Ziel weiter', () => {
    const interrupted = springAt(SPRING_DEFAULT, rest(300), 0, 0.12);
    const next = springAt(SPRING_DEFAULT, interrupted, 300, 0.001);
    expect(Math.abs(next.value - interrupted.value)).toBeLessThan(3);
    expect(Math.abs(next.velocity - interrupted.velocity)).toBeLessThan(150);
    // Die Umkehr nimmt den Schwung mit: Erst geht es noch ein Stück in die alte Richtung.
    expect(next.value).toBeLessThan(interrupted.value);
  });

  it('gilt erst als ruhig, wenn Ort und Geschwindigkeit passen', () => {
    expect(springSettled(rest(0.2), 0)).toBe(true);
    expect(springSettled({ value: 0, velocity: 500 }, 0)).toBe(false);
    expect(springSettled(rest(20), 0)).toBe(false);
    expect(springSettled(springAt(SPRING_DEFAULT, rest(800), 0, 1), 0)).toBe(true);
  });

  it('Grundwerte: normal ohne Nachschwingen, nur nach einer Wischgeste leicht (SCRUM-315)', () => {
    for (const { response } of [SPRING_DEFAULT, SPRING_MOMENTUM]) expect(response).toBeGreaterThanOrEqual(0.3);
    for (const { response } of [SPRING_DEFAULT, SPRING_MOMENTUM]) expect(response).toBeLessThanOrEqual(0.4);
    expect([SPRING_DEFAULT.dampingRatio, SPRING_MOMENTUM.dampingRatio]).toEqual([1, 0.8]);
    expect(PAGE_SECONDS).toBeLessThanOrEqual(0.35);
  });

  it('als CSS-Verlauf: von 0 bis genau 1, ohne Überschwingen, und so nah an der Feder, dass man es nicht sieht', () => {
    const values = springEasing(SPRING_DEFAULT, PAGE_SECONDS).slice(7, -1).split(', ').map(Number);
    expect([values[0], values.at(-1)]).toEqual([0, 1]);
    values.forEach((value, i) => {
      if (i) expect(value).toBeGreaterThan(values[i - 1]);
      expect(Math.abs(value - springAt(SPRING_DEFAULT, rest(0), 1, (PAGE_SECONDS * i) / 16).value)).toBeLessThan(0.015);
    });
  });
});
