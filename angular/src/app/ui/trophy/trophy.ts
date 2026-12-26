import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Trophy as TrophyKind } from '../../core/points/ranking';

const NAMES: Record<TrophyKind, { readonly name: string; readonly place: number }> = {
  gold: { name: 'Goldpokal', place: 1 },
  silver: { name: 'Silberpokal', place: 2 },
  bronze: { name: 'Bronzepokal', place: 3 },
};

/**
 * Pokal der Rangliste (SCRUM-571): gold, silber oder bronze. Die Platzzahl steht auf dem Kelch, damit die Auszeichnung
 * auch ohne Farberkennung zu erkennen ist; Screenreader hören „Goldpokal, Platz 1“.
 */
@Component({
  selector: 'tk-trophy',
  template: `
    <svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true" focusable="false">
      <path class="handles" d="M5 4H2v2a4 4 0 0 0 4 4M19 4h3v2a4 4 0 0 1-4 4" />
      <path class="cup" d="M5 2h14v7a7 7 0 0 1-14 0zM11 16h2v3h3v3H8v-3h3z" />
      <text x="12" y="12" text-anchor="middle">{{ info().place }}</text>
    </svg>
    <span class="tk-sr-only">{{ info().name }}, Platz {{ info().place }}</span>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-trophy]': 'kind()' },
})
export class Trophy {
  readonly kind = input.required<TrophyKind>();
  protected readonly info = computed(() => NAMES[this.kind()]);
}
