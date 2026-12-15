import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { Disclosure, type DisclosureTone } from '../disclosure/disclosure';

/**
 * Namensliste mit Anzahl (SCRUM-449, Muster für SCRUM-426): statt einer langen Namensaufzählung eine Zeile
 * „24 Spieler noch nicht beurteilbar – Details anzeigen“; die vollständige Liste klappt darunter auf.
 * Standard-Ton `warn` (bernsteinfarbener Punkt): fehlende Datengrundlage darf nicht wie eine Entwarnung aussehen.
 * Für neutrale Listen (z. B. „3 Spieler knapp besetzt“) `tone="plain"`.
 *
 * Ohne Namen zeigt der Baustein nichts an – außer der Aufrufer gibt `emptyText` vor (z. B. „Alle beurteilbar“).
 *
 * Nutzung: `<tk-name-list label="Spieler noch nicht beurteilbar" [names]="unknown()" />`.
 */
@Component({
  selector: 'tk-name-list',
  imports: [Disclosure],
  template: `
    @if (names().length) {
      <tk-disclosure [summary]="summary()" [hint]="expanded() ? 'Details ausblenden' : 'Details anzeigen'" [tone]="tone()" [(expanded)]="expanded">
        <ul class="names">
          @for (name of names(); track $index) {
            <li>{{ name }}</li>
          }
        </ul>
      </tk-disclosure>
    } @else if (emptyText(); as text) {
      <p class="empty">{{ text }}</p>
    }
  `,
  styleUrl: './name-list.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NameList {
  readonly names = input.required<readonly string[]>();
  /** Was die Namen gemeinsam haben, ohne Zahl: „Spieler noch nicht beurteilbar“. Die Zahl setzt der Baustein davor. */
  readonly label = input.required<string>();
  readonly tone = input<DisclosureTone>('warn');
  /** Text, wenn die Liste leer ist; ohne Vorgabe zeigt der Baustein dann nichts. */
  readonly emptyText = input<string>();
  readonly expanded = model(false);

  protected readonly summary = computed(() => `${this.names().length} ${this.label()}`);
}
