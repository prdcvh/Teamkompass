import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { type PlanFeature, type PlanTier, type TeamPlan, effectiveTier, featureAllowed } from './plan';

/**
 * Plan des geöffneten Teams für die Oberfläche (SCRUM-431). Seiten fragen nur `allows('load')` usw.; welche Funktion zu
 * welchem Plan gehört, steht allein in core/plan/plan.ts (FEATURE_TIERS). Liest das Plan-Signal des Teams, damit
 * Vorlagen neu rechnen, sobald die Team-Angaben geladen sind oder das Team gewechselt wird.
 */
@Injectable({ providedIn: 'root' })
export class PlanService {
  private readonly team = inject(CurrentTeam);
  /** Uhr – in Tests ersetzbar. */
  clock: () => Date = () => new Date();

  plan(): TeamPlan {
    return this.team.plan();
  }

  tier(): PlanTier {
    return effectiveTier(this.team.plan(), this.clock());
  }

  allows(feature: PlanFeature): boolean {
    return featureAllowed(feature, this.team.plan(), this.clock());
  }
}
