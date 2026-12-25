/**
 * Gemeinsames Anzeigemodell der Belastungseinschätzung (SCRUM-269) für Profil, Teamanalyse, Dashboard und die Berichte.
 *
 * Drei Handlungsstufen zur Trainingssteuerung plus ein eigenständiger Datenstatus:
 * - „Weiter wie geplant“ (`continue`): genügend Angaben, kein Warnhinweis in den erfassten Daten – keine Garantie.
 * - „Genauer hinschauen“ (`watch`): ein Hinweis (Regelwerk {@link LOAD_RULES_VERSION}, siehe {@link stageFromSignals}).
 * - „Belastung überprüfen“ (`review`): eine starke Belastungsspitze oder zwei zusammentreffende Hinweise aus
 *   verschiedenen Bereichen (SCRUM-272, kein additiver Punktwert mehr).
 * - „Noch nicht beurteilbar“ (`insufficient`): keine, zu wenige oder veraltete Angaben und kein Hinweis. Das ist KEINE
 *   niedrigste Belastungsstufe und nie eine Entwarnung; die nächste Handlung heißt dann „Angaben ergänzen“.
 * Die Labels sind Hinweise zur Trainingssteuerung, keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe. Die
 * Verfügbarkeit (Zustand wie im Kader, load-availability.ts) und eine ärztliche Freigabe stehen getrennt daneben und verändern die Stufe
 * nicht; gemeldete Beschwerden zählen nur in Kombination (Regelwerk 2.0). Es gibt keine automatische Einsatzsperre.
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
    action: 'Plan fortsetzen und Rückmeldungen weiter beobachten.',
  },
  watch: {
    key: 'watch',
    label: 'Genauer hinschauen',
    meaning: 'Ein Hinweis in den erfassten Daten – zur Beobachtung, noch keine Kombination mehrerer Hinweise.',
    action: 'Den konkreten Anlass mit dem Spieler prüfen.',
  },
  review: {
    key: 'review',
    label: 'Belastung überprüfen',
    meaning: 'Eine starke Belastungsspitze oder zwei zusammentreffende Hinweise aus verschiedenen Bereichen (z. B. hohe Last und schlechte Erholung).',
    action: 'Umfang und Anstrengung der nächsten Einheit anhand der erkannten Gründe überprüfen und die Erholung besprechen.',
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

/**
 * Regelwerk der Belastungsstufen (SCRUM-272). Version steigt bei jeder Änderung an Signalen, Schwellen oder
 * Kombinationsregeln; die Anzeige nennt sie, die Tests in risk.spec.ts sichern jede Regel ab. Beschreibung und
 * Vorher/Nachher: docs/belastungsstufen.md.
 * - 1.x (SCRUM-137 bis SCRUM-269): additiver Punktwert, Hinweis 1 Punkt, „stark“ 2 Punkte, ab 2 Punkten „überprüfen“.
 * - 2.0 (SCRUM-272): getrennte Signale mit festen Rollen und benannten Kombinationen (siehe {@link stageFromSignals}).
 * - 2.1 (SCRUM-454): doppelt eingetragene Termine zählen in der Belastung nur einmal (Info `duplicate-entry`);
 *   Schwellen und Kombinationen unverändert.
 */
export const LOAD_RULES_VERSION = '2.2';

/**
 * Hinweis oder Info der Belastungseinschätzung, je Bereich ein Schlüssel (SCRUM-272):
 * - `spike` Lasttrend (Belastungsspitze über dem persönlich Gewohnten), `hard-sessions` kurzfristige Häufung,
 *   `recovery` Erholung (Befinden unter dem eigenen Normalwert), `pain` gemeldete Schmerzen, `growth` Wachstumsschub,
 *   `injury-return` Rückkehr nach Verletzung;
 * - Infos ohne Einfluss auf die Stufe: `reentry` (Lastsprung nach Pause), `habituated` (hohe, aber gewohnte Last),
 *   `measurement-check`, `after-absence`, `duplicate-entry` (Termin doppelt eingetragen).
 */
export type LoadSignalKey =
  | 'spike'
  | 'hard-sessions'
  | 'recovery'
  | 'pain'
  | 'growth'
  | 'injury-return'
  | 'reentry'
  | 'habituated'
  | 'measurement-check'
  | 'after-absence'
  | 'duplicate-entry';

/**
 * Rolle eines Signals im Regelwerk:
 * - `strong`: allein „Belastung überprüfen“ (nur die starke Belastungsspitze);
 * - `hint`: allein „Genauer hinschauen“, mit einem zweiten Hinweis „Belastung überprüfen“;
 * - `combo`: zählt nur zusammen mit einem `hint`/`strong` (Schmerzen, schlechte Erholung – sie haben eigene,
 *   vorrangige Prüfhinweise, SCRUM-138/273, und ändern allein die Belastungsstufe nicht);
 * - `info`: nur Erklärung, nie für die Stufe.
 */
export type LoadSignalRole = 'strong' | 'hint' | 'combo' | 'info';

export interface LoadSignal {
  readonly key: LoadSignalKey;
  /** Kurzer Grund, z. B. „Belastungsspitze (Müdigkeit 1,6-fach der Fitness)“. */
  readonly label: string;
  readonly role: LoadSignalRole;
  /** Datengrundlage des Hinweises in einem Satz (leer, wenn der Grund sie schon nennt). */
  readonly basis: string;
}

