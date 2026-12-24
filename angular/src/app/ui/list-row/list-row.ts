import { ChangeDetectionStrategy, Component, ElementRef, inject, input } from '@angular/core';
import { Icon, type IconName } from '../icon/icon';

/**
 * Listenzeile, ganz antippbar: links Symbol, Nummer oder `<tk-player-initials>`, Titel einzeilig mit „…“, Nebentext, rechts Wert und Pfeil.
 * Das Element bestimmt, was die Zeile tut: `<a>` und `<button>` führen weiter (mit Pfeil), `<label>` gehört zu dem Schalter
 * darin, `<div>` zeigt nur an. Der Inhalt ist der Titel; `<tk-status>`, `<tk-chip>`, Schalter und alles mit `tkRowEnd` rücken
 * nach rechts. `tkRowLead` steht ganz links statt des Symbols, `tkRowNote` unter dem Titel, wenn der Nebentext aus Teilen besteht.
 * Weitere Aktionen gehören ins Menü „…“ neben die Zeile, nicht als Knopf in den Knopf.
 *
 * Nutzung: `<a tkRow routerLink="/profile/p1" note="Mittelfeld" [number]="8" value="2,1">Max Muster</a>`.
 */
// Attribut-Selektor wie beim Knopf: Link, Knopf und Beschriftung sollen echte Elemente bleiben.
@Component({
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'a[tkRow], button[tkRow], label[tkRow], div[tkRow]',
  imports: [Icon],
  template: `
    <ng-content select="tk-player-initials, [tkRowLead]" />
    @if (icon(); as name) {
      <span class="lead"><tk-icon [name]="name" /></span>
    } @else if (number() !== undefined) {
      <span class="lead number">{{ number() }}</span>{{ ' ' }}
    }
    <span class="text">
      <span class="label"><ng-content /></span>
      @if (error() || note(); as text) {
        {{ ' ' }}<span class="note" [class.error]="error()">{{ text }}</span>
      }
      <ng-content select="[tkRowNote]" />
    </span>
    @if (value()) {
      {{ ' ' }}<span class="value">{{ value() }}</span>
    }
    {{ ' ' }}<ng-content select="tk-status, tk-chip, input, [tkRowEnd]" />
    @if (arrow() ?? leads) {
      <tk-icon class="arrow" name="chevron-right" />
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tk-row', '[attr.type]': 'tag === "BUTTON" ? "button" : null', '[attr.data-tone]': 'danger() ? "danger" : null' },
})
export class ListRow {
  readonly note = input('');
  readonly icon = input<IconName>();
  readonly number = input<number | string>();
  readonly value = input('');
  /** Pfeil rechts; ohne Angabe bei Links und Knöpfen. */
  readonly arrow = input<boolean>();
  /** Zerstörende Zeile, z. B. „Abmelden“. */
  readonly danger = input(false);
  /** Fehler zu dieser Zeile, z. B. „Nicht gespeichert“; steht statt des Nebentexts. */
  readonly error = input('');

  protected readonly tag = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement.tagName;
  protected readonly leads = this.tag === 'A' || this.tag === 'BUTTON';
}
