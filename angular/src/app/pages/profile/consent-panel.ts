import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RevokedStoredHealth, type StoredHealthKind } from '../../core/alerts/revoked-stored-health';
import { ExtraSessionsService } from '../../core/analysis/extra-sessions.service';
import { formatDate } from '../../core/events/event';
import { FileOutput } from '../../core/export/file-output';
import {
  CONSENT_PRINT_CSS,
  CONSENT_SIGNATURE_LINE,
  CONSENT_TITLE,
  consentPrintHtml,
  consentTextParagraphs,
  hasHealthFields,
  healthLockedMessage,
  mayStoreHealth,
  requiresDocumentedConsent,
} from '../../core/player/consent';
import { type Player, draftFromPlayer } from '../../core/player/player';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { SquadService } from '../../core/player/squad.service';
import { AbsencesService } from '../../core/records/absences.service';
import { hasStoredMaturityData } from '../../core/records/maturity';
import { MaturityService } from '../../core/records/maturity.service';
import { GrowthReviewsService } from '../../core/records/growth-reviews.service';
import { FieldTestsService } from '../../core/records/field-tests.service';
import { MeasurementsService } from '../../core/records/measurements.service';
import { RecordsStateService } from '../../core/records/records-state.service';
import { todayIso } from '../../core/shared/dates';
import { CurrentTeam } from '../../core/team/current-team.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Dialog } from '../../ui/dialog/dialog';
import { ComplaintConsent } from './complaint-consent';
import { HealthReasonsTask } from './health-reasons-task';
import { SelfAssessmentRemoval } from './self-assessment-removal';

/** Alles, was leer und vom Server bestätigt sein muss, bevor die Aufgabe „nichts mehr gespeichert“ meldet (SCRUM-509). */
const CHECKED: readonly (readonly [StoredHealthKind, string])[] = [
  ['absences', 'Abwesenheiten'],
  ['measurements', 'Messwerte'],
  ['wellness', 'Befinden'],
  ['growthReviews', 'Prüfungen „Wachstum und Belastung“'],
  ['extraSessions', 'Einheiten außerhalb des Teams'],
];

type Pending = 'grant' | 'status' | 'absences' | 'measurements' | 'maturity' | 'growthReviews' | 'wellness' | 'extraSessions';

/**
 * Einwilligung im Spielerprofil (nur Trainer, SCRUM-245): Stand der Einwilligung mit Datum und wer sie eingetragen hat,
 * der Einwilligungstext zum Lesen und Drucken, „als dokumentiert eintragen“ und – bei widerrufener Einwilligung – die
 * Aufgabe „Gesundheitsdaten prüfen und löschen“. Gelöscht wird nur nach Rückfrage, nie automatisch.
 */
