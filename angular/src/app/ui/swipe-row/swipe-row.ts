import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, input, viewChild } from '@angular/core';
import { SPRING_DEFAULT, SPRING_MOMENTUM, type SpringState, springAt, springSettled } from '../../core/motion/spring';
import { type DragSample, releaseVelocity } from '../dialog/sheet-physics';
import { Icon } from '../icon/icon';
import { Menu, type MenuItem } from '../menu/menu';
import { DECIDE_PX, EDGE_PX, swipeIntent, swipeOpens, swipeShift } from './swipe-physics';

const LONG_PRESS_MS = 500;
/** Es ist höchstens eine Zeile offen. */
let closeOpenRow: (() => void) | null = null;

/**
 * Zeile mit Wisch-Aktionen (SCRUM-325): Nach links gewischt legt sie bis zu zwei Aktionen frei. Die Zeile folgt dem Finger und
 * rastet ein oder federt zurück; senkrechtes Scrollen und die Zurück-Geste am linken Rand bleiben unberührt. Tippen auf die
 * offene Zeile oder daneben und Esc schließen sie.
 *
 * Dieselben Aktionen gibt es ohne Wischen im Menü „…“: am Handy durch langes Drücken, mit der Maus beim Überfahren, per
 * Tastatur und Vorleseprogramm als eigener Knopf nach der Zeile. Darum muss niemand die Geste kennen.
 *
 * Nutzung: `<tk-swipe-row label="Aktionen für Max" [actions]="actions"><a tkRow routerLink="…">Max</a></tk-swipe-row>`.
 * Ohne Aktionen ist es eine gewöhnliche Zeile.
 */
