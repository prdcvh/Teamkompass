import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import {
  AGE_CONTEXT_NOTE,
  AGE_HEADING,
  CHECKS_HEADING,
  CHECKS_HEADING_OTHERS,
  COMPARISON_HEADING,
  NOTICED_HEADING,
  loadExplanation,
} from '../../core/analysis/load-explanation';
import type { InjuryRisk } from '../../core/analysis/risk';

/**
 * Kurzfassung der Belastungseinschätzung im Spielerprofil (SCRUM-276): „Was ist aufgefallen?“ (zwei bis drei Gründe in
 * Alltagssprache), „Was kann ich als Trainer prüfen?“ (erster Schritt = empfohlene nächste Prüfung), der Vergleich mit den
 * eigenen Wochen davor und das Alter nur als Kontext. Die technischen Werte stehen darunter aufklappbar im Profil.
 * Gleicher Wortlaut wie Teamübersicht, Spielerbericht und Belastungsprotokoll (core/analysis/load-explanation.ts).
 */
@Component({
  selector: 'tk-load-explanation',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as x) {
      <div class="lx" data-test="load-explanation">
        <h3>{{ noticedHeading }}</h3>
        <ul data-test="lx-noticed">
          @for (text of x.noticed; track text) {
            <li>{{ text }}</li>
          }
        </ul>
        @if (x.moreReasons) {
          <small class="lx-more">{{ x.moreReasons === 1 ? 'Ein weiterer Grund steht' : x.moreReasons + ' weitere Gründe stehen' }} in den technischen Details.</small>
        }
        <h3 data-test="lx-checks-heading">{{ checksHeading() }}</h3>
        <ol data-test="lx-checks">
          @for (text of x.checks; track text; let first = $first) {
            <li>@if (first && x.checks.length > 1) {<b>Zuerst: </b>}{{ text }}</li>
          }
        </ol>
        @if (x.growth) {
          <button type="button" class="lx-link" data-test="lx-growth-link" (click)="showGrowth()">Zum Verlauf „Wachstum, Belastung und Befinden“</button>
        }
        <p class="lx-compare" data-test="lx-comparison" [attr.data-key]="x.comparison.key"><b>{{ comparisonHeading }}:</b> {{ x.comparison.text }}</p>
        @if (x.ageContext) {
          <p class="lx-age" data-test="risk-age-context"><b>{{ ageHeading }}:</b> {{ x.ageContext }} {{ ageNote }}</p>
        }
      </div>
    }
  `,
  styles: `
    .lx {
      display: grid;
      gap: 4px;
      font-size: var(--tk-text-sm);
    }
    h3 {
      margin: var(--tk-space-2) 0 0;
      font-size: var(--tk-text-sm);
      font-weight: 700;
    }
    ul,
    ol {
      margin: 0;
      padding-left: var(--tk-space-5, 20px);
      overflow-wrap: anywhere;
    }
    li + li {
      margin-top: 2px;
    }
    p {
      margin: var(--tk-space-2) 0 0;
      overflow-wrap: anywhere;
    }
    .lx-more,
    .lx-age {
      color: var(--tk-muted);
    }
    .lx-link {
      justify-self: start;
      min-height: 44px;
      padding: 0;
      font: inherit;
      color: var(--tk-blue, #2563eb);
      text-align: left;
      text-decoration: underline;
      background: none;
      border: 0;
      cursor: pointer;
    }
    .lx-link:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: 2px;
    }
  `,
})
export class LoadExplanationCard {
  readonly risk = input.required<InjuryRisk>();
  /** Trainer sieht „Was kann ich als Trainer prüfen?“; Spieler und Eltern dieselben Schritte als „Was der Trainer prüfen kann“. */
  readonly trainer = input(true);
  private readonly document = inject(DOCUMENT);

  protected readonly view = computed(() => loadExplanation(this.risk()));
  protected readonly noticedHeading = NOTICED_HEADING;
  protected readonly checksHeading = computed(() => (this.trainer() ? CHECKS_HEADING : CHECKS_HEADING_OTHERS));
  protected readonly comparisonHeading = COMPARISON_HEADING;
  protected readonly ageHeading = AGE_HEADING;
  protected readonly ageNote = AGE_CONTEXT_NOTE;

  /** Springt zum vorhandenen Verlauf „Wachstum, Belastung und Befinden“ (SCRUM-257) statt ihn hier zu wiederholen. */
  protected showGrowth(): void {
    const target = this.document.getElementById('gl-title');
    if (!target) return;
    target.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }
}
