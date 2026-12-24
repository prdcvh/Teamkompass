import { ChangeDetectionStrategy, Component, type ElementRef, afterRenderEffect, computed, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { formatDate } from '../../core/events/event';
import type { Player } from '../../core/player/player';
import type { EventNote } from '../../core/profile/profile';
import { HealthReasonsService } from '../../core/records/health-reasons.service';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';

/** So viele Einträge je Gruppe stehen sofort da; die übrigen auf Abruf. */
const SHOWN = 8;

type Kind = 'comment' | 'note';

const TEXTS = {
  comment: { heading: 'Kommentare bei „Fehlt“', title: 'Kommentar entfernen?', remove: 'Kommentar entfernen', one: 'dieser Kommentar', keeps: 'die Bewertung bleibt sonst gleich', changed: 'Der Kommentar wurde' },
  note: { heading: 'Interne Notizen', title: 'Interne Notiz entfernen?', remove: 'Notiz entfernen', one: 'diese interne Notiz', keeps: 'Punkte und Bewertung bleiben', changed: 'Die Notiz wurde' },
} as const;

/**
 * „Bitte prüfen“ in der Aufgabe „Gesundheitsdaten prüfen und löschen“: selbst geschriebene Kommentare bei Terminen, an
 * denen der Spieler fehlte (SCRUM-536), und interne Notizen (SCRUM-542). Ob darin etwas zur Gesundheit steht, weiß nur
 * ein Mensch – deshalb nichts vorausgewählt, keine Sammellöschung und je Eintrag eine Rückfrage mit dem Text.
 */
@Component({
  selector: 'tk-health-comments-check',
  imports: [Button, Dialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (total() > 0) {
      <h5>Bitte prüfen ({{ total() }})</h5>
      <p>Selbst geschriebene Texte. Ob etwas zur Gesundheit darin steht, erkennt die App nicht – was bleiben darf, lässt du stehen.</p>
      @for (group of groups(); track group.kind) {
        <section [attr.data-kind]="group.kind">
          <h6>{{ group.texts.heading }} ({{ group.entries.length }})</h6>
          <ul>
            @for (entry of group.shown; track entry.event.id) {
              <li>
                <span><span class="when">{{ label(entry) }}:</span> „{{ entry.note }}“</span>
                <button tkButton size="sm" type="button" class="danger" [attr.aria-label]="group.texts.remove + ': ' + label(entry)" (click)="ask(group.kind, entry)">{{ group.texts.remove }}</button>
              </li>
            }
          </ul>
          @if (group.entries.length > group.shown.length) {
            <button tkButton size="sm" type="button" (click)="showAll(group.kind)">Alle {{ group.entries.length }} anzeigen</button>
          }
        </section>
      }
    }
    @if (service.ready() && !service.privateNotesConfirmed()) {
      <p class="error" role="alert">Interne Notizen nicht vollständig geprüft. Bitte Verbindung prüfen.</p>
      <button tkButton size="sm" type="button" (click)="service.retryPrivateNotes()">Erneut versuchen</button>
    }

    <tk-dialog [open]="selected() !== null" [title]="texts().title" (closed)="cancel()">
      <p>{{ dialogText() }}</p>
      @if (result(); as outcome) {
        <p #message class="error" role="alert">{{ outcome === 'changed' ? texts().changed + ' inzwischen geändert. Nichts wurde entfernt.' : 'Nicht entfernt. Bitte Verbindung prüfen und erneut versuchen.' }}</p>
      }
      <div class="confirm-actions">
        <button tkButton type="button" [disabled]="busy()" (click)="cancel()">Abbrechen</button>
        <button tkButton type="button" variant="primary" [disabled]="busy() || result() === 'changed'" (click)="confirm()">{{ busy() ? 'Bitte warten …' : texts().remove }}</button>
      </div>
    </tk-dialog>
  `,
})
export class HealthCommentsCheck {
  protected readonly service = inject(HealthReasonsService);

  readonly player = input.required<Player>();

  private readonly playerId = computed(() => this.player().id);
  /** Gruppen, die vollständig gezeigt werden. */
  private readonly expanded = linkedSignal<string, readonly Kind[]>({ source: this.playerId, computation: () => [] });
  /** Der Eintrag samt Text, wie er beim Antippen dastand: Genau dieser Text wird entfernt. */
  protected readonly selected = linkedSignal<string, { kind: Kind; entry: EventNote } | null>({ source: this.playerId, computation: () => null });
  protected readonly result = linkedSignal<string, 'changed' | 'failed' | null>({ source: this.playerId, computation: () => null });
  protected readonly busy = signal(false);

  protected readonly groups = computed(() => {
    const lists: Record<Kind, readonly EventNote[]> = { comment: this.service.comments(), note: this.service.privateNotes() };
    return (['comment', 'note'] as const)
      .filter((kind) => lists[kind].length > 0)
      .map((kind) => ({ kind, texts: TEXTS[kind], entries: lists[kind], shown: this.expanded().includes(kind) ? lists[kind] : lists[kind].slice(0, SHOWN) }));
  });
  protected readonly total = computed(() => this.groups().reduce((sum, group) => sum + group.entries.length, 0));
  protected readonly texts = computed(() => TEXTS[this.selected()?.kind ?? 'comment']);
  protected readonly dialogText = computed(() => {
    const selected = this.selected();
    if (!selected) return '';
    const { one, keeps } = TEXTS[selected.kind];
    return `Bei ${this.player().name} wird nur ${one} entfernt, ${keeps}: „${selected.entry.note}“ (${this.label(selected.entry)}). Das lässt sich nicht rückgängig machen.`;
  });

  private readonly message = viewChild<ElementRef<HTMLElement>>('message');

  constructor() {
    // Bei großer Schrift scrollt das Blatt: Die Meldung soll trotzdem zu sehen sein.
    afterRenderEffect(() => this.message()?.nativeElement.scrollIntoView?.({ block: 'center' }));
  }

  protected label({ event }: EventNote): string {
    return `${formatDate(event.date)} ${event.title}`;
  }

  protected showAll(kind: Kind): void {
    this.expanded.update((kinds) => [...kinds, kind]);
  }

  protected ask(kind: Kind, entry: EventNote): void {
    this.result.set(null);
    this.selected.set({ kind, entry });
  }

  protected cancel(): void {
    if (this.busy()) return;
    this.selected.set(null);
    this.result.set(null);
  }

  protected async confirm(): Promise<void> {
    const selected = this.selected();
    if (!selected || this.busy()) return;
    this.busy.set(true);
    this.result.set(null);
    try {
      const { kind, entry } = selected;
      const outcome = kind === 'note'
        ? await this.service.removePrivateNote(this.player().id, entry.event.id, entry.note)
        : await this.service.removeComment(this.player().id, entry.event.id, entry.note);
      // Nach einem Spielerwechsel gehört das Ergebnis nicht mehr zu dem, was dasteht.
      if (this.selected() !== selected) return;
      if (outcome === 'removed') this.selected.set(null);
      else this.result.set(outcome);
    } finally {
      this.busy.set(false);
    }
  }
}
