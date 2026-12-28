import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { LoadAssessmentService } from '../../core/analysis/load-assessment.service';
import { loadGuidance } from '../../core/analysis/load-guidance';
import { EventsService } from '../../core/events/events.service';
import type { Player } from '../../core/player/player';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { MemberData } from './member-data';
import { MemberNext } from './member-next';
import { SelfReportPanel } from './self-report-panel';

/**
 * Bereich „Heute“ für Spieler und Eltern (SCRUM-558): zuerst der nächste Termin, darunter nur, was gerade zu tun ist – offener
 * Check-in, fehlende Antworten dieser Woche, ein Hinweis zur Belastung mit eigenem Schritt. Sonst ein Satz.
 */
@Component({
  selector: 'tk-member-today',
  imports: [ListGroup, ListRow, MemberNext, RouterLink, SelfReportPanel],
  template: `
    <tk-member-next />
    <section class="todo" id="check-in" aria-labelledby="todo-title">
      <h2 class="todo-title" id="todo-title" tabindex="-1" #title>Zu erledigen</h2>
      <tk-self-report-panel [player]="player()" />
      @if (unanswered() || hint()) {
        <tk-list-group>
          @if (hint(); as row) {
            <a tkRow icon="shield" routerLink="/ansicht/ich" fragment="belastung" [note]="row.step" data-testid="todo-load">{{ row.level }}</a>
          }
          @if (unanswered(); as count) {
            <a tkRow icon="calendar" routerLink="/ansicht/termine" [note]="count === 1 ? 'Noch 1 Termin diese Woche' : 'Noch ' + count + ' Termine diese Woche'" data-testid="todo-rsvp">Zu- oder Absage fehlt</a>
          }
        </tk-list-group>
      }
      @if (summary(); as text) {
        <p class="todo-text" role="status" data-testid="todo-summary">{{ text }}</p>
      }
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberToday {
  readonly player = input.required<Player>();

  private readonly data = inject(MemberData);
  private readonly events = inject(EventsService);
  private readonly reports = inject(SelfReportsService);
  private readonly loads = inject(LoadAssessmentService);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  private readonly load = computed(() => this.loads.state(this.player(), this.data.now()));
  /** Nur Stufen, bei denen der Spieler selbst etwas tun soll; die ganze Einordnung steht unter „Ich“. */
  protected readonly hint = computed(() => {
    const state = this.load();
    if (state.kind !== 'ready') return null;
    const { status, level, reason } = loadGuidance(state.assessment, this.data.parent() ? 'parent' : 'player');
    return status === 'watch' || status === 'review' ? { level, step: reason.step } : null;
  });
  /** Weitere Termine dieser Woche ohne Antwort; den nächsten beantwortet man in der großen Karte. */
  protected readonly unanswered = computed(() => this.data.weekEvents().filter((event) => event.id !== this.data.nextEvent()?.id && this.data.answerTo(event) === 'open').length);

  /** Der Satz am Ende: „Alles erledigt“ nur, wenn wirklich alles geprüft ist. */
  protected readonly summary = computed(() => {
    if (this.data.unansweredReport() || this.unanswered() || this.hint()) return '';
    if (this.events.load() === 'error' || this.reports.failed() || this.load().kind === 'failed') return 'Nicht alles konnte geprüft werden.';
    const next = this.data.nextEvent();
    const answers = this.data.weekEvents().map((event) => this.data.answerTo(event));
    if (this.events.load() !== 'ready' || !this.reports.loaded() || this.load().kind !== 'ready' || answers.includes(null)) return 'Wird geprüft …';
    return next && this.data.answerTo(next) === 'open' ? 'Nur deine Antwort zum nächsten Termin fehlt noch.' : 'Alles erledigt. Gerade ist nichts offen.';
  });

  constructor() {
    // Von „Jetzt angeben“ unter „Ich“: Tastatur und Vorlesegerät machen hier weiter.
    const injector = inject(Injector);
    const fragment = toSignal(inject(ActivatedRoute).fragment);
    effect(() => {
      if (fragment() === 'check-in') afterNextRender(() => this.title().nativeElement.focus({ preventScroll: true }), { injector });
    });
  }
}
