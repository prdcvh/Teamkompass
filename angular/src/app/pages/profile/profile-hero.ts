import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { type Player, positionText } from '../../core/player/player';
import type { EffectiveStatus } from '../../core/records/availability';
import { ageFromBirthdate, formatDate } from '../../core/shared/dates';
import { Button } from '../../ui/button/button';
import { Hero } from '../../ui/hero/hero';
import { Icon } from '../../ui/icon/icon';
import { PlayerInitials } from '../../ui/player-initials/player-initials';

/** Kopf des Spielerprofils (SCRUM-326): Nummer, Status, Name, Position · Alter, Team; Pfeile zum Spieler davor und danach. */
@Component({
  selector: 'tk-profile-hero',
  imports: [Button, Hero, Icon, PlayerInitials],
  template: `
    @let p = player();
    <tk-hero [heading]="p.name" [number]="p.number" [status]="status()" [meta]="injury()" [note]="facts()" [detail]="team()">
      <div tkHeroAside class="aside">
        <tk-player-initials [name]="p.name" size="lg" />
        <!-- Am Ende der Liste gesperrt, aber erreichbar: Sonst verlöre der Knopf beim letzten Schritt den Fokus. -->
        <div class="steps" role="group" aria-label="Spieler wechseln">
          <button tkButton size="icon" variant="ghost" class="previous" [attr.aria-label]="stepLabel('Vorheriger Spieler', previous())" [attr.aria-disabled]="!previous()" (click)="step(previous())">
            <tk-icon name="chevron-right" />
          </button>
          <button tkButton size="icon" variant="ghost" class="next" [attr.aria-label]="stepLabel('Nächster Spieler', next())" [attr.aria-disabled]="!next()" (click)="step(next())">
            <tk-icon name="chevron-right" />
          </button>
        </div>
      </div>
    </tk-hero>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileHero {
  readonly player = input.required<Player>();
  readonly status = input.required<EffectiveStatus>();
  readonly team = input('');
  readonly previous = input<Player | null>(null);
  readonly next = input<Player | null>(null);
  /** Id des gewählten Spielers. */
  readonly choose = output<string>();

  protected readonly facts = computed(() => {
    const age = ageFromBirthdate(this.player().birthdate);
    return [positionText(this.player()), age === null ? '' : `${age} Jahre`].filter(Boolean).join(' · ');
  });
  protected readonly injury = computed(() => {
    const until = this.player().injuryUntil;
    return this.status() === 'Verletzt' && until ? `ca. bis ${formatDate(until)}` : '';
  });

  protected stepLabel(what: string, player: Player | null): string {
    return player ? `${what}: ${player.name}` : `${what}: keiner`;
  }

  protected step(player: Player | null): void {
    if (player) this.choose.emit(player.id);
  }
}
