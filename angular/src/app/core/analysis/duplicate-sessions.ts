/**
 * Doppelt eingetragene Termine in der Belastung (SCRUM-454). Reine Funktion; die Belastung je Eintrag kommt aus risk.ts.
 *
 * Als doppelt gelten Einträge **eines Spielers** mit Teilnahme, die am selben Tag, zur selben **bekannten** Uhrzeit und von
 * derselben Art sind. Gezählt wird nur der Eintrag mit der höchsten Belastung (bei Gleichstand: mehr Minuten) – ein
 * Eingabefehler soll die Last nicht verdoppeln, aber auch nicht kleiner machen. Damit nichts Echtes verschwindet:
 * - Termine ohne Uhrzeit werden nie zusammengefasst.
 * - Spiele gegen verschiedene (eingetragene) Gegner zählen alle, z. B. ein Turnier, bei dem jedes Spiel mit der
 *   Turnier-Anfangszeit angelegt ist. Der Trainer sieht trotzdem den Hinweis.
 *   Ein Spiel ohne Gegner zur selben Zeit ist dann der Doppeleintrag eines davon, auch mit der höheren Belastung
 *   (SCRUM-510). Ausnahme: Nur beim Eintrag ohne Gegner steht eine Teilnahme – dann bleibt sie erhalten. Welche Gegner
 *   es gibt, zeigen alle übergebenen Einträge, auch solche ohne Teilnahme (gleich für Belastung und Statistik).
 * - Einheiten außerhalb des Teams (extra-sessions.ts) haben ihre eigene Doppelregel und bleiben hier außen vor.
 * Spielstatistik, Anwesenheit und Noten nutzen dieselbe Regel (counted-sessions.ts, SCRUM-497).
 * „Zwei sehr harte Einheiten“ (hard-sessions.ts) bekommt weiter alle Einträge und behandelt gleichzeitige als einen Block.
 */
import type { TeamEvent } from '../events/event';
import type { EventRating } from '../profile/profile';
import { formatDate } from '../shared/dates';

export interface DuplicateSessions<T = EventRating> {
  /** Diese Einträge gehen nicht in die Belastung ein. */
  readonly dropped: ReadonlySet<T>;
  /** Nicht gezählter Eintrag → der Eintrag, der für ihn zählt. */
  readonly replacedBy: ReadonlyMap<T, T>;
  /** Zeitpunkte mit mehreren Einträgen; `merged`: mindestens einer davon zählt nicht. Neueste zuerst. */
  readonly slots: readonly { readonly type: TeamEvent['type']; readonly date: string; readonly startTime: string; readonly merged: boolean }[];
}

const opponent = (event: TeamEvent) => (event.type === 'Spiel' ? (event.opponent ?? '').trim().toLowerCase() : '');
const sameOpponent = (a: TeamEvent, b: TeamEvent) => !opponent(a) || !opponent(b) || opponent(a) === opponent(b);

/** @param measure Belastung und Minuten eines Eintrags; `null`, wenn er ohnehin nicht zählt (z. B. ohne Teilnahme). */
export function findDuplicateSessions<T extends { readonly event: TeamEvent }>(items: readonly T[], measure: (item: T) => { load: number; minutes: number } | null): DuplicateSessions<T> {
  const bySlot = new Map<string, { item: T; load: number; minutes: number }[]>();
  const opponents = new Map<string, Set<string>>();
  for (const item of items) {
    const { date, startTime, type } = item.event;
    if (!startTime) continue;
    const key = `${date}|${startTime}|${type}`;
    if (opponent(item.event)) opponents.set(key, (opponents.get(key) ?? new Set()).add(opponent(item.event)));
    const measured = measure(item);
    if (!measured) continue;
    bySlot.set(key, [...(bySlot.get(key) ?? []), { item, ...measured }]);
  }
  const replacedBy = new Map<T, T>();
  const slots: DuplicateSessions['slots'][number][] = [];
  for (const [key, entries] of bySlot) {
    if (entries.length < 2) continue;
    // Bei mehreren Gegnern zuerst die Spiele mit Gegner, sonst würde der Eintrag ohne Gegner alle aufnehmen.
    const several = (opponents.get(key)?.size ?? 0) > 1;
    const last = (item: T) => Number(several && !opponent(item.event));
    const kept: { item: T; load: number }[] = [];
    for (const { item, load } of [...entries].sort((a, b) => last(a.item) - last(b.item) || b.load - a.load || b.minutes - a.minutes || a.item.event.id.localeCompare(b.item.event.id))) {
      // Ein negatives Maß heißt „ohne Teilnahme“ (counted-sessions.ts); so ein Eintrag ersetzt nie eine Teilnahme.
      const same = kept.find((other) => sameOpponent(other.item.event, item.event) && (other.load >= 0 || load < 0));
      if (same) replacedBy.set(item, same.item);
      else kept.push({ item, load });
    }
    const { type, date, startTime } = entries[0].item.event;
    slots.push({ type, date, startTime: startTime!, merged: kept.length < entries.length });
  }
  slots.sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime));
  return { dropped: new Set(replacedBy.keys()), replacedBy, slots };
}

/** So viele Zeitpunkte nennt der Hinweis höchstens, der Rest als Anzahl. */
const NAMED_SLOTS = 2;

/** Was der Trainer bei einem Doppeleintrag prüfen kann – gleicher Wortlaut bei Belastung und Statistik. */
export const DUPLICATE_CHECK = 'Unter „Termine“ prüfen, ob ein Termin doppelt angelegt ist. Vor dem Löschen des überzähligen prüfen, an welchem Eintrag die Bewertungen hängen.';

/** Hinweistext für den Trainer; leer, wenn es nichts Doppeltes gibt. */
export function duplicateSessionsText(slots: DuplicateSessions['slots']): string {
  const part = (merged: boolean, intro: string, result: string) => {
    const found = slots.filter((slot) => slot.merged === merged);
    if (!found.length) return '';
    const named = found.slice(0, NAMED_SLOTS).map((slot) => `${slot.type} am ${formatDate(slot.date)}, ${slot.startTime} Uhr`);
    if (found.length > NAMED_SLOTS) named.push(`${found.length - NAMED_SLOTS} weitere`);
    return `${intro} (${named.join('; ')}): ${result}`;
  };
  return [part(true, 'Möglicher Doppeleintrag', 'nur einmal gezählt'), part(false, 'Gleiche Anstoßzeit, verschiedene Gegner', 'alle gezählt')].filter(Boolean).join(' · ');
}
