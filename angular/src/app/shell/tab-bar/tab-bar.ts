import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TAB_ITEMS } from '../../core/shell/navigation';
import { Icon } from '../../ui/icon/icon';

/** Handy-Navigation (Figma „Tab Bar“): vier Bereiche plus „Mehr“. */
@Component({
  selector: 'tk-tab-bar',
  imports: [RouterLink, RouterLinkActive, Icon],
  templateUrl: './tab-bar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TabBar {
  /** True, solange ein Bereich aus dem „Mehr“-Sheet aktiv ist. */
  readonly moreActive = input(false);
  readonly moreRequested = output<void>();
  protected readonly items = TAB_ITEMS;
  private readonly router = inject(Router);

  /** Tipp auf den Bereich, in dem man schon ist: an den Anfang der Seite (SCRUM-317). */
  protected again(path: string): void {
    if (this.router.url.split(/[?#]/)[0] !== path) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
  }
}
