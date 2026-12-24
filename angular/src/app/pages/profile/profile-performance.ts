import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { duplicateItemsHint } from '../../core/analysis/counted-sessions';
import type { Player } from '../../core/player/player';
import { lastStepLabel } from '../../core/profile/development';
import { type EventRating, type GradedEvent, type ProfileFigures, availability, gradedHistory, numberLabel } from '../../core/profile/profile';
import { stepForAverage } from '../../core/ratings/grade-steps';
import { type RatingScale, scoreLabel, scoreWithWord } from '../../core/ratings/rating-scale';
import { Card } from '../../ui/card/card';
import { SectionHead } from '../../ui/section-head/section-head';
import { Stat } from '../../ui/stat/stat';
import { StatGroup } from '../../ui/stat/stat-group';
import { CohortCard } from './cohort-card';
import { GradeTrendCard } from './grade-trend-card';
import type { ProfileView } from './profile-areas';
import { ViewRows } from './view-rows';

/** Ansicht „Leistung und Statistik“ des Profils (SCRUM-326): Notenverlauf, Statistik, Anwesenheit, Jahrgangsvergleich. */
@Component({
  selector: 'tk-profile-performance',
  imports: [Card, CohortCard, GradeTrendCard, SectionHead, Stat, StatGroup, ViewRows],
  template: `
    <tk-grade-trend-card [graded]="graded()" [scale]="scale()" [today]="today()" />

    <tk-card [class.tk-compact]="!recorded()">
      <section aria-labelledby="stats-title">
        <tk-section-head heading="Statistik" headingId="stats-title" [status]="recorded() ? '' : 'Noch kein gewerteter Termin'" />
        @if (recorded()) {
          <tk-stat-group label="Wichtigste Werte">
            @for (entry of main(); track entry.label) {
              <tk-stat [label]="entry.label" [value]="entry.value" [note]="entry.note ?? ''" />
            }
          </tk-stat-group>
          <dl class="more" data-testid="stats-more">
            @for (entry of more(); track entry.label) {
              <div><dt>{{ entry.label }}</dt><dd>{{ entry.value }}</dd></div>
            }
          </dl>
        }
        @if (duplicateHint(); as hint) {
          <p class="hint" data-testid="stats-duplicate-hint">{{ hint }}</p>
        }
      </section>
    </tk-card>

    <tk-card [class.tk-compact]="!attended()">
      <section aria-labelledby="attendance-title">
        <!-- Ohne gewerteten Termin keine Balken mit „0“ (SCRUM-482). -->
        <tk-section-head heading="Verfügbarkeit" headingId="attendance-title" [status]="attended() ? '' : 'Noch keine Anwesenheit eingetragen'" />
        @if (attended()) {
          <ul class="bars attendance">
            @for (row of attendance(); track row.label) {
              <li>
                <div><strong>{{ row.label }}</strong><span>{{ row.display }}</span></div>
                <div class="bar muted-bar" role="img" [attr.aria-label]="row.label + ' ' + row.display"><span [style.width.%]="row.percent"></span></div>
              </li>
            }
          </ul>
        }
      </section>
    </tk-card>

    <!-- Jahrgang im Verein (SCRUM-197): nur Trainer, nur wenn der Vereinsadmin den Vergleich eingeschaltet hat. -->
    <tk-cohort-card [player]="player()" />

    <tk-view-rows [rows]="rows()" (opened)="opened.emit($event)" />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilePerformance {
  readonly player = input.required<Player>();
  readonly items = input.required<readonly EventRating[]>();
  readonly graded = input.required<readonly GradedEvent[]>();
  readonly figures = input.required<ProfileFigures>();
  readonly scale = input.required<RatingScale>();
  readonly today = input.required<string>();
  readonly trainer = input(false);
  readonly opened = output<ProfileView>();

  protected readonly attendance = computed(() => availability(this.items(), this.today()));
  /** Mindestens ein gewerteter Termin mit Anwesenheitsangabe; sonst stünde dort „0/1“, obwohl nichts erfasst ist (SCRUM-482). */
  protected readonly attended = computed(() => this.attendance().some((row) => row.percent > 0));
  protected readonly recorded = computed(() => this.attended() || this.figures().ratedEvents > 0);
  /** Doppelt eingetragene Termine zählen einmal (SCRUM-497); nur der Trainer kann sie bereinigen. */
  protected readonly duplicateHint = computed(() => (this.trainer() ? duplicateItemsHint(this.items(), this.today()) : ''));
  protected readonly rows = computed(() => {
    // Wie viele dort stehen; ein doppelt eingetragener Termin steht in der Historie zweimal.
    const count = gradedHistory(this.items(), this.today()).length;
    return [{ view: 'historie' as const, note: count === 0 ? 'Noch keine Bewertung' : `${count} ${count === 1 ? 'bewerteter Termin' : 'bewertete Termine'}` }];
  });

  protected readonly main = computed<{ label: string; value: string | null; note?: string }[]>(() => {
    const f = this.figures();
    const g = f.games;
    return [
      { label: this.scale() === 'levels' ? 'Stufe im Schnitt' : 'Notenschnitt', ...this.average(f.average) },
      { label: 'Teilnahmen', value: String(f.attendances) },
      { label: 'Einsatzquote', value: g.games ? `${g.appearanceRate} %` : null },
      { label: 'Tore + Vorlagen', value: g.games ? `${g.goals} + ${g.assists}` : null },
    ];
  });
  protected readonly more = computed(() => {
    const f = this.figures();
    const g = f.games;
    return [
      { label: 'Spiel-Schnitt', value: this.grade(f.gameAverage) },
      { label: 'Training-Schnitt', value: this.grade(f.trainingAverage) },
      { label: 'Bewertete Events', value: String(f.ratedEvents) },
      { label: 'Letzte Änderung', value: lastStepLabel(f.lastStep, this.scale()) },
      { label: 'Ø Anstrengung zuletzt', value: numberLabel(f.recentIntensity) },
      { label: 'Entwicklung Saison', value: f.development.label },
      { label: 'Bestes Event', value: f.best ? `${this.grade(f.best.grade)} · ${f.best.event.type}` : '–' },
      { label: 'Scorer/Spiel', value: numberLabel(g.scorersPerGame) },
      { label: 'Min./Spiel', value: g.minutesPerGame ? String(g.minutesPerGame) : '–' },
      { label: 'Min./Scorerpunkt', value: g.minutesPerScorer === null ? '–' : String(g.minutesPerScorer) },
    ];
  });

  /** Große Zahl kurz, das Wort dazu darunter; eine Stufe ist schon ein Wort. */
  private average(value: number | null): { value: string | null; note?: string } {
    if (value === null) return { value: null };
    const word = this.scale() === 'levels' ? '' : stepForAverage(Math.round(value * 10) / 10).word;
    return { value: scoreLabel(value, this.scale()), note: word };
  }

  private grade(value: number | null): string {
    return scoreWithWord(value, this.scale());
  }
}
