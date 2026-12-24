import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { reducedMotion } from '../../core/motion/reduced-motion';
import { AppMenu } from '../../core/shell/app-menu.service';
import { MORE_PATH, type NavItem } from '../../core/shell/navigation';
import { Icon } from '../../ui/icon/icon';

const MORE: NavItem = { path: MORE_PATH, label: 'Mehr', icon: 'more' };

/** Handy-Navigation (Figma „Tab Bar“): vier Hauptbereiche und die Seite „Mehr“ (SCRUM-318). */
@Component({
  selector: 'tk-tab-bar',
  imports: [RouterLink, Icon],
  templateUrl: './tab-bar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TabBar {
  protected readonly menu = inject(AppMenu);
  protected readonly items = computed(() => [...this.menu.tabs(), MORE]);

  /** Tipp auf den Bereich, in dem man schon ist: an den Anfang der Seite (SCRUM-317). */
  protected again(path: string): void {
    if (this.menu.path() !== path) return;
    window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
}
