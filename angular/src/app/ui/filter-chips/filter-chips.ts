import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Icon } from '../icon/icon';

export interface FilterOption<T extends string | number = string> {
  readonly value: T;
  readonly label: string;
  /** Wie viele Einträge der Filter trifft. */
  readonly count?: number;
  readonly disabled?: boolean;
}

/**
 * Filter-Chips: jeder für sich an oder aus, mehrere zugleich möglich, optional mit Anzahl. An ist auch ohne Farbe erkennbar
 * (Häkchen). Genau eine Möglichkeit: `<tk-segmented>`; reine Anzeige: `<tk-chip>`.
 *
 * Nutzung: `<tk-filter-chips label="Status" [options]="filters()" [(selected)]="active" />`; `selected` in Reihenfolge der Optionen.
 */
@Component({
  selector: 'tk-filter-chips',
  imports: [Icon],
  template: `
    @for (option of options(); track option.value) {
      <button type="button" [attr.aria-pressed]="isOn(option.value)" [disabled]="!!option.disabled" (click)="toggle(option.value)">
        <span class="pill"
          >@if (isOn(option.value)) {<tk-icon name="check" />}<span class="name">{{ option.label }}</span
          >@if (option.count !== undefined) {{{ ' ' }}<span class="count">{{ option.count }}</span>}</span
        >
      </button>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'group', '[attr.aria-label]': 'label()' },
})
export class FilterChips<T extends string | number> {
  /** Wonach gefiltert wird, z. B. „Status“ (für Vorleseprogramme). */
  readonly label = input.required<string>();
  readonly options = input.required<readonly FilterOption<T>[]>();
  readonly selected = input<readonly T[]>([]);
  readonly selectedChange = output<readonly T[]>();

  protected isOn(value: T): boolean {
    return this.selected().includes(value);
  }

  protected toggle(value: T): void {
    const on = !this.isOn(value);
    this.selectedChange.emit(this.options().map((option) => option.value).filter((other) => (other === value ? on : this.isOn(other))));
  }
}
