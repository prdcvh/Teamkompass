import {
  afterEveryRender,
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  OnChanges,
  output,
  signal,
  SimpleChanges,
  viewChild,
} from '@angular/core';
import { reducedMotion } from '../../core/motion/reduced-motion';
import { SPRING_MOMENTUM, SpringState } from '../../core/motion/spring';
import { DialogGhost } from './dialog-ghost';
import { DiscardPrompt } from './discard-prompt';
import { rememberOpener, returnFocus, trackPresses } from './focus-return';
import { SheetDrag } from './sheet-drag';
import { followKeyboard } from './sheet-keyboard';
import { SheetMotion } from './sheet-motion';
import { shouldClose } from './sheet-physics';
import { UnsavedChanges } from './unsaved-changes';

/**
 * Dialog (Desktop: zentriertes Fenster, Mobile: Sheet vom unteren Rand) auf Basis des
 * nativen <dialog>-Elements – Fokusfalle, Esc und Hintergrund-Sperre kommen vom Browser.
 *
 * Am Handy fährt das Blatt ein, folgt dem Finger und fährt wieder hinaus (SCRUM-316). `open` gehört dem Aufrufer: Schließt
 * die Person (Wegziehen, ×, Esc, Tipp daneben), fährt das Blatt erst hinaus und meldet dann `closed` – bis dahin kann man es
 * wieder greifen. Lässt der Aufrufer `open` stehen, federt es zurück.
 */
