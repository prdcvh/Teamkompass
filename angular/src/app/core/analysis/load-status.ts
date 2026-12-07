/**
 * Gemeinsames Anzeigemodell der Belastungseinschätzung (SCRUM-269) für Profil, Teamanalyse, Dashboard und die Berichte.
 *
 * Drei Handlungsstufen zur Trainingssteuerung plus ein eigenständiger Datenstatus:
 * - „Weiter wie geplant“ (`continue`): genügend Angaben, kein Warnhinweis in den erfassten Daten – keine Garantie.
 * - „Genauer hinschauen“ (`watch`): ein Hinweis (ein Gewichtspunkt).
 * - „Belastung überprüfen“ (`review`): mehrere Hinweise oder ein starker Hinweis (ab zwei Gewichtspunkten).
 * - „Noch nicht beurteilbar“ (`insufficient`): keine, zu wenige oder veraltete Angaben und kein Hinweis. Das ist KEINE
 *   niedrigste Belastungsstufe und nie eine Entwarnung; die nächste Handlung heißt dann „Angaben ergänzen“.
 * Die Labels sind Hinweise zur Trainingssteuerung, keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe. Die
 * Verfügbarkeit (Fit / Angeschlagen / Verletzt), gemeldete Beschwerden und eine ärztliche Freigabe stehen getrennt daneben
 * und verändern die Stufe nicht; es gibt keine automatische Einsatzsperre.
 *
 * Datendeckung ({@link loadCoverage}) – gerechnet über die letzten 4 Wochen (heute und 27 Tage davor, nur vergangene
 * Termine), dieselben Wochen wie die Spitzenrechnung (risk.ts):
 * - „Erfasster Termin“: Für den Spieler ist eine Anwesenheit eingetragen (anwesend, eingeschränkt, gefehlt oder nicht im
 *   Kader). Auch „gefehlt“ ist eine Angabe – wer zwei Wochen fehlt, hat keine Belastung, nicht „keine Daten“.
 * - Anstrengung (RPE): Jeder Termin hat eine Anstrengung (Trainerwert des Termins, wo vorhanden die eigene Angabe des
 *   Spielers); sie fehlt deshalb nie. Geschätzte Minuten (SCRUM-271) werden gezählt und angezeigt, sperren aber nicht.
 * Nicht beurteilbar ist die Belastung, wenn eine dieser Bedingungen zutrifft:
 * 1. kein erfasster Termin in den 4 Wochen (fehlende Angaben);
 * 2. der letzte erfasste Termin liegt mehr als {@link STALE_AFTER_DAYS} Tage zurück (veraltete Angaben);
 * 3. weniger als {@link MIN_HISTORY_WEEKS} der 3 Vergleichswochen davor (Tage 7–27) haben einen erfassten Termin – ohne
 *    Vergleich lässt sich eine Steigerung nicht erkennen (neuer Spieler, lange Pause);
 * 4. bei mehr als der Hälfte der vergangenen Termine der 4 Wochen fehlt die Anwesenheit (lückenhafte Angaben).
 * Liegt trotzdem ein Hinweis vor (z. B. Rückkehr nach Verletzung, Wachstumsschub), gilt die Handlungsstufe des Hinweises;
 * die Lücken in den Angaben werden zusätzlich genannt. Ein vorhandener Warnhinweis wird nie durch „nicht beurteilbar“ verdeckt.
 */
import type { EventRating } from '../profile/profile';
import { formatDate } from '../shared/dates';

export type LoadStage = 'continue' | 'watch' | 'review';
export type LoadStatusKey = LoadStage | 'insufficient';

export interface LoadStatusInfo {
  readonly key: LoadStatusKey;
  /** Sichtbarer Name, z. B. „Weiter wie geplant“. */
  readonly label: string;
  /** Kurze Erklärung, was die Stufe bedeutet (ohne Farbe verständlich). */
  readonly meaning: string;
  /** Empfohlene nächste Handlung (bei `insufficient` ersetzt durch die konkreten Ergänzungen). */
  readonly action: string;
}

