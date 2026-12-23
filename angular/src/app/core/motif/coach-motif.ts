import type { EventType } from '../events/event';

/**
 * Bildpool für sportliche Termin- und Kaderkarten (SCRUM-486, Quelle und Zuordnung: docs/bildpool.md). Reine Auswahl
 * ohne Zufall und ohne Netz-Dienste: gleicher Anlass, gleiches Motiv. Alle Bilder liegen in der App selbst
 * (`angular/public/assets/coach/`). Fehlt für einen Anlass ein Motiv (`image: null`), bleibt die Fläche neutral dunkel.
 *
 * Neues Motiv: Dateien ablegen, ein `CoachImage` anlegen und unten in `COACH_MOTIFS` beim Anlass eintragen.
 */
export type CoachMotifKind = 'training' | 'matchday' | 'break' | 'squad' | 'neutral';

export interface CoachImage {
  /** `srcset` je Format, für Handy und größere Bildschirme. */
  readonly avif: string;
  readonly webp: string;
  /** Für Browser ohne `<source>`-Unterstützung. */
  readonly fallback: string;
}

export interface CoachMotif {
  readonly kind: CoachMotifKind;
  readonly image: CoachImage | null;
}

const coachImage = (name: string): CoachImage => ({
  avif: `assets/coach/${name}-720.avif 720w, assets/coach/${name}-1200.avif 1200w`,
  webp: `assets/coach/${name}-720.webp 720w, assets/coach/${name}-1200.webp 1200w`,
  fallback: `assets/coach/${name}-720.webp`,
});

/** Fußballplatz am Abend aus dem Figma-Entwurf (Start „Nächster Termin“ und Kader „Verfügbarkeit“). */
const PITCH = coachImage('training');

export const COACH_MOTIFS: Readonly<Record<CoachMotifKind, CoachMotif>> = {
  training: { kind: 'training', image: PITCH },
  squad: { kind: 'squad', image: PITCH },
  matchday: { kind: 'matchday', image: null },
  break: { kind: 'break', image: null },
  neutral: { kind: 'neutral', image: null },
};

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
export function coachMotif({ squad, eventType, paused }: CoachMotifState): CoachMotif {
  if (squad) return COACH_MOTIFS.squad;
  if (eventType === 'Training') return COACH_MOTIFS.training;
  if (eventType === 'Spiel') return COACH_MOTIFS.matchday;
  return paused ? COACH_MOTIFS.break : COACH_MOTIFS.neutral;
}
