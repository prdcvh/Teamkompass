import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { formatDate } from '../../core/events/event';
import { HEALTH_HIDDEN_TEXT } from '../../core/player/consent';
import { todayIso } from '../../core/shared/dates';
import { type Absence, absencePeriodText, absenceTitle, isInjuryAbsence } from '../../core/records/absence';
import { type Measurement, REVIEW_REASON_MAX, measurementQuality, measurementText } from '../../core/records/measurement';
import { FLAG_TEXT } from '../../core/records/measurement-protocol';
import { measurementChart } from '../../core/records/measurement-chart';
import type { DevelopmentPlan } from '../../core/records/plan';
import { AbsencesService } from '../../core/records/absences.service';
import { MeasurementsService } from '../../core/records/measurements.service';
import { PlansService } from '../../core/records/plans.service';
import { RecordsStateService } from '../../core/records/records-state.service';
import { SessionService } from '../../core/auth/session.service';
import { AppModulesService } from '../../core/modules/app-modules.service';
import { SyncService } from '../../core/shell/sync.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { ChartLabels } from '../../ui/chart-labels/chart-labels';
import { Dialog } from '../../ui/dialog/dialog';
import { Disclosure } from '../../ui/disclosure/disclosure';
import type { MenuItem } from '../../ui/menu/menu';
import { SectionHead, type SectionStatusKind } from '../../ui/section-head/section-head';
import { AbsenceDialog } from './absence-dialog';
import { FieldTestCard } from './field-test-card';
import { GrowthVelocityCard } from './growth-velocity-card';
import { MaturityCard } from './maturity-card';
import { MeasurementDialog } from './measurement-dialog';
import { PlanDialog } from './plan-dialog';
import { absenceRow, changeText, measurementDetails, measurementMeta, measurementRow, planRow, reviewText } from './record-row-texts';
import { type RecordRow, RecordRows } from './record-rows';

type Kind = 'plan' | 'absence' | 'measurement';
type Section = 'plans' | 'absences' | 'measurements' | 'fieldTests' | 'velocity' | 'reife';
interface Deleting {
  readonly kind: Kind;
  readonly id: string;
  readonly text: string;
}

