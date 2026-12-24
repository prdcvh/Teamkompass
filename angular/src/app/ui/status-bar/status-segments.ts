import type { Tone } from '../chip/chip';

/** Eine Statusgruppe, z. B. „18 zugesagt“. `null`/`undefined`: Die Zahl ist (noch) nicht bekannt – das ist nicht 0. */
export interface StatusGroup {
  readonly label: string;
  readonly value: number | null | undefined;
  readonly tone?: Tone;
}

export interface StatusSegment {
  readonly label: string;
  readonly tone: Tone;
  readonly value: number;
  /** Anteil am ganzen Balken in Prozent, nicht gerundet. */
  readonly share: number;
}

export interface StatusLegendEntry {
  readonly label: string;
  readonly tone: Tone;
  /** `null` = keine Angabe. */
  readonly value: number | null;
}

export interface StatusSegments {
  readonly segments: readonly StatusSegment[];
  readonly legend: readonly StatusLegendEntry[];
}

/** Beschriftung für alle, die in keiner Gruppe stecken. */
export const UNASSIGNED = 'ohne Angabe';

/**
 * Rechnet Statusgruppen in Balkenteile um (SCRUM-487). Der Balken zeigt nur, was bekannt ist:
 * - 0 bekommt kein Balkenteil, steht aber mit „0“ in der Legende.
 * - Fehlende und unmögliche Zahlen (negativ, NaN) zählen nicht mit und stehen als „keine Angabe“ in der Legende,
 *   ohne Statusfarbe.
 * - Ist `total` größer als die Summe, wird der Rest als eigener Teil „ohne Angabe“ gezeigt statt auf die Gruppen verteilt.
 *   Ist `total` kleiner als die Summe, gilt die Summe: Die Teile laufen nie über den Balken hinaus.
 */
export function statusSegments(groups: readonly StatusGroup[], total?: number | null): StatusSegments {
  const legend: StatusLegendEntry[] = groups.map(({ label, value, tone }) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? { label, tone: tone ?? 'neutral', value } : { label, tone: 'neutral', value: null },
  );
  const sum = legend.reduce((all, { value }) => all + (value ?? 0), 0);
  const rest = typeof total === 'number' && Number.isFinite(total) ? total - sum : 0;
  if (rest > 0) legend.push({ label: UNASSIGNED, tone: 'neutral', value: rest });
  const base = sum + Math.max(rest, 0);
  const segments = legend.flatMap(({ label, tone, value }) => (value ? [{ label, tone, value, share: (value / base) * 100 }] : []));
  return { segments, legend };
}
