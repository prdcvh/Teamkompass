/**
 * Erklärung der Belastungseinschätzung in Alltagssprache (SCRUM-276) – für Spielerprofil, Teamübersicht, Spielerbericht
 * (PDF) und Belastungsprotokoll mit demselben Wortlaut.
 *
 * Rechnet nichts neu: Grundlage ist das Ergebnis von `injuryRisk` (Regelwerk 2.0, SCRUM-272; Stufen und „Noch nicht
 * beurteilbar“ aus SCRUM-269). Daraus wird nur ausgewählt und übersetzt:
 * - „Was ist aufgefallen?“: höchstens {@link MAX_NOTICED} Gründe ohne Zahlen und Fachbegriffe – zuerst die Signale, die die
 *   Stufe ausgelöst haben, dann weitere Hinweise, dann Infos; bei „Noch nicht beurteilbar“ zuerst die fehlenden Angaben.
 * - „Was kann ich als Trainer prüfen?“: die Prüfschritte zu diesen Gründen plus die nächste Handlung der Stufe.
 * - Vergleich mit der eigenen Historie: dieselbe Spitzenrechnung (abklingende Mittel 7/28 Tage, SCRUM-176) und ihre
 *   Ergebnisse (Belastungsspitze, gewohnte hohe Belastung, Wiedereinstieg) – kein zweites Trendmodell und keine neuen
 *   Schwellen. Reicht die eigene Historie nicht (Datendeckung aus SCRUM-269 lückenhaft), steht dort ausdrücklich, dass es
 *   noch keinen persönlichen Vergleich gibt – nie „im üblichen Bereich“.
 * - Alter nur als Kontext: Einordnung aus `ageContext` (keine Grenzwerte) plus der feste Satz {@link AGE_CONTEXT_NOTE};
 *   das Alter erzeugt keinen Grund, keine Prüfung, keine Freigabe und keine Diagnose.
 * Keine Prozentzahl, keine Wahrscheinlichkeit und kein Vergleich zwischen Spielern.
 */
import { type InjuryRisk, SPIKE_RATIO } from './risk';
import { LOAD_STATUS, type LoadSignal, type LoadSignalKey } from './load-status';

/** Wie viele Gründe die Kurzfassung höchstens nennt (die übrigen stehen in den technischen Details). */
export const MAX_NOTICED = 3;

/** Wie viele Prüfschritte die Kurzfassung höchstens nennt. */
export const MAX_CHECKS = 3;

/** Was die Erklärung aus der Belastungseinschätzung braucht (auch aus dem Belastungsprotokoll verwendbar). */
export type LoadExplanationInput = Pick<InjuryRisk, 'status' | 'action' | 'signals' | 'trigger' | 'coverage' | 'ratio' | 'ageContext'>;

/** Ergebnis des Vergleichs mit der eigenen Historie. */
export type LoadComparisonKey = 'unknown' | 'no-load' | 'higher' | 'habitual' | 'reentry' | 'slightly-higher' | 'usual';

export interface LoadComparison {
  readonly key: LoadComparisonKey;
  /** Satz für die Anzeige, z. B. „Deutlich mehr als in den Wochen davor – mehr als für diesen Spieler gewohnt.“ */
  readonly text: string;
}

export interface LoadExplanation {
  /** „Was ist aufgefallen?“ – höchstens {@link MAX_NOTICED} Gründe in Alltagssprache. */
  readonly noticed: readonly string[];
  /** Weitere Gründe, die nur in den technischen Details stehen. */
  readonly moreReasons: number;
  /** „Was kann ich als Trainer prüfen?“ – höchstens {@link MAX_CHECKS} Schritte; der erste ist die empfohlene nächste Prüfung. */
  readonly checks: readonly string[];
  /** Letzte Tage im Vergleich zur eigenen Historie. */
  readonly comparison: LoadComparison;
  /** Einordnung nach Alter (nur Kontext) oder `null`. */
  readonly ageContext: string | null;
  /** Ob ein Wachstumsschub zu den Gründen gehört (dann Verweis auf den Verlauf „Wachstum, Belastung und Befinden“). */
  readonly growth: boolean;
}

/** Überschriften – gleich in Profil, Bericht und Protokoll. */
export const NOTICED_HEADING = 'Was ist aufgefallen?';
export const CHECKS_HEADING = 'Was kann ich als Trainer prüfen?';
/** Dieselbe Überschrift für Spieler und Eltern, die ihr eigenes Profil ansehen (gleiche Prüfschritte, andere Ansprache). */
export const CHECKS_HEADING_OTHERS = 'Was der Trainer prüfen kann';
export const COMPARISON_HEADING = 'Letzte 7 Tage im Vergleich zu den eigenen Wochen davor';
export const AGE_HEADING = 'Alter als Kontext';

