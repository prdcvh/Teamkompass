import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { TeamEvent } from '../../core/events/event';
import { lineupIsEmpty, lineupSummary } from '../../core/lineup/lineup';
import { LineupService } from '../../core/lineup/lineup.service';
import { SquadService } from '../../core/player/squad.service';
import { RatingsService } from '../../core/ratings/ratings.service';
import { Card } from '../../ui/card/card';
import { Weather } from '../../ui/weather/weather';
import { EventDetails } from './event-details';

/** Bereich „Details“ der Event-Seite (SCRUM-321): alle Angaben, Aufwärmprogramm, Reifestand, Kleidung und Aufstellung. */
@Component({
  selector: 'tk-details-area',
  imports: [Card, Weather, EventDetails],
  templateUrl: './details-area.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DetailsArea {
  private readonly lineupService = inject(LineupService);
  private readonly squad = inject(SquadService);
  protected readonly ratings = inject(RatingsService);

  readonly event = input.required<TeamEvent>();
  /** Nur Trainer: Aufwärmprogramm, Punkte und Gegnerprofil. */
  readonly canEdit = input(false);

  /** Für dieses Spiel gespeicherte Aufstellung (nur lesend, nur Trainer; fehlt sie oder lädt sie nicht, bleibt der Block weg). */
  protected readonly lineupView = computed(() => {
    const event = this.event();
    if (event.type !== 'Spiel' || !this.lineupService.canWrite() || this.lineupService.load() !== 'ready') return null;
    const entry = this.lineupService.eventLineups()[event.id];
    if (!entry || lineupIsEmpty(entry.assignments)) return null;
    return lineupSummary(entry.assignments, [...this.squad.players()].sort((a, b) => a.number - b.number));
  });
}
