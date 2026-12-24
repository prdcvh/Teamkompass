import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Button } from '../../ui/button/button';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { InfoButton } from '../../ui/info-button/info-button';
import { formatDate } from '../../core/shared/dates';
import { percentText } from '../../core/records/maturity';
import { COMPARISON_MIN_OTHERS, COMPARISON_MIN_SPREAD_POINTS, TEAM_COMPARISON_NOTE, standingFor, teamStandingText, tooFewText } from '../../core/records/maturity-comparison';
import type { ComparisonResult } from '../../core/records/maturity-comparison.service';
import { MATURITY_STALE_DAYS, type MaturityAssessment, pahSentence } from '../../core/records/maturity-assessment';

/** Hinweis neben dem Wert: so sollen Trainer ihn lesen (keine Umrechnung der Noten). */
export const MATURITY_GRADES_HINT =
  'Noten und Tests im Licht des Reifestands lesen: Früh entwickelte Spieler haben oft einen körperlichen Vorsprung, spät entwickelte holen ihn meist noch auf. Die Noten werden nicht umgerechnet.';

/** Hilfe in der Reife-Karte (SCRUM-256): Begriffe und Grenzen des Reife-Kompass in einfachen Worten. */
export const MATURITY_HELP_LINES: readonly string[] = [
  'Anteil an der geschätzten Erwachsenengröße (Fachwort %PAH): heutige Größe geteilt durch die geschätzte Größe als Erwachsener. Beispiel: 166 cm von geschätzt 181 cm sind etwa 91,7 %.',
  'Wachstumsspitze (Fachwort PHV): die Zeit, in der ein Jugendlicher am stärksten in die Höhe wächst. Die App erkennt sie nicht automatisch.',
  `Einordnung: im Vergleich zur Mannschaft früher, ähnlich oder später. Verglichen wird nur mit anderen Spielern mit gleichem Geschlecht, dokumentierter Einwilligung und aktuellem Wert, und nur ab ${COMPARISON_MIN_OTHERS} solchen Spielern. Feste Prozentgrenzen gibt es nicht mehr.`,
  'Der Wert ist kein Knochenalter und kein genaues biologisches Alter. Er ersetzt keine ärztliche Untersuchung.',
  'Die Formel (Khamis & Roche) braucht Geschlecht, Größe und Gewicht vom selben Tag und die Größe beider leiblichen Eltern – die nur mit deren Einverständnis gespeichert wird. Ohne sie gibt es keinen Wert, die Wachstumskurve bleibt trotzdem nutzbar.',
  'Fehlerbreite: Bei 9 von 10 Kindern der Studiengruppe lag die geschätzte Erwachsenengröße höchstens etwa 5 cm (Jungen) bzw. 4 cm (Mädchen) daneben. Eine Sicherheit in Prozent für einen einzelnen Spieler gibt es nicht. Stimmen mehrere ähnliche Formeln überein, ist das kein zusätzlicher Beweis.',
  'Die Formel wurde an weißen US-Kindern entwickelt. Für andere Herkunft, Leistungssportler und besonders früh oder spät reifende Spieler ist sie ungenauer. Selbst angegebene Größen der Eltern sind oft zu hoch.',
  'Angezeigt wird der Wert nur für Spieler von 12 bis 15 Jahren (Entscheidung vom 02.11.2026). Eine Erweiterung braucht eine eigene Entscheidung.',
  'Ein Wert älter als 90 Tage gilt als veraltet und wird nicht eingeordnet. Widersprechen sich Hinweise (z. B. Größe gesunken, Messung zur Prüfung markiert), steht dort „Einordnung unsicher – prüfen“ mit den Gründen.',
  'Kleine Sprünge im Verlauf (bis etwa 1 Prozentpunkt) können entstehen, weil die Formel je halbes Lebensjahr andere Zahlen nutzt. Sie sind keine Entwicklung.',
  'Der Reife-Kompass steht in keinem Export (Datensicherung, Profil-PDF, Spielerkarte) und ändert keine Note, keine Punkte und keine Auswahl.',
];

/**
 * Wert, Einordnung und Erklärung im Reife-Kompass (SCRUM-256): Datengrundlage, Fehlerbreite, Widersprüche,
 * Neuberechnung nach Korrektur und die getrennte Frage nach der Wachstumsspitze. Bekommt die fertige Einschätzung
 * aus der Karte (die nur mit den bei Widerruf geleerten Angaben rechnet) und rechnet selbst nichts nach.
 */
