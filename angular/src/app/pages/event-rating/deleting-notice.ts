import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import type { TeamEvent } from '../../core/events/event';
import { EventsService } from '../../core/events/events.service';
import { Button } from '../../ui/button/button';

/**
 * Hinweis statt der Bewertung, solange ein Termin gelöscht wird oder das Löschen unterbrochen wurde (SCRUM-513). Der Trainer
 * kann es fortsetzen oder den Termin behalten – so bleibt kein Termin dauerhaft gesperrt.
 */
@Component({
  selector: 'tk-deleting-notice',
  imports: [Button],
  templateUrl: './deleting-notice.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DeletingNotice {
  protected readonly events = inject(EventsService);

  readonly event = input.required<TeamEvent>();
  /** „Löschen fortsetzen“: öffnet dieselbe Rückfrage wie beim Löschen. */
  readonly resumeRequested = output<void>();

  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  protected async keep(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    try {
      this.failed.set(!(await this.events.keep(this.event().id)));
    } finally {
      this.busy.set(false);
    }
  }
}
