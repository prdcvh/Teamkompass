import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertsService } from '../../core/alerts/alerts.service';
import { countedEvents } from '../../core/analysis/counted-sessions';
import { loadWatchList } from '../../core/analysis/load-watch';
import { injuryRisk } from '../../core/analysis/risk';
import { SessionService } from '../../core/auth/session.service';
import { smoothPath } from '../../core/chart-path';
import { WARMUP_INFO_URL, berlinTodayIso, warmupQuoteText, warmupSummary } from '../../core/events/warmup';
import { formationName, lineupIsEmpty, onPitchCount } from '../../core/lineup/lineup';
import { LineupService } from '../../core/lineup/lineup.service';
import { AppModulesService } from '../../core/modules/app-modules.service';
import { playerInitials } from '../../core/player/initials';
import { SquadService } from '../../core/player/squad.service';
import { RankingService } from '../../core/points/ranking.service';
import { numberLabel } from '../../core/profile/profile';
import { RatingScaleService } from '../../core/ratings/rating-scale.service';
import { todayIso } from '../../core/shared/dates';
import { LayoutService } from '../../core/shell/layout.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import { dayLabel, greetingName, longDate, timeLabel } from '../../core/team/next-up';
import { NextUpService } from '../../core/team/next-up.service';
import { FORM_LENGTH, type FormTrend, dashboardFigures, leaders } from '../../core/team/team';
import { TeamService } from '../../core/team/team.service';
import { BreakNotice } from '../../ui/break-notice/break-notice';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { Icon } from '../../ui/icon/icon';
import { InstallHint } from '../../ui/install-hint/install-hint';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { PageHead } from '../../ui/page-head/page-head';
import { Stat } from '../../ui/stat/stat';
import { StatGroup } from '../../ui/stat/stat-group';
import { HomeBoard } from './home-board/home-board';
import { HomeNext } from './home-next/home-next';
import { HomeRanking } from './home-ranking/home-ranking';
import { HomeTasks } from './home-tasks/home-tasks';

/** Größe der Mini-Formkurve (SVG-Einheiten); Note 1 oben, Note 6 unten. */
const SPARK_WIDTH = 96;
const SPARK_HEIGHT = 28;
const SPARK_PAD = 4;

const TREND_TEXT: Record<Exclude<FormTrend, null>, string> = { besser: 'Form steigt', schlechter: 'Form fällt', gleich: 'Form stabil' };

/**
 * Seite „Heute“ (SCRUM-319, vorher Start-Dashboard): Begrüßung, Schnellzugriff, der nächste Termin mit einer Hauptaktion,
 * Aufgaben und drei Kennzahlen; alles Weitere als Zeilen darunter. Leeres nimmt keinen Platz ein. Nur für Trainer mit Daten.
 */
