import { ChangeDetectionStrategy, Component, ElementRef, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ExtraSessionsService } from '../../core/analysis/extra-sessions.service';
import { canCreateLoadReport } from '../../core/analysis/load-report';
import { latestUnrecorded } from '../../core/analysis/load-status';
import { countedSessions, extraLoads, injuryRisk, playerLoadCurve } from '../../core/analysis/risk';
import { SessionService } from '../../core/auth/session.service';
import { healthLockedMessage, mayStoreHealth } from '../../core/player/consent';
import { type Player, consentRevokedMessage, isConsentRevoked } from '../../core/player/player';
import { sortPlayers } from '../../core/player/squad-list';
import { SquadService } from '../../core/player/squad.service';
import { gradedEvents, profileFigures } from '../../core/profile/profile';
import { ProfileService } from '../../core/profile/profile.service';
import { RatingScaleService } from '../../core/ratings/rating-scale.service';
import { effectiveStatus } from '../../core/records/availability';
import { GrowthReviewsService } from '../../core/records/growth-reviews.service';
import { MeasurementsService } from '../../core/records/measurements.service';
import { RecordsStateService } from '../../core/records/records-state.service';
import { SquadAbsencesService } from '../../core/records/squad-absences.service';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { formatDate, todayIso } from '../../core/shared/dates';
import { LayoutService } from '../../core/shell/layout.service';
import { ListFilters } from '../../core/shell/list-filters';
import { CurrentTeam } from '../../core/team/current-team.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Icon } from '../../ui/icon/icon';
import { PageHead } from '../../ui/page-head/page-head';
import { Segmented } from '../../ui/segmented/segmented';
import { Status } from '../../ui/status/status';
import { PlayerActions } from '../squad/player-actions';
import { BehaviorObservationsCard } from './behavior-observations-card';
import { CompetenceCard } from './competence-card';
import { ComplaintSignal } from './complaint-signal';
import { EventGradesCard } from './event-grades-card';
import { EventHistoryCard } from './event-history-card';
import { ExtraSessionsCard } from './extra-sessions-card';
import { GrowthLoadCard } from './growth-load-card';
import { LearningSummary } from './learning-summary';
import { LoadCurveCard } from './load-curve-card';
import { LoadExplanationCard } from './load-explanation';
import { ProfileAdmin } from './profile-admin';
import { PROFILE_TABS, PROFILE_VIEWS, type ProfileView } from './profile-areas';
import { ProfileExtras } from './profile-extras';
import { ProfileHero } from './profile-hero';
import { ProfileNavigation } from './profile-navigation';
import { ProfileOverview } from './profile-overview';
import { ProfilePerformance } from './profile-performance';
import { SelfAssessmentCard } from './self-assessment-card';
import { SelfReportHistory } from './self-report-history';
import { TacticDiagnosticsCard } from './tactic-diagnostics-card';
import { TeamLoadCard } from './team-load-card';
import { TrainingPointsCard } from './training-points-card';
import { type ViewRow, ViewRows } from './view-rows';

const EXTRAS_VIEWS: ReadonlySet<ProfileView> = new Set(['entwicklung', 'abwesenheiten', 'messwerte', 'wachstumstempo', 'reife', 'feldtests']);

/**
 * Spielerprofil des Trainers (SCRUM-326): dunkler Kopf, drei Reiter, Unteransichten. Die Ansicht steht in der Adresse
 * (`?bereich=`), bleibt beim Spielerwechsel und ist mit „‹“ und der Zurück-Geste zu verlassen (profile-areas.ts).
 */
@Component({
  selector: 'app-profile',
  imports: [
    BehaviorObservationsCard, Button, Card, CompetenceCard, ComplaintSignal, EventGradesCard, EventHistoryCard, ExtraSessionsCard, GrowthLoadCard, Icon,
    LearningSummary, LoadCurveCard, LoadExplanationCard, PageHead, PlayerActions, ProfileAdmin, ProfileExtras, ProfileHero, ProfileOverview, ProfilePerformance,
    RouterLink, Segmented, SelfAssessmentCard, SelfReportHistory, Status, TacticDiagnosticsCard, TeamLoadCard, TrainingPointsCard, ViewRows,
  ],
  templateUrl: './profile.html',
  providers: [ProfileNavigation],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:scroll)': 'follow()' },
})
export class Profile implements OnInit {
  protected readonly today = todayIso();
  private readonly router = inject(Router);
  private readonly nav = inject(ProfileNavigation);
  protected readonly squad = inject(SquadService);
  protected readonly profile = inject(ProfileService);
  protected readonly records = inject(RecordsStateService);
  private readonly selfReports = inject(SelfReportsService);
  /** Zusätzliche Einheiten außerhalb des Teams (SCRUM-274). */
  private readonly extraSessions = inject(ExtraSessionsService);
  private readonly measurements = inject(MeasurementsService);
  private readonly growthReviews = inject(GrowthReviewsService);
  private readonly session = inject(SessionService);
  private readonly team = inject(CurrentTeam);
  private readonly filters = inject(ListFilters);
  private readonly squadAbsences = inject(SquadAbsencesService);
  protected readonly trainerArea = this.team.trainerArea;
  protected readonly teamName = computed(() => [this.team.clubName(), this.team.label() || this.team.name()].filter(Boolean).join(' · '));
  /** Bewertungsskala des Teams (SCRUM-188): Schnitte und Verlauf in dieser Skala, jede Bewertung in ihrer eigenen. */
  protected readonly scale = inject(RatingScaleService).scale;
  protected readonly mobile = inject(LayoutService).isMobile;

