import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { SessionService } from '../../core/auth/session.service';
import { EXERTIONS, type TeamEvent, formatDate } from '../../core/events/event';
import type { Player } from '../../core/player/player';
import { BreaksStore } from '../../core/planning/breaks-store';
import { ProfileService } from '../../core/profile/profile.service';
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
import { CheckInStreakService } from '../../core/streaks/check-in-streak.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Icon } from '../../ui/icon/icon';
import { InfoButton } from '../../ui/info-button/info-button';
import { Scale } from '../../ui/scale/scale';
import { MemberLoadCard } from './member-load-card';

type Step = 'exertion' | WellnessField | 'complaint';
const DOUBLE_TAP_MS = 300;

/**
 * „Wie anstrengend war die Einheit insgesamt für dich?“ für Spieler und Eltern (SCRUM-138): je Termin mit Teilnahme ab dessen Ende bis
 * zum Ende des Folgetags. Eine Frage nach der anderen (SCRUM-329): Ein Tipp geht weiter, gespeichert wird am Ende alles zusammen.
 * Dazu – nur mit dokumentierter Einwilligung – 4 freiwillige Fragen zum Befinden, und die
 * Einordnung der eigenen Belastung (`<tk-member-load-card>`, SCRUM-554). Andere Rollen sehen hier nichts.
 */
