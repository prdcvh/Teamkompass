import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { Player } from '../../core/player/player';
import { SquadService } from '../../core/player/squad.service';
import type { EffectiveStatus } from '../../core/records/availability';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';
import { Menu, type MenuItem } from '../../ui/menu/menu';
import { PlayerDialog } from './player-dialog';
import { StatusDialog } from './status-dialog';

/**
 * Aktionen an einem Spieler samt ihren Dialogen (SCRUM-325): anlegen, bearbeiten, Status ändern, löschen. Einmal je Seite, damit
 * Kaderliste und Profil dasselbe können. Mit `menuFor` zeigt der Baustein selbst das Menü „…“ (Profil); die Liste ruft die
 * Methoden auf. Nur für Trainer einbauen.
 */
@Component({
  selector: 'tk-player-actions',
  imports: [Button, Dialog, Menu, PlayerDialog, StatusDialog],
  template: `
    @if (menuFor(); as player) {
      <tk-menu [label]="'Aktionen für ' + player.name" [items]="menuItems()" />
    }
    @if (used()) {
      <tk-player-dialog [open]="opened() === 'edit'" [player]="target()" (closed)="opened.set(null)" (deleteRequested)="askDelete($event)" />
      <tk-status-dialog [open]="opened() === 'status'" [player]="target()" [shown]="shown()" (closed)="opened.set(null)" />
      <tk-dialog [open]="opened() === 'delete'" title="Spieler löschen?" (closed)="opened.set(null)">
        <p>
          „{{ target()?.name }}“ wird mit allen Bewertungen, Förderplänen, Abwesenheiten und Messwerten gelöscht. Das lässt sich nicht
          rückgängig machen.
        </p>
        @if (deleteFailed()) {
          <p class="error" role="alert">Löschen fehlgeschlagen. Bitte Verbindung prüfen und erneut versuchen.</p>
        }
        <div class="confirm-actions">
          <button tkButton type="button" (click)="opened.set(null)">Abbrechen</button>
          <button tkButton type="button" variant="primary" [disabled]="deleteBusy()" (click)="confirmDelete()">{{ deleteBusy() ? 'Löscht …' : 'Endgültig löschen' }}</button>
        </div>
      </tk-dialog>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlayerActions {
  private readonly squad = inject(SquadService);
  private readonly router = inject(Router);

  /** Spieler, für den das Menü „…“ gilt; leer = kein Menü. */
  readonly menuFor = input<Player | null>(null);
  /** Angezeigter Status dieses Spielers (laufende Abwesenheit geht vor). */
  readonly menuStatus = input<EffectiveStatus>();
  readonly deleted = output<void>();

  protected readonly opened = signal<'edit' | 'status' | 'delete' | null>(null);
  /** Die Dialoge entstehen erst beim ersten Gebrauch: Die meisten Seitenaufrufe brauchen keinen. */
  protected readonly used = signal(false);
  /** Betroffener Spieler; leer beim Anlegen. */
  protected readonly target = signal<Player | null>(null);
  protected readonly shown = signal<EffectiveStatus | undefined>(undefined);
  protected readonly deleteFailed = signal(false);
  protected readonly deleteBusy = signal(false);

  protected readonly menuItems = computed<readonly MenuItem[]>(() => {
    const player = this.menuFor();
    if (!player) return [];
    return [...this.itemsFor(player, this.menuStatus()), { label: 'Spieler-Zugänge verwalten', icon: 'key', run: () => void this.router.navigateByUrl('/zugaenge') }];
  });

  /** „Bearbeiten“ und „Status ändern“ für eine Zeile oder das Menü. */
  itemsFor(player: Player, shown?: EffectiveStatus): MenuItem[] {
    return [
      { label: 'Bearbeiten', icon: 'edit', run: () => this.edit(player) },
      { label: 'Status ändern', icon: 'repeat', run: () => this.changeStatus(player, shown) },
    ];
  }

  create(): void {
    this.target.set(null);
    this.show('edit');
  }

  edit(player: Player): void {
    if (!this.squad.canWrite()) return;
    this.target.set(player);
    this.show('edit');
  }

  changeStatus(player: Player, shown?: EffectiveStatus): void {
    if (!this.squad.canWrite()) return;
    this.target.set(player);
    this.shown.set(shown);
    this.show('status');
  }

  askDelete(player: Player): void {
    this.deleteFailed.set(false);
    this.target.set(player);
    this.show('delete');
  }

  private show(dialog: 'edit' | 'status' | 'delete'): void {
    this.used.set(true);
    this.opened.set(dialog);
  }

  protected async confirmDelete(): Promise<void> {
    const player = this.target();
    if (!player || this.deleteBusy()) return; // Doppelklick: nur ein Löschlauf
    this.deleteBusy.set(true);
    this.deleteFailed.set(false);
    try {
      if (await this.squad.remove(player.id)) {
        this.opened.set(null);
        this.deleted.emit();
      } else this.deleteFailed.set(true);
    } finally {
      this.deleteBusy.set(false);
    }
  }
}
