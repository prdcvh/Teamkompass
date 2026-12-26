import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { LoadAssessment } from '../../core/analysis/load-assessment';
import { LoadAssessmentService } from '../../core/analysis/load-assessment.service';
import { loadGuidance } from '../../core/analysis/load-guidance';
import { MEASUREMENT_CHECK_LABEL } from '../../core/analysis/risk';
import { EventAreaMemory } from '../event-rating/event-areas';
import { Button } from '../../ui/button/button';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { LoadDetails } from './load-details';
import { LoadVerdict } from './load-verdict';

/**
 * Belastung im Spielerprofil des Trainers (SCRUM-512, Aufbau seit SCRUM-554): Einordnung mit Grund und nächstem Schritt,
 * die vorhandene Aktion dazu, getrennt davon die Verfügbarkeit. Werte, Vergleich und Regelwerk stehen in „Details zur
 * Belastung“. Dieselbe Einordnung sieht der Spieler unter „Mein Profil“ (`<tk-member-load-card>`).
 */
@Component({
  selector: 'tk-load-explanation',
  imports: [Button, Disclosure, LoadDetails, LoadVerdict, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let a = assessment();
    @let g = guidance();
    <section class="risk" [attr.data-status]="g.status" aria-labelledby="load-title">
      <h2 id="load-title">Belastung</h2>
      <tk-load-verdict [guidance]="g" [stepAsButton]="g.status === 'insufficient' && (!!backfillId() || reload())">
        @if (reload()) {
          <button tkButton size="sm" type="button" data-test="load-retry" (click)="service.retry()">Erneut versuchen</button>
        }
        @if (backfillId(); as id) {
          <a tkButton size="sm" variant="neutral" data-test="risk-backfill" [routerLink]="['/events', id]" (click)="openAttendance(id)">Anwesenheit nachtragen</a>
        }
        @if (growth()) {
          <button type="button" class="lx-link" data-test="lx-growth-link" (click)="growthRequested.emit()">Zum Verlauf „Wachstum, Belastung und Befinden“</button>
        }
      </tk-load-verdict>
      @if (a.risk.flaggedMeasurementDates.length) {
        <strong class="risk-check" data-test="risk-measurement-check">{{ measurementLabel }}</strong>
      }
      <tk-disclosure summary="Details zur Belastung">
        <tk-load-details [assessment]="a" [guidance]="g" audience="trainer" />
      </tk-disclosure>
      <small class="risk-disclaimer" data-test="risk-disclaimer">Hinweis zur Trainingssteuerung – keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe.</small>
      <small class="risk-availability" [attr.data-availability]="a.risk.availability.key">Verfügbarkeit (getrennt von der Belastung): <b>{{ a.risk.availability.label }}</b>@if (a.risk.availability.action) { – {{ a.risk.availability.action }}}</small>
    </section>
  `,
})
export class LoadExplanationCard {
  readonly assessment = input.required<LoadAssessment>();
  /** Nur der Trainer trägt Anwesenheit nach. */
  readonly trainer = input(true);
  /** Weg zum vorhandenen Verlauf „Wachstum, Belastung und Befinden“ (SCRUM-257) statt ihn hier zu wiederholen. */
  readonly growthRequested = output<void>();
  private readonly eventAreas = inject(EventAreaMemory);
  protected readonly service = inject(LoadAssessmentService);

  protected readonly guidance = computed(() => loadGuidance(this.assessment(), 'trainer'));
  protected readonly reload = computed(() => this.assessment().failed.length > 0);
  protected readonly backfillId = computed(() => (this.trainer() && this.guidance().attendanceMissing ? this.assessment().openEventId : null));
  protected readonly growth = computed(() => this.assessment().risk.signals.some((signal) => signal.key === 'growth'));
  protected readonly measurementLabel = MEASUREMENT_CHECK_LABEL;

  /** Der Link führt zu einem vergangenen Termin; gesucht ist dort die Anwesenheit, nicht die vorgewählte Bewertung. */
  protected openAttendance(eventId: string): void {
    this.eventAreas.remember(eventId, 'attendance');
  }
}
