import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { LoadState } from '../../core/analysis/load-assessment.service';
import { loadGuidance } from '../../core/analysis/load-guidance';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Chip } from '../../ui/chip/chip';
import { SectionHead } from '../../ui/section-head/section-head';
import { LoadPending } from './load-pending';
import { LoadVerdict } from './load-verdict';

/**
 * Belastung in Kurzform auf der Übersicht des Profils (SCRUM-326): dieselbe Einordnung wie im Bereich „Belastung“
 * (`<tk-load-explanation>`, SCRUM-554), getrennt davon die Verfügbarkeit.
 */
@Component({
  selector: 'tk-load-summary-card',
  imports: [Button, Card, Chip, LoadPending, LoadVerdict, SectionHead],
  template: `
    <tk-card>
      <section aria-labelledby="load-summary-title">
        <tk-section-head heading="Belastung" headingId="load-summary-title">
          <button tkButton size="sm" type="button" data-testid="load-open" (click)="opened.emit()">Details<span class="tk-sr-only"> zur Belastung</span></button>
        </tk-section-head>
        @if (view(); as v) {
          <tk-load-verdict [guidance]="v.guidance" />
          @if (v.risk.flaggedMeasurementDates.length) {
            <p><tk-chip tone="amber">Messung prüfen</tk-chip></p>
          }
          <small>Hinweis zur Trainingssteuerung – keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe.</small>
          <small class="availability">Verfügbarkeit (getrennt von der Belastung): <b>{{ v.risk.availability.label }}</b>@if (v.risk.availability.action) { – {{ v.risk.availability.action }}}</small>
        } @else {
          <tk-load-pending [state]="load()" audience="trainer" />
        }
      </section>
    </tk-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadSummaryCard {
  readonly load = input.required<LoadState>();
  readonly opened = output<void>();

  protected readonly view = computed(() => {
    const load = this.load();
    return load.kind === 'ready' ? { guidance: loadGuidance(load.assessment, 'trainer'), risk: load.assessment.risk } : null;
  });
}
