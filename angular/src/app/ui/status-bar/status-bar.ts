import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { type StatusGroup, statusSegments } from './status-segments';

/**
 * Segmentierter Statusbalken mit Legende (SCRUM-487): wie sich eine Menge auf Gruppen verteilt. Die Teile sind genau so breit
 * wie ihr Anteil (Rechenregeln: `status-segments.ts`). Jede Zahl steht als Text darunter, die Farbe ist nur Zugabe.
 *
 * `label` sagt Vorleseprogrammen, was gezählt wird. Rückmeldung („zugesagt“), Anwesenheit („war da“) und Fitness („fit“) sind
 * drei verschiedene Dinge: je Balken nur eines davon, mit dessen eigenen Wörtern.
 *
 * Nutzung: `<tk-status-bar label="Rückmeldungen" [groups]="[{ label: 'zugesagt', value: 18, tone: 'green' }, …]" [total]="25" />`.
 */
@Component({
  selector: 'tk-status-bar',
  template: `
    <span class="bar-track" aria-hidden="true">
      @for (segment of shown().segments; track segment.label) {
        <span class="bar-segment" [attr.data-tone]="segment.tone" [style.flex-grow]="segment.share"></span>
      }
    </span>
    @if (shown().legend.length) {
      <ul class="bar-legend" role="list" [attr.aria-label]="label()">
        @for (entry of shown().legend; track entry.label) {
          <li [attr.data-tone]="entry.tone">{{ entry.value === null ? entry.label + ': keine Angabe' : entry.value + ' ' + entry.label }}</li>
        }
      </ul>
    } @else {
      <p class="bar-empty"><span class="tk-sr-only">{{ label() }}: </span>Noch keine Angaben</p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatusBar {
  readonly label = input.required<string>();
  readonly groups = input.required<readonly StatusGroup[]>();
  /** Bekannte Gesamtzahl, z. B. Kadergröße. Fehlende zeigt der Balken als „ohne Angabe“. */
  readonly total = input<number | null>();

  protected readonly shown = computed(() => statusSegments(this.groups(), this.total()));
}
