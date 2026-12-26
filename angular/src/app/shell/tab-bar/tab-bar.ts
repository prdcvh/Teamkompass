import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { reducedMotion } from '../../core/motion/reduced-motion';
import { AppMenu } from '../../core/shell/app-menu.service';
import { Icon } from '../../ui/icon/icon';

/** Handy-Navigation (Figma „Tab Bar“): vier Hauptbereiche und „Mehr“ (SCRUM-318), für Spieler und Eltern fünf Bereiche (SCRUM-328). */
@Component({
  selector: 'tk-tab-bar',
  imports: [RouterLink, Icon],
  templateUrl: './tab-bar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TabBar {
  protected readonly menu = inject(AppMenu);

  /** Tipp auf den Bereich, in dem man schon ist: an den Anfang der Seite (SCRUM-317). */
  protected again(path: string): void {
    if (this.menu.path() !== path) return;
    window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
}
