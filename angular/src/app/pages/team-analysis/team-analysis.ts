import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { birthQuarterCounts, positionCoverage, teamStats, teamTrend, thinPositions, trainingFocusCounts } from '../../core/analysis/analysis';
import { LayoutService } from '../../core/shell/layout.service';
import { todayIso } from '../../core/shared/dates';
import { numberLabel, plotChart } from '../../core/profile/profile';
import { scoreLabel } from '../../core/ratings/rating-scale';
import { RatingScaleService } from '../../core/ratings/rating-scale.service';
import { LOAD_STATUS_RANK, injuryRisk } from '../../core/analysis/risk';
import { loadExplanation, loadExplanationLine } from '../../core/analysis/load-explanation';
import { SessionService } from '../../core/auth/session.service';
import { SyncService } from '../../core/shell/sync.service';
import { duplicateEventsHint } from '../../core/analysis/counted-sessions';
import { CurrentTeam } from '../../core/team/current-team.service';
import { leaders, isPastOrToday } from '../../core/team/team';
import { TeamService } from '../../core/team/team.service';
import { TeamSettingsService } from '../../core/team-settings/team-settings.service';
import { teamGoalProgress } from '../../core/streaks/streak';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { InfoButton } from '../../ui/info-button/info-button';
import { NameList } from '../../ui/name-list/name-list';
import { SectionHead } from '../../ui/section-head/section-head';
import { ClubComparisonCard } from './club-comparison-card';
import { DevelopmentViewCard } from './development-view-card';

interface BarRow {
  readonly label: string;
  readonly value: number;
  /** Balkenbreite in Prozent des größten Werts. */
  readonly percent: number;
}

function bars(rows: readonly { label: string; value: number }[]): BarRow[] {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return rows.map((row) => ({ ...row, percent: Math.round((row.value / max) * 100) }));
}

/** Bilanz als „2 S · 1 U · 0 N“. */
export function formatRecord(record: { wins: number; draws: number; losses: number }): string {
  return `${record.wins} S · ${record.draws} U · ${record.losses} N`;
}

/** Torverhältnis als „3:1“. */
export function formatGoals(record: { goalsFor: number; goalsAgainst: number }): string {
  return `${record.goalsFor}:${record.goalsAgainst}`;
}

