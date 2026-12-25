import type { Provider } from '@angular/core';
import { AccessApi } from '../firebase/access.api';
import { AuthApi } from '../firebase/auth.api';
import { EventsApi } from '../firebase/events.api';
import { LineupApi } from '../firebase/lineup.api';
import { LiveTeamsApi } from '../firebase/live-teams.api';
import { KnowledgeApi } from '../firebase/knowledge.api';
import { LearningApi } from '../firebase/learning.api';
import { PuzzlesApi } from '../firebase/puzzles.api';
import { ModulePreferencesApi } from '../firebase/module-preferences.api';
import { NotificationsApi } from '../firebase/notifications.api';
import { OpponentsApi } from '../firebase/opponents.api';
import { PlayerRecordsApi } from '../firebase/player-records.api';
import { MaturityApi } from '../firebase/maturity.api';
import { PlayerStatsApi } from '../firebase/player-stats.api';
import { PlanningApi } from '../firebase/planning.api';
import { PlayersApi } from '../firebase/players.api';
import { RankingApi } from '../firebase/ranking.api';
import { RatingsApi } from '../firebase/ratings.api';
import { GradeReleasesApi } from '../firebase/grade-releases.api';
import { PlayerViewApi } from '../firebase/player-view.api';
import { RsvpApi } from '../firebase/rsvp.api';
import { ScoutApi } from '../firebase/scout.api';
import { SelfReportsApi } from '../firebase/self-reports.api';
import { ExtraSessionsApi } from '../firebase/extra-sessions.api';
import { SelfAssessmentsApi } from '../firebase/self-assessments.api';
import { TeamSettingsApi } from '../firebase/team-settings.api';
import { TeamsApi } from '../firebase/teams.api';
import { RegistrationApi } from '../firebase/registration.api';
import { ClubApi } from '../firebase/club.api';
import { ClubAdminsApi } from '../firebase/club-admins.api';
import { ClubComparisonApi } from '../firebase/club-comparison.api';
import { TacticScenesApi } from '../firebase/tactic-scenes.api';
import { FakeTacticScenesApi } from './fake-tactic-scenes.api';
import { CompetenceApi } from '../firebase/competence.api';
import { FakeCompetenceApi } from './fake-competence.api';
import { FakeClubComparisonApi } from './fake-club-comparison.api';
import { FakeClubApi } from './fake-club.api';
import { FakeClubAdminsApi } from './fake-club-admins.api';
import { FakeTeamsApi } from './fake-teams.api';
import { FakeRegistrationApi } from './fake-registration.api';
import { WeatherProvider } from '../weather/weather-provider';
import { OfflineWeatherProvider } from './fake-weather.provider';
import { FakeAccessApi } from './fake-access.api';
import { FakeAuthApi } from './fake-auth.api';
import { FakeEventsApi } from './fake-events.api';
import { FakeLineupApi } from './fake-lineup.api';
import { FakeLiveTeamsApi } from './fake-live-teams.api';
import { FakeKnowledgeApi } from './fake-knowledge.api';
import { FakeMeasurementPlanApi } from './fake-measurement-plan.api';
import { MeasurementPlanApi } from '../firebase/measurement-plan.api';
import { FakeLearningApi } from './fake-learning.api';
import { FakePuzzlesApi } from './fake-puzzles.api';
import { FakeModulePreferencesApi } from './fake-module-preferences.api';
import { FakeNotificationsApi } from './fake-notifications.api';
import { FakeOpponentsApi } from './fake-opponents.api';
import { FakePlanningApi } from './fake-planning.api';
import { FakePlayerRecordsApi } from './fake-player-records.api';
import { FakeMaturityApi } from './fake-maturity.api';
import { FakePlayerStatsApi } from './fake-player-stats.api';
import { FakePlayersApi } from './fake-players.api';
import { FakeRankingApi } from './fake-ranking.api';
import { FakeRatingsApi } from './fake-ratings.api';
import { FakeGradeReleasesApi } from './fake-grade-releases.api';
import { FakePlayerViewApi } from './fake-player-view.api';
import { FakeRsvpApi } from './fake-rsvp.api';
import { FakeScoutApi } from './fake-scout.api';
import { FakeSelfReportsApi } from './fake-self-reports.api';
import { FakeExtraSessionsApi } from './fake-extra-sessions.api';
import { FakeSelfAssessmentsApi } from './fake-self-assessments.api';
import { FakeTeamSettingsApi } from './fake-team-settings.api';

/**
 * Alle Firebase-Attrappen eines Tests an einer Stelle (je Zugriffsklasse unter `firebase/` eine).
 * Sie schreiben in dieselbe Aufrufliste `calls`, damit Tests die Reihenfolge über Themen hinweg prüfen können.
 */
