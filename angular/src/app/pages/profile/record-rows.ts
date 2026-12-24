import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Chip, type Tone } from '../../ui/chip/chip';
import { ListRow } from '../../ui/list-row/list-row';
import type { MenuItem } from '../../ui/menu/menu';
import { SwipeRow } from '../../ui/swipe-row/swipe-row';

export interface RecordLine {
  readonly text: string;
  /** Fett davor, z. B. „Trainerreview:“. */
  readonly lead?: string;
  /** `strong` = Hauptangabe, `warn` = prüfen; sonst leise. */
  readonly kind?: 'strong' | 'warn';
}

export interface RecordRow {
  readonly id: string;
  readonly title: string;
  readonly chip?: { readonly label: string; readonly tone: Tone };
  readonly lines: readonly RecordLine[];
  /** Wischen oder Menü „…“; Löschen steht am Ende und fragt nach. */
  readonly actions: readonly MenuItem[];
}

/**
 * Einträge eines Spielers (Förderplan, Abwesenheit, Messung) als Zeilen für den Trainer (SCRUM-326): Tippen öffnet das
 * Bearbeiten, Löschen liegt hinter Wischen oder „…“. Wer nicht ändern darf, bekommt diese Zeilen nicht.
 */
@Component({
  selector: 'tk-record-rows',
  imports: [Chip, ListRow, SwipeRow],
  template: `
    @for (row of rows(); track row.id) {
      <tk-swipe-row [label]="'Aktionen für ' + row.title" [actions]="row.actions">
        @if (editable()) {
          <button tkRow [attr.data-id]="row.id" (click)="edit.emit(row.id)">
            {{ row.title }}<span class="tk-sr-only"> bearbeiten</span>
            <span tkRowNote class="lines">
              @if (row.chip; as chip) {<span><tk-chip [tone]="chip.tone">{{ chip.label }}</tk-chip></span>}
              @for (line of row.lines; track $index) {<span [attr.data-kind]="line.kind">@if (line.lead) {<strong>{{ line.lead }}</strong>{{ ' ' }}}{{ line.text }}</span>}
            </span>
          </button>
        } @else {
          <div tkRow [attr.data-id]="row.id">
            {{ row.title }}
            <span tkRowNote class="lines">
              @if (row.chip; as chip) {<span><tk-chip [tone]="chip.tone">{{ chip.label }}</tk-chip></span>}
              @for (line of row.lines; track $index) {<span [attr.data-kind]="line.kind">@if (line.lead) {<strong>{{ line.lead }}</strong>{{ ' ' }}}{{ line.text }}</span>}
            </span>
          </div>
        }
      </tk-swipe-row>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecordRows {
  readonly rows = input.required<readonly RecordRow[]>();
  /** Tippen öffnet das Bearbeiten; ohne dokumentierte Einwilligung lässt sich ein Eintrag nur löschen (SCRUM-245). */
  readonly editable = input(true);
  /** Id des angetippten Eintrags. */
  readonly edit = output<string>();
}