/** Teamanalyse: Teamform, Kennzahlen, Geburtsquartale, Positionsabdeckung und Trainingsfokus (nur Trainer). */
@Component({
  selector: 'app-team-analysis',
  imports: [RouterLink, Button, Card, EmptyState, InfoButton, NameList, SectionHead, ClubComparisonCard, DevelopmentViewCard],
  templateUrl: './team-analysis.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamAnalysis implements OnInit {
  protected readonly trainerArea = inject(CurrentTeam).trainerArea;
  protected readonly team = inject(TeamService);
  protected readonly sync = inject(SyncService);
  protected readonly mobile = inject(LayoutService).isMobile;
  private readonly session = inject(SessionService);
  protected readonly isTrainer = computed(() => this.session.role() === 'trainer');

  protected readonly stats = computed(() => teamStats(this.team.events(), this.team.ratingsByEvent(), todayIso()));
  protected readonly duplicateHint = computed(() => duplicateEventsHint(this.team.events()));
  private readonly focus = computed(() => trainingFocusCounts(this.team.events(), todayIso()));
  private readonly quarters = computed(() => birthQuarterCounts(this.team.data().map((entry) => entry.player)));
  private readonly coverage = computed(() => positionCoverage(this.team.data().map((entry) => entry.player)));
  protected readonly thin = computed(() => thinPositions(this.coverage()));
  protected readonly trend = computed(() => teamTrend(this.team.events(), this.team.ratingsByEvent(), todayIso()));

  /** Bewertungsskala des Teams (SCRUM-188). */
  protected readonly scale = inject(RatingScaleService).scale;
  /** Teamform in der Skala des Teams: bei Kompetenzstufen Raster und Beschriftung mit Stufen, Werte unverändert. */
  protected readonly teamForm = computed(() => {
    const chart = this.trend();
    if (this.scale() !== 'levels') return chart;
    const points = chart.points.map(({ grade, label, title, kind, date }) => ({
      grade,
      label,
      title: title.replace(/Ø Note [\d,]+$/, `Ø ${scoreLabel(grade, 'levels')}`),
      kind,
      date,
    }));
    return plotChart(points, 'levels');
  });

  // Ohne Daten steht „–“ oder eine Statuszeile statt einer 0, die wie ein Ergebnis aussieht (SCRUM-482).
  protected readonly hasPlayers = computed(() => this.team.data().length > 0);
  protected readonly recordKnown = computed(() => {
    const { wins, draws, losses } = this.stats().record;
    return wins + draws + losses > 0;
  });
  protected readonly focusKnown = computed(() => Object.values(this.focus()).some((count) => count > 0));
  protected readonly quartersKnown = computed(() => Object.values(this.quarters()).some((count) => count > 0));
  /** Mindestens eine Angabe, die in die Teilnahmequote zählt (wie in `teamStats`). */
  private readonly attendanceKnown = computed(() => {
    const today = todayIso();
    const ratings = this.team.ratingsByEvent();
    return this.team.events().some((event) => isPastOrToday(event, today) && [...(ratings.get(event.id)?.values() ?? [])].some(({ attendance }) => attendance !== 'excluded' && attendance !== 'open'));
  });

  protected readonly cards = computed(() => {
    const stats = this.stats();
    const { record } = stats;
    const focus = this.focus();
    const quarters = this.quarters();
    return [
      { label: 'Spiele', value: stats.gamesPlanned ? `${stats.games} gespielt · ${stats.gamesPlanned} geplant` : String(stats.games) },
      { label: 'Bilanz', value: this.recordKnown() ? formatRecord(record) : '–' },
      { label: 'Torverhältnis', value: this.recordKnown() ? formatGoals(record) : '–' },
      { label: 'Ø Teamnote', value: this.gradeLabel(stats.avgGrade) },
      { label: 'Teilnahmequote', value: this.attendanceKnown() ? `${stats.attendanceRate}%` : '–' },
      { label: 'Ø Anstrengung', value: stats.avgIntensity === null ? '-' : stats.avgIntensity.toFixed(1).replace('.', ',') },
      { label: 'Training BB/GGB', value: this.focusKnown() ? `${focus['Eigener Ballbesitz']}/${focus['Gegnerischer Ballbesitz']}` : '–' },
      { label: 'Training Umschalten', value: this.focusKnown() ? String(focus['Umschalten']) : '–' },
      { label: 'Geburten Q1/Q2', value: this.quartersKnown() ? `${quarters.Q1}/${quarters.Q2}` : '–' },
      { label: 'Geburten Q3/Q4', value: this.quartersKnown() ? `${quarters.Q3}/${quarters.Q4}` : '–' },
      { label: 'Positionslücken', value: this.thin().length ? String(this.thin().length) : '-' },
    ];
  });

  protected readonly topForm = computed(() => leaders(this.team.data(), 3, todayIso()));
  /** Belastung aller Spieler (SCRUM-269): Handlungsstufen und „Noch nicht beurteilbar“ getrennt. */
  private readonly loadAll = computed(() => {
    const now = new Date();
    return this.team.data().map(({ player, items, absences, measurements, extraSessions }) => ({
      player,
      risk: injuryRisk(player, items, absences, measurements, now, null, extraSessions ?? null),
    }));
  });
  protected readonly loadWatch = computed(() =>
    this.loadAll()
      .filter((entry) => entry.risk.status === 'review' || entry.risk.status === 'watch')
      .sort((a, b) => LOAD_STATUS_RANK[b.risk.status] - LOAD_STATUS_RANK[a.risk.status] || b.risk.load - a.risk.load)
      .slice(0, 3)
      // Gleicher Wortlaut wie im Profil (SCRUM-276): wichtigste Gründe und empfohlene nächste Prüfung.
      .map((entry) => ({ ...entry, line: loadExplanationLine(loadExplanation(entry.risk)) })),
  );
  /** Spieler ohne genügend Angaben: keine Entwarnung, sondern „Angaben ergänzen“. */
  protected readonly loadUnknown = computed(() => this.loadAll().filter((entry) => entry.risk.status === 'insufficient').map((entry) => entry.player.name));
  /** Spieler mit genügend Angaben oder einem Hinweis. */
  protected readonly loadAssessed = computed(() => this.loadAll().length - this.loadUnknown().length);

  /** Teamziel „Check-ins im Monat“ (SCRUM-194): nur die Summe der Mannschaft, nie nach Spielern. */
  protected readonly teamSettings = inject(TeamSettingsService);
  protected readonly goal = computed(() => {
    const month = todayIso().slice(0, 7);
    const progress = teamGoalProgress(this.team.checkInDates(), month, this.teamSettings.checkInGoal());
    const [year, number] = month.split('-').map(Number);
    const name = new Intl.DateTimeFormat('de-DE', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, number - 1, 15)));
    return { ...progress, monthName: name };
  });

  protected readonly goalMissingText = computed(() => {
    if (this.teamSettings.load() === 'error') return 'Die Einstellung konnte nicht geladen werden';
    const { count, monthName } = this.goal();
    return `kein Ziel für ${monthName}${count > 0 ? `, bisher ${count} ${count === 1 ? 'Check-in' : 'Check-ins'}` : ''}`;
  });

  protected readonly focusRows = computed(() => bars(Object.entries(this.focus()).map(([label, value]) => ({ label, value }))));
  protected readonly quarterRows = computed(() => bars(Object.entries(this.quarters()).map(([label, value]) => ({ label, value }))));
  protected readonly positionRows = computed(() => bars(this.coverage().slice(0, 10).map(([label, value]) => ({ label, value }))));
  protected readonly recordText = computed(() => formatRecord(this.stats().record));
  protected readonly goalsText = computed(() => formatGoals(this.stats().record));

  protected numberLabel = numberLabel;
  protected gradeLabel = (value: number | null): string => scoreLabel(value, this.scale());

  ngOnInit(): void {
    if (this.isTrainer()) {
      this.team.start();
      this.teamSettings.start();
    }
  }
}
