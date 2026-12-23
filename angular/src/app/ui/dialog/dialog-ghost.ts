import { SheetMotion } from './sheet-motion';

const FADE_MS = 160;

/**
 * Bild des Dialogs für das Ausblenden (SCRUM-316). Schließt der Aufrufer (Speichern, Abbrechen, Link), ist der Dialog
 * sofort zu: Fokus und Seite sind frei, der Inhalt darf sich ändern. Sichtbar fährt nur diese Kopie hinaus.
 * Ohne Popover-Unterstützung des Browsers entfällt die Bewegung.
 */
export class DialogGhost {
  private readonly element: HTMLDialogElement;
  private readonly scrolled: [number, number][];

  /** Vor der Änderung des Inhalts aufrufen; `null`, wenn der Browser keine Kopie zeigen kann. */
  static of(dialog: HTMLDialogElement): DialogGhost | null {
    return dialog.open && typeof dialog.showPopover === 'function' ? new DialogGhost(dialog) : null;
  }

  private constructor(dialog: HTMLDialogElement) {
    const ghost = dialog.cloneNode(true) as HTMLDialogElement;
    const parts = [...ghost.querySelectorAll('*')];
    const originals = [...dialog.querySelectorAll('*')];
    this.scrolled = originals.flatMap((el, i): [number, number][] => (el.scrollTop > 0 ? [[i, el.scrollTop]] : []));
    originals.forEach((el, i) => {
      if (el instanceof HTMLSelectElement) (parts[i] as HTMLSelectElement).selectedIndex = el.selectedIndex;
    });
    // Doppelte ids und gleichnamige Radio-Gruppen würden das Original stören.
    for (const el of [ghost, ...parts]) for (const name of ['id', 'name', 'for', 'autofocus']) el.removeAttribute(name);
    ghost.removeAttribute('open');
    ghost.setAttribute('popover', 'manual');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    ghost.style.width = `${dialog.offsetWidth}px`;
    ghost.style.height = `${dialog.offsetHeight}px`;
    this.element = ghost;
  }

  /** Zeigt die Kopie an der Stelle des Dialogs und lässt sie hinausfahren (`from` = Ort des Blatts) oder ausblenden. */
  leave(host: HTMLElement, from: number | null): void {
    const ghost = this.element;
    host.append(ghost);
    ghost.showPopover();
    const parts = ghost.querySelectorAll('*');
    for (const [index, top] of this.scrolled) parts[index].scrollTop = top;
    if (from === null) {
      const fade = [{ opacity: 1 }, { opacity: 0 }];
      ghost.animate(fade, { duration: FADE_MS, fill: 'forwards', pseudoElement: '::backdrop' });
      ghost.animate(fade, { duration: FADE_MS, fill: 'forwards' }).finished.then(() => ghost.remove(), () => ghost.remove());
      return;
    }
    const motion = new SheetMotion(ghost);
    motion.set(from);
    motion.springTo(motion.measure(), { done: () => ghost.remove() });
  }
}
