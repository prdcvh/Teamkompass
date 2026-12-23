/** Wer den Dialog geöffnet hat; nötig, wenn ein Dialog aus einem anderen heraus aufgeht, der dabei schließt. */
const openers = new WeakMap<HTMLDialogElement, HTMLElement>();
let pressed: HTMLElement | null = null;
let listening = false;

/** Safari gibt angetippten Knöpfen keinen Fokus: deshalb den zuletzt gedrückten merken. */
export function trackPresses(): void {
  if (listening) return;
  listening = true;
  document.addEventListener('click', (event) => (pressed = event.target instanceof Element ? event.target.closest<HTMLElement>('button, a[href], [tabindex]') : null), { capture: true, passive: true });
}

/** Vor `showModal()`: Der Browser merkt sich das fokussierte Element und kehrt beim Schließen dorthin zurück. */
export function rememberOpener(dialog: HTMLDialogElement): void {
  if (document.activeElement === document.body && pressed?.isConnected) pressed.focus({ preventScroll: true });
  if (document.activeElement instanceof HTMLElement) openers.set(dialog, document.activeElement);
}

/** Nach `close()`: Steht der auslösende Knopf selbst in einem inzwischen geschlossenen Dialog, gilt dessen Auslöser. */
export function returnFocus(dialog: HTMLDialogElement): void {
  if (document.activeElement && document.activeElement !== document.body) return;
  let target = openers.get(dialog);
  for (let parent = target?.closest('dialog'); parent && !parent.open; parent = target?.closest('dialog')) target = openers.get(parent);
  target?.focus({ preventScroll: true });
}
