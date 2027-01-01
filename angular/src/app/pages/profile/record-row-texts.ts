import type { Tone } from '../../ui/chip/chip';
import { type Absence, absencePeriodText, absenceTitle, isInjuryAbsence } from '../../core/records/absence';
import { type Measurement, measurementQuality, measurementText, readingsText } from '../../core/records/measurement';
import { FLAG_TEXT, QUALITY_TEXT, decimalAgeAt, decimalText, legLengthCm } from '../../core/records/measurement-protocol';
import type { DevelopmentPlan, PlanStatus } from '../../core/records/plan';
import { formatDate } from '../../core/shared/dates';
import { restoredNote } from '../../core/shared/time-text';
import type { RecordRow } from './record-rows';

/** Texte zu Förderplänen, Abwesenheiten und Messungen im Profil und die Zeilen daraus (ohne Aktionen). */

type RowContent = Omit<RecordRow, 'actions'>;

const PLAN_TONES: Readonly<Record<PlanStatus, Tone>> = { Offen: 'neutral', 'In Arbeit': 'amber', Erreicht: 'green' };

export function planRow(plan: DevelopmentPlan): RowContent {
  return {
    id: plan.id,
    title: plan.focus,
    chip: { label: plan.status, tone: PLAN_TONES[plan.status] },
    lines: [
      { text: plan.goal, kind: 'strong' },
      { text: [plan.dueDate ? `Ziel bis ${formatDate(plan.dueDate)}` : '', plan.actions || 'Keine Maßnahmen notiert.'].filter(Boolean).join(' · ') },
      ...(plan.selfReflection ? [{ lead: 'Selbstreflexion:', text: plan.selfReflection }] : []),
      ...(plan.coachReview ? [{ lead: 'Trainerreview:', text: plan.coachReview }] : []),
    ],
  };
}

export function absenceRow(absence: Absence): RowContent {
  return {
    id: absence.id,
    title: absenceTitle(absence),
    chip: isInjuryAbsence(absence) ? { label: 'Verletzung', tone: 'red' } : undefined,
    lines: [{ text: absencePeriodText(absence) }],
  };
}

/** Nur was man zum Einordnen braucht: Werte, Qualität und offene Prüfhinweise. Alles Weitere steht unter „Einzelwerte und Änderungen“. */
export function measurementRow(measurement: Measurement): RowContent {
  const flagged = measurementQuality(measurement) === 'flagged';
  return {
    id: measurement.id,
    title: formatDate(measurement.date),
    lines: [
      { text: measurementText(measurement), kind: 'strong' },
      { text: measurementMeta(measurement), kind: flagged ? 'warn' : undefined },
      ...(measurement.review ? [{ text: reviewText(measurement) }] : (measurement.flags ?? []).map((flag) => ({ text: `Prüfen: ${FLAG_TEXT[flag]}`, kind: 'strong' as const }))),
    ],
  };
}

/** „Geprüft am 27.11.2026 von Name: Begründung“. */
export function reviewText(measurement: Measurement): string {
  const review = measurement.review;
  if (!review) return '';
  const at = new Date(review.at);
  const day = Number.isNaN(at.getTime()) ? '' : formatDate(`${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`);
  return `Geprüft${day ? ` am ${day}` : ''}${review.by ? ` von ${review.by}` : ''}${restoredNote(review)}${review.reason ? `: ${review.reason}` : ''}`;
}

/** Zeile unter den Werten: Qualität, Uhrzeit, Messstation. */
export function measurementMeta(measurement: Measurement): string {
  return [QUALITY_TEXT[measurementQuality(measurement)], measurement.time ? `${measurement.time} Uhr` : '', measurement.station ?? ''].filter(Boolean).join(' · ');
}

/** Einzelmessungen, Sitzhöhe, Beinlänge und Alter am Messtag (nur Trainer/Medizin). */
export function measurementDetails(measurement: Measurement, birthdate: string): string[] {
  const lines: string[] = [];
  if (measurement.heightReadings?.length) lines.push(`Größe gemessen: ${readingsText(measurement.heightReadings)} cm`);
  if (measurement.weightReadings?.length) lines.push(`Gewicht gemessen: ${readingsText(measurement.weightReadings)} kg`);
  if (measurement.sittingHeight) {
    const raw = readingsText(measurement.sittingReadings);
    const box = measurement.sittingBoxCm ? ` (abgelesen ${raw} cm, Sitzkasten ${decimalText(measurement.sittingBoxCm)} cm abgezogen)` : raw ? ` (gemessen ${raw} cm)` : '';
    lines.push(`Sitzhöhe: ${decimalText(measurement.sittingHeight)} cm${box}`);
    const spread = measurement.flags?.some((flag) => flag === 'height-spread' || flag === 'sitting-spread');
    const leg = spread ? null : legLengthCm(measurement.height, measurement.sittingHeight);
    if (leg !== null) lines.push(`Beinlänge: ${decimalText(leg)} cm`);
  }
  const age = decimalAgeAt(birthdate, measurement.date);
  if (age !== null) lines.push(`Alter am Messtag: ${decimalText(age)} Jahre`);
  return lines;
}

/** Änderungsprotokoll: wann, warum, was vorher galt. */
export function changeText(change: NonNullable<Measurement['changes']>[number]): string {
  const at = new Date(change.at);
  const when = Number.isNaN(at.getTime())
    ? change.at
    : `${String(at.getDate()).padStart(2, '0')}.${String(at.getMonth() + 1).padStart(2, '0')}.${at.getFullYear()} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const before = measurementText({ id: '', date: '', height: change.before.height, weight: change.before.weight });
  const sitting = change.before.sittingHeight ? ` · Sitzhöhe ${decimalText(change.before.sittingHeight)} cm` : '';
  return `Geändert am ${when}: ${change.reason} (vorher ${before}${sitting})`;
}
