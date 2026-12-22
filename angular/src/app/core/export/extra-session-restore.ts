/**
 * Einheiten außerhalb des Teams (SCRUM-274) in Export und Datensicherung. Beim Einspielen gelten die Regeln
 * (firestore.rules, extraSessions), die hier gespiegelt werden, damit kein Schreibvorgang abgelehnt wird:
 * - Es gibt nur „anlegen“: bestehende Einträge bleiben unverändert, nur fehlende werden angelegt.
 * - Wer anlegt, steht als Autor drin (`by` = eigene Rolle, `byUid` = eigenes Konto, Zeitpunkte vom Server). Beim
 *   Einspielen ist das der Trainer: wiederhergestellte Einheiten gelten als Einträge des Trainerteams. Datum, Art,
 *   Minuten, Anstrengung und Rahmen bleiben.
 * - Übernommene Einheiten (Ursprung aus einem anderen Team, ID `{team}__{termin}`) darf nur der Spieler bzw. die Eltern
 *   selbst mit Zugang im anderen Team anlegen. Ein Trainer kann den Ursprung nicht neu bestätigen – sie werden deshalb
 *   OHNE Ursprung unter der ID `{team}--{termin}` wiederhergestellt (die Belastung bleibt erhalten; übernimmt der Spieler
 *   dieselbe Einheit später erneut, zählt sie wegen gleichem Tag, gleicher Art und gleichem Rahmen nur einmal).
 * - Bei widerrufener Einwilligung (Datenbank oder Datei) wird nichts angelegt; in fremden Vereinen nur mit dokumentierter
 *   Einwilligung. Der Export lässt Einheiten von Spielern mit widerrufener Einwilligung weg (PO-Antwort 4: nicht anzeigen).
 * Reine Funktionen; Tests in extra-session-restore.spec.ts.
 */
import { type ExtraSession, extraSessionFromDoc } from '../analysis/extra-sessions';
import type { ExtraSessionsApi } from '../firebase/extra-sessions.api';
import type { RawDoc } from '../firebase/types';
import { type Player, isConsentRevoked } from '../player/player';
import { SERVER_TIME } from '../ratings/player-view';
import type { Backup, BackupOperation } from './backup-import';
import type { RevokedConsent } from './revoked-consent';

type Doc = Record<string, unknown>;

/** Felder in der Datei (wie in der Datenbank); Zeitpunkte als ISO-Text. */
const FIELDS = ['playerId', 'date', 'kind', 'minutes', 'exertion', 'setting', 'originTeamId', 'originEventId', 'by', 'byUid'] as const;

function isoOf(value: unknown): string | undefined {
  const date = value instanceof Date ? value : value && typeof (value as { toDate?: unknown }).toDate === 'function' ? (value as { toDate: () => Date }).toDate() : typeof value === 'string' ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
}

function knownFields(raw: Doc): Doc {
  const doc: Doc = {};
  for (const field of FIELDS) if (raw[field] !== undefined) doc[field] = raw[field];
  for (const field of ['createdAt', 'updatedAt'] as const) {
    const iso = isoOf(raw[field]);
    if (iso) doc[field] = iso;
  }
  return doc;
}

/** Für den Export: ein Dokument mit Kennung und bekannten Feldern. */
export function extraSessionExportDoc(raw: RawDoc): Doc {
  return { id: raw.id, ...knownFields(raw.data) };
}

/** ID beim Wiederherstellen: übernommene Einheiten ohne Ursprung, ohne „__“ (das verlangen die Regeln). */
export function restoredExtraSessionId(id: string): string {
  return id.replace(/__/g, '--');
}

/** Abschnitt der Datei: je Spieler eine Liste von Dokumenten mit gültiger Kennung. */
export function validExtraSessions(raw: Doc, isId: (id: unknown) => boolean): boolean {
  const isObject = (value: unknown): value is Doc => !!value && typeof value === 'object' && !Array.isArray(value);
  const group = raw['extraSessions'];
  return group === undefined || (isObject(group) && Object.entries(group).every(([playerId, items]) => isId(playerId) && Array.isArray(items) && items.every((item) => isObject(item) && isId(item['id']))));
}

/** Einlesen aus der Datei: nur Spieler der Datei, nur bekannte Felder. */
export function parseExtraSessions(raw: Doc, playerIds: ReadonlySet<string>): Record<string, Doc[]> {
  const result: Record<string, Doc[]> = {};
  for (const [playerId, items] of Object.entries((raw['extraSessions'] as Record<string, unknown> | undefined) ?? {})) {
    const docs = Array.isArray(items) ? (items as Doc[]) : [];
    if (playerIds.has(playerId) && docs.length) result[playerId] = docs.map((item) => ({ id: String(item['id']), ...knownFields(item) }));
  }
  return result;
}

/** Kennungen, die es je Spieler schon gibt. */
export interface ExtraSessionState {
  readonly existing: ReadonlyMap<string, ReadonlySet<string>>;
}

export interface ExtraSessionPlan {
  readonly docs: readonly { readonly playerId: string; readonly id: string; readonly data: Doc }[];
  /** Davon übernommene Einheiten, die ohne Ursprung wiederhergestellt werden. */
  readonly withoutOrigin: number;
  readonly kept: number;
  readonly withoutConsent: number;
  readonly unmatched: number;
}

