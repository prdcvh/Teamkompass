import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { loadSplitText, loadWeekLabel } from '../../core/analysis/extra-sessions';
import {
  AGE_CONTEXT_NOTE,
  AGE_HEADING,
  CHECKS_HEADING,
  CHECKS_HEADING_OTHERS,
  COMPARISON_HEADING,
  PLAIN_SIGNALS,
  loadExplanation,
} from '../../core/analysis/load-explanation';
import type { LoadCoverageIssueKey } from '../../core/analysis/load-status';
import type { InjuryRisk } from '../../core/analysis/risk';
import { numberLabel } from '../../core/profile/profile';
import { EventAreaMemory } from '../event-rating/event-areas';
import { Button } from '../../ui/button/button';
import { InfoButton } from '../../ui/info-button/info-button';

/** Treffen mehrere Datenlücken zu, nennt die Übersicht nur die erste nach dieser Reihenfolge; alle stehen in den Details. */
const GAP_ORDER: readonly LoadCoverageIssueKey[] = ['none', 'gaps', 'stale', 'history'];

/**
 * Belastungsübersicht im Spielerprofil (SCRUM-512): sofort sichtbar sind Status, entscheidende Gründe, die nächste Aktion,
 * die Kurz-Einschränkung und die (getrennte) Verfügbarkeit. Prüfschritte, Vergleich mit den eigenen Wochen davor, Alter,
 * technische Werte und Regelwerk stehen hinter „?“ (SCRUM-276/450). Rechnet nichts selbst: alles kommt aus `injuryRisk`
 * und derselben Erklärung wie Teamübersicht, Spielerbericht und Belastungsprotokoll (core/analysis/load-explanation.ts).
 */
