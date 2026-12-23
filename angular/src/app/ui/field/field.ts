import { ChangeDetectionStrategy, Component, Directive, HostAttributeToken, computed, inject, input, signal } from '@angular/core';

let nextId = 0;

/**
 * Formularfeld: Beschriftung, Hilfetext und Fehlermeldung direkt am Feld, für Vorleseprogramme verknüpft.
 * Der Fehler ersetzt den Hilfetext nicht: Wer korrigiert, braucht beides.
 *
 * Nutzung: `<tk-field label="E-Mail" hint="Nur für die Anmeldung" [error]="errors().email ?? ''"><input tkInput type="email" /></tk-field>`.
 * Statt `tkInput` kann auch ein `<tk-segmented>` darin stehen. Genau ein Bedienelement je Feld.
 */
@Component({
  selector: 'tk-field',
  template: `
    @if (group()) {
      <span class="label" [id]="labelId">{{ label() }}</span>
    } @else {
      <label class="label" [id]="labelId" [attr.for]="controlId()">{{ label() }}</label>
    }
    <ng-content />
    @if (hint()) {
      <p class="hint" [id]="hintId">{{ hint() }}</p>
    }
    @if (error()) {
      <p class="error" [id]="errorId" role="alert">{{ error() }}</p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Field {
  readonly label = input.required<string>();
  readonly hint = input('');
  readonly error = input('');

  private readonly id = `tk-field-${++nextId}`;
  readonly labelId = `${this.id}-label`;
  protected readonly hintId = `${this.id}-hint`;
  protected readonly errorId = `${this.id}-error`;
  /** Setzt das Bedienelement im Feld: seine id bzw. dass es eine Gruppe ist (dann gibt es kein `for`). */
  readonly controlId = signal(`${this.id}-control`);
  readonly group = signal(false);
  readonly describedBy = computed(() => [this.error() && this.errorId, this.hint() && this.hintId].filter(Boolean).join(' ') || null);
  readonly invalid = computed(() => (this.error() ? 'true' : null));
}

/** Eingabe, Auswahl oder Textfeld in einem `<tk-field>`; bringt den gemeinsamen Feld-Stil mit. */
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: 'input[tkInput], select[tkInput], textarea[tkInput]',
  host: {
    class: 'tk-input',
    '[attr.id]': 'field.controlId()',
    '[attr.aria-describedby]': 'field.describedBy()',
    '[attr.aria-invalid]': 'field.invalid()',
  },
})
export class FieldInput {
  protected readonly field = inject(Field);

  constructor() {
    const id = inject(new HostAttributeToken('id'), { optional: true });
    if (id) this.field.controlId.set(id);
  }
}
