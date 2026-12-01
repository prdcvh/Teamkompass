import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { SessionService } from '../../core/auth/session.service';
import type { Player } from '../../core/player/player';
import type { Absence } from '../../core/records/absence';
import {
  COMPLAINT_ACTION,
  COMPLAINT_NO_DECISION,
  complaintSignal,
  complaintSignalText,
  injuryContext,
} from '../../core/self-report/complaint';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { formatDate, todayIso } from '../../core/shared/dates';

/**
 * Beschwerden-Prüfhinweis im Spielerprofil (SCRUM-273), nur für Trainer und Medizin. Steht getrennt über der
 * Belastungsampel: gemeldete Schmerzen oder Krankheit werden nie durch niedrige Last überstimmt, und weder Ampel noch
 * Verfügbarkeit ändern sich dadurch automatisch. Ohne Antwort heißt es „keine Angabe“ (nie „schmerzfrei“).
 * Ohne Zusatz-Einwilligung gibt es die Frage nicht – dann zeigt die Karte nichts.
 */
@Component({
  selector: 'tk-complaint-signal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as v) {
      @if (v.state === 'reported') {
        <div class="complaint" role="alert" data-test="complaint-reported">
          <strong class="complaint-title">Beschwerden gemeldet – vorrangig prüfen</strong>
          <span>{{ v.text }}</span>
          @if (v.context) {
            <span data-test="complaint-context">Kontext: {{ v.context }}</span>
          }
          <b>{{ action }}</b>
          <small>{{ noDecision }} Die Belastungsampel bewertet nur die Trainingslast und ist keine Entwarnung für diese Beschwerden.</small>
        </div>
      } @else if (v.state === 'none') {
        <small class="complaint-quiet" data-test="complaint-none">Beschwerden: zuletzt keine angegeben (am {{ v.date }})</small>
      } @else {
        <small class="complaint-quiet" data-test="complaint-unknown">Beschwerden: keine aktuelle Angabe – das heißt nicht beschwerdefrei.</small>
      }
    }
  `,
  styles: `
    :host { display: block; }
    .complaint {
      display: grid;
      gap: 4px;
      margin-top: var(--tk-space-4);
      padding: var(--tk-space-3);
      color: var(--tk-ink, inherit);
      background: var(--tk-soft-red);
      border-left: 4px solid var(--tk-red);
      border-radius: var(--tk-radius-sm);
      overflow-wrap: anywhere;
    }
    .complaint-title { color: var(--tk-red); }
    .complaint-quiet { display: block; margin-top: var(--tk-space-3); color: var(--tk-muted); }
  `,
})
export class ComplaintSignal {
  readonly player = input.required<Player>();
  readonly absences = input<readonly Absence[]>([]);

  private readonly session = inject(SessionService);
  private readonly reports = inject(SelfReportsService);
  protected readonly action = COMPLAINT_ACTION;
  protected readonly noDecision = COMPLAINT_NO_DECISION;

  protected readonly view = computed(() => {
    const role = this.session.role();
    const player = this.player();
    if ((role !== 'trainer' && role !== 'physio') || this.reports.playerId() !== player.id || !this.reports.wellnessReadable()) return null;
    const today = todayIso();
    const signal = complaintSignal([...this.reports.wellness().values()], today);
    if (signal.state === 'reported') {
      return { state: 'reported' as const, text: complaintSignalText(signal), context: injuryContext(player, this.absences(), today) };
    }
    // Ohne Zusatz-Einwilligung wird nicht gefragt; eine ältere Antwort bleibt aber sichtbar (oben).
    if (player.complaintConsent !== true) return null;
    return signal.state === 'none' ? { state: 'none' as const, date: formatDate(signal.date) } : { state: 'unknown' as const };
  });
}
