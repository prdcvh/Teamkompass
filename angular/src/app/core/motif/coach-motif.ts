import type { EventType } from '../events/event';

/**
 * Bildpool für sportliche Termin- und Kaderkarten (SCRUM-486, Quelle und Zuordnung: docs/bildpool.md). Reine Daten und
 * Regeln ohne Netz-Dienste; alle Bilder liegen in der App selbst (`angular/public/assets/coach/`). Welches Bild eine
 * Karte bekommt, wählt `CoachMotifService` zufällig aus dem Pool ihres Anlasses. Ist der Pool leer (`neutral`), bleibt
 * die Fläche neutral dunkel.
 *
 * Neues Motiv: Dateien ablegen und unten mit `coachImage('<name>', <Blickpunkt>)` in den Pool des Anlasses eintragen.
 */
export type CoachMotifKind = 'training' | 'matchday' | 'break' | 'squad' | 'neutral';

export interface CoachImage {
  /** `srcset` je Format, für Handy und größere Bildschirme. */
  readonly avif: string;
  readonly webp: string;
  /** Für Browser ohne `<source>`-Unterstützung. */
  readonly fallback: string;
  /** Breite Karten am Rechner zeigen nur einen Streifen: Höhe des Motivs darin (`object-position`, senkrecht). */
  readonly focus: string;
}

export interface CoachMotif {
  readonly kind: CoachMotifKind;
  readonly image: CoachImage | null;
}

const coachImage = (name: string, focus: number): CoachImage => ({
  avif: `assets/coach/${name}-720.avif 720w, assets/coach/${name}-1200.avif 1200w`,
  webp: `assets/coach/${name}-720.webp 720w, assets/coach/${name}-1200.webp 1200w`,
  fallback: `assets/coach/${name}-720.webp`,
  focus: `${focus}%`,
});

/** Platz, Ball und Hütchen. Das erste Bild stammt aus dem Figma-Entwurf. */
const TRAINING = [coachImage('training-pitch', 75), coachImage('training-cones', 80), coachImage('training-balls', 75)];
/** Spieltag unter Flutlicht: Tor, Anstoßpunkt, Eckfahne. */
const MATCHDAY = [coachImage('matchday-goal', 55), coachImage('matchday-centre', 45), coachImage('matchday-corner', 40)];
/** Ruhe: leere Kabine, leerer Winterplatz. */
const BREAK = [coachImage('break-locker', 80), coachImage('break-winter', 45)];

export const COACH_IMAGES: Readonly<Record<CoachMotifKind, readonly CoachImage[]>> = {
  training: TRAINING,
  squad: TRAINING,
  matchday: MATCHDAY,
  break: BREAK,
  neutral: [],
};

export const NEUTRAL_MOTIF: CoachMotif = { kind: 'neutral', image: null };

/** Was die Karte gerade zeigt. Ohne Angabe: neutral. */
export interface CoachMotifState {
  /** Karte im Kader. */
  readonly squad?: boolean;
  /** Art des gezeigten Termins; `null` = die Karte zeigt keinen Termin. */
  readonly eventType?: EventType | null;
  /** Es läuft eine Pause. */
  readonly paused?: boolean;
}

/** Ein gezeigter Termin geht vor: Sein Motiv passt zum Text der Karte, auch wenn er in eine Pause fällt. */
export function coachMotifKind({ squad, eventType, paused }: CoachMotifState): CoachMotifKind {
  if (squad) return 'squad';
  if (eventType === 'Training') return 'training';
  if (eventType === 'Spiel') return 'matchday';
  return paused ? 'break' : 'neutral';
}

/** Zufälliges Bild aus dem Pool, aber nicht noch einmal `previous`, solange es eine andere Wahl gibt. */
export function pickCoachImage(pool: readonly CoachImage[], random: () => number, previous?: CoachImage): CoachImage | null {
  const choices = pool.length > 1 ? pool.filter((image) => image !== previous) : pool;
  return choices[Math.min(Math.floor(random() * choices.length), choices.length - 1)] ?? null;
}