/** Welche Einheiten aus der Sicherung angelegt werden (`today`: kein Datum in der Zukunft, wie die Regeln). */
export function planExtraSessions(backup: Backup, state: ExtraSessionState | undefined, revoked: RevokedConsent | undefined, uid: string, today: string): ExtraSessionPlan {
  const players = new Map(backup.players.map((player) => [String(player['id']), player]));
  const docs: { playerId: string; id: string; data: Doc }[] = [];
  let withoutOrigin = 0;
  let kept = 0;
  let withoutConsent = 0;
  let unmatched = 0;
  for (const [playerId, items] of Object.entries(backup.extraSessions)) {
    const player = players.get(playerId);
    const existing = state?.existing.get(playerId) ?? new Set<string>();
    for (const item of items) {
      const original = String(item['id']);
      const id = restoredExtraSessionId(original);
      if (existing.has(original) || existing.has(id) || docs.some((doc) => doc.playerId === playerId && doc.id === id)) {
        kept++;
        continue;
      }
      const consent = player?.['consentStatus'];
      if (!player || revoked?.players.has(playerId) || consent === 'revoked' || (revoked?.strictHealth && consent !== 'granted')) {
        withoutConsent++;
        continue;
      }
      const session = extraSessionFromDoc(id, { ...item, by: 'trainer' });
      if (!session || session.date > today) {
        unmatched++;
        continue;
      }
      if (session.originTeamId) withoutOrigin++;
      docs.push({
        playerId,
        id,
        data: {
          playerId,
          date: session.date,
          kind: session.kind,
          minutes: session.minutes,
          exertion: session.exertion,
          setting: session.setting,
          originTeamId: null,
          originEventId: null,
          by: 'trainer',
          byUid: uid,
          createdAt: SERVER_TIME,
          updatedAt: SERVER_TIME,
        },
      });
    }
  }
  return { docs, withoutOrigin, kept, withoutConsent, unmatched };
}

/** Schreibvorgänge: einzeln und zuletzt (die Regeln prüfen Spieler und Einwilligung, die dann schon gespeichert sind). */
export function extraSessionOperations(backup: Backup, state: ExtraSessionState | undefined, revoked: RevokedConsent | undefined, uid: string, today: string): BackupOperation[] {
  return planExtraSessions(backup, state, revoked, uid, today).docs.map((item) => ({ path: ['players', item.playerId, 'extraSessions', item.id], data: item.data, merge: false, alone: true }));
}

export function extraSessionLines(backup: Backup, state: ExtraSessionState | undefined, revoked: RevokedConsent | undefined, today: string): string[] {
  const plan = planExtraSessions(backup, state, revoked, '', today);
  const label = 'Einheiten außerhalb des Teams';
  return [
    plan.docs.length ? `${label}: ${plan.docs.length} fehlende werden wiederhergestellt (als Einträge des Trainerteams; Datum, Minuten und Anstrengung bleiben)` : '',
    plan.withoutOrigin ? `${label}: ${plan.withoutOrigin} davon stammten aus einem anderen Team – sie werden ohne diese Verknüpfung wiederhergestellt (nur der Spieler selbst kann sie neu verknüpfen)` : '',
    plan.kept ? `${label}: ${plan.kept} gibt es schon – sie bleiben unverändert` : '',
    plan.withoutConsent ? `${label}: ${plan.withoutConsent} werden nicht eingespielt, weil die Einwilligung widerrufen ist (bzw. in fremden Vereinen nicht dokumentiert)` : '',
    plan.unmatched ? `${label}: ${plan.unmatched} werden nicht eingespielt, weil die Angaben ungültig sind` : '',
  ].filter(Boolean);
}

/** Für den Export: alle Einheiten je Spieler (nur Trainer lesen sie). */
export async function readExtraSessionDocs(api: Pick<ExtraSessionsApi, 'readExtraSessions'>, playerIds: readonly string[]): Promise<Map<string, RawDoc[]>> {
  return new Map(await Promise.all(playerIds.map(async (playerId) => [playerId, await api.readExtraSessions(playerId)] as const)));
}

/** Was es schon gibt: gelesen für die Spieler, zu denen die Datei Einheiten enthält (nur Trainer). */
export async function readExtraSessionState(api: Pick<ExtraSessionsApi, 'readExtraSessions'>, backup: Backup): Promise<ExtraSessionState> {
  const rows = await Promise.all(Object.keys(backup.extraSessions).map(async (playerId) => [playerId, new Set((await api.readExtraSessions(playerId)).map((doc) => doc.id))] as const));
  return { existing: new Map(rows) };
}

/**
 * Einheiten eines Spielers für das Spielerprofil-PDF (SCRUM-463), wie im Profil. Bei widerrufener Einwilligung wird nichts
 * gelesen. Nicht lesbar → null: Der Bericht nennt dann ausdrücklich nur die Termine dieses Teams.
 */
export async function readReportExtraSessions(api: Pick<ExtraSessionsApi, 'readExtraSessions'>, player: Player): Promise<readonly ExtraSession[] | null> {
  if (isConsentRevoked(player)) return [];
  try {
    return (await api.readExtraSessions(player.id)).flatMap((entry) => extraSessionFromDoc(entry.id, entry.data) ?? []);
  } catch (error) {
    console.warn('Zusätzliche Einheiten nicht lesbar', error);
    return null;
  }
}
