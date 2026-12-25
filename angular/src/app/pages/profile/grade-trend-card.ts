import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import {
  DEVELOPMENT_METHOD,
  DEVELOPMENT_PERIODS,
  type DevelopmentPeriodKey,
  developmentPeriod,
  developmentSummary,
} from '../../core/profile/development';
import { NARROW_LEVELS } from '../../core/profile/grade-chart';
import { type GradedEvent, trendChart } from '../../core/profile/profile';
import type { RatingScale } from '../../core/ratings/rating-scale';
import { formatDate } from '../../core/shared/dates';
import { Card } from '../../ui/card/card';
import { injectNarrowViewport, maxWidth } from '../../core/shell/layout.service';
import { ChartLabels } from '../../ui/chart-labels/chart-labels';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { InfoButton } from '../../ui/info-button/info-button';
import { SectionHead } from '../../ui/section-head/section-head';

/** Gleicher Umbruch wie die Handy-Regeln in grade-trend-card.css (SCRUM-399). */
const NARROW_QUERY = maxWidth(600);

/**
 * Notenverlauf mit echter Zeitachse und Entwicklung im gewählten Beobachtungszeitraum (SCRUM-265). Profil (Trainer) und
 * Spieleransicht nutzen dieselbe Karte und damit dieselbe Rechnung wie die Berichte (core/profile/development.ts).
 */
@Component({
  selector: 'tk-grade-trend-card',
  imports: [Card, EmptyState, InfoButton, SectionHead, ChartLabels],
  template: `
    <tk-card [class.tk-compact]="empty()">
      <section class="trend" aria-labelledby="grade-trend-title" data-testid="grade-trend">
        <tk-section-head heading="Notenverlauf" headingId="grade-trend-title" [status]="empty() ? 'Noch kein benoteter Termin' : ''">
          @if (!empty()) {
          <label class="period">
            Zeitraum
            <select [value]="periodKey()" (change)="setPeriod($any($event.target).value)" data-testid="trend-period">
              @for (option of periods; track option.value) {
                <option [value]="option.value" [selected]="option.value === periodKey()">{{ option.label }}</option>
              }
            </select>
          </label>
          }
        </tk-section-head>
        @if (!empty()) {
        <p class="range" data-testid="trend-range">{{ period().label }}: {{ formatDate(period().from) }} – {{ formatDate(period().to) }}</p>
        @if (chart().points.length > 0) {
        <svg appChartLabels class="chart" [attr.data-place-labels]="chart().compactLabels ? '' : null" [attr.viewBox]="'0 0 ' + chart().width + ' ' + chart().height" role="img" [attr.aria-label]="ariaLabel()">
          @for (line of chart().grid; track line.grade) {
            <line [attr.x1]="chart().plotLeft" [attr.y1]="line.y" [attr.x2]="chart().width - 24" [attr.y2]="line.y" class="grid" />
            <text [attr.x]="line.x" [attr.y]="line.y + 4" class="axis">{{ line.label }}</text>
          }
          @for (tick of chart().ticks; track $index) {
            <text [attr.x]="tick.x" [attr.y]="chart().height - 12" class="axis small" text-anchor="middle">{{ tick.label }}</text>
          }
            @if (chart().area) {
              <path [attr.d]="chart().area" class="area" />
            }
            <path [attr.d]="chart().path" class="line" />
            @for (gap of chart().gaps; track $index) {
              <line [attr.x1]="gap.x1" [attr.y1]="gap.y1" [attr.x2]="gap.x2" [attr.y2]="gap.y2" class="gap" />
            }
            @for (marker of chart().markers; track $index) {
              <line [attr.x1]="marker.x" y1="30" [attr.x2]="marker.x" [attr.y2]="chart().height - (chart().compactLabels ? 54 : 38)" class="marker" />
              <text [attr.x]="marker.x + 4" y="24" class="marker-label">{{ marker.label }}</text>
            }
            @for (point of chart().points; track $index) {
              <circle [attr.cx]="point.x" [attr.cy]="point.y" r="6" class="dot" [class.last]="$last" tabindex="0" [attr.aria-label]="point.title"><title>{{ point.title }}</title></circle>
              @if (point.showValue) {
                <text [attr.x]="point.x" [attr.y]="point.y - 14" class="value" text-anchor="middle">@if (point.valueLines.length > 1) {@for (line of point.valueLines; track $index) {<tspan [attr.x]="point.x" [attr.dy]="$index ? '1.1em' : null">{{ line }} </tspan>}} @else {{{ point.valueLabel }}}</text>
              }
            }
        </svg>
        } @else {
          <!-- Kein leeres Diagramm (SCRUM-482): Es gibt Noten, nur nicht in diesem Zeitraum. -->
          <tk-empty text="Keine benoteten Events in diesem Zeitraum" data-testid="trend-empty" />
        }
        <div class="development" [attr.data-state]="development().state" data-testid="trend-development">
          <div class="result">
            <span>Entwicklung</span><strong>{{ development().label }}</strong>
            <!-- Methode auf Abruf (SCRUM-450); Zeitraum, Hinweise und fehlende Daten bleiben sichtbar. -->
            <tk-info topic="Wie wird die Entwicklung berechnet?" data-testid="trend-method"><p>{{ method }}</p></tk-info>
          </div>
          @if (development().detail) {
            <p class="detail">{{ development().detail }}</p>
          }
          <ul class="hints">
            @for (hint of development().hints; track $index) {
              <li>{{ hint }}</li>
            }
          </ul>
        </div>
        }
      </section>
    </tk-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GradeTrendCard {
  readonly graded = input.required<readonly GradedEvent[]>();
  readonly scale = input.required<RatingScale>();
  readonly today = input.required<string>();

  /** Überhaupt noch keine Note: nur die Statuszeile (SCRUM-482). */
  protected readonly empty = computed(() => this.graded().length === 0);
  protected readonly periods = DEVELOPMENT_PERIODS;
  protected readonly method = DEVELOPMENT_METHOD;
  protected readonly formatDate = formatDate;
  protected readonly periodKey = signal<DevelopmentPeriodKey>('season');
  protected readonly period = computed(() => developmentPeriod(this.periodKey(), this.today(), this.graded()));
  /** Schmales Gerät: lange Stufenbeschriftungen brauchen ein anderes Layout (SCRUM-399, SCRUM-477). */
  protected readonly narrow = injectNarrowViewport(NARROW_QUERY);
  protected readonly chart = computed(() =>
    trendChart(this.graded(), this.scale(), this.period(), this.narrow() && this.scale() === 'levels' ? NARROW_LEVELS : {}),
  );
  protected readonly development = computed(() => developmentSummary(this.graded(), this.period(), this.today()));
  protected readonly ariaLabel = computed(() =>
    `${this.scale() === 'levels' ? 'Verlauf der Kompetenzstufen' : 'Notenverlauf (1 ist die beste Note)'}, ${this.period().label}: ${this.chart().summary}`,
  );

  protected setPeriod(value: string): void {
    if (DEVELOPMENT_PERIODS.some((option) => option.value === value)) this.periodKey.set(value as DevelopmentPeriodKey);
  }
}
