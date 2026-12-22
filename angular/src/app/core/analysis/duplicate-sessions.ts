/**
 * Doppelt eingetragene Termine in der Belastung (SCRUM-454). Reine Funktion; die Belastung je Eintrag kommt aus risk.ts.
 *
 * Als doppelt gelten Einträge **eines Spielers** mit Teilnahme, die am selben Tag, zur selben **bekannten** Uhrzeit und von
 * derselben Art sind. Gezählt wird nur der Eintrag mit der höchsten Belastung (bei Gleichstand: mehr Minuten) – ein
 * Eingabefehler soll die Last nicht verdoppeln, aber auch nicht kleiner machen. Damit nichts Echtes verschwindet:
 * - Termine ohne Uhrzeit werden nie zusammengefasst.
 * - Spiele gegen verschiedene (eingetragene) Gegner zählen alle, z. B. ein Turnier, bei dem jedes Spiel mit der
 *   Turnier-Anfangszeit angelegt ist. Der Trainer sieht trotzdem den Hinweis.
 * - Einheiten außerhalb des Teams (extra-sessions.ts) haben ihre eigene Doppelregel und bleiben hier außen vor.
 * „Zwei sehr harte Einheiten“ (hard-sessions.ts) bekommt weiter alle Einträge und behandelt gleichzeitige als einen Block.
 */
import type { TeamEvent } from '../events/event';
import type { EventRating } from '../profile/profile';
import { formatDate } from '../shared/dates';

export interface DuplicateSessions {
  /** Diese Einträge gehen nicht in die Belastung ein. */
  readonly dropped: ReadonlySet<EventRating>;
  /** Zeitpunkte mit mehreren Einträgen; `merged`: mindestens einer davon zählt nicht. Neueste zuerst. */
  readonly slots: readonly { readonly type: TeamEvent['type']; readonly date: string; readonly startTime: string; readonly merged: boolean }[];
}

const opponent = (event: TeamEvent) => (event.type === 'Spiel' ? (event.opponent ?? '').trim().toLowerCase() : '');
const sameOpponent = (a: TeamEvent, b: TeamEvent) => !opponent(a) || !opponent(b) || opponent(a) === opponent(b);

/** @param measure Belastung und Minuten eines Eintrags; `null` ohne Teilnahme (zählt ohnehin nicht). */
export function findDuplicateSessions(items: readonly EventRating[], measure: (item: EventRating) => { load: number; minutes: number } | null): DuplicateSessions {
  const bySlot = new Map<string, { item: EventRating; load: number; minutes: number }[]>();
  for (const item of items) {
    const { date, startTime, type } = item.event;
    const measured = startTime ? measure(item) : null;
    if (!measured) continue;
    const key = `${date}|${startTime}|${type}`;
    bySlot.set(key, [...(bySlot.get(key) ?? []), { item, ...measured }]);
  }
  const dropped = new Set<EventRating>();
  const slots: DuplicateSessions['slots'][number][] = [];
  for (const entries of bySlot.values()) {
    if (entries.length < 2) continue;
    const kept: EventRating[] = [];
    for (const { item } of [...entries].sort((a, b) => b.load - a.load || b.minutes - a.minutes || a.item.event.id.localeCompare(b.item.event.id))) {
      if (kept.some((other) => sameOpponent(other.event, item.event))) dropped.add(item);
      else kept.push(item);
    }
    const { type, date, startTime } = entries[0].item.event;
    slots.push({ type, date, startTime: startTime!, merged: kept.length < entries.length });
  }
  slots.sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime));
  return { dropped, slots };
}

/** So viele Zeitpunkte nennt der Hinweis höchstens, der Rest als Anzahl. */
const NAMED_SLOTS = 2;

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
