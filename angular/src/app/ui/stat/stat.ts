import { ChangeDetectionStrategy, Component, booleanAttribute, computed, input } from '@angular/core';
import type { Tone } from '../chip/chip';
import { Skeleton } from '../skeleton/skeleton';

/**
 * Kompakte Kennzahl (SCRUM-487): große Zahl, darunter wofür sie steht. Gehört in `<tk-stat-group>`. Ohne Wert steht dort „–“
 * mit „Keine Angabe“, nie eine 0. `tone` nur, wenn Zahl und Beschriftung die Aussage auch ohne Farbe tragen.
 *
 * Nutzung: `<tk-stat label="Ø Teamnote" value="2,3" />`, `<tk-stat label="Verfügbar" value="22/25" tone="green" />`.
 */
@Component({
  selector: 'tk-stat',
  imports: [Skeleton],
  template: `
    @if (loading()) {
      <span class="stat-value"><tk-skeleton width="60%" /></span>
      <span class="stat-label">{{ label() }}<span class="tk-sr-only"> wird geladen</span></span>
    } @else {
      <span class="stat-value">
        @if (hint()) {
          <span aria-hidden="true">–</span>
        } @else {
          {{ value() }}
        }
      </span>
      <span class="stat-label">{{ label() }}</span>
      @if (hint() || note(); as text) {
        <span class="stat-note" [class.error]="error()">{{ text }}</span>
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'listitem', '[attr.data-tone]': 'loading() || hint() ? null : tone()' },
})
export class Stat {
  readonly label = input.required<string>();
  readonly value = input<string | number | null>();
  readonly tone = input<Tone>('neutral');
  /** Kurzer Zusatz unter der Beschriftung, z. B. „letzte 5 Spiele“. */
  readonly note = input('');
  readonly loading = input(false, { transform: booleanAttribute });
  /** Laden fehlgeschlagen, z. B. „Nicht geladen“; ersetzt Wert und Zusatz. */
  readonly error = input('');

  /** Warum es keinen Wert gibt; leer = es gibt einen. */
  protected readonly hint = computed(() => this.error() || ((this.value() ?? '') === '' ? 'Keine Angabe' : ''));
}
