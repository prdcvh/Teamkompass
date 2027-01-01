/**
 * Datenexport (JSON): Sicherung aller Teamdaten als Datei. Enthält Spieler, Events mit allen Bewertungen, Förderpläne,
 * Abwesenheiten, Messwerte, die Angaben nach dem Termin (Anstrengung `selfReports`, Befinden `wellness`, SCRUM-138),
 * die Angaben für den Reife-Kompass (`maturity`, SCRUM-190), Wachstums-Prüfungen sowie Verhaltens- und Kompetenzbeobachtungen (SCRUM-411), Einheiten außerhalb des Teams (`extraSessions`, SCRUM-274) und Gegnerprofile in demselben Aufbau wie die Dokumente in der
 * Datenbank, dazu Wissen, Lernpfade und Rätsel (SCRUM-576, team-content.ts). Welche Sammlung dabei ist und welche aus welchem
 * Grund nicht, steht in backup-coverage.ts. Exportiert werden nur Daten, die der Trainer ohnehin lesen darf (der Export ist nur für Trainer). Interne
 * Trainer-Notizen (privateNotes) und gemeldete Beschwerden im Befinden (SCRUM-495) gehören bewusst nicht dazu. Spieler mit widerrufener Einwilligung werden vor dem
 * Export benannt (SCRUM-51), damit niemand sie unbemerkt weitergibt.
 */
import type { RawDoc } from '../firebase/types';
import { type TeamEvent, docFromEvent } from '../events/event';
import { type Opponent, docFromOpponent } from '../opponents/opponent';
import { type Player, docFromPlayer, isConsentRevoked } from '../player/player';
import { type Rating, docFromRating } from '../ratings/rating';
import { type Absence, docFromAbsence } from '../records/absence';
import { type FieldTestResult, docFromFieldTest } from '../records/field-test';
import { timeText } from '../shared/time-text';
import { type Measurement, docFromMeasurement } from '../records/measurement';
import { type DevelopmentPlan, docFromPlan } from '../records/plan';
import { type MaturityInputs, docFromMaturityInputs, hasStoredMaturityData } from '../records/maturity';
import { OBSERVATION_GROUPS, observationDoc } from './observation-restore';
import { extraSessionExportDoc } from './extra-session-restore';
import { type TeamContent, type TeamContentDocs, teamContentExport } from './team-content';
import { WELLNESS_FIELDS, selfReportFromDoc } from '../self-report/self-report';
import { type RatingsByEvent } from '../team/team';

export interface ExportInput {
  readonly teamId: string;
  readonly now: Date;
  readonly players: readonly Player[];
  readonly events: readonly TeamEvent[];
  readonly ratings: RatingsByEvent;
  readonly plans: ReadonlyMap<string, readonly DevelopmentPlan[]>;
  readonly absences: ReadonlyMap<string, readonly Absence[]>;
  readonly measurements: ReadonlyMap<string, readonly Measurement[]>;
  /** Feldtest-Ergebnisse (SCRUM-263); landen wie in der Datenbank bei den Messwerten des Spielers. */
  readonly fieldTests?: ReadonlyMap<string, readonly FieldTestResult[]>;
  readonly opponents: readonly Opponent[];
  /** Rohdokumente `players/{id}/selfReports` (Dokument-ID = Event-ID), SCRUM-280. */
  readonly selfReports?: ReadonlyMap<string, readonly RawDoc[]>;
  /** Rohdokumente `players/{id}/wellness` (Dokument-ID = Event-ID), SCRUM-280. */
  readonly wellness?: ReadonlyMap<string, readonly RawDoc[]>;
  /** Angaben für den Reife-Kompass je Spieler (`players/{id}/maturity/parents`); fehlt = nichts erfasst. */
  readonly maturity?: ReadonlyMap<string, MaturityInputs>;
  /** Rohdokumente `players/{id}/growthReviews|behaviorObservations|competenceObservations` (SCRUM-411); nur Trainer lesen sie. */
  readonly growthReviews?: ReadonlyMap<string, readonly RawDoc[]>;
  readonly behaviorObservations?: ReadonlyMap<string, readonly RawDoc[]>;
  readonly competenceObservations?: ReadonlyMap<string, readonly RawDoc[]>;
  /** Rohdokumente `players/{id}/extraSessions` (SCRUM-274); bei widerrufener Einwilligung weggelassen. */
  readonly extraSessions?: ReadonlyMap<string, readonly RawDoc[]>;
  /** Wissen, Lernpfade und Rätsel als Rohdokumente (SCRUM-576). */
  readonly content?: TeamContentDocs;
}

