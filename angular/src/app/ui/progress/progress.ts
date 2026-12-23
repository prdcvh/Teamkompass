import { ChangeDetectionStrategy, Component, booleanAttribute, computed, input } from '@angular/core';
import type { Tone } from '../chip/chip';

/**
 * Fortschrittsbalken: wie viel von einer bekannten Menge geschafft ist. Der Text („12 von 18 bewertet“) wird vorgelesen und
 * steht sichtbar darüber; `compact` zeigt nur den Balken, wenn dieselbe Zahl schon daneben steht.
 *
 * Nutzung: `<tk-progress label="Bewertung" text="12 von 18 bewertet" [value]="12" [max]="18" />`.
 */
@Component({
  selector: 'tk-progress',
  template: `
    @if (!compact()) {
      <span class="head" aria-hidden="true"><span class="label">{{ label() }}</span><span class="value">{{ shownText() }}</span></span>
    }
    <span class="track" role="progressbar" aria-valuemin="0" [attr.aria-valuemax]="max()" [attr.aria-valuenow]="shown()" [attr.aria-valuetext]="shownText()" [attr.aria-label]="label()">
      <span class="fill" [style.width.%]="percent()"></span>
    </span>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-tone]': 'tone()' },
})
export class Progress {
  readonly label = input.required<string>();
  readonly value = input.required<number>();
  readonly max = input(100);
  /** Stand in Worten; ohne Angabe Prozent. */
  readonly text = input('');
  readonly tone = input<Extract<Tone, 'red' | 'green' | 'amber' | 'blue'>>('green');
  readonly compact = input(false, { transform: booleanAttribute });

  protected readonly shown = computed(() => Math.min(Math.max(this.value() || 0, 0), Math.max(this.max(), 0)));
  protected readonly percent = computed(() => (this.max() > 0 ? (this.shown() / this.max()) * 100 : 0));
  protected readonly shownText = computed(() => this.text() || `${Math.round(this.percent())} %`);
}