export const LOAD_STATUS: Readonly<Record<LoadStatusKey, LoadStatusInfo>> = {
  continue: {
    key: 'continue',
    label: 'Weiter wie geplant',
    meaning: 'Kein Warnhinweis in den erfassten Daten. Das ist keine Garantie – Rückmeldungen des Spielers bleiben wichtig.',
    action: 'Training wie geplant fortsetzen und Anwesenheit weiter eintragen.',
  },
  watch: {
    key: 'watch',
    label: 'Genauer hinschauen',
    meaning: 'Ein Hinweis in den erfassten Daten.',
    action: 'Mit dem Spieler sprechen und die nächsten Einheiten bewusst beobachten.',
  },
  review: {
    key: 'review',
    label: 'Belastung überprüfen',
    meaning: 'Mehrere Hinweise oder ein starker Hinweis in den erfassten Daten.',
    action: 'Umfang bzw. Anstrengung der nächsten Einheiten überprüfen und auf ausreichend Erholung achten.',
  },
  insufficient: {
    key: 'insufficient',
    label: 'Noch nicht beurteilbar',
    meaning: 'Zu wenige, veraltete oder fehlende Angaben – das ist keine Entwarnung.',
    action: 'Angaben ergänzen.',
  },
};

/** Einordnung für alle Anzeigen und Berichte (keine Prozentzahl, keine Freigabe). */
export const LOAD_STATUS_DISCLAIMER =
  'Hinweis zur Trainingssteuerung – keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe. Verfügbarkeit, Beschwerden und ärztliche Freigabe stehen getrennt.';

/** Reihenfolge für Listen (dringendste zuerst): überprüfen, hinschauen, nicht beurteilbar, weiter wie geplant. */
export const LOAD_STATUS_RANK: Readonly<Record<LoadStatusKey, number>> = { review: 3, watch: 2, insufficient: 1, continue: 0 };

/** Hinweis oder Info der Belastungseinschätzung; `weight` 0 = nur Info (zählt nicht für die Stufe). */
export type LoadSignalKey = 'spike' | 'reentry' | 'hard-sessions' | 'growth' | 'measurement-check' | 'injury-return' | 'after-absence';
export interface LoadSignal {
  readonly key: LoadSignalKey;
  readonly label: string;
  readonly weight: number;
}

/** Handlungsstufe allein aus den Hinweisen (ab 2 Gewichtspunkten überprüfen, ab 1 hinschauen). Nur Rechengröße. */
export function stageFromSignals(signals: readonly LoadSignal[]): LoadStage {
  const score = signals.reduce((sum, signal) => sum + signal.weight, 0);
  return score >= 2 ? 'review' : score >= 1 ? 'watch' : 'continue';
}

export const COVERAGE_WINDOW_DAYS = 28;
export const STALE_AFTER_DAYS = 14;
export const MIN_HISTORY_WEEKS = 2;

export type LoadCoverageIssueKey = 'none' | 'stale' | 'history' | 'gaps';
export interface LoadCoverageIssue {
  readonly key: LoadCoverageIssueKey;
  /** Was fehlt, z. B. „Keine erfassten Termine in den letzten 4 Wochen“. */
  readonly text: string;
  /** Was zu tun ist, z. B. „Anwesenheit der letzten Termine eintragen“. */
  readonly todo: string;
}

export interface LoadCoverage {
  /** Vergangene Termine der letzten 4 Wochen mit eingetragener Anwesenheit. */
  readonly observed: number;
  /** Vergangene Termine der letzten 4 Wochen ohne eingetragene Anwesenheit. */
  readonly unrecorded: number;
  /** Davon mit Teilnahme (anwesend/eingeschränkt). */
  readonly sessions: number;
  /** Teilnahmen mit geschätzten statt eingetragenen Minuten (SCRUM-271). */
  readonly estimatedMinutes: number;
  /** Vergleichswochen (Tage 7–27) mit mindestens einem erfassten Termin, 0–3. */
  readonly historyWeeks: number;
  /** Datum des letzten erfassten Termins (auch älter als 4 Wochen) oder null. */
  readonly lastObserved: string | null;
  readonly sufficient: boolean;
  readonly issues: readonly LoadCoverageIssue[];
  /** Die Lücken in einer Zeile (leer, wenn genügend Angaben). */
  readonly issueText: string;
  /** Datengrundlage in einem Satz, z. B. „8 Termine erfasst (letzte 4 Wochen), davon 6 mit Teilnahme · Vergleich aus 3 von 3 Wochen“. */
  readonly summary: string;
}

