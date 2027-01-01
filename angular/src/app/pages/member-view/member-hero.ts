import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { type Player, positionText } from '../../core/player/player';
import { ageFromBirthdate, formatDate } from '../../core/shared/dates';
import { Hero } from '../../ui/hero/hero';
import { PlayerInitials } from '../../ui/player-initials/player-initials';
import { MemberData } from './member-data';

/** Profilkopf unter „Ich“ (SCRUM-558), im Stil des Spielerprofils der Trainer: Nummer, Status, Name, Position · Alter. */
@Component({
  selector: 'tk-member-hero',
  imports: [Hero, PlayerInitials],
  template: `
    @let p = player();
    <tk-hero [heading]="p.name" [number]="p.number" [status]="p.healthHidden ? '' : data.status()" [meta]="injury()" [note]="facts()" [detail]="p.birthdate ? 'Geboren am ' + formatDate(p.birthdate) : ''">
      <tk-player-initials tkHeroAside [name]="p.name" size="lg" />
    </tk-hero>
    @if (p.healthHidden) {
      <p class="health-hidden">Gesundheitsangaben ausgeblendet (Einwilligung widerrufen)</p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberHero {
  readonly player = input.required<Player>();

  protected readonly data = inject(MemberData);
  protected readonly formatDate = formatDate;
  protected readonly facts = computed(() => {
    const age = ageFromBirthdate(this.player().birthdate);
    return [positionText(this.player()), age === null ? '' : `${age} Jahre`].filter(Boolean).join(' · ');
  });
  protected readonly injury = computed(() => {
    const { injuryUntil, healthHidden } = this.player();
    return !healthHidden && this.data.status() === 'Verletzt' && injuryUntil ? `ca. bis ${formatDate(injuryUntil)}` : '';
  });
}
