import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { type PointsEntry, pointsHistory, totalPoints } from '../../core/points/points';
import { formatDate } from '../../core/shared/dates';
import { Card } from '../../ui/card/card';
import { SectionHead } from '../../ui/section-head/section-head';

/** Trainingspunkte (SCRUM-104): Summe und Verlauf, neueste zuerst. Nur für Trainer einbauen. */
@Component({
  selector: 'tk-training-points-card',
  imports: [Card, SectionHead],
  template: `
    <tk-card [class.tk-compact]="rows().length === 0">
      <section aria-labelledby="training-points-title">
        <tk-section-head heading="Trainingspunkte" headingId="training-points-title" [status]="rows().length === 0 ? 'Noch kein Termin mit Punkten · nur für Trainer sichtbar' : ''" />
        @if (rows().length > 0) {
          <p class="points-total"><strong>{{ total() }}</strong> Punkte gesamt <small>· nur für Trainer sichtbar</small></p>
          <ul class="points-history">
            @for (row of rows(); track row.event.id) {
              <li>
                <div>
                  <strong>{{ row.event.title }}</strong>
                  <small>{{ formatDate(row.event.date) }} · {{ row.event.type }} · Summe {{ row.total }}</small>
                </div>
                <span class="badge" [attr.aria-label]="row.points + ' Punkte'">{{ row.points }}</span>
              </li>
            }
          </ul>
        }
      </section>
    </tk-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TrainingPointsCard {
  readonly items = input.required<readonly PointsEntry[]>();

  protected readonly formatDate = formatDate;
  protected readonly total = computed(() => totalPoints(this.items()));
  protected readonly rows = computed(() => [...pointsHistory(this.items())].reverse());
}
