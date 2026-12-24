import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ThemeService } from '../../core/device/theme.service';
import { AppMenu } from '../../core/shell/app-menu.service';
import { APP_ITEMS } from '../../core/shell/navigation';
import { CurrentTeam } from '../../core/team/current-team.service';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { PageHead } from '../../ui/page-head/page-head';
import { Switch } from '../../ui/switch/switch';
import { SearchBox } from '../search/search-box';

/** „Mehr“ (SCRUM-318): am Handy alles, was nicht in der Leiste unten steht, mit Suchfeld darüber. Gleiche Gruppen wie die Seitenleiste. */
@Component({
  selector: 'app-more',
  imports: [ListGroup, ListRow, PageHead, RouterLink, SearchBox, Switch],
  templateUrl: './more.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class More {
  protected readonly menu = inject(AppMenu);
  protected readonly theme = inject(ThemeService);
  protected readonly team = inject(CurrentTeam);
  protected readonly appItems = APP_ITEMS;
}
