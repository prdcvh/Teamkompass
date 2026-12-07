/**
 * Belastungsampel eines Spielers (SCRUM-137). Rechnet wie die bisherige App (Alt-App app.js:
 * `assessLoad`) und ist eine Kernzahl (CLAUDE.md „wrong core numbers“).
 *
 * - Belastung pro Termin = Minuten × Anstrengung (0–10). Minuten (SCRUM-271, {@link sessionExposure}): bei Training und
 *   Spiel zuerst die eingetragenen Minuten des Spielers (auch 0). Fehlen sie oder sind sie unplausibel, wird geschätzt
 *   (bisherige Regel): die geplante Dauer, bei „eingeschränkt“ 60 % davon; ohne eingetragene Dauer 90 Minuten. Eine
 *   Schätzung ist als solche gekennzeichnet (Belastungsprotokoll: „geschätzt“), nie als Messwert.
 * - Nur vergangene Termine zählen (SCRUM-136).
 * - Belastungsspitze (SCRUM-176): abklingende Mittel statt fester Wochenfenster (load-curve.ts). Verglichen wird die
 *   Müdigkeit (Mittel über 7 Tage) mit der Fitness (Mittel über 28 Tage): ab dem 1,5-fachen ein Hinweis, ab dem 2-fachen
 *   ein starker Hinweis. Schwellen nach Gabbett 2016 (BJSM 50:273–280: Bereich 0,8–1,3 unauffällig, ab 1,5 kritisch) und
 *   Murray et al. 2017 (BJSM 51:749–754: Verhältnis über 2,0 mit deutlich erhöhtem Risiko, EWMA empfindlicher).
 *   Zwei Schutzregeln gegen Fehlalarme:
 *   1. Wiedereinstieg (Regel aus SCRUM-137): die Spitzenwarnung gibt es nur, wenn in mindestens 3 der 4 Wochen Belastung
 *      vorhanden ist; sonst nur der Hinweis „Wiedereinstieg – langsam steigern“. So steht nach einer Pause nicht der
 *      ganze Kader auf „Anpassen“.
 *   2. Die letzten 7 Tage müssen mindestens 15 % über einer üblichen Trainingswoche liegen (Schnitt der Wochen davor,
 *      Tage 8–28, in denen trainiert wurde); sonst bei Lücken in den 4 Wochen ebenfalls „Wiedereinstieg“. Das abklingende
 *      Mittel über 7 Tage springt direkt nach jeder Einheit hoch (bei zwei Einheiten an zwei Tagen hintereinander auch im
 *      ganz normalen Wochenrhythmus auf ≈ 1,5) und braucht nach einer Pause mehr als 4 Wochen, bis die Fitness wieder
 *      aufgebaut ist; ohne diese Regel gäbe es dort Hinweise ohne echte Steigerung. 15 %: Gabbett 2016 nennt
 *      Wochensteigerungen ab etwa 15 % als kritisch.
 *   Die Ampel ist keine Verletzungswahrscheinlichkeit (Impellizzeri et al. 2020, Zouhal et al. 2021).
 * - Erholung: zwei Einheiten mit Anstrengung ≥ 7 innerhalb von 48 Stunden.
 * - Wachstumsschub: ab 0,6 cm pro Monat ein Hinweis, ab 1,2 cm pro Monat ein starker Hinweis (Kemper et al. 2015). Die Rate
 *   kommt nur aus Messpaaren mit 90 bis 365 Tagen Abstand (Methodenversion 1.0 §6, SCRUM-305), nie aus Messungen kurz
 *   hintereinander.
 * - Rückkehr nach Verletzung/Abwesenheit wie bisher.
 * - Keine Prozentzahl: drei Handlungsstufen (Weiter wie geplant / Genauer hinschauen / Belastung überprüfen) plus der
 *   eigenständige Datenstatus „Noch nicht beurteilbar“ (SCRUM-269, Modell und Datendeckung in load-status.ts), jeweils mit
 *   nächster Handlung und den Gründen als Text. Verletzt/Angeschlagen ist die getrennte „Verfügbarkeit“ und fließt nicht in
 *   die Stufe ein.
 */
