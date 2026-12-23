/**
 * Reife-Einordnung im Vergleich zur eigenen Mannschaft (SCRUM-386): „früher / ähnlich / später“. Reine Rechenfunktionen
 * ohne Angular; nichts davon wird gespeichert.
 *
 * WARUM KEINE STUDIENTABELLE (PO, 22.12.2026)
 *   Die alters­bezogenen Mittelwerte und Streuungen von Bayer & Bayley (1959) ließen sich nicht belastbar beschaffen.
 *   Für diesen Fall hat der PO den Vergleich innerhalb der Mannschaft vorgegeben. Die früheren festen Grenzen 85/95 %
 *   sind damit entfallen (sie ließen denselben, normal wachsenden Jungen mit dem Alter von „spät“ zu „früh“ wechseln).
 *
 * VERFAHREN (Methodendokument §4a, dort mit Rechenbeispielen und Grenzen)
 *   1. Verglichen wird nur mit ANDEREN Spielern: gleiches Geschlecht, dokumentierte Einwilligung, vollständige Angaben,
 *      belastbarer (nicht veralteter, nicht unsicherer) Wert, höchstens {@link COMPARISON_MAX_AGE_GAP} Jahre Altersabstand.
 *   2. Ab {@link COMPARISON_MIN_OTHERS} solchen Spielern wird aus ihren Werten berechnet, was für das Alter des Spielers
 *      in der Mannschaft üblich ist: Die Zunahme je Lebensjahr ist der Median der Steigungen aller Spielerpaare
 *      (Theil-Sen, begrenzt auf 0 bis 5 Punkte), der übliche Wert der Median der auf sein Alter umgerechneten Werte.
 *   3. „früher“ bzw. „später“ heißt: mehr als die übliche Streuung der anderen (1,4826 · Median der Abweichungen),
 *      mindestens aber {@link COMPARISON_MIN_SPREAD_POINTS} Prozentpunkte, darüber bzw. darunter. Sonst „ähnlich“.
 *   Median statt Mittelwert: ein einzelner Ausreißer verschiebt die Grundlage kaum.
 */
import type { ConsentStatus } from '../player/player';
import type { BioBandingData } from './bio-banding';
import { type MaturitySex, decimalAge, inMaturityAgeRange, maturityInputsForCalculation, roundPercent } from './maturity';
import { assessMaturity } from './maturity-assessment';

/** Mindestens so viele ANDERE Spieler, sonst keine Einordnung (nur die Prozentzahl). */
export const COMPARISON_MIN_OTHERS = 8;
/** Nur Vergleichsspieler, deren Alter (am Messtag) höchstens so viele Jahre abweicht. */
export const COMPARISON_MAX_AGE_GAP = 2;
/** Kleinere Abweichungen liegen im Fehlerbereich der Formel (±5 cm Erwachsenengröße ≈ ±3 Punkte) und zählen nie. */
export const COMPARISON_MIN_SPREAD_POINTS = 3;
/** Zulässige Zunahme des Anteils je Lebensjahr (Prozentpunkte): er sinkt nie und steigt nie schneller als das. */
export const COMPARISON_SLOPE_RANGE: readonly [number, number] = [0, 5];
/** Zunahme, falls alle Vergleichsspieler praktisch gleich alt sind (Mitte des Bereichs). */
export const COMPARISON_SLOPE_FALLBACK = 2.5;
/** Spielerpaare mit kleinerem Altersabstand (Jahre) sagen nichts über die Zunahme. */
const SLOPE_MIN_AGE_GAP = 0.25;

export type TeamStanding = 'later' | 'similar' | 'earlier';

export const TEAM_STANDING_LABELS: Readonly<Record<TeamStanding, string>> = {
  later: 'später',
  similar: 'ähnlich',
  earlier: 'früher',
};

/** „im Vergleich zur Mannschaft früher“ */
export function teamStandingText(standing: TeamStanding): string {
  return `im Vergleich zur Mannschaft ${TEAM_STANDING_LABELS[standing]}`;
}

/** Hinweis überall dort, wo „früher / ähnlich / später“ angezeigt wird. */
export const TEAM_COMPARISON_NOTE =
  'Früher, ähnlich oder später gilt nur im Vergleich mit den anderen Spielern dieser Mannschaft (gleiches Geschlecht, Alter berücksichtigt). Das kann sich mit dem Kader und neuen Messungen ändern. Es ist kein Vergleich mit Gleichaltrigen allgemein und kein medizinischer Befund.';

