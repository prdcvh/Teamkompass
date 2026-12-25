import { ChangeDetectionStrategy, Component, ElementRef, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CurrentTeam } from '../../core/team/current-team.service';
import { formatDate } from '../../core/events/event';
import { LayoutService } from '../../core/shell/layout.service';
import { ageFromBirthdate, todayIso } from '../../core/shared/dates';
import { type Player, isConsentRevoked, positionText } from '../../core/player/player';
import { canCreateLoadReport } from '../../core/analysis/load-report';
import {
  type EventRating,
  type GradedEvent,
  availability,
  countsForStats,
  displayScaleFor,
  gradeToPercent,
  gradedEvents,
  noteWord,
  numberLabel,
  profileFigures,
  skillAverages,
} from '../../core/profile/profile';
import { GradeTrendCard } from '../profile/grade-trend-card';
import { ProfileService } from '../../core/profile/profile.service';
import { ATTENDANCE_LABELS, LEGACY_GRADE_HINT, type Rating, calculatedGrade, isLegacyGrade, ratingScaleOf } from '../../core/ratings/rating';
import { releaseCutoffText, releaseStatusText } from '../../core/ratings/grade-release';
import { type RatingScale, scoreLabel, scoreWithWord } from '../../core/ratings/rating-scale';
import { RatingScaleService } from '../../core/ratings/rating-scale.service';
import { effectiveStatus } from '../../core/records/availability';
import { RecordsStateService } from '../../core/records/records-state.service';
import { ScoutViewService } from '../../core/scout/scout-view.service';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { ExtraSessionsService } from '../../core/analysis/extra-sessions.service';
import { ExtraSessionsCard } from '../profile/extra-sessions-card';
import { SessionService } from '../../core/auth/session.service';
import { SquadService } from '../../core/player/squad.service';
import { BreakNotice } from '../../ui/break-notice/break-notice';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { InfoButton } from '../../ui/info-button/info-button';
import { InstallHint } from '../../ui/install-hint/install-hint';
import { Status } from '../../ui/status/status';
import { HomeRanking } from '../home/home-ranking/home-ranking';
import { LoadReportAction } from '../profile/load-report-action';
import { ProfileExtras } from '../profile/profile-extras';
import { ConnectEmail } from './connect-email';
import { RsvpPanel } from './rsvp-panel';
import { SelfReportPanel } from './self-report-panel';
import { SelfAssessmentPanel } from './self-assessment-panel';
import { SelfReportHistory } from '../profile/self-report-history';
import { LearningSummary } from '../profile/learning-summary';
import { LearningPanel } from './learning-panel';
import { PuzzlePanel } from './puzzle-panel';
import { AlertsPanel } from '../../ui/alerts-panel/alerts-panel';
import { StreakPanel } from './streak-panel';
import { PageHead } from '../../ui/page-head/page-head';
import { PlayerInitials } from '../../ui/player-initials/player-initials';

/**
 * Bereiche der Spieleransicht für Spieler und Eltern (SCRUM-403), in dieser Reihenfolge nach der Spielerkarte:
 * was jede Woche gebraucht wird zuerst, Selteneres zuletzt und eingeklappt.
 */
export const MEMBER_GROUPS = [
  { id: 'bereich-woche', label: 'Diese Woche' },
  { id: 'bereich-entwicklung', label: 'Entwicklung' },
  { id: 'bereich-mitmachen', label: 'Mitmachen' },
  { id: 'bereich-rueckblick', label: 'Rückblick' },
] as const;

/** So viele der neuesten vergangenen Termine zeigt die Spieleransicht nach dem Aufklappen (SCRUM-402). */
const PAST_PREVIEW = 5;

