import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { injuryRisk } from '../../core/analysis/risk';
import { ExtraSessionsService } from '../../core/analysis/extra-sessions.service';
import { SessionService } from '../../core/auth/session.service';
import { EXERTIONS, type TeamEvent, formatDate } from '../../core/events/event';
import type { Player } from '../../core/player/player';
import { ProfileService } from '../../core/profile/profile.service';
import { MeasurementsService } from '../../core/records/measurements.service';
import { RecordsStateService } from '../../core/records/records-state.service';
import {
  ORIGIN_NOTICE,
  SELF_REPORT_NOTICE,
  WELLNESS_FIELDS,
  WELLNESS_DIRECTION,
  WELLNESS_NOTICE,
  WELLNESS_QUESTIONS,
  type WellnessAnswers,
  type WellnessField,
  openReportItems,
  reportWindow,
  wellnessOptions,
} from '../../core/self-report/self-report';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import {
  COMPLAINTS,
  COMPLAINT_OPTIONS,
  COMPLAINT_QUESTION,
  type Complaint,
  PAIN_AREAS,
  PAIN_AREA_LABELS,
  PAIN_AREA_QUESTION,
  PAIN_LEVEL_HINT,
  PAIN_LEVEL_OPTIONS,
  PAIN_LEVEL_QUESTION,
  type PainArea,
} from '../../core/self-report/complaint';
import { addDays } from '../../core/shared/dates';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { InfoButton } from '../../ui/info-button/info-button';
import { Scale } from '../../ui/scale/scale';

/**
 * „Wie anstrengend war die Einheit insgesamt für dich?“ für Spieler und Eltern (SCRUM-138): je Termin mit Teilnahme ab dessen Ende bis
 * zum Ende des Folgetags. Dazu – nur mit dokumentierter Einwilligung – 4 freiwillige Fragen zum Befinden, und die
 * eigene Wochenbelastung (letzte 7 Tage gegen den eigenen Schnitt). Andere Rollen sehen hier nichts.
 */
