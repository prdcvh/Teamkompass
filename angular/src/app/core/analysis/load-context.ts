/**
 * Ergänzende Signale und Erklärungen der Belastungseinschätzung (SCRUM-272), ausgelagert aus risk.ts:
 * - Erholung (Befinden deutlich unter dem eigenen Normalwert) und Schmerzen (Check-in) als Kombinationssignale;
 * - Datenlücken bei Befinden und Größenmessungen;
 * - Einordnung nach Alter (nur Erklärung, keine Grenzwerte).
 * Reine Funktionen ohne Angular/Firebase; Tests in risk-rules.spec.ts.
 */
import { type Measurement } from '../records/measurement';
import { analyzeGrowth } from '../records/growth-velocity';
import { complaintSignal, complaintSignalText } from '../self-report/complaint';
import { type WellnessEntry, hasWellnessAnswer } from '../self-report/self-report';
import { WELLNESS_CURRENT_DAYS, WELLNESS_MIN_ANSWERS, wellnessStatus } from '../self-report/self-report-hints';
import { addDays, formatDate } from '../shared/dates';
import type { LoadSignal } from './load-status';

/** Erholung: jüngstes Befinden so viele Punkte (Summe 4–28) unter dem eigenen Normalwert (wie die Wenn-dann-Regel). */
export const RECOVERY_DROP = 3;

const comma = (value: number) => (Math.round(value * 10) / 10).toFixed(1).replace('.', ',');

/**
 * Erholung und Schmerzen zum Tag `today` (ISO) aus dem Befinden, beide mit Rolle `combo` (zählen nur zusammen mit einem
 * anderen Hinweis), plus die Datenlücken beim Befinden. `wellness === null`: nicht einbezogen (nicht lesbar/geladen).
 */
export function recoverySignals(wellness: readonly WellnessEntry[] | null, today: string): { signals: LoadSignal[]; notes: string[] } {
  if (wellness === null) {
    return { signals: [], notes: ['Befinden und Beschwerden sind hier nicht einbezogen (nicht freigegeben oder in dieser Ansicht nicht geladen)'] };
  }
  const signals: LoadSignal[] = [];
  const notes: string[] = [];
  const entries = wellness.filter((entry) => entry.date <= today);
  const status = wellnessStatus(entries, today);
  if (status.current !== null && status.baseline !== null && status.current <= status.baseline - RECOVERY_DROP) {
    signals.push({
      key: 'recovery',
      label: `Schlechte Erholung (Befinden ${status.current} statt üblich ${comma(status.baseline)} von 28)`,
      role: 'combo',
      basis: `Eigener Normalwert aus ${status.answers} Antworten der 4 Wochen davor; zählt nur zusammen mit einem anderen Hinweis`,
    });
  }
  const complaint = complaintSignal(entries, today);
  if (complaint.state === 'reported' && complaint.complaint === 'pain') {
    signals.push({
      key: 'pain',
      label: complaintSignalText(complaint),
      role: 'combo',
      basis: 'Check-in der letzten 7 Tage; zählt nur zusammen mit einem anderen Hinweis (eigener Prüfhinweis „Beschwerden gemeldet“)',
    });
  }
  const last = entries.filter(hasWellnessAnswer).map((entry) => entry.date).sort().at(-1);
  if (!last || last < addDays(today, -27)) notes.push('Befinden: keine Angaben in den letzten 4 Wochen – Erholung nicht beurteilbar');
  else if (last < addDays(today, -(WELLNESS_CURRENT_DAYS - 1))) notes.push(`Befinden veraltet: letzte Angabe am ${formatDate(last)} – Erholung nicht beurteilbar`);
  else if (status.baseline === null) notes.push(`Befinden: noch kein eigener Normalwert (${status.answers} von ${WELLNESS_MIN_ANSWERS} Antworten der 4 Wochen davor)`);
  return { signals, notes };
}

/** Alter in Jahren am Tag `today` (beides ISO); ungültiges oder fehlendes Geburtsdatum → null. */
export function ageInYears(birthdate: string, today: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthdate)) return null;
  const days = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${birthdate}T00:00:00Z`)) / 86_400_000;
  return Number.isFinite(days) && days >= 0 ? days / 365.25 : null;
}

/** Bis zu diesem Alter (Jahre) ist eine fehlende Größenmessung eine Datenlücke (Wachstumsphase, SCRUM-272). */
export const GROWTH_RELEVANT_UNTIL_AGE = 17;

/**
 * Datenlücke beim Wachstum (SCRUM-272): keine, veraltete oder nur eine Größenmessung. Ohne Messung nur bis
 * {@link GROWTH_RELEVANT_UNTIL_AGE} Jahre (oder bei unbekanntem Alter) genannt; danach ist sie kein Mangel.
 */
export function growthDataNote(measurements: readonly Measurement[], today: string, age: number | null): string | null {
  const analysis = analyzeGrowth(measurements.filter((item) => item.date <= today), today);
  if (analysis.stage === 'none') return age === null || age < GROWTH_RELEVANT_UNTIL_AGE ? 'Wachstum nicht beurteilbar: keine Größenmessung' : null;
  if (analysis.currentRate !== null || !analysis.noHintReason) return null;
  return `Wachstum nicht beurteilbar: ${analysis.noHintReason}`;
}

/**
 * Einordnung nach Alter (SCRUM-272) – nur Erklärung, keine Alters- oder Geschlechtsgrenzwerte und kein Einfluss auf die
 * Stufe. 12–16 Jahre (etwa U13–U16): Wachstum und lokale Beschwerden; 17–21 Jahre (etwa U17–U21): zusätzlich Spiel- und Sprintminuten,
 * Mehrfachbelastung und Übergang in den Seniorenbereich.
 */
export function ageContext(age: number | null): string | null {
  if (age === null) return null;
  const years = Math.floor(age);
  if (years >= 12 && years <= 16) {
    return `${years} Jahre (etwa U13–U16): Wachstumsschübe und lokale Beschwerden (z. B. Knie, Ferse, Rücken) besonders im Blick behalten.`;
  }
  if (years >= 17 && years <= 21) {
    return `${years} Jahre (etwa U17–U21): auch Mehrfachbelastung (z. B. zweites Team, Schule oder Ausbildung), Spiel- und Sprintminuten sowie den Übergang in den Seniorenbereich beachten.`;
  }
  return null;
}
