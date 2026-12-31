/**
 * MVP und Rangliste (SCRUM-105, SCRUM-571): aus den Trainingspunkten (SCRUM-104) wird automatisch eine Rangliste für die
 * laufende Woche (Montag bis Sonntag) und den laufenden Kalendermonat berechnet. Sie enthält immer die ganze Mannschaft,
 * auch Spieler mit 0 oder negativen Punkten. Es zählen nur Events, die Punkte vergeben (`countsPoints`). Gleichstand:
 * Gleichplatzierte teilen sich den Platz, der nächste Platz wird übersprungen (1, 1, 3). Pokale (Platz 1 bis 3) und MVP
 * (Platz 1) gibt es nur mit Punkten über 0 – sonst bekäme eine Mannschaft ohne Punkte lauter Goldpokale.
 *
 * Spieler dürfen die Punkte anderer Spieler nicht lesen. Deshalb speichert der Trainer die fertige Rangliste
 * (Platz, Name, Punkte) in einem eigenen Dokument `meta/ranking`, das Spieler und Eltern des Teams lesen dürfen.
 */
import { addDays } from '../shared/dates';

/**
 * Sehen Spieler und Eltern die Punktzahl der anderen? Offene Frage an den PO (SCRUM-105): vorerst ja. Bei `false`
 * schreibt der Trainer nur Platz und Name ins Ranglisten-Dokument; die Punkte verlassen den Trainer-Bereich dann nie.
 */
export const RANKING_SHOWS_POINTS_TO_PLAYERS = true;

/** Ein Zeitraum (beide Grenzen einschließlich), als ISO-Datum. */
export interface Period {
  readonly from: string;
  readonly to: string;
}

export interface RankingEntry {
  /** 0 = ohne Platz (Zeitraum noch nicht berechnet oder ausgeblendete Punkte ohne Wertung). */
  readonly rank: number;
  readonly name: string;
  /** Fehlt, wenn die Punktzahl für Spieler ausgeblendet ist. */
  readonly points?: number;
}

/** Rangliste eines Zeitraums. */
export interface PeriodRanking extends Period {
  readonly entries: readonly RankingEntry[];
  /** true = ganze Mannschaft (SCRUM-571). Fehlt bei älteren Dokumenten, die nur die ersten fünf Plätze enthalten. */
  readonly complete?: boolean;
}

/**
 * Was für den laufenden Zeitraum gezeigt wird: `full` die ganze Mannschaft, `partial` ein älteres Dokument mit nur den
 * ersten Plätzen, `pending` der Zeitraum ist noch nicht berechnet (dann höchstens die Namen, ohne Plätze und Punkte).
 */
export interface RankingView {
  readonly state: 'full' | 'partial' | 'pending';
  readonly entries: readonly RankingEntry[];
}

/** Inhalt von `meta/ranking`. */
export interface Ranking {
  readonly week: PeriodRanking;
  readonly month: PeriodRanking;
  /** Zeitpunkt der Berechnung (ISO-Zeitstempel), nur zur Information. */
  readonly updatedAt: string;
}

/** Woche von Montag bis Sonntag, in der das Datum liegt. */
export function weekPeriod(date: string): Period {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const from = addDays(date, -((weekday + 6) % 7));
  return { from, to: addDays(from, 6) };
}

