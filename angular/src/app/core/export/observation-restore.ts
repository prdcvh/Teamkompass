/**
 * Wachstums-Prüfungen, Verhaltens- und Kompetenzbeobachtungen in der Datensicherung (SCRUM-411). Der Export enthält sie
 * (nur Trainer lesen sie); beim Einspielen gelten die Regeln (firestore.rules, growthReviews / behaviorObservations /
 * competenceObservations), die hier gespiegelt werden, damit kein Schreibvorgang abgelehnt wird:
 * - Es gibt nur „anlegen“, nie „ändern“: bestehende Einträge bleiben unverändert, es werden nur fehlende angelegt.
 * - Als Eintragender (`byUid`) schreiben die Regeln zwingend das schreibende Konto vor – das ist beim Einspielen der Trainer,
 *   der die Sicherung einspielt. Der Name der ursprünglich bewertenden Person (`by`) und alle Inhalte bleiben erhalten.
 * - Bei widerrufener Einwilligung (Datenbank oder Datei, SCRUM-416) wird nichts angelegt; in fremden Vereinen bei
 *   Wachstums-Prüfungen nur mit dokumentierter Einwilligung (Gesundheitsdaten).
 * - Wachstums-Prüfungen brauchen den Förderplan, Verhaltensbeobachtungen einen bestehenden Termin (oder keinen).
 * - Liegt der Termin inzwischen außerhalb des Beobachtungszeitraums (nachträglich verschoben), lehnen die Regeln den
 *   Bezug ab (SCRUM-408): Die Beobachtung wird dann ohne Termin angelegt, damit die Einschätzung nicht verloren geht.
 * - Gibt es den Termin einer Kompetenzbeobachtung weder in der Datei noch in der Datenbank (gelöscht), lehnen die Regeln
 *   den Bezug ab (SCRUM-492): Sie wird ebenfalls ohne Termin angelegt.
 * Reine Funktionen.
 */
import type { RawDoc } from '../firebase/types';
import type { PlayerRecordsApi } from '../firebase/player-records.api';
import type { Backup, BackupOperation } from './backup-import';
import type { RevokedConsent } from './revoked-consent';

type Doc = Record<string, unknown>;

/** Unterdaten je Spieler, die Export und Einspielen zusätzlich enthalten (SCRUM-411). */
export const OBSERVATION_GROUPS = ['growthReviews', 'behaviorObservations', 'competenceObservations'] as const;
export type ObservationGroup = (typeof OBSERVATION_GROUPS)[number];

/** Erlaubte Felder je Sammlung – wie in den Regeln (`hasOnly`), plus `playerId`. */
export const OBSERVATION_FIELDS: Readonly<Record<ObservationGroup, readonly string[]>> = {
  growthReviews: ['playerId', 'planId', 'hintKey', 'date', 'by', 'byUid', 'action', 'createdAt'],
  behaviorObservations: ['playerId', 'framework', 'criterionId', 'value', 'date', 'periodFrom', 'periodTo', 'opportunities', 'eventId', 'evidence', 'source', 'by', 'byUid', 'createdAt'],
  competenceObservations: ['playerId', 'framework', 'criterionId', 'value', 'date', 'occasion', 'eventId', 'position', 'source', 'note', 'by', 'byUid', 'createdAt'],
};

/** Nur die bekannten Felder eines Dokuments (für Export und Einlesen der Datei). */
export function observationDoc(raw: Doc, group: ObservationGroup): Doc {
  const doc: Doc = {};
  for (const field of OBSERVATION_FIELDS[group]) if (raw[field] !== undefined) doc[field] = raw[field];
  return doc;
}

/** Was zu diesen Unterdaten schon in der Datenbank liegt (Kennungen je Spieler), dazu Förderpläne und Termine. */
export interface ObservationState {
  readonly existing: Readonly<Record<ObservationGroup, ReadonlyMap<string, ReadonlySet<string>>>>;
  /** Förderpläne in der Datenbank je Spieler (Wachstums-Prüfungen hängen an einem Förderplan). */
  readonly plans: ReadonlyMap<string, ReadonlySet<string>>;
  /** Termine in der Datenbank: Kennung → Datum. */
  readonly events: ReadonlyMap<string, string>;
}

export interface ObservationDoc {
  readonly playerId: string;
  readonly id: string;
  readonly data: Doc;
}