@Component({
  selector: 'tk-swipe-row',
  imports: [Icon, Menu],
  template: `
    @if (actions().length) {
      <div class="swipe-actions" #tray>
        @for (action of actions(); track action.label) {
          <button type="button" [attr.data-danger]="action.danger || null" [disabled]="!!action.disabled" (click)="pick(action)">
            @if (action.icon; as icon) {<tk-icon [name]="icon" />}<span>{{ action.label }}</span>
          </button>
        }
      </div>
    }
    <div class="swipe-content" #content><ng-content /></div>
    @if (actions().length) {
      <tk-menu [label]="label()" [items]="actions()" />
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SwipeRow {
  /** Worauf sich die Aktionen beziehen, z. B. „Aktionen für Max Muster“. */
  readonly label = input.required<string>();
  readonly actions = input.required<readonly MenuItem[]>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly tray = viewChild<ElementRef<HTMLElement>>('tray');
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');
  private readonly menu = viewChild(Menu);

  private mode: 'idle' | 'pending' | 'swipe' | 'held' = 'idle';
  private pointer = -1;
  private start = { x: 0, y: 0 };
  /** Fingerstelle, an der die Zeile ganz zu wäre. */
  private origin = 0;
  private width = 0;
  private open = false;
  private motion: SpringState = { value: 0, velocity: 0 };
  private samples: DragSample[] = [];
  private frame = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Der nächste Klick gehört noch zur Geste und soll die Zeile nicht öffnen. */
  private swallowClick = false;
  private readonly closeThis = () => this.close();
  private readonly outside = new AbortController();

  constructor() {
    // Direkt am Element statt als Host-Bindung: Eine Fingerbewegung soll keine Neuberechnung der Seite auslösen.
    this.host.addEventListener('pointerdown', (event) => this.down(event));
    this.host.addEventListener('pointermove', (event) => event.pointerId === this.pointer && this.move(event));
    this.host.addEventListener('pointerup', (event) => event.pointerId === this.pointer && this.up(event));
    this.host.addEventListener('pointercancel', (event) => event.pointerId === this.pointer && this.cancel());
    this.host.addEventListener('click', (event) => this.click(event), { capture: true });
    this.host.addEventListener('contextmenu', (event) => this.contextMenu(event));
    this.host.addEventListener('dragstart', (event) => event.preventDefault());
    // Nach langem Drücken keine Maus-Ersatzereignisse: Sie nähmen dem gerade geöffneten Menü den Fokus.
    this.host.addEventListener('touchend', (event) => this.mode === 'held' && event.cancelable && event.preventDefault(), { passive: false });

    const { signal } = this.outside;
    const elsewhere = (event: Event) => this.open && !this.host.contains(event.target as Node) && this.close();
    document.addEventListener('pointerdown', elsewhere, { capture: true, passive: true, signal });
    document.addEventListener('keydown', (event) => this.open && event.key === 'Escape' && this.close(), { signal });
    window.addEventListener('resize', () => this.open && this.close(), { signal });
    inject(DestroyRef).onDestroy(() => {
      this.outside.abort();
      clearTimeout(this.timer);
      cancelAnimationFrame(this.frame);
      if (closeOpenRow === this.closeThis) closeOpenRow = null;
    });
  }

  close(): void {
    this.settle(false);
  }

  protected pick(action: MenuItem): void {
    this.close();
    // Fokus auf den bleibenden Knopf der Zeile: Ein Dialog, den die Aktion öffnet, findet so hierher zurück.
    this.host.querySelector<HTMLElement>('tk-menu > button')?.focus({ preventScroll: true });
    action.run();
  }

  private down(event: PointerEvent): void {
    if (!event.isPrimary) return;
    this.swallowClick = false;
    this.mode = 'idle';
    this.pointer = -1;
    clearTimeout(this.timer);
    if (event.pointerType === 'mouse' || !this.menu() || !this.content().nativeElement.contains(event.target as Node)) return;
    this.pointer = event.pointerId;
    this.mode = 'pending';
    this.start = { x: event.clientX, y: event.clientY };
    this.timer = setTimeout(() => this.hold(), LONG_PRESS_MS);
  }

  private move(event: PointerEvent): void {
    if (this.mode === 'pending') this.decide(event);
    if (this.mode !== 'swipe') return;
    const value = swipeShift(this.origin - event.clientX, this.width);
    this.write({ value, velocity: 0 });
    this.samples = [...this.samples.slice(-15), { value, time: event.timeStamp }];
  }

  private decide(event: PointerEvent): void {
    const dx = event.clientX - this.start.x;
    const intent = swipeIntent(dx, event.clientY - this.start.y, this.open);
    if (intent === 'wait') return;
    clearTimeout(this.timer);
    if (intent === 'ignore' || this.start.x < EDGE_PX) {
      this.mode = 'idle';
      return;
    }
    this.mode = 'swipe';
    this.swallowClick = true;
    if (closeOpenRow !== this.closeThis) closeOpenRow?.();
    cancelAnimationFrame(this.frame);
    this.width = this.tray()?.nativeElement.offsetWidth ?? 0;
    // Der Weg bis zur Entscheidung zählt nicht mit, sonst spränge die Zeile um diese Strecke.
    this.origin = this.start.x + Math.sign(dx) * DECIDE_PX + this.motion.value;
    this.samples = [];
  }

  private up(event: PointerEvent): void {
    clearTimeout(this.timer);
    if (this.mode === 'swipe') {
      const velocity = releaseVelocity(this.samples, event.timeStamp);
      this.settle(swipeOpens({ shift: this.motion.value, velocity, width: this.width }), velocity);
    }
    // „held“ bleibt bis zum nächsten Antippen stehen: `touchend` kommt erst nach `pointerup`.
    if (this.mode !== 'held') this.mode = 'idle';
    this.pointer = -1;
  }

  /** Der Browser hat die Berührung übernommen (Scrollen, Anruf): zurück zum Stand vor der Geste. */
  private cancel(): void {
    clearTimeout(this.timer);
    if (this.mode === 'swipe') this.settle(this.open);
    if (this.mode !== 'held') this.mode = 'idle';
    this.pointer = -1;
  }

  private hold(): void {
    if (this.mode !== 'pending') return;
    this.mode = 'held';
    this.swallowClick = true;
    this.close();
    this.menu()?.show();
  }

  /** Android meldet langes Drücken selbst; das Menü des Browsers für Links würde unseres verdecken. */
  private contextMenu(event: Event): void {
    if (this.mode !== 'pending' && this.mode !== 'held') return;
    event.preventDefault();
    clearTimeout(this.timer);
    this.hold();
  }

  private click(event: Event): void {
    if (!this.content().nativeElement.contains(event.target as Node)) return;
    if (!this.swallowClick && !this.open) return;
    event.preventDefault();
    event.stopPropagation();
    if (!this.swallowClick) this.close();
    this.swallowClick = false;
  }

  private settle(open: boolean, velocity = 0): void {
    this.open = open;
    if (open) closeOpenRow = this.closeThis;
    else if (closeOpenRow === this.closeThis) closeOpenRow = null;
    const target = open ? this.width : 0;
    cancelAnimationFrame(this.frame);
    if (this.motion.value === target || reducedMotion()) return this.write({ value: target, velocity: 0 });
    const from = { value: this.motion.value, velocity };
    const spring = open && velocity > 0 ? SPRING_MOMENTUM : SPRING_DEFAULT;
    const began = performance.now();
    const step = (now: number): void => {
      const state = springAt(spring, from, target, (now - began) / 1000);
      const arrived = springSettled(state, target);
      this.write(arrived ? { value: target, velocity: 0 } : state);
      if (!arrived) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  private write(state: SpringState): void {
    // Nach rechts hinaus gäbe es links eine Lücke.
    this.motion = { value: Math.max(0, state.value), velocity: state.velocity };
    const shift = this.motion.value;
    this.content().nativeElement.style.transform = shift ? `translate3d(${-shift}px, 0, 0)` : '';
    this.host.toggleAttribute('data-swiped', shift > 0);
  }
}

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
