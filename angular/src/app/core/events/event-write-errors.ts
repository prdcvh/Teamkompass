import { Injectable, inject } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import { SessionService } from '../auth/session.service';
import { type EventState, EventsApi } from '../firebase/events.api';

/**
 * Verständliche Meldung, wenn eine Eingabe zu einem Termin abgelehnt wird (SCRUM-513): Meist hat ein anderer Trainer den
 * Termin inzwischen gelöscht. Die Datenbank sagt nur „verweigert“ – deshalb wird einmal nachgesehen, ob es ihn noch gibt.
 */
@Injectable({ providedIn: 'root' })
export class EventWriteErrors {
  private readonly api = inject(EventsApi);
  private readonly session = inject(SessionService);

  /** Text zum Fehler, ohne den Satz davor („Bewertung konnte nicht gespeichert werden.“). */
  async text(eventId: string, error: unknown): Promise<string> {
    const state = await this.stateAfter(eventId, error);
    if (state === 'missing') return 'Der Termin wurde inzwischen gelöscht.';
    if (state === 'deleting') return 'Der Termin wird gerade gelöscht und nimmt keine Eingaben mehr an.';
    return authErrorMessage(errorCode(error), this.session.role());
  }

  /** Wurde abgelehnt, weil es den Termin nicht mehr gibt? Für automatische Einträge, die dann niemand mehr braucht. */
  async isGone(eventId: string, error: unknown): Promise<boolean> {
    return (await this.stateAfter(eventId, error)) !== 'active';
  }

  private async stateAfter(eventId: string, error: unknown): Promise<EventState> {
    const code = errorCode(error);
    if (code.includes('not-found')) return 'missing';
    if (!code.includes('permission-denied')) return 'active';
    try {
      return await this.api.readEventState(eventId);
    } catch (failure) {
      console.warn(failure);
      return 'active'; // nicht prüfbar: die allgemeine Meldung zeigen
    }
  }
}