/** Fester Zusatz zur Alterseinordnung: Kontext, keine Diagnose, keine Freigabe; individuelle Entwicklung geht vor. */
export const AGE_CONTEXT_NOTE =
  'Nur Einordnung – keine Diagnose und keine Trainings- oder Einsatzfreigabe. Die tatsächliche körperliche Entwicklung des Spielers (Wachstum, Reife) geht vor der Altersgruppe.';

/** Satz, wenn nichts aufgefallen ist (nie eine Garantie). */
export const NOTHING_NOTICED = 'In den erfassten Daten ist nichts aufgefallen – das ist keine Garantie.';

interface PlainSignal {
  /** Grund in Alltagssprache; `strong` nur bei der starken Belastungsspitze. */
  readonly text: (signal: LoadSignal) => string;
  /** Was der Trainer dazu prüfen kann. */
  readonly check: string;
}

/** Ein Grund je Signal in Alltagssprache (ohne Verhältniszahlen, AU oder Schwellen) und der passende Prüfschritt. */
export const PLAIN_SIGNALS: Readonly<Record<LoadSignalKey, PlainSignal>> = {
  spike: {
    text: (signal) =>
      signal.role === 'strong'
        ? 'Die Belastung der letzten 7 Tage ist sehr viel höher als für diesen Spieler gewohnt.'
        : 'Die Belastung der letzten 7 Tage ist deutlich höher als für diesen Spieler gewohnt.',
    check: 'Nachfragen, wie sich die letzten Einheiten angefühlt haben, und Umfang oder Anstrengung der nächsten Einheit bewusst planen.',
  },
  'hard-sessions': {
    text: () => 'Zwei sehr anstrengende Einheiten kurz hintereinander.',
    check: 'Vor der nächsten harten Einheit auf genug Erholung achten, z. B. eine lockere Einheit dazwischen.',
  },
  recovery: {
    text: () => 'Das Befinden (Schlaf, Müdigkeit, Muskelkater, Stress) ist schlechter als bei diesem Spieler üblich.',
    check: 'Nachfragen, wie es mit Schlaf, Müdigkeit und dem Alltag (Schule, Stress) aussieht.',
  },
  pain: {
    text: (signal) => `${signal.label}.`,
    check: 'Nachfragen, wo und seit wann es weh tut; bei anhaltenden Schmerzen ärztlich oder physiotherapeutisch abklären lassen.',
  },
  growth: {
    text: () => 'Der Spieler wächst gerade schnell (Wachstumsschub).',
    check: 'Auf Beschwerden an Knie, Ferse oder Rücken achten und den Verlauf „Wachstum, Belastung und Befinden“ ansehen.',
  },
  'injury-return': {
    text: () => 'Der Spieler ist erst vor kurzem nach einer Verletzung zurückgekehrt.',
    check: 'Nach der Verletzung schrittweise steigern und nachfragen, ob noch etwas zu spüren ist.',
  },
  reentry: {
    text: () => 'Nach einer Pause steigt die Belastung wieder an – das ist erwartbar.',
    check: 'Langsam steigern statt sofort voll einzusteigen.',
  },
  habituated: {
    text: () => 'Zuletzt viel Belastung, aber in einem Umfang, den dieser Spieler schon öfter hatte.',
    check: '',
  },
  'measurement-check': {
    text: () => 'Eine zur Prüfung markierte Größenmessung könnte die Einordnung des Wachstums ändern.',
    check: 'Die markierte Größenmessung prüfen (Messwerte im Profil).',
  },
  'after-absence': {
    text: () => 'Kurz nach einer Abwesenheit (z. B. Urlaub) wieder dabei.',
    check: 'Langsam wieder einsteigen lassen.',
  },
  'duplicate-entry': {
    text: (signal) => `${signal.label}.`,
    check: 'Unter „Events“ prüfen, ob ein Termin doppelt angelegt ist, und den überzähligen löschen.',
  },
};

/** Reihenfolge der Wichtigkeit innerhalb gleicher Rolle (Schmerzen und Rückkehr vor Wachstum). */
const PRIORITY: readonly LoadSignalKey[] = ['spike', 'pain', 'injury-return', 'hard-sessions', 'recovery', 'growth', 'reentry', 'measurement-check', 'after-absence', 'duplicate-entry', 'habituated'];

/**
 * Signale nach Wichtigkeit: auslösende zuerst, dann übrige Hinweise und Kombinationssignale, Infos zuletzt; innerhalb
 * dieser Gruppen nach {@link PRIORITY} (gemeldete Schmerzen vor Wachstum, wie der vorrangige Beschwerden-Prüfhinweis).
 */