/** Zusatzdaten im Profil: Förderpläne, Abwesenheiten/Verletzungen, Messwerte (mit Verlaufsdiagramm) und Reife-Kompass. */
@Component({
  selector: 'tk-profile-extras',
  imports: [FormsModule, Button, Card, Dialog, Disclosure, RecordRows, PlanDialog, AbsenceDialog, MeasurementDialog, MaturityCard, GrowthVelocityCard, FieldTestCard, SectionHead, ChartLabels],
  templateUrl: './profile-extras.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileExtras {
  protected readonly records = inject(RecordsStateService);
  private readonly plansService = inject(PlansService);
  private readonly absencesService = inject(AbsencesService);
  private readonly measurementsService = inject(MeasurementsService);
  private readonly sync = inject(SyncService);
  private readonly session = inject(SessionService);
  /** Feldtests und Reife-Kompass kann der Trainer für sich ausblenden (SCRUM-479); andere Rollen sehen immer alles. */
  protected readonly modules = inject(AppModulesService);

  /** Anzeigeseitig: nur Trainer sehen Schaltflächen zum Ändern. */
  readonly editable = input(true);
  /** Förderpläne anzeigen (die medizinische Rolle darf sie nicht lesen). */
  readonly showPlans = input(true);
  /**
   * Einwilligung widerrufen (SCRUM-578) oder fremder Verein ohne dokumentierte Einwilligung (SCRUM-245): Hinweistext;
   * Abwesenheiten und Messwerte lassen sich dann nicht anlegen oder ändern (die Regeln sperren es), nur löschen.
   * Leer = keine Sperre.
   */
  readonly healthLocked = input('');
  /** Sperre wegen Widerruf: Eine Bestätigung „stimmt so“ darf dann noch zurückgenommen werden. */
  readonly healthRevoked = input(false);
  /**
   * Welcher Teil gezeigt wird (SCRUM-403): `all` wie bisher; die Spieleransicht zeigt `plans` (Förderpläne) bei
   * „Meine Entwicklung“ und `health` (alles andere) eingeklappt im „Rückblick“; das Trainerprofil zeigt je Unteransicht
   * genau einen Abschnitt (SCRUM-326).
   */
  readonly part = input<'all' | 'health' | Section>('all');
  /** Spieler/Eltern bei widerrufener Einwilligung: Abwesenheiten und Messwerte sind ausgeblendet (SCRUM-245). */
  readonly healthHidden = input(false);

  /** „Zur Einwilligung“ getippt: Der Aufrufer öffnet die Stelle, sie steht nicht mehr auf derselben Ansicht. */
  readonly consentRequested = output<void>();

  protected readonly plansShown = computed(() => this.showPlans() && ['all', 'plans'].includes(this.part()));
  protected readonly healthShown = computed(() => this.part() !== 'plans');
  protected shows(section: Section): boolean {
    return ['all', 'health', section].includes(this.part());
  }
  protected readonly loadingText = computed(() => {
    const part = this.part();
    if (part === 'plans') return 'Förderpläne werden geladen …';
    if (part === 'all' && this.showPlans()) return 'Förderpläne, Abwesenheiten und Messwerte werden geladen …';
    return 'Abwesenheiten und Messwerte werden geladen …';
  });
  protected readonly plans = computed(() => [...this.records.plans()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  protected readonly absences = computed(() => [...this.records.absences()].sort((a, b) => b.from.localeCompare(a.from)));
  protected readonly measurementsNewestFirst = computed(() => [...this.measurementsService.measurements()].reverse());
  protected readonly chart = computed(() => measurementChart(this.measurementsService.measurements(), todayIso()));
  protected readonly canEdit = computed(() => this.editable() && this.records.canWrite());
  /** Abwesenheiten/Messwerte anlegen und ändern: nicht bei gesperrten Gesundheitsdaten (löschen geht immer). */
  protected readonly canEditHealth = computed(() => this.canEdit() && !this.healthLocked());
  /** Leerer Gesundheitsabschnitt (SCRUM-482): „keine Einträge“ und „ohne Einwilligung nicht möglich“ sind zweierlei. */
  protected readonly healthKind = computed<SectionStatusKind>(() => (this.canEdit() && this.healthLocked() ? 'blocked' : 'none'));
  protected healthStatus(empty: string): string {
    if (this.healthKind() !== 'blocked') return empty;
    return this.healthRevoked() ? 'Einwilligung widerrufen' : 'Einwilligung noch nicht dokumentiert';
  }
  protected readonly hiddenText = HEALTH_HIDDEN_TEXT;
  /**
   * Einzelmessungen, Sitzhöhe, Beinlänge, Prüfhinweise und Änderungsprotokoll (SCRUM-253): nur Trainer und Medizin –
   * genau die Rollen, die Messwerte heute erfassen bzw. fachlich auswerten. Spieler/Eltern sehen wie bisher die
   * verwendeten Werte, dazu nur das Qualitätskennzeichen.
   */
  protected readonly showDetails = computed(() => this.canEdit() || this.session.role() === 'physio');

  /** Nur der Spieler selbst schreibt die Selbstreflexion (Eltern lesen nur). */
  protected readonly canReflect = computed(() => this.session.role() === 'player');
  protected readonly reflections = signal<Readonly<Record<string, string>>>({});
  protected readonly reflectionBusy = signal('');
  protected readonly reflectionFailed = signal('');

  protected readonly planDialog = signal<{ open: boolean; plan: DevelopmentPlan | null }>({ open: false, plan: null });
  protected readonly absenceDialog = signal<{ open: boolean; absence: Absence | null }>({ open: false, absence: null });
  protected readonly measurementDialog = signal<{ open: boolean; measurement: Measurement | null }>({ open: false, measurement: null });
  protected readonly deleting = signal<Deleting | null>(null);
  protected readonly deleteBusy = signal(false);
  protected readonly deleteFailed = signal(false);

  protected formatDate = formatDate;
  protected absenceTitle = absenceTitle;
  protected absencePeriodText = absencePeriodText;
  protected measurementText = measurementText;
  protected readonly flagText = FLAG_TEXT;
  protected quality = measurementQuality;

  /** „Messung stimmt“ (SCRUM-387): Trainer und Medizin, nicht bei gesperrten Gesundheitsdaten. */
  protected readonly canReview = computed(() => this.measurementsService.canReview() && !this.healthLocked());
  /** Zurücknehmen entfernt nur etwas und geht deshalb auch nach einem Widerruf. */
  private readonly canWithdraw = computed(() => this.measurementsService.canReview() && (!this.healthLocked() || this.healthRevoked()));
  protected readonly reviewMax = REVIEW_REASON_MAX;
  protected readonly reviewing = signal<{ id: string; text: string } | null>(null);
  protected readonly reviewReason = signal('');
  protected readonly reviewBusy = signal(false);
  protected readonly reviewFailed = signal('');

  protected isFlagged(measurement: Measurement): boolean {
    return measurementQuality(measurement) === 'flagged';
  }

  protected reviewText = reviewText;
  protected measurementMeta = measurementMeta;
  protected changeText = changeText;
  protected measurementDetails(measurement: Measurement): string[] {
    return measurementDetails(measurement, this.measurementsService.birthdate());
  }

  protected askReview(measurement: Measurement): void {
    this.reviewFailed.set('');
    this.reviewReason.set('');
    this.reviewing.set({ id: measurement.id, text: `die Messung vom ${formatDate(measurement.date)}` });
  }

  protected cancelReview(): void {
    this.reviewing.set(null);
  }

  protected async confirmReview(): Promise<void> {
    const target = this.reviewing();
    if (!target || this.reviewBusy()) return;
    this.reviewBusy.set(true);
    this.reviewFailed.set('');
    try {
      if (await this.measurementsService.confirmMeasurement(target.id, this.reviewReason())) this.reviewing.set(null);
      else this.reviewFailed.set('Das Bestätigen hat nicht geklappt. Bitte Verbindung prüfen und erneut versuchen.');
    } finally {
      this.reviewBusy.set(false);
    }
  }

  protected async withdrawReview(measurement: Measurement): Promise<void> {
    if (this.reviewBusy()) return;
    this.reviewBusy.set(true);
    try {
      await this.measurementsService.withdrawReview(measurement.id);
    } finally {
      this.reviewBusy.set(false);
    }
  }

  protected isInjury = isInjuryAbsence;

  protected reflectionText(plan: DevelopmentPlan): string {
    return this.reflections()[plan.id] ?? plan.selfReflection;
  }

  protected editReflection(plan: DevelopmentPlan, text: string): void {
    this.reflections.update((map) => ({ ...map, [plan.id]: text }));
  }

  protected async saveReflection(plan: DevelopmentPlan): Promise<void> {
    if (this.reflectionBusy()) return;
    this.reflectionBusy.set(plan.id);
    this.reflectionFailed.set('');
    try {
      const ok = await this.plansService.saveSelfReflection(plan.id, this.reflectionText(plan));
      if (!ok) this.reflectionFailed.set(plan.id);
      else this.reflections.update((map) => Object.fromEntries(Object.entries(map).filter(([id]) => id !== plan.id)));
    } finally {
      this.reflectionBusy.set('');
    }
  }

  protected planTone(plan: DevelopmentPlan): string {
    return plan.status === 'Erreicht' ? 'success' : plan.status === 'In Arbeit' ? 'warning' : '';
  }

  // Zeilen für den Trainer (SCRUM-326): Tippen bearbeitet, Löschen steht hinter Wischen oder „…“.
  protected readonly planRows = computed<RecordRow[]>(() => this.plans().map((plan) => ({ ...planRow(plan), actions: [this.deletion('plan', plan.id, `„${plan.focus}“ (Förderplan)`)] })));
  protected readonly absenceRows = computed<RecordRow[]>(() =>
    this.absences().map((absence) => ({ ...absenceRow(absence), actions: [this.deletion('absence', absence.id, `„${absenceTitle(absence)}“`)] })),
  );
  protected readonly measurementRows = computed<RecordRow[]>(() =>
    this.measurementsNewestFirst().map((entry) => ({
      ...measurementRow(entry),
      actions: [...this.reviewActions(entry), this.deletion('measurement', entry.id, `die Messung vom ${formatDate(entry.date)}`)],
    })),
  );
  /** Messungen mit Einzelwerten oder Änderungen für „Einzelwerte und Änderungen“. */
  protected readonly measurementExtras = computed(() =>
    this.measurementsNewestFirst()
      .map((entry) => ({ id: entry.id, date: formatDate(entry.date), lines: [...this.measurementDetails(entry), ...(entry.changes ?? []).map(changeText)] }))
      .filter((entry) => entry.lines.length > 0),
  );

  private deletion(kind: Kind, id: string, text: string): MenuItem {
    return { label: 'Löschen', icon: 'trash', danger: true, run: () => this.askDelete(kind, id, text) };
  }

  private reviewActions(measurement: Measurement): MenuItem[] {
    if (this.isFlagged(measurement)) return this.canReview() ? [{ label: 'Messung stimmt', icon: 'check', run: () => this.askReview(measurement) }] : [];
    if (this.canWithdraw() && measurement.review && measurement.quality === 'flagged') return [{ label: 'Bestätigung zurücknehmen', icon: 'repeat', disabled: this.reviewBusy(), run: () => void this.withdrawReview(measurement) }];
    return [];
  }

  protected editPlan(id: string): void {
    this.openPlan(this.plans().find((plan) => plan.id === id) ?? null);
  }

  protected editAbsence(id: string): void {
    this.openAbsence(this.absences().find((absence) => absence.id === id) ?? null);
  }

  protected editMeasurement(id: string): void {
    this.openMeasurement(this.measurementsNewestFirst().find((measurement) => measurement.id === id) ?? null);
  }

  protected openPlan(plan: DevelopmentPlan | null): void {
    this.planDialog.set({ open: true, plan });
  }

  protected openAbsence(absence: Absence | null): void {
    this.absenceDialog.set({ open: true, absence });
  }

  protected openMeasurement(measurement: Measurement | null): void {
    this.measurementDialog.set({ open: true, measurement });
  }

  protected closePlan(): void {
    this.planDialog.update((state) => ({ ...state, open: false }));
  }

  protected closeAbsence(): void {
    this.absenceDialog.update((state) => ({ ...state, open: false }));
  }

  protected closeMeasurement(): void {
    this.measurementDialog.update((state) => ({ ...state, open: false }));
  }

  protected askDelete(kind: Kind, id: string, text: string): void {
    this.deleteFailed.set(false);
    this.deleting.set({ kind, id, text });
  }

  protected cancelDelete(): void {
    this.deleting.set(null);
  }

  protected async confirmDelete(): Promise<void> {
    const target = this.deleting();
    if (!target || this.deleteBusy()) return;
    this.deleteBusy.set(true);
    this.deleteFailed.set(false);
    try {
      const ok =
        target.kind === 'plan'
          ? await this.plansService.deletePlan(target.id)
          : target.kind === 'absence'
            ? await this.absencesService.deleteAbsence(target.id)
            : await this.measurementsService.deleteMeasurement(target.id);
      if (ok) this.deleting.set(null);
      else this.deleteFailed.set(true);
    } finally {
      this.deleteBusy.set(false);
    }
  }

  protected get syncFailed(): boolean {
    return this.sync.isFailed();
  }
}