/** Ergebnis von planObservations: was eingespielt wird und was aus welchem Grund nicht. */
export interface ObservationPlan {
  readonly docs: Readonly<Record<ObservationGroup, readonly ObservationDoc[]>>;
  /** Schon vorhanden: bleibt unverändert (die Regeln lassen nur Anlegen zu). */
  readonly kept: number;
  /** Einwilligung widerrufen bzw. (fremde Vereine, Wachstums-Prüfungen) nicht dokumentiert. */
  readonly withoutConsent: number;
  /** Passt nicht zu den Regeln (Förderplan oder Termin fehlt, ungültige Werte). */
  readonly unmatched: number;
  /** In `docs` enthalten, aber ohne Termin-Bezug, weil der Termin nicht (mehr) im Beobachtungszeitraum liegt. */
  readonly unlinked: number;
  /** Kompetenzbeobachtungen in `docs` ohne Termin-Bezug, weil es den Termin nicht (mehr) gibt (SCRUM-492). */
  readonly unlinkedCompetence: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const text = (value: unknown, min: number, max: number): value is string => typeof value === 'string' && value.length >= min && value.length <= max;
const day = (value: unknown): value is string => typeof value === 'string' && DAY.test(value);
const int = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const orNull = (value: unknown) => (value === undefined ? null : value);

interface Context {
  readonly uid: string;
  readonly planIds: ReadonlySet<string>;
  /** Kennung → Datum, wie es nach dem Einspielen in der Datenbank steht. */
  readonly eventDates: ReadonlyMap<string, string>;
}

/** Prüft ein Dokument wie die Regeln und gibt es mit dem Konto des Schreibenden zurück; ungültig = null. */
function clean(group: ObservationGroup, playerId: string, raw: Doc, context: Context): Doc | null {
  const d = observationDoc(raw, group);
  const common = text(d['by'], 0, 80) && text(d['createdAt'], 0, 40);
  const data = { ...d, playerId, byUid: context.uid };
  if (!common) return null;
  if (group === 'growthReviews') {
    const ok = typeof d['planId'] === 'string' && context.planIds.has(d['planId']) && text(d['hintKey'], 1, 300) && day(d['date']) && text(d['action'], 1, 400);
    return ok ? data : null;
  }
  if (group === 'behaviorObservations') {
    const eventId = orNull(d['eventId']);
    const evidence = d['evidence'] === undefined ? '' : d['evidence'];
    const ok =
      typeof d['framework'] === 'string' && /^anker-\d{1,3}$/.test(d['framework']) &&
      typeof d['criterionId'] === 'string' && /^[A-Za-z]{1,40}$/.test(d['criterionId']) &&
      int(d['value'], 1, 5) && day(d['date']) && day(d['periodFrom']) && day(d['periodTo']) &&
      d['periodFrom'] <= d['periodTo'] && d['periodTo'] <= d['date'] &&
      int(d['opportunities'], 1, 50) &&
      (eventId === null || (text(eventId, 1, 100) && context.eventDates.has(eventId))) &&
      text(evidence, 0, 300) && d['source'] === 'trainer';
    if (!ok) return null;
    const eventDate = typeof eventId === 'string' ? context.eventDates.get(eventId) : undefined;
    const inPeriod = eventDate !== undefined && eventDate >= (d['periodFrom'] as string) && eventDate <= (d['periodTo'] as string);
    return { ...data, eventId: inPeriod ? eventId : null, evidence };
  }
  const eventId = orNull(d['eventId']);
  const position = orNull(d['position']);
  const note = d['note'] === undefined ? '' : d['note'];
  const ok =
    typeof d['framework'] === 'string' && /^raster-\d{1,3}$/.test(d['framework']) &&
    typeof d['criterionId'] === 'string' && d['criterionId'].length <= 60 && /^[a-z]+\.[A-Za-z]+$/.test(d['criterionId']) &&
    int(d['value'], 1, 4) && day(d['date']) &&
    typeof d['occasion'] === 'string' && ['training', 'match', 'test', 'other'].includes(d['occasion']) &&
    (eventId === null || text(eventId, 1, 100)) &&
    (position === null || text(position, 1, 30)) &&
    text(note, 0, 300) && d['source'] === 'trainer';
  if (!ok) return null;
  return { ...data, eventId: typeof eventId === 'string' && context.eventDates.has(eventId) ? eventId : null, position, note };
}

/**
 * Welche dieser Unterdaten aus der Sicherung angelegt werden. `revoked`: Widerrufe aus der Datenbank (SCRUM-416);
 * der Status in der Datei zählt ebenfalls, weil das Einspielen ihn in die Datenbank schreibt.
 */
export function planObservations(backup: Backup, state: ObservationState | undefined, revoked: RevokedConsent | undefined, uid: string): ObservationPlan {
  const players = new Map(backup.players.map((player) => [String(player['id']), player]));
  // Termine der Datei werden vor den Beobachtungen geschrieben: ihr Datum gilt dann vor dem der Datenbank.
  const eventDates = new Map([...(state?.events ?? []), ...backup.events.map((event) => [event.id, String(event.meta['date'] ?? '')] as const)]);
  const docs: Record<ObservationGroup, ObservationDoc[]> = { growthReviews: [], behaviorObservations: [], competenceObservations: [] };
  let kept = 0;
  let withoutConsent = 0;
  let unmatched = 0;
  let unlinked = 0;
  let unlinkedCompetence = 0;
  for (const group of OBSERVATION_GROUPS) {
    for (const [playerId, items] of Object.entries(backup[group])) {
      const player = players.get(playerId);
      const planIds = new Set([...(backup.developmentPlans[playerId] ?? []).map((plan) => String(plan['id'])), ...(state?.plans.get(playerId) ?? [])]);
      for (const item of items) {
        const id = String(item['id']);
        if (state?.existing[group].get(playerId)?.has(id)) {
          kept++;
          continue;
        }
        const consent = player?.['consentStatus'];
        if (!player || revoked?.players.has(playerId) || consent === 'revoked' || (group === 'growthReviews' && revoked?.strictHealth && consent !== 'granted')) {
          withoutConsent++;
          continue;
        }
        const data = clean(group, playerId, item, { uid, planIds, eventDates });
        if (data) {
          docs[group].push({ playerId, id, data });
          if (group === 'behaviorObservations' && item['eventId'] && data['eventId'] === null) unlinked++;
          if (group === 'competenceObservations' && item['eventId'] && data['eventId'] === null) unlinkedCompetence++;
        } else unmatched++;
      }
    }
  }
  return { docs, kept, withoutConsent, unmatched, unlinked, unlinkedCompetence };
}

/** Alle drei Sammlungen eines Spielers lesen (Export; nur Trainer dürfen sie lesen). */
export async function readObservationDocs(api: Pick<PlayerRecordsApi, 'readPlayerRecords'>, playerId: string): Promise<Record<ObservationGroup, RawDoc[]>> {
  const [growthReviews, behaviorObservations, competenceObservations] = await Promise.all(OBSERVATION_GROUPS.map((group) => api.readPlayerRecords(playerId, group)));
  return { growthReviews, behaviorObservations, competenceObservations };
}

/** Was zu diesen Unterdaten schon in der Datenbank liegt: gelesen für die Spieler, zu denen die Datei welche enthält. */
export async function readObservationState(api: Pick<PlayerRecordsApi, 'readPlayerRecords'>, backup: Backup, events: readonly { readonly id: string; readonly date: string }[]): Promise<ObservationState> {
  const playerIds = [...new Set(OBSERVATION_GROUPS.flatMap((group) => Object.keys(backup[group])))];
  const ids = (docs: readonly RawDoc[]) => new Set(docs.map((entry) => entry.id));
  const rows = await Promise.all(
    playerIds.map(async (playerId) => {
      const [growthReviews, behaviorObservations, competenceObservations, plans] = await Promise.all([
        api.readPlayerRecords(playerId, 'growthReviews'),
        api.readPlayerRecords(playerId, 'behaviorObservations'),
        api.readPlayerRecords(playerId, 'competenceObservations'),
        api.readPlayerRecords(playerId, 'developmentPlans'),
      ]);
      return { playerId, growthReviews: ids(growthReviews), behaviorObservations: ids(behaviorObservations), competenceObservations: ids(competenceObservations), plans: ids(plans) };
    }),
  );
  const byGroup = (group: ObservationGroup) => new Map(rows.map((row) => [row.playerId, row[group]] as const));
  return {
    existing: { growthReviews: byGroup('growthReviews'), behaviorObservations: byGroup('behaviorObservations'), competenceObservations: byGroup('competenceObservations') },
    plans: new Map(rows.map((row) => [row.playerId, row.plans] as const)),
    events: new Map(events.map((event) => [event.id, event.date] as const)),
  };
}

/** Die Abschnitte der Datei sind je Spieler Listen von Dokumenten mit gültiger Kennung (`isId`). */
export function validObservations(raw: Doc, isId: (id: unknown) => boolean): boolean {
  const isObject = (value: unknown): value is Doc => !!value && typeof value === 'object' && !Array.isArray(value);
  return OBSERVATION_GROUPS.every((name) => {
    const group = raw[name];
    return group === undefined || (isObject(group) && Object.entries(group).every(([playerId, items]) => isId(playerId) && Array.isArray(items) && items.every((item) => isObject(item) && isId(item['id']))));
  });
}

/** Einlesen aus der Datei: nur Spieler der Datei, nur bekannte Felder. */
export function parseObservations(raw: Doc, name: ObservationGroup, playerIds: ReadonlySet<string>): Record<string, Doc[]> {
  const result: Record<string, Doc[]> = {};
  for (const [playerId, items] of Object.entries((raw[name] as Record<string, unknown> | undefined) ?? {})) {
    const docs = Array.isArray(items) ? (items as Doc[]) : [];
    if (playerIds.has(playerId) && docs.length) result[playerId] = docs.map((item) => ({ id: String(item['id']), ...observationDoc(item, name) }));
  }
  return result;
}

/** Teil der Zusammenfassung vor dem Einspielen. */
export interface ObservationSummary {
  readonly growthReviews: number;
  readonly behaviorObservations: number;
  readonly competenceObservations: number;
  readonly kept: number;
  readonly withoutConsent: number;
  readonly unmatched: number;
  readonly unlinked: number;
  readonly unlinkedCompetence: number;
}

export function observationSummary(backup: Backup, state: ObservationState | undefined, revoked: RevokedConsent | undefined): ObservationSummary {
  const { docs, ...rest } = planObservations(backup, state, revoked, '');
  return { growthReviews: docs.growthReviews.length, behaviorObservations: docs.behaviorObservations.length, competenceObservations: docs.competenceObservations.length, ...rest };
}

export function observationLines(summary: ObservationSummary): string[] {
  const restored = summary.growthReviews + summary.behaviorObservations + summary.competenceObservations;
  const label = 'Wachstums-Prüfungen und Beobachtungen';
  return [
    summary.growthReviews ? `Wachstums-Prüfungen: ${summary.growthReviews} fehlende werden wiederhergestellt` : '',
    summary.behaviorObservations ? `Verhaltensbeobachtungen: ${summary.behaviorObservations} fehlende werden wiederhergestellt` : '',
    summary.unlinked ? `Verhaltensbeobachtungen: ${summary.unlinked} davon ohne Termin als Beleg, weil der Termin nicht im Beobachtungszeitraum liegt` : '',
    summary.competenceObservations ? `Kompetenzbeobachtungen: ${summary.competenceObservations} fehlende werden wiederhergestellt` : '',
    summary.unlinkedCompetence ? `Kompetenzbeobachtungen: ${summary.unlinkedCompetence} davon ohne Termin, weil es den Termin nicht mehr gibt` : '',
    restored ? `${label}: als Eintragende/r wird dein Konto gespeichert (so verlangen es die Regeln); Name der bewertenden Person und Inhalt bleiben erhalten` : '',
    summary.kept ? `${label}: ${summary.kept} gibt es schon – sie bleiben unverändert (bestehende Einträge werden nie überschrieben)` : '',
    summary.withoutConsent ? `${label}: ${summary.withoutConsent} werden nicht eingespielt, weil die Einwilligung widerrufen ist (bzw. in fremden Vereinen nicht dokumentiert)` : '',
    summary.unmatched ? `${label}: ${summary.unmatched} werden nicht eingespielt, weil Förderplan oder Termin fehlt oder die Angaben ungültig sind` : '',
  ].filter(Boolean);
}

/**
 * Schreibvorgänge: nur fehlende anlegen, mit dem Konto des Schreibenden (Regeln). Einzeln und zuletzt (alone): die Regeln
 * prüfen Spieler, Förderplan und Termin, die dann schon in der Datenbank stehen.
 */
export function observationOperations(backup: Backup, state: ObservationState | undefined, revoked: RevokedConsent | undefined, uid: string): BackupOperation[] {
  const plan = planObservations(backup, state, revoked, uid);
  return OBSERVATION_GROUPS.flatMap((group) => plan.docs[group].map((item) => ({ path: ['players', item.playerId, group, item.id], data: item.data, merge: false, alone: true })));
}

/** Für den Export: je Sammlung Rohdokumente je Spieler. */
export function observationMaps(rows: readonly (readonly [string, Record<ObservationGroup, RawDoc[]>])[]): Record<ObservationGroup, Map<string, RawDoc[]>> {
  const maps = (group: ObservationGroup) => new Map(rows.map(([playerId, docs]) => [playerId, docs[group]] as const));
  return { growthReviews: maps('growthReviews'), behaviorObservations: maps('behaviorObservations'), competenceObservations: maps('competenceObservations') };
}
