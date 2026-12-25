import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { LoadAssessmentService } from '../../core/analysis/load-assessment.service';
import { loadGuidance } from '../../core/analysis/load-guidance';
import type { Player } from '../../core/player/player';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { LoadDetails } from '../profile/load-details';
import { LoadPending } from '../profile/load-pending';
import { LoadVerdict } from '../profile/load-verdict';

/**
 * „Deine Belastung“ für Spieler und Eltern (SCRUM-554): dieselbe Einordnung wie beim Trainer, aber mit einem Schritt, den
 * der Spieler selbst tun kann. Kein Weg zur Anwesenheit (die trägt nur der Trainer ein) und nichts aus Trainernotizen.
 * Die Zahlen stehen in „Details zur Belastung“; der Inhalt klappt nur auf, Eingaben im Formular darüber bleiben stehen.
 */
@Component({
  selector: 'tk-member-load-card',
  imports: [Button, Card, Disclosure, LoadDetails, LoadPending, LoadVerdict],
  template: `
    <tk-card>
      <section aria-labelledby="sr-week">
        <h2 id="sr-week">{{ audience() === 'parent' ? 'Belastung' : 'Deine Belastung' }}</h2>
        @if (view(); as v) {
          <tk-load-verdict [guidance]="v.guidance" [stepAsButton]="v.guidance.status === 'insufficient' && v.assessment.failed.length > 0">
            @if (v.assessment.failed.length) {
              <button tkButton size="sm" type="button" data-test="load-retry" (click)="service.retry()">Erneut versuchen</button>
            }
            @if (canReport() && (v.guidance.status === 'continue' || v.guidance.status === 'insufficient')) {
              <button tkButton size="sm" type="button" data-test="load-report" (click)="reportRequested.emit()">Jetzt angeben</button>
            }
          </tk-load-verdict>
          @if (v.availability) {
            <small data-test="load-availability">Status, getrennt von der Belastung: <b>{{ v.availability }}</b></small>
          }
          <tk-disclosure summary="Details zur Belastung">
            <tk-load-details [assessment]="v.assessment" [guidance]="v.guidance" [audience]="audience()" />
          </tk-disclosure>
          <small>Hinweis fürs Training. Er sagt nicht, ob {{ audience() === 'parent' ? 'dein Kind' : 'du' }} gesund oder einsatzbereit {{ audience() === 'parent' ? 'ist' : 'bist' }}.</small>
        } @else {
          <tk-load-pending [state]="state()" [audience]="audience()" />
        }
      </section>
    </tk-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberLoadCard {
  readonly player = input.required<Player>();
  readonly now = input.required<Date>();
  readonly audience = input.required<'player' | 'parent'>();
  /** Zu einem Termin fehlt noch die eigene Angabe, das Formular dafür steht auf derselben Seite. */
  readonly canReport = input(false);
  readonly reportRequested = output<void>();

  protected readonly service = inject(LoadAssessmentService);
  protected readonly state = computed(() => this.service.state(this.player(), this.now()));
  protected readonly view = computed(() => {
    const state = this.state();
    if (state.kind !== 'ready') return null;
    const { assessment } = state;
    const { availability } = assessment.risk;
    return {
      assessment,
      guidance: loadGuidance(assessment, this.audience()),
      // „Fit“ steht schon oben auf der Seite; nach einem Widerruf wäre es außerdem nur eine Behauptung.
      availability: assessment.healthHidden || availability.key === 'fit' ? '' : availability.label,
    };
  });
}