/** Kurzname je Signal für „Ausgelöst durch: … + …“. */
export const SIGNAL_NAMES: Readonly<Record<LoadSignalKey, string>> = {
  spike: 'Belastungsspitze',
  'hard-sessions': 'zwei harte Einheiten kurz hintereinander',
  recovery: 'schlechte Erholung',
  pain: 'Schmerzen',
  growth: 'Wachstumsschub',
  'injury-return': 'Rückkehr nach Verletzung',
  reentry: 'Wiedereinstieg nach Pause',
  habituated: 'gewohnte hohe Belastung',
  'measurement-check': 'Messung prüfen',
  'after-absence': 'kurz nach Abwesenheit',
  'duplicate-entry': 'möglicher Doppeleintrag',
};

/** Welche Signalkombination die Stufe ausgelöst hat (SCRUM-272); `null` bei „Weiter wie geplant“. */
export interface LoadTrigger {
  /** Regel: `strong` (starke Spitze), `combination` (zwei Bereiche) oder `single` (ein Hinweis). */
  readonly rule: 'strong' | 'combination' | 'single';
  /** Beteiligte Signale. */
  readonly keys: readonly LoadSignalKey[];
  /** Satz für die Anzeige, z. B. „Wachstumsschub + Schmerzen (zwei Hinweise aus verschiedenen Bereichen)“. */
  readonly text: string;
}

/**
 * Handlungsstufe allein aus den Signalen (Regelwerk {@link LOAD_RULES_VERSION}). Nur Rechengröße – angezeigt wird der
 * Status mit Datendeckung ({@link loadStatusOf}).
 * 1. „Belastung überprüfen“, wenn ein `strong`-Signal vorliegt (starke Belastungsspitze).
 * 2. „Belastung überprüfen“, wenn mindestens ein `hint` mit einem weiteren `hint` oder `combo` zusammentrifft, z. B.
 *    Wachstumsschub + Schmerzen, Belastungsspitze + schlechte Erholung, Rückkehr nach Verletzung + harte Einheiten.
 * 3. „Genauer hinschauen“ bei genau einem `hint` (z. B. Wachstumsschub allein: Beobachtungshinweis, nie stärker).
 * 4. Sonst „Weiter wie geplant“ – `combo`-Signale allein (Schmerzen, schlechte Erholung) und Infos ändern die Stufe
 *    nicht; Schmerzen haben ihren eigenen, vorrangigen Prüfhinweis.
 */
export function stageFromSignals(signals: readonly LoadSignal[]): { stage: LoadStage; trigger: LoadTrigger | null } {
  const of = (role: LoadSignalRole) => signals.filter((signal) => signal.role === role).map((signal) => signal.key);
  const strong = of('strong');
  const hints = of('hint');
  const combos = of('combo');
  const names = (keys: readonly LoadSignalKey[]) => keys.map((key) => SIGNAL_NAMES[key]).join(' + ');
  if (strong.length) {
    const others = [...hints, ...combos];
    const also = others.length ? ` – außerdem: ${names(others)}` : '';
    return { stage: 'review', trigger: { rule: 'strong', keys: [...strong, ...others], text: `Starke ${names(strong)} (allein schon „Belastung überprüfen“)${also}` } };
  }
  const counted = hints.length ? [...hints, ...combos] : [];
  if (counted.length >= 2) {
    return { stage: 'review', trigger: { rule: 'combination', keys: counted, text: `${capitalize(names(counted))} (Hinweise aus verschiedenen Bereichen treffen zusammen)` } };
  }
  if (hints.length === 1) {
    const note = hints[0] === 'growth' ? 'Beobachtungshinweis – Wachstum allein ergibt keine stärkere Stufe' : 'ein Hinweis allein';
    return { stage: 'watch', trigger: { rule: 'single', keys: hints, text: `${capitalize(names(hints))} (${note})` } };
  }
  return { stage: 'continue', trigger: null };
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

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

/**
 * Ziel von „Anwesenheit nachtragen“ (SCRUM-512): jüngster Termin ohne eingetragene Anwesenheit im selben Fenster wie
 * {@link loadCoverage}; `items` wie dort ohne die nicht gezählten Doppeleinträge (`countedSessions`).
 */
export function latestUnrecorded(items: readonly EventRating[], today: string): EventRating | null {
  const open = items.map((item) => ({ item, ago: daysAgo(item.event.date, today) })).filter(({ item, ago }) => ago >= 0 && ago < COVERAGE_WINDOW_DAYS && !recorded(item));
  return open.sort((a, b) => a.ago - b.ago)[0]?.item ?? null;
}

/** Termine der letzten 7 Tage: mit eingetragener Anwesenheit, ohne sie, und davon mit Teilnahme (SCRUM-554). */
export interface WeekAttendance {
  readonly recorded: number;
  readonly unrecorded: number;
  readonly sessions: number;
}

/**
 * Damit eine Belastung von 0 erklärt werden kann: War der Spieler nicht dabei, gab es keinen Termin, oder fehlt die
 * Angabe? `items` wie bei {@link latestUnrecorded}. Ändert keine Stufe.
 */
export function weekAttendance(items: readonly EventRating[], today: string): WeekAttendance {
  const week = lastWeekItems(items, today);
  const known = week.filter(recorded).length;
  return { recorded: known, unrecorded: week.length - known, sessions: week.filter(tookPart).length };
}

/** Termine der letzten 7 Tage (heute und 6 Tage davor). */
export function lastWeekItems(items: readonly EventRating[], today: string): EventRating[] {
  return items.filter(({ event }) => {
    const ago = daysAgo(event.date, today);
    return ago >= 0 && ago <= 6;
  });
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
