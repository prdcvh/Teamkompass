import { ALERT_EMAIL_TEXT, ALERT_RULES, type AlertRuleId } from '../../core/alerts/alert-rules';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { AccountService } from '../../core/auth/account.service';
import { MIN_PASSWORD_LENGTH } from '../../core/access/access';
import { SessionService } from '../../core/auth/session.service';
import { RETENTION_OPTIONS } from '../../core/device/workspace';
import { HapticsService } from '../../core/device/haptics.service';
import { ThemeService } from '../../core/device/theme.service';
import { WorkspaceService } from '../../core/device/workspace.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { PlayerStatsService } from '../../core/team/player-stats.service';
import { GAME_FORMATS, isGameFormat } from '../../core/lineup/game-format';
import { FEDERAL_STATES, isFederalState } from '../../core/team-settings/federal-states';
import { TeamSettingsService } from '../../core/team-settings/team-settings.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Dialog } from '../../ui/dialog/dialog';
import { InfoButton } from '../../ui/info-button/info-button';
import { Switch } from '../../ui/switch/switch';
import { ClubAdminCard } from './club-admin-card';
import { RatingScaleCard } from './rating-scale-card';
import { CompetenceSettingsCard } from './competence-settings-card';
import { PageHead } from '../../ui/page-head/page-head';

/** Einstellungen & Datenschutz: Darstellung, lokale Aufbewahrung, lokale Daten löschen, Bundesland des Teams, Aktivitätsverlauf. */
@Component({
  selector: 'app-settings',
  imports: [Button, Card, ClubAdminCard, CompetenceSettingsCard, Dialog, FormsModule, InfoButton, RatingScaleCard, PageHead, Switch],
  templateUrl: './settings.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Settings {
  protected readonly theme = inject(ThemeService);
  protected readonly haptics = inject(HapticsService);
  protected readonly workspace = inject(WorkspaceService);
  private readonly account = inject(AccountService);
  /** Nur Konten mit E-Mail und Passwort (Trainer, Medizin) können das Passwort ändern. */
  private readonly session = inject(SessionService);
  protected readonly canChangePassword = computed(() => ['trainer', 'physio', 'scout'].includes(this.session.role() ?? ''));
  protected readonly passwordMin = MIN_PASSWORD_LENGTH;
  protected current = '';
  protected next = '';
  protected repeat = '';
  protected readonly passwordBusy = signal(false);
  protected readonly passwordError = signal('');
  protected readonly passwordChanged = signal(false);
  /** E-Mail-Erinnerung an offene Bewertungen (Cloud, je Konto; SCRUM-100). */
  protected readonly notifications = inject(NotificationsService);
  /** Zusammenfassungen je Spieler (SCRUM-201): Stand, Neuberechnung und Prüfung, nur für Trainer. */
  protected readonly stats = inject(PlayerStatsService);
  /** Bundesland des Teams für den Schulferien-Hinweis (SCRUM-186), nur für Trainer. */
  protected readonly teamSettings = inject(TeamSettingsService);
  protected readonly federalStates = FEDERAL_STATES;
  protected readonly alertRules = ALERT_RULES;
  protected readonly alertEmailText = ALERT_EMAIL_TEXT;
  protected readonly gameFormats = GAME_FORMATS;
  protected readonly retentionOptions = RETENTION_OPTIONS;
  protected readonly confirmClear = signal(false);
  protected readonly cleared = signal(false);

  constructor() {
    effect(() => {
      // untracked: ein Ladefehler darf den Effekt nicht in eine Wiederhol-Schleife schicken (Neuladen per Knopf).
      if (this.notifications.available()) untracked(() => void this.notifications.start());
    });
    effect(() => {
      // Teameinstellungen (Bundesland) lesen und schreiben nur Trainer; untracked wie oben.
      if (this.teamSettings.canWrite()) untracked(() => this.teamSettings.start());
    });
  }

  protected setFederalState(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const value = select.value;
    // Ungültige oder nicht erlaubte Werte: die Auswahl springt auf den gespeicherten Stand zurück.
    if (!isFederalState(value) || !this.teamSettings.saveFederalState(value)) select.value = this.teamSettings.federalState();
  }

  /** Wenn-dann-Regeln (SCRUM-195): Vorlage ein/aus; bei Fehler springt der Schalter auf den gespeicherten Stand. */
  protected toggleAlertRule(id: AlertRuleId, event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!this.teamSettings.saveAlertSwitch(id, input.checked)) input.checked = this.teamSettings.alertSwitches()[id];
  }

  /** Teamziel „Check-ins im Monat“ (SCRUM-194): leer = kein Ziel. Ungültiges springt auf den gespeicherten Stand zurück. */
  protected setCheckInGoal(event: Event): void {
    const input = event.target as HTMLInputElement;
    const text = input.value.trim();
    const goal = text === '' ? null : Number(text);
    if (!this.teamSettings.saveCheckInGoal(goal)) input.value = String(this.teamSettings.checkInGoal() ?? '');
  }

  protected setGameFormat(event: Event): void {
    const select = event.target as HTMLSelectElement;
    if (!isGameFormat(select.value) || !this.teamSettings.saveGameFormat(select.value)) select.value = this.teamSettings.gameFormat();
  }

  protected toggleReminders(event: Event): void {
    const input = event.target as HTMLInputElement;
    // Der Schalter folgt dem gespeicherten Stand: bei einem Fehler springt er zurück.
    void this.notifications.setEmailReminders(input.checked).then(() => (input.checked = this.notifications.emailReminders()));
  }

  protected setRetention(event: Event): void {
    this.workspace.setRetention(Number((event.target as HTMLSelectElement).value));
  }

  protected clear(): void {
    this.workspace.clearLocalData();
    this.confirmClear.set(false);
    this.cleared.set(true);
  }

  protected async changePassword(form: NgForm): Promise<void> {
    if (this.passwordBusy()) return;
    this.passwordBusy.set(true);
    this.passwordError.set('');
    this.passwordChanged.set(false);
    try {
      const result = await this.account.changePassword(this.current, this.next, this.repeat);
      if (result.ok) {
        form.resetForm();
        this.passwordChanged.set(true);
      } else {
        this.passwordError.set(result.message);
      }
    } finally {
      this.passwordBusy.set(false);
    }
  }

  protected time(iso: string): string {
    return new Date(iso).toLocaleString('de-DE');
  }
}