/** Wert eines Spielers, wie er in den Vergleich eingeht. */
export interface ComparisonValue {
  readonly id: string;
  readonly sex: MaturitySex;
  /** Dezimalalter am Messtag. */
  readonly age: number;
  /** Anteil der erwarteten Erwachsenengröße. */
  readonly percent: number;
}

export type TeamComparison =
  | {
      readonly kind: 'compared';
      readonly standing: TeamStanding;
      /** Anzahl der Vergleichsspieler. */
      readonly others: number;
      /** In der Mannschaft für dieses Alter üblicher Anteil (nur zum Rechnen, wird nicht angezeigt). */
      readonly expectedPercent: number;
      /** Ab so vielen Prozentpunkten Abstand gilt „früher“ bzw. „später“. */
      readonly limitPoints: number;
    }
  | { readonly kind: 'too-few'; readonly others: number; readonly required: number };

/** „zu wenige Vergleichswerte: 4 von mindestens 8“ */
export function tooFewText(comparison: { readonly others: number; readonly required: number }): string {
  return `zu wenige Vergleichswerte: ${comparison.others} von mindestens ${comparison.required}`;
}

/** Einordnung eines Prozentwerts gegen den üblichen Wert (Abstand auf 0,1 Punkte gerundet, wie angezeigt). */
export function standingFor(percent: number, comparison: { readonly expectedPercent: number; readonly limitPoints: number }): TeamStanding {
  const distance = roundPercent(percent - comparison.expectedPercent);
  if (distance > roundPercent(comparison.limitPoints)) return 'earlier';
  if (distance < -roundPercent(comparison.limitPoints)) return 'later';
  return 'similar';
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/** Zunahme des Anteils je Lebensjahr (Theil-Sen), auf den zulässigen Bereich begrenzt. */
function ageSlope(values: readonly ComparisonValue[]): number {
  const slopes: number[] = [];
  for (let i = 0; i < values.length; i += 1) {
    for (let j = i + 1; j < values.length; j += 1) {
      const years = values[j].age - values[i].age;
      if (Math.abs(years) >= SLOPE_MIN_AGE_GAP) slopes.push((values[j].percent - values[i].percent) / years);
    }
  }
  if (!slopes.length) return COMPARISON_SLOPE_FALLBACK;
  const [low, high] = COMPARISON_SLOPE_RANGE;
  return Math.min(high, Math.max(low, median(slopes)));
}

/**
 * Vergleicht `subject` mit den anderen Werten aus `members`; der Spieler selbst (gleiche `id`) zählt nie zur
 * Vergleichsgrundlage.
 */
export function compareWithTeam(subject: ComparisonValue, members: readonly ComparisonValue[]): TeamComparison {
  const others = members.filter((entry) => entry.id !== subject.id && entry.sex === subject.sex && Math.abs(entry.age - subject.age) <= COMPARISON_MAX_AGE_GAP);
  if (others.length < COMPARISON_MIN_OTHERS) return { kind: 'too-few', others: others.length, required: COMPARISON_MIN_OTHERS };
  const slope = ageSlope(others);
  const atSubjectAge = others.map((entry) => entry.percent + slope * (subject.age - entry.age));
  const expectedPercent = median(atSubjectAge);
  const spread = 1.4826 * median(atSubjectAge.map((value) => Math.abs(value - expectedPercent)));
  const limitPoints = Math.max(COMPARISON_MIN_SPREAD_POINTS, spread);
  return { kind: 'compared', standing: standingFor(subject.percent, { expectedPercent, limitPoints }), others: others.length, expectedPercent, limitPoints };
}

/**
 * Darf ein Spieler als Vergleichswert dienen, und mit welchem Wert? Nur mit dokumentierter Einwilligung („erteilt“), am
 * Stichtag 12 bis 15 Jahre alt und mit belastbarem Wert nach {@link assessMaturity} (Angaben vollständig, nicht älter als
 * 90 Tage, kein Widerspruch).
 */
export function comparisonValue(
  player: { readonly id: string; readonly birthdate: string; readonly consentStatus?: ConsentStatus },
  data: BioBandingData | null | undefined,
  today: string,
): ComparisonValue | null {
  if (player.consentStatus !== 'granted' || !data || !inMaturityAgeRange(decimalAge(player.birthdate, today))) return null;
  const inputs = maturityInputsForCalculation(data.inputs, player);
  const assessment = assessMaturity(data.measurements, player.birthdate, inputs, today);
  if (assessment.status !== 'usable' || !assessment.latest || !inputs.sex) return null;
  return { id: player.id, sex: inputs.sex, age: assessment.latest.age, percent: assessment.latest.percent };
}
