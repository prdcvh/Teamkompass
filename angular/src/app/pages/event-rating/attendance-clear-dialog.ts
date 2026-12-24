import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';

/** Rückfrage, bevor ein Tipp auf „Fehlt“ oder „Nicht im Kader“ schon Eingetragenes löscht (SCRUM-322). */
export interface AttendanceClear {
  readonly name: string;
  /** Anzeigename der gewählten Anwesenheit, z. B. „Fehlt“. */
  readonly label: string;
}

@Component({
  selector: 'tk-attendance-clear-dialog',
  imports: [Button, Dialog],
  template: `
    <tk-dialog [open]="pending() !== null" [title]="pending()?.name ?? ''" (closed)="closed.emit()">
      @if (pending(); as entry) {
        <p>Mit „{{ entry.label }}“ werden Noten, Minuten, Tore und Vorlagen dieses Termins gelöscht. Das lässt sich nicht rückgängig machen.</p>
        <menu>
          <button tkButton type="button" variant="neutral" (click)="closed.emit()">Abbrechen</button>
          <button tkButton type="button" variant="primary" class="danger" (click)="confirmed.emit()">Löschen und „{{ entry.label }}“ eintragen</button>
        </menu>
      }
    </tk-dialog>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AttendanceClearDialog {
  readonly pending = input<AttendanceClear | null>(null);
  readonly closed = output<void>();
  readonly confirmed = output<void>();
}