  /** Einwilligung (SCRUM-245): Abschnitt nur für Trainer; Links mit #einwilligung springen dorthin. */
  protected readonly trainer = computed(() => this.session.role() === 'trainer');
  /** Fremder Verein ohne dokumentierte Einwilligung: Hinweis statt „+ Eintrag“/„+ Messung“. */
  protected readonly healthLocked = computed(() => {
    const player = this.player();
    return player && !mayStoreHealth(player, this.team.id()) ? healthLockedMessage(player.name) : '';
  });

  protected readonly routeId = this.nav.routeId;
  /** Reihenfolge wie in der Kaderliste, ohne deren Filter: So führen die Pfeile durch den ganzen Kader. */
  protected readonly players = computed(() => {
    const absences = this.squadAbsences.byPlayer();
    return sortPlayers(this.squad.players(), this.filters.squadSort(), (player) => effectiveStatus(player, absences.get(player.id) ?? [], this.today));
  });
  protected readonly player = computed<Player | null>(() => {
    const id = this.nav.playerId();
    return this.players().find((entry) => entry.id === id) ?? sortPlayers(this.squad.players(), 'number').at(0) ?? null;
  });

  protected readonly neighbours = computed(() => {
    const players = this.players();
    const index = players.findIndex((entry) => entry.id === this.player()?.id);
    return { previous: players[index - 1] ?? null, next: players[index + 1] ?? null };
  });
  protected readonly shortName = computed(() => {
    const player = this.player();
    return player ? `${player.number} · ${player.name}` : '';
  });

  protected readonly graded = computed(() => gradedEvents(this.profile.items(), this.today));
  protected readonly figures = computed(() => profileFigures(this.profile.items(), this.today));
  /** Termine für den Dialog „Beobachtung eintragen“ (SCRUM-266). */
  protected readonly events = computed(() => this.profile.items().map((item) => item.event));
  protected readonly ready = computed(() => this.squad.load() === 'ready' && !this.profile.loading());
  protected readonly failed = computed(() => this.squad.load() === 'error' || this.profile.error() !== '');
  protected readonly errorText = computed(() => this.profile.error() || this.squad.error());

  /** Anzeige-Status: eine heute laufende Abwesenheit überlagert den manuell gesetzten Status. */
  protected readonly status = computed(() => {
    const player = this.player();
    return player ? effectiveStatus(player, this.records.absences(), this.today) : 'Fit';
  });
  /**
   * Belastungsindikator; erst sinnvoll, wenn Bewertungen und Zusatzdaten geladen sind. Das Befinden (Erholung, Schmerzen;
   * SCRUM-272) fließt nur ein, wenn es für diesen Spieler lesbar und geladen ist – sonst nennt die Anzeige die Lücke.
   */
  protected readonly risk = computed(() => {
    const player = this.player();
    if (!player || !this.records.ready() || this.profile.loading()) return null;
    const wellness = this.selfReports.playerId() === player.id && this.selfReports.wellnessReadable() ? [...this.selfReports.wellness().values()] : null;
    return injuryRisk(player, this.profile.items(), this.records.absences(), this.measurements.measurements(), new Date(), wellness, this.extraSessions.sessionsFor(player.id));
  });

  /** Ziel von „Anwesenheit nachtragen“ in der Belastungsübersicht (SCRUM-512). */
  protected readonly openEventId = computed(() => latestUnrecorded(countedSessions(this.profile.items()), todayIso())?.event.id ?? null);

  /** Belastungskurve (SCRUM-176): Müdigkeit, Fitness und Form bis heute, mit zusätzlichen Einheiten (SCRUM-274). */
  protected readonly loadCurve = computed(() => {
    const player = this.player();
    if (this.profile.loading() || !player) return [];
    const extra = extraLoads(player, this.extraSessions.sessionsFor(player.id)).filter((item) => item.date <= this.today);
    return playerLoadCurve(this.profile.items(), this.today, extra);
  });

  /** Kurve ist nur deshalb leer, weil die Einheiten außerhalb des Teams noch laden (SCRUM-482). */
  protected readonly curvePending = computed(() => this.loadCurve().length === 0 && !this.extraSessions.readable() && !this.extraSessions.failed());

