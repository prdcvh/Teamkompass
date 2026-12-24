import { projectMomentum, rubberband } from '../dialog/sheet-physics';

/** Rechenregeln der Wischgeste einer Zeile (SCRUM-325): reine Funktionen, Längen in px, Geschwindigkeit in px/s. */

/** Ab diesem Weg steht fest, ob der Finger wischt oder die Liste scrollt; bis dahin bewegt sich nichts. */
export const DECIDE_PX = 10;
/** So nah am linken Bildschirmrand beginnt die Zurück-Geste des Geräts. */
export const EDGE_PX = 24;
/** Ab diesem Tempo gilt die Richtung des Fingers als Absicht, darunter als Zittern. */
const DIRECTION_SPEED = 80;

export type SwipeIntent = 'wait' | 'swipe' | 'ignore';

/** Was die Bewegung bedeutet: noch offen, wischen oder nichts für die Zeile (senkrecht, oder nach rechts, obwohl sie zu ist). */
export function swipeIntent(dx: number, dy: number, open: boolean): SwipeIntent {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < DECIDE_PX) return 'wait';
  if (Math.abs(dx) <= Math.abs(dy)) return 'ignore';
  return dx > 0 && !open ? 'ignore' : 'swipe';
}

/** Fingerweg nach links → freigelegte Breite: 1:1 bis zur Breite der Aktionen, darüber mit Gummiband, nie nach rechts hinaus. */
export function swipeShift(pulled: number, width: number): number {
  if (pulled <= 0) return 0;
  return pulled <= width ? pulled : width + rubberband(pulled - width, width);
}

/** Einrasten oder zurückfedern: Entscheidend ist, wo der Schwung die Zeile hintragen würde (`velocity` > 0 = nach links). */
export function swipeOpens({ shift, velocity, width }: { shift: number; velocity: number; width: number }): boolean {
  if (width <= 0 || velocity < -DIRECTION_SPEED) return false;
  return shift + projectMomentum(velocity) > width / 2;
}
