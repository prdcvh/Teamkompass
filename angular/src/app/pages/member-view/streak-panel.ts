import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { SessionService } from '../../core/auth/session.service';
import { pathFitsPlayer, pathView } from '../../core/learning/learning-path';
import { LearningService } from '../../core/learning/learning.service';
import { reducedMotion } from '../../core/motion/reduced-motion';
import type { Player } from '../../core/player/player';
import { BreaksStore } from '../../core/planning/breaks-store';
import { ProfileService } from '../../core/profile/profile.service';
import { RecordsStateService } from '../../core/records/records-state.service';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { SyncService } from '../../core/shell/sync.service';
import { todayIso } from '../../core/shared/dates';
import { checkInStreak, learningStreak } from '../../core/streaks/streak';
import { CurrentTeam } from '../../core/team/current-team.service';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';
import { Icon } from '../../ui/icon/icon';

/** So lange stehen „+1“ und die vorgelesene Meldung nach einem neuen Check-in; die Bewegung selbst dauert 0,6 s (streak-panel.css). */
const RISE_MS = 2000;
const SAID_MS = 8000;

interface Rise {
  /** Um wie viel die Serie durch diesen Check-in wirklich länger ist, meist 1. */
  readonly gain: number;
  /** `still` bei „Bewegung reduzieren“. */
  readonly motion: 'rise' | 'still';
  /** Die Flamme ist weggescrollt (Computer: keine feste Kopfzeile). */
  readonly away: boolean;
}

/**
 * Eigene Serien (SCRUM-194) für Spieler und Eltern: In der Kopfzeile steht eine Flamme mit den Check-ins in Folge (SCRUM-556),
 * dahinter im Blatt die Einzelheiten und die Lern-Wochen in Folge. Nur die eigene Serie,
 * keine Rangliste und kein Vergleich. In Pausen (Ferien, Winterpause), bei Abwesenheit und bei einer eingetragenen
 * Verletzung ruht die Serie – sie reißt nicht und wächst nicht. Die Rechnung steht in `core/streaks/streak.ts`.
 *
 * Gefeiert wird nur ein neuer Check-in, der hier begonnen wurde und dessen Speichern bestätigt ist ({@link SelfReportsService.checkIns}).
 * Wie viel er bringt, sagt dieselbe Rechnung: Serie mit diesem Check-in minus Serie ohne ihn.
 */