@Component({
  selector: 'tk-dialog',
  imports: [DiscardPrompt],
  template: `
    <dialog #dialog (cancel)="onCancel($event)" (close)="onNativeClose()">
      <div class="panel" #panel>
        <header>
          <h2>{{ title() }}</h2>
          <div class="tools">
            <!-- Optionale Aktionen neben dem Schließen-Knopf (z. B. Stift „Bearbeiten“, SCRUM-144) -->
            <ng-content select="[tkDialogAction]" />
            <button type="button" class="close" aria-label="Schließen" (click)="requestClose()">×</button>
          </div>
        </header>
        <ng-content />
      </div>
    </dialog>
    @if (asking()) {
      <tk-discard-prompt (kept)="asking.set(false)" (discarded)="discard()" />
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Dialog implements OnChanges {
  readonly open = input(false);
  readonly title = input.required<string>();
  readonly closed = output<void>();

  protected readonly asking = signal(false);

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** Erst beim ersten Öffnen angelegt: Auf vielen Seiten liegen etliche Dialoge, die nie aufgehen. */
  private sheet: { motion: SheetMotion; drag: SheetDrag; changes: UnsavedChanges } | null = null;
  private ghost: DialogGhost | null = null;
  private stopKeyboard: (() => void) | null = null;
  private entering = false;
  /** Das Blatt ist schon hinausgefahren; das Schließen durch den Aufrufer braucht keine Bewegung mehr. */
  private left = false;
  /** Der laufende Mausklick begann oder endete im Fenster (SCRUM-529); ohne Drücken (Test, Hilfstechnik) bleibt es `false`. */
  private pressedInside = false;

  constructor() {
    // Klick auf den Hintergrund (::backdrop gehört zum <dialog> selbst) schließt den Dialog.
    // Als Listener statt Template-Event, weil das Element nicht fokussierbar sein soll.
    afterNextRender(() => {
      const element = this.dialog().nativeElement;
      // Wer Text markiert und daneben loslässt, klickt laut Browser auf den <dialog>: deshalb Drücken und Loslassen merken.
      element.addEventListener('pointerdown', (event) => (this.pressedInside = event.target !== element), true);
      element.addEventListener('pointerup', (event) => (this.pressedInside ||= event.target !== element), true);
      element.addEventListener('pointercancel', () => (this.pressedInside = false), true);
      // In der Capture-Phase, damit jeder Klick den Merker verbraucht, auch wenn innen jemand die Weitergabe stoppt.
      element.addEventListener('click', (event) => this.onBackdropClick(event), true);
      trackPresses();
    });
    effect(() => {
      const element = this.dialog().nativeElement;
      if (this.open() && !element.open) this.show(element);
      else if (!this.open() && element.open) this.hide(element);
    });
    // Der Inhalt kann erst nach dem Öffnen fertig sein (@if) oder später wachsen: Höhe nach jedem Rendern prüfen.
    afterEveryRender(() => {
      if (this.open() && this.dialog().nativeElement.open) this.fit(this.dialog().nativeElement);
    });
    inject(DestroyRef).onDestroy(() => {
      this.sheet?.motion.stop();
      this.stopKeyboard?.();
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    // Vor dem Neuzeichnen des Inhalts: Die Kopie zeigt noch, was die Person gerade sieht (z. B. „Max löschen?“).
    if (changes['open']?.previousValue === true && !this.open() && !this.left) this.ghost = DialogGhost.of(this.dialog().nativeElement);
  }

  protected requestClose(): void {
    this.dismiss();
  }

  protected onCancel(event: Event): void {
    // Auch die Dateiauswahl meldet „cancel“ und reicht es nach oben weiter; das schließt den Dialog nicht.
    if (event.target !== this.dialog().nativeElement) return;
    // Esc: Zustand gehört dem Aufrufer, nicht dem Browser.
    event.preventDefault();
    this.requestClose();
  }

  protected onBackdropClick(event: MouseEvent): void {
    const inside = this.pressedInside;
    this.pressedInside = false;
    if (!inside && event.target === this.dialog().nativeElement) this.requestClose();
  }

  /** Zweimal Esc bzw. „Zurück“ auf Android: Der Browser schließt dann selbst, ohne zu fragen. */
  protected onNativeClose(): void {
    const element = this.dialog().nativeElement;
    if (element.open || !this.open()) return;
    this.settle(element);
    this.closed.emit();
    this.whenStillOpen(() => this.show(element));
  }

  protected discard(): void {
    this.asking.set(false);
    this.dismiss();
  }

  private show(element: HTMLDialogElement): void {
    if (!element.showModal) return;
    const panel = this.panel().nativeElement;
    this.sheet ??= this.createSheet(element, panel);
    this.sheet.changes.reset();
    this.pressedInside = false;
    rememberOpener(element);
    element.showModal();
    this.left = false;
    this.entering = true;
    element.dataset['height'] = 'half';
    this.stopKeyboard = followKeyboard(element, panel);
  }

  private createSheet(element: HTMLDialogElement, panel: HTMLElement): NonNullable<Dialog['sheet']> {
    const motion = new SheetMotion(element);
    const drag = new SheetDrag(element, panel, motion, () => this.isSheet(), (state) => this.release(state));
    return { motion, drag, changes: new UnsavedChanges(element) };
  }

  /** Zwei Höhen: halb für kurze Inhalte, hoch für Formulare und alles, was in die halbe Höhe nicht passt. */
  private fit(element: HTMLDialogElement): void {
    if (!this.sheet) return;
    const { motion, drag } = this.sheet;
    const panel = this.panel().nativeElement;
    const before = element.offsetHeight;
    const grows = element.dataset['height'] === 'half' && this.isSheet() && (!!panel.querySelector(':scope > form') || panel.scrollHeight > panel.clientHeight + 1);
    if (grows) element.dataset['height'] = 'tall';
    if (this.entering) {
      this.entering = false;
      this.enter(element, motion);
    } else if (grows && this.moves() && !drag.dragging && !this.left) {
      motion.set(motion.value + element.offsetHeight - before);
      motion.springTo(0);
    }
  }

  private enter(element: HTMLDialogElement, motion: SheetMotion): void {
    if (this.moves()) {
      motion.set(motion.measure());
      motion.springTo(0);
      return;
    }
    const options = { duration: 180, easing: 'ease-out' };
    element.animate?.({ opacity: [0, 1] }, options);
    element.animate?.({ opacity: [0, 1] }, { ...options, pseudoElement: '::backdrop' });
    if (!this.isSheet() && !reducedMotion()) element.animate?.({ scale: [0.98, 1] }, options);
  }

  /** Finger losgelassen: Schwung und Richtung entscheiden; ungespeicherte Eingaben gehen nicht ohne Rückfrage verloren. */
  private release({ value, velocity }: SpringState): void {
    const { motion, changes } = this.sheet!;
    const close = shouldClose({ offset: value, velocity, height: motion.travel });
    const ask = close && changes.pending();
    if (close && !ask) return this.dismiss(velocity);
    if (this.moves()) motion.springTo(0, { spring: SPRING_MOMENTUM, velocity });
    else motion.set(0);
    if (ask) this.asking.set(true);
  }

  private dismiss(velocity?: number): void {
    const motion = this.sheet?.motion;
    if (!motion || !this.moves()) {
      this.closed.emit();
      this.whenStillOpen(() => motion?.set(0));
      return;
    }
    motion.springTo(motion.measure(), {
      velocity,
      done: () => {
        this.left = true;
        this.closed.emit();
        this.whenStillOpen(() => {
          this.left = false;
          motion.springTo(0);
        });
      },
    });
  }

  /** Der Aufrufer hat das Schließen abgelehnt (z. B. weil gerade gelöscht wird). */
  private whenStillOpen(action: () => void): void {
    afterNextRender(() => this.open() && action(), { injector: this.injector });
  }

  private hide(element: HTMLDialogElement): void {
    const from = this.moves() ? (this.sheet?.motion.value ?? 0) : null;
    element.close();
    this.settle(element);
    this.ghost?.leave(this.host.nativeElement, from);
    this.ghost = null;
  }

  private settle(element: HTMLDialogElement): void {
    this.stopKeyboard?.();
    this.stopKeyboard = null;
    this.sheet?.drag.cancel();
    this.sheet?.motion.set(0);
    this.asking.set(false);
    returnFocus(element);
  }

  private moves(): boolean {
    return this.isSheet() && !reducedMotion();
  }

  /** Blatt oder Fenster entscheidet allein dialog.css. */
  private isSheet(): boolean {
    return getComputedStyle(this.dialog().nativeElement).getPropertyValue('--tk-dialog-sheet').trim() === '1';
  }
}
