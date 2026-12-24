import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { TeamEvent } from '../../core/events/event';
import { healthLockedMessage, mayStoreHealth } from '../../core/player/consent';
import { type Player, consentRevokedMessage, isConsentRevoked } from '../../core/player/player';
import { SquadService } from '../../core/player/squad.service';
import { ATTENDANCES, ATTENDANCE_LABELS, type Attendance, attendanceTone } from '../../core/ratings/rating';
import { RatingsService } from '../../core/ratings/ratings.service';
import { rsvpCounts } from '../../core/rsvp/rsvp';
import { RsvpService } from '../../core/rsvp/rsvp.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Chip } from '../../ui/chip/chip';
import { rsvpBadge } from './rsvp-badge';

/** Bereich „Anwesenheit“ der Event-Seite (SCRUM-321): Rückmeldungen und je Spieler eine Zeile mit der Anwesenheit. */
@Component({
  selector: 'tk-attendance-area',
  imports: [RouterLink, Button, Card, Chip],
  templateUrl: './attendance-area.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AttendanceArea {
  private readonly ratings = inject(RatingsService);
  private readonly squad = inject(SquadService);
  private readonly rsvp = inject(RsvpService);
  private readonly team = inject(CurrentTeam);

  readonly event = input.required<TeamEvent>();
  /** Schmale Ansicht: Hinweise stehen ausgeschrieben da, weil es kein Überfahren mit der Maus gibt. */
  readonly mobile = input(false);

  protected readonly attendanceLabels = ATTENDANCE_LABELS;
  protected readonly options = computed(() => ATTENDANCES.filter((option) => option !== 'excluded' || this.event().type === 'Spiel'));
  protected readonly players = computed(() => [...this.squad.players()].sort((a, b) => a.number - b.number));
  private readonly responses = computed(() => this.rsvp.responsesFor(this.event().id));
  protected readonly rsvpSummary = computed(() => {
    const responses = this.responses();
    return responses ? rsvpCounts(responses, this.players()) : null;
  });

  protected revoked(player: Player): boolean {
    return isConsentRevoked(player);
  }

  protected revokedMessage(player: Player): string {
    return consentRevokedMessage(player.name);
  }

  /** Fremder Verein ohne dokumentierte Einwilligung (SCRUM-245): keine Gesundheitsangaben speicherbar. */
  protected locked(player: Player): boolean {
    return !mayStoreHealth(player, this.team.id());
  }

  protected lockedMessage(player: Player): string {
    return healthLockedMessage(player.name);
  }

  protected badge(player: Player) {
    return rsvpBadge(this.responses(), player.id);
  }

  protected attendanceOf(player: Player): Attendance {
    return this.ratings.ratingFor(player.id).attendance;
  }

  protected tone(player: Player) {
    return attendanceTone(this.attendanceOf(player));
  }

  protected set(player: Player, event: Event): void {
    this.ratings.setField(player.id, 'attendance', (event.target as HTMLSelectElement).value);
  }
}
