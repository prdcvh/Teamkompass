import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import type { PlanFeature } from '../../core/plan/plan';
import { PlanService } from '../../core/plan/plan.service';
import { PremiumHint } from './premium-hint';

/**
 * Zeigt den Inhalt nur, wenn der Plan des Teams die Funktion freischaltet; sonst den Premium-Hinweis (SCRUM-431).
 * Hinweis: Komponenten im Inhalt werden trotzdem angelegt (Inhaltsprojektion) – nur die Anzeige entfällt.
 */
@Component({
  selector: 'tk-premium-gate',
  imports: [PremiumHint],
  styles: ':host { display: contents; }',
  template: `@if (plan.allows(feature())) {
    <ng-content />
  } @else {
    <tk-premium-hint [feature]="feature()" />
  }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumGate {
  readonly feature = input.required<PlanFeature>();
  protected readonly plan = inject(PlanService);
}