import { DEFAULT_TRAINING_DURATION, type TeamEvent, minutesCap, plannedMinutes, recordedDuration } from '../events/event';
import type { Player } from '../player/player';
import { type EventRating } from '../profile/profile';
import { type Absence, activeAbsenceOn, isInjuryAbsence } from '../records/absence';
import { type Measurement } from '../records/measurement';
import { FRESH_DAYS, MAX_HINT_INTERVAL_DAYS, analyzeGrowth, flaggedDatesAffectingRate, growthHintLevel, perMonth } from '../records/growth-velocity';
import { formatDate } from '../shared/dates';
import { type Rating, roundGrade } from '../ratings/rating';
import { type LoadCurvePoint, loadCurve, workloadRatio } from './load-curve';
import { hardSessionsReason, recentHardSessionPairs } from './hard-sessions';
import {
  LOAD_STATUS,
  type LoadCoverage,
  type LoadSignal,
  type LoadStage,
  type LoadStatusKey,
  insufficientAction,
  loadCoverage,
  loadStatusOf,
  stageFromSignals,
} from './load-status';

export type AvailabilityKey = 'fit' | 'angeschlagen' | 'verletzt';
export { LOAD_STATUS, LOAD_STATUS_DISCLAIMER, LOAD_STATUS_RANK, type LoadCoverage, type LoadSignal, type LoadStage, type LoadStatusKey } from './load-status';

export interface LoadAvailability {
  readonly key: AvailabilityKey;
  readonly label: string;
  readonly action: string;
}

const AVAILABILITY: Readonly<Record<AvailabilityKey, LoadAvailability>> = {
  fit: { key: 'fit', label: 'Fit', action: '' },
  angeschlagen: { key: 'angeschlagen', label: 'Angeschlagen', action: 'Einsatz nur nach Rücksprache, Belastung dosieren.' },
  verletzt: { key: 'verletzt', label: 'Verletzt', action: 'Nicht einsetzen – ärztliche/physiotherapeutische Abklärung empfohlen.' },
};

/**
 * Belastungseinschätzung eines Spielers (SCRUM-137, Anzeige SCRUM-269). Der frühere Wert `tier`
 * (unauffaellig/beobachten/anpassen) ist entfallen: Anzeigen nutzen `status`, Rechnungen `signalStage`. Er wurde nirgends
 * gespeichert, nur zur Laufzeit berechnet.
 */
export interface InjuryRisk {
  /** Was angezeigt wird: drei Handlungsstufen oder „Noch nicht beurteilbar“ ({@link LOAD_STATUS}). */
  readonly status: LoadStatusKey;
  /**
   * Handlungsstufe allein aus den Hinweisen, ohne Blick auf die Datendeckung. Nur Rechengröße (z. B. für Regeln) –
   * nie anzeigen, denn `continue` heißt hier auch „keine Daten“.
   */
  readonly signalStage: LoadStage;
  /** Sichtbarer Name des Status, z. B. „Genauer hinschauen“. */
  readonly level: string;
  /** Was der Status bedeutet (ohne Farbe verständlich). */
  readonly meaning: string;
  /** Empfohlene nächste Handlung; bei „Noch nicht beurteilbar“ „Angaben ergänzen: …“. */
  readonly action: string;
  /** Hinweise (Gewicht ≥ 1) und Infos (Gewicht 0) mit festem Schlüssel; Grundlage für die Gründe. */
  readonly signals: readonly LoadSignal[];
  /** Gründe als Text (Hinweise, dann Infos wie „Wiedereinstieg – langsam steigern“). */
  readonly reasons: readonly string[];
  /** Gründe in einer Zeile; ohne Gründe der passende Satz zum Status (nie „alles unauffällig“ bei fehlenden Daten). */
  readonly reason: string;
  /** Datengrundlage (erfasste Termine, Vergleichswochen, Lücken). */
  readonly coverage: LoadCoverage;
  /** Belastung der letzten 7 Tage (Minuten × Anstrengung). */
  readonly load: number;
  /** Schnitt der 3 Wochen davor (Tage 8–28). */
  readonly baseline: number;
  /** Müdigkeit (abklingendes Mittel über 7 Tage), pro Woche (SCRUM-176). */
  readonly fatigue: number;
  /** Fitness (abklingendes Mittel über 28 Tage), pro Woche. */
  readonly fitness: number;
  /** Form = Fitness − Müdigkeit. */
  readonly form: number;
  /** Müdigkeit / Fitness (eine Nachkommastelle); ohne Belastung `null`. */
  readonly ratio: number | null;
  /** In wie vielen der 4 Wochen Belastung vorhanden war. */
  readonly weeksWithLoad: number;
  /** Hinweis „Belastungsspitze“ gesetzt (mit beiden Schutzregeln); für die Wenn-dann-Regeln (SCRUM-195). */
  readonly spike: boolean;
  /** Einsätze der letzten 4 Wochen. */
  readonly recentEvents: number;
  readonly availability: LoadAvailability;
  /**
   * Messtage zur Prüfung markierter, nicht bestätigter Messungen, die den Wachstumshinweis verändern würden (SCRUM-306).
   * Leer = keine. Die Stufe bleibt davon unberührt; die Ampel zeigt dann „Einordnung unsicher – Messung prüfen“.
   */
  readonly flaggedMeasurementDates: readonly string[];
}

