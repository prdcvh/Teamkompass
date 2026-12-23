import { Injectable, computed, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { SessionService } from './session.service';

/**
 * Für wen ein Ablauf arbeitet, der mehrere Schritte nacheinander macht (speichern, lesen, wieder speichern). Vor dem ersten
 * `await` den {@link stamp} holen und nach jedem Warten mit {@link isCurrent} prüfen: Nach Abmelden oder Teamwechsel startet
 * kein weiterer Schritt, und weder Daten noch Meldungen landen beim neuen Team (SCRUM-520, SCRUM-523).
 */
@Injectable({ providedIn: 'root' })
export class SessionScope {
  private readonly session = inject(SessionService);
  private readonly team = inject(CurrentTeam);

  /** Team, Konto und Rolle (als Signal, um beim Wechsel aufzuräumen). */
  readonly owner = computed(() => `${this.team.id()}|${this.session.uid()}|${this.session.role()}`);

  /** Team, Konto, Rolle und Zahl der Abmeldungen/Teamwechsel. Wird sofort gelesen, nicht erst im nächsten Effektlauf. */
  stamp(): string {
    return `${this.session.clearCount}|${this.owner()}`;
  }

  /** false = seit `startedAt` abgemeldet oder Team gewechselt (auch hin und zurück). */
  isCurrent(startedAt: string): boolean {
    return startedAt === this.stamp();
  }
}
