import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { SessionService } from '../auth/session.service';
import { RegistrationApi } from '../firebase/registration.api';
import { groupsWithoutHidden, withoutHidden } from '../modules/app-modules';
import { AppModulesService } from '../modules/app-modules.service';
import { APP_ITEMS, CLUB_PATH, MEMBER_TABS, MORE_GROUPS, MORE_PATH, type NavItem, TAB_ITEMS, activePath, activeTab } from './navigation';
import { isMember } from '../auth/role';

const MORE: NavItem = { path: MORE_PATH, label: 'Mehr', icon: 'more' };

/**
 * Was die angemeldete Person gerade im Menü sieht (SCRUM-318), einmal für Tab-Leiste, „Mehr“, Seitenleiste und Suche:
 * Trainer ohne ausgeblendete Module (SCRUM-479), „Verein“ nur für Vereinsadmins; Spieler und Eltern nur ihre fünf Bereiche
 * (SCRUM-328). Reine Anzeige – Rechte prüfen Guards und Regeln.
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
  readonly activeTab = computed(() => (this.member() ? this.active() : activeTab(this.url())));

  /** Spieler oder Eltern: das Menü mit fünf Bereichen statt des Trainer-Menüs. */
  readonly member = computed(() => isMember(this.session.role()));
  private readonly trainerUid = computed(() => (this.session.role() === 'trainer' ? this.session.uid() : null));
  /** Konto, für das feststeht, dass es Vereinsadmin ist. */
  private readonly clubAdmin = signal<string | null>(null);

  /** Hauptbereiche; bei Spielern und Eltern gibt es darüber hinaus nichts, also auch kein „Mehr“. */
  readonly tabs = computed<readonly NavItem[]>(() => (this.member() ? MEMBER_TABS : withoutHidden(TAB_ITEMS, this.hidden())));
  /** Einträge der Leiste unten am Handy. */
  readonly bar = computed<readonly NavItem[]>(() => (this.member() ? MEMBER_TABS : [...this.tabs(), MORE]));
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
