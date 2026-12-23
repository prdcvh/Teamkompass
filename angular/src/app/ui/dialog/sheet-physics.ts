/** Rechenregeln für das Ziehen am Blatt (SCRUM-316): reine Funktionen, Längen in px, Geschwindigkeit in px/s nach unten. */

export interface DragSample {
  readonly value: number;
  /** Zeitpunkt in Millisekunden. */
  readonly time: number;
}

/** Nur die letzten Bewegungen zählen; hält der Finger vor dem Loslassen still, ist der Schwung weg. */
const VELOCITY_WINDOW_MS = 100;
/** Ab diesem Tempo gilt die Richtung des Fingers als Absicht, darunter als Zittern. */
const DIRECTION_SPEED = 80;

/** Strecke, die der Schwung noch zurücklegen würde (Abklingen wie beim Scrollen). */
export function projectMomentum(velocity: number, deceleration = 0.998): number {
  return ((velocity / 1000) * deceleration) / (1 - deceleration);
}

/** Schließen oder zurückfedern: Entscheidend ist, wo der Schwung das Blatt hintragen würde, nicht wo es gerade steht. */
export function shouldClose({ offset, velocity, height }: { offset: number; velocity: number; height: number }): boolean {
  if (velocity < -DIRECTION_SPEED) return false;
  return offset + projectMomentum(velocity) > height / 2;
}

/** Gummiband: Je weiter über den Anschlag gezogen wird, desto weniger gibt das Blatt nach (nie mehr als `dimension`). */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/** Fingerweg → Stelle des Blatts: nach unten 1:1, nach oben über den Anschlag mit Gummiband. */
export function sheetOffset(finger: number, height: number): number {
  return finger >= 0 ? finger : rubberband(finger, height);
}

/** Umkehrung von `sheetOffset`: So springt das Blatt nicht, wenn man es mitten im Überschwingen greift. */
export function fingerOffset(offset: number, height: number, constant = 0.55): number {
  if (offset >= 0 || height <= 0) return offset;
  const distance = Math.min(-offset, height * 0.95);
  return -(distance * height) / (constant * (height - distance));
}

/** Geschwindigkeit beim Loslassen aus den letzten Bewegungen. */
export function releaseVelocity(samples: readonly DragSample[], now: number): number {
  const recent = samples.filter((sample) => now - sample.time <= VELOCITY_WINDOW_MS);
  const [first, last] = [recent[0], recent.at(-1)];
  if (!first || !last || last.time <= first.time) return 0;
  return ((last.value - first.value) / (last.time - first.time)) * 1000;
}