/**
 * Die eine Ansicht für Spieler, Eltern, Medizin und Scouts (Figma 01c/01d). Sie zeigt nur, was die Firestore-Regeln
 * der Rolle erlauben:
 * - Spieler: das eigene Profil, die eigenen Werte (Einsatzzeit, Tore, Vorlagen, Anwesenheit), Noten nur nach
 *   „Bewertung veröffentlichen“ durch den Trainer (SCRUM-115), nie Kommentare oder interne Notizen, und den eigenen
 *   Förderplan samt Selbstreflexion.
 * - Eltern: dasselbe, nur lesend.
 * - Medizin (`physio`): Spielerliste, Status sowie Abwesenheiten/Verletzungen und Messwerte – keine Noten, keine
 *   Förderpläne.
 * - Scout (SCRUM-170): Kompetenzprofil, Notenverlauf und Statistik aller freigegebenen Spieler, ausschließlich aus der
 *   bereinigten Scout-Sicht – keine Gesundheitsdaten (Status, Verletzungen, Abwesenheitsgründe, Messwerte), keine
 *   Rückmeldungen oder Notizen.
 * Es gibt keine Navigation zu Trainer-Bereichen; die Trainer-Routen sperrt `trainerGuard`.
 * Spieler-Zugänge ohne E-Mail können sich hier nachträglich mit E-Mail und Passwort verbinden (SCRUM-114).
 * Spieler und Eltern sagen hier für die nächsten Termine zu oder ab (SCRUM-205).
 * Aufbau für Spieler und Eltern (SCRUM-403): Spielerkarte, dann „Diese Woche“, „(Meine) Entwicklung“, „Mitmachen“ und
 * „Rückblick“ (vergangene Termine, eigene Angaben, Abwesenheiten/Messwerte – eingeklappt). Medizin und Scout behalten
 * ihre schlanke Ansicht ohne diese Bereiche.
 */
