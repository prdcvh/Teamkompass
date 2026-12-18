import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { Icon } from '../icon/icon';

let nextId = 0;

/** Kennzeichnung der Kopfzeile: `warn` für fehlende oder unsichere Daten (bernsteinfarbener Punkt, nie grün). */
export type DisclosureTone = 'plain' | 'warn';

/**
 * Aufklappbare Details (SCRUM-449, Muster für SCRUM-426): eine Kopfzeile als Knopf, darunter der Inhalt –
 * standardmäßig zu. Knopf mit `aria-expanded`/`aria-controls`, bedienbar per Tippen, Klick, Enter und Leertaste.
 * Für Methodenbeschreibungen, lange Erklärungen und vollständige Listen, die nicht sofort gebraucht werden.
 *
 * Nutzung: `<tk-disclosure summary="Wie wird das berechnet?">…</tk-disclosure>`;
 * mit Anzahl: `<tk-disclosure summary="Alle Einträge" [count]="n">…</tk-disclosure>`;
 * Zustand von außen: `[(expanded)]="offen"`.
 */
@Component({
  selector: 'tk-disclosure',
  imports: [Icon],
  template: `
    <button
      type="button"
      class="toggle"
      [attr.aria-expanded]="expanded()"
      [attr.aria-controls]="panelId"
      (click)="expanded.set(!expanded())"
    >
      <!-- Beschriftung und Anzahl fließen als Text zusammen; das Leerzeichen sorgt für „Alle Einträge 3“ beim Vorlesen. -->
      <span class="head"
        >@if (tone() === 'warn') {
          <span class="marker" aria-hidden="true"></span>
        }<span class="summary">{{ summary() }}</span>
        @if (count() !== undefined) {
          {{ ' ' }}<span class="count">{{ count() }}</span>
        }
      </span>
      <!-- Zusatz und Pfeil bleiben zusammen, auch wenn sie bei großer Schrift in die nächste Zeile rutschen. -->
      <span class="tail">
        @if (hint(); as text) {
          {{ ' ' }}<span class="hint">{{ text }}</span>
        }
        <tk-icon class="chevron" name="chevron-right" />
      </span>
    </button>
    <div class="panel" [id]="panelId" [hidden]="!expanded()">
      <ng-content />
    </div>
  `,
  styleUrl: './disclosure.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-tone]': 'tone()', '[attr.data-expanded]': 'expanded()' },
})
export class Disclosure {
  /** Beschriftung der Kopfzeile, z. B. „Wie wird das berechnet?“ oder „Alle Einträge“. */
  readonly summary = input.required<string>();
  /** Optionale Anzahl hinter der Beschriftung. */
  readonly count = input<number>();
  /** Optionaler Zusatz am Ende der Kopfzeile, z. B. „Details anzeigen“. */
  readonly hint = input<string>();
  readonly tone = input<DisclosureTone>('plain');
  /** Aufgeklappt? Standardmäßig zu. */
  readonly expanded = model(false);

  protected readonly panelId = `tk-disclosure-${++nextId}`;
}
