/**
 * Hält Blatt, Aktionsleiste und aktives Feld über der Bildschirmtastatur (SCRUM-316). Die Tastatur verkleinert nur den
 * sichtbaren Bereich (`visualViewport`), nicht die Seite; dialog.css liest die beiden Maße. Liefert die Abmeldung.
 */
export function followKeyboard(dialog: HTMLElement, panel: HTMLElement): () => void {
  const viewport = window.visualViewport;
  const reveal = (): void => revealField(panel);
  const update = (): void => {
    // Mit zwei Fingern vergrößert: Der Ausschnitt ist klein, aber keine Tastatur offen.
    if (!viewport || viewport.scale > 1.05) return;
    const hidden = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    dialog.style.setProperty('--tk-keyboard', `${Math.round(hidden)}px`);
    dialog.style.setProperty('--tk-visible', `${Math.round(viewport.height)}px`);
    reveal();
  };
  update();
  viewport?.addEventListener('resize', update);
  viewport?.addEventListener('scroll', update);
  panel.addEventListener('focusin', reveal);
  return () => {
    viewport?.removeEventListener('resize', update);
    viewport?.removeEventListener('scroll', update);
    panel.removeEventListener('focusin', reveal);
  };
}

/** Scrollt nur den Inhalt des Blatts, bis das aktive Feld zwischen Kopfzeile und Aktionsleiste steht. */
function revealField(panel: HTMLElement): void {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !field.matches('input, select, textarea') || field.closest('.panel') !== panel) return;
  const gap = 8;
  const box = field.getBoundingClientRect();
  const top = (panel.querySelector(':scope > header') ?? panel).getBoundingClientRect().bottom + gap;
  const bar = [...panel.querySelectorAll<HTMLElement>('menu, .actions, .confirm-actions')]
    .filter((el) => el.closest('.panel') === panel && getComputedStyle(el).position === 'sticky')
    .at(-1);
  const bottom = (bar ? bar.getBoundingClientRect().top : panel.getBoundingClientRect().bottom) - gap;
  // Zu hohes Feld (langer Text): Anfang zeigen.
  if (box.top < top || box.height > bottom - top) panel.scrollTop += box.top - top;
  else if (box.bottom > bottom) panel.scrollTop += box.bottom - bottom;
}