  /** Einheiten außerhalb des Teams für Belastungsprotokoll und Hinweis „Wachstum und Belastung“ (SCRUM-463); null = nicht geladen. */
  protected readonly extraSessionList = computed(() => {
    const player = this.player();
    return player ? this.extraSessions.sessionsFor(player.id) : null;
  });
  /** Belastungsprotokoll (SCRUM-139): erst wenn auch Abwesenheiten und Messwerte geladen sind. */
  protected readonly reportAllowed = computed(() => {
    const player = this.player();
    return !!player && this.records.ready() && canCreateLoadReport(this.session.role(), this.session.playerId(), player.id);
  });

  constructor() {
    // Das Profil folgt dem gewählten Spieler.
    effect(() => {
      const player = this.player();
      untracked(() => {
        if (player) {
          this.profile.start(player.id);
          this.records.start(player.id);
          this.selfReports.start(player.id);
          this.extraSessions.start(player.id);
          this.growthReviews.start(player.id);
        } else {
          this.profile.stop();
          this.records.stop();
          this.selfReports.stop();
          this.extraSessions.stop();
          this.growthReviews.stop();
        }
      });
    });
  }

  private readonly jump = effect(() => {
    if (this.ready() && this.player()) this.nav.jumpToFragment();
  });

  ngOnInit(): void {
    this.squad.start();
    // Nur nach Status sortiert hängt die Reihenfolge der Pfeile von den Abwesenheiten aller Spieler ab.
    if (this.filters.squadSort() === 'status') this.squadAbsences.start();
  }

  // ---------- Bereiche ----------
  protected readonly tabs = PROFILE_TABS;
  protected readonly views = PROFILE_VIEWS;
  protected readonly view = this.nav.view;
  protected readonly tab = this.nav.tab;
  protected readonly parent = this.nav.parent;
  protected readonly actions = viewChild(PlayerActions);
  private readonly head = viewChild<unknown, ElementRef<HTMLElement>>(PageHead, { read: ElementRef });
  private readonly hero = viewChild<unknown, ElementRef<HTMLElement>>('hero', { read: ElementRef });
  /** Der Name im großen Kopf ist weggescrollt: Er steht dann in der schmalen Leiste. */
  protected readonly heroGone = signal(false);

  /** Zusatzdaten nicht lesbar: Ansichten mit `tk-profile-extras` melden das selbst an ihrer Stelle. */
  protected readonly recordsError = computed(() => (EXTRAS_VIEWS.has(this.view()) ? null : this.records.error()));

  protected readonly developmentRows = computed(() =>
    this.open([
      { view: 'lernpfade' },
      { view: 'raster' },
      { view: 'taktik' },
      { view: 'beobachtungen' },
      { view: 'selbsteinschaetzung' },
      { view: 'punkte', note: 'Nur für Trainer sichtbar' },
    ]),
  );
  protected readonly loadRows = computed(() => {
    const absences = this.records.absences().length;
    const measured = this.measurements.measurements().at(-1)?.date;
    return this.open([
      { view: 'abwesenheiten', note: absences ? `${absences} ${absences === 1 ? 'Eintrag' : 'Einträge'}` : '' },
      { view: 'befinden' },
      { view: 'messwerte', note: measured ? `Zuletzt am ${formatDate(measured)}` : '' },
      { view: 'wachstumstempo' },
      { view: 'reife' },
      { view: 'feldtests' },
      { view: 'einheiten' },
      { view: 'kurve' },
      { view: 'wachstum' },
    ]);
  });
  private open(rows: ViewRow[]): ViewRow[] {
    return rows.filter((row) => this.nav.isOpen(row.view));
  }

  protected show(view: ProfileView, target = ''): void {
    this.nav.show(view, target);
  }

  protected goUp(view: ProfileView): void {
    this.nav.goUp(view);
  }

  protected choose(id: string): void {
    this.nav.choosePlayer(id);
  }

  protected follow(): void {
    const bottomOf = (host: ElementRef<HTMLElement> | undefined, selector: string) => host?.nativeElement.querySelector(selector)?.getBoundingClientRect().bottom ?? 0;
    // Am Handy verdeckt schon die Kopfzeile den Namen; am Computer gibt es sie nicht (Höhe 0).
    this.heroGone.set(!!this.hero() && bottomOf(this.hero(), '.hero-title') <= bottomOf(this.head(), '.head-bar'));
  }

  protected consentWarning(): string {
    const player = this.player();
    return player && isConsentRevoked(player) ? consentRevokedMessage(player.name) : '';
  }

  protected consent(): string {
    const player = this.player();
    if (!player) return '';
    if (player.consentStatus === 'granted') return player.consentDate ? `dokumentiert am ${formatDate(player.consentDate)}` : 'dokumentiert';
    return player.consentStatus === 'revoked' ? 'widerrufen' : 'noch offen';
  }

  /** Der Spieler wurde gelöscht: Sein Profil gibt es nicht mehr. */
  protected leave(): void {
    void this.router.navigateByUrl('/kader', { replaceUrl: true });
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLSelectElement).value;
  }

  protected retry(): void {
    if (this.squad.load() === 'error') {
      this.squad.stop();
      this.squad.start();
    }
    this.profile.retry();
    this.records.retry();
  }
}
