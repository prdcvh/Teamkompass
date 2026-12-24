import { ChangeDetectionStrategy, Component, input, linkedSignal, output } from '@angular/core';
import { MAX_NOTE_LENGTH } from '../../core/ratings/rating';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';

/** Was das Blatt zu einem Spieler zeigt (SCRUM-322). */
export interface AttendanceDetails {
  readonly playerId: string;
  readonly name: string;
  /** Rückmeldung zum Termin mit vollem Grund; leer = keine. */
  readonly reply: string;
  /** Darf ein Grund eingetragen werden (fehlt und Einwilligung passt)? */
  readonly editable: boolean;
  /** Der gespeicherte Kommentar der Bewertung – dort steht der Grund. */
  readonly note: string;
}

/** Grund zu „Fehlt“ und volle Rückmeldung eines Spielers (SCRUM-322). Gespeichert wird im Kommentar der Bewertung. */
@Component({
  selector: 'tk-attendance-reason-dialog',
  imports: [Button, Dialog],
  template: `
    <tk-dialog [open]="details() !== null" [title]="details()?.name ?? ''" (closed)="closed.emit()">
      @if (details(); as entry) {
        <form (submit)="submit($event)" novalidate>
          @if (entry.reply) {
            <p class="reply">Rückmeldung: {{ entry.reply }}</p>
          }
          @if (entry.editable) {
            <label class="tk-label">
              Grund (steht als Kommentar in der Bewertung, nur für Trainer)
              <input class="tk-input" name="reason" autocomplete="off" placeholder="z. B. Urlaub oder Schule" [attr.maxlength]="maxLength" [value]="draft()" (input)="type($event)" />
            </label>
          }
          <menu>
            @if (entry.editable) {
              <button tkButton type="button" variant="neutral" (click)="closed.emit()">Abbrechen</button>
              <button tkButton type="submit" variant="primary">Speichern</button>
            } @else {
              <button tkButton type="button" variant="neutral" (click)="closed.emit()">Schließen</button>
            }
          </menu>
        </form>
      }
    </tk-dialog>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AttendanceReasonDialog {
  readonly details = input<AttendanceDetails | null>(null);
  readonly closed = output<void>();
  readonly saved = output<string>();

  protected readonly maxLength = MAX_NOTE_LENGTH;
  /** Beginnt je geöffnetem Spieler mit dem gespeicherten Text; neue Live-Daten überschreiben Getipptes nicht. */
  protected readonly draft = linkedSignal<string, string>({
    source: () => this.details()?.playerId ?? '',
    computation: () => this.details()?.note ?? '',
  });

  protected type(event: Event): void {
    this.draft.set((event.target as HTMLInputElement).value);
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.saved.emit(this.draft().trim());
  }
}
