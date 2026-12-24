import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { LEGACY_MODEL_LABEL } from '../../core/competence/competence-catalog';
import { type GradedEvent, gradeToPercent, skillAverages } from '../../core/profile/profile';
import { type RatingScale, scoreWithWord } from '../../core/ratings/rating-scale';
import { Card } from '../../ui/card/card';
import { InfoButton } from '../../ui/info-button/info-button';
import { SectionHead } from '../../ui/section-head/section-head';

/** Schnitt der vier Eventnoten (SCRUM-266): bisheriges Modell, kein Entwicklungsraster. die Einschränkung steht dabei (SCRUM-268). */
@Component({
  selector: 'tk-event-grades-card',
  imports: [Card, InfoButton, SectionHead],
  template: `
    <tk-card [class.tk-compact]="graded().length === 0">
      <section aria-labelledby="event-grades-title">
        <tk-section-head heading="Eventnoten im Schnitt" headingId="event-grades-title" [status]="graded().length === 0 ? 'Noch kein benoteter Termin' : ''">
          <tk-info topic="Eventnoten im Schnitt">
            <p data-testid="grades-uncalibrated">{{ modelLabel }} sind historisch/unkalibriert: Es gibt keine festen Beschreibungen je Note, und die Zahl der Beobachtungen fehlt.</p>
          </tk-info>
          @if (graded().length > 0 && scale() !== 'levels') {
            <small class="scale">1 = beste Note</small>
          }
        </tk-section-head>
        @if (graded().length > 0) {
          <!-- Einschränkung ohne Tippen lesbar (SCRUM-268, SCRUM-339). -->
          <p class="limit" data-testid="legacy-model-note">Schnitt der Noten je Termin, kein Entwicklungsprofil. Bisherige Bewertungsart: Es ist nicht festgelegt, wofür jede Note steht, und nicht bekannt, auf wie vielen Beobachtungen sie beruht.</p>
          <ul class="bars">
            @for (skill of skills(); track skill.field) {
              <li>
                <div><strong>{{ skill.label }}</strong><span>{{ label(skill.value) }}</span></div>
                <div class="bar" role="img" [attr.aria-label]="skill.label + ' ' + label(skill.value)"><span [style.width.%]="percent(skill.value)"></span></div>
              </li>
            }
          </ul>
        }
      </section>
    </tk-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EventGradesCard {
  readonly graded = input.required<readonly GradedEvent[]>();
  readonly scale = input.required<RatingScale>();

  protected readonly modelLabel = LEGACY_MODEL_LABEL;
  protected readonly skills = computed(() => skillAverages(this.graded()));
  protected readonly percent = gradeToPercent;
  protected label(value: number | null): string {
    return scoreWithWord(value, this.scale());
  }
}
