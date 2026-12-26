import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Trophy as TrophyKind } from '../../core/points/ranking';

// Die Platzzahl ist gezeichnet (kein Text): So hängt sie nicht an der Schrift und sitzt immer mittig auf dem Kelch.
const TROPHIES: Record<TrophyKind, { readonly name: string; readonly place: number; readonly digit: string }> = {
  gold: { name: 'Goldpokal', place: 1, digit: 'M10 6.5l2.4-2V12' },
  silver: { name: 'Silberpokal', place: 2, digit: 'M9.7 6.7a2.3 2.3 0 1 1 4 1.7L9.6 12h4.8' },
  bronze: { name: 'Bronzepokal', place: 3, digit: 'M9.8 4.7h4.4l-2.6 3.1a2.3 2.3 0 1 1-2 3.4' },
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
      <path class="digit" [attr.d]="info().digit" [attr.data-place]="info().place" />
    </svg>
    <span class="tk-sr-only">{{ info().name }}, Platz {{ info().place }}</span>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-trophy]': 'kind()' },
})
export class Trophy {
  readonly kind = input.required<TrophyKind>();
  protected readonly info = computed(() => TROPHIES[this.kind()]);
}
