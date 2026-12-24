import { Location } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';
import { NavigationCancel, NavigationCancellationCode, NavigationEnd, NavigationError, NavigationStart, Router } from '@angular/router';
import { isBarrier, isOutside, pageLabel, pageOf, pathOf } from './navigation';

/** Ziel von „‹ …“ in der Kopfzeile. `steps` = so viele Schritte im Verlauf zurück; 0 = dort war man in der App noch nicht. */
export interface BackTarget {
  readonly url: string;
  readonly label: string;
  readonly steps: number;
}

interface Visit {
  readonly id: number;
  readonly url: string;
}

/**
 * Merkt sich im Arbeitsspeicher, über welche Seiten man gekommen ist, damit „Zurück“ die Herkunft nennt (SCRUM-317).
 * Ohne Herkunft (Seite über einen Link geöffnet oder neu geladen) führt „Zurück“ zur übergeordneten Seite.
 */
@Injectable({ providedIn: 'root' })
export class PageOrigin {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  /** Gleiche Reihenfolge wie im Verlauf des Browsers; `index` ist die Stelle, an der man steht. */
  private readonly trail = signal<{ readonly visits: readonly Visit[]; readonly index: number }>({ visits: [], index: -1 });
  /** Zurück/Vor im Browser: Kennung des Eintrags, zu dem er springt. */
  private restored: number | null = null;
  /** Der laufende Sprung im Verlauf kommt von „‹“ in der App, nicht vom Browser oder einer Wischgeste. */
  private jumping = false;

  constructor() {
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        if (event.navigationTrigger !== 'imperative') this.restored = event.restoredState?.navigationId ?? -1;
        else if (this.restored === null) this.jumping = false;
      } else if (event instanceof NavigationCancel) {
        // Leitet eine Zugangsprüfung um, gilt der Sprung weiter für die neue Seite.
        if (event.code !== NavigationCancellationCode.Redirect) {
          this.restored = null;
          this.jumping = false;
        }
      } else if (event instanceof NavigationError) {
        this.restored = null;
        this.jumping = false;
      } else if (event instanceof NavigationEnd) {
        this.record({ id: event.id, url: event.urlAfterRedirects });
      }
    });
  }

  get ownJump(): boolean {
    return this.jumping;
  }

  /** Während eines Sprungs im Verlauf: so viele Einträge vor (+) oder zurück (−); `null`, wenn das Ziel unbekannt ist. */
  pendingSteps(): number | null {
    const { visits, index } = this.trail();
    const at = visits.findIndex((visit) => visit.id === this.restored);
    return at < 0 ? null : at - index;
  }

  /** Muss in einem reaktiven Zusammenhang gelesen werden, dann folgt das Ziel dem Verlauf. */
  target(parent: string): BackTarget {
    const { visits, index } = this.trail();
    const here = visits.at(index);
    if (here && index >= 0) {
      for (let i = index - 1; i >= 0; i--) {
        const path = pathOf(visits[i].url);
        if (isBarrier(path)) break;
        if (isOutside(path) || pageOf(visits[i].url) === pageOf(here.url)) continue;
        return { url: visits[i].url, label: pageLabel(path), steps: index - i };
      }
    }
    return { url: parent, label: pageLabel(parent), steps: 0 };
  }

  /** Zur Herkunft zurück (dort steht man wieder an der alten Stelle), sonst zur übergeordneten Seite. */
  go(target: BackTarget): void {
    this.jumping = target.steps > 0;
    if (target.steps > 0) this.location.historyGo(-target.steps);
    else void this.router.navigateByUrl(target.url, { replaceUrl: true });
  }

  private record(visit: Visit): void {
    const { visits, index } = this.trail();
    const restored = this.restored;
    this.restored = null;
    this.jumping = false;
    if (restored !== null) {
      const at = visits.findIndex((entry) => entry.id === restored);
      // Unbekannter Eintrag (z. B. von vor dem Neuladen): Verlauf neu beginnen statt ein falsches Ziel zu nennen.
      if (at < 0) this.trail.set({ visits: [visit], index: 0 });
      else this.trail.set({ visits: visits.map((entry, i) => (i === at ? visit : entry)), index: at });
      return;
    }
    // Wie der Router selbst: gleiche Adresse oder `replaceUrl` ersetzt den Eintrag, sonst kommt einer dazu.
    const replaces = index >= 0 && (visits[index].url === visit.url || !!this.router.currentNavigation()?.extras.replaceUrl);
    const kept = visits.slice(0, replaces ? index : index + 1);
    this.trail.set({ visits: [...kept, visit], index: kept.length });
  }
}
