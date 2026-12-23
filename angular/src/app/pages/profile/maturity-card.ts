import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { formatDate } from '../../core/events/event';
import { SquadService } from '../../core/player/squad.service';
import {
  MATURITY_STOPPED_TEXT,
  MAX_PARENT_HEIGHT_CM,
  MIN_PARENT_HEIGHT_CM,
  type MaturityInputs,
  type MaturitySex,
  decimalAge,
  hasMaturityData,
  hasStoredMaturityData,
  inMaturityAgeRange,
  maturityInputsForCalculation,
  maturityStopped,
  parentHeightBasisText,
  type ParentHeightSource,
  parseParentHeight,
} from '../../core/records/maturity';
import { assessMaturity } from '../../core/records/maturity-assessment';
import { MaturityComparisonService } from '../../core/records/maturity-comparison.service';
import { MaturityService } from '../../core/records/maturity.service';
import { MeasurementsService } from '../../core/records/measurements.service';
import { RecordsStateService } from '../../core/records/records-state.service';
import { todayIso } from '../../core/shared/dates';
import { Button } from '../../ui/button/button';
import { InfoButton } from '../../ui/info-button/info-button';
import { Card } from '../../ui/card/card';
import { SectionHead, type SectionStatusKind } from '../../ui/section-head/section-head';
import { GrowthSpurtEntryBlock } from './growth-spurt-entry';
import { MATURITY_HELP_LINES, MaturityExplanation } from './maturity-explanation';

interface Draft {
  readonly sex: MaturitySex | '';
  readonly parentsConsent: boolean;
  readonly motherHeight: string;
  readonly fatherHeight: string;
  readonly motherSource: ParentHeightSource | '';
  readonly fatherSource: ParentHeightSource | '';
}

/**
 * Reife-Kompass im Spielerprofil (SCRUM-190): Reifestand nach Khamis & Roche als Prozent der erwarteten
 * Erwachsenengröße mit Verlauf und Einordnung. Sichtbar nur für Trainer und Medizin; die Angaben ändert nur der Trainer,
 * die Wachstumsspitze (SCRUM-388, `tk-growth-spurt`) ordnen Trainer und Medizin ein.
 * Spieler, Eltern und Scouts sehen die Karte nicht (und die Regeln sperren die Angaben der Eltern für sie).
 * Bei widerrufener Einwilligung wird nichts mehr berechnet und nichts ergänzt (SCRUM-252); gelöscht wird über die
 * Aufgabe in der Einwilligungs-Karte.
 */