@Component({
  selector: 'app-member-view',
  imports: [PlayerInitials, RouterLink, Button, Card, InstallHint, Status, ProfileExtras, BreakNotice, LoadReportAction, HomeRanking, ConnectEmail, RsvpPanel, SelfReportPanel, SelfReportHistory, LearningPanel, LearningSummary, AlertsPanel, StreakPanel, PuzzlePanel, GradeTrendCard, ExtraSessionsCard, SelfAssessmentPanel, PageHead, InfoButton],
  templateUrl: './member-view.html',
  // SCRUM-403: profile-stats.css fehlte – Kennzahlen, Balken und Terminliste waren in der Spieleransicht ungestaltet.
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberView implements OnInit {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly session = inject(SessionService);
  protected readonly squad = inject(SquadService);
  protected readonly profile = inject(ProfileService);
  protected readonly records = inject(RecordsStateService);
  private readonly selfReports = inject(SelfReportsService);
  /** Zusätzliche Einheiten außerhalb des Teams (SCRUM-274): nur Spieler und Eltern, nur die eigenen. */
  private readonly extraSessions = inject(ExtraSessionsService);
  protected readonly scoutView = inject(ScoutViewService);
  protected readonly mobile = inject(LayoutService).isMobile;

  protected readonly team = inject(CurrentTeam);
  protected readonly club = computed(() => [this.team.clubName(), this.team.label()].filter(Boolean).join(' '));
  protected readonly today = todayIso();

  protected readonly role = this.session.role;
  /** Medizin-Zugang: Gesundheitsdaten, keine Noten. */
  protected readonly physio = computed(() => this.role() === 'physio');
  /** Scout-Zugang: Noten und Statistik, keine Gesundheitsdaten. */
  protected readonly scout = computed(() => this.role() === 'scout');
  /** Medizin und Scout wählen unter allen Spielern; Spieler und Eltern sehen nur das verknüpfte Profil. */
  protected readonly picks = computed(() => this.physio() || this.scout());
  /** Spieler und Eltern (nicht Medizin, nicht Scout): bekommen die Bereiche „Diese Woche“ bis „Rückblick“ (SCRUM-403). */
  protected readonly member = computed(() => !this.picks());
  /** Bereiche der Spieleransicht in Seitenreihenfolge, für die Sprungleiste (SCRUM-403). */
  protected readonly groups = MEMBER_GROUPS;
  protected readonly developmentTitle = computed(() => (this.role() === 'parent' ? 'Entwicklung' : 'Meine Entwicklung'));
  /** Spieler und Eltern sind an ein Profil gebunden; ohne Verknüpfung gibt es nichts zu zeigen. */
  protected readonly unlinked = computed(() => !this.picks() && !this.session.playerId());

  private readonly chosen = signal('');
  protected readonly players = computed<readonly Player[]>(() =>
    this.scout() ? this.scoutView.players() : [...this.squad.players()].sort((a, b) => a.number - b.number),
  );
  protected readonly player = computed<Player | null>(() => {
    if (this.unlinked()) return null;
    const list = this.players();
    // Spieler und Eltern: ausschließlich das verknüpfte Profil, nie eine Auswahl.
    if (!this.picks()) return list.find((entry) => entry.id === this.session.playerId()) ?? null;
    return list.find((entry) => entry.id === this.chosen()) ?? list.at(0) ?? null;
  });

  protected readonly title = computed(() => {
    const role = this.role();
    if (role === 'scout') return 'Scout-Ansicht';
    if (role === 'physio') return 'Medizin-Ansicht';
    if (role === 'parent') return this.player() ? `Profil von ${this.player()!.name}` : 'Profil';
    return 'Mein Profil';
  });
  protected readonly intro = computed(() => {
    const role = this.role();
    if (role === 'scout') return 'Nur ansehen: Kompetenzprofil, Notenverlauf und Statistik.';
    if (role === 'physio') return 'Nur ansehen: Status, Abwesenheiten, Verletzungen und Messwerte.';
    if (role === 'parent') return 'Profil, Einsätze, freigegebene Bewertungen und Förderplan.';
    return 'Deine Einsätze, deine freigegebenen Bewertungen, dein Förderplan und deine Entwicklung.';
  });

  protected readonly historyHeading = computed(() => (this.physio() ? 'Anstrengung und Befinden' : this.role() === 'parent' ? 'Angaben nach den Terminen' : 'Deine Angaben nach den Terminen'));

  /** Alle Termine mit Bewertung des gewählten Spielers (Scout: aus der Scout-Sicht). */
  private readonly items = computed<readonly EventRating[]>(() => {
    if (!this.scout()) return this.profile.items();
    const player = this.player();
    return player ? (this.scoutView.view().items.get(player.id) ?? []) : [];
  });
  private readonly teamScale = inject(RatingScaleService).scale;
  /**
   * Anzeige-Skala (SCRUM-188). Spieler und Eltern dürfen die Teameinstellungen nicht lesen: Es gilt die Skala ihrer
   * jüngsten Bewertung. Die Scout-Sicht trägt keine Skala je Bewertung, dort gilt der Standard der Altersklasse.
   */
  protected readonly scale = computed<RatingScale>(() => (this.scout() ? this.teamScale() : displayScaleFor(this.items(), this.teamScale(), this.today)));
  protected readonly graded = computed(() => gradedEvents(this.items(), this.today));
  /**
   * Noten anzeigen? Scout: immer (bereinigte Scout-Sicht). Spieler und Eltern nur, solange eine Freigabe gilt
   * (SCRUM-115) – sonst sehen sie nur ihre Werte.
   */
  protected readonly gradesShown = computed(() => this.scout() || this.profile.gradesReleased());
  /** Statuszeile zur Freigabe und der Hintergrund dazu hinter dem Info-Knopf (SCRUM-557). */
  protected readonly releaseLabel = computed(() => releaseStatusText(this.profile.releaseStatus(), this.profile.release()));
  protected readonly releaseHelp = computed(() => {
    const help =
      this.role() === 'parent'
        ? 'Der Trainer gibt die Bewertungen frei. Einsätze, Tore, Vorlagen und Anwesenheit sind auch ohne Freigabe sichtbar.'
        : 'Dein Trainer gibt deine Bewertungen frei. Einsätze, Tore, Vorlagen und Anwesenheit kannst du auch ohne Freigabe sehen.';
    const status = this.profile.releaseStatus();
    const release = this.profile.release();
    if (status === 'error') return `${help} Lade die Seite neu, um die Freigabe noch einmal zu prüfen.`;
    if (status === 'active' && release) return `${help} Die aktuelle Freigabe umfasst alles, was bis zum ${releaseCutoffText(release)} bewertet wurde.`;
    return help;
  });
  /**
   * Termine mit Werten für Spieler und Eltern (neueste zuerst): alle vergangenen Termine, bei denen die Anwesenheit
   * gesetzt ist – mit Minuten, Toren, Vorlagen und, falls veröffentlicht, der Note.
   */
  protected readonly valueHistory = computed(() =>
    this.items()
      .filter(({ event, rating }) => countsForStats(event, rating, this.today))
      .map(({ event, rating }) => ({ event, rating: rating!, grade: calculatedGrade(rating!) })),
  );
  /** Vergangene Termine für Spieler/Eltern: standardmäßig eingeklappt, aufgeklappt zuerst die 5 neuesten (SCRUM-402). */
  protected readonly pastOpen = signal(false);
  protected readonly showAllPast = signal(false);
  protected readonly visibleValueHistory = computed(() => (this.showAllPast() ? this.valueHistory() : this.valueHistory().slice(0, PAST_PREVIEW)));
  protected readonly hiddenOlder = computed(() => this.valueHistory().length - this.visibleValueHistory().length);
  protected togglePast(): void {
    this.pastOpen.update((open) => !open);
    this.showAllPast.set(false);
  }
  protected readonly attendanceLabels = ATTENDANCE_LABELS;
  protected readonly history = computed(() => [...this.graded()].reverse());
  protected readonly figures = computed(() => profileFigures(this.items(), this.today));
  protected readonly skills = computed(() => skillAverages(this.graded()));
  protected readonly attendance = computed(() => availability(this.items(), this.today));
  protected readonly cards = computed(() => {
    const f = this.figures();
    const cards = [
      { label: this.scale() === 'levels' ? 'Stufe im Schnitt' : 'Notenschnitt', value: this.gradeLabel(f.average) },
      { label: 'Bewertete Events', value: String(f.ratedEvents) },
      { label: 'Teilnahmen', value: String(f.attendances) },
      { label: 'Tore + Vorlagen', value: `${f.games.goals} + ${f.games.assists}` },
    ];
    if (!this.scout()) {
      // Spieler/Eltern (SCRUM-115): Einsatzzeit gehört zu den Werten, die immer sichtbar sind.
      return [
        ...(this.gradesShown() ? cards : cards.slice(2)),
        { label: 'Einsatzminuten', value: String(f.games.minutes) },
        { label: 'Einsatzquote', value: `${f.games.appearanceRate}%` },
      ];
    }
    return [
      ...cards,
      { label: 'Spiel-Schnitt', value: this.gradeLabel(f.gameAverage) },
      { label: 'Training-Schnitt', value: this.gradeLabel(f.trainingAverage) },
      { label: 'Einsatzquote', value: `${f.games.appearanceRate}%` },
      { label: 'Min./Spiel', value: f.games.minutesPerGame ? String(f.games.minutesPerGame) : '–' },
      { label: 'Scorer/Spiel', value: numberLabel(f.games.scorersPerGame) },
    ];
  });

  protected readonly status = computed(() => {
    const player = this.player();
    return player ? effectiveStatus(player, this.records.absences(), this.today) : 'Fit';
  });
  protected readonly loaded = computed(() => (this.scout() ? this.scoutView.load() === 'ready' : this.squad.load() === 'ready'));
  protected readonly ready = computed(() => this.loaded() && (this.picks() || !this.profile.loading()));
  /** Eigene Einheiten außerhalb des Teams für das Belastungsprotokoll (SCRUM-463); null = nicht geladen. */
  protected readonly extraSessionList = computed(() => {
    const player = this.player();
    return player ? this.extraSessions.sessionsFor(player.id) : null;
  });
  /** Belastungsprotokoll (SCRUM-139): nur der Spieler selbst, erst wenn Abwesenheiten und Messwerte geladen sind. */
  protected readonly reportAllowed = computed(() => {
    const player = this.player();
    return !!player && !player.healthHidden && this.records.ready() && canCreateLoadReport(this.role(), this.session.playerId(), player.id);
  });
  protected readonly failed = computed(() =>
    this.scout() ? this.scoutView.load() === 'error' : this.squad.load() === 'error' || (!this.physio() && this.profile.error() !== ''),
  );
  protected readonly errorText = computed(() => (this.scout() ? this.scoutView.error() : this.squad.error() || this.profile.error()));

  constructor() {
    // Daten laden, sobald das eigene (bzw. gewählte) Profil feststeht.
    effect(() => {
      const player = this.player();
      untracked(() => {
        // Scouts lesen nur die Scout-Sicht: keine Bewertungen, Abwesenheiten, Messwerte oder Pläne abonnieren.
        if (!player || this.scout()) {
          this.profile.stop();
          this.records.stop();
          this.selfReports.stop();
          this.extraSessions.stop();
          return;
        }
        // Medizin darf keine Bewertungen lesen (Regeln: events/*/ratings) – dort wird nichts abonniert.
        if (this.physio()) this.profile.stop();
        else this.profile.start(player.id);
        // Widerrufene Einwilligung (SCRUM-245): keine Abwesenheiten und Messwerte abonnieren (die Regeln sperren sie).
        this.records.start(player.id, { healthHidden: !!player.healthHidden });
        // Anstrengung und Befinden (SCRUM-138): Spieler/Eltern die eigenen, Medizin die des gewählten Spielers.
        this.selfReports.start(player.id);
        // Einheiten außerhalb des Teams (SCRUM-274): Medizin liest sie nicht; nach Widerruf sperren die Regeln sie.
        if (this.physio() || player.healthHidden || isConsentRevoked(player)) this.extraSessions.stop();
        else this.extraSessions.start(player.id);
      });
    });
  }

  ngOnInit(): void {
    if (this.scout()) this.scoutView.start();
    else if (!this.unlinked()) this.squad.start();
  }

  protected formatDate = formatDate;
  protected positionText = positionText;
  protected readonly noteWord = noteWord;
  protected gradeLabel = (value: number | null): string => scoreWithWord(value, this.scale());

  /** Eine Bewertung in der Skala, mit der sie vergeben wurde (Scout-Sicht: Skala der Ansicht). */
  protected entryScale(entry: GradedEvent): RatingScale {
    return this.scout() ? this.scale() : ratingScaleOf(entry.rating, this.scale());
  }

  protected readonly isLegacyGrade = isLegacyGrade;
  protected readonly legacyGradeHint = LEGACY_GRADE_HINT;

  protected entryLabel(entry: GradedEvent): string {
    return scoreLabel(entry.grade, this.entryScale(entry));
  }
  protected gradeToPercent = gradeToPercent;

  /** Note eines Termins in der Skala, mit der sie vergeben wurde (Spieleransicht). */
  protected scoreLabelFor(rating: Rating, grade: number): string {
    return scoreLabel(grade, this.ratingScale(rating));
  }

  protected ratingScale(rating: Rating): RatingScale {
    return ratingScaleOf(rating, this.scale());
  }

  protected age(birthdate: string): string {
    const age = ageFromBirthdate(birthdate);
    return age === null ? '–' : String(age);
  }

  protected injury(): string {
    const player = this.player();
    return this.status() === 'Verletzt' && player?.injuryUntil ? ` (ca. bis ${formatDate(player.injuryUntil)})` : '';
  }

  /** Sprungleiste (SCRUM-403): zum Bereich scrollen und den Fokus auf dessen Überschrift setzen. */
  protected jump(id: string): void {
    const target = this.host.nativeElement.querySelector<HTMLElement>(`#${id}`);
    if (!target) return;
    target.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    const heading = target.querySelector<HTMLElement>('.group-title');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }

  protected choose(event: Event): void {
    this.chosen.set((event.target as HTMLSelectElement).value);
  }

  protected retry(): void {
    if (this.scout()) {
      this.scoutView.retry();
      return;
    }
    if (this.squad.load() === 'error') {
      this.squad.stop();
      this.squad.start();
    }
    this.profile.retry();
    this.records.retry();
  }
}
