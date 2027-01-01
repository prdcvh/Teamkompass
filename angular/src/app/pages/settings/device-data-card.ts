import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { NOTHING_UNSENT, UnsentChangesService, hasUnsent, unsentHeadline } from '../../core/auth/unsent-changes.service';
import { DeviceDataService } from '../../core/device/device-data.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Dialog } from '../../ui/dialog/dialog';

/**
 * „Daten auf diesem Gerät“: wann sie verschwinden und sofort löschen, mit Rückfrage. In den Einstellungen der Trainer und
 * unter „Ich“ (SCRUM-572). Eine Aufbewahrungsdauer gibt es nicht mehr, sie hatte nie eine Wirkung (SCRUM-573).
 */
@Component({
  selector: 'tk-device-data-card',
  imports: [Button, Card, Dialog],
  template: `
    <tk-card>
      <div class="panel">
        <h2>Daten auf diesem Gerät</h2>
        <p class="muted">Damit sie schnell öffnet und auch ohne Netz geht, merkt sich die App Teamdaten auf diesem Gerät. Beim Abmelden werden sie hier gelöscht.</p>
        <div>
          <button tkButton type="button" (click)="ask()">Daten auf diesem Gerät löschen</button>
        </div>
        @if (device.justCleared()) {
          <p class="muted" role="status">Die Daten auf diesem Gerät wurden gelöscht. Die App hat neu geladen.</p>
        }
      </div>
    </tk-card>

    <tk-dialog [open]="step() !== 'closed'" title="Daten auf diesem Gerät löschen?" (closed)="close()">
      @if (step() === 'failed') {
        <p role="alert"><strong>Die Daten auf diesem Gerät konnten nicht vollständig gelöscht werden.</strong></p>
        <p>Schließe alle anderen Tabs und Fenster mit dieser App. Lade die App dann neu und lösche noch einmal.</p>
        <div class="confirm-actions">
          <button tkButton type="button" variant="primary" (click)="close()">App neu laden</button>
        </div>
      } @else {
        @if (waiting()) {
          <p role="alert"><strong>{{ headline() }}</strong></p>
        }
        <p>Gelöscht werden die Teamdaten und der Verlauf auf diesem Gerät. Deine Einstellungen zur Darstellung bleiben. Was für das Team gespeichert ist, bleibt erhalten.</p>
        <p><strong>Eingaben, die noch nicht gespeichert sind, gehen verloren.</strong></p>
        <p>Du bleibst angemeldet. Die App lädt danach neu, auch in anderen Tabs, und braucht dafür Internet. Was du dann ansiehst, merkt sie sich wieder. Soll nichts auf diesem Gerät bleiben, melde dich ab.</p>
        <div class="confirm-actions">
          <button tkButton type="button" [variant]="waiting() ? 'primary' : 'neutral'" [disabled]="step() === 'clearing'" (click)="close()">{{ waiting() ? 'Warten' : 'Abbrechen' }}</button>
          <button tkButton type="button" [variant]="waiting() ? 'neutral' : 'primary'" [disabled]="step() !== 'ready'" (click)="clear()">
            @switch (step()) {
              @case ('checking') { Wird geprüft … }
              @case ('clearing') { Wird gelöscht … }
              @default { {{ waiting() ? 'Trotzdem löschen' : 'Daten löschen' }} }
            }
          </button>
        </div>
      }
    </tk-dialog>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DeviceDataCard {
  protected readonly device = inject(DeviceDataService);
  private readonly unsentChanges = inject(UnsentChangesService);
  /** checking: kurz nachsehen, ob noch Änderungen auf das Netz warten. Beim Löschen lässt sich der Dialog nicht schließen. */
  protected readonly step = signal<'closed' | 'checking' | 'ready' | 'clearing' | 'failed'>('closed');
  private readonly unsent = signal(NOTHING_UNSENT);
  protected readonly waiting = computed(() => hasUnsent(this.unsent()));
  protected readonly headline = computed(() => unsentHeadline(this.unsent()));
  /** Zählt jedes Öffnen: Eine späte Antwort gehört sonst zu einem schon geschlossenen Dialog. */
  private round = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.device.justCleared.set(false));
  }

  protected async ask(): Promise<void> {
    const round = ++this.round;
    this.device.justCleared.set(false);
    this.unsent.set(NOTHING_UNSENT);
    this.step.set('checking');
    const unsent = await this.unsentChanges.check();
    if (round !== this.round || this.step() !== 'checking') return;
    this.unsent.set(unsent);
    this.step.set('ready');
  }

  protected close(): void {
    // Nach einem Fehlschlag hat dieser Tab keine Verbindung mehr: weiter geht es nur mit Neuladen.
    if (this.step() === 'failed') this.device.reload();
    else if (this.step() !== 'clearing') this.step.set('closed');
  }

  protected async clear(): Promise<void> {
    if (this.step() !== 'ready') return;
    this.step.set('clearing');
    if (!(await this.device.clear())) this.step.set('failed');
  }
}
