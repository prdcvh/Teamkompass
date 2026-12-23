import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { LoadCurvePoint } from '../../core/analysis/load-curve';
import { CURVE_CHART_DESKTOP, CURVE_CHART_MOBILE, loadCurveChart } from '../../core/analysis/load-curve-chart';
import { Card } from '../../ui/card/card';
import { ChartLabels } from '../../ui/chart-labels/chart-labels';
import { InfoButton } from '../../ui/info-button/info-button';
import { SectionHead } from '../../ui/section-head/section-head';

/** Belastungskurve im Spielerprofil (SCRUM-176): Müdigkeit, Fitness und Form der letzten 12 Wochen. Nur Trainer (Profilseite). */
@Component({
  selector: 'tk-load-curve-card',
  imports: [Card, InfoButton, SectionHead, ChartLabels],
  template: `
    <tk-card [class.tk-compact]="!chart().current">
      <section class="load-curve" aria-labelledby="load-curve-title">
        <tk-section-head heading="Belastungskurve" headingId="load-curve-title" kind="missing" [status]="chart().current || pending() ? '' : 'Noch keine Belastung eingetragen'">
          <!-- Berechnung auf Abruf (SCRUM-451); die Lesehilfe „Form unter 0“ bleibt unter dem Diagramm sichtbar. -->
          <tk-info topic="Wie wird die Belastungskurve berechnet?" data-test="load-curve-info">
            <p>
              Müdigkeit und Fitness sind abklingende Mittel der Belastung (Minuten × Anstrengung) über 7 bzw. 28 Tage, je pro Woche
              gerechnet: Ältere Einheiten zählen immer weniger, statt nach einer Woche ganz herauszufallen. Form = Fitness − Müdigkeit;
              unter 0 heißt, der Spieler ist gerade mehr belastet als gewohnt.
            </p>
            <p>Die Kurve erscheint mit dem ersten besuchten Termin, für den eine Belastung eingetragen ist.</p>
          </tk-info>
        </tk-section-head>
        @if (chart().current; as now) {
          <ul class="legend" aria-label="Werte heute">
            <li class="fatigue"><span class="swatch"></span>Müdigkeit (7 Tage) <strong>{{ now.fatigue }}</strong></li>
            <li class="fitness"><span class="swatch"></span>Fitness (28 Tage) <strong>{{ now.fitness }}</strong></li>
            <li class="form"><span class="swatch"></span>Form <strong>{{ signed(now.form) }}</strong></li>
          </ul>
          <svg appChartLabels class="chart" [attr.viewBox]="'0 0 ' + chart().width + ' ' + chart().height" role="img" [attr.aria-label]="chart().summary">
            @for (line of chart().grid; track line.y) {
              <line x1="54" [attr.y1]="line.y" [attr.x2]="chart().width - 24" [attr.y2]="line.y" class="grid" [class.zero]="line.zero" />
              <text x="46" [attr.y]="line.y + 4" class="axis" text-anchor="end">{{ line.label }}</text>
            }
            @for (tick of chart().ticks; track tick.x) {
              <text [attr.x]="tick.x" [attr.y]="chart().height - 10" class="axis small" [attr.text-anchor]="tick.anchor">{{ tick.label }}</text>
            }
            <path [attr.d]="chart().fitness" class="curve fitness" />
            <path [attr.d]="chart().fatigue" class="curve fatigue" />
            <path [attr.d]="chart().form" class="curve form" />
          </svg>
          <p class="hint" data-test="load-curve-hint">Form unter 0: gerade mehr belastet als gewohnt.</p>
        } @else if (pending()) {
          <p class="hint" role="status">Wird geladen …</p>
        }
      </section>
    </tk-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadCurveCard {
  readonly curve = input.required<readonly LoadCurvePoint[]>();
  /** Handybreite: schmaleres Diagramm mit größerer Schrift. */
  readonly compact = input(false);
  /** Einheiten außerhalb des Teams laden noch: noch nicht „keine Belastung“ behaupten (SCRUM-482). */
  readonly pending = input(false);
  protected readonly chart = computed(() => loadCurveChart(this.curve(), this.compact() ? CURVE_CHART_MOBILE : CURVE_CHART_DESKTOP));

  protected signed(value: number): string {
    return value > 0 ? `+${value}` : String(value);
  }
}
