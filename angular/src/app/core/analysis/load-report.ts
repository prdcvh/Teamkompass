/**
 * Belastungsprotokoll eines Spielers als druckbarer Bericht (SCRUM-139; PDF über „Drucken → Als PDF speichern“),
 * typischerweise für den Physio. Rechnet wie die Live-Apps (Alt-App app.js: `buildLoadReport`,
 * `loadReportHtml`) und baut auf der Belastungsrechnung aus SCRUM-137 ({@link injuryRisk}) auf.
 *
 * - Ohne „Verletzungs- und Befindensdaten einschließen“ enthält der Bericht keine Verletzungen, keine
 *   Abwesenheitsgründe und keine Verfügbarkeit; die Stufe wird dann ohne diese Daten gerechnet.
 * - Einheiten außerhalb des Teams (SCRUM-463) zählen wie im Profil mit und stehen in einer eigenen Tabelle. Für sie gilt
 *   dieselbe Einwilligung wie für Gesundheitsdaten (SCRUM-274, PO-Antwort 4): Ohne Häkchen oder bei Widerruf bleiben sie
 *   draußen, und der Bericht nennt die Belastung dann „nur dieses Team“.
 * - Die eigene Angabe zur Anstrengung (SCRUM-138) zählt wie im Profil statt des Trainerwerts, der Bericht kennzeichnet
 *   sie (SCRUM-499). Befindensfragen enthält er nicht.
 * - Den druckbaren Bericht baut `loadReportHtml` (load-report-html.ts); jeder Nutzertext wird maskiert (SCRUM-13).
 */
import type { TeamEvent } from '../events/event';
import type { Player } from '../player/player';
import type { EventRating } from '../profile/profile';
import type { Attendance } from '../ratings/rating';
import { type Absence, absenceTitle, activeAbsenceOn, isInjuryAbsence } from '../records/absence';
import type { Measurement } from '../records/measurement';
import { type GrowthHintLevel, STATUS_LABELS, growthHintLevel, growthPoints, hintRateAt, perMonth } from '../records/growth-velocity';
import { addDays, formatDate, isIsoDate } from '../shared/dates';
import { EXTRA_SESSION_KIND_LABELS, EXTRA_SESSION_SETTING_LABELS, type ExtraSession, type LoadShare, extraHardEvents, extraLoads } from './extra-sessions';
import { HARD_SESSIONS_CALENDAR_REASON, HARD_SESSIONS_REASON, hardSessionPairs } from './hard-sessions';
import { loadAvailability } from './load-availability';
import { type EstimateReason, type InjuryRisk, type LoadAvailability, duplicateSessions, injuryRisk, loadSpike, sessionExposure, sessionLoad } from './risk';
import { type LoadExplanation, loadExplanation } from './load-explanation';

export type LoadReportPeriod = '4' | '8' | '12' | 'custom';

export const LOAD_REPORT_PERIODS: readonly { readonly value: LoadReportPeriod; readonly label: string }[] = [
  { value: '4', label: 'Letzte 4 Wochen' },
  { value: '8', label: 'Letzte 8 Wochen' },
  { value: '12', label: 'Letzte 12 Wochen' },
  { value: 'custom', label: 'Eigener Zeitraum' },
];

const PERIOD_DAYS: Readonly<Record<Exclude<LoadReportPeriod, 'custom'>, number>> = { '4': 28, '8': 56, '12': 84 };
const MAX_DAYS = 366;

const ATTENDANCE_TEXT: Partial<Readonly<Record<Attendance, string>>> = {
  present: 'anwesend',
  limited: 'eingeschränkt',
  absent: 'gefehlt',
  excluded: 'nicht im Kader',
};

export type LoadReportRange = { readonly from: string; readonly to: string } | { readonly error: string };

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
export const comma = (value: number, digits = 0) => value.toFixed(digits).replace('.', ',');

