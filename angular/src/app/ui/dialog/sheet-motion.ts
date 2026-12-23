import { Spring, SPRING_DEFAULT, SpringState, springAt, springSettled } from '../../core/motion/spring';

/**
 * Bewegt ein Blatt senkrecht (0 = ganz offen, `travel` = unter dem Bildschirmrand) und dunkelt den Hintergrund passend ab.
 * Jede Bewegung startet am sichtbaren Ort mit der laufenden Geschwindigkeit und kann jederzeit angehalten werden.
 */
export class SheetMotion {
  private state: SpringState = { value: 0, velocity: 0 };
  private frame = 0;
  private distance = 1;

  constructor(private readonly element: HTMLElement) {}

  get value(): number {
    return this.state.value;
  }

  get running(): boolean {
    return this.frame !== 0;
  }

  /** Weg vom offenen Blatt bis ganz unter den Bildschirmrand (auch wenn es über der Tastatur sitzt). */
  get travel(): number {
    return this.distance;
  }

  /** Misst den Weg neu; einmal vor jeder Bewegung, damit während der Bewegung nichts gemessen werden muss. */
  measure(): number {
    const top = this.element.getBoundingClientRect().top - this.state.value;
    this.distance = Math.max(1, window.innerHeight - top);
    return this.distance;
  }

  set(value: number): void {
    this.stop();
    this.write({ value, velocity: 0 });
  }

  /** Federt zum Ziel; `done` erst nach der Ankunft, nicht wenn die Bewegung unterbrochen wird. */
  springTo(target: number, { spring = SPRING_DEFAULT, velocity = this.state.velocity, done }: { spring?: Spring; velocity?: number; done?: () => void } = {}): void {
    this.stop();
    const from: SpringState = { value: this.state.value, velocity };
    const start = performance.now();
    const step = (now: number): void => {
      const state = springAt(spring, from, target, (now - start) / 1000);
      // Unter dem Bildschirmrand sieht man kein Ausschwingen mehr: Dort ist die Bewegung sofort zu Ende.
      const arrived = target > 0 ? state.value >= target - 4 : springSettled(state, target);
      this.write(arrived ? { value: target, velocity: 0 } : state);
      this.frame = arrived ? 0 : requestAnimationFrame(step);
      if (arrived) done?.();
    };
    this.frame = requestAnimationFrame(step);
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private write(state: SpringState): void {
    this.state = state;
    const { style } = this.element;
    style.transform = state.value === 0 ? '' : `translate3d(0, ${state.value}px, 0)`;
    const dim = Math.min(1, Math.max(0, 1 - state.value / this.distance));
    if (dim === 1) style.removeProperty('--tk-sheet-dim');
    else style.setProperty('--tk-sheet-dim', dim.toFixed(3));
  }
}
