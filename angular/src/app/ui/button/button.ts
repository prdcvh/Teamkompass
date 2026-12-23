import { ChangeDetectionStrategy, Component, ElementRef, booleanAttribute, computed, effect, inject, input } from '@angular/core';

/** `danger`: löscht oder entzieht etwas. Nie für Aktionen, die sich folgenlos wiederholen lassen. */
export type ButtonVariant = 'primary' | 'neutral' | 'ghost' | 'danger';
/** `icon`: quadratischer Symbol-Knopf, 44 × 44 px auf jedem Gerät; braucht ein `aria-label`. */
export type ButtonSize = 'md' | 'sm' | 'icon';

/**
 * Knopf: Haupt (`primary`), neutral, dezent (`ghost`) und zerstörend (`danger`). Lange Texte brechen um, wenn sie nicht in
 * eine Zeile passen; mit `truncate` enden sie stattdessen mit „…“.
 *
 * Nutzung: `<button tkButton variant="primary" [loading]="busy()">Speichern</button>`,
 * `<button tkButton size="icon" variant="ghost" aria-label="Bearbeiten"><tk-icon name="edit" /></button>`.
 */
// Attribut-Selektor mit tk-Präfix: die Regel erlaubt für Komponenten nur Elemente.
@Component({
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'button[tkButton], a[tkButton]',
  template: '@if (loading()) {<span class="tk-loading" aria-hidden="true"></span>}<ng-content />',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'tk-button',
    '[attr.data-variant]': 'variant()',
    '[attr.data-size]': 'size()',
    '[attr.data-truncate]': 'truncate() ? "" : null',
    '[attr.type]': 'typeAttr()',
  },
})
export class Button {
  readonly variant = input<ButtonVariant>('neutral');
  readonly size = input<ButtonSize>('md');
  /** Verhindert ungewollte Formular-Abschickungen; auf <a> wird kein type gesetzt. */
  readonly type = input<'button' | 'submit' | 'reset' | null>(null);
  /** Aktion läuft: Kreisel vor dem Text, weitere Klicks bleiben wirkungslos. Der Knopf behält den Fokus (anders als mit `disabled`). */
  readonly loading = input(false, { transform: booleanAttribute });
  /** Einzeilig mit „…“ statt Umbruch. */
  readonly truncate = input(false, { transform: booleanAttribute });

  protected readonly typeAttr = computed(() => this.type());

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // Vor allen Klick-Listenern der Seite (Capture), sonst liefe deren Aktion ein zweites Mal.
    element.addEventListener(
      'click',
      (event) => {
        if (!this.loading()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      { capture: true },
    );
    // Nicht als Host-Bindung: Die nähme Seiten, die aria-busy oder aria-disabled selbst binden, ihren Wert weg.
    let marked = false;
    effect(() => {
      const loading = this.loading();
      if (loading === marked) return;
      marked = loading;
      for (const name of ['aria-busy', 'aria-disabled']) {
        if (loading) element.setAttribute(name, 'true');
        else element.removeAttribute(name);
      }
    });
  }
}