@Component({
  selector: 'tk-self-report-panel',
  imports: [Button, Card, InfoButton, Scale],
  templateUrl: './self-report-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SelfReportPanel {
  readonly player = input.required<Player>();

  protected readonly reports = inject(SelfReportsService);
  private readonly profile = inject(ProfileService);
  private readonly records = inject(RecordsStateService);
  private readonly measurements = inject(MeasurementsService);
  private readonly extraSessions = inject(ExtraSessionsService);
  private readonly session = inject(SessionService);

  /** Uhr der Anzeige; jede Minute neu, damit eine Frage zur richtigen Zeit erscheint bzw. verschwindet. */
  protected readonly now = signal(new Date());
  protected readonly parent = computed(() => this.session.role() === 'parent');
  /** Befindensfragen nur mit dokumentierter Einwilligung (PO 02.11.2026, SCRUM-173). */
  protected readonly askWellness = computed(() => this.player().consentStatus === 'granted');
  /** Fragen nur zeigen, wenn das Befinden auch gelesen (und damit gespeichert) werden kann. */
  protected readonly showWellness = computed(() => this.askWellness() && this.reports.wellnessReadable());
  /** Frage nach Schmerzen/Krankheit nur mit der gesonderten Zusatz-Einwilligung (SCRUM-273). */
  protected readonly showComplaint = computed(() => this.showWellness() && this.player().complaintConsent === true);
  protected readonly complaintQuestion = COMPLAINT_QUESTION;
  protected readonly painAreaQuestion = PAIN_AREA_QUESTION;
  protected readonly complaintOptions = COMPLAINTS.map((value) => ({ value, label: COMPLAINT_OPTIONS[value] }));
  protected readonly painAreas = PAIN_AREAS.map((value) => ({ value, label: PAIN_AREA_LABELS[value] }));
  protected readonly painLevelQuestion = PAIN_LEVEL_QUESTION;
  protected readonly painLevelHint = PAIN_LEVEL_HINT;
  protected readonly painLevels = PAIN_LEVEL_OPTIONS;
  /** Im Formular gewählte Antwort je Termin – die Stärke wird nur bei „Schmerzen“ gefragt (SCRUM-296). */
  private readonly chosenComplaint = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly complaintNote = 'Freiwillig. Bei Schmerzen oder wenn du dich krank fühlst, sag es bitte auch direkt deinem Trainerteam. Die App stellt keine Diagnose.';
  protected readonly notice = computed(() => (this.showWellness() ? `${SELF_REPORT_NOTICE} ${WELLNESS_NOTICE} ${ORIGIN_NOTICE}` : `${SELF_REPORT_NOTICE} ${ORIGIN_NOTICE}`));
  protected readonly open = computed(() => (this.reports.loaded() ? openReportItems(this.profile.items(), this.now()) : []));
  protected readonly exertions = EXERTIONS;
  protected readonly fields = WELLNESS_FIELDS;
  protected readonly direction = WELLNESS_DIRECTION;
  /**
   * Eine Frage in Alltagssprache (SCRUM-270). Gemeint ist die eigene Wahrnehmung des Spielers – Eltern geben sie für
   * ihr Kind ein; die geplante Anstrengung des Trainerteams ist ein eigener Wert.
   */
  protected readonly question = computed(() =>
    this.parent() ? `Wie anstrengend war die Einheit insgesamt für ${this.player().name}?` : 'Wie anstrengend war die Einheit insgesamt für dich?',
  );
  protected readonly exertionHeading = computed(() =>
    this.parent() ? `Anstrengung von ${this.player().name} (Spielerwert, 0–10)` : 'Deine Anstrengung (Spielerwert, 0–10)',
  );
  protected readonly questions = WELLNESS_QUESTIONS;
  protected readonly options = wellnessOptions;
  /** Gerade gespeicherte Termine (für „Gespeichert“). */
  protected readonly saved = signal<ReadonlySet<string>>(new Set());
  /** Termine, bei denen ohne gewählte Anstrengung auf „Speichern“ getippt wurde (Hinweis statt stillem Nichtstun). */
  protected readonly missing = signal<ReadonlySet<string>>(new Set());

  /** Eigene Wochenbelastung (Minuten × Anstrengung), gleiche Rechnung wie die Ampel des Trainers. */
  protected readonly week = computed(() => {
    if (!this.records.ready() || this.profile.loading()) return null;
    const player = this.player();
    const risk = injuryRisk(player, this.profile.items(), this.records.absences(), this.measurements.measurements(), this.now(), null, this.extraSessions.sessionsFor(player.id));
    // SCRUM-274: eigene Teambelastung und bekannte Gesamtbelastung (mit Einheiten außerhalb des Teams) getrennt.
    return {
      load: Math.round(risk.load),
      baseline: Math.round(risk.baseline),
      total: risk.loadScope === 'known-total',
      team: Math.round(risk.teamLoad),
      extra: Math.round(risk.extraLoad),
      scopeText: risk.loadScopeText,
    };
  });

  constructor() {
    const timer = setInterval(() => this.now.set(new Date()), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  protected title(event: TeamEvent): string {
    return event.title || event.type;
  }

  protected detail(event: TeamEvent): string {
    return [formatDate(event.date) + (event.startTime ? `, ${event.startTime} Uhr` : ''), event.type].join(' · ');
  }

  /** Kurzfassung unter der Skala (SCRUM-468): Bezug auf diese Einheit (SCRUM-270). */
  protected readonly exertionHint = computed(() => `Nur diese Einheit – so, wie sie sich für ${this.parent() ? 'dein Kind' : 'dich'} angefühlt hat.`);

  /** Ausführlich hinter dem Info-Knopf: die tatsächlich absolvierte Einheit, nicht Tag oder Plan (SCRUM-270). */
  protected exertionDetails(event: TeamEvent): string {
    return `Gemeint ist nur diese Einheit vom ${formatDate(event.date)}, wie sie tatsächlich gelaufen ist – nicht der ganze Tag und nicht der Plan.`;
  }

  /** „offen bis Mittwoch, 04.11.“ (Ende des Folgetags). */
  protected until(event: TeamEvent): string {
    const window = reportWindow(event);
    if (!window) return '';
    const last = addDays(event.date, 1);
    const weekday = new Intl.DateTimeFormat('de-DE', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${last}T12:00:00Z`));
    return `Offen bis ${weekday}, ${formatDate(last).slice(0, 6)} um 24 Uhr`;
  }

  protected exertionOf(event: TeamEvent): number | null {
    return this.reports.reports().get(event.id)?.exertion ?? null;
  }

  protected wellnessOf(event: TeamEvent, field: WellnessField): number | null {
    return this.reports.wellness().get(event.id)?.[field] ?? null;
  }

  protected complaintOf(event: TeamEvent): Complaint | null {
    return this.reports.wellness().get(event.id)?.complaint ?? null;
  }

  protected painAreaOf(event: TeamEvent): PainArea | null {
    return this.reports.wellness().get(event.id)?.painArea ?? null;
  }

  protected painLevelOf(event: TeamEvent): number | null {
    return this.reports.wellness().get(event.id)?.painLevel ?? null;
  }

  protected asksPainLevel(event: TeamEvent): boolean {
    return (this.chosenComplaint().get(event.id) ?? this.complaintOf(event)) === 'pain';
  }

  protected chooseComplaint(event: TeamEvent, domEvent: Event): void {
    const value = (domEvent.target as HTMLSelectElement).value;
    this.chosenComplaint.update((map) => new Map(map).set(event.id, value));
  }

  protected number = (value: number) => value.toLocaleString('de-DE');

  protected submit(domEvent: Event, event: TeamEvent): void {
    domEvent.preventDefault();
    const form = domEvent.target as HTMLFormElement;
    const read = (name: string) => {
      // Radio-Gruppe der Skala (RadioNodeList) bzw. Auswahlfeld: `value` ist der gewählte Wert, leer = keine Angabe.
      const value = (form.elements.namedItem(name) as RadioNodeList | HTMLSelectElement | null)?.value ?? '';
      return value === '' ? null : Number(value);
    };
    const exertion = read('exertion');
    // Ohne Anstrengung wird nichts gespeichert (keine Pflicht – die Frage bleibt einfach offen), aber mit Hinweis.
    this.missing.update((set) => {
      const next = new Set(set);
      if (exertion === null) next.add(event.id);
      else next.delete(event.id);
      return next;
    });
    if (exertion === null) return;
    const answers = this.showWellness() ? (Object.fromEntries(WELLNESS_FIELDS.map((field) => [field, read(field)])) as unknown as WellnessAnswers) : null;
    const text = (name: string) => (form.elements.namedItem(name) as HTMLSelectElement | null)?.value ?? '';
    const complaint = this.showComplaint() ? (COMPLAINTS.find((value) => value === text('complaint')) ?? null) : null;
    const painArea = complaint === 'pain' ? (PAIN_AREAS.find((value) => value === text('painArea')) ?? null) : null;
    const painLevel = complaint === 'pain' ? read('painLevel') : null;
    const wellness = answers && { ...answers, complaint, painArea, painLevel };
    void this.reports.save(event, exertion, wellness).then((ok) => {
      if (ok) this.saved.update((set) => new Set(set).add(event.id));
    });
  }
}