@Component({
  selector: 'tk-streak-panel',
  imports: [Button, Dialog, Icon],
  templateUrl: './streak-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StreakPanel implements OnInit {
  readonly player = input.required<Player>();

  private readonly reports = inject(SelfReportsService);
  private readonly profile = inject(ProfileService);
  private readonly records = inject(RecordsStateService);
  private readonly breaks = inject(BreaksStore);
  private readonly learning = inject(LearningService);
  private readonly session = inject(SessionService);
  private readonly team = inject(CurrentTeam);
  private readonly sync = inject(SyncService);
  private readonly flame = viewChild<ElementRef<HTMLElement>>('flame');

  protected readonly parent = computed(() => this.session.role() === 'parent');
  private readonly now = signal(new Date());
  /** Ohne Einwilligung sind Abwesenheiten nicht lesbar: dann ließe sich der Pause-Schutz nicht zusichern, also keine Serie. */
  private readonly allowed = computed(() => this.reports.canAnswer() && !this.player().healthHidden);

  private readonly pauses = computed(() => ({ breaks: this.breaks.breaks(), absences: this.records.absences() }));

  /**
   * `hidden`: keine Serie für diesen Zugang. Eine Zahl gibt es erst, wenn Angaben, Termine, Abwesenheiten und Pausen geladen sind
   * (sonst flackert sie, und ohne Pausen wäre sie zu niedrig).
   */
  protected readonly state = computed<'hidden' | 'loading' | 'error' | 'ready'>(() => {
    if (!this.allowed()) return 'hidden';
    if (this.reports.failed() || this.profile.error() || this.records.error() || this.breaks.load() === 'error') return 'error';
    return this.reports.loaded() && this.profile.playerId() !== null && !this.profile.loading() && this.records.ready() && this.breaks.load() === 'ready' ? 'ready' : 'loading';
  });

  /** Termine mit Angabe. Eine neue zählt erst, wenn sie bestätigt gespeichert ist. */
  private readonly answered = computed(() => [...this.reports.reports().keys()].filter((id) => !this.reports.checkIns.unconfirmed().has(id)));
  /** Check-in-Serie. */
  protected readonly checkIn = computed(() => (this.state() === 'ready' ? this.streakOf(this.answered()) : null));

  /** Name des Knopfs für Vorleseprogramme. */
  protected readonly name = computed(() => {
    const whose = this.parent() ? `Check-in-Serie von ${this.player().name}` : 'Deine Check-in-Serie';
    const streak = this.checkIn();
    if (!streak) return `${whose}: ${this.state() === 'error' ? 'gerade nicht verfügbar' : 'wird geladen'}`;
    return `${whose}: ${streak.current} in Folge${streak.pausedToday ? ', pausiert' : ''}`;
  });

  protected readonly open = signal(false);
  protected readonly rise = signal<Rise | null>(null);
  protected readonly said = signal('');
  /** Bis zu dieser Nummer erledigt. Was vor dem Öffnen der Seite gespeichert wurde, wird nie gefeiert. */
  private seen = this.reports.checkIns.started;
  private timers: ReturnType<typeof setTimeout>[] = [];

  /** Lern-Serie; nur, wenn der Trainer schon etwas bestätigt hat. */
  protected readonly lernen = computed(() => {
    if (!this.allowed() || this.learning.load() !== 'ready' || !this.records.ready() || this.breaks.load() !== 'ready') return null;
    const progress = this.learning.progressOf(this.player().id);
    const dates = Object.values(progress).flatMap((levels) => Object.values(levels));
    if (dates.length === 0) return null;
    const views = this.learning
      .paths()
      .map((path) => pathView(path, progress))
      .filter((view) => view.done > 0 || pathFitsPlayer(view.path, this.player(), this.team.label()));
    const nothingToDo = views.length > 0 && views.every((view) => view.done >= view.total);
    return learningStreak(dates, this.pauses(), todayIso(this.now()), nothingToDo);
  });

  constructor() {
    const timer = setInterval(() => this.now.set(new Date()), 60_000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      this.calm();
    });
    effect(() => {
      if (this.allowed()) untracked(() => this.learning.start());
    });
    effect(() => {
      const confirmed = this.reports.checkIns.confirmed();
      // Abgemeldet, anderes Team oder anderer Spieler: nichts vom vorigen stehen lassen.
      if (!confirmed) return untracked(() => this.calm());
      if (confirmed.seq <= this.seen) return;
      const state = this.state();
      const answered = this.answered();
      if (state === 'loading' || (state === 'ready' && !answered.includes(confirmed.eventId))) return; // kommt gleich
      this.seen = confirmed.seq;
      if (state === 'ready') untracked(() => this.celebrate(this.streakOf(answered).current - this.streakOf(answered.filter((id) => id !== confirmed.eventId)).current));
    });
  }

  ngOnInit(): void {
    this.breaks.start();
  }

  protected retry(): void {
    if (this.sync.failKind() === 'load') this.sync.clearError(false);
    if (this.reports.failed()) this.reports.retry();
    if (this.profile.error()) this.profile.retry();
    if (this.records.error()) this.records.retry();
    if (this.breaks.load() === 'error') this.breaks.retry();
  }

  private streakOf(answered: readonly string[]) {
    return checkInStreak(this.profile.items(), new Set(answered), this.pauses(), this.now());
  }

  private celebrate(gain: number): void {
    this.calm();
    if (gain <= 0) return;
    const box = this.flame()?.nativeElement.getBoundingClientRect();
    this.rise.set({ gain, motion: reducedMotion() ? 'still' : 'rise', away: !!box && box.bottom <= 0 });
    this.said.set(`Check-in gespeichert. ${this.name()}, plus ${gain}.`);
    this.timers = [setTimeout(() => this.rise.set(null), RISE_MS), setTimeout(() => this.said.set(''), SAID_MS)];
  }

  private calm(): void {
    this.timers.forEach(clearTimeout);
    this.rise.set(null);
    this.said.set('');
  }
}
