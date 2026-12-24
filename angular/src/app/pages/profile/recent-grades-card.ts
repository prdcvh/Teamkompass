import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { type GradedEvent, gradeToPercent } from '../../core/profile/profile';
import { ratingScaleOf } from '../../core/ratings/rating';
import { type RatingScale, scoreLabel, scoreShortLabel } from '../../core/ratings/rating-scale';
import { formatDate } from '../../core/shared/dates';
import { Card } from '../../ui/card/card';
import { SectionHead } from '../../ui/section-head/section-head';

/** So viele Bewertungen passen auch bei 320 px lesbar nebeneinander. */
const SHOWN = 5;

/** Die letzten Bewertungen als Balken, je in der Skala, mit der sie vergeben wurden (SCRUM-326). Hoch = gut. */
@Component({
  selector: 'tk-recent-grades-card',
  imports: [Card, SectionHead],
  template: `
    <tk-card [class.tk-compact]="bars().length === 0">
      <section aria-labelledby="recent-grades-title">
        <tk-section-head heading="Letzte Bewertungen" headingId="recent-grades-title" [status]="bars().length === 0 ? 'Noch kein benoteter Termin' : ''">
          @if (bars().length > 0) {
            <small class="scale" data-testid="recent-scale">{{ scaleHint() }}</small>
          }
        </tk-section-head>
        @if (bars().length > 0) {
          <ol>
            @for (bar of bars(); track bar.id) {
              <li [class.latest]="$last">
                <span class="tk-sr-only">{{ bar.spoken }}</span>
                <span class="value" aria-hidden="true">{{ bar.value }}</span>
                <span class="track" aria-hidden="true"><span [style.height.%]="bar.height"></span></span>
                <span class="day" aria-hidden="true">{{ bar.day }}</span>
              </li>
            }
          </ol>
        }
      </section>
    </tk-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecentGradesCard {
  /** Benotete Termine, älteste zuerst. */
  readonly graded = input.required<readonly GradedEvent[]>();
  readonly scale = input.required<RatingScale>();

  private readonly shown = computed(() => this.graded().slice(-SHOWN).map((entry) => ({ entry, scale: ratingScaleOf(entry.rating, this.scale()) })));
  protected readonly bars = computed(() =>
    this.shown().map(({ entry, scale }) => ({
      id: entry.event.id,
      value: scoreShortLabel(entry.grade, scale),
      // Auch die schlechteste Note bleibt als Balken zu sehen.
      height: Math.max(8, gradeToPercent(entry.grade)),
      day: formatDate(entry.event.date).slice(0, 6),
      spoken: `${formatDate(entry.event.date)}, ${entry.event.type}: ${scale === 'levels' ? '' : 'Note '}${scoreLabel(entry.grade, scale)}`,
    })),
  );
  protected readonly scaleHint = computed(() => {
    const scales = new Set(this.shown().map(({ scale }) => scale));
    if (scales.size > 1) return 'Hoher Balken = besser';
    return scales.has('levels') ? '„sicher“ = höchste Stufe' : '1 = beste Note';
  });
}