@Component({
  selector: 'app-home',
  imports: [RouterLink, BreakNotice, Button, Card, Disclosure, HomeBoard, HomeNext, HomeRanking, HomeTasks, Icon, InstallHint, ListGroup, ListRow, PageHead, Stat, StatGroup],
  templateUrl: './home.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Home implements OnInit {
  protected readonly team = inject(TeamService);
  protected readonly mobile = inject(LayoutService).isMobile;
  protected readonly lineup = inject(LineupService);
  private readonly squad = inject(SquadService);
  private readonly session = inject(SessionService);
  protected readonly isTrainer = computed(() => this.session.role() === 'trainer');
  private readonly current = inject(CurrentTeam);
  /** Bewertungsskala des Teams (SCRUM-188); Werte und Formkurve rechnen unverändert, nur die Anzeige folgt ihr. */
  private readonly ratingScale = inject(RatingScaleService);
  /** „Verein · Team“; ohne Angaben der Name des Teams. */
  protected readonly teamTitle = computed(() => this.current.title() || this.current.name());
  protected readonly up = inject(NextUpService);
  protected readonly modules = inject(AppModulesService);
  private readonly alerts = inject(AlertsService);
  private readonly ranking = inject(RankingService);
  private readonly destroy = inject(DestroyRef);

  protected readonly figures = computed(() => dashboardFigures(this.team.data(), this.team.events(), todayIso()));
  protected readonly board = computed(() =>
    leaders(this.team.data(), this.mobile() ? 5 : 6, todayIso()).map((entry) => ({
      ...entry,
      spark: this.spark(entry.recent),
      trendText: entry.trend ? TREND_TEXT[entry.trend] : '',
      gradeText: this.gradeText(entry.grade),
      tone: entry.grade <= 2 ? 'good' : entry.grade <= 3 ? 'ok' : 'weak',
      initials: playerInitials(entry.player.name),
    })),
  );
  /**
   * „Belastung im Blick“ steht sonst in der Teamanalyse. Hat der Trainer sie ausgeblendet (SCRUM-479), rückt die Liste
   * hierher – Hinweise zur Belastung verschwinden nie durch die Anpassung.
   */
  protected readonly loadWatch = computed(() => {
    if (this.modules.isVisible('teamAnalysis')) return [];
    const now = new Date();
    return loadWatchList(
      this.team.data().map(({ player, items, absences, measurements, extraSessions }) => ({
        player,
        risk: injuryRisk(player, items, absences, measurements, now, null, extraSessions ?? null),
      })),
    );
  });
  /** Aufwärmprogramm (SCRUM-178): Quote der laufenden Woche; Hinweise für laufende und vorige Woche, nur wenn Training war.
   * Ein doppelt eingetragenes Training zählt einmal (SCRUM-511). */
  protected readonly warmup = computed(() => {
    const summary = warmupSummary(countedEvents(this.team.events()), berlinTodayIso());
    return {
      quote: warmupQuoteText(summary.current),
      hasTrainings: summary.current.total > 0,
      currentHint: summary.current.hint,
      previousHint: summary.previous.hint,
      previousQuote: warmupQuoteText(summary.previous),
      url: WARMUP_INFO_URL,
    };
  });
  protected readonly formLength = FORM_LENGTH;

  protected readonly greeting = computed(() => {
    const name = greetingName(this.session.displayName());
    return name ? `Hallo, ${name}!` : 'Hallo!';
  });
  protected readonly date = computed(() => longDate(this.up.now()));

  /** Der Termin nach dem in der großen Karte; alle weiteren stehen unter „Termine“. */
  protected readonly following = computed(() => {
    const shown = this.up.next()?.event.id;
    const event = this.up.pending().find((entry) => entry.id !== shown);
    if (!event) return null;
    const match = event.type === 'Spiel' && event.opponent ? `gegen ${event.opponent}` : '';
    return { event, note: [dayLabel(event.date, this.up.today()), timeLabel(event), match].filter(Boolean).join(' · ') };
  });

  /** „Auf einen Blick“: höchstens drei Zahlen, dieselben Werte wie bisher. */
  protected readonly glance = computed(() => {
    const { squad, fit, teamGrade, record } = this.figures();
    return {
      available: squad ? `${fit}/${squad}` : null,
      grade: teamGrade === null ? null : this.gradeText(teamGrade),
      gradeLabel: this.ratingScale.scale() === 'levels' ? 'Ø Stufe' : 'Ø Teamnote',
      record: `${record.wins}-${record.draws}-${record.losses}`,
    };
  });
  /** Übrige Kennzahlen, aufklappbar. */
  protected readonly moreFigures = computed(() => {
    const figures = this.figures();
    return [
      { label: 'Kader', value: String(figures.squad) },
      { label: 'Fit', value: String(figures.fit) },
      { label: 'Termine', value: String(figures.events) },
      { label: 'Bilanz (Siege-Unentschieden-Niederlagen)', value: this.glance().record },
      { label: 'Tore', value: `${figures.record.goalsFor}:${figures.record.goalsAgainst}` },
      { label: 'Belastung überprüfen', value: String(figures.highLoad) },
      { label: 'Belastung: Daten fehlen', value: String(figures.loadUnknown) },
    ];
  });

  /** Aufstellung als eine Zeile: Formation und Zahl der Spieler. */
  protected readonly lineupRow = computed(() => {
    if (this.lineup.load() === 'error') return { title: 'Aufstellung', note: '', error: 'Nicht geladen' };
    if (this.lineup.load() !== 'ready' || this.squad.load() !== 'ready') return { title: 'Aufstellung', note: 'Wird geladen …', error: '' };
    const assignments = this.lineup.assignments();
    if (lineupIsEmpty(assignments)) return { title: 'Aufstellung anlegen', note: 'Noch keine gespeichert', error: '' };
    const count = onPitchCount(assignments);
    return { title: 'Aufstellung', note: `${formationName(assignments)} · ${count} Spieler`, error: '' };
  });
  protected readonly rankingFailed = computed(() => this.ranking.load() === 'error');
  /** Rangliste nur mit Punkten; ein Ladefehler bleibt sichtbar. */
  protected readonly showRanking = computed(() => this.rankingFailed() || (this.ranking.load() === 'ready' && this.ranking.week().length + this.ranking.month().length > 0));

  /** Schnitt wie bisher („2,3“, ganze Werte „2“); bei Kompetenzstufen die Stufe (SCRUM-188). */
  private gradeText(value: number | null): string {
    return this.ratingScale.scale() === 'levels' ? this.ratingScale.label(value) : numberLabel(value);
  }

  private spark(grades: readonly number[]) {
    const inner = SPARK_HEIGHT - SPARK_PAD * 2;
    const step = grades.length > 1 ? (SPARK_WIDTH - SPARK_PAD * 2) / (grades.length - 1) : 0;
    const points = grades.map((grade, index) => ({
      x: grades.length > 1 ? SPARK_PAD + index * step : SPARK_WIDTH / 2,
      y: SPARK_PAD + ((Math.min(Math.max(grade, 1), 6) - 1) / 5) * inner,
    }));
    return { width: SPARK_WIDTH, height: SPARK_HEIGHT, path: smoothPath(points), last: points[points.length - 1] ?? null, label: grades.map((grade) => this.ratingScale.label(grade)).join(', ') };
  }

  ngOnInit(): void {
    this.up.follow(this.destroy);
    if (this.isTrainer()) {
      this.alerts.start();
      void this.ranking.start();
      this.team.start();
      this.lineup.start();
    }
  }
}