type Doc = Record<string, unknown>;

export interface ExportData extends TeamContent {
  readonly app: 'TeamKompass';
  readonly teamId: string;
  readonly exportedAt: string;
  readonly players: Doc[];
  readonly events: Doc[];
  readonly developmentPlans: Record<string, Doc[]>;
  readonly absences: Record<string, Doc[]>;
  readonly measurements: Record<string, Doc[]>;
  readonly opponents: Doc[];
  readonly selfReports: Record<string, Doc[]>;
  readonly wellness: Record<string, Doc[]>;
  readonly maturity: Record<string, Doc>;
  readonly growthReviews: Record<string, Doc[]>;
  readonly behaviorObservations: Record<string, Doc[]>;
  readonly competenceObservations: Record<string, Doc[]>;
  readonly extraSessions: Record<string, Doc[]>;
}

/** Zeitstempel (Firestore-Timestamp, Date oder Text) als ISO-Text; sonst weglassen. */
function isoOf(value: unknown): string | undefined {
  const date = value instanceof Date ? value : value && typeof (value as { toDate?: unknown }).toDate === 'function' ? (value as { toDate: () => Date }).toDate() : typeof value === 'string' ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
}

/** Nur die bekannten Felder, wie sie die Regeln erlauben; `updatedAt` als ISO-Text, damit die Datei JSON-tauglich bleibt. */
function reportDoc(raw: RawDoc, fields: readonly string[]): Doc {
  const doc: Doc = { id: raw.id };
  for (const field of fields) if (raw.data[field] !== undefined) doc[field] = raw.data[field];
  const updatedAt = isoOf(raw.data['updatedAt']);
  if (updatedAt) doc['updatedAt'] = updatedAt;
  return doc;
}

/**
 * Wachstums-Prüfungen und Beobachtungen (SCRUM-397, SCRUM-493): `createdAt` als ISO-Text, wann sie ursprünglich
 * eingetragen wurden – der Server-Zeitstempel wäre als JSON nicht wieder einspielbar.
 */
function createdTime(data: RawDoc['data']): Doc {
  return { createdAt: timeText(data['originalCreatedAt'] ?? data['createdAt']) };
}

// Das Konto (`byUid`, SCRUM-494) bleibt bewusst weg: Die Datei soll keine Konto-Kennungen weitergeben.
const SELF_REPORT_FIELDS = ['playerId', 'eventId', 'date', 'exertion', 'by'] as const;
/** Ohne `complaint`/`painArea` – Absicht (SCRUM-495): Beschwerden sollen nicht in einer Datei auf dem Rechner liegen. */
const WELLNESS_DOC_FIELDS = ['playerId', 'eventId', 'date', ...WELLNESS_FIELDS, 'by'] as const;

function byPlayer<T>(source: ReadonlyMap<string, readonly T[]>, players: readonly Player[], toDoc: (item: T) => Doc & { id?: string }, keep: (item: T) => boolean = () => true): Record<string, Doc[]> {
  const result: Record<string, Doc[]> = {};
  for (const player of players) {
    const items = (source.get(player.id) ?? []).filter(keep);
    if (items.length) result[player.id] = items.map((item) => toDoc(item));
  }
  return result;
}