@Component({
  selector: 'tk-maturity-card',
  imports: [Button, Card, GrowthSpurtEntryBlock, InfoButton, MaturityExplanation, SectionHead],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (service.visible() && player(); as p) {
      <section class="block" aria-labelledby="maturity-title">
        <tk-section-head heading="Reife-Kompass" headingId="maturity-title" framed [kind]="emptyKind()" [status]="empty() ? emptyText() : ''">
          <!-- Methode und Lesehilfe auf Abruf (SCRUM-451); Altersgrenze, Widerruf und fehlende Angaben bleiben sichtbar. -->
          <tk-info topic="So liest du den Reife-Kompass" data-test="maturity-help">
            <p class="maturity-source">
              Methode: Khamis &amp; Roche (1994) aus Größe, Gewicht und Größe beider Eltern. Die Einordnung vergleicht nur innerhalb der Mannschaft.
            </p>
            <ul class="maturity-help-list">
              @for (line of helpLines; track $index) {
                <li>{{ line }}</li>
              }
            </ul>
          </tk-info>
          @if (empty()) {
            <button tkButton size="sm" type="button" data-test="maturity-open" aria-controls="maturity-body" [attr.aria-expanded]="opened()" (click)="opened.set(!opened())">{{ opened() ? 'Einklappen' : canEdit() && !locked() ? 'Angaben ergänzen' : 'Details' }}</button>
          } @else {
            <small class="muted">nur für Trainer und Medizin sichtbar</small>
          }
        </tk-section-head>
        <!-- Ohne Angaben zugeklappt (SCRUM-482); nur ausgeblendet, damit begonnene Eingaben erhalten bleiben. -->
        <tk-card id="maturity-body" [hidden]="empty() && !opened()">
          @if (service.state() === 'error') {
            <div class="notice" role="alert">
              <p>{{ service.error() }}</p>
              <button tkButton size="sm" type="button" (click)="service.retry()">Erneut versuchen</button>
            </div>
          } @else if (service.state() !== 'ready') {
            <p class="muted pad" role="status">Reife-Kompass wird geladen …</p>
          } @else if (stopped()) {
            <p class="consent-warning" role="status" data-test="maturity-stopped">{{ stoppedText }}</p>
          } @else {
            @if (!ageInRange()) {
              <p class="muted pad" data-test="maturity-age">Der Reifestand wird nur für Spieler von 12 bis 15 Jahren angezeigt.</p>
            } @else {
              <tk-maturity-explanation [assessment]="assessment()" [hasInputs]="hasInputs()" [parentBasis]="parentBasis()" [comparison]="comparison()" (retry)="comparisons.retry()" />
            }
            @if (!ageInRange() && parentBasis()) {
              <p class="muted" data-test="maturity-parent-basis">Größe der Eltern – {{ parentBasis() }}.</p>
            }

            <tk-growth-spurt [player]="p" />

            @if (canEdit()) {
              <form class="maturity-form" (submit)="submit($event)" novalidate>
                <h3>Angaben für die Berechnung</h3>
                @if (healthLocked()) {
                  <p class="consent-warning" role="status">{{ healthLocked() }}</p>
                }
                <label class="tk-label">
                  Geschlecht (für die Formel)
                  <select class="tk-input" name="sex" [value]="draft().sex" (change)="patch({ sex: sexOf($event) })" [disabled]="locked()">
                    <option value="">– bitte wählen –</option>
                    <option value="m">Junge</option>
                    <option value="f">Mädchen</option>
                  </select>
                </label>
                <label class="maturity-consent">
                  <input type="checkbox" name="parentsConsent" [checked]="draft().parentsConsent" (change)="patch({ parentsConsent: checked($event) })" [disabled]="locked()" />
                  Eltern sind mit der Speicherung ihrer Größe einverstanden
                </label>
                @if (service.inputs().parentsConsent) {
                  <p class="muted" data-test="maturity-consent-record">{{ consentRecord() }}</p>
                }
                <div class="grid">
                  <label class="tk-label">
                    Größe Mutter (cm)
                    <input class="tk-input" name="motherHeight" inputmode="decimal" autocomplete="off" [value]="draft().motherHeight" [disabled]="locked() || !draft().parentsConsent" (input)="patch({ motherHeight: value($event) })" />
                  </label>
                  <label class="tk-label">
                    Größe Mutter beruht auf
                    <select class="tk-input" name="motherSource" [value]="draft().motherSource" [disabled]="locked() || !draft().parentsConsent" (change)="patch({ motherSource: sourceOf($event) })">
                      <option value="">nicht angegeben</option>
                      <option value="measured">gemessen</option>
                      <option value="reported">angegeben (Selbstauskunft)</option>
                    </select>
                  </label>
                  <label class="tk-label">
                    Größe Vater (cm)
                    <input class="tk-input" name="fatherHeight" inputmode="decimal" autocomplete="off" [value]="draft().fatherHeight" [disabled]="locked() || !draft().parentsConsent" (input)="patch({ fatherHeight: value($event) })" />
                  </label>
                  <label class="tk-label">
                    Größe Vater beruht auf
                    <select class="tk-input" name="fatherSource" [value]="draft().fatherSource" [disabled]="locked() || !draft().parentsConsent" (change)="patch({ fatherSource: sourceOf($event) })">
                      <option value="">nicht angegeben</option>
                      <option value="measured">gemessen</option>
                      <option value="reported">angegeben (Selbstauskunft)</option>
                    </select>
                  </label>
                </div>
                <p class="muted" data-test="maturity-parent-note">Die Herkunft wird nur angezeigt. Selbst angegebene Größen sind oft zu hoch; die App rechnet sie nicht um.</p>
                @if (!draft().parentsConsent && (service.inputs().motherHeight || service.inputs().fatherHeight)) {
                  <p class="muted">Ohne Häkchen werden die gespeicherten Größen der Eltern beim Speichern gelöscht.</p>
                }
                @if (formError()) {
                  <p class="error" role="alert">{{ formError() }}</p>
                }
                @if (saved()) {
                  <p class="muted" role="status">Gespeichert.</p>
                }
                <div>
                  <button tkButton size="sm" type="submit" variant="primary" [disabled]="locked() || busy()">{{ busy() ? 'Speichert …' : 'Angaben speichern' }}</button>
                </div>
              </form>
            }
          }
        </tk-card>
      </section>
    }
  `,
})
export class MaturityCard {
  protected readonly service = inject(MaturityService);
  private readonly records = inject(RecordsStateService);
  private readonly squad = inject(SquadService);
  private readonly measurements = inject(MeasurementsService);
  protected readonly comparisons = inject(MaturityComparisonService);

  /** Schaltflächen zum Ändern anzeigen (Trainer-Profil); in der Medizin-Ansicht nur lesen. */
  readonly editable = input(true);
  /** Fremder Verein ohne dokumentierte Einwilligung: Angaben lassen sich nicht speichern (die Regeln sperren es). */
  readonly healthLocked = input('');

  protected readonly player = computed(() => {
    const id = this.records.playerId();
    return id ? (this.squad.players().find((entry) => entry.id === id) ?? null) : null;
  });
  private readonly birthdate = computed(() => this.player()?.birthdate ?? '');
  /** Einwilligung widerrufen: keine Berechnung, kein Formular (SCRUM-252). */
  protected readonly stopped = computed(() => maturityStopped(this.player()));
  /** Nur damit wird gerechnet – bei Widerruf leer, dann gibt es keinen Wert. */
  private readonly calculationInputs = computed(() => maturityInputsForCalculation(this.service.inputs(), this.player()));
  /** Einordnung mit Datengrundlage, Unsicherheit und Widersprüchen (SCRUM-256); rechnet nur mit `calculationInputs`. */
  protected readonly assessment = computed(() => assessMaturity(this.measurements.measurements(), this.birthdate(), this.calculationInputs(), todayIso()));
  /** Vergleich mit der Mannschaft (SCRUM-386): nur für einen belastbaren Wert, sonst null. */
  protected readonly comparison = computed(() => {
    const { status, latest } = this.assessment();
    const id = this.records.playerId();
    const sex = this.calculationInputs().sex;
    if (status !== 'usable' || !latest || !id || !sex || !this.ageInRange()) return null;
    return this.comparisons.compare({ id, sex, age: latest.age, percent: latest.percent });
  });
  private readonly comparing = computed(() => this.service.visible() && this.ageInRange() && this.assessment().status === 'usable');
  protected readonly hasInputs = computed(() => hasMaturityData(this.calculationInputs()));
  /** Nur für Spieler, die heute 12 bis 15 Jahre alt sind (PO, 02.11.2026). */
  protected readonly ageInRange = computed(() => inMaturityAgeRange(decimalAge(this.birthdate(), todayIso())));
  /** Weder Angaben noch eine Einordnung gespeichert: Statuszeile, der Rest klappt auf (SCRUM-482). */
  protected readonly empty = computed(() => this.service.state() === 'ready' && !this.stopped() && !hasStoredMaturityData(this.service.inputs()));
  protected readonly opened = signal(false);
  private readonly ageUnknown = computed(() => decimalAge(this.birthdate(), todayIso()) === null);
  protected readonly emptyKind = computed<SectionStatusKind>(() => (this.locked() && this.canEdit() ? 'blocked' : this.ageInRange() || this.ageUnknown() ? 'missing' : 'na'));
  protected readonly emptyText = computed(() => {
    const kind = this.emptyKind();
    const reason = kind === 'blocked' ? 'Einwilligung noch nicht dokumentiert' : kind === 'na' ? 'Reifestand nur für Spieler von 12 bis 15 Jahren' : this.ageUnknown() ? 'Geburtsdatum fehlt' : 'Kein Wert, Angaben fehlen';
    return `${reason} · nur für Trainer und Medizin sichtbar`;
  });
  /** Datengrundlage der Elterngrößen (SCRUM-303); leer bei Widerruf oder ohne Größen. */
  protected readonly parentBasis = computed(() => parentHeightBasisText(this.calculationInputs()));
  protected readonly helpLines = MATURITY_HELP_LINES;
  /** Nachweis des Einverständnisses der Eltern (SCRUM-252). */
  protected readonly consentRecord = computed(() => {
    const { parentsConsentDate, parentsConsentBy } = this.service.inputs();
    if (!parentsConsentDate) return 'Einverständnis der Eltern ohne Datum eingetragen (vor November 2026).';
    return `Einverständnis der Eltern eingetragen am ${formatDate(parentsConsentDate)}${parentsConsentBy ? ` von ${parentsConsentBy}` : ''}.`;
  });
  protected readonly canEdit = computed(() => this.editable() && this.service.canWrite());
  protected readonly locked = computed(() => !!this.healthLocked());

  protected readonly draft = signal<Draft>({ sex: '', parentsConsent: false, motherHeight: '', fatherHeight: '', motherSource: '', fatherSource: '' });
  protected readonly formError = signal('');
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);

  protected readonly stoppedText = MATURITY_STOPPED_TEXT;
  protected readonly formatDate = formatDate;

  constructor() {
    // Folgt dem Spieler, dessen Zusatzdaten gerade geladen sind.
    effect(() => {
      const id = this.records.playerId();
      const visible = this.service.visible();
      untracked(() => {
        this.opened.set(false);
        if (id && visible) this.service.start(id);
        else this.service.stop();
      });
    });
    // Angaben vorhanden: offen vormerken, damit die Karte beim Löschen der letzten Angabe nicht unter der Hand zuklappt.
    effect(() => {
      if (this.service.state() === 'ready' && !this.empty()) this.opened.set(true);
    });
    // Formular mit den gespeicherten Angaben füllen (neu bei jedem Laden/Spielerwechsel). Ändert sich nur die
    // Wachstumsspitze (SCRUM-388), bleiben noch nicht gespeicherte Eingaben stehen.
    const formInputs = computed(() => this.service.inputs(), { equal: (a, b) => JSON.stringify({ ...a, growthSpurt: null }) === JSON.stringify({ ...b, growthSpurt: null }) });
    effect(() => {
      const inputs = formInputs();
      untracked(() => {
        this.draft.set({
          sex: inputs.sex ?? '',
          parentsConsent: inputs.parentsConsent,
          motherHeight: inputs.motherHeight === null ? '' : String(inputs.motherHeight),
          fatherHeight: inputs.fatherHeight === null ? '' : String(inputs.fatherHeight),
          motherSource: inputs.motherHeightSource ?? '',
          fatherSource: inputs.fatherHeightSource ?? '',
        });
        this.formError.set('');
      });
    });
    // Vergleichswerte erst lesen, wenn es etwas zu vergleichen gibt (SCRUM-386); Geladenes wird nicht erneut gelesen.
    effect(() => {
      const needed = this.comparing();
      this.squad.players();
      if (needed) untracked(() => void this.comparisons.ensure());
    });
    // Der live geladene Stand dieses Spielers ersetzt ein früheres Lesen für die Vergleiche der anderen.
    effect(() => {
      const id = this.records.playerId();
      const inputs = this.service.inputs();
      const measurements = this.measurements.measurements();
      if (id && this.service.state() === 'ready' && this.service.playerId() === id && this.records.ready()) {
        untracked(() => this.comparisons.put(id, { inputs, measurements }));
      }
    });
  }

  protected patch(change: Partial<Draft>): void {
    this.saved.set(false);
    this.draft.update((draft) => ({ ...draft, ...change }));
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected sourceOf(event: Event): ParentHeightSource | '' {
    const value = (event.target as HTMLSelectElement).value;
    return value === 'measured' || value === 'reported' ? value : '';
  }

  protected sexOf(event: Event): MaturitySex | '' {
    const value = (event.target as HTMLSelectElement).value;
    return value === 'm' || value === 'f' ? value : '';
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || this.locked() || this.stopped()) return;
    const draft = this.draft();
    const mother = draft.parentsConsent ? parseParentHeight(draft.motherHeight) : null;
    const father = draft.parentsConsent ? parseParentHeight(draft.fatherHeight) : null;
    if (Number.isNaN(mother) || Number.isNaN(father)) {
      this.formError.set(`Bitte die Größe der Eltern in cm eingeben (${MIN_PARENT_HEIGHT_CM} bis ${MAX_PARENT_HEIGHT_CM}).`);
      return;
    }
    const inputs: MaturityInputs = { sex: draft.sex || null, parentsConsent: draft.parentsConsent, motherHeight: mother,
      fatherHeight: father,
      motherHeightSource: mother !== null && draft.motherSource ? draft.motherSource : null,
      fatherHeightSource: father !== null && draft.fatherSource ? draft.fatherSource : null,
    };
    this.formError.set('');
    this.busy.set(true);
    try {
      const ok = await this.service.save(inputs, new Date().toISOString());
      if (ok) this.saved.set(true);
      else this.formError.set('Speichern fehlgeschlagen. Bitte Verbindung prüfen und erneut versuchen.');
    } finally {
      this.busy.set(false);
    }
  }
}
