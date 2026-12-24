import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertsService } from '../../core/alerts/alerts.service';
import { NextUpService } from '../../core/team/next-up.service';
import { TeamService } from '../../core/team/team.service';
import { AlertsPanel } from '../../ui/alerts-panel/alerts-panel';
import { Button } from '../../ui/button/button';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { PageHead } from '../../ui/page-head/page-head';
import { EventAreaMemory } from '../event-rating/event-areas';

/** „Zu erledigen“ (SCRUM-527): alle Aufgaben von „Heute“ – Termine von heute zum Bewerten und die automatischen Hinweise mit Verlauf. */
@Component({
  selector: 'app-tasks',
  imports: [RouterLink, AlertsPanel, Button, ListGroup, ListRow, PageHead],
  templateUrl: './tasks.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Tasks implements OnInit {
  protected readonly team = inject(TeamService);
  protected readonly up = inject(NextUpService);
  private readonly alerts = inject(AlertsService);
  private readonly areas = inject(EventAreaMemory);
  private readonly destroy = inject(DestroyRef);

  protected readonly summary = computed(() => {
    if (!this.alerts.ready()) return '';
    const count = this.up.tasks();
    return count === 0 ? 'Keine offenen Aufgaben' : count === 1 ? '1 offene Aufgabe' : `${count} offene Aufgaben`;
  });

  ngOnInit(): void {
    this.up.follow(this.destroy);
    this.team.start();
  }

  protected rate(eventId: string): void {
    this.areas.remember(eventId, 'rating');
  }
}
