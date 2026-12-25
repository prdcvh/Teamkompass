/**
 * Die eine sichtbare Einordnung der Belastung für Trainer, Spieler und Eltern (SCRUM-554): Stufe, wichtigster Grund,
 * nächster Schritt, dazu Warnung oder Datenlücke. Rechnet nichts: Stufe und Signale kommen aus `injuryRisk`, die
 * Auswahl ist für alle Rollen dieselbe, nur die Ansprache wechselt.
 *
 * Die gezeigte Stufe weicht nur in zwei Fällen vom Rechenergebnis ab, nie an Schwellen oder gespeicherten Werten:
 * 1. Gemeldete Beschwerden oder schlechte Erholung stehen nie unter „Weiter wie geplant“ oder „Noch nicht beurteilbar“,
 *    sondern mindestens unter „Genauer hinschauen“.
 * 2. „Weiter wie geplant“ gibt es nicht, solange ein Teil der Angaben nicht geladen werden konnte oder eine Belastung von
 *    0 nur daran liegt, dass in den letzten 7 Tagen die Anwesenheit fehlt. Dann heißt es „Noch nicht beurteilbar“.
 */
import { complaintSignalText } from '../self-report/complaint';
import { formatDate } from '../shared/dates';
import type { LoadAssessment, LoadSource } from './load-assessment';
import { NOTHING_NOTICED, PLAIN_SIGNALS, rankedSignals } from './load-explanation';
import {
  COMPLAINT_STEP,
  type LoadAudience,
  MEMBER_CONTINUE,
  MEMBER_NOTHING,
  NOT_FIT_STEP,
  memberSignalStep,
  memberSignalText,
} from './load-member-texts';
import { LOAD_STATUS, type LoadCoverageIssueKey, type LoadSignal, type LoadSignalKey, type LoadStatusKey } from './load-status';

export type LoadGapKey = LoadCoverageIssueKey | 'failed' | 'week';
export interface LoadGap {
  readonly key: LoadGapKey;
  readonly text: string;
  readonly step: string;
}
export interface LoadReason {
  readonly key: LoadSignalKey | 'complaint' | 'no-load' | 'nothing' | LoadGapKey;
  readonly text: string;
  readonly step: string;
}

export interface LoadGuidance {
  readonly status: LoadStatusKey;
  readonly level: string;
  /** Wichtigster Grund mit dem nächsten Schritt. */
  readonly reason: LoadReason;
  /** Zweitwichtigste Warnung, damit sie nicht hinter der ersten verschwindet. */
  readonly also: LoadReason | null;
  /** Datenlücke neben einer Warnung bzw. zweite Lücke neben einem Ladefehler. */
  readonly gap: LoadGap | null;
  /** Was wegen des Widerrufs nicht mitzählt; leer, wenn alles zählt. */
  readonly limit: string;
  /** Alle Gründe und Lücken nach Wichtigkeit mit Schritt, soweit er nicht schon vorn steht – für die Details. */
  readonly more: readonly LoadReason[];
  /** Fehlende Anwesenheit ist (auch) der Grund: Nachtragen hilft. */
  readonly attendanceMissing: boolean;
}

const SOURCE_NAMES: Readonly<Record<LoadSource, string>> = { own: 'eigene Anstrengung', wellness: 'Befinden', extra: 'Einheiten außerhalb des Teams' };
const GAP_ORDER: readonly LoadCoverageIssueKey[] = ['none', 'gaps', 'stale', 'history'];
/** Verwaltungshinweise ohne Aussage zur Belastung: nur in den Details. */
const NOTES: ReadonlySet<LoadSignalKey> = new Set(['measurement-check', 'duplicate-entry']);

const WEAK_REASONS: ReadonlySet<LoadReason['key']> = new Set<LoadReason['key']>(['hard-sessions', 'recovery', 'growth']);

const say = (audience: LoadAudience, trainer: string, player: string, parent: string) => ({ trainer, player, parent })[audience];
const terms = (count: number) => (count === 1 ? '1 Termin' : `${count} Terminen`);

