/**
 * Sicherung einspielen (JSON-Export wieder importieren), Parität zur Live-App (SCRUM-28, Alt-App app.js,
 * Block BACKUP-IMPORT): gleiche strenge Dateiprüfung, gleiches Dateiformat, gleiche Schreibliste. Gleiche Kennungen
 * werden überschrieben, neue ergänzt, alles andere bleibt unangetastet – es wird nie etwas gelöscht.
 * Reine Funktionen ohne Datenbankzugriff. Sicherungen der Live-App und dieser App sind gegenseitig einspielbar.
 */
import { docFromLineup, lineupIsEmpty, normalizeLineup } from '../lineup/lineup';
import { docFromEvent, eventFromDoc } from '../events/event';
import { docFromOpponent, opponentFromDoc } from '../opponents/opponent';
import { docFromPlayer, playerFromDoc } from '../player/player';
import { docFromRating, ratingFromDoc } from '../ratings/rating';
import { SERVER_TIME, gradesDoc, valuesDoc } from '../ratings/player-view';
import { absenceFromDoc, docFromAbsence } from '../records/absence';
import { docFromFieldTest, fieldTestFromDoc, isFieldTestDoc } from '../records/field-test';
import { docFromMeasurement, measurementFromDoc } from '../records/measurement';
import { docFromMaturityInputs, hasMaturityData, maturityInputsFromDoc } from '../records/maturity';
import { docFromPlan, planFromDoc } from '../records/plan';
import { isConsentRevoked } from '../player/player';
import { complaintFromDoc, docFromComplaint } from '../self-report/complaint';
import { WELLNESS_FIELDS } from '../self-report/self-report';

type Doc = Record<string, unknown>;

const BACKUP_ID_PATTERN = /^[A-Za-z0-9_.-]{1,128}$/;
const GROUPS = ['developmentPlans', 'absences', 'measurements'] as const;
/** Angaben des Spielers nach einem Termin (SCRUM-138); eingespielt werden nur fehlende (siehe planReports). */
const REPORT_GROUPS = ['selfReports', 'wellness'] as const;

/** Höchstgröße der Datei (eine Sicherung eines Teams ist weit kleiner); schützt den Browser vor Fehlgriffen. */
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

