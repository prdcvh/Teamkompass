import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { CurrentTeam } from '../../core/team/current-team.service';
import { type Backup, MAX_BACKUP_BYTES, type CurrentIds, backupOperations, overwriteCount, parseBackup, summarizeBackup, summaryLines, validateBackup } from '../../core/export/backup-import';
import { EventsService } from '../../core/events/events.service';
import { buildExport, exportFileName, revokedPlayers } from '../../core/export/export';
import { PlayerViewMode } from '../../core/ratings/player-view-mode';
import { BackupApi } from '../../core/firebase/backup.api';
import { FileOutput } from '../../core/export/file-output';
import { MaturityApi } from '../../core/firebase/maturity.api';
import { SelfReportsApi } from '../../core/firebase/self-reports.api';
import { type MaturityInputs, maturityInputsFromDoc } from '../../core/records/maturity';
import { PlayerRecordsApi } from '../../core/firebase/player-records.api';
import { PlayersApi } from '../../core/firebase/players.api';
import { readRevokedConsent } from '../../core/export/revoked-consent';
import { OpponentsService } from '../../core/opponents/opponents.service';
import { todayIso } from '../../core/shared/dates';
import { type ExtraSession, extraSessionFromDoc } from '../../core/analysis/extra-sessions';
import { type Player, consentRevokedMessage, isConsentRevoked } from '../../core/player/player';
import { observationMaps, readObservationDocs, readObservationState } from '../../core/export/observation-restore';
import { readExtraSessionDocs, readExtraSessionState } from '../../core/export/extra-session-restore';
import { ExtraSessionsApi } from '../../core/firebase/extra-sessions.api';
import { skippedReportsText } from '../../core/export/skipped-reports';
import { RatingScaleService } from '../../core/ratings/rating-scale.service';
import { PROFILE_REPORT_CSS, profileReportHtml } from '../../core/profile/profile-report';
import { type Absence, absenceFromDoc } from '../../core/records/absence';
import { type FieldTestResult, fieldTestFromDoc, isFieldTestDoc } from '../../core/records/field-test';
import { type Measurement, growthMeasurementsFromDocs } from '../../core/records/measurement';
import { type DevelopmentPlan, planFromDoc } from '../../core/records/plan';
import { SessionService } from '../../core/auth/session.service';
import { SyncService } from '../../core/shell/sync.service';
import { TeamService } from '../../core/team/team.service';
import { PlayerStatsService } from '../../core/team/player-stats.service';
import { WorkspaceService } from '../../core/device/workspace.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Dialog } from '../../ui/dialog/dialog';
import { InfoButton } from '../../ui/info-button/info-button';
import { SeasonReportPanel } from './season-report-panel';

type Kind = 'json' | 'pdf';

/** Eine geprüfte Sicherungsdatei, die auf die Bestätigung wartet. */
interface PendingImport {
  readonly fileName: string;
  readonly backup: Backup;
  readonly lines: string[];
  readonly overwrites: number;
  /** Hinweis, dass Anstrengung und Befinden nicht zurückgeholt werden (SCRUM-417); leer, wenn die Datei keine enthält. */
  readonly skippedReports: string;
}

