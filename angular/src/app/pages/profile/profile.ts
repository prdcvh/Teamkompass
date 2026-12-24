import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map, of } from 'rxjs';
import { formatDate } from '../../core/events/event';
import { LayoutService } from '../../core/shell/layout.service';
import { ageFromBirthdate, todayIso } from '../../core/shared/dates';
import { type Player, consentRevokedMessage, isConsentRevoked, positionText } from '../../core/player/player';
import {
  type GradedEvent,
  availability,
  gradeToPercent,
  gradedEvents,
  gradedHistory,
  noteWord,
  numberLabel,
  profileFigures,
  skillAverages,
} from '../../core/profile/profile';
import { lastStepLabel } from '../../core/profile/development';
import { pointsHistory, totalPoints } from '../../core/points/points';
import { ProfileService } from '../../core/profile/profile.service';
import { effectiveStatus } from '../../core/records/availability';
import { MeasurementsService } from '../../core/records/measurements.service';
import { RecordsStateService } from '../../core/records/records-state.service';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { ComplaintSignal } from './complaint-signal';
import { LoadExplanationCard } from './load-explanation';
import { duplicateItemsHint } from '../../core/analysis/counted-sessions';
import { latestUnrecorded } from '../../core/analysis/load-status';
import { countedSessions, extraLoads, injuryRisk, playerLoadCurve } from '../../core/analysis/risk';
import { ExtraSessionsService } from '../../core/analysis/extra-sessions.service';
import { ExtraSessionsCard } from './extra-sessions-card';
import { canCreateLoadReport } from '../../core/analysis/load-report';
import { SessionService } from '../../core/auth/session.service';
import { LEGACY_GRADE_HINT, isLegacyGrade, ratingScaleOf } from '../../core/ratings/rating';
import { scoreLabel, scoreWithWord } from '../../core/ratings/rating-scale';
import { RatingScaleService } from '../../core/ratings/rating-scale.service';
import { SquadService } from '../../core/player/squad.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { InfoButton } from '../../ui/info-button/info-button';
import { SectionHead } from '../../ui/section-head/section-head';
import { Status } from '../../ui/status/status';
import { GrowthLoadCard } from './growth-load-card';
import { GrowthReviewsService } from '../../core/records/growth-reviews.service';
import { LoadCurveCard } from './load-curve-card';
import { LoadReportAction } from './load-report-action';
import { ProfileExtras } from './profile-extras';
import { SelfReportHistory } from './self-report-history';
import { LearningSummary } from './learning-summary';
import { CohortCard } from './cohort-card';
import { ConsentPanel } from './consent-panel';
import { GradeReleasePanel } from './grade-release-panel';
import { GradeTrendCard } from './grade-trend-card';
import { BehaviorObservationsCard } from './behavior-observations-card';
import { SelfAssessmentCard } from './self-assessment-card';
import { TacticDiagnosticsCard } from './tactic-diagnostics-card';
import { CompetenceCard } from './competence-card';
import { LEGACY_MODEL_LABEL } from '../../core/competence/competence-catalog';
import { CurrentTeam } from '../../core/team/current-team.service';
import { healthLockedMessage, mayStoreHealth } from '../../core/player/consent';
import { PlayerActions } from '../squad/player-actions';
import { PageHead } from '../../ui/page-head/page-head';
import { PlayerInitials } from '../../ui/player-initials/player-initials';

