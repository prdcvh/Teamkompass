/**
 * Sicherung einspielen bei widerrufener Einwilligung (SCRUM-416): Ein Widerruf in der Datenbank wird durch eine ältere
 * Sicherung nie rückgängig gemacht. Reine Funktionen; der Stand der Datenbank wird unmittelbar vor dem Einspielen gelesen
 * (readRevokedConsent) und gilt für alle Teile der Sicherung – Spieler, Gesundheitsdaten und Reife-Angaben (SCRUM-280).
 * Seit SCRUM-578 speichern die Regeln nach einem Widerruf in keinem Team neue oder geänderte Gesundheitsdaten; das gilt
 * auch für Spieler, die erst die Datei als widerrufen einträgt.
 */
import type { PlayersApi } from '../firebase/players.api';
import { requiresDocumentedConsent } from '../player/consent';
import { hasMaturityData, maturityInputsFromDoc } from '../records/maturity';
import type { Backup } from './backup-import';

type Doc = Record<string, unknown>;

/** Stand der Einwilligungen in der Datenbank, unmittelbar vor dem Einspielen gelesen (SCRUM-416). */
export interface RevokedConsent {
  /** Spieler, deren Einwilligung in der Datenbank widerrufen ist. */
  readonly players: ReadonlySet<string>;
  /** Fremder Verein (requiresDocumentedConsent): Gesundheitsdaten speichern die Regeln nur mit dokumentierter Einwilligung. */
  readonly strictHealth: boolean;
  /** Spieler, bei denen die Zusatz-Einwilligung (Schmerzen/Krankheit, SCRUM-273) in der Datenbank ausdrücklich „nein“ ist. */
  readonly complaintWithdrawn?: ReadonlySet<string>;
}

/** Einwilligungsfelder im Spielerdokument: bei widerrufener Einwilligung bleiben sie alle so, wie sie in der Datenbank stehen. */
const CONSENT_FIELDS = ['consentStatus', 'consentDate', 'consentBy', 'consentByUid', 'complaintConsent', 'complaintConsentDate'] as const;
const COMPLAINT_FIELDS = ['complaintConsent', 'complaintConsentDate'] as const;
/** Gesundheitsangaben im Spielerdokument (Status, „verletzt bis/seit“), siehe hasHealthFields. */
const HEALTH_FIELDS = ['status', 'injuryUntil', 'injuredSince'] as const;
/** Sammlungen mit Gesundheitsdaten (Abwesenheiten, Messwerte samt Feldtests). */
const HEALTH_GROUPS = ['absences', 'measurements'] as const;
/** Größen der Eltern samt Herkunft im Reife-Dokument: nach einem Widerruf lassen die Regeln sie nur leer zu (SCRUM-252). */
const PARENT_HEIGHT_FIELDS = ['motherHeight', 'fatherHeight', 'motherHeightSource', 'fatherHeightSource'] as const;

/** Reife-Angaben eines Spielers mit widerrufener Einwilligung: ohne Größen der Eltern; ohne übrige Angaben gar nicht. */
function withoutParentHeights(playerId: string, doc: Doc): Doc | null {
  const copy: Doc = { ...doc, motherHeight: null, fatherHeight: null };
  delete copy['motherHeightSource'];
  delete copy['fatherHeightSource'];
  return hasMaturityData(maturityInputsFromDoc(copy)) ? { ...copy, playerId } : null;
}

/** Spieler, für die aus der Sicherung keine Gesundheitsdaten geschrieben werden: in der Datenbank oder in der Datei widerrufen. */
function withoutHealthData(backup: Backup, revoked: RevokedConsent | undefined): ReadonlySet<string> {
  return new Set([...(revoked?.players ?? []), ...backup.players.filter((player) => player['consentStatus'] === 'revoked').map((player) => String(player['id']))]);
}

/**
 * Ein Widerruf der Einwilligung wird durch das Einspielen nie rückgängig gemacht (SCRUM-416): Für Spieler, deren
 * Einwilligung in der Datenbank widerrufen ist, schreibt die Sicherung keines der Einwilligungsfelder – Status, Datum,
 * wer eingetragen hat und die Zusatz-Einwilligung bleiben vollständig so, wie sie sind (Zusammenführen). Ihre
 * Gesundheitsdaten aus der Datei (Status, „verletzt bis/seit“, Abwesenheiten, Messwerte) bleiben weg, ebenso die von
 * Spielern, die die Datei selbst als widerrufen führt: die Regeln lassen sie nicht zu (SCRUM-578), sonst bräche das
 * Einspielen ab. Ebenso bleibt eine zurückgenommene Zusatz-Einwilligung (Schmerzen/Krankheit) zurückgenommen.
 * Reife-Angaben (SCRUM-280) dieser Spieler kommen ohne Größen der Eltern an – genau wie bei einem Widerruf in der Datei
 * (parseBackup) und wie es die Regeln nach dem Schreiben verlangen; in fremden Vereinen bleiben sie ganz weg.
 */
