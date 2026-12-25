import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CurrentTeam } from '../../core/team/current-team.service';
import { AppMenu } from '../../core/shell/app-menu.service';
import { APP_ITEMS, SEARCH_PATH } from '../../core/shell/navigation';
import { SessionService } from '../../core/auth/session.service';
import { ThemeService } from '../../core/device/theme.service';
import { seasonStartYear } from '../../core/shared/season';
import { Icon } from '../../ui/icon/icon';
import { Switch } from '../../ui/switch/switch';

/** Desktop-Navigation (Figma „Sidebar“, 240 px): dieselben Namen, Gruppen und Reihenfolge wie Tab-Leiste und „Mehr“ (SCRUM-318), für Spieler und Eltern ihre fünf Bereiche (SCRUM-328). */
@Component({
  selector: 'tk-sidebar',
  imports: [RouterLink, Icon, Switch],
  templateUrl: './sidebar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Sidebar {
  protected readonly session = inject(SessionService);
  protected readonly theme = inject(ThemeService);
  protected readonly menu = inject(AppMenu);
  protected readonly appItems = APP_ITEMS;
  protected readonly search = SEARCH_PATH;
  /** Verein, Team und Logo kommen aus der Datenbank (SCRUM-181); bis dahin die Angaben des Builds. */
  protected readonly team = inject(CurrentTeam);
  protected readonly season = seasonLabel(new Date());
}

/** Saison beginnt im Juli: Oktober 2026 → „2026 / 27“, März 2027 → „2026 / 27“. */
export function seasonLabel(date: Date): string {
  const start = seasonStartYear(date);
  return `${start} / ${String(start + 1).slice(2)}`;
}
