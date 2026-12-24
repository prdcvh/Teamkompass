/**
 * Feder für Bewegungen der Oberfläche: reine Rechnung ohne Angular und ohne Browser.
 *
 * Eine Feder wird mit zwei anschaulichen Werten beschrieben statt mit Masse, Steifigkeit und Dämpfung:
 * - Dämpfungsgrad: 1 = kommt ohne Überschwingen zur Ruhe, darunter schwingt sie etwas über.
 * - Ansprechzeit in Sekunden: wie schnell sie dem Ziel folgt (keine feste Dauer).
 *
 * Weil jeder Zustand aus Ort UND Geschwindigkeit besteht, lässt sich eine laufende Bewegung jederzeit anhalten und
 * mit neuem Ziel ohne Ruck fortsetzen.
 */
export interface Spring {
  readonly dampingRatio: number;
  /** Ansprechzeit in Sekunden. */
  readonly response: number;
}

export interface SpringState {
  readonly value: number;
  /** Einheiten je Sekunde (z. B. px/s). */
  readonly velocity: number;
}

/** Normale Übergänge: kein Überschwingen. */
export const SPRING_DEFAULT: Spring = { dampingRatio: 1, response: 0.35 };
/** Nach einer Wischgeste mit Schwung: leichtes Überschwingen. */
export const SPRING_MOMENTUM: Spring = { dampingRatio: 0.8, response: 0.35 };

/** Steifigkeit und Dämpfung (Masse 1), z. B. für Bibliotheken, die diese Werte erwarten. */
export function springConstants({ dampingRatio, response }: Spring): { stiffness: number; damping: number } {
  return { stiffness: ((2 * Math.PI) / response) ** 2, damping: (4 * Math.PI * dampingRatio) / response };
}

/** Zustand der Feder `seconds` nach dem Start bei `from`; exakt gerechnet, also unabhängig von der Bildrate. */
export function springAt(spring: Spring, from: SpringState, target: number, seconds: number): SpringState {
  const { stiffness, damping } = springConstants(spring);
  const t = Math.max(0, seconds);
  const x0 = from.value - target;
  const v0 = from.velocity;
  const decay = damping / 2;
  const discriminant = stiffness - decay * decay;

  // Toleranz relativ zur Steifigkeit: Dämpfungsgrad 1 trifft durch Rundung nie genau null.
  if (Math.abs(discriminant) <= stiffness * 1e-9) {
    const b = v0 + decay * x0;
    const envelope = Math.exp(-decay * t);
    return { value: target + envelope * (x0 + b * t), velocity: envelope * (b - decay * (x0 + b * t)) };
  }
  if (discriminant > 0) {
    const omega = Math.sqrt(discriminant);
    const b = (v0 + decay * x0) / omega;
    const envelope = Math.exp(-decay * t);
    const cos = Math.cos(omega * t);
    const sin = Math.sin(omega * t);
    return {
      value: target + envelope * (x0 * cos + b * sin),
      velocity: envelope * ((b * omega - decay * x0) * cos - (x0 * omega + decay * b) * sin),
    };
  }
  const root = Math.sqrt(-discriminant);
  const [r1, r2] = [-decay + root, -decay - root];
  const c1 = (v0 - r2 * x0) / (r1 - r2);
  const c2 = x0 - c1;
  return {
    value: target + c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t),
    velocity: c1 * r1 * Math.exp(r1 * t) + c2 * r2 * Math.exp(r2 * t),
  };
}

/** Zur Ruhe gekommen: nah genug am Ziel und langsam genug, dass man den Rest nicht mehr sieht. */
export function springSettled(state: SpringState, target: number, distance = 0.5, speed = 10): boolean {
  return Math.abs(state.value - target) <= distance && Math.abs(state.velocity) <= speed;
}

/** So lange läuft ein Seitenwechsel (SCRUM-315); die Feder {@link SPRING_DEFAULT} hat dann 98,6 % des Wegs hinter sich. */
export const PAGE_SECONDS = 0.35;

/**
 * Feder als CSS-Verlauf `linear(…)`, für Bewegungen, die der Browser selbst abspielt (Seitenwechsel). Auf genau 1 am Ende
 * gestreckt, damit nichts nachspringt. Der Wert steht als `--tk-spring` in styles/tokens.css; ein Test hält beide gleich.
 */
export function springEasing(spring: Spring, seconds: number, steps = 16): string {
  const at = (i: number) => springAt(spring, { value: 0, velocity: 0 }, 1, (seconds * i) / steps).value;
  const values = Array.from({ length: steps + 1 }, (_, i) => +(at(i) / at(steps)).toFixed(3));
  return `linear(${values.join(', ')})`;
}