/** Datenlücken nach Wichtigkeit: nicht geladen, letzte Woche offen, dann die Lücken der Datendeckung. */
export function loadGaps(assessment: LoadAssessment, audience: LoadAudience): LoadGap[] {
  const { risk, failed, week } = assessment;
  const { coverage } = risk;
  const ask = say(audience, 'Fehlende Anwesenheit nachtragen.', 'Bitte dein Trainerteam, die Teilnahme nachzutragen.', 'Bittet das Trainerteam, die Teilnahme nachzutragen.');
  const carryOn = say(
    audience,
    'Weiter Anwesenheit und Rückmeldungen erfassen.',
    'Gib nach jeder Einheit an, wie anstrengend sie für dich war.',
    'Gebt nach jeder Einheit an, wie anstrengend sie für dein Kind war.',
  );
  const texts: Record<LoadCoverageIssueKey, () => LoadGap> = {
    none: () =>
      coverage.unrecorded
        ? { key: 'none', step: ask, text: say(audience, `${issue('none')}.`, 'Es ist noch nicht eingetragen, ob du bei den letzten Terminen dabei warst.', 'Es ist noch nicht eingetragen, ob dein Kind bei den letzten Terminen dabei war.') }
        : { key: 'none', step: carryOn, text: say(audience, `${issue('none')}.`, 'In den letzten 4 Wochen gab es keinen Termin für dich.', 'In den letzten 4 Wochen gab es keinen Termin für dein Kind.') },
    gaps: () => ({
      key: 'gaps',
      step: ask,
      text: say(
        audience,
        `${issue('gaps')}.`,
        `Bei ${coverage.unrecorded} von ${coverage.unrecorded + coverage.observed} Terminen fehlt noch, ob du dabei warst.`,
        `Bei ${coverage.unrecorded} von ${coverage.unrecorded + coverage.observed} Terminen fehlt noch, ob dein Kind dabei war.`,
      ),
    }),
    stale: () => {
      const date = coverage.lastObserved ? formatDate(coverage.lastObserved) : '';
      return {
        key: 'stale',
        step: coverage.unrecorded ? ask : carryOn,
        text: say(audience, `${issue('stale')}.`, `Die letzte Angabe zu deiner Teilnahme ist vom ${date}. Das ist zu lange her.`, `Die letzte Angabe zur Teilnahme ist vom ${date}. Das ist zu lange her.`),
      };
    },
    history: () => ({
      key: 'history',
      step: coverage.unrecorded ? ask : carryOn,
      text: say(audience, `${issue('history')}.`, 'Es gibt noch zu wenige Wochen, mit denen wir vergleichen können.', 'Es gibt noch zu wenige Wochen, mit denen wir vergleichen können.'),
    }),
  };
  const issue = (key: LoadCoverageIssueKey) => coverage.issues.find((entry) => entry.key === key)?.text ?? '';
  const gaps: LoadGap[] = [];
  if (failed.length) {
    gaps.push({
      key: 'failed',
      text: `Nicht geladen: ${failed.map((source) => SOURCE_NAMES[source]).join(', ')}. Das ist keine Entwarnung.`,
      step: say(audience, 'Noch einmal laden.', 'Lade die Angaben noch einmal.', 'Ladet die Angaben noch einmal.'),
    });
  }
  if (weekUnknown(assessment) && !coverage.issues.some((entry) => entry.key === 'none')) {
    gaps.push({
      key: 'week',
      step: ask,
      text: say(
        audience,
        `In den letzten 7 Tagen fehlt bei ${terms(week.unrecorded)} die Anwesenheit.`,
        `In den letzten 7 Tagen fehlt bei ${terms(week.unrecorded)} noch, ob du dabei warst.`,
        `In den letzten 7 Tagen fehlt bei ${terms(week.unrecorded)} noch, ob dein Kind dabei war.`,
      ),
    });
  }
  const issues = [...coverage.issues].sort((a, b) => GAP_ORDER.indexOf(a.key) - GAP_ORDER.indexOf(b.key));
  return [...gaps, ...issues.map((entry) => texts[entry.key]())];
}

/** Belastung 0, aber es fehlt die Anwesenheit: Die 0 ist dann keine Aussage. */
const weekUnknown = ({ risk, week }: LoadAssessment) => risk.load === 0 && week.unrecorded > 0;

/** Belastung 0 ohne offene Angabe: nicht dabei gewesen oder kein Termin. Weder „fit“ noch „Daten fehlen“. */
function noLoadText({ week }: LoadAssessment, audience: LoadAudience): string {
  const why = week.sessions
    ? say(audience, 'Bei den Teilnahmen sind 0 Minuten oder 0 Anstrengung eingetragen.', 'Für deine Teilnahmen sind 0 Minuten oder 0 Anstrengung eingetragen.', 'Für die Teilnahmen sind 0 Minuten oder 0 Anstrengung eingetragen.')
    : week.recorded
      ? say(audience, 'Der Spieler war bei keinem Termin dabei.', 'Du warst bei keinem Termin dabei.', 'Dein Kind war bei keinem Termin dabei.')
      : 'Es gab keinen Termin.';
  return `Keine Belastung erfasst in den letzten 7 Tagen: ${why}`;
}

