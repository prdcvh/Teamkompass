import { Injectable, inject } from '@angular/core';
import { Router, type ViewTransitionInfo } from '@angular/router';
import { LayoutService } from '../shell/layout.service';
import { PageOrigin } from '../shell/page-origin.service';
import { pageMove, type PageMove } from './page-move';

/**
 * Seitenwechsel mit Bewegung (SCRUM-315): Der Router startet den Übergang (`withViewTransitions`), hier wird nur die Richtung
 * bestimmt und als `data-page-move` an `<html>` geschrieben; wie es aussieht, steht in styles/motion.css. Browser ohne
 * View Transitions wechseln wie bisher sofort.
 *
 * Während des Wechsels liegen Bilder über der Seite und fangen jede Berührung ab. Darum endet der Wechsel, sobald jemand tippt
 * oder klickt, und der Tipp gilt schon der neuen Seite. Die Tastatur erreicht die neue Seite ohnehin sofort.
 *
 * Zurück-Wischgeste des iPhones: Safari zeigt dabei schon seine eigene Bewegung und meldet das (`hasUAVisualTransition`);
 * der Router startet dann gar keinen Übergang. Zur Sicherheit gibt es in Browsern von Apple für Sprünge im Verlauf, die
 * nicht von unserem „‹“ kommen, nie einen: Dort ist es praktisch immer die Geste, z. B. auch in der installierten App.
 */
@Injectable({ providedIn: 'root' })
export class PageTransitions {
  private readonly router = inject(Router);
  private readonly origin = inject(PageOrigin);
  private readonly layout = inject(LayoutService);
  private latest: ViewTransitionInfo['transition'] | null = null;
  private click = new AbortController();

  constructor() {
    // Am Fenster, also vor allen anderen: Danach finden sie unter dem Finger schon die neue Seite.
    window.addEventListener('pointerdown', (event) => this.interrupt(event), { capture: true });
  }

  start({ transition }: Pick<ViewTransitionInfo, 'transition'>): void {
    const root = document.documentElement;
    const move = this.move();
    this.latest = transition;
    delete root.dataset['pageMove'];
    if (move === 'none') {
      transition.skipTransition();
      return;
    }
    root.dataset['pageMove'] = move;
    const finish = () => {
      // Ein neuer Wechsel bricht den laufenden ab; dessen Ende darf die Richtung des neuen nicht löschen.
      if (this.latest !== transition) return;
      this.latest = null;
      delete root.dataset['pageMove'];
    };
    transition.finished.then(finish, finish);
  }

  private interrupt(event: PointerEvent): void {
    this.click.abort();
    if (!this.latest) return;
    this.latest.skipTransition();
    if (event.target !== document.documentElement) return;
    const pressed = controlAt(event);
    // Der Browser hat das Aufsetzen dem Bild zugeordnet. Bei der Maus (beim Finger nicht) geht deshalb auch der Klick dorthin.
    this.click = new AbortController();
    window.addEventListener(
      'click',
      (click) => {
        const control = controlAt(click);
        if (click.target !== document.documentElement || !control || (pressed && pressed !== control)) return;
        control.focus({ preventScroll: true });
        control.click();
      },
      { capture: true, once: true, signal: this.click.signal },
    );
  }

  private move(): PageMove {
    const navigation = this.router.currentNavigation();
    const from = navigation?.previousNavigation?.finalUrl;
    if (!navigation || !from) return 'none';
    const jumped = navigation.trigger !== 'imperative';
    if (jumped && !this.origin.ownJump && isAppleBrowser()) return 'none';
    return pageMove({
      from: from.toString(),
      to: (navigation.finalUrl ?? navigation.extractedUrl).toString(),
      steps: jumped ? this.origin.pendingSteps() : null,
      replaced: !jumped && !!navigation.extras.replaceUrl,
      sidebar: !this.layout.isMobile(),
    });
  }
}

function controlAt({ clientX, clientY }: MouseEvent): HTMLElement | null {
  return document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('a, button, label, summary, input, select, textarea') ?? null;
}

/** Safari und alle Browser auf iPhone und iPad (dort steckt immer Safari darunter). */
function isAppleBrowser(): boolean {
  return navigator.vendor.startsWith('Apple');
}
