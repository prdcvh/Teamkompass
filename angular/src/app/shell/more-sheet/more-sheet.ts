import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { CurrentTeam } from '../../core/team/current-team.service';
import { RouterLink } from '@angular/router';
import { groupsWithoutHidden } from '../../core/modules/app-modules';
import { AppModulesService } from '../../core/modules/app-modules.service';
import { CUSTOMIZE_ITEM, MORE_GROUPS, PRIVACY_ITEM } from '../../core/shell/navigation';
import { ThemeService } from '../../core/device/theme.service';
import { Dialog } from '../../ui/dialog/dialog';
import { Icon } from '../../ui/icon/icon';
import { Switch } from '../../ui/switch/switch';

/** Figma „07 Mehr (Overlay)“: weitere Bereiche, Verwaltung und App-Einstellungen. */
@Component({
  selector: 'tk-more-sheet',
  imports: [Dialog, Icon, RouterLink, Switch],
  templateUrl: './more-sheet.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MoreSheet {
  readonly open = input(false);
  readonly closed = output<void>();

  protected readonly theme = inject(ThemeService);
  protected readonly team = inject(CurrentTeam);
  private readonly modules = inject(AppModulesService);
  protected readonly groups = computed(() => groupsWithoutHidden(MORE_GROUPS, this.modules.hidden()));
  protected readonly privacy = PRIVACY_ITEM;
  protected readonly customize = CUSTOMIZE_ITEM;
}
