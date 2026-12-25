import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { LoadState } from '../../core/analysis/load-assessment.service';
import type { GradedEvent, ProfileFigures } from '../../core/profile/profile';
import { stepForAverage } from '../../core/ratings/grade-steps';
import { type RatingScale, scoreLabel } from '../../core/ratings/rating-scale';
import { nextPlan } from '../../core/records/plan';
import { RecordsStateService } from '../../core/records/records-state.service';
import { formatDate } from '../../core/shared/dates';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { Stat } from '../../ui/stat/stat';
import { StatGroup } from '../../ui/stat/stat-group';
import { LoadSummaryCard } from './load-summary-card';
import type { ProfileView } from './profile-areas';
import { RecentGradesCard } from './recent-grades-card';

/** Reiter „Übersicht“ (SCRUM-326): drei Kennzahlen, letzte Bewertungen, Belastung in Kurzform, nächster Schritt, Wege weiter. */
@Component({
  selector: 'tk-profile-overview',
  imports: [ListGroup, ListRow, LoadSummaryCard, RecentGradesCard, Stat, StatGroup],
  template: `
    <tk-stat-group label="Kennzahlen">
      <tk-stat [label]="scale() === 'levels' ? 'Ø Stufe' : 'Ø Note'" [value]="average()" [note]="word()" data-testid="average" />
      <tk-stat label="Einsatzquote" [value]="figures().games.games ? figures().games.appearanceRate + ' %' : null" />
      <tk-stat label="Min./Spiel" [value]="figures().games.minutesPerGame || null" />
    </tk-stat-group>

    <tk-recent-grades-card [graded]="graded()" [scale]="scale()" />
    <!-- Ohne lesbare Zusatzdaten gibt es keine Aussage; die Meldung dazu steht oben im Profil. -->
    @if (load().kind !== 'failed') {
      <tk-load-summary-card [load]="load()" (opened)="opened.emit('belastung')" />
    }

    <tk-list-group heading="Weiter">
      @if (records.ready()) {
        <button tkRow id="open-entwicklung" icon="target" [note]="planNote()" data-testid="next-step" (click)="opened.emit('entwicklung')">{{ plan()?.focus ?? 'Förderplan' }}</button>
      }
      <button tkRow id="open-leistung" icon="chart" note="Notenverlauf, Einsatzzeiten, Eventhistorie" (click)="opened.emit('leistung')">Leistung und Statistik</button>
      @if (consent()) {
        <button tkRow id="open-verwaltung" icon="shield" [note]="'Datennutzung: ' + consent()" (click)="opened.emit('verwaltung')">Verwaltung</button>
      }
    </tk-list-group>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileOverview {
  readonly figures = input.required<ProfileFigures>();
  readonly graded = input.required<readonly GradedEvent[]>();
  readonly scale = input.required<RatingScale>();
  readonly load = input.required<LoadState>();
  /** Stand der Einwilligung für den Weg zur Verwaltung; leer = keine Verwaltung (nur Trainer). */
  readonly consent = input('');
  readonly opened = output<ProfileView>();

  protected readonly records = inject(RecordsStateService);
  protected readonly average = computed(() => {
    const value = this.figures().average;
    return value === null ? null : scoreLabel(value, this.scale());
  });
  /** Schulnote zusätzlich als Wort; eine Stufe ist schon eins. */
  protected readonly word = computed(() => {
    const value = this.figures().average;
    return value === null || this.scale() === 'levels' ? '' : stepForAverage(Math.round(value * 10) / 10).word;
  });
  protected readonly plan = computed(() => nextPlan(this.records.plans()));
  protected readonly planNote = computed(() => {
    const plan = this.plan();
    if (!plan) return this.records.plans().length ? 'Alle Ziele erreicht' : 'Noch keiner angelegt';
    return `Nächster Schritt: ${plan.goal}${plan.dueDate ? ` · bis ${formatDate(plan.dueDate)}` : ''}`;
  });
}
