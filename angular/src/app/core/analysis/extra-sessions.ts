/**
 * Zusätzliche Einheiten außerhalb dieses Teams (SCRUM-274, PO-Antworten 15.12.2026): Auswahl- oder Stützpunkttraining,
 * Schule, ein zweites Team, Senioren. Schlank erfasst: Datum, Art (Training/Spiel), echte Minuten und die Anstrengung
 * 0–10 (gleiche Skala wie nach einem Termin); kein GPS, kein Befinden, kein Freitext.
 *
 * Gespeichert unter `teams/{teamId}/players/{playerId}/extraSessions/{sessionId}`:
 * { playerId, date, kind, minutes, exertion, setting, originTeamId, originEventId, by, byUid, createdAt, updatedAt }
 * - Eintragen: Trainer des Teams und der Spieler bzw. die Eltern über das Spielerkonto. Sehen: alle Trainer des Teams
 *   und der eigene Spieler bzw. die eigenen Eltern (firestore.rules).
 * - Einwilligung (PO-Antwort 4): wie Gesundheitsdaten – bei widerrufener Einwilligung wird nichts gespeichert und nichts
 *   angezeigt oder mitgerechnet; der Trainer kann vorhandene Einträge nur noch löschen. Fremde Vereine nur mit
 *   dokumentierter Einwilligung.
 * - Ursprung/ID: jede Einheit hat ihre Dokument-ID und `by` (wer eingetragen hat). Übernimmt ein Spieler eine Einheit
 *   aus seinem anderen TeamKompass-Team, trägt sie zusätzlich `originTeamId`/`originEventId`, und die Dokument-ID ist
 *   `{originTeamId}__{originEventId}` – dieselbe Einheit kann so in einem Team nur einmal gespeichert sein.
 *
 * Doppelerfassungen ({@link accountExtraSessions}) zählen nur einmal: dieselbe Ursprungs-Einheit, oder zwei Einträge am
 * selben Tag mit gleicher Art und gleichem Rahmen (z. B. Trainer und Spieler tragen dasselbe Stützpunkttraining ein).
 * Reine Funktionen ohne Angular/Firebase; Tests in extra-sessions.spec.ts.
 */
import { type Player, isConsentRevoked } from '../player/player';
import { addDays, isIsoDate } from '../shared/dates';
import type { HardSessionEvent } from './hard-sessions';
import type { DatedLoad } from './load-curve';

export const EXTRA_SESSION_KINDS = ['training', 'match'] as const;
export type ExtraSessionKind = (typeof EXTRA_SESSION_KINDS)[number];
export const EXTRA_SESSION_KIND_LABELS: Readonly<Record<ExtraSessionKind, string>> = { training: 'Training', match: 'Spiel' };

/** Rahmen der Einheit (feste Liste, kein Freitext). Gleiche Liste in firestore.rules (extraSessionOk). */
export const EXTRA_SESSION_SETTINGS = ['selection', 'second-team', 'school', 'senior', 'other'] as const;
export type ExtraSessionSetting = (typeof EXTRA_SESSION_SETTINGS)[number];
export const EXTRA_SESSION_SETTING_LABELS: Readonly<Record<ExtraSessionSetting, string>> = {
  selection: 'Auswahl / Stützpunkt',
  'second-team': 'Zweites Team',
  school: 'Schule / Schul-AG',
  senior: 'Senioren / Herren',
  other: 'Sonstiges',
};

/** Wer eingetragen hat (Rolle des Kontos). */
export const EXTRA_SESSION_AUTHORS = ['trainer', 'player', 'parent'] as const;
export type ExtraSessionAuthor = (typeof EXTRA_SESSION_AUTHORS)[number];

/** Echte Minuten je Einheit: 1 bis 300 (wie die längste Trainingsdauer). Gleiche Grenze in firestore.rules. */
export const EXTRA_MINUTES_MAX = 300;
/**
 * So weit zurück lädt die Teamübersicht Einheiten (SCRUM-463), für alle Spieler mit je einem Abo. Die automatischen
 * Hinweise werten 28 Protokolltage aus, „Wachstum und Belastung“ davor bis zur jüngsten Messung (90 Tage), und jeder Tag
 * braucht seine 13 Wochen Vorlauf (letzte 7 Tage + 12 Wochen persönliche Baseline): 28 + 90 + 91. Mit einem kürzeren
 * Fenster begänne die Last außerhalb des Teams mittendrin und sähe wie ein Belastungssprung aus.
 */
export const EXTRA_SESSIONS_WINDOW_DAYS = 209;
/** Ein Datum darf höchstens so viele Tage in der Zukunft liegen (Zeitzonen-Spielraum; geplant wird hier nichts). */
export const EXTRA_FUTURE_DAYS = 0;

