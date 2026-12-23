import { ChangeDetectionStrategy, Component, booleanAttribute, input } from '@angular/core';

let nextId = 0;

/**
 * Gruppierte Liste: Zeilen (`tkRow`) in einer Fläche mit Trennlinien und Gruppenüberschrift, wie in den iPhone-Einstellungen.
 * Nutzung: `<tk-list-group heading="App" note="Gilt nur für dieses Gerät"><a tkRow …></a><label tkRow …></label></tk-list-group>`.
 * In einer Karte oder einem Dialog `flat` setzen: keine Fläche in der Fläche.
 */
@Component({
  selector: 'tk-list-group',
  template: `
    @if (heading()) {
      @if (level() === 3) {
        <h3 class="heading" [id]="id">{{ heading() }}</h3>
      } @else {
        <h2 class="heading" [id]="id">{{ heading() }}</h2>
      }
    }
    <div class="rows"><ng-content /></div>
    @if (note()) {
      <p class="note" [id]="id + '-note'">{{ note() }}</p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'group',
    '[attr.aria-labelledby]': 'heading() ? id : null',
    '[attr.aria-describedby]': 'note() ? id + "-note" : null',
    '[attr.data-flat]': 'flat() ? "" : null',
  },
})
export class ListGroup {
  readonly heading = input('');
  /** Ebene der Überschrift: 2 auf einer Seite, 3 in einem Dialog oder Abschnitt. */
  readonly level = input<2 | 3>(2);
  /** Kurzer Hinweis unter der Gruppe. */
  readonly note = input('');
  readonly flat = input(false, { transform: booleanAttribute });

  protected readonly id = `tk-list-group-${++nextId}`;
}
