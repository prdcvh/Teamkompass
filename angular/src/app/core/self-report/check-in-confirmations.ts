import { signal } from '@angular/core';

/** Ein neuer Check-in, dessen Speichern die Datenbank bestätigt hat. */
export interface ConfirmedCheckIn {
  readonly eventId: string;
  /** Laufende Nummer beim Antippen von „Speichern“, siehe {@link CheckInConfirmations.started}. */
  readonly seq: number;
}

/**
 * Welche neuen Check-ins des gerade geladenen Spielers sind wirklich gespeichert (SCRUM-556)? Die Datenbank zeigt eine Angabe
 * schon an, während sie nur auf dem Gerät vorgemerkt ist. Bis zur Bestätigung steht sie in {@link unconfirmed} und zählt nicht für
 * die Serie; danach meldet {@link confirmed} sie genau einmal. Korrekturen einer vorhandenen Angabe kommen hier nicht vor.
 */
export class CheckInConfirmations {
  readonly unconfirmed = signal<ReadonlySet<string>>(new Set());
  readonly confirmed = signal<ConfirmedCheckIn | null>(null);
  /** Nummer des zuletzt begonnenen Speicherns; eine Anzeige reagiert nur auf Nummern, die nach ihrem Öffnen vergeben wurden. */
  started = 0;
  /** Abgelehnt, aber noch in der Anzeige der Datenbank: Die nimmt die Angabe erst mit der nächsten Meldung zurück. */
  private readonly rejected = new Set<string>();

  /** Speichern beginnt. `known` = Zu dem Termin gibt es schon eine Angabe, es ist also eine Korrektur. */
  begin(eventId: string, known: boolean): number {
    this.started += 1;
    this.rejected.delete(eventId);
    if (!known) this.unconfirmed.update((set) => new Set(set).add(eventId));
    return this.started;
  }

  confirm(eventId: string, seq: number): void {
    if (!this.unconfirmed().has(eventId)) return;
    this.drop([eventId]);
    this.confirmed.set({ eventId, seq });
  }

  /** `shown` = Die Angabe steht noch in den geladenen Daten. */
  reject(eventId: string, shown: boolean): void {
    if (shown) this.rejected.add(eventId);
    else this.drop([eventId]);
  }

  /** Neue Meldung der Datenbank; `settled` = ohne vorgemerkte Änderungen, abgelehnte Angaben sind also zurückgenommen. */
  received(settled: boolean): void {
    if (settled && this.rejected.size) this.drop([...this.rejected]);
  }

  reset(): void {
    this.rejected.clear();
    this.unconfirmed.set(new Set());
    this.confirmed.set(null);
  }

  private drop(eventIds: readonly string[]): void {
    for (const id of eventIds) this.rejected.delete(id);
    this.unconfirmed.update((set) => new Set([...set].filter((id) => !eventIds.includes(id))));
  }
}