export function rankedSignals(risk: Pick<InjuryRisk, 'signals' | 'trigger'>): LoadSignal[] {
  const triggered = new Set<LoadSignalKey>(risk.trigger?.keys ?? []);
  return [...risk.signals].sort(
    (a, b) =>
      Number(triggered.has(b.key)) - Number(triggered.has(a.key)) ||
      Number(a.role === 'info') - Number(b.role === 'info') ||
      PRIORITY.indexOf(a.key) - PRIORITY.indexOf(b.key),
  );
}

/**
 * Vergleich der letzten 7 Tage mit der eigenen Historie – nur aus den vorhandenen Ergebnissen der Spitzenrechnung.
 * Bei lückenhafter Datendeckung (zu wenig Vergleichswochen, veraltet, keine oder lückenhafte Angaben) gibt es keinen
 * Vergleich und keinen „Normalbereich“.
 */
export function loadComparison(risk: Pick<InjuryRisk, 'signals' | 'coverage' | 'ratio'>): LoadComparison {
  const has = (key: LoadSignalKey) => risk.signals.some((signal) => signal.key === key);
  if (!risk.coverage.sufficient) {
    return {
      key: 'unknown',
      text: `Noch kein persönlicher Vergleich möglich (${risk.coverage.issueText}). Ob die Belastung für diesen Spieler viel oder wenig ist, lässt sich erst sagen, wenn genug eigene Wochen erfasst sind.`,
    };
  }
  if (has('spike')) return { key: 'higher', text: 'Deutlich mehr als in den Wochen davor – und mehr als für diesen Spieler gewohnt.' };
  if (has('habituated')) return { key: 'habitual', text: 'Mehr als in den Wochen davor, aber so viel hatte dieser Spieler schon öfter.' };
  if (has('reentry')) return { key: 'reentry', text: 'Mehr als in den Wochen davor – nach einer Pause, der Vergleich ist deshalb nur eingeschränkt aussagekräftig.' };
  if (risk.ratio === null) return { key: 'no-load', text: 'In den letzten 7 Tagen keine Belastung erfasst.' };
  if (risk.ratio >= SPIKE_RATIO) return { key: 'slightly-higher', text: 'Mehr als in den Wochen davor, aber kein deutlicher Sprung über das für diesen Spieler Gewohnte.' };
  return { key: 'usual', text: 'Kein deutlicher Anstieg gegenüber den eigenen Wochen davor.' };
}

/** Erklärung zur Belastungseinschätzung (siehe Kopfkommentar). */
export function loadExplanation(risk: LoadExplanationInput): LoadExplanation {
  // „Wiedereinstieg nach Pause“ behauptet einen Vergleich mit den Wochen davor. Bei lückenhaften Angaben entsteht er oft
  // nur aus nicht eingetragener Anwesenheit (Befund 1, SCRUM-277) – dann nicht in der Kurzfassung, nur in den Details.
  const ranked = rankedSignals(risk).filter((signal) => signal.key !== 'reentry' || risk.coverage.sufficient);
  const missing = risk.status === 'insufficient' ? risk.coverage.issues.map((issue) => `${issue.text}.`) : [];
  const reasons = [...missing, ...ranked.map((signal) => PLAIN_SIGNALS[signal.key].text(signal))];
  const noticed = reasons.length ? reasons.slice(0, MAX_NOTICED) : [NOTHING_NOTICED];
  const shown = ranked.slice(0, Math.max(0, MAX_NOTICED - missing.length));

  // Prüfschritte: bei fehlenden Angaben zuerst „Angaben ergänzen: …“, sonst die Schritte zu den genannten Gründen und
  // danach die Handlung der Stufe. Bei „Weiter wie geplant“ mit eigenem Grund (z. B. Schmerzen allein) entfällt
  // „Training wie geplant fortsetzen“, damit es dem Prüfschritt nicht widerspricht.
  const specific = shown.map((signal) => PLAIN_SIGNALS[signal.key].check).filter(Boolean);
  const stageAction = risk.status === 'continue' && specific.length ? [] : [risk.action];
  const ordered = risk.status === 'insufficient' ? [...stageAction, ...specific] : [...specific, ...stageAction];
  const checks = [...new Set(ordered)].slice(0, MAX_CHECKS);

  return {
    noticed,
    moreReasons: Math.max(0, reasons.length - noticed.length),
    checks: checks.length ? checks : [LOAD_STATUS.continue.action],
    comparison: loadComparison(risk),
    ageContext: risk.ageContext,
    growth: risk.signals.some((signal) => signal.key === 'growth'),
  };
}

/** Eine Zeile für Listen (Teamübersicht): die zwei wichtigsten Gründe und die empfohlene nächste Prüfung. */
export function loadExplanationLine(explanation: LoadExplanation): string {
  const reasons = explanation.noticed.slice(0, 2).map((text) => text.replace(/\.$/, '')).join(' · ');
  return `${reasons} – Prüfen: ${explanation.checks[0]}`;
}
