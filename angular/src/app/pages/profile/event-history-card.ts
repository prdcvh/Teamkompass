import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { type EventRating, type GradedEvent, gradedHistory, noteWord } from '../../core/profile/profile';
import { LEGACY_GRADE_HINT, isLegacyGrade, ratingScaleOf } from '../../core/ratings/rating';
import { type RatingScale, scoreLabel } from '../../core/ratings/rating-scale';
import { formatDate } from '../../core/shared/dates';
import { Card } from '../../ui/card/card';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { SectionHead } from '../../ui/section-head/section-head';

/** So viele stehen sofort da; mehr würden die Ansicht am Handy zu lang machen. */
const SHOWN = 10;

/** Eventhistorie im Profil: benotete Termine, neueste zuerst, jede Note in ihrer eigenen Skala. */
@Component({
  selector: 'tk-event-history-card',
  imports: [Card, Disclosure, NgTemplateOutlet, SectionHead],
  template: `
    <tk-card [class.tk-compact]="history().length === 0">
      <section aria-labelledby="event-history-title">
        <tk-section-head [heading]="history().length ? 'Eventhistorie · ' + history().length : 'Eventhistorie'" headingId="event-history-title" [status]="history().length === 0 ? 'Noch keine Bewertung' : ''" />
        @if (history().length > 0) {
          <ng-container [ngTemplateOutlet]="list" [ngTemplateOutletContext]="{ $implicit: history().slice(0, shown) }" />
        }
        @if (history().length > shown) {
          <tk-disclosure summary="Ältere Termine" [count]="history().length - shown">
            <ng-container [ngTemplateOutlet]="list" [ngTemplateOutletContext]="{ $implicit: history().slice(shown) }" />
          </tk-disclosure>
        }
      </section>
    </tk-card>

    <ng-template #list let-entries>
      <ul class="history">
        @for (entry of entries; track entry.event.id) {
          <li>
            <div>
              <strong>{{ entry.event.title }}</strong>
              <small>{{ facts(entry) }}</small>
              <p>{{ entry.rating.note || entry.event.notes || 'Keine Notiz' }}</p>
            </div>
            <span class="badge">{{ label(entry) }}</span>
          </li>
        }
      </ul>
    </ng-template>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EventHistoryCard {
  readonly items = input.required<readonly EventRating[]>();
  readonly scale = input.required<RatingScale>();
  readonly today = input.required<string>();

  protected readonly shown = SHOWN;
  protected readonly history = computed(() => gradedHistory(this.items(), this.today()).reverse());

  protected label(entry: GradedEvent): string {
    return scoreLabel(entry.grade, ratingScaleOf(entry.rating, this.scale()));
  }

  /** „08.09.2026 · Spiel · 3:1 · Note 1,0“. */
  protected facts(entry: GradedEvent): string {
    const { event, rating } = entry;
    const result = event.goalsFor !== null && event.goalsAgainst !== null ? `${event.goalsFor}:${event.goalsAgainst}` : '';
    const grade = `${noteWord(ratingScaleOf(rating, this.scale()))} ${this.label(entry)}`;
    return [formatDate(event.date), event.type, result, grade, isLegacyGrade(rating) ? LEGACY_GRADE_HINT : ''].filter(Boolean).join(' · ');
  }
}
