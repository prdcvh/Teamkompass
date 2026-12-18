import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { formatDate } from '../../core/events/event';
import { COMPLAINT_CONSENT_TEXT, COMPLAINT_CONSENT_TITLE } from '../../core/player/consent';
import { type Player, draftFromPlayer } from '../../core/player/player';
import { SquadService } from '../../core/player/squad.service';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';

type Pending = 'grant' | 'withdraw' | 'delete';

/**
 * Gesonderte Zusatz-Einwilligung für die Check-in-Frage nach Schmerzen/Krankheit (SCRUM-273), im Einwilligungsbereich
 * des Profils (nur Trainer). Nur bei dokumentierter Einwilligung eintragbar; ohne Zusatz wird die Frage nicht gestellt
 * (die Regeln lehnen die Felder ab). Nach Widerruf des Zusatzes lassen sich die Einträge mit Beschwerden löschen –
 * gelöscht wird nur nach Rückfrage, nie automatisch.
 */
@Component({
  selector: 'tk-complaint-consent',
  imports: [Button, Dialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="addon" data-test="complaint-consent">
      <h3>Zusatz: Frage nach Schmerzen/Krankheit</h3>
      <p>
        @if (granted()) {
          Zusatz-Einwilligung dokumentiert@if (player().complaintConsentDate) { am {{ formatDate(player().complaintConsentDate!) }}}. Im Check-in wird freiwillig nach Schmerzen oder Krankheit gefragt.
        } @else {
          Nicht eingetragen – die Frage nach Schmerzen oder Krankheit wird nicht gestellt.@if (player().consentStatus !== 'granted') { Eintragen geht erst, wenn die Einwilligung dokumentiert ist.}
        }
      </p>
      <details>
        <summary>Text der Zusatz-Einwilligung</summary>
        <p><b>{{ title }}</b></p>
        <p>{{ text }}</p>
        <p class="muted">Der Zusatz steht auch auf dem Ausdruck „Einwilligung drucken“ (eigenes Kreuz und Unterschrift).</p>
      </details>
      <div class="actions">
        @if (granted()) {
          <button tkButton size="sm" type="button" (click)="ask('withdraw')">Zusatz widerrufen</button>
        } @else if (player().consentStatus === 'granted') {
          <button tkButton size="sm" type="button" variant="primary" (click)="ask('grant')">Zusatz liegt vor – als dokumentiert eintragen</button>
        }
        @if (!granted() && storedCount() > 0) {
          <button tkButton size="sm" type="button" class="danger" (click)="ask('delete')">{{ storedCount() }} Check-in(s) mit Beschwerden löschen</button>
        }
      </div>
    </div>

    <tk-dialog [open]="pending() !== null" [title]="dialogTitle()" (closed)="pending.set(null)">
      <p>{{ dialogText() }}</p>
      @if (failed()) {
        <p class="error" role="alert">Das hat nicht geklappt. Bitte Verbindung prüfen und erneut versuchen.</p>
      }
      <div class="confirm-actions">
        <button tkButton type="button" (click)="pending.set(null)">Abbrechen</button>
        <button tkButton type="button" variant="primary" [disabled]="busy()" (click)="confirm()">{{ busy() ? 'Bitte warten …' : confirmLabel() }}</button>
      </div>
    </tk-dialog>
  `,
  styles: `
    :host { display: block; }
    .addon { display: grid; gap: var(--tk-space-2, 8px); padding-top: var(--tk-space-3, 12px); border-top: 1px solid var(--tk-line); }
    h3 { margin: 0; font-size: var(--tk-text-md); }
    p { margin: 0; }
    .muted { color: var(--tk-muted); font-size: var(--tk-text-sm); }
    .actions { display: flex; flex-wrap: wrap; gap: var(--tk-space-2, 8px); }
    /* .tk-button davor: gewinnt wie bisher gegen die Knopf-Variante (Style-Reihenfolge, SCRUM-458). */
    .tk-button.danger { color: var(--tk-red); }
    .error { color: var(--tk-red); }
    .confirm-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--tk-space-2, 8px); }
  `,
})
export class ComplaintConsent {
  private readonly squad = inject(SquadService);
  private readonly reports = inject(SelfReportsService);

  readonly player = input.required<Player>();

  protected readonly title = COMPLAINT_CONSENT_TITLE;
  protected readonly text = COMPLAINT_CONSENT_TEXT;
  protected readonly formatDate = formatDate;
  protected readonly granted = computed(() => this.player().consentStatus === 'granted' && this.player().complaintConsent === true);
  /** Befinden-Einträge dieses Spielers mit einer Beschwerden-Angabe. */
  protected readonly storedCount = computed(() =>
    this.reports.playerId() === this.player().id ? [...this.reports.wellness().values()].filter((entry) => !!entry.complaint).length : 0,
  );

  protected readonly pending = signal<Pending | null>(null);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  protected readonly dialogTitle = computed(() =>
    this.pending() === 'grant' ? 'Zusatz-Einwilligung dokumentieren?' : this.pending() === 'withdraw' ? 'Zusatz-Einwilligung widerrufen?' : 'Beschwerden-Angaben löschen?',
  );
  protected readonly dialogText = computed(() => {
    const name = this.player().name;
    switch (this.pending()) {
      case 'grant':
        return `Bitte nur bestätigen, wenn der unterschriebene Zusatz für ${name} vorliegt (eigenes Kreuz auf dem Einwilligungsbogen). Gespeichert wird das heutige Datum.`;
      case 'withdraw':
        return `Ab sofort wird ${name} im Check-in nicht mehr nach Schmerzen oder Krankheit gefragt. Bereits gemeldete Angaben bleiben, bis du sie löschst.`;
      case 'delete':
        return `Alle ${this.storedCount()} Check-in(s) von ${name} mit einer Beschwerden-Angabe werden gelöscht – mit den übrigen Befindens-Antworten dieser Tage (Müdigkeit, Schlaf, Muskelkater, Stress). Die Anstrengung bleibt. Das lässt sich nicht rückgängig machen.`;
      default:
        return '';
    }
  });
  protected readonly confirmLabel = computed(() => (this.pending() === 'grant' ? 'Ja, liegt vor' : this.pending() === 'withdraw' ? 'Widerrufen' : 'Endgültig löschen'));

  protected ask(kind: Pending): void {
    this.failed.set(false);
    this.pending.set(kind);
  }

  protected async confirm(): Promise<void> {
    const kind = this.pending();
    if (!kind || this.busy()) return;
    this.busy.set(true);
    try {
      const ok = kind === 'delete' ? await this.reports.removeComplaintEntries() : this.saveConsent(kind === 'grant');
      if (ok) this.pending.set(null);
      else this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  private saveConsent(granted: boolean): boolean {
    return Object.keys(this.squad.save({ ...draftFromPlayer(this.player()), complaintConsent: granted })).length === 0;
  }
}
