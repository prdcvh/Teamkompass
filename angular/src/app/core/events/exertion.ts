/**
 * Anstrengung (0–10) und Dauer eines Termins (SCRUM-137). Die Belastung eines Termins ist Minuten × Anstrengung.
 */
import type { TeamEvent } from './event';

/** Dauer, wenn nichts eingetragen ist: Training 90 Minuten, Spiel 90 Minuten Spieldauer. */
const DEFAULT_MINUTES = 90;
/** Größtmögliche Dauer eines Spiels bzw. Trainings (wie die Eingabeprüfung der Termine). */
const MAX_MATCH_MINUTES = 150;
const MAX_TRAINING_MINUTES = 300;

/**
 * Anstrengung 0–10 (sRPE, angelehnt an die Borg-CR10-Skala). Belastung eines Termins = Minuten × Anstrengung.
 * Wortanker (SCRUM-270) an jedem geraden Wert, in Alltagssprache; die ungeraden Werte liegen ausdrücklich dazwischen.
 * Gespeichert wird immer nur die Zahl 0–10 – die Worte sind reine Anzeige, ihr Wechsel ändert keine Werte.
 */
const EXERTION_WORDS = [
  'Ruhe',
  'sehr leicht',
  'leicht',
  'leicht bis mäßig',
  'mäßig',
  'mäßig bis anstrengend',
  'anstrengend',
  'anstrengend bis sehr anstrengend',
  'sehr anstrengend',
  'fast maximal',
  'maximal',
] as const;

/** Kurze Erklärung der Wortanker in Alltagssprache (Erklärhilfe ohne zusätzliches Dokument). */
const EXERTION_HINTS: Readonly<Record<number, string>> = {
  0: 'gar keine Anstrengung',
  2: 'locker, Reden geht ohne Mühe',
  4: 'spürbar, aber gut machbar',
  6: 'fordernd, man atmet deutlich schneller',
  8: 'sehr fordernd, Reden fällt schwer',
  10: 'mehr geht nicht',
};

/** Ein antippbarer Wert einer Skala (Anstrengung 0–10 oder Befinden 1–7). */
export interface ScaleOption {
  readonly value: number;
  /** „6 · anstrengend“ – Zahl und Wort, auch der Name für Screenreader. */
  readonly label: string;
  readonly word: string;
  /** Wortanker, der auf der Skala sichtbar beschriftet wird. */
  readonly anchor: boolean;
  /** Kurze Erklärung zum Wert (nur bei Wortankern). */
  readonly hint?: string;
}

export const EXERTIONS: readonly ScaleOption[] = EXERTION_WORDS.map((word, value) => ({
  value,
  label: `${value} · ${word}`,
  word,
  anchor: value % 2 === 0,
  hint: EXERTION_HINTS[value],
}));

/** Die Wortanker als eine Zeile, gleich in Eingabe, Berichten und Erklärungen: „0 Ruhe · 2 leicht · … · 10 maximal“. */
export const EXERTION_ANCHOR_TEXT = EXERTIONS.filter((entry) => entry.anchor)
  .map((entry) => `${entry.value} ${entry.word}`)
  .join(' · ');
export const DEFAULT_EXERTION = 5;
/** Dauer eines Trainings, wenn nichts eingetragen ist (SCRUM-137). */
export const DEFAULT_TRAINING_DURATION = DEFAULT_MINUTES;

/** Bisherige Termine kennen nur die Intensität 1/2/3; sie wird als 3/5/7 gelesen (keine Migration nötig). */
const LEGACY_INTENSITY_EXERTION: Readonly<Record<number, number>> = { 1: 3, 2: 5, 3: 7 };

export function exertionFromLegacyIntensity(intensity: unknown): number {
  return LEGACY_INTENSITY_EXERTION[Number(intensity)] ?? DEFAULT_EXERTION;
}

/** Das alte Feld `intensity` (1–3) wird beim Speichern passend mitgeführt, damit ältere Stände lesbar bleiben. */
export function legacyIntensityForExertion(exertion: number): number {
  return exertion <= 4 ? 1 : exertion <= 6 ? 2 : 3;
}

export function exertionLabel(exertion: number): string {
  return EXERTIONS[Math.min(10, Math.max(0, Math.round(exertion)))].label;
}

/** Geplante Dauer in Minuten: Spiele nutzen die Spieldauer, Trainings die eingetragene Dauer (Standard 90). */
export function plannedMinutes(event: Pick<TeamEvent, 'type' | 'matchDuration' | 'durationMinutes'>): number {
  if (event.type === 'Spiel') return event.matchDuration && event.matchDuration > 0 ? event.matchDuration : DEFAULT_MINUTES;
  return event.durationMinutes && event.durationMinutes > 0 ? event.durationMinutes : DEFAULT_TRAINING_DURATION;
}

/** Eingetragene Dauer des Termins oder null, wenn keine eingetragen ist (Spiel: Spieldauer, Training: Trainingsdauer). */
export function recordedDuration(event: Pick<TeamEvent, 'type' | 'matchDuration' | 'durationMinutes'>): number | null {
  const value = event.type === 'Spiel' ? event.matchDuration : event.durationMinutes;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Obergrenze für die eingetragenen Minuten eines Spielers (SCRUM-271): die Dauer des Termins, ohne eingetragene Dauer die
 * größtmögliche (Spiel 150, Training 300 Minuten).
 */
export function minutesCap(event: Pick<TeamEvent, 'type' | 'matchDuration' | 'durationMinutes'>): number {
  return recordedDuration(event) ?? (event.type === 'Spiel' ? MAX_MATCH_MINUTES : MAX_TRAINING_MINUTES);
}
