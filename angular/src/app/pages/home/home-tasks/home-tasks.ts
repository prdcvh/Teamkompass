import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { hintTarget } from '../../../core/alerts/hint-target';
import { AlertsService } from '../../../core/alerts/alerts.service';
import { NextUpService } from '../../../core/team/next-up.service';
import { ListRow } from '../../../ui/list-row/list-row';
import { Skeleton } from '../../../ui/skeleton/skeleton';

/** „Zu erledigen“ auf der Seite „Heute“ (SCRUM-319): die ersten Aufgaben als Zeilen, alle anderen hinter „Alle“ auf /aufgaben. */
@Component({
  selector: 'app-home-tasks',
  imports: [RouterLink, ListRow, Skeleton],
  templateUrl: './home-tasks.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeTasks {
  /** So viele Zeilen; die Zahl daneben nennt immer alle. */
  readonly max = input(3);

  protected readonly alerts = inject(AlertsService);
  private readonly up = inject(NextUpService);
  protected readonly count = this.up.tasks;

  protected readonly rows = computed(() => {
    // Was schon die große Karte als Hauptaktion zeigt, steht hier nicht noch einmal.
    const shown = this.up.next()?.event.id;
    return [
      ...this.up.toRate().filter(({ event }) => event.id !== shown).map(({ event, open }) => ({ key: `heute:${event.id}`, title: 'Heute bewerten', note: `${event.title || event.type} · ${open} offen`, link: `/events/${event.id}`, fragment: undefined as string | undefined })),
      ...this.alerts.result().hints.map((hint) => ({ key: hint.key, title: hint.title, note: hint.subject, ...hintTarget(hint) })),
    ].slice(0, this.max());
  });
  /** Nicht alles lesbar: Dann darf „keine Aufgaben“ nicht wie eine Entwarnung klingen. */
  protected readonly unchecked = computed(() => this.alerts.incomplete() || this.alerts.loadIncomplete());
}
