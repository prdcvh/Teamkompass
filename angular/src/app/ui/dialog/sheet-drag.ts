import { SpringState } from '../../core/motion/spring';
import { SheetMotion } from './sheet-motion';
import { DragSample, fingerOffset, releaseVelocity, sheetOffset } from './sheet-physics';

/** Ab diesem Weg steht fest, ob der Finger senkrecht oder seitlich zieht. */
const DECIDE_PX = 3;
/** So weit vom Ziel entfernt gilt das Blatt als „in Bewegung“ und lässt sich überall sofort greifen. */
const IN_FLIGHT_PX = 8;

/**
 * Ziehen am Blatt (SCRUM-316). Kopfzeile mit Griff: Pointer Events mit Capture, das Blatt folgt ab der ersten Bewegung.
 * Inhalt (nur Touch): Ziehen scrollt zuerst den Inhalt; erst wenn er ganz oben steht, folgt das Blatt. Dafür braucht es
 * Touch-Events – ein vom Browser begonnenes Scrollen beendet die Pointer Events, und nur `touchmove` lässt sich verhindern.
 */
export class SheetDrag {
  private mode: 'idle' | 'pending' | 'scroll' | 'drag' = 'idle';
  private pointer: number | null = null;
  private start = { x: 0, y: 0 };
  private lastY = 0;
  private grabbedAt = 0;
  private target: Element | null = null;
  private samples: DragSample[] = [];

  constructor(
    private readonly dialog: HTMLDialogElement,
    private readonly panel: HTMLElement,
    private readonly motion: SheetMotion,
    private readonly enabled: () => boolean,
    private readonly released: (state: SpringState) => void,
  ) {
    const header = panel.querySelector<HTMLElement>(':scope > header');
    header?.addEventListener('pointerdown', (event) => this.pointerDown(event, header));
    header?.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.pointer) this.follow(event.clientY, event.timeStamp);
    });
    for (const type of ['pointerup', 'pointercancel'] as const) {
      header?.addEventListener(type, (event) => {
        if (event.pointerId === this.pointer) this.drop(event.timeStamp);
      });
    }
    panel.addEventListener('touchstart', (event) => this.touchStart(event), { passive: true });
    panel.addEventListener('touchmove', (event) => this.touchMove(event), { passive: false });
    for (const type of ['touchend', 'touchcancel'] as const) panel.addEventListener(type, (event) => this.touchEnd(event));
  }

  get dragging(): boolean {
    return this.mode === 'drag';
  }

  /** Bricht das Ziehen ab, ohne etwas zu entscheiden (der Aufrufer hat geschlossen). */
  cancel(): void {
    this.mode = 'idle';
    this.pointer = null;
    this.dialog.removeAttribute('data-dragging');
  }

  private pointerDown(event: PointerEvent, header: HTMLElement): void {
    if (!this.enabled() || this.mode === 'drag' || event.button !== 0) return;
    if ((event.target as Element).closest('button, a, input, dialog') !== this.dialog) return;
    header.setPointerCapture(event.pointerId);
    this.pointer = event.pointerId;
    this.grab(event.clientY, event.timeStamp);
  }

  private touchStart(event: TouchEvent): void {
    if (this.mode === 'drag') return;
    this.mode = 'idle';
    const target = event.target as Element;
    if (!this.enabled() || event.touches.length !== 1 || !this.isDraggable(target)) return;
    const { clientX: x, clientY: y } = event.touches[0];
    this.target = target;
    this.start = { x, y };
    this.lastY = y;
    this.mode = 'pending';
    if (this.motion.running && Math.abs(this.motion.value) > IN_FLIGHT_PX) this.grab(y, event.timeStamp);
  }

  private touchMove(event: TouchEvent): void {
    if (this.pointer !== null) {
      // Kopfzeile: Die Pointer Events bewegen das Blatt; der Browser soll daraus keinen eigenen Schwung machen.
      if (event.cancelable) event.preventDefault();
      return;
    }
    if (this.mode === 'idle') return;
    if (event.touches.length > 1) {
      if (this.mode === 'drag') this.drop(event.timeStamp);
      this.mode = 'idle';
      return;
    }
    const { clientX: x, clientY: y } = event.touches[0];
    if (this.mode === 'pending') this.decide(x - this.start.x, y - this.start.y);
    else if (this.mode === 'scroll' && y > this.lastY && this.atTop()) this.mode = 'drag';
    if (this.mode === 'drag') {
      if (event.cancelable) event.preventDefault();
      if (!this.dialog.hasAttribute('data-dragging')) this.grab(y, event.timeStamp);
      this.follow(y, event.timeStamp);
    }
    this.lastY = y;
  }

  private touchEnd(event: TouchEvent): void {
    if (this.pointer !== null) return;
    if (this.mode === 'drag') this.drop(event.timeStamp);
    this.mode = 'idle';
  }

  private decide(dx: number, dy: number): void {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < DECIDE_PX) return;
    if (Math.abs(dx) > Math.abs(dy)) this.mode = 'idle';
    else if (dy > 0 ? this.atTop() : !this.canScroll()) this.mode = 'drag';
    else this.mode = 'scroll';
  }

  /** Eigene Gesten behalten Vorrang: Schieberegler und das Feld, in dem gerade geschrieben wird (Textmarke, Auswahl). */
  private isDraggable(target: Element): boolean {
    if (target.closest('dialog') !== this.dialog || target.closest('header')?.parentElement === this.panel) return false;
    if (target instanceof HTMLInputElement && target.type === 'range') return false;
    return !(target === document.activeElement && target.matches('input, textarea'));
  }

  /** Alles, was zwischen Finger und Blatt scrollen kann (z. B. eine Liste im Inhalt), innen zuerst. */
  private *scrollers(): Generator<Element> {
    for (let el = this.target; el; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) yield el;
      if (el === this.panel) return;
    }
  }

  private atTop(): boolean {
    return [...this.scrollers()].every((el) => el.scrollTop <= 0);
  }

  private canScroll(): boolean {
    return !this.scrollers().next().done;
  }

  private grab(y: number, time: number): void {
    this.motion.stop();
    this.motion.measure();
    this.mode = 'drag';
    this.dialog.setAttribute('data-dragging', '');
    this.grabbedAt = y - fingerOffset(this.motion.value, this.motion.travel);
    this.samples = [{ value: this.motion.value, time }];
  }

  private follow(y: number, time: number): void {
    const value = sheetOffset(y - this.grabbedAt, this.motion.travel);
    this.motion.set(value);
    this.samples = [...this.samples.slice(-15), { value, time }];
  }

  private drop(time: number): void {
    const velocity = releaseVelocity(this.samples, time);
    this.cancel();
    this.released({ value: this.motion.value, velocity });
  }
}