/** Daten exportieren: Sicherung aller Teamdaten (JSON) und Spielerprofil als PDF (nur Trainer). */
@Component({
  selector: 'app-export',
  imports: [Button, Card, Dialog, InfoButton, SeasonReportPanel],
  templateUrl: './export.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Export implements OnInit, OnDestroy {
  private readonly team = inject(TeamService);
  private readonly current = inject(CurrentTeam);
  private readonly ratingScale = inject(RatingScaleService);
  private readonly stats = inject(PlayerStatsService);
  private readonly eventsService = inject(EventsService);
  private readonly opponents = inject(OpponentsService);
  private readonly playerRecordsApi = inject(PlayerRecordsApi);
  private readonly playersApi = inject(PlayersApi);
  private readonly selfReportsApi = inject(SelfReportsApi);
  private readonly extraSessionsApi = inject(ExtraSessionsApi);
  private readonly maturityApi = inject(MaturityApi);
  private readonly files = inject(FileOutput);
  private readonly backupApi = inject(BackupApi);
  private readonly playerView = inject(PlayerViewMode);
  private readonly workspace = inject(WorkspaceService);
  private readonly session = inject(SessionService);
  protected readonly sync = inject(SyncService);
  protected readonly isTrainer = computed(() => this.session.role() === 'trainer');

  protected readonly players = computed(() => this.team.data().map((entry) => entry.player));
  protected readonly ready = computed(() => this.team.ready() && this.opponents.load() === 'ready');
  protected readonly loadFailed = computed(() => !!this.team.error() || this.opponents.load() === 'error');
  protected readonly selectedId = signal('');
  protected readonly selected = computed<Player | null>(() => this.players().find((player) => player.id === this.selectedId()) ?? this.players()[0] ?? null);

  protected readonly busy = signal(false);
  protected readonly failure = signal('');
  protected readonly done = signal('');
  /** Warnung wegen widerrufener Einwilligung: wartet auf Bestätigung. */
  protected readonly confirming = signal<{ kind: Kind; names: string[] } | null>(null);
  protected readonly confirmText = computed(() => {
    const names = this.confirming()?.names ?? [];
    return names.map((name) => consentRevokedMessage(name)).join(' ');
  });

  /** Sicherung einspielen: geprüfte Datei wartet auf Bestätigung; Fehler der Dateiprüfung stehen im Hinweis. */
  protected readonly pendingImport = signal<PendingImport | null>(null);
  protected readonly importError = signal('');
  protected readonly importDone = signal('');
  protected readonly importing = signal(false);

  ngOnInit(): void {
    if (this.isTrainer()) {
      // Sicherung und Export enthalten alle Saisons, nicht nur die laufende (SCRUM-199).
      this.eventsService.showAllSeasons();
      this.team.start();
      this.opponents.start();
    }
  }

  ngOnDestroy(): void {
    if (this.isTrainer()) this.eventsService.showCurrentSeason();
  }

  protected retry(): void {
    this.team.retry();
    this.opponents.start();
  }

  protected pick(event: Event): void {
    this.selectedId.set((event.target as HTMLSelectElement).value);
  }

  /** Prüft zuerst die Einwilligung der betroffenen Spieler; erst nach Bestätigung wird exportiert. */
  protected request(kind: Kind): void {
    if (!this.ready() || this.busy()) return;
    const affected = kind === 'json' ? this.players() : this.selected() ? [this.selected()!] : [];
    const revoked = revokedPlayers(affected);
    if (revoked.length) this.confirming.set({ kind, names: revoked.map((player) => player.name) });
    else void this.run(kind);
  }

  protected confirm(): void {
    const pending = this.confirming();
    this.confirming.set(null);
    if (pending) void this.run(pending.kind);
  }

  private async run(kind: Kind): Promise<void> {
    this.busy.set(true);
    this.failure.set('');
    this.done.set('');
    try {
      if (kind === 'json') await this.exportJson();
      else await this.exportPdf();
    } catch {
      this.failure.set('Der Export hat nicht geklappt. Bitte erneut versuchen.');
    } finally {
      this.busy.set(false);
    }
  }

  private async exportJson(): Promise<void> {
    const today = todayIso();
    const players = this.players();
    const plans = new Map<string, readonly DevelopmentPlan[]>(
      await Promise.all(
        players.map(async (player) => {
          const docs = await this.playerRecordsApi.readPlayerRecords(player.id, 'developmentPlans');
          return [player.id, docs.map((doc) => planFromDoc(doc.id, doc.data, today))] as const;
        }),
      ),
    );
    const history = await this.readHistory(players);
    // Mit Rückmeldungstexten: bei eingerichteten Zusammenfassungen einmalig vom Server gelesen (SCRUM-201).
    const ratings = await this.team.fullRatings();
    // Angaben nach dem Termin und Reife-Angaben (SCRUM-280): als Trainer lesbar; schlägt das Lesen fehl, bricht der Export ab.
    const reports = await this.readReports(players);
    const now = new Date();
    const data = buildExport({
      teamId: this.current.id(),
      now,
      players,
      events: this.team.events(),
      ratings,
      plans,
      absences: new Map(players.map((player) => [player.id, history.get(player.id)!.absences])),
      measurements: new Map(players.map((player) => [player.id, history.get(player.id)!.measurements])),
      fieldTests: new Map(players.map((player) => [player.id, history.get(player.id)!.fieldTests])),
      opponents: this.opponents.opponents(),
      ...reports,
      extraSessions: await readExtraSessionDocs(this.extraSessionsApi, players.map((player) => player.id)),
    });
    this.files.saveText(exportFileName(now), JSON.stringify(data, null, 2));
    this.workspace.record('Teamdaten als JSON exportiert');
    this.done.set('Die Sicherung wurde heruntergeladen.');
  }

  /** Anstrengung, Befinden, Reife-Angaben, Wachstums-Prüfungen, Beobachtungen und Einheiten außerhalb des Teams je Spieler, einmalig beim Export gelesen (SCRUM-280, SCRUM-411, SCRUM-274). */
  private async readReports(players: readonly Player[]) {
    const rows = await Promise.all(
      players.map(async (player) => {
        const read = (kind: 'selfReports' | 'wellness') => this.selfReportsApi.readSelfReports(player.id, kind);
        const [selfReports, wellness, maturity, observations] = await Promise.all([read('selfReports'), read('wellness'), this.maturityApi.readMaturity(player.id), readObservationDocs(this.playerRecordsApi, player.id)]);
        return { id: player.id, selfReports, wellness, observations, maturity: maturity ? maturityInputsFromDoc(maturity) : null };
      }),
    );
    return {
      selfReports: new Map(rows.map((row) => [row.id, row.selfReports] as const)),
      wellness: new Map(rows.map((row) => [row.id, row.wellness] as const)),
      ...observationMaps(rows.map((row) => [row.id, row.observations] as const)),
      maturity: new Map<string, MaturityInputs>(rows.flatMap((row) => (row.maturity ? [[row.id, row.maturity] as const] : []))),
    };
  }

  /**
   * Volle Abwesenheits- und Messhistorie je Spieler, einmalig beim Export gelesen: die Übersichten halten nur das
   * Fenster, das sie brauchen (SCRUM-200).
   */
  private async readHistory(players: readonly Player[]): Promise<Map<string, { absences: readonly Absence[]; measurements: readonly Measurement[]; fieldTests: readonly FieldTestResult[] }>> {
    const today = todayIso();
    return new Map(
      await Promise.all(
        players.map(async (player) => {
          const [absences, measurements] = await Promise.all([this.playerRecordsApi.readPlayerRecords(player.id, 'absences'), this.playerRecordsApi.readPlayerRecords(player.id, 'measurements')]);
          return [
            player.id,
            {
              absences: absences.map((doc) => absenceFromDoc(doc.id, doc.data)),
              measurements: growthMeasurementsFromDocs(measurements, today),
              fieldTests: measurements.filter((doc) => isFieldTestDoc(doc.data)).map((doc) => fieldTestFromDoc(doc.id, doc.data)),
            },
          ] as const;
        }),
      ),
    );
  }

  /**
   * Einheiten außerhalb des Teams für das Spielerprofil-PDF (SCRUM-463), wie im Profil. Bei widerrufener Einwilligung wird
   * nichts gelesen. Nicht lesbar → null: Der Bericht nennt dann ausdrücklich nur die Termine dieses Teams.
   */
  private async readExtraSessions(player: Player): Promise<readonly ExtraSession[] | null> {
    if (isConsentRevoked(player)) return [];
    try {
      return (await this.extraSessionsApi.readExtraSessions(player.id)).flatMap((entry) => extraSessionFromDoc(entry.id, entry.data) ?? []);
    } catch (error) {
      console.warn('Zusätzliche Einheiten nicht lesbar', error);
      return null;
    }
  }

  private async exportPdf(): Promise<void> {
    const player = this.selected();
    const entry = this.team.data().find((item) => item.player.id === player?.id);
    if (!player || !entry) return;
    const history = (await this.readHistory([player])).get(player.id)!;
    const extraSessions = await this.readExtraSessions(player);
    this.files.print(
      profileReportHtml({ teamName: this.current.name(), player, items: entry.items, absences: history.absences, measurements: history.measurements, extraSessions, today: todayIso(), scale: this.ratingScale.scale() }),
      PROFILE_REPORT_CSS,
    );
    this.workspace.record(`Spielerprofil als PDF vorbereitet (${player.name})`);
    this.done.set('Der Druckdialog wurde geöffnet – dort „Als PDF speichern“ wählen.');
  }

  /** Liest und prüft die gewählte Datei und zeigt die Zusammenfassung. Geschrieben wird erst nach der Bestätigung. */
  protected async chooseBackup(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !this.isTrainer() || !this.ready() || this.importing()) return;
    this.importError.set('');
    this.importDone.set('');
    this.pendingImport.set(null);
    if (file.size > MAX_BACKUP_BYTES) {
      this.importError.set('Die Datei ist zu groß für eine Sicherung. Es wurde nichts geändert.');
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(await file.text());
    } catch {
      this.importError.set('Die Datei konnte nicht gelesen werden. Bitte eine mit „Sicherung herunterladen“ erstellte .json-Datei wählen. Es wurde nichts geändert.');
      return;
    }
    const check = validateBackup(raw);
    if (!check.ok) {
      this.importError.set(`${check.error} Es wurde nichts geändert.`);
      return;
    }
    try {
      const backup = parseBackup(raw as Record<string, unknown>, todayIso());
      const summary = summarizeBackup(await this.currentIds(backup), backup);
      this.pendingImport.set({ fileName: file.name, backup, lines: summaryLines(summary), overwrites: overwriteCount(summary), skippedReports: skippedReportsText(backup) });
    } catch {
      this.importError.set('Die Datei konnte nicht geprüft werden. Bitte erneut versuchen. Es wurde nichts geändert.');
    }
  }

  /** Kennungen, die es schon gibt (Förderpläne werden für die Spieler der Datei aus der Datenbank gelesen). */
  private async currentIds(backup: Backup): Promise<CurrentIds> {
    const today = todayIso();
    const entries = this.team.data();
    const history = await this.readHistory(entries.map((entry) => entry.player));
    const ids = (items: readonly { id: string }[]) => new Set(items.map((item) => item.id));
    const plans = new Map<string, ReadonlySet<string>>(
      await Promise.all(
        Object.keys(backup.developmentPlans).map(async (playerId) => {
          const docs = await this.playerRecordsApi.readPlayerRecords(playerId, 'developmentPlans');
          return [playerId, ids(docs.map((doc) => planFromDoc(doc.id, doc.data, today)))] as const;
        }),
      ),
    );
    const revoked = await readRevokedConsent(this.playersApi, this.current.id());
    return {
      players: ids(entries.map((entry) => entry.player)),
      events: ids(this.team.events()),
      opponents: ids(this.opponents.opponents()),
      developmentPlans: plans,
      absences: new Map(entries.map((entry) => [entry.player.id, ids(history.get(entry.player.id)!.absences)])),
      measurements: new Map(entries.map((entry) => [entry.player.id, ids([...history.get(entry.player.id)!.measurements, ...history.get(entry.player.id)!.fieldTests])])),
      revoked,
      maturity: await this.existingMaturity(Object.keys(backup.maturity)),
      observations: await readObservationState(this.playerRecordsApi, backup, this.team.events()),
      extraSessions: await readExtraSessionState(this.extraSessionsApi, backup),
    };
  }

  /** Bestehende Reife-Angaben der Spieler, für die die Datei welche enthält (Nachweis des Einverständnisses bleibt erhalten). */
  private async existingMaturity(playerIds: readonly string[]): Promise<Map<string, Readonly<Record<string, unknown>> | null>> {
    return new Map(await Promise.all(playerIds.map(async (playerId) => [playerId, await this.maturityApi.readMaturity(playerId)] as const)));
  }

  protected cancelImport(): void {
    this.pendingImport.set(null);
  }

  protected async confirmImport(): Promise<void> {
    const pending = this.pendingImport();
    this.pendingImport.set(null);
    if (!pending || !this.isTrainer() || this.importing()) return;
    this.importing.set(true);
    this.importError.set('');
    this.importDone.set('');
    try {
      // Unmittelbar vor dem Schreiben neu gelesen: ein inzwischen eingetragener Widerruf gilt sofort (SCRUM-416).
      const revoked = await readRevokedConsent(this.playersApi, this.current.id());
      const existingMaturity = await this.existingMaturity(Object.keys(pending.backup.maturity));
      const observations = await readObservationState(this.playerRecordsApi, pending.backup, this.team.events());
      await this.backupApi.writeAll(
        backupOperations(pending.backup, this.session.uid(), { playerCopies: await this.playerView.writesCopies(), revoked, existingMaturity, observations, extraSessions: await readExtraSessionState(this.extraSessionsApi, pending.backup) }),
      );
      // Die Sicherung schreibt Bewertungen direkt: eingerichtete Zusammenfassungen danach neu berechnen (SCRUM-201).
      const statsOk = this.stats.state() !== 'on' || (await this.stats.rebuild())?.differences.length === 0;
      this.workspace.record(`Sicherung eingespielt (${pending.fileName})`);
      this.importDone.set(['Die Sicherung wurde eingespielt. Die Daten erscheinen in wenigen Sekunden.', skippedReportsText(pending.backup, true)].filter(Boolean).join(' '));
      if (!statsOk) this.importError.set('Die Kennzahlen-Zusammenfassung konnte nicht neu berechnet werden. Bitte unter Einstellungen „Neu berechnen“ drücken.');
    } catch {
      this.importError.set('Die Sicherung konnte nicht vollständig eingespielt werden. Bitte prüfen und ggf. erneut versuchen – bereits geschriebene Teile bleiben bestehen.');
    } finally {
      this.importing.set(false);
    }
  }
}