/** Zeitraum: 4 (Standard), 8, 12 Wochen bis heute oder ein eigener Zeitraum (höchstens bis heute, höchstens ein Jahr). */
export function loadReportRange(period: LoadReportPeriod, from: string, to: string, today: string): LoadReportRange {
  if (period !== 'custom') return { from: addDays(today, -(PERIOD_DAYS[period] - 1)), to: today };
  if (!isIsoDate(from) || !isIsoDate(to)) return { error: 'Bitte Beginn und Ende des Zeitraums angeben.' };
  if (from > to) return { error: 'Der Beginn liegt nach dem Ende des Zeitraums.' };
  if (from > today) return { error: 'Der Zeitraum liegt in der Zukunft.' };
  const end = to > today ? today : to;
  if (days(from, end) + 1 > MAX_DAYS) return { error: 'Der Zeitraum darf höchstens ein Jahr lang sein.' };
  return { from, to: end };
}

export interface LoadReportRow {
  readonly date: string;
  readonly type: string;
  readonly title: string;
  readonly attendance: string;
  /** Abwesenheitsgrund – nur mit Gesundheitsdaten. */
  readonly reason: string;
  readonly minutes: number | null;
  /**
   * Minuten geschätzt statt eingetragen (SCRUM-271): keine oder unplausible Minuten → geplante Dauer, bei „eingeschränkt“
   * 60 % davon. Der Bericht zeigt dann „geschätzt“ mit dem Grund ({@link minutesNote}).
   */
  readonly minutesEstimated: boolean;
  /** Grund der Schätzung als Text, z. B. „keine Minuten eingetragen“; leer bei eingetragenen Minuten. */
  readonly minutesNote: string;
  readonly exertion: number | null;
  /** Anstrengung ist die eigene Angabe (Spieler/Eltern), nicht der Trainerwert (SCRUM-499). */
  readonly selfExertion: boolean;
  readonly load: number | null;
  /** Doppelt eingetragen (SCRUM-454): Die Zeile bleibt sichtbar, zählt aber in keiner Summe (`load` null). */
  readonly duplicate: boolean;
}

export interface LoadReportWeek {
  readonly from: string;
  readonly to: string;
  /** Gesamte bekannte Belastung (Termine dieses Teams plus {@link extraLoad}). */
  readonly load: number;
  /** Davon Einheiten außerhalb des Teams (SCRUM-463). */
  readonly extraLoad: number;
  readonly sessions: number;
}

/** Eine Einheit außerhalb des Teams im Zeitraum (SCRUM-463), ohne Doppelerfassungen. */
export interface LoadReportExtra {
  readonly date: string;
  readonly kind: string;
  readonly setting: string;
  readonly minutes: number;
  readonly exertion: number;
  readonly load: number;
}

/**
 * Eine Größenmessung im Zeitraum mit der Rate, die die Belastungsampel an diesem Messtag gerechnet hätte (SCRUM-305):
 * Vergleich mit der jüngsten älteren Messung mit 90 bis 365 Tagen Abstand, sonst keine Rate.
 */
export interface LoadReportGrowth {
  /** Datum der Vergleichsmessung; null, wenn es keine passende gibt. */
  readonly from: string | null;
  readonly to: string;
  readonly fromHeight: number | null;
  readonly toHeight: number;
  /** cm/Monat (eine Nachkommastelle); null, wenn das Paar für keinen Hinweis zählt. */
  readonly perMonth: number | null;
  /** Hinweisstufe wie in der Belastungsampel (aus der ungerundeten Rate). */
  readonly level: GrowthHintLevel;
  /** Warum es keine Rate gibt (leer, wenn es eine gibt). */
  readonly note: string;
}

export interface LoadReportReturn {
  readonly kind: 'Verletzung' | 'Abwesenheit';
  readonly text: string;
  readonly from: string;
  readonly to: string;
  readonly returned: boolean;
}

