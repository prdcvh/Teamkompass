import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Button } from '../button/button';
import { Icon, type IconName } from '../icon/icon';

/** `missing`: Daten fehlen oder sind zu alt – bernsteinfarben markiert, damit es nicht wie „alles in Ordnung“ wirkt. */
export type EmptyTone = 'neutral' | 'missing';

/**
 * Kompakter Leerzustand (SCRUM-449, Muster für SCRUM-426): eine Zeile wie „Noch nicht beobachtet“ oder „Keine Daten“
 * statt eines Absatzes, optional mit direkter Aktion zum Erfassen. Die Aktion erscheint nur, wenn der Aufrufer sie
 * ausdrücklich erlaubt (`[allowAction]` = Berechtigung) und eine Beschriftung gibt; Rechte prüft weiterhin der Aufrufer.
 * Weitere Hintergründe lassen sich per `<tk-info>` als Inhalt anhängen.
 *
 * Mit `icon` steht der Hinweis groß und mittig (Symbol, ein Satz, eine Aktion) – für eine ganze leere Seite oder Liste (SCRUM-314).
 *
 * Nutzung: `<tk-empty text="Noch nicht beobachtet" actionLabel="Beobachten" [allowAction]="canEdit()" (action)="…" />`.
 */
@Component({
  selector: 'tk-empty',
  imports: [Button, Icon],
  template: `
    @if (icon(); as name) {
      <span class="symbol"><tk-icon [name]="name" /></span>
    }
    <span class="text">@if (!icon()) {<span class="marker" aria-hidden="true"></span>}{{ text() }}</span>
    <ng-content />
    @if (allowAction() && actionLabel(); as label) {
      <button tkButton type="button" [size]="icon() ? 'md' : 'sm'" variant="neutral" class="action" (click)="action.emit()">{{ label }}</button>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-tone]': 'tone()', '[attr.data-large]': 'icon() ? "" : null' },
})
export class EmptyState {
  /** Kurzer Status, z. B. „Noch nicht beobachtet“, „Keine Daten“, „Daten fehlen“. */
  readonly text = input.required<string>();
  readonly tone = input<EmptyTone>('neutral');
  /** Symbol für den großen, mittigen Leerzustand. */
  readonly icon = input<IconName>();
  /** Beschriftung der Aktion, z. B. „Erfassen“. */
  readonly actionLabel = input<string>();
  /** Nur bei Berechtigung `true` setzen; ohne bleibt es eine reine Statuszeile. */
  readonly allowAction = input(false);
  readonly action = output<void>();
}
