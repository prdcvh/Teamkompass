import { DOCUMENT, DestroyRef, Injectable, inject } from '@angular/core';

/** Alles, was auf einen Tipp reagiert. Ein <label> zählt nur mit Schalter, Haken oder Dateiauswahl darin. */
const PRESSABLE = 'button, a[href], summary, label, [role="button"], input:is([type="checkbox"], [type="radio"])';
/** Weiter bewegt ist es kein Tipp mehr, sondern Scrollen oder Ziehen; der Browser löst dann auch nichts aus. */
const SLOP_PX = 10;
/** Auch ein sehr kurzer Tipp soll zu sehen sein. */
const MIN_VISIBLE_MS = 100;

interface Press {
  readonly targets: readonly Element[];
  readonly x: number;
  readonly y: number;
  readonly touch: boolean;
  readonly since: number;
}

/**
 * Gedrückter Zustand für die ganze App (SCRUM-315): Beim Aufsetzen des Fingers bekommt das Bedienelement `data-pressed`, beim
 * Loslassen, Wegziehen oder Scrollen verliert es ihn. Aussehen: styles/motion.css bzw. der jeweilige Baustein.
 *
 * Bewusst nicht `:active`: iPhones setzen das nur, wenn die Seite auf Berührungen hört, Android erst nach etwa einer
 * Zehntelsekunde, und beim Wegziehen bliebe es stehen, obwohl beim Loslassen nichts mehr passiert.
 */
@Injectable({ providedIn: 'root' })
export class PressFeedback {
  private readonly document = inject(DOCUMENT);
  /** Je Finger ein Eintrag (Live-Modus mit zwei Daumen), dazu einer für die Tastatur. */
  private readonly presses = new Map<number | 'key', Press>();
  private readonly timers = new Map<Element, ReturnType<typeof setTimeout>>();

  constructor() {
    const listeners = new AbortController();
    const options = { capture: true, passive: true, signal: listeners.signal };
    const on = <K extends keyof DocumentEventMap>(type: K, run: (event: DocumentEventMap[K]) => void) => this.document.addEventListener(type, run, options);
    on('pointerdown', (event) => event.button === 0 && this.down(event.pointerId, this.targetOf(event), event));
    on('pointermove', (event) => this.move(event));
    on('pointerup', (event) => this.release(event.pointerId));
    on('pointercancel', (event) => this.release(event.pointerId, true));
    on('keydown', (event) => !event.repeat && (event.key === ' ' || event.key === 'Enter') && this.down('key', event.target));
    on('keyup', () => this.release('key'));
    this.document.defaultView?.addEventListener('blur', () => this.releaseAll(), { signal: listeners.signal });
    inject(DestroyRef).onDestroy(() => {
      listeners.abort();
      this.releaseAll();
    });
  }

  /** Mitten im Seitenwechsel meldet der Browser nur `<html>`; der Wechsel ist dann schon beendet (page-transitions.service.ts). */
  private targetOf(event: PointerEvent): EventTarget | null {
    return event.target === this.document.documentElement ? this.document.elementFromPoint(event.clientX, event.clientY) : event.target;
  }

  private down(id: number | 'key', target: EventTarget | null, event?: PointerEvent): void {
    this.release(id, true);
    const targets = pressable(target);
    if (!targets.length) return;
    this.presses.set(id, { targets, x: event?.clientX ?? 0, y: event?.clientY ?? 0, touch: event?.pointerType !== 'mouse', since: performance.now() });
    this.show(targets);
  }

  private move(event: PointerEvent): void {
    const press = this.presses.get(event.pointerId);
    if (!press) return;
    if (press.touch) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > SLOP_PX) this.release(event.pointerId, true);
      return;
    }
    // Maus: weg und wieder zurück löst beim Loslassen aus, also folgt auch die Anzeige.
    const inside = press.targets.some((target) => event.target instanceof Node && target.contains(event.target));
    if (inside) this.show(press.targets);
    else this.hide(press.targets);
  }

  private release(id: number | 'key', now = false): void {
    const press = this.presses.get(id);
    if (!press) return;
    this.presses.delete(id);
    const rest = MIN_VISIBLE_MS - (performance.now() - press.since);
    if (now || rest <= 0) return this.hide(press.targets);
    // Schon weggezogen: nicht noch einmal aufleuchten lassen.
    for (const target of press.targets) if (target.hasAttribute('data-pressed')) this.timers.set(target, setTimeout(() => this.hide([target]), rest));
  }

  private releaseAll(): void {
    for (const id of [...this.presses.keys()]) this.release(id, true);
  }

  private show(targets: readonly Element[]): void {
    for (const target of targets) {
      clearTimeout(this.timers.get(target));
      this.timers.delete(target);
      target.setAttribute('data-pressed', '');
    }
  }

  private hide(targets: readonly Element[]): void {
    for (const target of targets) {
      clearTimeout(this.timers.get(target));
      this.timers.delete(target);
      target.removeAttribute('data-pressed');
    }
  }
}

/** Das getroffene Bedienelement, bei einer Zeile mit Schalter auch der Schalter; leer, wenn es gerade nicht bedienbar ist. */
function pressable(target: EventTarget | null): Element[] {
  const hit = target instanceof Element ? target.closest(PRESSABLE) : null;
  // Direkt auf den Schalter getippt: Die Zeile darum gehört dazu.
  const element = hit instanceof HTMLInputElement ? (hit.closest('label') ?? hit) : hit;
  if (!element || element.matches(':disabled, [aria-disabled="true"]')) return [];
  if (!(element instanceof HTMLLabelElement)) return [element];
  const control = element.control;
  const taps = control instanceof HTMLInputElement && ['checkbox', 'radio', 'file'].includes(control.type) && !control.disabled;
  return taps ? [element, control] : [];
}
