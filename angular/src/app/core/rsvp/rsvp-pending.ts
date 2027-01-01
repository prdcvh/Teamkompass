import { signal } from '@angular/core';
import { OFFLINE_AFTER_MS } from '../shell/sync.service';

/** Die zuletzt gegebene Antwort zu einem Termin. */
export interface PendingAnswer {
  /** Anmeldung, Stand und Grund: Derselbe Tipp noch einmal schreibt nichts Neues. */
  readonly key: string;
  result: Promise<boolean>;
}

/** Nicht gespeicherte Rückmeldung; `title` nennt den Termin, auch wenn seine Karte gerade nicht zu sehen ist. */
export interface RsvpError {
  readonly title: string;
  readonly text: string;
}

/**
 * Buchführung über noch nicht bestätigte Zu- und Absagen (SCRUM-575). Ohne Netz bestätigt die Datenbank erst später, und
 * bis dahin wird nichts gesperrt: Deshalb muss je Termin feststehen, welche Antwort die letzte war, was noch unterwegs ist
 * und welche Meldung dazugehört.
 */
export class RsvpPending {
  /** Fehler beim Speichern je Event-ID; verschwindet mit der nächsten Antwort zu diesem Termin. */
  readonly errors = signal<ReadonlyMap<string, RsvpError>>(new Map());
  /**
   * Termine, deren Antwort auf das Netz wartet: nach {@link OFFLINE_AFTER_MS}, ohne Netz sofort. Bis dahin ändert sich
   * bei gutem Netz nichts an der Anzeige.
   */
  readonly waiting = signal<ReadonlySet<string>>(new Set());

  private readonly latest = new Map<string, PendingAnswer>();
  /** Termine, deren letzte Antwort von hier noch nicht bestätigt ist. */
  private readonly sending = new Set<string>();
  /** Termine, deren eigene Rückmeldung laut Datenbank noch nicht beim Server ist (auch von vor einem Neustart). */
  private readonly unsent = new Set<string>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  /** Genau diese Antwort ist schon unterwegs (Doppeltipp)? Dann ihr Ergebnis. */
  running(eventId: string, key: string): Promise<boolean> | null {
    const last = this.latest.get(eventId);
    return last?.key === key && this.sending.has(eventId) ? last.result : null;
  }

  /** Neue Antwort: löst die vorige samt ihrer Meldung ab. Meldungen zu Terminen außerhalb von `known` entfallen mit. */
  begin(eventId: string, key: string, known: readonly string[]): PendingAnswer {
    const answer: PendingAnswer = { key, result: Promise.resolve(false) };
    this.latest.set(eventId, answer);
    this.errors.update((map) => new Map([...map].filter(([id]) => id !== eventId && known.includes(id))));
    this.sending.add(eventId);
    this.track(eventId);
    return answer;
  }

  isLatest(eventId: string, answer: PendingAnswer): boolean {
    return this.latest.get(eventId) === answer;
  }

  /** Der Server hat angenommen oder abgelehnt. Eine überholte Antwort ändert nichts mehr. */
  settle(eventId: string, answer: PendingAnswer): void {
    if (!this.isLatest(eventId, answer)) return;
    this.sending.delete(eventId);
    this.track(eventId);
  }

  fail(eventId: string, error: RsvpError): void {
    this.errors.update((map) => new Map(map).set(eventId, error));
  }

  setUnsent(eventId: string, unsent: boolean): void {
    if (unsent) this.unsent.add(eventId);
    else this.unsent.delete(eventId);
    this.track(eventId);
  }

  reset(): void {
    this.latest.clear();
    this.sending.clear();
    this.unsent.clear();
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.waiting.set(new Set());
    this.errors.set(new Map());
  }

  private track(eventId: string): void {
    const add = () => this.waiting.update((set) => new Set(set).add(eventId));
    if (this.sending.has(eventId) || this.unsent.has(eventId)) {
      if (this.waiting().has(eventId)) return;
      if (navigator.onLine === false) add();
      else if (!this.timers.has(eventId)) this.timers.set(eventId, setTimeout(add, OFFLINE_AFTER_MS));
      return;
    }
    clearTimeout(this.timers.get(eventId));
    this.timers.delete(eventId);
    if (this.waiting().has(eventId)) this.waiting.update((set) => new Set([...set].filter((id) => id !== eventId)));
  }
}