export class FakeFirebase {
  calls: string[] = [];
  readonly auth = new FakeAuthApi(this.calls);
  readonly access = new FakeAccessApi(this.calls);
  readonly players = new FakePlayersApi(this.calls);
  readonly events = new FakeEventsApi(this.calls);
  readonly lineup = new FakeLineupApi(this.calls);
  /** Teams im Live-Modus (SCRUM-561), eigene Aufrufliste. */
  readonly liveTeams = new FakeLiveTeamsApi();
  readonly knowledge = new FakeKnowledgeApi(this.calls);
  readonly measurementPlan = new FakeMeasurementPlanApi(this.calls);
  readonly learning = new FakeLearningApi(this.calls);
  readonly puzzles = new FakePuzzlesApi(this.calls);
  readonly opponents = new FakeOpponentsApi(this.calls);
  readonly ratings = new FakeRatingsApi(this.calls);
  readonly rsvp = new FakeRsvpApi(this.calls);
  readonly ranking = new FakeRankingApi(this.calls, this.ratings.privateNotes);
  readonly records = new FakePlayerRecordsApi(this.calls);
  /** Eigene Aufrufliste: der Reife-Kompass (SCRUM-190) soll die Reihenfolge-Prüfungen anderer Tests nicht ändern. */
  readonly maturity = new FakeMaturityApi();
  readonly settings = new FakeTeamSettingsApi(this.calls);
  readonly notifications = new FakeNotificationsApi(this.calls);
  /** Persönliche Modulauswahl (SCRUM-479), eigene Aufrufliste. */
  readonly modules = new FakeModulePreferencesApi();
  readonly planning =new FakePlanningApi(this.calls);
  readonly scout = new FakeScoutApi(this.calls);
  readonly selfReports = new FakeSelfReportsApi(this.calls);
  /** Zusätzliche Einheiten außerhalb des Teams (SCRUM-274), eigene Aufrufliste. */
  readonly extraSessions = new FakeExtraSessionsApi();
  /** Selbsteinschätzung des Spielers (SCRUM-406), eigene Aufrufliste. */
  readonly selfAssessments = new FakeSelfAssessmentsApi();
  readonly playerStats = new FakePlayerStatsApi(this.calls, this.events, this.ratings);
  readonly gradeReleases = new FakeGradeReleasesApi(this.calls);
  readonly playerView = new FakePlayerViewApi(this.calls, this.ratings);
  readonly teams = new FakeTeamsApi();
  readonly registration = new FakeRegistrationApi(this.auth);
  readonly club = new FakeClubApi();
  readonly clubAdmins = new FakeClubAdminsApi();
  readonly comparison = new FakeClubComparisonApi();
  /** Taktikdiagnostik (SCRUM-267), eigene Aufrufliste. */
  readonly tacticScenes = new FakeTacticScenesApi();
  readonly competence = new FakeCompetenceApi(this.calls);

  constructor() {
    this.ratings.releaseFor = (playerId) => this.gradeReleases.release(playerId);
    this.events.hasRecords = (id) => (this.ratings.ratings.get(id)?.size ?? 0) > 0 || (this.ratings.privateNotes.get(id)?.size ?? 0) > 0;
  }
}

/** Stellt die Attrappe für alle Firebase-Zugriffsklassen bereit. */
export function provideFakeFirebase(fake: FakeFirebase): Provider[] {
  return [
    { provide: AuthApi, useValue: fake.auth },
    { provide: AccessApi, useValue: fake.access },
    { provide: PlayersApi, useValue: fake.players },
    { provide: EventsApi, useValue: fake.events },
    { provide: LineupApi, useValue: fake.lineup },
    { provide: LiveTeamsApi, useValue: fake.liveTeams },
    { provide: KnowledgeApi, useValue: fake.knowledge },
    { provide: MeasurementPlanApi, useValue: fake.measurementPlan },
    { provide: LearningApi, useValue: fake.learning },
    { provide: PuzzlesApi, useValue: fake.puzzles },
    { provide: OpponentsApi, useValue: fake.opponents },
    { provide: RatingsApi, useValue: fake.ratings },
    { provide: RsvpApi, useValue: fake.rsvp },
    { provide: RankingApi, useValue: fake.ranking },
    { provide: PlayerRecordsApi, useValue: fake.records },
    { provide: MaturityApi, useValue: fake.maturity },
    // Seiten zeigen Wetter; Tests sollen nie ins Netz (SCRUM-98).
    { provide: WeatherProvider, useClass: OfflineWeatherProvider },
    { provide: TeamSettingsApi, useValue: fake.settings },
    { provide: NotificationsApi, useValue: fake.notifications },
    { provide: ModulePreferencesApi, useValue: fake.modules },
    { provide: PlanningApi, useValue: fake.planning },
    { provide: ScoutApi, useValue: fake.scout },
    { provide: SelfReportsApi, useValue: fake.selfReports },
    { provide: ExtraSessionsApi, useValue: fake.extraSessions },
    { provide: SelfAssessmentsApi, useValue: fake.selfAssessments },
    { provide: PlayerStatsApi, useValue: fake.playerStats },
    { provide: GradeReleasesApi, useValue: fake.gradeReleases },
    { provide: PlayerViewApi, useValue: fake.playerView },
    { provide: TeamsApi, useValue: fake.teams },
    { provide: RegistrationApi, useValue: fake.registration },
    { provide: ClubApi, useValue: fake.club },
    { provide: ClubAdminsApi, useValue: fake.clubAdmins },
    { provide: ClubComparisonApi, useValue: fake.comparison },
    { provide: TacticScenesApi, useValue: fake.tacticScenes },
    { provide: CompetenceApi, useValue: fake.competence },
  ];
}
