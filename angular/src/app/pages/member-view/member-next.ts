import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { EventsService } from '../../core/events/events.service';
import { CoachMotifService } from '../../core/motif/coach-motif.service';
import { dayLabel } from '../../core/team/next-up';
import { countdownLabel, daysUntil } from '../../core/team/team';
import { berlinNow } from '../../core/weather/weather';
import { Hero } from '../../ui/hero/hero';
import { MemberData } from './member-data';
import { RsvpPanel } from './rsvp-panel';

/**
 * Große Karte unter „Heute“ für Spieler und Eltern (SCRUM-558), im Stil der Terminkarte der Trainer: Art, Tag, Uhrzeit, Ort.
 * Darunter der eigene Stand mit Zu- und Absage, unverändert aus {@link RsvpPanel}; was schon in der Karte steht, blendet
 * member-next.css dort aus.
 */
@Component({
  selector: 'tk-member-next',
  imports: [Hero, RsvpPanel],
  template: `
    <div class="next-card" [attr.data-size]="size()">
      <!-- Ladefehler meldet die Ansicht selbst, mit „Erneut versuchen“. -->
      @if (events.load() !== 'ready') {
        <tk-hero eyebrow="Nächster Termin" heading="Nächster Termin" loading />
      } @else if (view(); as next) {
        <tk-hero [eyebrow]="next.eyebrow" [heading]="next.heading" [meta]="next.meta" [note]="next.note" [motif]="next.motif" [size]="size()" />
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

  /** Solange ein Check-in offen ist, bleibt die Karte flach: So ist er darunter ohne Scrollen erledigt (SCRUM-329). */
  protected readonly size = computed(() => (this.data.unansweredReport() ? 'compact' : 'hero'));

  protected readonly view = computed(() => {
    const event = this.data.nextEvent();
    if (!event) return null;
    const { date: today } = berlinNow(this.data.now());
    const kind = event.type === 'Spiel' ? 'Spiel' : 'Training';
    return {
      event,
      eyebrow: `Nächstes ${kind}${daysUntil(event.date, today) > 1 ? ` · ${countdownLabel(event.date, today)}` : ''}`,
      heading: event.title || kind,
      meta: [dayLabel(event.date, today), event.startTime ? `${event.startTime} Uhr` : ''].filter(Boolean).join(' · '),
      note: [event.opponent ? `gegen ${event.opponent}` : '', event.location].filter(Boolean).join(' · '),
      motif: this.motifs.motif('spieler-naechster-termin', { eventType: event.type }),
    };
  });
}
