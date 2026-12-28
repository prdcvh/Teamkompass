import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { EventsService } from '../../core/events/events.service';
import { CoachMotifService } from '../../core/motif/coach-motif.service';
import { dayLabel, timeLabel } from '../../core/team/next-up';
import { countdownLabel, daysUntil } from '../../core/team/team';
import { berlinNow } from '../../core/weather/weather';
import type { Tone } from '../../ui/chip/chip';
import { Hero } from '../../ui/hero/hero';
import { MemberData } from './member-data';
import { RsvpPanel } from './rsvp-panel';

const ANSWERS: Readonly<Record<'yes' | 'no' | 'open', { readonly label: string; readonly tone: Tone }>> = {
  yes: { label: 'Zugesagt', tone: 'green' },
  no: { label: 'Abgesagt', tone: 'red' },
  open: { label: 'Noch offen', tone: 'amber' },
};

/**
 * Große Karte unter „Heute“ für Spieler und Eltern (SCRUM-558), im Stil der Terminkarte der Trainer: Art, Tag, Uhrzeit, Ort und
 * die eigene Antwort. Zu- und Absage darunter kommt unverändert aus {@link RsvpPanel}; was schon in der Karte steht, blendet
 * member-next.css dort aus.
 */
@Component({
  selector: 'tk-member-next',
  imports: [Hero, RsvpPanel],
  template: `
    <div class="next-card">
      @if (events.load() === 'error') {
        <tk-hero size="compact" eyebrow="Nächster Termin" heading="Nächster Termin" [error]="events.error() || 'Die Termine konnten nicht geladen werden.'" (retry)="retry()" />
      } @else if (events.load() !== 'ready') {
        <tk-hero eyebrow="Nächster Termin" heading="Nächster Termin" loading />
      } @else if (view(); as next) {
        <tk-hero [eyebrow]="next.eyebrow" [heading]="next.heading" [meta]="next.meta" [note]="next.note" [status]="next.answer?.label ?? ''" [statusTone]="next.answer?.tone" [motif]="next.motif" />
        <tk-rsvp-panel [next]="next.event" />
      } @else {
        <tk-hero size="compact" heading="Kein Termin geplant" />
      }
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberNext {
  protected readonly events = inject(EventsService);
  private readonly data = inject(MemberData);
  private readonly motifs = inject(CoachMotifService);

  protected readonly view = computed(() => {
    const event = this.data.nextEvent();
    if (!event) return null;
    const { date: today } = berlinNow(this.data.now());
    const kind = event.type === 'Spiel' ? 'Spiel' : 'Training';
    const answer = this.data.answerTo(event);
    return {
      event,
      eyebrow: `Nächstes ${kind}${daysUntil(event.date, today) > 1 ? ` · ${countdownLabel(event.date, today)}` : ''}`,
      heading: event.title || kind,
      meta: [dayLabel(event.date, today), timeLabel(event)].filter(Boolean).join(' · '),
      note: [event.opponent ? `gegen ${event.opponent}` : '', event.location].filter(Boolean).join(' · '),
      answer: answer && ANSWERS[answer],
      motif: this.motifs.motif('spieler-naechster-termin', { eventType: event.type }),
    };
  });

  protected retry(): void {
    this.events.stop();
    this.events.start();
  }
}