@Component({
  selector: 'tk-load-explanation',
  imports: [Button, InfoButton, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (risk(); as r) {
      @if (view(); as x) {
        <div class="risk" [attr.data-status]="r.status">
          <div class="risk-head">
            <span class="risk-title">
              <span class="risk-name">Belastung</span>
              <tk-info topic="Details zur Belastung">
                <div class="risk-details" data-test="risk-details">
                  <p>{{ r.meaning }}</p>
                  <p class="risk-disclaimer-full">Die Stufe zeigt, ob die Belastung gerade deutlich über dem Gewohnten liegt (Müdigkeit im Verhältnis zur Fitness, siehe Belastungskurve) und ob weitere Hinweise vorliegen.</p>
                  <h3 data-test="lx-checks-heading">{{ checksHeading() }}</h3>
                  <ol data-test="lx-checks">
                    @for (text of x.full.checks; track text; let first = $first) {
                      <li>@if (first && x.full.checks.length > 1) {<b>Zuerst: </b>}{{ text }}</li>
                    }
                  </ol>
                  <h3>{{ comparisonHeading }}</h3>
                  <p data-test="lx-comparison" [attr.data-key]="x.full.comparison.key">{{ x.full.comparison.text }}</p>
                  @if (x.full.ageContext) {
                    <h3>{{ ageHeading }}</h3>
                    <p data-test="risk-age-context">{{ x.full.ageContext }} {{ ageNote }}</p>
                  }
                  <h3>Werte, Datengrundlage und Regelwerk</h3>
                  @if (r.trigger) {
                    <small data-test="risk-trigger"><b>Ausgelöst durch:</b> {{ r.trigger.text }}</small>
                  }
                  @if (r.signals.length) {
                    <div class="risk-signals" data-test="risk-signals">
                      <small><b>Gründe mit Quelle:</b></small>
                      <ul>
                        @for (s of r.signals; track s.key) {
                          <li [attr.data-role]="s.role">{{ s.label }}@if (s.basis) {<small> – {{ s.basis }}</small>}</li>
                        }
                      </ul>
                    </div>
                  }
                  <div class="risk-compare">
                    <div><span>{{ loadWeekLabel(r.loadScope) }}</span><strong>{{ numberLabel(r.load) }} AU</strong></div>
                    <div><span>Schnitt der 3 Wochen davor</span><strong>{{ numberLabel(r.baseline) }} AU</strong></div>
                  </div>
                  <!-- SCRUM-274: eigene Teambelastung und bekannte Gesamtbelastung getrennt; nie „vollständig“. -->
                  <small data-test="risk-load-scope" [attr.data-scope]="r.loadScope">
                    @if (r.loadScope === 'known-total') {
                      <b>Davon:</b> {{ loadSplitText(r) }}.
                    }
                    {{ r.loadScopeText }}
                  </small>
                  <small data-test="risk-trend"><b>Eigener Verlauf (abklingende Mittel, siehe Belastungskurve):</b> Müdigkeit (7 Tage) {{ numberLabel(r.fatigue) }} · Fitness (28 Tage) {{ numberLabel(r.fitness) }}@if (r.ratio !== null) { · Verhältnis {{ numberLabel(r.ratio) }}} · gewohnte Spitzenwoche (12 Wochen davor) {{ r.habitualWeek === null ? 'noch nicht bestimmbar' : numberLabel(r.habitualWeek) + ' AU' }}</small>
                  <small data-test="risk-coverage">
                    <b>Datengrundlage (letzte 4 Wochen):</b> {{ r.coverage.summary }}@if (!r.coverage.sufficient && r.status !== 'insufficient') { – lückenhaft: {{ r.coverage.issueText }}}
                  </small>
                  @if (r.dataNotes.length) {
                    <small data-test="risk-data-notes"><b>Nicht beurteilbar:</b> {{ r.dataNotes.join(' · ') }}</small>
                  }
                  <small>AU = Belastungseinheiten: Minuten × Anstrengung (0–10) je Termin; geschätzte Minuten sind in der Datengrundlage genannt. Regelwerk Version {{ r.rulesVersion }}.</small>
                </div>
              </tk-info>
            </span>
            <strong class="risk-level">{{ r.level }}</strong>
          </div>
          @if (r.flaggedMeasurementDates.length) {
            <strong class="risk-check" data-test="risk-measurement-check">Einordnung unsicher – Messung prüfen</strong>
          }
          <div class="risk-short" data-test="load-explanation">
            @if (x.reasons.length) {
              <ul class="risk-reasons" data-test="lx-noticed">
                @for (text of x.reasons; track text) {
                  <li>{{ text }}</li>
                }
              </ul>
            }
            @if (x.gapLine) {
              <p class="risk-gap" data-test="risk-gap">{{ x.gapLine }}</p>
            }
            @if (x.more) {
              <small class="lx-more">{{ x.more === 1 ? 'Ein weiterer Grund steht' : x.more + ' weitere Gründe stehen' }} hinter „?“.</small>
            }
            @for (step of x.steps; track $index) {
              <p class="risk-next" data-test="risk-next"><b>{{ trainer() ? 'Als Nächstes:' : 'Der Trainer kann prüfen:' }}</b> {{ step }}</p>
            }
            @if (x.backfillId) {
              <a tkButton size="sm" variant="neutral" class="risk-backfill" data-test="risk-backfill" [routerLink]="['/events', x.backfillId]" (click)="openAttendance(x.backfillId)">Anwesenheit nachtragen</a>
            }
            @if (x.full.growth) {
              <button type="button" class="lx-link" data-test="lx-growth-link" (click)="showGrowth()">Zum Verlauf „Wachstum, Belastung und Befinden“</button>
            }
          </div>
          <small class="risk-disclaimer" data-test="risk-disclaimer">Hinweis zur Trainingssteuerung – keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe.</small>
          <small class="risk-availability" [attr.data-availability]="r.availability.key">Verfügbarkeit (getrennt von der Belastung): <b>{{ r.availability.label }}</b>@if (r.availability.action) { – {{ r.availability.action }}}</small>
        </div>
      }
    }
  `,
})
export class LoadExplanationCard {
  readonly risk = input.required<InjuryRisk>();
  /** Nur der Trainer trägt Anwesenheit nach; sonst dieselben Prüfschritte, ohne den Leser als Trainer anzusprechen. */
  readonly trainer = input(true);
  /** Jüngster Termin ohne eingetragene Anwesenheit (`latestUnrecorded`), Ziel des Knopfs zum Nachtragen. */
  readonly openEventId = input<string | null>(null);
  private readonly document = inject(DOCUMENT);
  private readonly eventAreas = inject(EventAreaMemory);

  protected readonly view = computed(() => {
    const risk = this.risk();
    const full = loadExplanation(risk);
    const gap = [...risk.coverage.issues].sort((a, b) => GAP_ORDER.indexOf(a.key) - GAP_ORDER.indexOf(b.key)).at(0);
    const short = loadExplanation({ ...risk, coverage: { ...risk.coverage, issues: gap ? [gap] : [] } });
    const insufficient = risk.status === 'insufficient';
    // Die markierte Messung steht schon als eigener Status darüber – nicht noch einmal als Grund.
    const measurement = risk.signals.find((signal) => signal.key === 'measurement-check');
    const repeated = measurement && risk.flaggedMeasurementDates.length ? PLAIN_SIGNALS['measurement-check'].text(measurement) : null;
    // Ohne andere Gründe bliebe sonst „nichts aufgefallen“ neben „Messung prüfen“ stehen.
    const onlyMeasurement = repeated !== null && risk.signals.length === 1 && !insufficient;
    const reasons = onlyMeasurement ? [] : short.noticed.filter((text) => text !== repeated);
    const backfillId = this.trainer() && !risk.coverage.sufficient ? this.openEventId() : null;
    // Bei fehlenden Angaben ersetzt der Knopf den Satz „Angaben ergänzen: …“; gibt es nichts nachzutragen, sagt die Lücke, was hilft.
    const steps = insufficient
      ? [backfillId ? '' : (gap?.todo ?? ''), short.checks.find((check) => check !== risk.action) ?? '']
      : [short.checks[0]];
    return {
      full,
      reasons,
      more: short.moreReasons,
      gapLine: gap && !insufficient ? `Datenlage lückenhaft: ${gap.text}.` : '',
      steps: steps.filter(Boolean),
      backfillId,
    };
  });
  protected readonly checksHeading = computed(() => (this.trainer() ? CHECKS_HEADING : CHECKS_HEADING_OTHERS));
  protected readonly comparisonHeading = COMPARISON_HEADING;
  protected readonly ageHeading = AGE_HEADING;
  protected readonly ageNote = AGE_CONTEXT_NOTE;
  protected readonly numberLabel = numberLabel;
  protected readonly loadWeekLabel = loadWeekLabel;
  protected readonly loadSplitText = loadSplitText;

  /** Springt zum vorhandenen Verlauf „Wachstum, Belastung und Befinden“ (SCRUM-257) statt ihn hier zu wiederholen. */
  /** Der Link führt zu einem vergangenen Termin; gesucht ist dort die Anwesenheit, nicht die vorgewählte Bewertung. */
  protected openAttendance(eventId: string): void {
    this.eventAreas.remember(eventId, 'attendance');
  }

  protected showGrowth(): void {
    const target = this.document.getElementById('gl-title');
    if (!target) return;
    target.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }
}