export function buildExport(input: ExportInput): ExportData {
  const { players } = input;
  const content = input.content ?? { settings: null, sharedKnowledge: [], learningPaths: [], learningProgress: [], puzzles: [], puzzleSolutions: [] };
  const ratingsOf = (eventId: string): Record<string, Doc> => {
    const result: Record<string, Doc> = {};
    for (const [playerId, rating] of input.ratings.get(eventId) ?? new Map<string, Rating>()) result[playerId] = docFromRating(rating);
    return result;
  };
  const observations = (group: (typeof OBSERVATION_GROUPS)[number]) =>
    byPlayer(input[group] ?? new Map<string, readonly RawDoc[]>(), players, (raw) => ({ id: raw.id, ...observationDoc(raw.data, group), ...createdTime(raw.data) }));
  return {
    app: 'TeamKompass',
    teamId: input.teamId,
    exportedAt: input.now.toISOString(),
    players: players.map((player) => ({ id: player.id, ...docFromPlayer(player) })),
    events: [...input.events]
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'de'))
      .map((event) => ({ id: event.id, ...docFromEvent(event), ratings: ratingsOf(event.id) })),
    developmentPlans: byPlayer(input.plans, players, (plan) => ({ id: plan.id, ...docFromPlan(plan) })),
    absences: byPlayer(input.absences, players, (absence) => ({ id: absence.id, ...docFromAbsence(absence) })),
    measurements: byPlayer(
      new Map(players.map((player) => [player.id, [
        ...(input.measurements.get(player.id) ?? []).map((measurement) => ({ id: measurement.id, ...docFromMeasurement(measurement) })),
        ...(input.fieldTests?.get(player.id) ?? []).map((result) => ({ id: result.id, ...docFromFieldTest(result) })),
      ]])),
      players,
      (doc) => doc,
    ),
    selfReports: byPlayer(input.selfReports ?? new Map(), players, (raw) => reportDoc(raw, SELF_REPORT_FIELDS), (raw) => selfReportFromDoc(raw.id, raw.data) !== null),
    wellness: byPlayer(input.wellness ?? new Map(), players, (raw) => reportDoc(raw, WELLNESS_DOC_FIELDS)),
    growthReviews: observations('growthReviews'),
    behaviorObservations: observations('behaviorObservations'),
    competenceObservations: observations('competenceObservations'),
    // Einheiten außerhalb des Teams (SCRUM-274): bei widerrufener Einwilligung nicht anzeigen, also auch nicht exportieren.
    extraSessions: byPlayer(input.extraSessions ?? new Map<string, readonly RawDoc[]>(), players.filter((player) => !isConsentRevoked(player)), extraSessionExportDoc),
    maturity: Object.fromEntries(
      players.flatMap((player) => {
        const inputs = input.maturity?.get(player.id);
        if (!inputs || !hasStoredMaturityData(inputs)) return [];
        // Wachstumsspitze von Hand (SCRUM-388) mit Name und Zeitpunkt, als ISO-Text.
        const growthSpurt = inputs.growthSpurt;
        return [[player.id, { ...docFromMaturityInputs(player.id, inputs, inputs.updatedAt ?? ''), ...(growthSpurt ? { growthSpurt: { ...growthSpurt } } : {}) }] as const];
      }),
    ),
    opponents: [...input.opponents].sort((a, b) => a.name.localeCompare(b.name, 'de')).map((opponent) => ({ id: opponent.id, ...docFromOpponent(opponent) })),
    ...teamContentExport(content, new Set(players.map((player) => player.id))),
  };
}

/** Dateiname mit Datum (lokaler Kalendertag), z. B. `teamkompass-export-2026-10-12.json`. */
export function exportFileName(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `teamkompass-export-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

/** Spieler, deren Einwilligung widerrufen ist: ihre Daten dürfen nicht unbemerkt weitergegeben werden. */
export function revokedPlayers(players: readonly Player[]): Player[] {
  return players.filter((player) => isConsentRevoked(player));
}