/** Kalendermonat, in dem das Datum liegt. */
export function monthPeriod(date: string): Period {
  const from = `${date.slice(0, 8)}01`;
  const next = new Date(`${from}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { from, to: addDays(next.toISOString().slice(0, 10), -1) };
}

export function inPeriod(date: string, period: Period): boolean {
  return date >= period.from && date <= period.to;
}

/** Summe je Spieler → Rangliste aller Spieler: absteigend, gleiche Punkte = gleicher Platz, dann nach Name. */
export function rankPlayers(totals: readonly { readonly name: string; readonly points: number }[]): RankingEntry[] {
  const sorted = [...totals].sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, 'de'));
  let rank = 0;
  return sorted.map((entry, index) => {
    if (index === 0 || entry.points !== sorted[index - 1].points) rank = index + 1;
    return { rank, name: entry.name, points: entry.points };
  });
}

/** Zählt dieser Platz (Pokal, MVP)? Nur mit Punkten über 0; bei ausgeblendeten Punkten entscheidet der Platz. */
export function isPlaced(entry: RankingEntry): boolean {
  return entry.rank > 0 && (entry.points === undefined || entry.points > 0);
}

export type Trophy = 'gold' | 'silver' | 'bronze';

const TROPHIES: readonly Trophy[] = ['gold', 'silver', 'bronze'];

/** Pokal nach dem Platz (nicht nach der Zeile); null ab Platz 4 und ohne Punkte. */
export function trophyFor(entry: RankingEntry): Trophy | null {
  return isPlaced(entry) ? (TROPHIES[entry.rank - 1] ?? null) : null;
}

/** Platzzahl für die Anzeige; null, solange niemand in der Liste Punkte hat (sonst stünde überall „Platz 1“). */
export function shownRank(entry: RankingEntry, list: readonly RankingEntry[]): number | null {
  return entry.rank > 0 && list.some(isPlaced) ? entry.rank : null;
}

/** Entfernt die Punktzahlen (wenn Spieler sie nicht sehen sollen); ohne Punkte über 0 bleibt auch kein Platz. */
export function withoutPoints(entries: readonly RankingEntry[]): RankingEntry[] {
  return entries.map((entry) => ({ rank: isPlaced(entry) ? entry.rank : 0, name: entry.name }));
}

/** Liest ein Ranglisten-Dokument defensiv (Spieler lesen fremde Daten nur über dieses Dokument). Unbrauchbar → null. */
export function rankingFromDoc(data: Readonly<Record<string, unknown>> | null): Ranking | null {
  if (!data) return null;
  const week = periodFromDoc(data['week']);
  const month = periodFromDoc(data['month']);
  if (!week || !month) return null;
  return { week, month, updatedAt: typeof data['updatedAt'] === 'string' ? data['updatedAt'] : '' };
}

function periodFromDoc(value: unknown): PeriodRanking | null {
  if (!value || typeof value !== 'object') return null;
  const { from, to, entries, complete } = value as Record<string, unknown>;
  if (typeof from !== 'string' || typeof to !== 'string' || !Array.isArray(entries)) return null;
  const list: RankingEntry[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const { rank, name, points } = entry as Record<string, unknown>;
    if (typeof rank !== 'number' || typeof name !== 'string') continue;
    list.push(typeof points === 'number' ? { rank, name, points } : { rank, name });
  }
  return complete === true ? { from, to, entries: list, complete } : { from, to, entries: list };
}

export function docFromRanking(ranking: Ranking): Record<string, unknown> {
  const period = (value: PeriodRanking) => ({
    from: value.from,
    to: value.to,
    entries: value.entries.map((entry) => ({ ...entry })),
    ...(value.complete ? { complete: true } : {}),
  });
  return { week: period(ranking.week), month: period(ranking.month), updatedAt: ranking.updatedAt };
}

/**
 * Anzeige eines Zeitraums. Passt der gespeicherte nicht zu heute (z. B. neue Woche, der Trainer war noch nicht da), gelten
 * seine Punkte nicht: Gezeigt werden dann nur die Namen der jüngsten vollständigen Liste, ohne Plätze und Punkte – nie
 * erfundene Nullen.
 */
export function viewFor(stored: Ranking | null, span: 'week' | 'month', current: Period): RankingView {
  const own = stored?.[span];
  if (own && own.from === current.from && own.to === current.to) return { state: own.complete ? 'full' : 'partial', entries: own.entries };
  const latest = [stored?.week, stored?.month]
    .filter((period): period is PeriodRanking => period?.complete === true)
    .sort((a, b) => b.to.localeCompare(a.to))[0];
  const names = (latest?.entries ?? []).map((entry) => entry.name).sort((a, b) => a.localeCompare(b, 'de'));
  return { state: 'pending', entries: names.map((name) => ({ rank: 0, name })) };
}

/** Gleiche Inhalte (ohne Zeitstempel)? Dann muss nichts neu geschrieben werden. */
export function sameRanking(a: Ranking | null, b: Ranking): boolean {
  if (!a) return false;
  return JSON.stringify(docFromRanking({ ...a, updatedAt: '' })) === JSON.stringify(docFromRanking({ ...b, updatedAt: '' }));
}