const RECORDED = new Set(['present', 'limited', 'absent', 'excluded']);
const recorded = (item: EventRating) => !!item.rating && RECORDED.has(item.rating.attendance);
const tookPart = (item: EventRating) => item.rating?.attendance === 'present' || item.rating?.attendance === 'limited';
const daysAgo = (date: string, today: string) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000);

/**
 * Datendeckung zum Tag `today` (ISO), Regeln siehe Kopfkommentar.
 * @param estimated zählt, ob die Minuten einer Teilnahme geschätzt sind (aus risk.ts, damit es nur eine Regel gibt)
 */
export function loadCoverage(items: readonly EventRating[], today: string, estimated: (item: EventRating) => boolean): LoadCoverage {
  const past = items.map((item) => ({ item, ago: daysAgo(item.event.date, today) })).filter(({ ago }) => Number.isFinite(ago) && ago >= 0);
  const inWindow = past.filter(({ ago }) => ago < COVERAGE_WINDOW_DAYS);
  const observedItems = inWindow.filter(({ item }) => recorded(item));
  const observed = observedItems.length;
  const unrecorded = inWindow.length - observed;
  const participated = observedItems.filter(({ item }) => tookPart(item));
  const estimatedMinutes = participated.filter(({ item }) => estimated(item)).length;
  const historyWeeks = [1, 2, 3].filter((week) => observedItems.some(({ ago }) => ago >= week * 7 && ago <= week * 7 + 6)).length;
  const lastObserved = past.filter(({ item }) => recorded(item)).map(({ item }) => item.event.date).sort().at(-1) ?? null;

  const issues: LoadCoverageIssue[] = [];
  if (observed === 0) {
    issues.push({
      key: 'none',
      text: lastObserved ? `Keine erfassten Termine in den letzten 4 Wochen (zuletzt am ${formatDate(lastObserved)})` : 'Noch keine erfassten Termine',
      todo: 'Anwesenheit der letzten Termine eintragen',
    });
  } else {
    if (lastObserved && daysAgo(lastObserved, today) > STALE_AFTER_DAYS) {
      issues.push({ key: 'stale', text: `Angaben veraltet: letzter erfasster Termin am ${formatDate(lastObserved)}`, todo: 'Anwesenheit der aktuellen Termine eintragen' });
    }
    if (historyWeeks < MIN_HISTORY_WEEKS) {
      issues.push({
        key: 'history',
        text: `Zu wenig Vergleich: erfasste Termine nur in ${historyWeeks} der 3 Wochen davor`,
        todo: 'Anwesenheit weiter eintragen – beurteilbar, sobald es genug Vergleichswochen gibt',
      });
    }
    if (unrecorded > observed) {
      issues.push({ key: 'gaps', text: `Bei ${unrecorded} von ${inWindow.length} Terminen fehlt die Anwesenheit`, todo: 'Fehlende Anwesenheit nachtragen' });
    }
  }

  const parts = [`${observed} ${observed === 1 ? 'Termin' : 'Termine'} erfasst (letzte 4 Wochen), davon ${participated.length} mit Teilnahme`];
  if (unrecorded) parts.push(`${unrecorded} ohne Anwesenheit`);
  parts.push(`Vergleich aus ${historyWeeks} von 3 Wochen`);
  if (estimatedMinutes) parts.push(`Minuten bei ${estimatedMinutes} ${estimatedMinutes === 1 ? 'Teilnahme' : 'Teilnahmen'} geschätzt`);
  return { observed, unrecorded, sessions: participated.length, estimatedMinutes, historyWeeks, lastObserved, sufficient: issues.length === 0, issues, issueText: issues.map((issue) => issue.text).join(' · '), summary: parts.join(' · ') };
}

/** Text für „Noch nicht beurteilbar“: „Angaben ergänzen: …“ mit den konkreten Schritten. */
export function insufficientAction(coverage: LoadCoverage): string {
  const todos = [...new Set(coverage.issues.map((issue) => issue.todo))];
  return todos.length ? `Angaben ergänzen: ${todos.join('; ')}.` : LOAD_STATUS.insufficient.action;
}

/** Stufe mit Datenstatus: ohne Hinweis und ohne genügend Angaben „Noch nicht beurteilbar“, sonst die Handlungsstufe. */
export function loadStatusOf(stage: LoadStage, coverage: LoadCoverage): LoadStatusKey {
  return stage === 'continue' && !coverage.sufficient ? 'insufficient' : stage;
}
