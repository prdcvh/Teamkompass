import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { SessionService } from '../auth/session.service';
import { RegistrationApi } from '../firebase/registration.api';
import { groupsWithoutHidden, withoutHidden } from '../modules/app-modules';
import { AppModulesService } from '../modules/app-modules.service';
import { APP_ITEMS, CLUB_PATH, MORE_GROUPS, type NavItem, TAB_ITEMS, activePath, activeTab } from './navigation';

/**
 * Was der angemeldete Trainer gerade im Menü sieht (SCRUM-318), einmal für Tab-Leiste, „Mehr“, Seitenleiste und Suche:
 * ohne ausgeblendete Module (SCRUM-479), „Verein“ nur für Vereinsadmins. Reine Anzeige – Rechte prüfen Guards und Regeln.
 */
@Injectable({ providedIn: 'root' })
export class AppMenu {
  private readonly router = inject(Router);
  private readonly session = inject(SessionService);
  private readonly registration = inject(RegistrationApi);
  private readonly hidden = inject(AppModulesService).hidden;

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** Adresse der offenen Seite ohne Angaben dahinter. */
  readonly path = computed(() => this.url().split(/[?#]/)[0]);
  /** Menüeintrag und Tab, zu denen sie gehört. */
  readonly active = computed(() => activePath(this.url()));
  readonly activeTab = computed(() => activeTab(this.url()));

  private readonly trainerUid = computed(() => (this.session.role() === 'trainer' ? this.session.uid() : null));
  /** Konto, für das feststeht, dass es Vereinsadmin ist. */
  private readonly clubAdmin = signal<string | null>(null);

  readonly tabs = computed(() => withoutHidden(TAB_ITEMS, this.hidden()));
  readonly groups = computed(() => {
    const uid = this.trainerUid();
    const isAdmin = uid !== null && this.clubAdmin() === uid;
    const groups = isAdmin ? MORE_GROUPS : MORE_GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => item.path !== CLUB_PATH) }));
    return groupsWithoutHidden(groups, this.hidden());
  });
  /** Alle sichtbaren Bereiche, für die Suche. */
  readonly areas = computed<readonly NavItem[]>(() => [...this.tabs(), ...this.groups().flatMap((group) => group.items), ...APP_ITEMS]);

  constructor() {
    effect(() => {
      const uid = this.trainerUid();
      if (uid) void this.checkClubAdmin(uid);
    });
  }

  private async checkClubAdmin(uid: string): Promise<void> {
    try {
      const clubs = await this.registration.readMyAdminClubIds(uid);
      this.clubAdmin.set(clubs.length > 0 ? uid : null);
    } catch (error) {
      // Offline oder nicht erlaubt: „Verein“ bleibt aus dem Menü, die Vereinsübersicht selbst ist davon nicht betroffen.
      console.warn(error);
    }
  }
}
