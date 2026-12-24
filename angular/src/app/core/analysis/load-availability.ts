/**
 * Verfügbarkeit in Belastungskarte, Belastungsbericht und Spielerbericht (SCRUM-540). Getrennt von der Belastungsstufe.
 */
import type { Player } from '../player/player';
import type { Absence } from '../records/absence';
import { type EffectiveStatus, effectiveStatus } from '../records/availability';

export type AvailabilityKey = 'fit' | 'angeschlagen' | 'verletzt' | 'pause' | 'gesperrt' | 'abwesend';

export interface LoadAvailability {
  readonly key: AvailabilityKey;
  readonly label: string;
  readonly action: string;
}

const INJURED_ACTION = 'Nicht einsetzen – ärztliche/physiotherapeutische Abklärung empfohlen.';

/** Je Anzeige-Status des Kaders ({@link effectiveStatus}); nur der Zustand, nie Grund oder Titel einer Abwesenheit. */
const AVAILABILITY: Readonly<Record<EffectiveStatus, LoadAvailability>> = {
  Fit: { key: 'fit', label: 'Fit', action: '' },
  Angeschlagen: { key: 'angeschlagen', label: 'Angeschlagen', action: 'Einsatz nur nach Rücksprache, Belastung dosieren.' },
  Verletzt: { key: 'verletzt', label: 'Verletzt', action: INJURED_ACTION },
  Pause: { key: 'pause', label: 'Pause', action: 'Pausiert zurzeit – nicht einplanen.' },
  Gesperrt: { key: 'gesperrt', label: 'Gesperrt', action: 'Sperre eingetragen – heute nicht einplanen.' },
  Abwesend: { key: 'abwesend', label: 'Abwesend', action: 'Abwesenheit eingetragen – heute nicht einplanen.' },
};

/**
 * Verfügbarkeit an einem Tag, derselbe Zustand wie im Kader. Überlagert eine Sperre oder Abwesenheit den Status
 * „Verletzt“, bleibt der Verletzungshinweis stehen.
 */
export function loadAvailability(player: Player, absences: readonly Absence[], date: string): LoadAvailability {
  const status = effectiveStatus(player, absences, date);
  const availability = AVAILABILITY[status];
  if (player.status !== 'Verletzt' || status === 'Verletzt') return availability;
  return { ...availability, action: `Außerdem als verletzt gemeldet. ${INJURED_ACTION}` };
}
