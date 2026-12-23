import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Schalter: gilt sofort, ohne „Speichern“ (sonst ein Kästchen nehmen). Ein echtes Kästchen, deshalb bleiben `[checked]`,
 * `[disabled]`, `(change)`, Tastatur und `<label>` wie gewohnt; die Beschriftung gibt der Aufrufer.
 *
 * Nutzung: `<label tkRow>Darkmode <input tkSwitch [checked]="an()" (change)="…" /></label>`.
 * Speichern fehlgeschlagen: `[attr.aria-invalid]="true"` und die Meldung sichtbar daneben.
 */
// Attribut-Selektor wie beim Knopf; ein <input> hat keinen Inhalt.
@Component({
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'input[tkSwitch]',
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tk-switch', type: 'checkbox', role: 'switch' },
})
export class Switch {}
