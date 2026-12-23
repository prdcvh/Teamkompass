import { ChangeDetectionStrategy, Component, booleanAttribute, computed, inject, input, output } from '@angular/core';
import { Field } from '../field/field';

export interface SegmentOption<T extends string | number = string> {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
}

let nextId = 0;

/**
 * Umschalter für 2 bis 5 Möglichkeiten, von denen genau eine gilt – statt einer Auswahlliste. Alle Möglichkeiten sind
 * sichtbar, ein Tipp genügt. Mehrere zugleich: `<tk-filter-chips>`; an/aus: `tkSwitch`.
 *
 * Für Vorleseprogramme eine Auswahlgruppe (radiogroup). Blendet der Umschalter ganze Bereiche um, `panel` = id des Bereichs
 * setzen (dort `role="tabpanel"` und `aria-labelledby="<idPrefix>-<wert>"`): Dann sind es Reiter. Pfeiltasten, Pos1 und Ende
 * wählen in beiden Fällen.
 *
 * Nutzung: `<tk-segmented label="Zeitraum" [options]="spans" [(value)]="span" />`. `value` bestimmt allein der Aufrufer.
 */
@Component({
  selector: 'tk-segmented',
  template: `
    @for (option of options(); track option.value; let index = $index) {
      <button
        type="button"
        [id]="(idPrefix() || fallbackId) + '-' + option.value"
        [attr.role]="panel() ? 'tab' : 'radio'"
        [attr.aria-selected]="panel() ? option.value === value() : null"
        [attr.aria-checked]="panel() ? null : option.value === value()"
        [attr.aria-controls]="panel() || null"
        [attr.tabindex]="index === focusable() ? 0 : -1"
        [disabled]="disabled() || !!option.disabled"
        (click)="pick(option.value)"
        (keydown)="move($event, index)"
      >{{ option.label }}</button>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.role]': 'panel() ? "tablist" : "radiogroup"',
    '[attr.aria-label]': 'field ? null : label() || null',
    '[attr.aria-labelledby]': 'field?.labelId ?? null',
    '[attr.aria-describedby]': 'field?.describedBy() ?? null',
    '[attr.aria-invalid]': 'field?.invalid() ?? null',
    '[attr.data-count]': 'options().length',
  },
})
export class Segmented<T extends string | number> {
  /** Wofür die Auswahl gilt, z. B. „Zeitraum“. In einem `<tk-field>` kommt der Name von dort. */
  readonly label = input('');
  readonly options = input.required<readonly SegmentOption<T>[]>();
  readonly value = input.required<T | null>();
  /** Neue Wahl. Bei Reitern auch beim Antippen des offenen Reiters (führt aus Unteransichten zurück). */
  readonly valueChange = output<T>();
  readonly disabled = input(false, { transform: booleanAttribute });
  /** id des Bereichs, den der Umschalter wechselt; macht aus der Auswahlgruppe Reiter. */
  readonly panel = input('');
  /** Anfang der Knopf-ids, z. B. „tab“ → `tab-email`. */
  readonly idPrefix = input('');

  protected readonly field = inject(Field, { optional: true });
  protected readonly fallbackId = `tk-segmented-${++nextId}`;
  /** Ein Tab-Stopp für die ganze Gruppe: die gewählte, sonst die erste wählbare Möglichkeit. */
  protected readonly focusable = computed(() => {
    const options = this.options();
    const chosen = options.findIndex((option) => option.value === this.value() && !option.disabled);
    return chosen >= 0 ? chosen : options.findIndex((option) => !option.disabled);
  });

  constructor() {
    this.field?.group.set(true);
  }

  protected pick(value: T): void {
    if (this.panel() || value !== this.value()) this.valueChange.emit(value);
  }

  protected move(event: KeyboardEvent, index: number): void {
    // Bei Reitern rollen Pfeil hoch/runter weiter die Seite.
    const step = { ArrowRight: 1, ArrowLeft: -1, ...(this.panel() ? {} : { ArrowDown: 1, ArrowUp: -1 }) }[event.key];
    const options = this.options();
    const last = options.length - 1;
    let next = event.key === 'Home' ? 0 : event.key === 'End' ? last : step ? index + step : -1;
    if (!step && next < 0) return;
    event.preventDefault();
    const direction = step ?? (event.key === 'Home' ? 1 : -1);
    for (let tries = 0; tries < options.length; tries++, next += direction) {
      const target = (next + options.length) % options.length;
      if (options[target].disabled) continue;
      (event.currentTarget as HTMLElement).parentElement?.querySelectorAll('button')[target].focus();
      this.pick(options[target].value);
      return;
    }
  }
}