export interface LoadReport {
  readonly teamName: string;
  readonly playerName: string;
  readonly playerNumber: number;
  readonly from: string;
  readonly to: string;
  readonly created: string;
  readonly createdBy: string;
  readonly includeHealth: boolean;
  /** Mindestens ein Termin bis zum Ende des Zeitraums rechnet mit der eigenen Angabe – auch einer davor, denn Stufe und Vergleich nutzen ihn (SCRUM-499). */
  readonly selfExertion: boolean;
  readonly assessment: Pick<InjuryRisk, 'level' | 'status' | 'meaning' | 'action' | 'reasons' | 'reason' | 'coverage' | 'trigger' | 'dataNotes' | 'rulesVersion' | 'signals' | 'loadScopeText'> & LoadShare & {
    /** Kurzfassung in Alltagssprache wie im Profil (SCRUM-276). */
    readonly explanation: LoadExplanation;
    readonly baseline: number;
    readonly fatigue: number;
    readonly fitness: number;
    readonly form: number;
    readonly availability: LoadAvailability | null;
  };
  readonly weeks: readonly LoadReportWeek[];
  readonly rows: readonly LoadReportRow[];
  readonly extras: readonly LoadReportExtra[];
  /** Nur Termine dieses Teams (Einheiten außerhalb: {@link extras}). `estimated`: Einheiten mit geschätzten Minuten (SCRUM-271). */
  readonly totals: { readonly sessions: number; readonly minutes: number; readonly load: number; readonly missed: number; readonly estimated: number };
  readonly markers: { readonly growth: readonly LoadReportGrowth[]; readonly returns: readonly LoadReportReturn[]; readonly recovery: readonly string[] };
}

export interface LoadReportInput {
  readonly teamName: string;
  readonly player: Player;
  readonly items: readonly EventRating[];
  readonly absences: readonly Absence[];
  readonly measurements: readonly Measurement[];
  /** Einheiten außerhalb des Teams, wie sie die Ansicht geladen hat; `null`/fehlt = nicht geladen (der Bericht sagt es). */
  readonly extraSessions?: readonly ExtraSession[] | null;
  readonly includeHealth: boolean;
  readonly from: string;
  readonly to: string;
  readonly today: string;
  readonly createdBy: string;
}

/**
 * Wer das Protokoll erstellen darf (PO-Entscheidung 20.10.2026): der Trainer für jeden Spieler, ein Spieler nur für sich
 * selbst. Eltern, Medizin-/Scout-Zugang und jede andere Rolle nicht – deshalb eine Positivliste.
 */
export function canCreateLoadReport(role: string | null, ownPlayerId: string | null, playerId: string): boolean {
  if (role === 'trainer') return true;
  return role === 'player' && !!ownPlayerId && ownPlayerId === playerId;
}

/** Häufigster Grund einer Schätzung; der Bericht nennt ihn nicht in jeder Zeile (steht in der Fußnote). */
export const NO_MINUTES_NOTE = 'keine Minuten eingetragen';

const ESTIMATE_NOTES: Readonly<Record<EstimateReason, string>> = {
  'no-minutes': NO_MINUTES_NOTE,
  'invalid-minutes': 'eingetragene Minuten unplausibel',
  'no-duration': 'Dauer des Termins fehlt, 90 Minuten angenommen',
};

/** Grund einer Schätzung als Text (SCRUM-271), z. B. „keine Minuten eingetragen“. */
export function estimateNote(reasons: readonly EstimateReason[]): string {
  return reasons.map((reason) => ESTIMATE_NOTES[reason]).join('; ');
}

