import { ChangeDetectionStrategy, Component, computed, booleanAttribute, input, output } from '@angular/core';
import { type StatusGroup, type StatusLegendEntry, statusSegments } from './status-segments';

/**
 * Segmentierter Statusbalken mit Legende (SCRUM-487): wie sich eine Menge auf Gruppen verteilt. Die Teile sind genau so breit
 * wie ihr Anteil (Rechenregeln: `status-segments.ts`). Jede Zahl steht als Text darunter, die Farbe ist nur Zugabe.
 *
 * `label` sagt Vorleseprogrammen, was gezählt wird. Rückmeldung („zugesagt“), Anwesenheit („war da“) und Fitness („fit“) sind
 * drei verschiedene Dinge: je Balken nur eines davon, mit dessen eigenen Wörtern.
 *
 * Mit `selectable` ist jede Gruppe der Legende ein Filter-Knopf (SCRUM-325): Antippen meldet sie, nochmals antippen `null`.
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
      <ul class="bar-legend" role="list" [class.selectable]="selectable()" [attr.aria-label]="label()">
        @for (entry of shown().legend; track entry.label) {
          <li [attr.data-tone]="entry.tone">@if (selectable() && isGroup(entry.label)) {<button type="button" [attr.aria-pressed]="entry.label === selected()" (click)="toggle(entry.label)"><span class="pill"><span>{{ text(entry) }}</span></span></button>} @else {<ng-container>{{ text(entry) }}</ng-container>}</li>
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
  readonly selectable = input(false, { transform: booleanAttribute });
  /** Gewählte Gruppe (ihre Beschriftung); bestimmt allein der Aufrufer. */
  readonly selected = input<string | null>(null);
  readonly selectedChange = output<string | null>();

  protected readonly shown = computed(() => statusSegments(this.groups(), this.total()));

  protected text({ label, value }: StatusLegendEntry): string {
    return value === null ? `${label}: keine Angabe` : `${value} ${label}`;
  }

  /** „ohne Angabe“ ist ein Rest, keine Gruppe, nach der sich filtern lässt. */
  protected isGroup(label: string): boolean {
    return this.groups().some((group) => group.label === label);
  }

  protected toggle(label: string): void {
    this.selectedChange.emit(label === this.selected() ? null : label);
  }
}
