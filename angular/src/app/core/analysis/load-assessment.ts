/**
 * Gemeinsame Datengrundlage der Belastungseinordnung für Trainer, Spieler und Eltern (SCRUM-554). Gerechnet wird nur in
 * `injuryRisk`; hier steht, WAS hineingeht, damit dieselben erlaubten Daten in jeder Rolle dasselbe Ergebnis haben.
 * - Befinden zählt für alle Rollen, solange die Einwilligung nicht widerrufen ist. Nach dem Widerruf zählen weder
 *   Befinden noch Einheiten außerhalb des Teams – auch nicht beim Trainer, der alte Einträge noch lesen kann.
 * - Nicht geladene Teile (`failed`) sind keine Datenlücke und keine Entwarnung: Die Anzeige nennt sie.
 */
import type { Absence } from '../records/absence';
import type { Measurement } from '../records/measurement';
import { type Player, isConsentRevoked } from '../player/player';
import type { EventRating } from '../profile/profile';
import { type ComplaintSignal, complaintSignal } from '../self-report/complaint';
import { type WellnessEntry, reportWindow } from '../self-report/self-report';
import { todayIso } from '../shared/dates';
import type { ExtraSession } from './extra-sessions';
import { type WeekAttendance, lastWeekItems, latestUnrecorded, weekAttendance } from './load-status';
import { type InjuryRisk, countedSessions, injuryRisk, sessionExposure } from './risk';

/** Angaben, die einzeln fehlen können, ohne dass die ganze Einordnung ausfällt. */
export type LoadSource = 'own' | 'wellness' | 'extra';

export type ReportedComplaint = Extract<ComplaintSignal, { state: 'reported' }>;

export interface LoadInputs {
  readonly player: Player;
  /** Termine des Spielers, wo vorhanden mit seiner eigenen Anstrengung (`selfExertion`). */
  readonly items: readonly EventRating[];
  readonly absences: readonly Absence[];
  readonly measurements: readonly Measurement[];
  readonly wellness: readonly WellnessEntry[];
  readonly extraSessions: readonly ExtraSession[];
  /** Was nicht geladen werden konnte. */
  readonly failed: readonly LoadSource[];
}

export interface LoadAssessment {
  readonly risk: InjuryRisk;
  readonly complaint: ReportedComplaint | null;
  readonly failed: readonly LoadSource[];
  /** Einwilligung widerrufen: Befinden und Einheiten außerhalb des Teams zählen nicht. */
  readonly revoked: boolean;
  /** Gesundheitsangaben sind für diese Ansicht ausgeblendet: „Fit“ wäre dann eine Behauptung. */
  readonly healthHidden: boolean;
  readonly week: WeekAttendance;
  /** Jüngster beendeter Termin ohne Anwesenheit (Ziel von „Anwesenheit nachtragen“). */
  readonly openEventId: string | null;
  /** Teilnahmen der letzten 7 Tage mit eigener Anstrengung bzw. mit Trainerwert. */
  readonly ownValues: number;
  readonly trainerValues: number;
  /** Davon mit geschätzten Minuten. */
  readonly estimated: number;
  readonly asOf: Date;
}

export function reportedComplaint(player: Player, wellness: readonly WellnessEntry[], now: Date): ReportedComplaint | null {
  if (isConsentRevoked(player)) return null;
  const signal = complaintSignal(wellness, todayIso(now));
  return signal.state === 'reported' ? signal : null;
}

export function assessLoad(inputs: LoadInputs, now: Date): LoadAssessment {
  const { player, items } = inputs;
  const revoked = isConsentRevoked(player);
  const failed = inputs.failed.filter((source) => source === 'own' || !revoked);
  const wellness = revoked || failed.includes('wellness') ? null : inputs.wellness;
  const extra = failed.includes('extra') ? null : inputs.extraSessions;
  const today = todayIso(now);
  const counted = countedSessions(items);
  // Ein Training, das heute erst noch stattfindet, ist keine fehlende Angabe.
  const over = counted.filter(({ event }) => (reportWindow(event)?.opens ?? now) <= now);
  const week = weekAttendance(over, today);
  const joined = lastWeekItems(over, today).filter(({ event, rating }) => rating && sessionExposure(event, rating));
  const own = joined.filter((item) => item.selfExertion).length;
  return {
    risk: injuryRisk(player, items, inputs.absences, inputs.measurements, now, wellness, extra),
    complaint: reportedComplaint(player, inputs.wellness, now),
    failed,
    revoked,
    healthHidden: !!player.healthHidden,
    week,
    openEventId: (latestUnrecorded(over, today) ?? latestUnrecorded(counted, today))?.event.id ?? null,
    ownValues: own,
    trainerValues: joined.length - own,
    estimated: joined.filter(({ event, rating }) => sessionExposure(event, rating!)?.source === 'estimated').length,
    asOf: now,
  };
}
