import { ChangeDetectionStrategy, Component, InjectionToken, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { formatDate } from '../../core/events/event';
import { EventsService } from '../../core/events/events.service';
import type { Player } from '../../core/player/player';
import { HealthReasonsService } from '../../core/records/health-reasons.service';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';
import { HealthCommentsCheck } from './health-comments-check';

/** So viele Einträge zeigt die Liste; der Rest steht als Zahl darunter. */
const SHOWN = 8;

/** So lange darf die Antwort des Servers ausstehen, bevor statt „werden geprüft“ die Warnung steht (SCRUM-525). */
export const HEALTH_CHECK_WAIT_MS = new InjectionToken<number>('HEALTH_CHECK_WAIT_MS', { providedIn: 'root', factory: () => 4000 });

/**
 * Teil der Aufgabe „Gesundheitsdaten prüfen und löschen“ (SCRUM-248): Gründe, die die App früher in den Kommentar
 * einer Bewertung geschrieben hat („Verletzt (ca. bis …)“, „Abgesagt: krank“), und Absagen mit Grund. Entfernt wird nur
 * der Grund und nur nach Rückfrage. Selbst geschriebene Kommentare und interne Notizen stehen darunter zum Prüfen
 * (SCRUM-536, SCRUM-542).
 */
@Component({
  selector: 'tk-health-reasons-task',
  imports: [Button, Dialog, HealthCommentsCheck],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="reasons">
      <h4>Gründe in Bewertungen, Absagen und Notizen</h4>
      @if (!service.ready()) {
        <p role="status">Bewertungen und Absagen werden geprüft …</p>
      } @else if (total() === 0) {
        @if (nothingFound() && !service.seasonOnly() && !service.olderLoading()) {
          <p class="done">Keine Gründe in Bewertungen oder Absagen gespeichert.</p>
        }
      } @else {
        <p>{{ summary() }} Die Kommentare in den Bewertungen können nur Trainer lesen.</p>
        <ul>
          @for (entry of shown(); track entry.key) {
            <li><span class="when">{{ entry.when }}</span> {{ entry.text }}</li>
          }
        </ul>
        @if (total() > shown().length) {
          <p>… und {{ total() - shown().length }} weitere.</p>
        }
        <button tkButton variant="danger" size="sm" type="button" (click)="open.set(true)">Nur die Gründe entfernen</button>
      }
      <tk-health-comments-check [player]="player()" />
      @if (service.ready()) {
        @if (service.seasonOnly()) {
          <p>{{ seasonText() }}</p>
          <button tkButton size="sm" type="button" (click)="checkOlder()">Ältere Saisons prüfen</button>
        } @else if (service.olderChecked() && service.confirmed() && !nothingFound()) {
          <p role="status">Alle Saisons geprüft.</p>
        }
        @if (service.olderLoading()) {
          <p role="status">Ältere Saisons werden geprüft …</p>
        } @else if (!service.confirmed()) {
          @if (showWarning()) {
            <p class="error" role="alert">Nicht vollständig geprüft – es können Einträge fehlen. Bitte Verbindung prüfen.</p>
            <button tkButton size="sm" type="button" (click)="retry()">Erneut versuchen</button>
          } @else {
            <p role="status">Bewertungen und Absagen werden geprüft …</p>
          }
        }
      }
      <p class="hint">Kommentare zu Terminen ohne „Fehlt“ stehen hier nicht – bitte bei Bedarf in der Bewertung prüfen.</p>
    </div>

    <tk-dialog [open]="open()" title="Gründe entfernen?" (closed)="cancel()">
      <p>{{ dialogText() }}</p>
      @if (failed()) {
        <p class="error" role="alert">Nicht alles hat geklappt. Bitte Verbindung prüfen und erneut versuchen.</p>
      }
      <div class="confirm-actions">
        <button tkButton type="button" (click)="cancel()">Abbrechen</button>
        <button tkButton type="button" variant="danger" [disabled]="busy()" (click)="confirm()">{{ busy() ? 'Bitte warten …' : 'Gründe entfernen' }}</button>
      </div>
    </tk-dialog>
  `,
})
export class HealthReasonsTask {
  protected readonly service = inject(HealthReasonsService);
  private readonly events = inject(EventsService);

  readonly player = input.required<Player>();

  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);
  /** Ist die Wartezeit auf den Server um? */
  protected readonly waited = signal(false);
  private readonly playerId = computed(() => this.player().id);
  /**
   * Nach der Wartezeit; beim ersten Mal auch sofort, wenn eine Absage nicht lesbar war. Nach „Erneut versuchen“ immer erst
   * nach der Wartezeit: Ohne Internet scheitert das Lesen sofort, und es sähe aus, als wäre nichts passiert.
   */
  protected readonly showWarning = computed(() => this.waited() || (this.service.retries() === 0 && this.service.readFailed()));

  private readonly entries = computed(() => [
    ...this.service.ratings().map(({ event, note }) => ({ key: `r${event.id}`, when: when(event), text: `Bewertung: „${note}“` })),
    ...this.service.responses().map(({ event, reason }) => ({ key: `a${event.id}`, when: when(event), text: `Absage: „${reason}“` })),
  ]);
  protected readonly total = computed(() => this.entries().length);
  protected readonly shown = computed(() => this.entries().slice(0, SHOWN));
  /** Bestätigt nichts gefunden – im geprüften Zeitraum. */
  protected readonly nothingFound = computed(
    () => this.service.confirmed() && this.total() === 0 && this.service.comments().length === 0 && this.service.privateNotes().length === 0,
  );
  protected readonly seasonText = computed(() => {
    const start = formatDate(this.events.seasonStart());
    return this.nothingFound()
      ? `Laufende Saison (seit ${start}): keine Gründe in Bewertungen oder Absagen gespeichert. Ältere Saisons sind nicht geprüft.`
      : `Nur laufende Saison (seit ${start}) – ältere nicht geprüft.`;
  });
  protected readonly summary = computed(() => {
    const ratings = this.service.ratings().length;
    const responses = this.service.responses().length;
    const parts = [];
    if (ratings) parts.push(`${ratings} Bewertung(en) mit Grund im Kommentar`);
    if (responses) parts.push(`${responses} Absage(n) mit Grund`);
    return `${parts.join(' und ')}.`;
  });
  protected readonly dialogText = computed(
    () =>
      `Bei ${this.player().name} wird aus ${this.total() === 1 ? 'einem Eintrag' : `${this.total()} Einträgen`} nur der Grund entfernt. In der Bewertung steht danach nur „Fehlt“ bzw. „Abgesagt“; die Absage selbst bleibt bestehen. Das lässt sich nicht rückgängig machen.`,
  );

  constructor() {
    const wait = inject(HEALTH_CHECK_WAIT_MS);
    effect((onCleanup) => {
      const id = this.playerId();
      this.service.retries(); // „Erneut versuchen“: Die Wartezeit beginnt von vorn.
      untracked(() => {
        this.waited.set(false);
        void this.service.load(id);
      });
      const timer = setTimeout(() => this.waited.set(true), wait);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected retry(): void {
    this.service.retry(this.playerId());
  }

  protected checkOlder(): void {
    void this.service.checkOlder(this.playerId());
  }

  protected cancel(): void {
    this.open.set(false);
    this.failed.set(false);
  }

  protected async confirm(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    try {
      if (await this.service.removeAll(this.player().id)) this.open.set(false);
      else this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}

function when(event: { readonly date: string; readonly title: string }): string {
  return `${formatDate(event.date)} ${event.title}:`;
}