@Component({
  selector: 'tk-self-report-panel',
  imports: [Button, Card, Icon, InfoButton, MemberLoadCard, Scale],
  templateUrl: './self-report-panel.html',
  // Am Element der Komponente: Jeder Klick auf ein Antwortfeld kommt hier an (auch die der Tastatur, siehe `tapped`).
  host: { '(click)': 'tapped($event)' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SelfReportPanel implements OnInit {
  readonly player = input.required<Player>();

  protected readonly reports = inject(SelfReportsService);
  private readonly profile = inject(ProfileService);
  private readonly session = inject(SessionService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly breaks = inject(BreaksStore);
  private readonly streaks = inject(CheckInStreakService);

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
  /** Mit „Überspringen“ (Wert leer = keine Angabe) als letzter Wahl. */
  protected readonly complaintOptions = [...COMPLAINTS.map((value) => ({ value: value as string, label: COMPLAINT_OPTIONS[value] })), { value: '', label: 'Überspringen' }];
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

  /** Jüngster Termin, zu dem die eigene Angabe noch fehlt (Ziel von „Jetzt angeben“ in der Belastungskarte). */
  protected readonly unanswered = computed(() => this.open().find((item) => !this.reports.reports().has(item.event.id))?.event ?? null);

  /** Die Fragen nacheinander (SCRUM-329): Anstrengung, mit Einwilligung das Befinden, mit Zusatz-Einwilligung die Beschwerden. */
  protected readonly steps = computed<readonly Step[]>(() => [
    'exertion',
    ...(this.showWellness() ? WELLNESS_FIELDS : []),
    ...(this.showComplaint() ? (['complaint'] as const) : []),
  ]);
  private readonly step = signal<ReadonlyMap<string, number>>(new Map());
  /** Schon beantwortete Termine, deren Angabe gerade geändert wird. */
  private readonly editing = signal<ReadonlySet<string>>(new Set());
  /** Zeitpunkt des letzten Weiterspringens (gegen Doppeltipps). */
  private arrived = 0;
  /** Termine, deren Speichern noch läuft. */
  protected readonly sending = signal<ReadonlySet<string>>(new Set());

  /** Stand der eigenen Serie für die Bestätigung; null, solange er nicht sicher berechnet werden kann. */
  protected readonly streak = computed(() => {
    if (this.streaks.state(this.player()) !== 'ready') return null;
    const { current, pausedToday } = this.streaks.of(this.streaks.answered(), this.now());
    // Keine „0“ als Antwort auf einen Check-in; in Ferien oder bei Abwesenheit ruht die Serie (wie bei der Flamme).
    if (current === 0) return pausedToday ? 'Serie pausiert' : null;
    return `${current} ${current === 1 ? 'Check-in' : 'Check-ins'} in Folge${pausedToday ? ' · Serie pausiert' : ''}`;
  });

  constructor() {
    const timer = setInterval(() => this.now.set(new Date()), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  ngOnInit(): void {
    this.breaks.start();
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

  /** Zum Formular dieses Termins: Überschrift in Sicht und im Fokus, damit Tastatur und Screenreader dort weitermachen. */
  protected toReport(event: TeamEvent): void {
    const heading = this.host.nativeElement.querySelector<HTMLElement>(`[id="sr-${event.id}"]`);
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({ block: 'center' });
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

  protected chooseComplaint(event: TeamEvent, value: string): void {
    this.chosenComplaint.update((map) => new Map(map).set(event.id, value));
  }

  protected stepOf(event: TeamEvent): number {
    return Math.min(this.step().get(event.id) ?? 0, this.steps().length - 1);
  }

  protected stepName(event: TeamEvent): Step {
    return this.steps()[this.stepOf(event)];
  }

  protected lastStep(event: TeamEvent): boolean {
    return this.stepOf(event) === this.steps().length - 1;
  }

  /** Beantwortet (oder gerade abgeschickt) und nicht zum Ändern geöffnet: Statt der Fragen steht die Bestätigung. */
  protected done(event: TeamEvent): boolean {
    return !this.editing().has(event.id) && (this.sending().has(event.id) || this.exertionOf(event) !== null);
  }

  protected heading(event: TeamEvent): string {
    if (this.done(event)) return this.parent() ? `Check-in für ${this.player().name}` : 'Dein Check-in';
    if (this.stepName(event) === 'exertion') return this.question();
    return this.parent() ? `Wie geht es ${this.player().name}?` : 'Wie geht es dir?';
  }

  /** „Frage 2 von 5: Müdigkeit“ als Name der Gruppe für Vorleseprogramme. */
  protected stepLabel(index: number, step: Step): string {
    const label = step === 'exertion' ? 'Anstrengung' : step === 'complaint' ? 'Beschwerden' : this.questions[step].label;
    return `Frage ${index + 1} von ${this.steps().length}: ${label}`;
  }

  private goTo(event: TeamEvent, index: number): void {
    this.arrived = Date.now();
    this.step.update((map) => new Map(map).set(event.id, index));
    // Der angetippte Wert verschwindet mit seiner Frage: Fokus auf die neue, ohne die Seite zu verschieben.
    this.focusLater(event, `[data-step="${this.steps()[index]}"]`);
  }

  protected back(event: TeamEvent): void {
    this.goTo(event, this.stepOf(event) - 1);
  }

  /** „Angabe ändern“: wieder bei der ersten Frage, mit den gespeicherten Werten vorausgewählt. */
  protected change(event: TeamEvent): void {
    this.editing.update((set) => new Set(set).add(event.id));
    this.goTo(event, 0);
  }

  /**
   * Ein Tipp auf eine Antwort geht zur nächsten Frage (bei den Beschwerden speichert er, außer bei „Schmerzen“). Nur
   * Zeiger und Finger (`detail` 1): Mit den Pfeiltasten wird nur gewählt, weiter geht es dort mit „Weiter“ oder Eingabe.
   */
  protected tapped(domEvent: Event): void {
    const input = domEvent.target as HTMLInputElement;
    if (input.type !== 'radio' || (domEvent as MouseEvent).detail !== 1) return;
    // Ein Doppeltipp beantwortet nicht versehentlich gleich die nächste Frage – bei den Beschwerden würde er speichern.
    if (Date.now() - this.arrived < DOUBLE_TAP_MS) return domEvent.preventDefault();
    const id = input.closest<HTMLElement>('[data-event]')?.dataset['event'];
    const event = this.open().find((item) => item.event.id === id)?.event;
    if (!event || input.name !== this.stepName(event)) return;
    if (input.name === 'complaint') {
      if (input.value !== 'pain') input.form?.requestSubmit();
    } else if (!this.lastStep(event)) {
      this.missing.update((set) => new Set([...set].filter((id) => id !== event.id)));
      this.goTo(event, this.stepOf(event) + 1);
    }
  }

  private focusLater(event: TeamEvent, selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(`[data-event="${event.id}"] ${selector}`)?.focus({ preventScroll: true }), {
      injector: this.injector,
    });
  }

  protected submit(domEvent: Event, event: TeamEvent): void {
    domEvent.preventDefault();
    const form = domEvent.target as HTMLFormElement;
    const read = (name: string) => {
      // Radio-Gruppe (RadioNodeList) bzw. Auswahlfeld: `value` ist der gewählte Wert, leer = keine Angabe.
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
    // „Weiter“ bzw. Eingabetaste vor der letzten Frage.
    if (!this.lastStep(event)) return this.goTo(event, this.stepOf(event) + 1);
    const answers = this.showWellness() ? (Object.fromEntries(WELLNESS_FIELDS.map((field) => [field, read(field)])) as unknown as WellnessAnswers) : null;
    const text = (name: string) => (form.elements.namedItem(name) as RadioNodeList | HTMLSelectElement | null)?.value ?? '';
    const complaint = this.showComplaint() ? (COMPLAINTS.find((value) => value === text('complaint')) ?? null) : null;
    const painArea = complaint === 'pain' ? (PAIN_AREAS.find((value) => value === text('painArea')) ?? null) : null;
    const painLevel = complaint === 'pain' ? read('painLevel') : null;
    const wellness = answers && { ...answers, complaint, painArea, painLevel };
    const without = (set: ReadonlySet<string>) => new Set([...set].filter((id) => id !== event.id));
    this.sending.update((set) => new Set(set).add(event.id));
    this.editing.update(without);
    this.focusLater(event, '[data-result]');
    void this.reports.save(event, exertion, wellness).then((ok) => {
      this.sending.update(without);
      if (ok) this.saved.update((set) => new Set(set).add(event.id));
      // Fehler: zurück zu den Fragen, die Antworten stehen noch im Formular.
      else this.editing.update((set) => new Set(set).add(event.id));
    });
  }
}
