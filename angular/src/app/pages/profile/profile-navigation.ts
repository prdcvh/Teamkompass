import { DOCUMENT, Location } from '@angular/common';
import { Injectable, computed, effect, inject, linkedSignal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map, of } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { AppModulesService } from '../../core/modules/app-modules.service';
import { PROFILE_VIEWS, type ProfileView, isJumpTarget, tabOf, viewFromAddress } from './profile-areas';

/** Nur für Trainer; andere Rollen kommen gar nicht auf die Profilseite (Route), hier als zweite Sicherung. */
const TRAINER_VIEWS: readonly ProfileView[] = ['verwaltung', 'taktik', 'punkte'];
const PANEL_ID = 'profile-area-panel';

/**
 * Wo man im Spielerprofil steht (SCRUM-326): Spieler und Ansicht, beides in der Adresse (`/profile/p1?bereich=belastung`).
 * Reiter ersetzen den Verlaufseintrag, Unteransichten legen einen an; so führt auch die Zurück-Geste erst zum Reiter.
 */
@Injectable()
export class ProfileNavigation {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly document = inject(DOCUMENT);
  private readonly modules = inject(AppModulesService);
  private readonly session = inject(SessionService);
  private readonly trainer = computed(() => this.session.role() === 'trainer');

  readonly routeId = toSignal(this.route.paramMap.pipe(map((params) => params.get('id') ?? '')), { initialValue: '' });
  /** Gewählter Spieler; eine neue Adresse (Suche, Zurück) gilt immer. Leer = der erste im Kader. */
  readonly playerId = linkedSignal(() => this.routeId());

  private readonly area = toSignal((this.route.queryParamMap ?? of(null)).pipe(map((params) => params?.get('bereich') ?? null)), { initialValue: null });
  private readonly fragment = toSignal(this.route.fragment ?? of(null), { initialValue: null });
  private readonly wanted = linkedSignal(() => viewFromAddress(this.area(), this.fragment()));

  /** Ansichten, die es gerade nicht gibt: ausgeblendetes Modul (SCRUM-479) oder fehlendes Recht. */
  private readonly closed = computed(() => {
    const views: ProfileView[] = this.trainer() ? [] : [...TRAINER_VIEWS];
    if (!this.modules.isVisible('knowledge')) views.push('lernpfade');
    if (!this.modules.isVisible('reifekompass')) views.push('reife');
    if (!this.modules.isVisible('fieldTests')) views.push('feldtests');
    return new Set(views);
  });
  readonly view = computed(() => (this.closed().has(this.wanted()) ? tabOf(this.wanted()) : this.wanted()));
  readonly tab = computed(() => tabOf(this.view()));
  readonly parent = computed(() => PROFILE_VIEWS[this.view()].parent ?? null);

  private last: ProfileView | null = null;
  /** Diese Stelle bekommt nach dem nächsten Wechsel den Fokus; `scroll` holt sie auch ins Bild. */
  private next: { readonly id: string; readonly scroll: boolean } | null = null;
  /** Zu diesem Sprungziel der Adresse wurde schon gesprungen. */
  private jumped = '';

  constructor() {
    effect(() => {
      const view = this.view();
      untracked(() => {
        const before = this.last;
        this.last = view;
        if (before === null || before === view) return;
        const { parent } = PROFILE_VIEWS[view];
        // Zurück aus einer Unteransicht: auf die Zeile, die sie geöffnet hat.
        const back = PROFILE_VIEWS[before].parent === view ? `open-${before}` : '';
        const target = this.next ?? (back ? { id: back, scroll: false } : parent ? { id: PANEL_ID, scroll: false } : null);
        this.next = null;
        if (target) this.focusSoon(target.id, target.scroll);
      });
    });
  }

  isOpen(view: ProfileView): boolean {
    return !this.closed().has(view);
  }

  /** Ansicht öffnen; `target` = id der Stelle darin, zu der gesprungen wird. */
  show(view: ProfileView, target = ''): void {
    const from = this.view();
    if (view === from) return;
    // Der offene Reiter führt aus einer Unteransicht zurück wie „‹“.
    if (view === tabOf(from) && !target) return this.goUp(view);
    const push = PROFILE_VIEWS[view].parent !== undefined;
    if (target) this.next = { id: target, scroll: true };
    this.wanted.set(view);
    this.navigate(view, { push, from, manual: !!target });
  }

  /** „‹ …“: über den Verlauf, wenn man von dort kam (alte Stelle), sonst direkt. */
  goUp(view: ProfileView): void {
    const state = this.location.getState() as { profileFrom?: unknown } | null;
    if (state?.profileFrom === view) return this.location.back();
    const from = this.view();
    this.next = { id: `open-${from}`, scroll: true };
    this.wanted.set(view);
    this.navigate(view, { push: false, from, manual: true });
  }

  choosePlayer(id: string): void {
    const view = this.view();
    this.playerId.set(id);
    this.wanted.set(view);
    void this.router.navigate(['/profile', id], { queryParams: { bereich: view === 'uebersicht' ? null : view }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** Einmal zum Sprungziel der Adresse (`#einwilligung`), sobald das Profil steht. */
  jumpToFragment(): void {
    const fragment = this.fragment();
    const key = `${this.routeId()}#${fragment}`;
    if (key === this.jumped) return;
    this.jumped = key;
    if (isJumpTarget(fragment)) this.focusSoon(fragment, true);
  }

  private navigate(view: ProfileView, how: { push: boolean; from: ProfileView; manual: boolean }): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { bereich: view === 'uebersicht' ? null : view },
      queryParamsHandling: 'merge',
      replaceUrl: !how.push,
      ...(how.push ? { state: { profileFrom: how.from } } : {}),
      ...(how.manual ? { scroll: 'manual' as const } : {}),
    });
  }

  private focusSoon(id: string, scroll: boolean): void {
    setTimeout(() => {
      const target = this.document.getElementById(id);
      if (!target) return;
      if (scroll) target.scrollIntoView?.({ block: 'start' });
      // Wer schon woanders steht (z. B. auf dem Reiter), behält seinen Fokus.
      const active = this.document.activeElement;
      if (!scroll && active && active !== this.document.body) return;
      if (!target.matches('a, button, [tabindex]')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    });
  }
}
