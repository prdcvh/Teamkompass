import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Reihe kompakter Kennzahlen (`tk-stat`), so viele nebeneinander wie passen; mit großer Schrift untereinander.
 * Nutzung: `<tk-stat-group label="Auf einen Blick"><tk-stat …/><tk-stat …/></tk-stat-group>`.
 */
@Component({
  selector: 'tk-stat-group',
  template: '<ng-content />',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'list', '[attr.aria-label]': 'label()' },
})
export class StatGroup {
  readonly label = input.required<string>();
}
