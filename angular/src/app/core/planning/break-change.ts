/**
 * Pause anlegen, ändern, verlängern, kürzen oder löschen (SCRUM-148, SCRUM-474): was mit den Trainings passiert.
 * Neu oder verlängert: ALLE Trainings an den neu dazugekommenen Pausentagen werden gelöscht – aus einer Serie oder einzeln
 * angelegt, von Hand geändert, schon bewertet oder vergangen (Entscheidung des PO vom 22.12.2026). Spiele und andere
 * Eventarten bleiben. Gekürzt oder gelöscht: künftige Serien-Trainings entstehen wieder, außer die von Hand gelöschten.
 */
import type { TeamEvent } from '../events/event';
import type { RawDoc } from '../firebase/types';
import { formatDate } from '../shared/dates';
import { type DateRange, type PlanningBreak, breakRange, isInBreak, rangeWithout } from './breaks';
import type { TrainingSeries } from './planning';
import { type SkippedDates, parseSeriesEventId, planSeriesChange } from './series-events';

/** Neue Trainings einer Serie, die durch die Änderung der Pause (wieder) entstehen. */
export interface BreakCreate {
  readonly series: TrainingSeries;
  readonly dates: readonly string[];
}

/** Ein Training, das mit dem Speichern der Pause gelöscht wird. */
export interface BreakRemoval {
  readonly id: string;
  readonly date: string;
  /**
   * Das Serien-Training wurde von einem Tag außerhalb der Pause hierher verlegt: Es braucht den Merker „von Hand gelöscht“,
   * sonst legte die Serie es an seinem ursprünglichen Tag neu an.
   */
  readonly rememberSkipped: boolean;
}

/** Folgen des Speicherns, frisch geprüft. Gelöscht wird nur, was hier steht (und dem Trainer so gezeigt wurde). */
export interface BreakImpact {
  /** Für welche Änderung geprüft wurde (Pause und Zeitraum). */
  readonly key: string;
  readonly removals: readonly BreakRemoval[];
  /** IDs der Trainings, zu denen es schon Bewertungen, Anwesenheit oder Notizen gibt. */
  readonly rated: ReadonlySet<string>;
  readonly create: readonly BreakCreate[];
}

/** Zeiträume, die von der Änderung betroffen sind: der alte und der neue Zeitraum der Pause (je nach Fall nur einer). */
export function breakScope(before: PlanningBreak | null, after: PlanningBreak | null): DateRange[] {
  return [before, after].filter((entry): entry is PlanningBreak => entry !== null).map(breakRange);
}

/**
 * Zeiträume, in denen Trainings gelöscht werden: die neu dazugekommenen Tage und, was von einem abgebrochenen Löschen noch
 * offen ist (`cleanup`, soweit es noch in der Pause liegt). Wird nur der Name geändert, ist die Liste leer.
 */
export function removalRanges(before: PlanningBreak | null, after: PlanningBreak): DateRange[] {
  const range = breakRange(after);
  if (before === null) return [range];
  const open = (before.cleanup ?? [])
    .map(({ from, to }) => ({ from: from > range.from ? from : range.from, to: to < range.to ? to : range.to }))
    .filter((part) => part.from <= part.to);
  return [...rangeWithout(range, breakRange(before)), ...open];
}

/** Die Trainings unter den gelesenen Events (nur Typ „Training“; ganz alte Dokumente ohne Typ zeigt die App als Training). */
export function planRemovals(docs: readonly RawDoc[], breaksAfter: readonly PlanningBreak[]): BreakRemoval[] {
  const removals = new Map<string, BreakRemoval>();
  for (const { id, data } of docs) {
    if ((data['type'] ?? 'Training') !== 'Training') continue;
    const series = parseSeriesEventId(id);
    removals.set(id, { id, date: String(data['date']), rememberSkipped: series !== null && !isInBreak(series.date, breaksAfter) });
  }
  return [...removals.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/**
 * Serien-Trainings, die (wieder) entstehen. `breaks` ist die Liste der Pausen nach der Änderung (die geänderte Pause ist
 * darin ersetzt oder fehlt); andere, überlappende Pausen halten ihre Tage weiter frei.
 */
export function planCreates(
  series: readonly TrainingSeries[],
  today: string,
  events: readonly TeamEvent[],
  skipped: SkippedDates,
  breaks: readonly PlanningBreak[],
  scope: readonly DateRange[],
): BreakCreate[] {
  return series
    .map((entry) => ({ series: entry, dates: planSeriesChange(entry.id, entry, today, events, new Set(), skipped, breaks, scope).create }))
    .filter((entry) => entry.dates.length > 0);
}

/**
 * Muss der Trainer (noch einmal) ausdrücklich zustimmen? Ja bei bewerteten Trainings, die er nicht schon bestätigt hat, und
 * immer, wenn etwas gelöscht würde, das vorher nicht angezeigt war (z. B. inzwischen dazugekommen).
 */
export function needsConfirmation(fresh: BreakImpact, shown: BreakImpact | null, confirmed: boolean): boolean {
  const known = new Set(shown?.removals.map((entry) => entry.id));
  return fresh.removals.some((entry) => !known.has(entry.id)) || [...fresh.rated].some((id) => !confirmed || !shown?.rated.has(id));
}

/** Anzahl der Trainings, die neu entstehen. */
export function createdCount(create: readonly BreakCreate[]): number {
  return create.reduce((sum, entry) => sum + entry.dates.length, 0);
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function removalText(impact: Pick<BreakImpact, 'removals' | 'rated'>): string {
  const total = impact.removals.length;
  const rated = impact.rated.size;
  const detail = rated === 0 ? 'nichts davon ist bewertet' : `${total === 1 ? 'mit' : `${rated} davon mit`} Bewertungen, Anwesenheit oder Notizen`;
  return `${count(total, 'Training wird', 'Trainings werden')} gelöscht (${detail})`;
}

/** Text der Vorschau, z. B. „In der Pause „Winterpause“: 4 Trainings werden gelöscht (2 davon mit Bewertungen, Anwesenheit oder Notizen).“ */
export function breakChangeText(lead: string, impact: Pick<BreakImpact, 'removals' | 'rated' | 'create'>): string {
  const parts: string[] = [];
  if (impact.removals.length > 0) parts.push(removalText(impact));
  const created = createdCount(impact.create);
  if (created > 0) parts.push(`${count(created, 'Training entsteht', 'Trainings entstehen')} wieder`);
  return parts.length === 0 ? `${lead}: Es sind keine Trainings betroffen.` : `${lead}: ${parts.join('; ')}.`;
}

/** Zeitraum der betroffenen Trainings für die Rückfrage, z. B. „22.12.2026 bis 05.01.2027“. */
export function removalPeriodText(impact: Pick<BreakImpact, 'removals'>): string {
  const first = impact.removals[0]?.date ?? '';
  const last = impact.removals.at(-1)?.date ?? '';
  return first === last ? formatDate(first) : `${formatDate(first)} bis ${formatDate(last)}`;
}

/** Ergebnis in Worten nach dem Speichern, z. B. „4 Trainings wurden gelöscht.“ */
export function breakSummary(removed: number, create: readonly BreakCreate[]): string {
  const parts: string[] = [];
  if (removed > 0) parts.push(`${count(removed, 'Training wurde', 'Trainings wurden')} gelöscht`);
  const created = createdCount(create);
  if (created > 0) parts.push(`${count(created, 'Training wurde', 'Trainings wurden')} wieder angelegt`);
  return parts.length > 0 ? `${parts.join(', ')}.` : 'Es mussten keine Trainings geändert werden.';
}
