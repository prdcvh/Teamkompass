/**
 * Strenge Prüfung einer Sicherungsdatei vor dem Einspielen (SCRUM-28; aus backup-import.ts ausgelagert, SCRUM-274).
 * Eine falsche Datei darf nie etwas verändern und fällt nie auf Beispieldaten zurück.
 */
import { validExtraSessions } from './extra-session-restore';
import { validObservations } from './observation-restore';
import { REPORT_GROUPS } from './skipped-reports';
import { validTeamContent } from './team-content';

const BACKUP_ID_PATTERN = /^[A-Za-z0-9_.-]{1,128}$/;
const GROUPS = ['developmentPlans', 'absences', 'measurements'] as const;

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
    if (!isObject(player) || !isBackupId(player['id']) || typeof player['name'] !== 'string') return fail('Mindestens ein Spieler in der Datei ist unvollständig oder beschädigt.');
  }
  for (const event of raw['events'] as unknown[]) {
    if (!isObject(event) || !isBackupId(event['id'])) return fail('Mindestens ein Event in der Datei ist unvollständig oder beschädigt.');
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
  if (!validObservations(raw, (id) => isBackupId(id))) return fail('Die Datei enthält ungültige Wachstums-Prüfungen, Verhaltens- oder Kompetenzbeobachtungen.');
  if (!validExtraSessions(raw, (id) => isBackupId(id))) return fail('Die Datei enthält ungültige Einheiten außerhalb des Teams.');
  if (!validTeamContent(raw, isBackupId)) return fail('Die Datei enthält ungültige Wissen-Einträge, Lernpfade oder Rätsel.');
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

