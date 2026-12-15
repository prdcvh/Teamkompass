import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { FEATURE_LABELS, type PlanFeature } from '../../core/plan/plan';

/**
 * Kurzer Hinweis an Stelle einer Premium-Funktion im Gratis-Plan (SCRUM-431). Sagt, was fehlt, und dass die Daten
 * erhalten bleiben. Bezahlen/Upgrade kommt erst mit SCRUM-432 – deshalb noch kein Knopf.
 */
@Component({
  selector: 'tk-premium-hint',
  template: `<aside class="premium-hint" role="note" data-testid="premium-hint" [attr.data-feature]="feature()">
    <span class="badge">Premium</span>
    <p>
      <strong>{{ label() }}</strong> gehört zu Premium und ist im Gratis-Plan ausgeblendet.
      Gespeicherte Daten bleiben erhalten und sind mit Premium sofort wieder da.
    </p>
  </aside>`,
  styleUrl: './premium-hint.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumHint {
  readonly feature = input.required<PlanFeature>();
  protected readonly label = computed(() => FEATURE_LABELS[this.feature()]);
}
