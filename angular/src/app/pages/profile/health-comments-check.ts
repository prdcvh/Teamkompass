import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { formatDate } from '../../core/events/event';
import type { Player } from '../../core/player/player';
import { type AbsenceComment, HealthReasonsService } from '../../core/records/health-reasons.service';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';

/** So viele Einträge stehen sofort da; die übrigen auf Abruf. */
const SHOWN = 8;

/**
 * „Bitte prüfen“ in der Aufgabe „Gesundheitsdaten prüfen und löschen“ (SCRUM-536): selbst geschriebene Kommentare bei
 * Terminen, an denen der Spieler fehlte. Ob darin etwas zur Gesundheit steht, weiß nur ein Mensch – deshalb nichts
 * vorausgewählt, keine Sammellöschung und je Eintrag eine Rückfrage mit dem Text.
 */
@Component({
  selector: 'tk-health-comments-check',
  imports: [Button, Dialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (entries().length > 0) {
      <h5>Bitte prüfen ({{ entries().length }})</h5>
      <p>Selbst geschriebene Kommentare bei „Fehlt“. Ob etwas zur Gesundheit darin steht, erkennt die App nicht – was bleiben darf, lässt du stehen.</p>
      <ul>
        @for (entry of shown(); track entry.event.id) {
          <li>
            <span class="when">{{ label(entry) }}:</span> „{{ entry.note }}“<br />
            <button tkButton size="sm" type="button" class="danger" [attr.aria-label]="'Kommentar entfernen: ' + label(entry)" (click)="ask(entry)">Kommentar entfernen</button>
          </li>
        }
      </ul>
      @if (entries().length > shown().length) {
        <button tkButton size="sm" type="button" (click)="all.set(true)">Alle {{ entries().length }} anzeigen</button>
      }
    }

    <tk-dialog [open]="selected() !== null" title="Kommentar entfernen?" (closed)="cancel()">
      <p>{{ dialogText() }}</p>
      @if (result() === 'changed') {
        <p class="error" role="alert">Der Kommentar wurde inzwischen geändert. Nichts wurde entfernt.</p>
      } @else if (result() === 'failed') {
        <p class="error" role="alert">Nicht entfernt. Bitte Verbindung prüfen und erneut versuchen.</p>
      }
      <div class="confirm-actions">
        <button tkButton type="button" [disabled]="busy()" (click)="cancel()">Abbrechen</button>
        <button tkButton type="button" variant="primary" [disabled]="busy() || result() === 'changed'" (click)="confirm()">{{ busy() ? 'Bitte warten …' : 'Kommentar entfernen' }}</button>
      </div>
    </tk-dialog>
  `,
})
export class HealthCommentsCheck {
  private readonly service = inject(HealthReasonsService);

  readonly player = input.required<Player>();

  private readonly playerId = computed(() => this.player().id);
  protected readonly all = linkedSignal<string, boolean>({ source: this.playerId, computation: () => false });
  /** Der Eintrag samt Text, wie er beim Antippen dastand: Genau dieser Text wird entfernt. */
  protected readonly selected = linkedSignal<string, AbsenceComment | null>({ source: this.playerId, computation: () => null });
  protected readonly result = linkedSignal<string, 'changed' | 'failed' | null>({ source: this.playerId, computation: () => null });
  protected readonly busy = signal(false);

  protected readonly entries = computed(() => this.service.comments());
  protected readonly shown = computed(() => (this.all() ? this.entries() : this.entries().slice(0, SHOWN)));
  protected readonly dialogText = computed(() => {
    const entry = this.selected();
    if (!entry) return '';
    return `Bei ${this.player().name} wird nur dieser Kommentar entfernt (${this.label(entry)}): „${entry.note}“. Anwesenheit und alles Weitere an der Bewertung bleiben. Das lässt sich nicht rückgängig machen.`;
  });

  protected label({ event }: AbsenceComment): string {
    return `${formatDate(event.date)} ${event.title}`;
  }

  protected ask(entry: AbsenceComment): void {
    this.result.set(null);
    this.selected.set(entry);
  }

  protected cancel(): void {
    if (this.busy()) return;
    this.selected.set(null);
    this.result.set(null);
  }

  protected async confirm(): Promise<void> {
    const entry = this.selected();
    if (!entry || this.busy()) return;
    this.busy.set(true);
    this.result.set(null);
    try {
      const outcome = await this.service.removeComment(this.player().id, entry.event.id, entry.note);
      if (outcome === 'removed') this.selected.set(null);
      else this.result.set(outcome);
    } finally {
      this.busy.set(false);
    }
  }
}