export function buildLoadReport(input: LoadReportInput): LoadReport {
  const { player, from, includeHealth, today } = input;
  const asOf = input.to < today ? input.to : today;
  const past = input.items.filter((item) => isIsoDate(item.event.date) && item.event.date <= asOf);
  const absences = includeHealth ? input.absences : [];
  const extraSessions = includeHealth ? (input.extraSessions ?? null) : null;
  const extra = extraLoads(player, extraSessions).filter((item) => item.date <= asOf);
  const extraInRange = extra.filter((item) => item.date >= from).sort((a, b) => a.date.localeCompare(b.date));

  // Stufe zum Ende des Zeitraums; ohne Häkchen ohne Status, Verletzungen und Abwesenheiten gerechnet.
  const riskPlayer: Player = includeHealth ? player : { ...player, status: 'Fit', injuryUntil: '' };
  const risk = injuryRisk(riskPlayer, past, absences, input.measurements.filter((item) => item.date <= asOf), new Date(`${asOf}T12:00:00`), null, extraSessions);

  const { dropped } = duplicateSessions(past);
  const rows: LoadReportRow[] = past
    .filter((item) => item.event.date >= from && item.rating && ATTENDANCE_TEXT[item.rating.attendance])
    .sort((a, b) => a.event.date.localeCompare(b.event.date) || a.event.title.localeCompare(b.event.title))
    .map((item) => {
      const rating = item.rating!;
      const event: TeamEvent = item.event;
      const exposure = sessionExposure(event, rating);
      let reason = '';
      if (includeHealth && rating.attendance === 'absent') {
        const absence = activeAbsenceOn(absences, event.date);
        if (absence) reason = absenceTitle(absence);
        else if (
          player.status === 'Verletzt' &&
          (!player.injuredSince || event.date >= player.injuredSince) &&
          (!player.injuryUntil || event.date <= player.injuryUntil)
        ) {
          reason = 'Verletzt';
        }
      }
      return {
        date: event.date,
        type: event.type === 'Spiel' ? 'Spiel' : 'Training',
        title: event.title,
        attendance: ATTENDANCE_TEXT[rating.attendance]!,
        reason,
        minutes: exposure ? Math.round(exposure.minutes) : null,
        minutesEstimated: exposure?.source === 'estimated',
        minutesNote: exposure ? estimateNote(exposure.reasons) : '',
        exertion: exposure ? event.exertion : null,
        selfExertion: Boolean(exposure && item.selfExertion),
        load: exposure && !dropped.has(item) ? Math.round(sessionLoad(event, rating)) : null,
        duplicate: dropped.has(item),
      };
    });

  // Wochenverlauf: Wochen rückwärts ab dem Ende des Zeitraums; die erste Woche kann kürzer sein.
  const weeks: LoadReportWeek[] = [];
  for (let end = asOf; end >= from; end = addDays(end, -7)) {
    const start = addDays(end, -6) < from ? from : addDays(end, -6);
    const inWeek = rows.filter((row) => row.load !== null && row.date >= start && row.date <= end);
    const extraWeek = extraInRange.filter((item) => item.date >= start && item.date <= end);
    const extraLoad = extraWeek.reduce((sum, item) => sum + item.load, 0);
    weeks.unshift({ from: start, to: end, load: inWeek.reduce((sum, row) => sum + (row.load ?? 0), 0) + extraLoad, extraLoad, sessions: inWeek.length + extraWeek.length });
  }

  // Erholungs-Hinweise: zwei sehr harte Einheiten (≥ 7) innerhalb von 48 Stunden; Belastungsspitze je Woche wie die Ampel.
  const recovery: string[] = [];
  const hardEvents = past.filter((item) => item.event.date >= from && item.rating && ATTENDANCE_TEXT[item.rating.attendance] && (item.rating.attendance === 'present' || item.rating.attendance === 'limited')).map((item) => item.event);
  for (const pair of hardSessionPairs([...hardEvents, ...extraHardEvents(extraInRange)])) {
    const dates = `${formatDate(pair.first.date)} und ${formatDate(pair.second.date)}`;
    recovery.push(pair.basis === 'hours' ? `${HARD_SESSIONS_REASON} (${dates})` : `${HARD_SESSIONS_CALENDAR_REASON} (${dates})`);
  }
  // Belastungsspitze je Woche (SCRUM-249): dieselbe Rechnung wie die Ampel ({@link loadSpike}: Müdigkeit / Fitness mit beiden
  // Schutzregeln), für jeden Tag der Woche gerechnet; genannt wird der Tag mit dem höchsten Verhältnis.
  for (const week of weeks) {
    let peak: { ratio: number; date: string } | null = null;
    for (let day = week.from; day <= week.to; day = addDays(day, 1)) {
      const spike = loadSpike(past, day, extra);
      if (spike.spikeHint && spike.ratio !== null && (!peak || spike.ratio > peak.ratio)) peak = { ratio: spike.ratio, date: day };
    }
    if (peak) {
      recovery.push(`Belastungsspitze in der Woche ${formatDate(week.from)}–${formatDate(week.to)} (Müdigkeit ${comma(peak.ratio, 1)}-fach der Fitness, am ${formatDate(peak.date)})`);
    }
  }

  // Wachstum (SCRUM-305): je Größenmessung im Zeitraum die Rate, die die Belastungsampel an diesem Tag gerechnet hätte –
  // gleiche Regel wie Ampel und Profil (90 bis 365 Tage Abstand), keine Hochrechnung aus Messungen kurz hintereinander.
  const points = growthPoints(input.measurements.filter((item) => item.date <= asOf));
  const validPoints = points.filter((point) => point.quality !== 'flagged');
  const growth: LoadReportGrowth[] = points
    .filter((point) => point.date >= from)
    .map((point) => {
      if (point.quality === 'flagged') {
        return { from: null, to: point.date, fromHeight: null, toHeight: point.height, perMonth: null, level: null, note: STATUS_LABELS.flagged };
      }
      const hint = hintRateAt(validPoints, point);
      const base = { to: point.date, toHeight: point.height, from: hint.interval?.from.date ?? null, fromHeight: hint.interval?.from.height ?? null };
      if (hint.rate === null) {
        const first = !validPoints.some((other) => other.date < point.date);
        const note = hint.interval
          ? STATUS_LABELS[hint.interval.status]
          : first
            ? 'erste Messung, Ausgangswert'
            : 'zu kurz für eine Rate (keine ältere Messung mit 90 bis 365 Tagen Abstand)';
        return { ...base, perMonth: null, level: null, note };
      }
      const monthly = perMonth(hint.rate);
      return { ...base, perMonth: Math.round(monthly * 10) / 10, level: growthHintLevel(monthly), note: '' };
    });

  // Rückkehr nach Verletzung/Abwesenheit: Einträge, die den Zeitraum berühren (nur mit Häkchen).
  const returns: LoadReportReturn[] = absences
    .filter((item) => item.from && item.from <= asOf && (!item.to || item.to >= from))
    .sort((a, b) => a.from.localeCompare(b.from))
    .map((item) => ({
      kind: isInjuryAbsence(item) ? 'Verletzung' : 'Abwesenheit',
      text: absenceTitle(item),
      from: item.from,
      to: item.to,
      returned: Boolean(item.to && item.to >= from && item.to < asOf),
    }));
  if (includeHealth && player.status === 'Verletzt' && player.injuryUntil && player.injuryUntil >= from && !returns.some((item) => item.kind === 'Verletzung' && item.to === player.injuryUntil)) {
    returns.push({ kind: 'Verletzung', text: 'Verletzt (laut Spielerstatus)', from: '', to: player.injuryUntil, returned: player.injuryUntil < asOf });
  }

  return {
    teamName: input.teamName,
    playerName: player.name,
    playerNumber: player.number,
    from,
    to: asOf,
    created: today,
    createdBy: input.createdBy,
    includeHealth,
    selfExertion: past.some((item) => item.selfExertion),
    assessment: {
      level: risk.level,
      status: risk.status,
      meaning: risk.meaning,
      action: risk.action,
      reasons: risk.reasons,
      reason: risk.reason,
      coverage: risk.coverage,
      trigger: risk.trigger,
      dataNotes: risk.dataNotes,
      rulesVersion: risk.rulesVersion,
      signals: risk.signals,
      explanation: loadExplanation(risk),
      load: risk.load,
      teamLoad: risk.teamLoad,
      extraLoad: risk.extraLoad,
      loadScope: risk.loadScope,
      loadScopeText: risk.loadScopeText,
      baseline: Math.round(risk.baseline),
      fatigue: risk.fatigue,
      fitness: risk.fitness,
      form: risk.form,
      // Immer der Stand von heute wie im Kader, auch wenn der Zeitraum früher endet; die Stufe gilt zum Ende des Zeitraums.
      availability: includeHealth ? loadAvailability(player, absences, today) : null,
    },
    weeks,
    rows,
    extras: extraInRange.map((item) => ({
      date: item.date,
      kind: EXTRA_SESSION_KIND_LABELS[item.kind],
      setting: EXTRA_SESSION_SETTING_LABELS[item.setting],
      minutes: item.minutes,
      exertion: item.exertion,
      load: item.load,
    })),
    totals: {
      sessions: rows.filter((row) => row.load !== null).length,
      minutes: rows.reduce((sum, row) => sum + (row.duplicate ? 0 : (row.minutes ?? 0)), 0),
      load: rows.reduce((sum, row) => sum + (row.load ?? 0), 0),
      missed: rows.filter((row) => row.attendance === 'gefehlt').length,
      estimated: rows.filter((row) => row.load !== null && row.minutesEstimated).length,
    },
    markers: { growth, returns, recovery },
  };
}