/** Spielerprofil (Figma: Profil Desktop/Handy): Kopfbereich, Notenverlauf, Kompetenzprofil, Verfügbarkeit, Statistik, Eventhistorie. */
@Component({
  selector: 'app-profile',
  imports: [PlayerInitials, Button, Card, InfoButton, Status, ProfileExtras, LoadReportAction, LoadCurveCard, GrowthLoadCard, ConsentPanel, GradeReleasePanel, SelfReportHistory, LearningSummary, CohortCard, GradeTrendCard, CompetenceCard, TacticDiagnosticsCard, BehaviorObservationsCard, ComplaintSignal, LoadExplanationCard, ExtraSessionsCard, SelfAssessmentCard, SectionHead, PageHead, PlayerActions],
  templateUrl: './profile.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Profile implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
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
  protected readonly trainerArea = this.team.trainerArea;
  /** Bewertungsskala des Teams (SCRUM-188): Schnitte und Verlauf in dieser Skala, jede Bewertung in ihrer eigenen. */
  protected readonly scale = inject(RatingScaleService).scale;
  protected readonly mobile = inject(LayoutService).isMobile;

  /** Einwilligung (SCRUM-245): Abschnitt nur für Trainer; Links mit #einwilligung springen dorthin. */
  protected readonly trainer = computed(() => this.session.role() === 'trainer');
  private readonly fragment = toSignal(this.route.fragment ?? of(null), { initialValue: null });
  private scrolledToConsent = false;
  /** Fremder Verein ohne dokumentierte Einwilligung: Hinweis statt „+ Eintrag“/„+ Messung“. */
  protected readonly healthLocked = computed(() => {
    const player = this.player();
    return player && !mayStoreHealth(player, this.team.id()) ? healthLockedMessage(player.name) : '';
  });

  protected readonly routeId = toSignal(this.route.paramMap.pipe(map((params) => params.get('id') ?? '')), { initialValue: '' });
  /** Gewählter Spieler: aus der Adresse, sonst der erste im Kader (nach Rückennummer). */
  private readonly chosen = signal('');

  protected readonly players = computed(() => [...this.squad.players()].sort((a, b) => a.number - b.number));
  protected readonly player = computed<Player | null>(() => {
    const id = this.chosen() || this.routeId();
    return this.players().find((entry) => entry.id === id) ?? this.players().at(0) ?? null;
  });

  protected readonly today = todayIso();
  protected readonly graded = computed(() => gradedEvents(this.profile.items(), this.today));
  protected readonly history = computed(() => gradedHistory(this.profile.items(), this.today).reverse());
  protected readonly figures = computed(() => profileFigures(this.profile.items(), this.today));
  /** Doppelt eingetragene Termine zählen in der Statistik einmal (SCRUM-497); nur der Trainer kann sie bereinigen. */
  protected readonly duplicateHint = computed(() => (this.trainer() ? duplicateItemsHint(this.profile.items(), this.today) : ''));
  protected readonly skills = computed(() => skillAverages(this.graded()));
  /** Termine für den Dialog „Beobachtung eintragen“ (SCRUM-266). */
  protected readonly events = computed(() => this.profile.items().map((item) => item.event));
  protected readonly legacyLabel = LEGACY_MODEL_LABEL;
  protected readonly attendance = computed(() => availability(this.profile.items(), this.today));
  /** Mindestens ein gewerteter Termin mit Anwesenheitsangabe; sonst stünde dort „0/1“, obwohl nichts erfasst ist (SCRUM-482). */
  protected readonly attendanceRecorded = computed(() => this.attendance().some((row) => row.percent > 0));
  protected readonly statsRecorded = computed(() => this.attendanceRecorded() || this.figures().ratedEvents > 0);
  /** Trainingspunkte (SCRUM-104) sieht nur der Trainer. Verlauf neueste zuerst, wie die Eventhistorie. */
  protected readonly pointsVisible = computed(() => this.session.role() === 'trainer');
  private readonly pointsAll = computed(() => pointsHistory(this.profile.pointItems()));
  protected readonly pointsTotal = computed(() => totalPoints(this.profile.pointItems()));
  protected readonly pointsRows = computed(() => [...this.pointsAll()].reverse());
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

  protected readonly cards = computed(() => {
    const f = this.figures();
    const g = f.games;
    return [
      { label: this.scale() === 'levels' ? 'Stufe im Schnitt' : 'Notenschnitt', value: this.gradeLabel(f.average) },
      { label: 'Spiel-Schnitt', value: this.gradeLabel(f.gameAverage) },
      { label: 'Training-Schnitt', value: this.gradeLabel(f.trainingAverage) },
      { label: 'Bewertete Events', value: String(f.ratedEvents) },
      { label: 'Teilnahmen', value: String(f.attendances) },
      { label: 'Letzte Änderung', value: lastStepLabel(f.lastStep, this.scale()) },
      { label: 'Ø Anstrengung zuletzt', value: numberLabel(f.recentIntensity) },
      { label: 'Entwicklung Saison', value: f.development.label },
      { label: 'Bestes Event', value: f.best ? `${this.gradeLabel(f.best.grade)} · ${f.best.event.type}` : '–' },
      { label: 'Einsatzquote', value: g.games ? `${g.appearanceRate}%` : '–' },
      { label: 'Scorer/Spiel', value: numberLabel(g.scorersPerGame) },
      { label: 'Tore + Vorlagen', value: g.games ? `${g.goals} + ${g.assists}` : '–' },
      { label: 'Min./Spiel', value: g.minutesPerGame ? String(g.minutesPerGame) : '–' },
      { label: 'Min./Scorerpunkt', value: g.minutesPerScorer === null ? '–' : String(g.minutesPerScorer) },
    ];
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

  ngOnInit(): void {
    this.squad.start();
  }

  /** Einmal zum Abschnitt „Einwilligung“ springen, wenn die Adresse #einwilligung trägt und das Profil steht. */
  private readonly consentJump = effect(() => {
    if (this.fragment() !== 'einwilligung' || !this.ready() || !this.trainer() || this.scrolledToConsent) return;
    this.scrolledToConsent = true;
    setTimeout(() => {
      const target = document.getElementById('einwilligung');
      target?.scrollIntoView?.({ block: 'start' });
      target?.focus?.({ preventScroll: true });
    });
  });

  protected formatDate = formatDate;
  protected positionText = positionText;
  protected readonly noteWord = noteWord;
  /** Schnitt (Gesamt, Kompetenzprofil) in der Skala des Teams. */
  protected gradeLabel = (value: number | null): string => scoreWithWord(value, this.scale());

  /** Eine einzelne Bewertung in der Skala, mit der sie vergeben wurde (alte Schulnoten bleiben Schulnoten). */
  protected entryScale(entry: GradedEvent) {
    return ratingScaleOf(entry.rating, this.scale());
  }

  protected readonly isLegacyGrade = isLegacyGrade;
  protected readonly legacyGradeHint = LEGACY_GRADE_HINT;

  protected entryLabel(entry: GradedEvent): string {
    return scoreLabel(entry.grade, this.entryScale(entry));
  }
  protected gradeToPercent = gradeToPercent;

  protected age(birthdate: string): string {
    const age = ageFromBirthdate(birthdate);
    return age === null ? '–' : String(age);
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

  protected injury(): string {
    const player = this.player();
    return this.status() === 'Verletzt' && player?.injuryUntil ? ` (ca. bis ${formatDate(player.injuryUntil)})` : '';
  }

  protected choose(id: string): void {
    this.chosen.set(id);
    void this.router.navigate(['/profile', id], { replaceUrl: true });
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
