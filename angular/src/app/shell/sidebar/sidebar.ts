import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { CurrentTeam } from '../../core/team/current-team.service';
import { ADMIN_ITEMS, CUSTOMIZE_ITEM, PRIVACY_ITEM, SIDEBAR_ITEMS } from '../../core/shell/navigation';
import { withoutHidden } from '../../core/modules/app-modules';
import { AppModulesService } from '../../core/modules/app-modules.service';
import { SessionService } from '../../core/auth/session.service';
import { ThemeService } from '../../core/device/theme.service';
import { seasonStartYear } from '../../core/shared/season';
import { Icon } from '../../ui/icon/icon';
import { Switch } from '../../ui/switch/switch';

/** Desktop-Navigation (Figma „Sidebar“, 240 px). */
@Component({
  selector: 'tk-sidebar',
  imports: [RouterLink, RouterLinkActive, Icon, Switch],
  templateUrl: './sidebar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Sidebar {
  protected readonly session = inject(SessionService);
  protected readonly theme = inject(ThemeService);
  private readonly modules = inject(AppModulesService);
  protected readonly items = computed(() => withoutHidden(SIDEBAR_ITEMS, this.modules.hidden()));
  protected readonly adminItems = ADMIN_ITEMS;
  protected readonly privacy = PRIVACY_ITEM;
  protected readonly customize = CUSTOMIZE_ITEM;
  /** Verein, Team und Logo kommen aus der Datenbank (SCRUM-181); bis dahin die Angaben des Builds. */
  protected readonly team = inject(CurrentTeam);
  protected readonly season = seasonLabel(new Date());
}

/** Saison beginnt im Juli: Oktober 2026 → „2026 / 27“, März 2027 → „2026 / 27“. */
export function seasonLabel(date: Date): string {
  const start = seasonStartYear(date);
  return `${start} / ${String(start + 1).slice(2)}`;
}