export function keepRevokedConsent(backup: Backup, revoked: RevokedConsent | undefined): Backup {
  const blocked = withoutHealthData(backup, revoked);
  if (!blocked.size && !revoked?.complaintWithdrawn?.size) return backup;
  const strip = (doc: Doc, keys: readonly string[]) => {
    const copy = { ...doc };
    for (const key of keys) delete copy[key];
    return copy;
  };
  const protect = (player: Doc) => {
    const id = String(player['id']);
    if (revoked?.players.has(id)) return strip(player, [...CONSENT_FIELDS, ...HEALTH_FIELDS]);
    const kept = blocked.has(id) ? strip(player, HEALTH_FIELDS) : player;
    return revoked?.complaintWithdrawn?.has(id) ? strip(kept, COMPLAINT_FIELDS) : kept;
  };
  const withoutRevoked = (groups: Readonly<Record<string, readonly Doc[]>>) => Object.fromEntries(Object.entries(groups).filter(([playerId]) => !blocked.has(playerId)));
  const maturity: Record<string, Doc> = {};
  for (const [playerId, doc] of Object.entries(backup.maturity)) {
    const kept = !blocked.has(playerId) ? doc : revoked?.strictHealth ? null : withoutParentHeights(playerId, doc);
    if (kept) maturity[playerId] = kept;
  }
  return {
    ...backup,
    players: backup.players.map(protect),
    maturity,
    ...Object.fromEntries(HEALTH_GROUPS.map((name) => [name, withoutRevoked(backup[name])])),
  };
}

/** Widerrufe, frisch aus der Datenbank gelesen: alle Spielerdokumente des Teams (nicht der evtl. ältere Stand der Ansicht). */
export async function readRevokedConsent(api: Pick<PlayersApi, 'readPlayers'>, teamId: string): Promise<RevokedConsent> {
  const docs = await api.readPlayers();
  return {
    players: new Set(docs.filter((entry) => entry.data['consentStatus'] === 'revoked').map((entry) => entry.id)),
    strictHealth: requiresDocumentedConsent(teamId),
    complaintWithdrawn: new Set(docs.filter((entry) => entry.data['complaintConsent'] === false).map((entry) => entry.id)),
  };
}

/** Teil der Zusammenfassung vor dem Einspielen: was wegen eines Widerrufs in der Datenbank anders eingespielt wird. */
export interface RevokedSummary {
  /** Namen der Spieler, deren widerrufene Einwilligung trotz anderer Angabe in der Datei widerrufen bleibt. */
  readonly revokedKept: readonly string[];
  /** Namen der Spieler, deren zurückgenommene Zusatz-Einwilligung (Schmerzen/Krankheit) zurückgenommen bleibt. */
  readonly complaintKept: readonly string[];
  /** Abwesenheiten und Messungen, die wegen widerrufener Einwilligung nicht eingespielt werden. */
  readonly healthSkipped: number;
  /** Namen der Spieler, deren Status bzw. „verletzt bis/seit“ aus der Datei wegen des Widerrufs nicht eingespielt wird. */
  readonly statusSkipped: readonly string[];
  /** Reife-Angaben (SCRUM-280): Spieler ohne Größen der Eltern bzw. (fremde Vereine) gar nicht eingespielt. */
  readonly maturityWithoutParentHeights: number;
  readonly maturitySkipped: number;
}

/**
 * `file`: die Datei, `backup`: dieselbe nach keepRevokedConsent. `restorable`: ob die Reife-Angaben eines Spielers
 * eingespielt werden (sonst stehen sie schon als „ohne Nachweis“ in der Zusammenfassung).
 */
export function summarizeRevoked(revoked: RevokedConsent | undefined, file: Backup, backup: Backup, restorable: (playerId: string) => boolean): RevokedSummary {
  const players = revoked?.players ?? new Set<string>();
  const blocked = withoutHealthData(file, revoked);
  const hasStatus = (player: Doc) => (player['status'] ?? 'Fit') !== 'Fit' || !!player['injuryUntil'] || !!player['injuredSince'];
  const count = (source: Backup) => HEALTH_GROUPS.reduce((sum, name) => sum + Object.values(source[name]).reduce((total, items) => total + items.length, 0), 0);
  const hadParentHeights = (id: string) => PARENT_HEIGHT_FIELDS.some((key) => (file.maturity[id][key] ?? null) !== null);
  return {
    revokedKept: file.players.filter((player) => players.has(String(player['id'])) && player['consentStatus'] !== 'revoked').map((player) => String(player['name'])),
    complaintKept: file.players
      .filter((player) => !players.has(String(player['id'])) && revoked?.complaintWithdrawn?.has(String(player['id'])) && player['complaintConsent'] === true)
      .map((player) => String(player['name'])),
    healthSkipped: count(file) - count(backup),
    statusSkipped: file.players.filter((player) => blocked.has(String(player['id'])) && hasStatus(player)).map((player) => String(player['name'])),
    maturityWithoutParentHeights: Object.keys(backup.maturity).filter((id) => players.has(id) && restorable(id) && hadParentHeights(id)).length,
    maturitySkipped: Object.keys(file.maturity).filter((id) => blocked.has(id) && !backup.maturity[id]).length,
  };
}

export function revokedLines(summary: RevokedSummary): string[] {
  const maturity = 'Reife-Angaben von Spielern mit widerrufener Einwilligung';
  return [
    summary.revokedKept.length ? `Einwilligung widerrufen – bleibt widerrufen: ${summary.revokedKept.join(', ')}` : '',
    summary.complaintKept.length ? `Zusatz-Einwilligung (Schmerzen/Krankheit) zurückgenommen – bleibt zurückgenommen: ${summary.complaintKept.join(', ')}` : '',
    summary.healthSkipped ? `Abwesenheiten und Messungen von Spielern mit widerrufener Einwilligung: ${summary.healthSkipped} werden nicht eingespielt` : '',
    summary.statusSkipped.length ? `Status und „verletzt bis/seit“ bei widerrufener Einwilligung werden nicht eingespielt: ${summary.statusSkipped.join(', ')}` : '',
    summary.maturityWithoutParentHeights ? `${maturity}: ${summary.maturityWithoutParentHeights} Spieler ohne Größen der Eltern` : '',
    summary.maturitySkipped ? `${maturity}: ${summary.maturitySkipped} Spieler werden nicht eingespielt` : '',
  ].filter(Boolean);
}