@Component({
  selector: 'tk-maturity-explanation',
  imports: [Button, Disclosure, EmptyState, InfoButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (assessment().latest; as last) {
      <div class="maturity-now" [attr.data-status]="assessment().status">
        <strong class="maturity-percent">{{ percent(last.percent) }}</strong>
        <span>der geschätzten Erwachsenengröße</span>
        @if (assessment().status !== 'usable') {
          <span class="pill maturity-status" data-tone="warning" data-test="maturity-status">{{ assessment().statusText }}</span>
        } @else if (compared(); as team) {
          <span class="pill maturity-standing" [attr.data-standing]="team.standing" data-test="maturity-standing">{{ standingText(team.standing) }}</span>
        } @else if (tooFew()) {
          <span class="pill maturity-status" data-test="maturity-status">keine Einordnung</span>
        }
      </div>
      @if (assessment().status === 'usable') {
        @if (compared(); as team) {
          <div class="muted maturity-comparison" data-test="maturity-comparison">
            <span>Verglichen mit {{ team.others }} anderen Spielern der Mannschaft.</span>
            <tk-info topic="Wie wird verglichen?">
              <p>Aus den Werten der anderen Spieler (gleiches Geschlecht, höchstens zwei Jahre Altersabstand) berechnet die App, was in der Mannschaft für dieses Alter üblich ist.</p>
              <p>„früher“ oder „später“ heißt: weiter darüber oder darunter, als die anderen untereinander streuen, mindestens aber {{ minSpread }} Prozentpunkte. Sonst „ähnlich“. Der Spieler selbst zählt nicht zur Grundlage.</p>
            </tk-info>
          </div>
          <p class="muted maturity-comparison-note" data-test="maturity-comparison-note">{{ comparisonNote }}</p>
        } @else if (tooFew(); as team) {
          <p class="muted" role="status" data-test="maturity-too-few">Keine Einordnung – {{ tooFewText(team) }}. Gezählt werden andere Spieler mit gleichem Geschlecht und ähnlichem Alter, dokumentierter Einwilligung, Angaben zu den Eltern und einer Messung aus den letzten 90 Tagen.</p>
        } @else {
          <p class="muted" role="status" data-test="maturity-comparing">Vergleich mit der Mannschaft wird geladen …</p>
        }
        @if (comparison()?.failed) {
          <div class="muted" role="alert" data-test="maturity-comparison-failed">
            <span>Von {{ comparison()!.failed }} Spielern konnten die Werte nicht geladen werden.</span>
            <button tkButton size="sm" type="button" (click)="retry.emit()">Erneut versuchen</button>
          </div>
        }
      }
      <p class="muted" data-test="maturity-sentence">Stand {{ formatDate(last.date) }} · {{ sentence(last.heightCm, last.predictedAdultCm) }}</p>
      @if (assessment().status !== 'usable') {
        <div class="maturity-causes" role="status" data-test="maturity-causes">
          <strong>{{ assessment().status === 'uncertain' ? 'Warum die Einordnung unsicher ist:' : 'Warum keine Einordnung:' }}</strong>
          <ul>
            @for (cause of assessment().causes; track $index) {
              <li>{{ cause }}</li>
            }
          </ul>
          <p>Die App bildet daraus keine Mehrheit und keinen Mittelwert. Bitte Messungen und Angaben prüfen; nach einer Korrektur rechnet sie sofort neu.</p>
        </div>
      }
      @if (assessment().range; as range) {
        <!-- Kurzfassung sichtbar, Herleitung hinter „?“ (SCRUM-451). -->
        <div class="muted maturity-range" data-test="maturity-range">
          <span>Fehlerbreite: ungefähr {{ percent(range.lowPercent) }} bis {{ percent(range.highPercent) }} – keine Sicherheitsangabe für diesen Spieler.@if (rangeCrosses()) { In diesem Bereich könnte die Einordnung auch anders ausfallen.}</span>
          <tk-info topic="Wie entsteht die Fehlerbreite?">
            <p>Bei 9 von 10 Kindern der Studiengruppe lag die geschätzte Erwachsenengröße höchstens etwa {{ decimal(range.errorCm) }} cm daneben. Für diesen Wert hieße das ungefähr {{ percent(range.lowPercent) }} bis {{ percent(range.highPercent) }}. Das ist keine Sicherheitsangabe für diesen Spieler.</p>
          </tk-info>
        </div>
      }
      @if (assessment().recalculation) {
        <p class="muted" data-test="maturity-recalculation">{{ assessment().recalculation }}</p>
      }
      <p class="maturity-hint">{{ gradesHint }}</p>
      @if (assessment().history.length > 1) {
        <tk-disclosure class="maturity-fold" summary="Verlauf" [count]="assessment().history.length" data-test="maturity-history">
        <ul class="items" aria-label="Verlauf des Reifestands">
          @for (entry of historyNewestFirst(); track entry.point.date) {
            <li>
              <div>
                <strong>{{ formatDate(entry.point.date) }}</strong>
                <p>{{ percent(entry.point.percent) }}{{ entry.quality === 'flagged' ? ' · Messung prüfen' : '' }} · {{ ageText(entry.point.age) }} Jahre</p>
              </div>
            </li>
          }
        </ul>
        </tk-disclosure>
      }
    } @else {
      <div class="maturity-now">
        <span class="pill maturity-status" data-tone="warning" data-test="maturity-status">nicht eingeordnet</span>
      </div>
      <!-- Fehlende Angaben bleiben sichtbar (SCRUM-451), als kurzer Status in Bernstein statt Absatz. -->
      <tk-empty class="maturity-missing" tone="missing" data-test="maturity-missing" [text]="'Kein Wert berechnet – es fehlt: ' + assessment().causes.join(', ')">
        <tk-info topic="Warum gibt es keinen Wert?">
          <p>Der Anteil an der geschätzten Erwachsenengröße wird erst berechnet, wenn alle Angaben vorliegen. Für einen Wert fehlt noch: {{ assessment().causes.join(', ') }}.</p>
          <p>Die Wachstumsgeschwindigkeit ist davon unabhängig nutzbar.</p>
        </tk-info>
      </tk-empty>
    }
    @if (assessment().latest && assessment().basis.missing.length) {
      <p class="muted" data-test="maturity-basis-missing"><strong>Fehlende Angaben:</strong> {{ assessment().basis.missing.join(', ') }}</p>
    }

    <!-- Datengrundlage auf Abruf (SCRUM-451); fehlende Angaben, Aktualität und Widersprüche stehen oben sichtbar. -->
    <tk-disclosure class="maturity-fold" summary="Datengrundlage" [hint]="basisHint()" [tone]="basisWarn() ? 'warn' : 'plain'" data-test="maturity-basis-toggle">
    <dl class="maturity-facts" data-test="maturity-basis">
      <div>
        <dt>Messungen</dt>
        <dd>{{ measurementsText() }}</dd>
      </div>
      <div>
        <dt>Messqualität</dt>
        <dd>{{ qualityText() }}</dd>
      </div>
      <div>
        <dt>Aktualität</dt>
        <dd>{{ freshnessText() }}</dd>
      </div>
      <div>
        <dt>Fehlende Angaben</dt>
        <dd>{{ assessment().basis.missing.length ? assessment().basis.missing.join(', ') : 'keine' }}</dd>
      </div>
      @if (assessment().basis.notCounted.length) {
        <div>
          <dt>Nicht berücksichtigt</dt>
          <dd>{{ assessment().basis.notCounted.join('; ') }}</dd>
        </div>
      }
      <div>
        <dt>Eingabestand</dt>
        <dd data-test="maturity-inputs-date">{{ inputsText() }}</dd>
      </div>
      <div>
        <dt>Methode</dt>
        <dd data-test="maturity-method">Khamis &amp; Roche, Methodenversion {{ assessment().basis.methodVersion }}</dd>
      </div>
      @if (parentBasis()) {
        <div>
          <dt>Größe der Eltern</dt>
          <dd data-test="maturity-parent-basis">{{ parentBasis() }}</dd>
        </div>
      }
    </dl>
    <p class="muted">Der Wert wird bei jeder Anzeige aus den aktuellen Messungen und Angaben neu berechnet und nirgends gespeichert.</p>
    </tk-disclosure>

    <!-- Grenze sichtbar, Begründung hinter „?“ (SCRUM-451). -->
    <div class="muted maturity-phv" data-test="maturity-phv">
      <span><strong>Wachstumsspitze (vor / um / nach):</strong> ordnet die App nicht automatisch ein – Anhaltspunkt ist die Wachstumsgeschwindigkeit.</span>
      <tk-info topic="Warum keine Einordnung zur Wachstumsspitze?">
        <p>Ob ein Spieler vor, um oder nach seiner Wachstumsspitze steht, ordnet die App nicht automatisch ein – dafür gibt es keine geprüfte Regel. Anhaltspunkt ist die Wachstumsgeschwindigkeit.</p>
        <p>Das ist eine andere Frage als die Einordnung oben, die nur den Anteil an der geschätzten Erwachsenengröße mit der Mannschaft vergleicht. Ein Zusatzmodell mit Sitzhöhe (Moore) ist nicht freigegeben.</p>
      </tk-info>
    </div>
  `,
})
export class MaturityExplanation {
  readonly assessment = input.required<MaturityAssessment>();
  /** Sind Angaben für die Berechnung gespeichert (auch ohne Datum)? */
  readonly hasInputs = input(false);
  /** Herkunft der Elterngrößen (SCRUM-303), als Zeile der Datengrundlage; leer = keine Zeile. */
  readonly parentBasis = input('');
  /** Vergleich mit der Mannschaft (SCRUM-386); null, solange gelesen wird oder der Wert nicht belastbar ist. */
  readonly comparison = input<ComparisonResult | null>(null);
  readonly retry = output<void>();

  protected readonly comparisonNote = TEAM_COMPARISON_NOTE;
  protected readonly minSpread = COMPARISON_MIN_SPREAD_POINTS;
  protected readonly standingText = teamStandingText;
  protected readonly tooFewText = tooFewText;
  protected readonly compared = computed(() => {
    const comparison = this.comparison()?.comparison;
    return comparison?.kind === 'compared' ? comparison : null;
  });
  protected readonly tooFew = computed(() => {
    const comparison = this.comparison()?.comparison;
    return comparison?.kind === 'too-few' ? comparison : null;
  });
  /** Läge der Spieler am Rand der Fehlerbreite in einer anderen Gruppe? */
  protected readonly rangeCrosses = computed(() => {
    const team = this.compared();
    const range = this.assessment().range;
    return !!team && !!range && this.assessment().status === 'usable' && [range.lowPercent, range.highPercent].some((value) => standingFor(value, team) !== team.standing);
  });

  protected readonly gradesHint = MATURITY_GRADES_HINT;
  protected readonly formatDate = formatDate;

  protected readonly historyNewestFirst = computed(() => [...this.assessment().history].reverse());
  protected readonly measurementsText = computed(() => {
    const { heightCount, firstDate, lastDate, usableCount } = this.assessment().basis;
    if (!heightCount) return 'noch keine Messung mit Größe';
    const period = firstDate === lastDate ? `am ${formatDate(firstDate ?? '')}` : `vom ${formatDate(firstDate ?? '')} bis ${formatDate(lastDate ?? '')}`;
    return `${heightCount} mit Größe ${period}, davon ${usableCount} mit Reifewert`;
  });
  protected readonly qualityText = computed(() => {
    const { verified, undocumented, flagged } = this.assessment().basis.quality;
    const parts = [verified ? `${verified} geprüft` : '', undocumented ? `${undocumented} nicht dokumentiert` : '', flagged ? `${flagged} zur Prüfung markiert` : ''].filter(Boolean);
    return parts.length ? parts.join(', ') : '–';
  });
  protected readonly freshnessText = computed(() => {
    const { latest, basis } = this.assessment();
    if (!latest) return 'kein Reifewert';
    const days = basis.latestAgeDays ?? 0;
    return `jüngster Wert vom ${formatDate(latest.date)} (vor ${days} ${days === 1 ? 'Tag' : 'Tagen'})${days > MATURITY_STALE_DAYS ? ', veraltet' : ''}`;
  });
  /** Kurzstand in der Kopfzeile der Datengrundlage, damit man auch zugeklappt Umfang und Alter sieht. */
  protected readonly basisHint = computed(() => {
    const { heightCount, latestAgeDays } = this.assessment().basis;
    if (!heightCount) return 'keine Messung';
    const parts = [`${heightCount} ${heightCount === 1 ? 'Messung' : 'Messungen'}`];
    if (this.assessment().latest && latestAgeDays !== null) {
      parts.push(latestAgeDays > MATURITY_STALE_DAYS ? 'veraltet' : `vor ${latestAgeDays} ${latestAgeDays === 1 ? 'Tag' : 'Tagen'}`);
    }
    return parts.join(' · ');
  });
  /** Bernstein-Punkt, wenn etwas fehlt, veraltet oder zur Prüfung markiert ist – nie wie eine Entwarnung. */
  protected readonly basisWarn = computed(() => {
    const { basis, latest } = this.assessment();
    return basis.missing.length > 0 || basis.quality.flagged > 0 || !latest || (basis.latestAgeDays ?? 0) > MATURITY_STALE_DAYS;
  });
  protected readonly inputsText = computed(() => {
    const date = this.assessment().basis.inputsDate;
    if (date) return `Angaben für die Berechnung gespeichert am ${formatDate(date)}`;
    return this.hasInputs() ? 'Angaben für die Berechnung ohne Datum gespeichert' : 'noch keine Angaben gespeichert';
  });

  protected percent(value: number): string {
    return percentText(value);
  }

  protected sentence(heightCm: number, predictedAdultCm: number): string {
    return pahSentence(heightCm, predictedAdultCm);
  }

  protected decimal(value: number): string {
    return String(value).replace('.', ',');
  }

  protected ageText(age: number): string {
    return String(Math.floor(age * 10) / 10).replace('.', ',');
  }
}
