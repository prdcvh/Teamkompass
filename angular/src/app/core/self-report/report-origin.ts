/**
 * Nachvollziehbarkeit der Spielerangaben für Trainer (SCRUM-494, PO-Entscheidung 22.12.2026): Mit welchem Zugang wurde
 * eine Angabe eingetragen, und passt sie noch zum Datum ihres Termins? Ein Trainer kann einen Spieler-Code selbst
 * einlösen; das wird nicht verhindert, aber sichtbar.
 *
 * Was bei einer Abweichung des Datums zählt (unverändert, hier nur angezeigt):
 * - Anstrengung zählt am heutigen Datum des Termins, aber nur, wenn sie vor Ablauf der Frist dieses Datums gespeichert
 *   wurde ({@link countsReport}). Nach „kurz auf heute verschieben und zurück“ gilt also wieder der Trainerwert; wird
 *   der Termin nach hinten verschoben, zählt der Spielerwert weiter.
 * - Befinden und Beschwerden zählen an dem Tag, für den sie eingetragen wurden (`date` der Angabe).
 */
import { normalizeRole } from '../auth/role';
import { sinceText } from '../access/access';
import { type TeamEvent, formatDate } from '../events/event';
import type { RawDoc } from '../firebase/types';
import { type SelfReport, type WellnessEntry, countsReport } from './self-report';

/** Zugänge des Teams je Konto; `null` = noch nicht geladen, `'error'` = nicht lesbar (z. B. offline). */
export type Accounts = ReadonlyMap<string, RawDoc['data']> | 'error' | null;

type Origin = { readonly byUid?: string } | null | undefined;

/** Zugang in Worten, nie die Konto-Kennung. */
export function accountText(byUid: string | undefined, playerId: string, accounts: Accounts): string {
  if (!byUid) return 'Konto nicht gespeichert';
  if (accounts === null) return 'Zugang wird geladen …';
  if (accounts === 'error') return 'Zugang gerade nicht abrufbar';
  const member = accounts.get(byUid);
  if (!member) return 'gelöschter Zugang';
  const role = normalizeRole(member['role']);
  const own = member['playerId'] === playerId;
  const name = role === 'parent' ? 'Eltern-Zugang' : role === 'player' ? 'Spieler-Zugang' : role === 'trainer' ? 'Trainer-Konto' : 'anderer Zugang';
  const created = (member['createdAt'] as { toDate?: () => Date } | null | undefined)?.toDate?.();
  return [name, (role === 'player' || role === 'parent') && !own ? 'eines anderen Spielers' : '', sinceText(created)].filter(Boolean).join(' ');
}

/** „Eingetragen mit: …“ für einen Termin; Anstrengung und Befinden getrennt, wenn sie von verschiedenen Konten sind. */
export function originText(report: Origin, wellness: Origin, playerId: string, accounts: Accounts): string {
  const exertion = report ? accountText(report.byUid, playerId, accounts) : null;
  const feeling = wellness ? accountText(wellness.byUid, playerId, accounts) : null;
  if (report && wellness && report.byUid !== wellness.byUid) return `Eingetragen mit: Anstrengung – ${exertion}; Befinden – ${feeling}`;
  return `Eingetragen mit: ${exertion ?? feeling ?? ''}`;
}

/** Hinweis, wenn eine Angabe für ein anderes Datum eingetragen wurde als das, auf dem der Termin heute steht; sonst null. */
export function dateMismatchText(event: TeamEvent, report: SelfReport | null, wellness: WellnessEntry | null): string | null {
  const moved = (entry: { readonly date: string } | null) => entry !== null && entry.date !== '' && entry.date !== event.date;
  const dates = [...new Set([report, wellness].flatMap((entry) => (entry && moved(entry) ? [entry.date] : [])))].sort();
  if (dates.length === 0) return null;
  const ignored = report && moved(report) && !countsReport(event, report) ? ' Die Anstrengung des Spielers zählt hier nicht, es gilt der Wert des Trainerteams.' : '';
  return `Datum passt nicht: eingetragen für den ${dates.map(formatDate).join(' und ')}, der Termin steht jetzt am ${formatDate(event.date)}.${ignored}`;
}
