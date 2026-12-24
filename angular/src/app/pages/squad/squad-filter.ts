import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { STANDARD_POSITIONS } from '../../core/player/player';
import { SORT_OPTIONS, type SortKey } from '../../core/player/squad-list';
import { SquadService } from '../../core/player/squad.service';
import { ListFilters } from '../../core/shell/list-filters';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';
import { FilterChips } from '../../ui/filter-chips/filter-chips';

/** Blatt „Filtern und sortieren“ der Kaderliste (SCRUM-325). Wirkt sofort; der Stand liegt in `ListFilters`. */
@Component({
  selector: 'tk-squad-filter',
  imports: [Button, Dialog, FilterChips],
  template: `
    <tk-dialog [open]="open()" title="Filtern und sortieren" (closed)="closed.emit()">
      <section>
        <h3>Position</h3>
        <tk-filter-chips label="Position" [options]="positions()" [selected]="[filters.squadPosition()]" (selectedChange)="filters.squadPosition.set(chosen($event, filters.squadPosition()) ?? 'all')" />
      </section>
      <section>
        <h3>Sortieren nach</h3>
        <tk-filter-chips label="Sortieren nach" [options]="sorts" [selected]="[filters.squadSort()]" (selectedChange)="filters.squadSort.set(chosen($event, filters.squadSort()) ?? 'number')" />
      </section>
      <div class="confirm-actions">
        <button tkButton type="button" (click)="reset()">Zurücksetzen</button>
        <button tkButton type="button" variant="primary" (click)="closed.emit()">Fertig</button>
      </div>
    </tk-dialog>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SquadFilter {
  protected readonly filters = inject(ListFilters);
  private readonly squad = inject(SquadService);

  readonly open = input(false);
  readonly closed = output<void>();

  protected readonly sorts = SORT_OPTIONS.map(({ key, label }) => ({ value: key, label }));
  /** Nur Positionen, die im Kader vorkommen (auch eigene); eine gewählte bleibt abwählbar, auch wenn ihr letzter Spieler weg ist. */
  protected readonly positions = computed(() => {
    const used = new Set(this.squad.players().flatMap((player) => player.positions));
    if (this.filters.squadPosition() !== 'all') used.add(this.filters.squadPosition());
    const standard = STANDARD_POSITIONS.filter((position) => used.delete(position));
    return [...standard, ...used].map((position) => ({ value: position, label: position }));
  });

  /** Es gilt immer höchstens eine: die neu angetippte; `undefined`, wenn die bisherige abgewählt wurde. */
  protected chosen<T extends string>(selected: readonly T[], before: T): T | undefined {
    return selected.find((value) => value !== before);
  }

  protected reset(): void {
    this.filters.squadPosition.set('all');
    this.filters.squadSort.set('number' satisfies SortKey);
  }
}
