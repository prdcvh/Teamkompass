/**
 * Anstrengung und Befinden aus einer Sicherung zurückspielen (SCRUM-280, PO-Freigabe 07.12.2026). Reine Funktionen;
 * spiegeln die Regeln (firestore.rules, restoredReportOk), damit kein Schreibvorgang abgelehnt wird.
 */
import type { SelfReportsApi } from '../firebase/self-reports.api';
import { type Player, isConsentRevoked } from '../player/player';
import { complaintFromDoc, docFromComplaint } from '../self-report/complaint';
import { WELLNESS_FIELDS } from '../self-report/self-report';
import type { Backup } from './backup-import';

type Doc = Record<string, unknown>;

/** Angaben des Spielers nach einem Termin (SCRUM-138); eingespielt werden nur fehlende (siehe planReports). */
export const REPORT_GROUPS = ['selfReports', 'wellness'] as const;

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

/**
 * Was zu Anstrengung und Befinden schon in der Datenbank liegt: gelesen für die Spieler, zu denen die Datei solche
 * Angaben enthält; dazu die Spieler mit widerrufener Einwilligung (aktueller Kader).
 */
export async function readReportState(api: Pick<SelfReportsApi, 'readSelfReports'>, backup: Backup, players: readonly Player[]): Promise<ReportState> {
  const playerIds = [...new Set([...Object.keys(backup.selfReports), ...Object.keys(backup.wellness)])];
  const rows = await Promise.all(
    playerIds.map(async (playerId) => {
      const [selfReports, wellness] = await Promise.all([
        backup.selfReports[playerId] ? api.readSelfReports(playerId, 'selfReports') : [],
        backup.wellness[playerId] ? api.readSelfReports(playerId, 'wellness') : [],
      ]);
      return { playerId, selfReports: new Set(selfReports.map((doc) => doc.id)), wellness: new Set(wellness.map((doc) => doc.id)) };
    }),
  );
  return {
    selfReports: new Map(rows.map((row) => [row.playerId, row.selfReports] as const)),
    wellness: new Map(rows.map((row) => [row.playerId, row.wellness] as const)),
    revoked: new Set(players.filter((player) => isConsentRevoked(player)).map((player) => player.id)),
  };
}
