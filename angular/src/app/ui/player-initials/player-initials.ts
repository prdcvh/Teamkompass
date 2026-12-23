import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { playerInitials } from '../../core/player/initials';

/**
 * Platzhalter anstelle eines Spielerfotos (SCRUM-488): Feld mit dem Kürzel aus `playerInitials`. Rein dekorativ
 * (`aria-hidden`) – der volle Name steht immer daneben. `md` für Listen, `lg` für den Profilkopf.
 */
@Component({
  selector: 'tk-player-initials',
  template: '{{ text() }}',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[attr.data-size]': 'size()' },
})
export class PlayerInitials {
  readonly name = input.required<string>();
  readonly size = input<'md' | 'lg'>('md');
  protected readonly text = computed(() => playerInitials(this.name()));
}
