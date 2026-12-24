import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PLAYER_STATUSES, type Player, type PlayerErrors, type PlayerStatus, draftFromPlayer } from '../../core/player/player';
import { SquadService } from '../../core/player/squad.service';
import type { EffectiveStatus } from '../../core/records/availability';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';
import { Field, FieldInput } from '../../ui/field/field';
import { Segmented } from '../../ui/segmented/segmented';

/**
 * Nur den Status eines Spielers ändern (SCRUM-325). Speichert über denselben Weg wie das Spielerformular
 * (`SquadService.save`), also mit denselben Feldern, Prüfungen und Rechten; alles andere bleibt, wie es gerade ist.
 */
@Component({
  selector: 'tk-status-dialog',
  imports: [Button, Dialog, Field, FieldInput, RouterLink, Segmented],
  template: `
    <tk-dialog [open]="open()" title="Status ändern" (closed)="closed.emit()">
      <form (submit)="submit($event)" novalidate>
        <p class="player-name">{{ player()?.name }}</p>
        @if (overlay(); as shown) {
          <p class="overlay">Zurzeit steht dort „{{ shown }}“, weil eine Abwesenheit eingetragen ist. Der Status hier gilt danach.</p>
        }
        <tk-segmented label="Status" [options]="options" [(value)]="status" />
        @if (status() === 'Verletzt') {
          <tk-field label="Ca. verletzt bis" hint="Leer lassen, wenn noch offen." [error]="errors().injuryUntil ?? ''">
            <input tkInput type="date" name="injuryUntil" [value]="until()" (input)="until.set(valueOf($event))" />
          </tk-field>
        }
        @if (errors().status; as text) {
          <!-- Fremder Verein ohne dokumentierte Einwilligung (SCRUM-245). -->
          <p class="error" role="alert">{{ text }} <a [routerLink]="['/profile', player()?.id]" fragment="einwilligung" (click)="closed.emit()">Zum Profil (Einwilligung)</a></p>
        } @else if (otherError(); as text) {
          <p class="error" role="alert">Nicht gespeichert. {{ text }} Das geht über „Bearbeiten“.</p>
        }
        <menu>
          <button tkButton type="button" (click)="closed.emit()">Abbrechen</button>
          <button tkButton type="submit" variant="primary">Speichern</button>
        </menu>
      </form>
    </tk-dialog>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatusDialog {
  private readonly squad = inject(SquadService);

  readonly open = input(false);
  readonly player = input<Player | null>(null);
  /** Was Liste oder Profil gerade zeigen; weicht vom gespeicherten Status ab, solange eine Abwesenheit läuft. */
  readonly shown = input<EffectiveStatus>();
  readonly closed = output<void>();

  protected readonly options = PLAYER_STATUSES.map((status) => ({ value: status, label: status }));
  protected readonly status = signal<PlayerStatus>('Fit');
  protected readonly until = signal('');
  protected readonly errors = signal<PlayerErrors>({});
  protected readonly overlay = computed(() => {
    const [shown, player] = [this.shown(), this.player()];
    return shown && player && shown !== player.status ? shown : null;
  });
  /** Unvollständige alte Daten (z. B. ohne Geburtsdatum): Das Formular prüft den ganzen Spieler. */
  protected readonly otherError = computed(() => {
    const { name, positions, number, birthdate, consentDate } = this.errors();
    return name ?? positions ?? number ?? birthdate ?? consentDate ?? '';
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const player = this.player();
        this.status.set(player?.status ?? 'Fit');
        this.until.set(player?.injuryUntil ?? '');
        this.errors.set({});
      });
    });
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected submit(event: Event): void {
    event.preventDefault();
    // Stand von jetzt, nicht vom Öffnen: Was inzwischen woanders geändert wurde, bleibt. Gelöschte Spieler entstehen nicht neu.
    const current = this.squad.players().find((entry) => entry.id === this.player()?.id);
    const errors = current ? this.squad.save({ ...draftFromPlayer(current), status: this.status(), injuryUntil: this.until() }) : {};
    this.errors.set(errors);
    if (Object.keys(errors).length === 0) this.closed.emit();
  }
}
