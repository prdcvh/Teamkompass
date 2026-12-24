import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { loadExplanation } from '../../core/analysis/load-explanation';
import type { LoadStatusKey } from '../../core/analysis/load-status';
import type { InjuryRisk } from '../../core/analysis/risk';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Chip, type Tone } from '../../ui/chip/chip';
import { SectionHead } from '../../ui/section-head/section-head';

/** „Noch nicht beurteilbar“ bleibt neutral, nie grün: Fehlende Angaben sind keine Entwarnung. */
const TONES: Readonly<Record<LoadStatusKey, Tone>> = { continue: 'green', watch: 'blue', review: 'amber', insufficient: 'neutral' };

/**
 * Belastung in Kurzform auf der Übersicht des Profils (SCRUM-326): Stufe, wichtigster Grund, nächste Prüfung, getrennt davon
 * die Verfügbarkeit. Rechnet nichts selbst; Texte wie in `<tk-load-explanation>`, die im Bereich „Belastung“ alles zeigt.
 */
@Component({
  selector: 'tk-load-summary-card',
  imports: [Button, Card, Chip, SectionHead],
  template: `
    <tk-card>
      <section aria-labelledby="load-summary-title">
        <tk-section-head heading="Belastung" headingId="load-summary-title">
          <button tkButton size="sm" type="button" data-testid="load-open" (click)="opened.emit()">Details<span class="tk-sr-only"> zur Belastung</span></button>
        </tk-section-head>
        @if (risk(); as r) {
          <p class="line">
            <tk-chip [tone]="tone()" [attr.data-status]="r.status" data-testid="load-level">{{ r.level }}</tk-chip>
            @if (r.flaggedMeasurementDates.length) {
              <tk-chip tone="amber">Messung prüfen</tk-chip>
            }
          </p>
          <p>{{ text().reason }}</p>
          <p><b>Als Nächstes:</b> {{ text().next }}</p>
          <small>Hinweis zur Trainingssteuerung – keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe.</small>
          <small class="availability">Verfügbarkeit (getrennt von der Belastung): <b>{{ r.availability.label }}</b>@if (r.availability.action) { – {{ r.availability.action }}}</small>
        } @else {
          <p role="status">Wird geladen …</p>
        }
      </section>
    </tk-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadSummaryCard {
  /** null = noch nicht geladen. */
  readonly risk = input.required<InjuryRisk | null>();
  readonly opened = output<void>();

  protected readonly tone = computed(() => TONES[this.risk()?.status ?? 'insufficient']);
  protected readonly text = computed(() => {
    const risk = this.risk();
    if (!risk) return { reason: '', next: '' };
    const explanation = loadExplanation(risk);
    return { reason: explanation.noticed[0], next: explanation.checks[0] };
  });
}