/** Erlaubte Dokument-Kennung (wie Live-App): keine Pfadzeichen, kein `.`/`..`, keine reservierten `__x__`-Namen. */
export function isBackupId(id: unknown): id is string {
  return typeof id === 'string' && BACKUP_ID_PATTERN.test(id) && id !== '.' && id !== '..' && !/^__.*__$/.test(id);
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export type BackupCheck = { readonly ok: true } | { readonly ok: false; readonly error: string };

/** Prüft eine eingelesene Datei streng. Eine falsche Datei darf nie etwas verändern und fällt nie auf Beispieldaten zurück. */
export function validateBackup(raw: unknown): BackupCheck {
  const fail = (error: string): BackupCheck => ({ ok: false, error });
  if (!isObject(raw)) return fail('Die Datei ist kein TeamKompass-Export.');
  if (!Array.isArray(raw['players']) || !Array.isArray(raw['events'])) return fail('In der Datei fehlen Spieler oder Events – sie stammt nicht aus „Daten exportieren“.');
  if (!raw['players'].length) return fail('Die Datei enthält keine Spieler.');
  for (const player of raw['players'] as unknown[]) {
    if (!isObject(player) || !isBackupId(player['id']) || typeof player['name'] !== 'string') return fail('Mindestens ein Spieler in der Datei ist unvollständig oder hat eine ungültige ID.');
  }
  for (const event of raw['events'] as unknown[]) {
    if (!isObject(event) || !isBackupId(event['id'])) return fail('Mindestens ein Event in der Datei ist unvollständig oder hat eine ungültige ID.');
    for (const key of ['ratings', 'privateNotes'] as const) {
      const map = event[key];
      if (map === undefined) continue;
      const valid = isObject(map) && Object.keys(map).every(isBackupId) && Object.values(map).every((value) => (key === 'ratings' ? isObject(value) : typeof value === 'string'));
      if (!valid) return fail('Mindestens ein Event enthält ungültige Bewertungen.');
    }
  }
  for (const name of GROUPS) {
    const group = raw[name];
    if (group === undefined) continue;
    const message = 'Die Datei enthält ungültige Förderpläne, Abwesenheiten oder Messungen.';
    if (!isObject(group)) return fail(message);
    for (const [playerId, items] of Object.entries(group)) {
      if (!isBackupId(playerId) || !Array.isArray(items) || items.some((item) => !isObject(item) || (item['id'] !== undefined && !isBackupId(item['id'])))) return fail(message);
    }
  }
  for (const name of REPORT_GROUPS) {
    const group = raw[name];
    if (group === undefined) continue;
    const valid =
      isObject(group) &&
      Object.entries(group).every(([playerId, items]) => isBackupId(playerId) && Array.isArray(items) && items.every((item) => isObject(item) && isBackupId(item['id'])));
    if (!valid) return fail('Die Datei enthält ungültige Angaben zu Anstrengung oder Befinden.');
  }
  const maturity = raw['maturity'];
  if (maturity !== undefined && !(isObject(maturity) && Object.entries(maturity).every(([playerId, doc]) => isBackupId(playerId) && isObject(doc)))) {
    return fail('Die Datei enthält ungültige Angaben für den Reife-Kompass.');
  }
  const opponents = raw['opponents'];
  if (opponents !== undefined && (!Array.isArray(opponents) || opponents.some((item) => !isObject(item) || (item['id'] !== undefined && !isBackupId(item['id']))))) {
    return fail('Die Datei enthält ungültige Gegner.');
  }
  return { ok: true };
}

export interface BackupEvent {
  readonly id: string;
  readonly meta: Doc;
  readonly ratings: Readonly<Record<string, Doc>>;
  readonly privateNotes: Readonly<Record<string, string>>;
}

/** Geprüfte und in das Datenbankformat gebrachte Sicherung (jedes Dokument trägt seine `id`). */
export interface Backup {
  readonly players: readonly Doc[];
  readonly events: readonly BackupEvent[];
  readonly developmentPlans: Readonly<Record<string, readonly Doc[]>>;
  readonly absences: Readonly<Record<string, readonly Doc[]>>;
  readonly measurements: Readonly<Record<string, readonly Doc[]>>;
  readonly opponents: readonly Doc[];
  /** Angaben für den Reife-Kompass je Spieler (SCRUM-280); bei widerrufener Einwilligung ohne Größen der Eltern. */
  readonly maturity: Readonly<Record<string, Doc>>;
  /**
   * Anstrengung und Befinden (SCRUM-138) so, wie sie in der Datei stehen (Rohdokumente je Spieler). Was davon
   * eingespielt werden darf, entscheidet planReports (Regeln: nur fehlende, nur wie vom Spieler gespeichert).
   */
  readonly selfReports: Readonly<Record<string, readonly Doc[]>>;
  readonly wellness: Readonly<Record<string, readonly Doc[]>>;
  /** Nur gesetzt, wenn die Datei eine nicht leere Startelf enthält (wie Live-App: sonst bleibt die bestehende). */
  readonly lineup: Doc | null;
}

/**
 * Bringt eine (bereits geprüfte) Datei in das Datenbankformat: über dieselben Lese-/Schreibfunktionen wie die übrige App,
 * damit auch ältere Felder der Live-App sauber ankommen. Förderpläne, Abwesenheiten und Messungen von Spielern, die nicht
 * in der Datei stehen, werden wie in der Live-App verworfen. Fehlende Kennungen werden neu vergeben.
 */
export function parseBackup(raw: Record<string, unknown>, today: string, newId: () => string = () => crypto.randomUUID()): Backup {
  const list = (value: unknown): Doc[] => (Array.isArray(value) ? (value as Doc[]) : []);
  const idOf = (doc: Doc, prefix: string) => (typeof doc['id'] === 'string' ? doc['id'] : `${prefix}${newId()}`);
  const players = list(raw['players']).map((doc) => docFromPlayer(playerFromDoc(String(doc['id']), doc)));
  const playerIds = new Set(players.map((player) => String(player['id'])));
  const events: BackupEvent[] = list(raw['events']).map((doc) => {
    const id = String(doc['id']);
    const ratings: Record<string, Doc> = {};
    for (const [playerId, rating] of Object.entries((doc['ratings'] as Record<string, Doc> | undefined) ?? {})) ratings[playerId] = docFromRating(ratingFromDoc(rating));
    return { id, meta: docFromEvent(eventFromDoc(id, doc)), ratings, privateNotes: { ...((doc['privateNotes'] as Record<string, string> | undefined) ?? {}) } };
  });
  const group = (name: (typeof GROUPS)[number], prefix: string, convert: (id: string, data: Doc) => Doc): Record<string, Doc[]> => {
    const result: Record<string, Doc[]> = {};
    for (const [playerId, items] of Object.entries((raw[name] as Record<string, unknown> | undefined) ?? {})) {
      if (playerIds.has(playerId)) result[playerId] = list(items).map((item) => convert(idOf(item, prefix), item));
    }
    return result;
  };
  const lineup = normalizeLineup(raw['lineup'], playerIds);
  const revoked = new Set(list(raw['players']).filter((doc) => isConsentRevoked(playerFromDoc(String(doc['id']), doc))).map((doc) => String(doc['id'])));
  const maturity: Record<string, Doc> = {};
  for (const [playerId, doc] of Object.entries((raw['maturity'] as Record<string, Doc> | undefined) ?? {})) {
    if (!playerIds.has(playerId)) continue;
    let inputs = maturityInputsFromDoc(doc);
    // Widerruf (SCRUM-252): die Regeln lassen dann keine Größen der Eltern mehr zu; Geschlecht und Häkchen bleiben.
    if (revoked.has(playerId)) inputs = { ...inputs, motherHeight: null, fatherHeight: null, motherHeightSource: null, fatherHeightSource: null };
    if (hasMaturityData(inputs)) maturity[playerId] = docFromMaturityInputs(playerId, inputs, inputs.updatedAt ?? '');
  }
  const reports = (name: (typeof REPORT_GROUPS)[number]): Record<string, Doc[]> => {
    const result: Record<string, Doc[]> = {};
    for (const [playerId, items] of Object.entries((raw[name] as Record<string, unknown> | undefined) ?? {})) {
      if (playerIds.has(playerId) && list(items).length) result[playerId] = list(items);
    }
    return result;
  };
  return {
    players,
    events,
    developmentPlans: group('developmentPlans', 'dp', (id, data) => docFromPlan(planFromDoc(id, data, today))),
    absences: group('absences', 'ab', (id, data) => docFromAbsence(absenceFromDoc(id, data))),
    // Feldtests (SCRUM-263) liegen in derselben Sammlung wie die Messwerte und behalten ihr eigenes Format.
    measurements: group('measurements', 'me', (id, data) => (isFieldTestDoc(data) ? { id, ...docFromFieldTest(fieldTestFromDoc(id, data)) } : docFromMeasurement(measurementFromDoc(id, data, today)))),
    opponents: list(raw['opponents']).map((doc) => docFromOpponent(opponentFromDoc(idOf(doc, 'o'), doc))),
    maturity,
    selfReports: reports('selfReports'),
    wellness: reports('wellness'),
    lineup: lineupIsEmpty(lineup) ? null : docFromLineup(lineup),
  };
}

/** Was in der Datenbank schon liegt (Kennungen), um „neu“ und „wird überschrieben“ zu unterscheiden. */
export interface CurrentIds {
  readonly players: ReadonlySet<string>;
  readonly events: ReadonlySet<string>;
  readonly opponents: ReadonlySet<string>;
  readonly developmentPlans: ReadonlyMap<string, ReadonlySet<string>>;
  readonly absences: ReadonlyMap<string, ReadonlySet<string>>;
  readonly measurements: ReadonlyMap<string, ReadonlySet<string>>;
  /** Bestehende Reife-Angaben je Spieler (Rohdokument), um den Nachweis des Einverständnisses zu erhalten (SCRUM-280). */
  readonly maturity?: ReadonlyMap<string, Doc | null>;
  /** Anstrengung und Befinden in der Datenbank (SCRUM-280); fehlt = nichts vorhanden, keine Einwilligung widerrufen. */
  readonly reports?: ReportState;
}

/** Was zu Anstrengung und Befinden schon in der Datenbank liegt (SCRUM-280). */
export interface ReportState {
  /** Event-IDs je Spieler, zu denen es schon eine Angabe gibt (die bleibt, die Regeln lassen nur Anlegen zu). */
  readonly selfReports: ReadonlyMap<string, ReadonlySet<string>>;
  readonly wellness: ReadonlyMap<string, ReadonlySet<string>>;
  /** Spieler, deren Einwilligung in der Datenbank widerrufen ist: kein Befinden zurückspielen. */
  readonly revoked: ReadonlySet<string>;
}

export interface ReportDoc {
  readonly playerId: string;
  readonly eventId: string;
  readonly data: Doc;
}

/** Ergebnis von planReports: was eingespielt wird und was aus welchem Grund nicht. */
export interface ReportPlan {
  readonly selfReports: readonly ReportDoc[];
  readonly wellness: readonly ReportDoc[];
  /** Schon vorhanden: bleibt unverändert (die Angabe in der Datenbank ist mindestens so aktuell). */
  readonly kept: number;
  /** Befinden ohne dokumentierte oder mit widerrufener Einwilligung. */
  readonly withoutConsent: number;
  /** Passt nicht zu einem Termin der Datei mit Teilnahme (anwesend/eingeschränkt) oder ist unvollständig. */
  readonly unmatched: number;
}

export interface Split {
  readonly created: number;
  readonly overwritten: number;
}

export interface BackupSummary {
  readonly players: Split;
  readonly events: Split;
  readonly ratings: number;
  readonly opponents: Split;
  readonly plans: Split;
  readonly absences: Split;
  readonly measurements: Split;
  /** Reife-Angaben (SCRUM-280): ohne Nachweis des Einverständnisses der Eltern lassen die Regeln kein Einspielen zu. */
  readonly maturity: { readonly restorable: number; readonly skipped: number };
  /** Anstrengung und Befinden (SCRUM-280): neu angelegt bzw. aus welchem Grund nicht eingespielt. */
  readonly reports: { readonly selfReports: number; readonly wellness: number; readonly kept: number; readonly withoutConsent: number; readonly unmatched: number };
  readonly lineup: boolean;
}

function split(existing: ReadonlySet<string>, ids: readonly string[]): Split {
  const overwritten = ids.filter((id) => existing.has(id)).length;
  return { created: ids.length - overwritten, overwritten };
}

function splitGroups(existing: ReadonlyMap<string, ReadonlySet<string>>, groups: Readonly<Record<string, readonly Doc[]>>): Split {
  let created = 0;
  let overwritten = 0;
  for (const [playerId, items] of Object.entries(groups)) {
    const part = split(existing.get(playerId) ?? new Set(), items.map((item) => String(item['id'])));
    created += part.created;
    overwritten += part.overwritten;
  }
  return { created, overwritten };
}

/** Zählt für die Bestätigung, was die Sicherung neu anlegt und was sie überschreibt. */
export function summarizeBackup(current: CurrentIds, backup: Backup): BackupSummary {
  return {
    players: split(current.players, backup.players.map((player) => String(player['id']))),
    events: split(current.events, backup.events.map((event) => event.id)),
    ratings: backup.events.reduce((sum, event) => sum + Object.keys(event.ratings).length, 0),
    opponents: split(current.opponents, backup.opponents.map((opponent) => String(opponent['id']))),
    plans: splitGroups(current.developmentPlans, backup.developmentPlans),
    absences: splitGroups(current.absences, backup.absences),
    measurements: splitGroups(current.measurements, backup.measurements),
    maturity: {
      restorable: Object.keys(backup.maturity).filter((playerId) => canRestoreMaturity(backup.maturity[playerId], current.maturity?.get(playerId) ?? null)).length,
      skipped: Object.keys(backup.maturity).filter((playerId) => !canRestoreMaturity(backup.maturity[playerId], current.maturity?.get(playerId) ?? null)).length,
    },
    reports: (({ selfReports, wellness, ...rest }) => ({ selfReports: selfReports.length, wellness: wellness.length, ...rest }))(planReports(backup, current.reports)),
    lineup: backup.lineup !== null,
  };
}

const isDay = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/**
 * Reife-Angaben (SCRUM-190/252): Das Häkchen „Eltern sind einverstanden“ verlangt einen Nachweis (Tag, Konto). Die
 * Regeln lassen ein neu gesetztes Häkchen nur mit dem Konto des Schreibenden zu, ein bestehendes nur unverändert. Ohne
 * Nachweis in der Datei und ohne bestehenden Eintrag wird nichts erfunden – dann wird dieser Spieler nicht eingespielt.
 */
function canRestoreMaturity(doc: Doc, existing: Doc | null): boolean {
  if (doc['parentsConsent'] !== true) return true;
  return existing?.['parentsConsent'] === true || isDay(doc['parentsConsentDate']);
}

export function overwriteCount(summary: BackupSummary): number {
  return [summary.players, summary.events, summary.opponents, summary.plans, summary.absences, summary.measurements].reduce((sum, part) => sum + part.overwritten, 0);
}

/** Zeilen für die Zusammenfassung vor dem Einspielen, z. B. „Spieler: 2 neu, 1 wird aktualisiert“. */
export function summaryLines(summary: BackupSummary): string[] {
  const line = (label: string, part: Split) => (part.created || part.overwritten ? `${label}: ${part.created} neu, ${part.overwritten} werden aktualisiert` : '');
  return [
    line('Spieler', summary.players),
    line('Events', summary.events),
    `Bewertungen in den Events: ${summary.ratings}`,
    line('Gegner', summary.opponents),
    line('Förderpläne', summary.plans),
    line('Abwesenheiten', summary.absences),
    line('Messungen', summary.measurements),
    summary.maturity.restorable ? `Reife-Angaben: ${summary.maturity.restorable} Spieler` : '',
    summary.maturity.skipped ? `Reife-Angaben ohne Nachweis des Einverständnisses der Eltern: ${summary.maturity.skipped} Spieler werden nicht eingespielt (bitte im Profil neu eintragen)` : '',
    summary.reports.selfReports ? `Anstrengung nach Terminen: ${summary.reports.selfReports} fehlende Angaben werden wiederhergestellt` : '',
    summary.reports.wellness ? `Befinden nach Terminen: ${summary.reports.wellness} fehlende Angaben werden wiederhergestellt` : '',
    summary.reports.kept ? `Anstrengung/Befinden: ${summary.reports.kept} Angaben gibt es schon – sie bleiben unverändert` : '',
    summary.reports.withoutConsent
      ? `Befinden: ${summary.reports.withoutConsent} Angaben werden nicht eingespielt, weil keine dokumentierte Einwilligung vorliegt oder sie widerrufen ist`
      : '',
    summary.reports.unmatched ? `Anstrengung/Befinden: ${summary.reports.unmatched} Angaben passen nicht zu einem Termin mit Teilnahme und werden nicht eingespielt` : '',
    summary.lineup ? 'Startelf: wird aus der Sicherung übernommen' : '',
  ].filter(Boolean);
}

export interface BackupOperation {
  readonly path: readonly string[];
  readonly data: Doc;
  readonly merge: boolean;
  /** Einzeln und nach allen anderen schreiben (Anstrengung/Befinden, SCRUM-280). */
  readonly alone?: boolean;
}

const tookPart = (rating: Doc | undefined) => rating?.['attendance'] === 'present' || rating?.['attendance'] === 'limited';

/** Zeitpunkt aus der Datei (ISO-Text) als Datum; ungültig = null. */
function dateOf(value: unknown): Date | null {
  if (typeof value !== 'string' || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Wie die Regeln (inReportWindow): gespeichert ab Termintag 00:00 UTC minus 2 Stunden bis 47 Stunden danach. */
function inReportWindow(day: string, time: Date): boolean {
  const [year, month, dayOfMonth] = day.split('-').map(Number);
  const start = Date.UTC(year, month - 1, dayOfMonth);
  return time.getTime() >= start - 2 * 3600_000 && time.getTime() < start + 47 * 3600_000;
}

const scaleOrNull = (value: unknown, min: number, max: number): number | null | undefined =>
  value === undefined || value === null ? null : Number.isInteger(value) && (value as number) >= min && (value as number) <= max ? (value as number) : undefined;

/**
 * Anstrengung und Befinden zurückspielen (SCRUM-280, PO-Freigabe 07.12.2026). Spiegelt die Regeln, damit kein
 * Schreibvorgang abgelehnt wird: nur Angaben, die es in der Datenbank noch nicht gibt (bestehende bleiben); nur zu einem
 * Termin der Datei, bei dem der Spieler laut Datei anwesend/eingeschränkt war und mit dessen Datum; nur von Spieler oder
 * Eltern, mit gültigen Werten und dem ursprünglichen Zeitpunkt in der Frist. Befinden zusätzlich nur mit dokumentierter
 * Einwilligung in der Datei und ohne Widerruf in der Datenbank; Beschwerden nur mit Zusatz-Einwilligung (sonst entfallen sie).
 */
export function planReports(backup: Backup, current: ReportState | undefined, now: Date = new Date()): ReportPlan {
  const events = new Map(backup.events.map((event) => [event.id, event]));
  const players = new Map(backup.players.map((player) => [String(player['id']), player]));
  const result = { selfReports: [] as ReportDoc[], wellness: [] as ReportDoc[], kept: 0, withoutConsent: 0, unmatched: 0 };
  for (const kind of REPORT_GROUPS) {
    for (const [playerId, items] of Object.entries(backup[kind])) {
      const player = players.get(playerId);
      for (const item of items) {
        const eventId = String(item['id']);
        if (current?.[kind].get(playerId)?.has(eventId)) {
          result.kept++;
          continue;
        }
        if (kind === 'wellness' && (player?.['consentStatus'] !== 'granted' || current?.revoked.has(playerId))) {
          result.withoutConsent++;
          continue;
        }
        const event = events.get(eventId);
        const date = event?.meta['date'];
        const updatedAt = dateOf(item['updatedAt']);
        const fits =
          event !== undefined &&
          typeof date === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          item['date'] === date &&
          tookPart(event.ratings[playerId]) &&
          (item['by'] === 'player' || item['by'] === 'parent') &&
          updatedAt !== null &&
          updatedAt.getTime() <= now.getTime() &&
          inReportWindow(date, updatedAt);
        const base = { playerId, eventId, date, by: item['by'], updatedAt };
        if (kind === 'selfReports') {
          const exertion = scaleOrNull(item['exertion'], 0, 10);
          if (!fits || exertion === null || exertion === undefined) result.unmatched++;
          else result.selfReports.push({ playerId, eventId, data: { ...base, exertion } });
        } else {
          const values = Object.fromEntries(WELLNESS_FIELDS.map((field) => [field, scaleOrNull(item[field], 1, 7)]));
          if (!fits || Object.values(values).includes(undefined)) {
            result.unmatched++;
            continue;
          }
          // Beschwerden (SCRUM-273) nur mit Zusatz-Einwilligung im Spieler der Datei – sonst nicht zurückspielen.
          const complaint = player?.['complaintConsent'] === true ? docFromComplaint(complaintFromDoc(item)) : {};
          result.wellness.push({ playerId, eventId, data: { ...base, ...values, ...complaint } });
        }
      }
    }
  }
  return result;
}

/** Schreibliste: dieselben Dokumente und Felder wie die einzelnen Speichern-Funktionen der App (Pfade unterhalb von `teams/{teamId}`). */
export function backupOperations(
  backup: Backup,
  uid: string | null = null,
  options: { playerCopies?: boolean; existingMaturity?: ReadonlyMap<string, Doc | null>; reports?: ReportState; now?: Date } = {},
): BackupOperation[] {
  const copies = options.playerCopies ?? true;
  const ops: BackupOperation[] = [];
  for (const player of backup.players) {
    // Dokumentierte Einwilligung (SCRUM-245): Die Regeln verlangen beim Eintragen die UID des schreibenden Kontos –
    // beim Einspielen ist das der Trainer, der die Sicherung einspielt („consentBy“ aus der Sicherung bleibt).
    const data = uid && player['consentStatus'] === 'granted' ? { ...player, consentByUid: uid } : player;
    ops.push({ path: ['players', String(player['id'])], data, merge: true });
  }
  for (const event of backup.events) {
    ops.push({ path: ['events', event.id], data: event.meta, merge: true });
    for (const [playerId, rating] of Object.entries(event.ratings)) {
      ops.push({ path: ['events', event.id, 'ratings', playerId], data: { ...rating, playerId }, merge: true });
      // Kopien für die Spieleransicht (SCRUM-115) wie beim Speichern einer Bewertung; die Noten mit neuem Zeitpunkt.
      if (copies) {
        ops.push({ path: ['events', event.id, 'ratingValues', playerId], data: valuesDoc(playerId, rating), merge: false });
        ops.push({ path: ['events', event.id, 'ratingGrades', playerId], data: { ...gradesDoc(playerId, rating), ratedAt: SERVER_TIME }, merge: false });
      }
    }
    for (const [playerId, note] of Object.entries(event.privateNotes)) ops.push({ path: ['events', event.id, 'privateNotes', playerId], data: { playerId, note }, merge: true });
  }
  for (const name of GROUPS) {
    for (const [playerId, items] of Object.entries(backup[name])) {
      for (const item of items) ops.push({ path: ['players', playerId, name, String(item['id'])], data: { ...item, playerId }, merge: false });
    }
  }
  // Reife-Angaben (SCRUM-280): vollständig überschreiben wie beim Speichern im Profil. Den Nachweis des Einverständnisses
  // erzwingen die Regeln: war das Häkchen schon gesetzt, bleibt der bestehende Nachweis; sonst trägt sich der Trainer ein.
  for (const [playerId, maturity] of Object.entries(backup.maturity)) {
    const existing = options.existingMaturity?.get(playerId) ?? null;
    if (!canRestoreMaturity(maturity, existing)) continue;
    const data: Doc = { ...maturity };
    if (maturity['parentsConsent'] === true) {
      const keep = existing?.['parentsConsent'] === true;
      for (const key of ['parentsConsentDate', 'parentsConsentBy', 'parentsConsentByUid']) {
        if (keep) {
          if (existing![key] === undefined || existing![key] === null) delete data[key];
          else data[key] = existing![key];
        }
      }
      if (!keep && uid) data['parentsConsentByUid'] = uid;
    }
    ops.push({ path: ['players', playerId, 'maturity', 'parents'], data, merge: false });
  }
  // Anstrengung und Befinden (SCRUM-280): nur fehlende anlegen, mit Vermerk, wer wiederhergestellt hat. Einzeln und als
  // Letztes geschrieben (alone): die Regeln prüfen Event, Teilnahme und Spieler nach dem Einspielen (Lese-Limit je Vorgang).
  if (uid) {
    const plan = planReports(backup, options.reports, options.now);
    for (const [kind, items] of [['selfReports', plan.selfReports], ['wellness', plan.wellness]] as const) {
      for (const item of items) {
        ops.push({ path: ['players', item.playerId, kind, item.eventId], data: { ...item.data, restoredBy: uid, restoredAt: SERVER_TIME }, merge: false, alone: true });
      }
    }
  }
  for (const opponent of backup.opponents) ops.push({ path: ['opponents', String(opponent['id'])], data: opponent, merge: false });
  // Zusammenführen (merge): die je Spiel gespeicherten Aufstellungen im selben Dokument dürfen nicht verloren gehen.
  if (backup.lineup) ops.push({ path: ['meta', 'lineup'], data: backup.lineup, merge: true });
  return ops;
}
