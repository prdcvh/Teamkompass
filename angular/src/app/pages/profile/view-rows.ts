import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { PROFILE_VIEWS, type ProfileView } from './profile-areas';

export interface ViewRow {
  readonly view: ProfileView;
  /** Kurzer Stand, z. B. „Zuletzt 10.10.2026“. */
  readonly note?: string;
}

/** Zeilen, die eine Unteransicht des Profils öffnen (SCRUM-326). Nach „‹“ liegt der Fokus wieder auf der Zeile (`open-…`). */
@Component({
  selector: 'tk-view-rows',
  imports: [ListGroup, ListRow],
  template: `
    <tk-list-group [heading]="heading()">
      @for (row of rows(); track row.view) {
        <button tkRow [id]="'open-' + row.view" [note]="row.note ?? ''" (click)="opened.emit(row.view)">{{ views[row.view].label }}</button>
      }
    </tk-list-group>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ViewRows {
  readonly heading = input('');
  readonly rows = input.required<readonly ViewRow[]>();
  readonly opened = output<ProfileView>();
  protected readonly views = PROFILE_VIEWS;
}
