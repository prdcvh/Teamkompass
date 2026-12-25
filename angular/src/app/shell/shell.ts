import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { LayoutService } from '../core/shell/layout.service';
import { SEARCH_PATH } from '../core/shell/navigation';
import { showsNavigation } from '../core/auth/role';
import { SessionService } from '../core/auth/session.service';
import { RsvpService } from '../core/rsvp/rsvp.service';
import { ClubOverviewService } from '../core/club/club-overview.service';
import { ClubComparisonService } from '../core/club/club-comparison.service';
import { ConsentCardService } from '../core/player/consent-card.service';
import { PageOrigin } from '../core/shell/page-origin.service';
import { ScoutPublishService } from '../core/scout/scout-publish.service';
import { Sidebar } from './sidebar/sidebar';
import { TabBar } from './tab-bar/tab-bar';

/**
 * Rahmen um alle Seiten. Es gibt genau ein Router-Outlet: Desktop ergänzt eine Sidebar, Handy
 * eine Tab-Leiste. So bleibt die Seite beim Wechsel der Variante bestehen.
 * Spieler und Eltern haben dieselben Leisten mit ihren fünf Bereichen (SCRUM-328). Medizin und Scouts haben keine
 * Navigation (nur ihre eine Ansicht, Figma 01c/01d).
 */
@Component({
  selector: 'tk-shell',
  imports: [RouterOutlet, Sidebar, TabBar],
  host: { '(document:keydown)': 'onKey($event)' },
  templateUrl: './shell.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shell {
  private readonly router = inject(Router);
  private readonly session = inject(SessionService);
  private readonly layout = inject(LayoutService);

  constructor() {
    // Merkt sich von Anfang an, woher man kommt („‹ Kader“ in der Kopfzeile, SCRUM-317).
    inject(PageOrigin);
    // Hält als Trainer die Scout-Sicht aktuell (SCRUM-170); für andere Rollen tut der Dienst nichts.
    inject(ScoutPublishService);
    // Zu-/Absagen (SCRUM-205): Trainer übernehmen Absagen in die Bewertung, solange die App offen ist; Spieler/Eltern
    // lesen ihre eigenen Rückmeldungen. Für Medizin und Scouts tut der Dienst nichts.
    inject(RsvpService);
    // Einwilligung (SCRUM-245): Trainer pflegen die bereinigten Spielerkarten für widerrufene Einwilligungen.
    inject(ConsentCardService);
    // Vereinsübersicht (SCRUM-183): Trainer pflegen die Kurzfassung des Kaders für den Vereinsadmin.
    inject(ClubOverviewService);
    // Vereinsvergleich (SCRUM-197): Trainer pflegen die Kurzfassung ihres Teams für die anderen Teams des Vereins.
    inject(ClubComparisonService);
  }

  protected readonly variant = computed<'desktop' | 'mobile' | 'focused'>(() => {
    if (!showsNavigation(this.session.role())) return 'focused';
    return this.layout.isMobile() ? 'mobile' : 'desktop';
  });

  /** Strg/⌘ + K öffnet die Suche (nur für Trainer; Spieler, Eltern und Medizin haben keine Suche). */
  protected onKey(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
    if (this.session.role() !== 'trainer') return;
    event.preventDefault();
    void this.router.navigateByUrl(SEARCH_PATH);
  }
}