@Component({
  selector: 'tk-consent-panel',
  imports: [Button, Card, ComplaintConsent, Dialog, HealthReasonsTask, SelfAssessmentRemoval],
  providers: [RevokedStoredHealth],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tk-card>
      <section class="consent" id="einwilligung" aria-labelledby="consent-title" tabindex="-1">
        <div class="head">
          <h2 id="consent-title">Einwilligung Gesundheitsdaten</h2>
          <span class="pill" [attr.data-state]="player().consentStatus">{{ stateLabel() }}</span>
        </div>
        @if (locked()) {
          <p class="lock" role="status">{{ lockText() }}</p>
        }
        @if (revoked()) {
          <div class="task" role="region" aria-labelledby="task-title">
            <h3 id="task-title">Aufgabe: Gesundheitsdaten prüfen und löschen</h3>
            <p>Die Einwilligung ist widerrufen. Spieler, Eltern und Medizin sehen diese Daten nicht mehr – du schon. Bitte prüfen und löschen, was nicht aus einem anderen Grund aufbewahrt werden muss. Gelöscht wird erst nach deiner Bestätigung.</p>
            @if (loading()) {
              <p class="muted" role="status">Daten werden geladen …</p>
            } @else if (nothingLeft()) {
              <p class="done">Keine Gesundheitsdaten mehr gespeichert (Status, Abwesenheiten, Messwerte, Befinden, Angaben für den Reife-Kompass, Prüfungen „Wachstum und Belastung“, Einheiten außerhalb des Teams).</p>
            } @else {
              <ul>
                @if (statusStored()) {
                  <li>
                    <span>Status „{{ player().status }}“@if (player().injuryUntil) { (ca. bis {{ formatDate(player().injuryUntil) }})}</span>
                    <button tkButton size="sm" type="button" class="danger" (click)="ask('status')">Auf „Fit“ zurücksetzen</button>
                  </li>
                }
                @if (records.absences().length > 0) {
                  <li>
                    <span>{{ records.absences().length }} Abwesenheit(en)/Verletzung(en)</span>
                    <button tkButton size="sm" type="button" class="danger" (click)="ask('absences')">Alle löschen</button>
                  </li>
                }
                @if (measurementCount() > 0) {
                  <li>
                    <span>{{ measurementLabel() }}</span>
                    <button tkButton size="sm" type="button" class="danger" (click)="ask('measurements')">Alle löschen</button>
                  </li>
                }
                @if (maturityStored()) {
                  <li data-test="consent-task-maturity">
                    <span>Angaben für den Reife-Kompass (Größe der Eltern, Geschlecht für die Formel, Wachstumsspitze)</span>
                    <button tkButton size="sm" type="button" class="danger" (click)="ask('maturity')">Angaben löschen</button>
                  </li>
                }
                @if (reviews.reviews().length > 0) {
                  <li data-test="consent-task-growth-reviews">
                    <span>{{ reviews.reviews().length }} Prüfung(en) „Wachstum und Belastung“ (Notizen am Förderplan)</span>
                    <button tkButton size="sm" type="button" class="danger" (click)="ask('growthReviews')">Alle löschen</button>
                  </li>
                }
                @if (wellnessCount() > 0) {
                  <li data-test="consent-task-wellness">
                    <span>{{ wellnessCount() }} Befinden-Angabe(n) aus dem Check-in (Müdigkeit, Schlaf, Muskelkater, Stress, Beschwerden)</span>
                    <button tkButton size="sm" type="button" class="danger" (click)="ask('wellness')">Alle löschen</button>
                  </li>
                }
                @if (extraCount() > 0) {
                  <li data-test="consent-task-extra-sessions">
                    <span>{{ extraCount() }} Einheit(en) außerhalb des Teams</span>
                    <button tkButton size="sm" type="button" class="danger" (click)="ask('extraSessions')">Alle löschen</button>
                  </li>
                }
              </ul>
              @if (records.error()) {
                <p class="error" role="alert">Abwesenheiten und Messwerte konnten nicht geladen werden.</p>
              }
              @if (extraSessions.failed()) {
                <p class="error" role="alert">Die Einheiten außerhalb des Teams konnten nicht gelesen werden.</p>
              }
              @if (selfReports.wellnessFailed()) {
                <p class="error" role="alert">Das Befinden konnte nicht gelesen werden.</p>
              }
              @if (reviews.state() === 'error') {
                <p class="error" role="alert">{{ reviews.error() }}</p>
              }
              @if (maturity.state() === 'error') {
                <p class="error" role="alert">{{ maturity.error() }}</p>
              }
              @if (unchecked().length > 0) {
                <p class="error" role="alert" data-test="consent-task-unchecked">Nicht geprüft: {{ unchecked().join(', ') }}. Es können noch Daten gespeichert sein. Bitte Verbindung prüfen.</p>
              }
            }
            <tk-health-reasons-task [player]="player()" />
            <tk-self-assessment-removal [player]="player()" />
          </div>
        }
        @if (player().consentStatus !== 'granted') {
          <button tkButton size="sm" type="button" variant="primary" (click)="ask('grant')">Einwilligung liegt vor – als dokumentiert eintragen</button>
        }
        <details class="text">
          <summary>Einwilligungstext anzeigen</summary>
          <h3>{{ title }}</h3>
          @for (paragraph of paragraphs(); track $index) {
            <p>{{ paragraph }}</p>
          }
          <p class="muted">{{ signature }}</p>
          <p class="muted">Hinweis: Der Text sollte vom Verein oder dem Datenschutzbeauftragten geprüft werden.</p>
        </details>
        <button tkButton size="sm" type="button" (click)="print()">Einwilligung drucken</button>
        @if (!revoked()) { <tk-complaint-consent [player]="player()" /> }
      </section>
    </tk-card>

    <tk-dialog [open]="pending() !== null" [title]="dialogTitle()" (closed)="cancel()">
      <p>{{ dialogText() }}</p>
      @if (failed()) {
        <p class="error" role="alert">Das hat nicht geklappt. Bitte Verbindung prüfen und erneut versuchen.</p>
      }
      <div class="confirm-actions">
        <button tkButton type="button" (click)="cancel()">Abbrechen</button>
        <button tkButton type="button" variant="primary" [disabled]="busy()" (click)="confirm()">{{ busy() ? 'Bitte warten …' : confirmLabel() }}</button>
      </div>
    </tk-dialog>
  `,
})
export class ConsentPanel {
  private readonly squad = inject(SquadService);
  protected readonly records = inject(RecordsStateService);
  private readonly stored = inject(RevokedStoredHealth);
  private readonly absences = inject(AbsencesService);
  private readonly measurements = inject(MeasurementsService);
  private readonly fieldTests = inject(FieldTestsService);
  protected readonly maturity = inject(MaturityService);
  protected readonly reviews = inject(GrowthReviewsService);
  protected readonly selfReports = inject(SelfReportsService);
  protected readonly extraSessions = inject(ExtraSessionsService);
  private readonly team = inject(CurrentTeam);
  private readonly files = inject(FileOutput);

  readonly player = input.required<Player>();

  protected readonly title = CONSENT_TITLE;
  protected readonly signature = CONSENT_SIGNATURE_LINE;
  protected readonly paragraphs = computed(() => consentTextParagraphs(this.team.title()));
  protected readonly revoked = computed(() => this.player().consentStatus === 'revoked');
  protected readonly locked = computed(() => !mayStoreHealth(this.player(), this.team.id()));
  protected readonly lockText = computed(() => healthLockedMessage(this.player().name));
  protected readonly statusStored = computed(() => hasHealthFields(this.player()));
  /** Angaben für den Reife-Kompass (SCRUM-252) dieses Spielers geladen (oder nicht ladbar – dann Fehlermeldung)? */
  protected readonly maturityLoaded = computed(() => this.maturity.playerId() === this.player().id && ['ready', 'error'].includes(this.maturity.state()));
  protected readonly maturityStored = computed(() => this.maturityLoaded() && hasStoredMaturityData(this.maturity.inputs()));
  /** Prüfungen „Wachstum und Belastung“ (SCRUM-257) dieses Spielers geladen (oder nicht ladbar)? */
  protected readonly reviewsLoaded = computed(() => this.reviews.playerId() === this.player().id && ['ready', 'error'].includes(this.reviews.state()));
  /** Befinden (SCRUM-281) dieses Spielers geladen? Nicht lesbar zählt als geladen, dann steht eine Fehlermeldung da. */
  protected readonly wellnessLoaded = computed(() => this.selfReports.playerId() === this.player().id && (this.selfReports.wellnessReadable() || this.selfReports.wellnessFailed()));
  protected readonly wellnessCount = computed(() => (this.selfReports.playerId() === this.player().id ? this.selfReports.wellness().size : 0));
  /** Einheiten außerhalb des Teams (SCRUM-464): nach dem Widerruf nur die Anzahl; nicht lesbar ist nicht „keine“. */
  protected readonly extraLoaded = computed(() => this.extraSessions.playerId() === this.player().id && (this.extraSessions.readable() || this.extraSessions.failed()));
  protected readonly extraCount = computed(() => (this.extraSessions.playerId() === this.player().id ? this.extraSessions.sessions().length : 0));
  /** Messwerte und Feldtest-Ergebnisse (SCRUM-263) liegen in derselben Sammlung und werden gemeinsam gelöscht. */
  protected readonly measurementCount = computed(() => this.records.measurementList().length + this.records.fieldTests().length);
  protected readonly measurementLabel = computed(() => {
    const tests = this.records.fieldTests().length;
    return `${this.records.measurementList().length} Messwert(e)${tests > 0 ? ` und ${tests} Feldtest-Ergebnis(se)` : ''}`;
  });
  /** Abwesenheiten und Messwerte geladen – oder nicht ladbar (dann steht eine Fehlermeldung da)? */
  private readonly recordsLoaded = computed(() => this.records.playerId() === this.player().id && !this.records.loading());
  protected readonly loading = computed(
    () =>
      !this.recordsLoaded() ||
      !this.maturityLoaded() ||
      !this.reviewsLoaded() ||
      !this.wellnessLoaded() ||
      !this.extraLoaded() ||
      CHECKED.some(([kind]) => this.stored.answer(this.player().id, kind) === undefined),
  );
  /** Nicht prüfbar (ohne Internet oder abgelehnt): weder „gespeichert“ noch „nichts gespeichert“. */
  protected readonly unchecked = computed(() => [
    ...CHECKED.filter(([kind]) => this.stored.answer(this.player().id, kind) === null).map(([, label]) => label),
    ...(this.maturityUnconfirmed() ? ['Angaben für den Reife-Kompass'] : []),
  ]);
  /** Die Reife-Angaben liest der {@link MaturityService}: leer nur aus dem Zwischenspeicher ist nicht „keine“. */
  private readonly maturityUnconfirmed = computed(() => this.maturityLoaded() && this.maturity.state() === 'ready' && !this.maturityStored() && this.maturity.fromCache());
  protected readonly nothingLeft = computed(
    () =>
      CHECKED.every(([kind]) => this.stored.answer(this.player().id, kind) === false) &&
      !this.records.error() &&
      !this.statusStored() &&
      this.records.absences().length === 0 &&
      this.measurementCount() === 0 &&
      !this.maturityStored() &&
      !this.maturityUnconfirmed() &&
      this.maturity.state() !== 'error' &&
      this.reviews.reviews().length === 0 &&
      this.reviews.state() !== 'error' &&
      this.wellnessCount() === 0 &&
      this.selfReports.wellnessReadable() &&
      this.extraCount() === 0 &&
      !this.extraSessions.failed(),
  );
  protected readonly stateLabel = computed(() => {
    const player = this.player();
    if (player.consentStatus === 'revoked') return 'widerrufen';
    if (player.consentStatus === 'pending') return requiresDocumentedConsent(this.team.id()) ? 'offen – Gesundheitsdaten gesperrt' : 'offen';
    const parts = ['dokumentiert'];
    if (player.consentDate) parts.push(`am ${formatDate(player.consentDate)}`);
    if (player.consentBy) parts.push(`von ${player.consentBy}`);
    return parts.join(' ');
  });

  protected readonly pending = signal<Pending | null>(null);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  protected readonly dialogTitle = computed(() => {
    switch (this.pending()) {
      case 'grant':
        return 'Einwilligung dokumentieren?';
      case 'status':
        return 'Status zurücksetzen?';
      default:
        return 'Gesundheitsdaten löschen?';
    }
  });
  protected readonly dialogText = computed(() => {
    const name = this.player().name;
    switch (this.pending()) {
      case 'grant':
        return `Bitte nur bestätigen, wenn die unterschriebene Einwilligung für ${name} vorliegt. Gespeichert werden das heutige Datum und dein Konto.`;
      case 'status':
        return `Status von ${name} wird auf „Fit“ gesetzt, „verletzt bis/seit“ wird gelöscht.`;
      case 'absences':
        return `Alle ${this.records.absences().length} Abwesenheiten/Verletzungen von ${name} werden gelöscht. Das lässt sich nicht rückgängig machen.`;
      case 'measurements':
        return `Alle ${this.measurementLabel()} von ${name} werden gelöscht. Das lässt sich nicht rückgängig machen.`;
      case 'growthReviews':
        return `Alle ${this.reviews.reviews().length} Prüfungen „Wachstum und Belastung“ von ${name} (Datum, Trainer, Maßnahme) werden gelöscht. Die Förderpläne selbst bleiben. Das lässt sich nicht rückgängig machen.`;
      case 'wellness':
        return `Alle ${this.wellnessCount()} Befinden-Angaben (Müdigkeit, Schlaf, Muskelkater, Stress, Beschwerden) von ${name} werden gelöscht. Die Anstrengung nach den Terminen bleibt. Das lässt sich nicht rückgängig machen.`;
      case 'extraSessions':
        return `Alle ${this.extraCount()} Einheiten außerhalb des Teams von ${name} werden gelöscht. Das lässt sich nicht rückgängig machen.`;
      case 'maturity':
        return `Die Angaben für den Reife-Kompass von ${name} (Größe der Eltern, Einverständnis der Eltern, Geschlecht für die Formel, Einordnung zur Wachstumsspitze) werden gelöscht. Ein Reifestand lässt sich danach nicht mehr berechnen. Das lässt sich nicht rückgängig machen.`;
      default:
        return '';
    }
  });
  protected readonly confirmLabel = computed(() => (this.pending() === 'grant' ? 'Ja, liegt vor' : this.pending() === 'status' ? 'Zurücksetzen' : 'Endgültig löschen'));

  protected formatDate = formatDate;

  constructor() {
    // Bei Widerruf die Angaben für den Reife-Kompass laden, damit die Aufgabe sie zeigt (gleiches Abo wie die Karte).
    effect(() => {
      const id = this.player().id;
      const revoked = this.revoked();
      untracked(() => {
        if (revoked) this.maturity.start(id);
        this.stored.reconcile(revoked ? [id] : [], CHECKED.map(([kind]) => kind));
      });
    });
  }

  protected ask(kind: Pending): void {
    this.failed.set(false);
    this.pending.set(kind);
  }

  protected cancel(): void {
    this.pending.set(null);
  }

  protected async confirm(): Promise<void> {
    const kind = this.pending();
    if (!kind || this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    try {
      const ok = await this.run(kind);
      if (ok) this.pending.set(null);
      else this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  private async run(kind: Pending): Promise<boolean> {
    const player = this.player();
    if (kind === 'grant') {
      return Object.keys(this.squad.save({ ...draftFromPlayer(player), consentStatus: 'granted', consentDate: todayIso() })).length === 0;
    }
    if (kind === 'status') {
      return Object.keys(this.squad.save({ ...draftFromPlayer(player), status: 'Fit', injuryUntil: '' })).length === 0;
    }
    if (kind === 'absences') {
      for (const absence of [...this.records.absences()]) if (!(await this.absences.deleteAbsence(absence.id))) return false;
      return true;
    }
    if (kind === 'maturity') return this.maturity.remove(player.id);
    if (kind === 'growthReviews') return this.reviews.removeAll();
    if (kind === 'wellness') return this.selfReports.removeAllWellness();
    if (kind === 'extraSessions') return this.extraSessions.removeAll();
    for (const measurement of [...this.records.measurementList()]) if (!(await this.measurements.deleteMeasurement(measurement.id, { recalculate: false }))) return false;
    for (const result of [...this.records.fieldTests()]) if (!(await this.fieldTests.deleteResult(result.id))) return false;
    return true;
  }

  protected print(): void {
    this.files.print(consentPrintHtml(this.team.title(), this.player().name), CONSENT_PRINT_CSS);
  }
}
