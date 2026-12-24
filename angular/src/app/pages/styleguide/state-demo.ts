import { Directive, ElementRef, afterNextRender, inject, input } from '@angular/core';

/**
 * Hält einen Zustand dauerhaft sichtbar, den es sonst nur kurz gibt: gedrückt oder mit Fokus. Setzt `data-show` am Element
 * selbst oder mit `sgOn` an einem Teil darin; die Bausteine behandeln es wie `data-pressed` bzw. `:focus-visible`.
 */
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: '[sgShow]',
})
export class StateDemo {
  readonly sgShow = input.required<'pressed' | 'focus'>();
  readonly sgOn = input('');

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterNextRender(() => (this.sgOn() ? host.querySelector(this.sgOn()) : host)?.setAttribute('data-show', this.sgShow()));
  }
}