export interface ExtraSession {
  readonly id: string;
  readonly playerId: string;
  /** ISO-Datum (JJJJ-MM-TT). */
  readonly date: string;
  readonly kind: ExtraSessionKind;
  /** Echte Minuten (1–300). */
  readonly minutes: number;
  /** Anstrengung 0–10 (gleiche Skala wie nach einem Termin). */
  readonly exertion: number;
  readonly setting: ExtraSessionSetting;
  /** Übernommen aus einem anderen TeamKompass-Team: dessen Team- und Termin-ID; sonst null. */
  readonly originTeamId: string | null;
  readonly originEventId: string | null;
  readonly by: ExtraSessionAuthor;
  readonly byUid: string;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
}

/** Was im Formular eingegeben wird. */
export interface ExtraSessionInput {
  readonly date: string;
  readonly kind: ExtraSessionKind;
  readonly minutes: number;
  readonly exertion: number;
  readonly setting: ExtraSessionSetting;
  readonly originTeamId?: string | null;
  readonly originEventId?: string | null;
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (value && typeof (value as { toDate?: unknown }).toDate === 'function') return (value as { toDate: () => Date }).toDate();
  if (typeof value === 'string' && value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

const intIn = (value: unknown, min: number, max: number) => (Number.isInteger(value) && (value as number) >= min && (value as number) <= max ? (value as number) : null);
const oneOf = <T extends string>(list: readonly T[], value: unknown): T | null => (list.includes(value as T) ? (value as T) : null);
const idOrNull = (value: unknown) => (typeof value === 'string' && value.length > 0 && value.length <= 100 ? value : null);

/** Dokument → Einheit; unvollständige oder unplausible Dokumente → null (zählen nicht). */
export function extraSessionFromDoc(id: string, data: Readonly<Record<string, unknown>>): ExtraSession | null {
  const date = typeof data['date'] === 'string' && isIsoDate(data['date']) ? data['date'] : null;
  const kind = oneOf(EXTRA_SESSION_KINDS, data['kind']);
  const minutes = intIn(data['minutes'], 1, EXTRA_MINUTES_MAX);
  const exertion = intIn(data['exertion'], 0, 10);
  const setting = oneOf(EXTRA_SESSION_SETTINGS, data['setting']);
  const by = oneOf(EXTRA_SESSION_AUTHORS, data['by']);
  if (date === null || kind === null || minutes === null || exertion === null || setting === null || by === null) return null;
  const originTeamId = idOrNull(data['originTeamId']);
  const originEventId = idOrNull(data['originEventId']);
  const hasOrigin = originTeamId !== null && originEventId !== null;
  return {
    id,
    playerId: typeof data['playerId'] === 'string' ? data['playerId'] : '',
    date,
    kind,
    minutes,
    exertion,
    setting,
    originTeamId: hasOrigin ? originTeamId : null,
    originEventId: hasOrigin ? originEventId : null,
    by,
    byUid: typeof data['byUid'] === 'string' ? data['byUid'] : '',
    createdAt: toDate(data['createdAt']),
    updatedAt: toDate(data['updatedAt']),
  };
}

/** Dokument-ID einer übernommenen Einheit (eine Ursprungs-Einheit = ein Dokument je Spieler); ohne Ursprung null. */
export function originSessionId(originTeamId: string | null | undefined, originEventId: string | null | undefined): string | null {
  return originTeamId && originEventId ? `${originTeamId}__${originEventId}` : null;
}

/**
 * Felder für ein neues Dokument (ohne `createdAt`/`updatedAt`, die setzt die Zugriffsklasse als Server-Zeitpunkt).
 * Beim Korrigieren bleiben `by`/`byUid` des ersten Eintrags (siehe Zugriffsklasse).
 */
export function docFromExtraSession(playerId: string, input: ExtraSessionInput, by: ExtraSessionAuthor, byUid: string): Record<string, unknown> {
  const hasOrigin = !!input.originTeamId && !!input.originEventId;
  return {
    playerId,
    date: input.date,
    kind: input.kind,
    minutes: input.minutes,
    exertion: input.exertion,
    setting: input.setting,
    originTeamId: hasOrigin ? input.originTeamId : null,
    originEventId: hasOrigin ? input.originEventId : null,
    by,
    byUid,
  };
}

/**
 * Prüft die Eingabe wie die Regeln; Fehlertext in Alltagssprache oder null. `today` = heutiger Kalendertag (ISO).
 */
export function extraSessionInputError(input: Partial<ExtraSessionInput>, today: string): string | null {
  if (!input.date || !isIsoDate(input.date)) return 'Bitte ein Datum wählen.';
  if (input.date > addDays(today, EXTRA_FUTURE_DAYS)) return 'Bitte nur Einheiten eintragen, die schon stattgefunden haben.';
  if (!oneOf(EXTRA_SESSION_KINDS, input.kind)) return 'Bitte wählen: Training oder Spiel.';
  if (!oneOf(EXTRA_SESSION_SETTINGS, input.setting)) return 'Bitte wählen, wo die Einheit war.';
  if (intIn(input.minutes, 1, EXTRA_MINUTES_MAX) === null) return `Bitte die echten Minuten eintragen (1 bis ${EXTRA_MINUTES_MAX}).`;
  if (intIn(input.exertion, 0, 10) === null) return 'Bitte die Anstrengung wählen (0 bis 10).';
  return null;
}

/** Belastung einer Einheit = echte Minuten × Anstrengung (0–10), wie bei Terminen des Teams. */
export function extraSessionLoad(session: Pick<ExtraSession, 'minutes' | 'exertion'>): number {
  return session.minutes * session.exertion;
}

/** Wie eine Einheit in die Gesamtbelastung eingeht. */
export interface ExtraSessionEntry {
  readonly session: ExtraSession;
  /** Zählt mit; `false` = Doppelerfassung (nur einmal gezählt). */
  readonly counted: boolean;
  /** Bei Doppelerfassung: die ID des Eintrags, der stattdessen zählt. */
  readonly duplicateOf: string | null;
  /** Warum doppelt: gleiche Ursprungs-Einheit oder gleicher Tag mit gleicher Art und gleichem Rahmen. */
  readonly duplicateReason: 'origin' | 'same-slot' | null;
}

const slotKey = (session: ExtraSession) => `${session.date}|${session.kind}|${session.setting}`;
const originKey = (session: ExtraSession) => originSessionId(session.originTeamId, session.originEventId);
const timeOf = (session: ExtraSession) => (session.updatedAt ?? session.createdAt)?.getTime() ?? Number.POSITIVE_INFINITY;

/**
 * Doppelerfassungen erkennen (SCRUM-274). Vorrang hat eine übernommene Einheit (mit Ursprung), dann der zuletzt
 * geänderte Eintrag (ein gerade offline gespeicherter ohne Server-Zeitpunkt gilt als neuester), dann die ID.
 * - Gleiche Ursprungs-Einheit (Team + Termin): zählt einmal.
 * - Ohne Ursprung: gleicher Tag, gleiche Art und gleicher Rahmen wie ein schon gezählter Eintrag → doppelt. Zwei
 *   übernommene Einheiten verschiedener Termine zählen dagegen beide (z. B. zwei Spiele an einem Turniertag).
 * Reihenfolge der Rückgabe: neueste Einheit zuerst.
 */
export function accountExtraSessions(sessions: readonly ExtraSession[]): ExtraSessionEntry[] {
  const ranked = [...sessions].sort(
    (a, b) => Number(!!originKey(b)) - Number(!!originKey(a)) || timeOf(b) - timeOf(a) || a.id.localeCompare(b.id),
  );
  const byOrigin = new Map<string, string>();
  const bySlot = new Map<string, string>();
  const entries = ranked.map((session): ExtraSessionEntry => {
    const origin = originKey(session);
    const slot = slotKey(session);
    if (origin) {
      const taken = byOrigin.get(origin);
      if (taken) return { session, counted: false, duplicateOf: taken, duplicateReason: 'origin' };
      byOrigin.set(origin, session.id);
      if (!bySlot.has(slot)) bySlot.set(slot, session.id);
      return { session, counted: true, duplicateOf: null, duplicateReason: null };
    }
    const taken = bySlot.get(slot);
    if (taken) return { session, counted: false, duplicateOf: taken, duplicateReason: 'same-slot' };
    bySlot.set(slot, session.id);
    return { session, counted: true, duplicateOf: null, duplicateReason: null };
  });
  return entries.sort((a, b) => b.session.date.localeCompare(a.session.date) || timeOf(b.session) - timeOf(a.session) || a.session.id.localeCompare(b.session.id));
}

/** Nur die Einheiten, die in die Gesamtbelastung eingehen (ohne Doppelerfassungen). */
export function countedExtraSessions(sessions: readonly ExtraSession[]): ExtraSession[] {
  return accountExtraSessions(sessions)
    .filter((entry) => entry.counted)
    .map((entry) => entry.session);
}

/** Eine Einheit außerhalb des Teams als Belastung (mit Anstrengung, für „zwei sehr harte Einheiten“). */
export interface ExtraLoad extends DatedLoad {
  readonly id: string;
  readonly kind: ExtraSessionKind;
  readonly setting: ExtraSessionSetting;
  readonly exertion: number;
  readonly minutes: number;
}

/**
 * Zusätzliche Einheiten, die in die Belastung eingehen: ohne Doppelerfassungen; bei widerrufener Einwilligung keine
 * (PO-Antwort 4: nicht anzeigen, nicht mitrechnen). `null` = nicht geladen bzw. nicht lesbar.
 */
export function extraLoads(player: Pick<Player, 'consentStatus'>, sessions: readonly ExtraSession[] | null): ExtraLoad[] {
  if (!sessions || isConsentRevoked(player)) return [];
  return countedExtraSessions(sessions).map((session) => ({
    id: session.id,
    date: session.date,
    load: extraSessionLoad(session),
    kind: session.kind,
    setting: session.setting,
    exertion: session.exertion,
    minutes: session.minutes,
  }));
}

/** Einheiten außerhalb des Teams für die Regel „zwei sehr harte Einheiten“ (ohne Uhrzeit: nur Kalendertage). */
export function extraHardEvents(extra: readonly ExtraLoad[]): HardSessionEvent[] {
  return extra.map((item) => ({ id: `extra:${item.id}`, type: item.kind === 'match' ? 'Spiel' : 'Training', date: item.date, exertion: item.exertion }));
}

/** Was in der Belastung steckt (`InjuryRisk.loadScope`): nur dieses Team, Einwilligung widerrufen oder alles Bekannte. */
export type LoadScope = 'team' | 'revoked' | 'known-total';

/** Wochenlast mit Aufteilung, wie sie die Belastungsampel liefert (`InjuryRisk`). */
export interface LoadShare {
  readonly load: number;
  readonly teamLoad: number;
  readonly extraLoad: number;
  readonly loadScope: LoadScope;
}

const amount = (value: number) => String(value).replace('.', ',');

/** Beschriftung der Wochenlast – ein Wortlaut für Profil, Belastungsprotokoll, Spielerprofil-PDF und Hinweise (SCRUM-463). */
export function loadWeekLabel(scope: LoadScope): string {
  return scope === 'known-total' ? 'Belastung letzte 7 Tage (alles Bekannte)' : 'Belastung letzte 7 Tage (nur dieses Team)';
}

/** „Termine dieses Teams 450 · außerhalb des Teams 480“; leer, wenn nur die Termine dieses Teams zählen. */
export function loadSplitText(share: Omit<LoadShare, 'load'>): string {
  return share.loadScope === 'known-total' ? `Termine dieses Teams ${amount(share.teamLoad)} · außerhalb des Teams ${amount(share.extraLoad)}` : '';
}

/** Alles in einer Zeile (Hinweise): „Belastung letzte 7 Tage (alles Bekannte): 930, davon Termine dieses Teams 450 · …“. */
export function loadWeekText(share: LoadShare): string {
  const split = loadSplitText(share);
  return `${loadWeekLabel(share.loadScope)}: ${amount(share.load)}${split ? `, davon ${split}` : ''}`;
}

/** Text zu einer Doppelerfassung, z. B. für die Liste. */
export function duplicateText(entry: ExtraSessionEntry): string {
  if (entry.counted) return '';
  return entry.duplicateReason === 'origin'
    ? 'Zählt nicht doppelt: dieselbe Einheit aus dem anderen Team ist schon eingetragen.'
    : 'Zählt nicht doppelt: am selben Tag ist schon eine Einheit mit gleicher Art und gleichem Rahmen eingetragen.';
}

/** Kurzbeschreibung einer Einheit: „Spiel · Auswahl / Stützpunkt · 60 Min. · Anstrengung 8 = 480“. */
export function extraSessionSummary(session: ExtraSession): string {
  return `${EXTRA_SESSION_KIND_LABELS[session.kind]} · ${EXTRA_SESSION_SETTING_LABELS[session.setting]} · ${session.minutes} Min. · Anstrengung ${session.exertion} = ${extraSessionLoad(session)}`;
}

/**
 * Hinweis zur Vollständigkeit (SCRUM-274): Die App kennt nur, was eingetragen ist – sie behauptet nie eine vollständige
 * Gesamtbelastung.
 */
export const EXTRA_SESSIONS_INCOMPLETE_TEXT =
  'Bekannte Gesamtbelastung: Termine dieses Teams plus die hier eingetragenen Einheiten außerhalb des Teams. Was nicht eingetragen ist, fehlt – die echte Belastung kann höher sein.';
export const EXTRA_SESSIONS_NOT_INCLUDED_TEXT =
  'Nur Termine dieses Teams – Einheiten außerhalb des Teams (Auswahl, Schule, zweites Team) sind hier nicht einbezogen.';
export const EXTRA_SESSIONS_REVOKED_TEXT =
  'Nur Termine dieses Teams – die Einwilligung ist widerrufen, eingetragene Einheiten außerhalb des Teams zählen nicht mehr.';