/**
 * Wie weit die Übersichten zurückschauen: Spielerangaben der letzten 90 Tage, beendete Verletzungen bis 21 Tage zurück,
 * Messwerte siehe {@link GROWTH_MEASUREMENT_WINDOW_DAYS}. Die Übersichten laden Abwesenheiten/Messwerte nur in diesem
 * Fenster (SCRUM-200) – wer die Werte ändert, ändert damit auch die Abfragen.
 */
export const MEASUREMENT_WINDOW_DAYS = 90;
export const ABSENCE_LOOKBACK_DAYS = 21;
/**
 * So weit zurück braucht der Wachstumshinweis Messwerte (SCRUM-305): jüngste Messung bis 90 Tage alt, Vergleichsmessung
 * bis 365 Tage davor. Die Übersichten laden Messwerte in diesem Fenster.
 */
export const GROWTH_MEASUREMENT_WINDOW_DAYS = FRESH_DAYS + MAX_HINT_INTERVAL_DAYS;

const localMidnight = (iso: string) => new Date(`${iso}T00:00:00`);
const daysBetween = (earlier: Date, later: Date) => (later.getTime() - earlier.getTime()) / 86400000;

function isoOf(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const label = (value: number) => roundGrade(value).toFixed(1).replace('.', ',');

/**
 * Wachstumsschub-Hinweis zum Tag `today` (ISO) oder null; Regel siehe {@link analyzeGrowth} (dieselbe Rechnung wie im
 * Reife-Kompass). Der Text nennt die Rate und die beiden Messtage mit Abstand, aus denen sie stammt (SCRUM-260), z. B.
 * „Wachstumsschub (0,8 cm/Monat, Messungen 01.03.2026 bis 01.07.2026, 122 Tage)“. Ein Hinweis für Trainer, keine
 * Verletzungswahrscheinlichkeit.
 */
export function growthHint(measurements: readonly Measurement[], today: string): { label: string; weight: number } | null {
  const { currentRate: rate, currentInterval: interval } = analyzeGrowth(measurements.filter((item) => item.date <= today), today);
  if (rate === null || interval === null) return null;
  const monthly = perMonth(rate);
  const level = growthHintLevel(monthly);
  if (!level) return null;
  const detail = `${label(monthly)} cm/Monat, Messungen ${formatDate(interval.from.date)} bis ${formatDate(interval.to.date)}, ${interval.days} Tage`;
  return level === 'strong' ? { label: `Starker Wachstumsschub (${detail})`, weight: 2 } : { label: `Wachstumsschub (${detail})`, weight: 1 };
}

/** Ab diesem Verhältnis Müdigkeit / Fitness ein Hinweis bzw. ein starker Hinweis (siehe Kopfkommentar). */
export const SPIKE_RATIO = 1.5;
export const STRONG_SPIKE_RATIO = 2;
/** So viel mehr als eine übliche Trainingswoche (Tage 8–28) müssen die letzten 7 Tage sein, damit eine Spitze zählt. */
export const SPIKE_MIN_WEEK_INCREASE = 1.15;
/** Text des Hinweises „zwei sehr harte Einheiten“; die Wenn-dann-Regel „Wachstum und Belastung“ (SCRUM-257) erkennt ihn daran. */
export { HARD_SESSIONS_CALENDAR_REASON, HARD_SESSIONS_REASON } from './hard-sessions';

const tookPart = (rating: Rating | null | undefined) => rating?.attendance === 'present' || rating?.attendance === 'limited';

/** Müdigkeit, Fitness und Form eines Spielers für jeden Tag bis `today` (nur vergangene Termine mit Teilnahme). */
export function playerLoadCurve(items: readonly EventRating[], today: string): LoadCurvePoint[] {
  return loadCurve(
    items.filter(({ rating }) => tookPart(rating)).map(({ event, rating }) => ({ date: event.date, load: sessionLoad(event, rating!) })),
    today,
  );
}

/** Woher die Minuten eines Termins stammen: eingetragen (Messwert) oder geschätzt (SCRUM-271). */
export type MinutesSource = 'recorded' | 'estimated';
/** Warum geschätzt wurde: keine Minuten eingetragen, eingetragene Minuten unplausibel, Termin ohne eingetragene Dauer. */
export type EstimateReason = 'no-minutes' | 'invalid-minutes' | 'no-duration';

export interface SessionExposure {
  /** Minuten, die in die Belastung eingehen. */
  readonly minutes: number;
  readonly source: MinutesSource;
  /** Nur bei `estimated`: alle zutreffenden Gründe. */
  readonly reasons: readonly EstimateReason[];
}

/** Anteil der Dauer, der bei „eingeschränkt“ ohne eingetragene Minuten angenommen wird (bisherige Regel, SCRUM-137). */
export const LIMITED_SHARE = 0.6;

/**
 * Plausible eingetragene Minuten oder null: eine endliche Zahl von 0 bis {@link minutesCap}. Negative, nichtnumerische
 * und zu große Werte sind ungültig – sie werden weder abgeschnitten noch als Messwert genommen.
 */
export function validRecordedMinutes(event: TeamEvent, value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return value <= minutesCap(event) ? value : null;
}

/**
 * Minuten eines Spielers bei diesem Termin mit Herkunft (SCRUM-271). Ohne Teilnahme („anwesend“/„eingeschränkt“) null:
 * dann gibt es keine Belastung, auch keine geschätzte. Eingetragene Minuten gehen vor – für Training und Spiel, auch 0.
 * Sonst die bisherige Schätzung: geplante Dauer, bei „eingeschränkt“ 60 % davon (Dauer fehlt: 90 Minuten).
 */
export function sessionExposure(event: TeamEvent, rating: Rating): SessionExposure | null {
  if (!tookPart(rating)) return null;
  const recorded = validRecordedMinutes(event, rating.minutes);
  if (recorded !== null) return { minutes: recorded, source: 'recorded', reasons: [] };
  const duration = recordedDuration(event);
  const planned = duration ?? (plannedMinutes(event) || DEFAULT_TRAINING_DURATION);
  const reasons: EstimateReason[] = [rating.minutes === null || rating.minutes === undefined ? 'no-minutes' : 'invalid-minutes'];
  if (duration === null) reasons.push('no-duration');
  return { minutes: rating.attendance === 'limited' ? planned * LIMITED_SHARE : planned, source: 'estimated', reasons };
}

/** Minuten eines Spielers bei diesem Termin (eingetragen oder geschätzt, siehe {@link sessionExposure}); ohne Teilnahme 0. */
export function sessionMinutes(event: TeamEvent, rating: Rating): number {
  return sessionExposure(event, rating)?.minutes ?? 0;
}

/** Belastung eines Termins = Minuten × Anstrengung (0–10); ohne Teilnahme 0. */
export function sessionLoad(event: TeamEvent, rating: Rating): number {
  return sessionMinutes(event, rating) * event.exertion;
}

const pastLoads = (items: readonly EventRating[], today: Date) =>
  items
    .filter(({ rating }) => tookPart(rating))
    .map(({ event, rating }) => ({ ago: Math.round(daysBetween(localMidnight(event.date), today)), load: sessionLoad(event, rating!), exertion: event.exertion }))
    .filter((item) => item.ago >= 0)
    .sort((a, b) => a.ago - b.ago);

/**
 * Die Spitzenrechnung der Ampel für einen Stichtag (SCRUM-176) – von der Ampel ({@link injuryRisk}) und vom
 * Belastungsprotokoll (SCRUM-249, Wochenmarkierung) gemeinsam genutzt, damit es nur eine Formel gibt: Verhältnis
 * Müdigkeit / Fitness ab {@link SPIKE_RATIO} mit den beiden Schutzregeln (siehe Kopfkommentar). `spikeHint` ist das Ergebnis.
 */
export function loadSpike(items: readonly EventRating[], todayStr: string) {
  const today = localMidnight(todayStr);
  const past = pastLoads(items, today);
  // Woche 0 = letzte 7 Tage (heute und 6 Tage davor), Woche 1–3 = die 3 Wochen davor.
  const weekLoads = [0, 1, 2, 3].map((week) => past.filter((item) => item.ago >= week * 7 && item.ago <= week * 7 + 6).reduce((sum, item) => sum + item.load, 0));
  const acute = weekLoads[0];
  const baseline = (weekLoads[1] + weekLoads[2] + weekLoads[3]) / 3;
  const weeksWithLoad = weekLoads.filter((value) => value > 0).length;
  // Übliche Trainingswoche: Schnitt der Wochen 1–3, in denen trainiert wurde (eine Pausenwoche zieht ihn nicht herunter).
  const usedWeeks = weekLoads.slice(1).filter((value) => value > 0);
  const usual = usedWeeks.length ? usedWeeks.reduce((sum, value) => sum + value, 0) / usedWeeks.length : 0;
  const current = playerLoadCurve(items, todayStr).at(-1);
  const ratio = acute > 0 ? workloadRatio(current) : null;
  const spike = ratio !== null && ratio >= SPIKE_RATIO;
  const spikeHint = spike && weeksWithLoad >= 3 && acute >= usual * SPIKE_MIN_WEEK_INCREASE;
  return { acute, baseline, weeksWithLoad, current, ratio, spike, spikeHint };
}

/**
 * @param items alle Events mit der Bewertung dieses Spielers
 * @param now Zeitpunkt der Auswertung (Standard: jetzt); es zählt der Kalendertag
 */
export function injuryRisk(
  player: Player,
  items: readonly EventRating[],
  absences: readonly Absence[],
  measurements: readonly Measurement[],
  now: Date = new Date(),
): InjuryRisk {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const todayStr = isoOf(today);

  // Nur vergangene Termine mit Teilnahme; „ago“ = Tage seit dem Termin (0 = heute).
  const past = pastLoads(items, today);
  const { acute, baseline, weeksWithLoad, current, ratio, spike, spikeHint } = loadSpike(items, todayStr);
  const hints: LoadSignal[] = [];
  const infos: LoadSignal[] = [];
  const info = (key: LoadSignal['key'], text: string) => infos.push({ key, label: text, weight: 0 });

  if (spikeHint && ratio !== null) {
    hints.push({ key: 'spike', label: `Belastungsspitze (Müdigkeit ${label(ratio)}-fach der Fitness)`, weight: ratio >= STRONG_SPIKE_RATIO ? 2 : 1 });
  } else if (spike && weeksWithLoad < 4) {
    info('reentry', 'Wiedereinstieg – langsam steigern');
  }

  // Zwei sehr harte Einheiten (Anstrengung ≥ 7) innerhalb von 48 Stunden in den letzten 7 Tagen (SCRUM-275: echte Stunden
  // aus Startzeit und Dauer; ohne Uhrzeit nur „höchstens zwei Kalendertage“, siehe hard-sessions.ts). Operativer Hinweis.
  const hardReason = hardSessionsReason(recentHardSessionPairs(items.filter(({ rating }) => tookPart(rating)).map(({ event }) => event), todayStr));
  if (hardReason) hints.push({ key: 'hard-sessions', label: hardReason, weight: 1 });

  // Wachstumsschub (SCRUM-305, Methodenversion 1.0 §6): jüngste gültige Größenmessung höchstens 90 Tage alt, verglichen mit
  // der jüngsten älteren Messung mit 90 bis 365 Tagen Abstand – dieselbe Regel wie Profil und Belastungsbericht. Messungen
  // kurz hintereinander ergeben keine Rate (sonst würde Messrauschen zu „cm/Monat“ hochgerechnet). Eine Messung nur mit
  // Gewicht zählt nicht (SCRUM-302); Messungen nach dem Stichtag und unmögliche Größenwerte zählen nicht (SCRUM-260).
  const growth = growthHint(measurements, todayStr);
  if (growth) hints.push({ key: 'growth', ...growth });
  // Markierte Messungen (SCRUM-306, PO 28.11.2026 „B“): Die Rechnung bleibt wie oben (markierte zählen für die Rate nicht),
  // aber die Ampel sagt, wenn eine markierte, nicht bestätigte Messung den Wachstumshinweis verändern würde.
  const flaggedMeasurementDates = flaggedDatesAffectingRate(measurements, todayStr);
  if (flaggedMeasurementDates.length) info('measurement-check', measurementCheckText(flaggedMeasurementDates));

  // Rückkehr nach Verletzung: das Statusfeld („ca. verletzt bis“) und eine eingetragene Verletzung beschreiben oft dieselbe
  // Rückkehr; deshalb zählt nur die jüngste der beiden.
  const endedInjuries = absences.filter((item) => isInjuryAbsence(item) && item.to && item.to < todayStr).map((item) => item.to);
  if (player.injuryUntil) endedInjuries.push(player.injuryUntil);
  const lastInjuryEnd = endedInjuries.sort().at(-1);
  if (lastInjuryEnd) {
    const daysSinceReturn = daysBetween(localMidnight(lastInjuryEnd), today);
    if (daysSinceReturn >= 0 && daysSinceReturn <= ABSENCE_LOOKBACK_DAYS) hints.push({ key: 'injury-return', label: 'Rückkehr nach Verletzung', weight: 1 });
  }
  // Abwesenheiten ohne Verletzung (Urlaub, Klassenfahrt) wiegen beim Wiedereinstieg leichter: nur ein Hinweistext.
  const lastEndedAbsence = absences
    .filter((item) => !isInjuryAbsence(item) && item.to && item.to < todayStr)
    .sort((a, b) => localMidnight(b.to).getTime() - localMidnight(a.to).getTime())[0];
  if (lastEndedAbsence) {
    const daysSinceEnd = daysBetween(localMidnight(lastEndedAbsence.to), today);
    if (daysSinceEnd >= 0 && daysSinceEnd <= 14) info('after-absence', 'Kurz nach Abwesenheit (Wiedereinstieg)');
  }

  // Zwei Gewichtspunkte (oder ein starker Hinweis) ergeben „Belastung überprüfen“, ein Hinweis „Genauer hinschauen“
  // (unveränderte Schwellen aus SCRUM-137). Ohne Hinweis und ohne genügend Angaben: „Noch nicht beurteilbar“ (SCRUM-269).
  const signals = [...hints, ...infos];
  const signalStage = stageFromSignals(signals);
  const coverage = loadCoverage(items, todayStr, ({ event, rating }) => !!rating && sessionExposure(event, rating)?.source === 'estimated');
  const status = loadStatusOf(signalStage, coverage);
  const reasons = signals.map((signal) => signal.label);
  const fallbackReason = status === 'insufficient' ? coverage.issueText : 'Kein Warnhinweis in den erfassten Daten';

  // Verfügbarkeit: getrennt von der Belastung. Eine heute laufende eingetragene Verletzung zählt wie der Status „Verletzt“.
  const injuredNow = player.status === 'Verletzt' || isInjuryAbsence(activeAbsenceOn(absences, todayStr));
  const availability = injuredNow ? AVAILABILITY.verletzt : player.status === 'Angeschlagen' ? AVAILABILITY.angeschlagen : AVAILABILITY.fit;

  return {
    status,
    signalStage,
    level: LOAD_STATUS[status].label,
    meaning: LOAD_STATUS[status].meaning,
    action: status === 'insufficient' ? insufficientAction(coverage) : LOAD_STATUS[status].action,
    signals,
    reasons,
    reason: reasons.join(' · ') || fallbackReason,
    coverage,
    load: roundGrade(acute),
    baseline: roundGrade(baseline),
    fatigue: Math.round(current?.fatigue ?? 0),
    fitness: Math.round(current?.fitness ?? 0),
    form: Math.round(current?.form ?? 0) || 0,
    ratio: ratio === null ? null : roundGrade(ratio),
    weeksWithLoad,
    spike: spikeHint,
    recentEvents: past.filter((item) => item.ago <= 27).length,
    availability,
    flaggedMeasurementDates,
  };
}

/** Kurzform der Kennzeichnung (gleicher Wortlaut wie im Reife-Kompass). */
export const MEASUREMENT_CHECK_LABEL = 'Einordnung unsicher – Messung prüfen';

/** „Einordnung unsicher – Messung prüfen (Messung vom 01.10.2026 zur Prüfung markiert)“ */
export function measurementCheckText(dates: readonly string[]): string {
  const days = dates.map(formatDate).join(' und ');
  return `${MEASUREMENT_CHECK_LABEL} (${dates.length === 1 ? 'Messung' : 'Messungen'} vom ${days} zur Prüfung markiert)`;
}
