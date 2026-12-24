import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { loadSplitText } from '../../core/analysis/extra-sessions';
import type { InjuryRisk } from '../../core/analysis/risk';
import { numberLabel } from '../../core/profile/profile';
import { Card } from '../../ui/card/card';
import { InfoButton } from '../../ui/info-button/info-button';
import { SectionHead } from '../../ui/section-head/section-head';

/**
 * Bekannte Belastung im Bereich „Belastung“ des Profils (SCRUM-326): letzte 7 Tage neben dem Schnitt der 3 Wochen davor, beides
 * aus `injuryRisk`. Der Titel sagt, was mitzählt; ohne erfassten Termin steht dort keine 0.
 */
@Component({
  selector: 'tk-team-load-card',
  imports: [Card, InfoButton, SectionHead],
  template: `
    <tk-card [class.tk-compact]="!known()">
      <section aria-labelledby="team-load-title">
        <tk-section-head [heading]="heading()" headingId="team-load-title" kind="missing" [status]="known() ? '' : 'Keine erfassten Termine in den letzten 4 Wochen'">
          <tk-info topic="Was zählt zur Belastung?">
            <p>AU = Belastungseinheiten: Minuten × Anstrengung (0–10) je Termin.</p>
            <p>{{ risk().loadScopeText }}</p>
            <p>{{ risk().coverage.summary }}</p>
          </tk-info>
          @if (known()) {
            <small class="unit">AU</small>
          }
        </tk-section-head>
        @if (known()) {
          <ul class="bars">
            @for (row of rows(); track row.label) {
              <li>
                <div><strong>{{ row.label }}</strong><span>{{ row.value }}</span></div>
                <div class="bar" [class.muted-bar]="!$first" role="img" [attr.aria-label]="row.label + ' ' + row.value + ' AU'"><span [style.width.%]="row.percent"></span></div>
              </li>
            }
          </ul>
          @if (split(); as text) {
            <p class="split">Davon: {{ text }}</p>
          }
        }
      </section>
    </tk-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamLoadCard {
  readonly risk = input.required<InjuryRisk>();

  protected readonly heading = computed(() => (this.risk().loadScope === 'known-total' ? 'Bekannte Belastung' : 'Teamdaten'));
  protected readonly known = computed(() => this.risk().coverage.observed > 0 || this.risk().load > 0 || this.risk().baseline > 0);
  protected readonly split = computed(() => (this.risk().extraLoad > 0 ? loadSplitText(this.risk()) : ''));
  protected readonly rows = computed(() => {
    const { load, baseline } = this.risk();
    const most = Math.max(load, baseline, 1);
    return [
      { label: 'Letzte 7 Tage', value: numberLabel(load), percent: (load / most) * 100 },
      { label: 'Ø der 3 Wochen davor', value: numberLabel(baseline), percent: (baseline / most) * 100 },
    ];
  });
}