/** Einordnung für eine Rolle (siehe Kopfkommentar). */
export function loadGuidance(assessment: LoadAssessment, audience: LoadAudience): LoadGuidance {
  const { risk, complaint } = assessment;
  const gaps = loadGaps(assessment, audience);
  const signals = rankedSignals(risk);
  const warnings = signals.filter((signal) => signal.role !== 'info' && !(complaint && signal.key === 'pain'));
  const status = shownStatus(assessment, gaps);

  const reasonOf = (signal: LoadSignal): LoadReason => ({
    key: signal.key,
    text: audience === 'trainer' ? PLAIN_SIGNALS[signal.key].text(signal) : memberSignalText(signal, audience),
    step: audience === 'trainer' ? PLAIN_SIGNALS[signal.key].check : memberSignalStep(signal.key, audience, status),
  });
  const found: LoadReason[] = [
    ...(complaint ? [{ key: 'complaint' as const, text: `${complaintSignalText(complaint)}.`, step: COMPLAINT_STEP[audience] }] : []),
    ...warnings.map(reasonOf),
  ];
  // Auch der Wiedereinstieg behauptet einen Vergleich; bei Lücken entsteht er oft nur aus fehlender Anwesenheit.
  const infos = signals.filter((signal) => signal.role === 'info' && !NOTES.has(signal.key) && (signal.key !== 'reentry' || risk.coverage.sufficient)).map(reasonOf);
  const notes = signals.filter((signal) => NOTES.has(signal.key)).map(reasonOf);

  const plan = continueStep(assessment, audience);
  const calm: LoadReason[] = [
    ...(risk.load === 0 && !weekUnknown(assessment) && risk.coverage.observed > 0 ? [{ key: 'no-load' as const, text: noLoadText(assessment, audience), step: plan }] : []),
    ...infos,
  ];
  if (!calm.length) calm.push({ key: 'nothing', text: audience === 'trainer' ? NOTHING_NOTICED : MEMBER_NOTHING[audience], step: plan });

  const warned = found.length > 0;
  const missing = status === 'insufficient';
  const ordered: LoadReason[] = warned ? found : missing ? [...gaps] : calm;
  const top = ordered[0];
  const second = warned ? (found[1] ?? null) : null;
  const gap = warned ? (gaps[0] ?? null) : missing && gaps[0]?.key === 'failed' ? (gaps[1] ?? null) : null;
  const step = stepOf(top, assessment, audience, status, plan);
  // Auch die zweite Warnung und die Lücke: Ihr Schritt steht nur in den Details. Ebenso der eigene Schritt des ersten
  // Grundes, wenn vorn die allgemeinere Handlung der Stufe steht.
  const rest = [...found, ...gaps, ...infos, ...notes].filter((entry) => entry.key !== top.key || (status === 'review' && entry.step !== step));

  return {
    status,
    level: LOAD_STATUS[status].label,
    reason: { ...top, step },
    also: second,
    gap,
    limit: limitText(assessment, audience),
    more: rest,
    attendanceMissing: gaps.some((entry) => entry.key !== 'failed'),
  };
}

function shownStatus({ risk, complaint, failed }: LoadAssessment, gaps: readonly LoadGap[]): LoadStatusKey {
  if (risk.status === 'watch' || risk.status === 'review') return risk.status;
  if (complaint || risk.signals.some((signal) => signal.role === 'combo')) return 'watch';
  return failed.length || gaps.length ? 'insufficient' : risk.status;
}

const unfit = ({ risk, healthHidden }: LoadAssessment) => !healthHidden && risk.availability.key !== 'fit';

function continueStep(assessment: LoadAssessment, audience: LoadAudience): string {
  if (assessment.healthHidden || unfit(assessment)) return NOT_FIT_STEP[audience];
  return audience === 'trainer' ? LOAD_STATUS.continue.action : MEMBER_CONTINUE[audience];
}

/** Ein Hinweis ohne eigenen Schritt nimmt die Handlung der Stufe; wer nicht fit gemeldet ist, bekommt nie „weiter nach Plan“. */
function stepOf(top: LoadReason, assessment: LoadAssessment, audience: LoadAudience, status: LoadStatusKey, plan: string): string {
  if (status === 'continue') return unfit(assessment) ? plan : top.step || plan;
  // „Belastung überprüfen“ aus mehreren schwächeren Hinweisen: die Handlung der Stufe. Lastsprung, Beschwerden und
  // Rückkehr nach Verletzung haben einen eigenen, genaueren Schritt.
  if (audience === 'trainer' && status === 'review' && WEAK_REASONS.has(top.key)) return LOAD_STATUS.review.action;
  return top.step || (audience === 'trainer' ? LOAD_STATUS[status].action : plan);
}

function limitText({ revoked }: LoadAssessment, audience: LoadAudience): string {
  if (!revoked) return '';
  return say(
    audience,
    'Einwilligung widerrufen: Befinden und Einheiten außerhalb des Teams zählen hier nicht mit.',
    'Ohne Einwilligung zählen hier nur die Termine dieses Teams. Befinden, Verletzungen, Messwerte und andere Einheiten fehlen.',
    'Ohne Einwilligung zählen hier nur die Termine dieses Teams. Befinden, Verletzungen, Messwerte und andere Einheiten fehlen.',
  );
}
