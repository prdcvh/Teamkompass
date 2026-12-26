import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { LoadAssessmentService, type LoadState } from '../../core/analysis/load-assessment.service';
import { COMPLAINT_STEP, type LoadAudience } from '../../core/analysis/load-member-texts';
import { complaintSignalText } from '../../core/self-report/complaint';
import { Button } from '../../ui/button/button';

/** Belastung lädt oder konnte nicht geladen werden (SCRUM-554): nie eine Stufe, schon bekannte Beschwerden bleiben stehen. */
@Component({
  selector: 'tk-load-pending',
  imports: [Button],
  template: `
    @if (complaint(); as text) {
      <p class="reason" data-test="load-reason">{{ text }}</p>
      <p data-test="load-step"><b>Jetzt:</b> {{ step() }}</p>
    }
    @if (state().kind === 'loading') {
      <p role="status">Belastung wird geladen …</p>
    } @else {
      <p role="alert">Die Belastung konnte nicht geladen werden. Das ist keine Entwarnung.</p>
      <button tkButton size="sm" type="button" data-test="load-retry" (click)="service.retry()">Erneut versuchen</button>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadPending {
  readonly state = input.required<LoadState>();
  readonly audience = input.required<LoadAudience>();
  protected readonly service = inject(LoadAssessmentService);
  protected readonly complaint = computed(() => {
    const state = this.state();
    return state.kind !== 'ready' && state.complaint ? `${complaintSignalText(state.complaint)}.` : '';
  });
  protected readonly step = computed(() => COMPLAINT_STEP[this.audience()]);
}
