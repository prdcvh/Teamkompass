import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { loadSplitText, loadWeekLabel } from '../../core/analysis/extra-sessions';
import type { LoadAssessment } from '../../core/analysis/load-assessment';
import { AGE_CONTEXT_NOTE, AGE_HEADING, CHECKS_HEADING, COMPARISON_HEADING, loadComparison, loadExplanation } from '../../core/analysis/load-explanation';
import type { LoadGuidance } from '../../core/analysis/load-guidance';
import { type LoadAudience, MEMBER_COMPARISON } from '../../core/analysis/load-member-texts';
import { LOAD_STATUS } from '../../core/analysis/load-status';
import { numberLabel } from '../../core/profile/profile';

/**
 * Inhalt von „Details zur Belastung“ (SCRUM-554): weitere Hinweise mit Schritt, Werte der letzten 7 Tage mit Vergleich,
 * Aufteilung, Quelle, Vollständigkeit und Stand. Der Trainer bekommt zusätzlich Prüfschritte, Quellen je Hinweis,
 * Müdigkeit/Fitness und Alter (SCRUM-276/512).
 */
@Component({
  selector: 'tk-load-details',
  template: `
    @let r = assessment().risk;
    @let g = guidance();
    <div class="risk-details" data-test="risk-details">
      @if (g.more.length) {
        <h3>Weitere Hinweise</h3>
        <ul data-test="load-more">
          @for (entry of g.more; track entry.key) {
            <li>{{ entry.text }}@if (entry.step) { <b>Schritt:</b> {{ entry.step }}}</li>
          }
        </ul>
      }
      @if (trainer()) {
        <p>{{ meaning() }}</p>
        <h3 data-test="lx-checks-heading">{{ checksHeading }}</h3>
        <ol data-test="lx-checks">
          @for (text of full().checks; track text) {
            <li>{{ text }}</li>
          }
        </ol>
      }

      <h3>Letzte 7 Tage</h3>
      <div class="risk-compare">
        <div><span>{{ loadWeekLabel(r.loadScope) }}</span><strong>{{ numberLabel(r.load) }} {{ unit() }}</strong></div>
        <div><span>Schnitt der 3 Wochen davor</span><strong>{{ numberLabel(r.baseline) }} {{ unit() }}</strong></div>
      </div>
      <!-- SCRUM-274: eigene Teambelastung und bekannte Gesamtbelastung getrennt; nie „vollständig“. -->
      <p data-test="risk-load-scope" [attr.data-scope]="r.loadScope">
        @if (r.loadScope === 'known-total') {
          <b>Davon:</b> {{ split() }}.
        }
        {{ r.loadScopeText }}
      </p>

      <h3>{{ trainer() ? comparisonHeading : 'Vergleich mit den Wochen davor' }}</h3>
      <p data-test="lx-comparison" [attr.data-key]="comparisonKey()">{{ comparison() }}</p>

      <h3>So wird gerechnet</h3>
      <p>Belastung = Minuten × Anstrengung (0 bis 10). {{ trainer() ? 'AU = Belastungseinheiten.' : '' }}</p>
      <p data-test="load-source">{{ source() }}</p>

      <h3>Welche Angaben zählen?</h3>
      <p data-test="risk-coverage">
        {{ r.coverage.summary }}@if (!r.coverage.sufficient) { – lückenhaft: {{ r.coverage.issueText }}}.
      </p>
      @if (r.dataNotes.length) {
        <p data-test="risk-data-notes"><b>Nicht beurteilbar:</b> {{ r.dataNotes.join(' · ') }}.</p>
      }

      @if (trainer()) {
        @if (full().ageContext) {
          <h3>{{ ageHeading }}</h3>
          <p data-test="risk-age-context">{{ full().ageContext }} {{ ageNote }}</p>
        }
        <h3>Technische Werte</h3>
        @if (r.trigger) {
          <p data-test="risk-trigger"><b>Ausgelöst durch:</b> {{ r.trigger.text }}</p>
        }
        @if (r.signals.length) {
          <div class="risk-signals" data-test="risk-signals">
            <b>Gründe mit Quelle:</b>
            <ul>
              @for (s of r.signals; track s.key) {
                <li [attr.data-role]="s.role">{{ s.label }}@if (s.basis) { – {{ s.basis }}}</li>
              }
            </ul>
          </div>
        }
        <p data-test="risk-trend"><b>Eigener Verlauf (abklingende Mittel, siehe Belastungskurve):</b> Müdigkeit (7 Tage) {{ numberLabel(r.fatigue) }} · Fitness (28 Tage) {{ numberLabel(r.fitness) }}@if (r.ratio !== null) { · Verhältnis {{ numberLabel(r.ratio) }}} · gewohnte Spitzenwoche (12 Wochen davor) {{ r.habitualWeek === null ? 'noch nicht bestimmbar' : numberLabel(r.habitualWeek) + ' AU' }}</p>
      }
      <p class="stand" data-test="load-as-of">Stand: {{ asOf() }} · Regelwerk Version {{ r.rulesVersion }}</p>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadDetails {
  readonly assessment = input.required<LoadAssessment>();
  readonly guidance = input.required<LoadGuidance>();
  readonly audience = input.required<LoadAudience>();

  protected readonly trainer = computed(() => this.audience() === 'trainer');
  protected readonly unit = computed(() => (this.trainer() ? 'AU' : 'Belastungseinheiten'));
  protected readonly full = computed(() => loadExplanation(this.assessment().risk));
  /** Bedeutung der gezeigten Stufe, nicht der gerechneten: Beide können sich unterscheiden (load-guidance.ts). */
  protected readonly meaning = computed(() => LOAD_STATUS[this.guidance().status].meaning);
  protected readonly comparisonKey = computed(() => loadComparison(this.assessment().risk).key);
  protected readonly comparison = computed(() => {
    const audience = this.audience();
    const text = audience === 'trainer' ? loadComparison(this.assessment().risk).text : MEMBER_COMPARISON[this.comparisonKey()][audience];
    return this.assessment().failed.length ? `Nur mit den geladenen Angaben: ${text}` : text;
  });
  protected readonly split = computed(() => loadSplitText(this.assessment().risk));
  protected readonly source = computed(() => {
    const { ownValues, trainerValues, estimated } = this.assessment();
    const own = { trainer: 'der Spielerwert', player: 'dein eigener Wert', parent: 'der eigene Wert deines Kindes' }[this.audience()];
    const rule = `Ist nach dem Termin eine eigene Anstrengung angegeben, zählt ${own}, sonst der Wert des Trainerteams.`;
    const used = ownValues + trainerValues;
    if (!used) return rule;
    const counts = [ownValues ? `${ownValues}-mal eigener Wert` : '', trainerValues ? `${trainerValues}-mal Trainerwert` : ''].filter(Boolean).join(', ');
    return `${rule} Letzte 7 Tage im Team: ${counts}.${estimated ? ` Bei ${estimated} von ${used} sind die Minuten geschätzt.` : ''}`;
  });
  protected readonly asOf = computed(() =>
    `${this.assessment().asOf.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} Uhr`,
  );
  protected readonly checksHeading = CHECKS_HEADING;
  protected readonly comparisonHeading = COMPARISON_HEADING;
  protected readonly ageHeading = AGE_HEADING;
  protected readonly ageNote = AGE_CONTEXT_NOTE;
  protected readonly numberLabel = numberLabel;
  protected readonly loadWeekLabel = loadWeekLabel;
}
