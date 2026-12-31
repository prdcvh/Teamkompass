import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RETENTION_OPTIONS } from '../../core/device/workspace';
import { WorkspaceService } from '../../core/device/workspace.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Dialog } from '../../ui/dialog/dialog';

/** „Daten auf diesem Gerät“: Aufbewahrung und lokales Löschen mit Rückfrage. In den Einstellungen der Trainer und unter „Ich“ (SCRUM-572). */
@Component({
  selector: 'tk-device-data-card',
  imports: [Button, Card, Dialog],
  template: `
    <tk-card>
      <div class="panel">
        <h2>Daten auf diesem Gerät</h2>
        <label class="field">
          <span>Wie lange aufbewahren?</span>
          <select class="tk-input" (change)="setRetention($event)">
            @for (option of retentionOptions; track option.days) {
              <option [value]="option.days" [selected]="workspace.retentionDays() === option.days">{{ option.label }}</option>
            }
          </select>
        </label>
        <div>
          <button tkButton type="button" (click)="confirmClear.set(true)">Daten auf diesem Gerät löschen</button>
        </div>
        @if (cleared()) {
          <p class="muted" role="status">Die Daten auf diesem Gerät wurden gelöscht.</p>
        }
      </div>
    </tk-card>

    <tk-dialog [open]="confirmClear()" title="Daten auf diesem Gerät löschen?" (closed)="confirmClear.set(false)">
      <p>Gelöscht werden nur die Teamdaten auf diesem Gerät. Was für das Team gespeichert ist, bleibt erhalten.</p>
      <div class="confirm-actions">
        <button tkButton type="button" (click)="confirmClear.set(false)">Abbrechen</button>
        <button tkButton type="button" variant="primary" (click)="clear()">Daten löschen</button>
      </div>
    </tk-dialog>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DeviceDataCard {
  protected readonly workspace = inject(WorkspaceService);
  protected readonly retentionOptions = RETENTION_OPTIONS;
  protected readonly confirmClear = signal(false);
  protected readonly cleared = signal(false);

  protected setRetention(event: Event): void {
    this.workspace.setRetention(Number((event.target as HTMLSelectElement).value));
  }

  protected clear(): void {
    this.workspace.clearLocalData();
    this.confirmClear.set(false);
    this.cleared.set(true);
  }
}
