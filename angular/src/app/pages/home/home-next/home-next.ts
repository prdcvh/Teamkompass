import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { TeamEvent } from '../../../core/events/event';
import { EventsService } from '../../../core/events/events.service';
import { CoachMotifService } from '../../../core/motif/coach-motif.service';
import { SquadService } from '../../../core/player/squad.service';
import { rsvpCounts } from '../../../core/rsvp/rsvp';
import { RsvpService } from '../../../core/rsvp/rsvp.service';
import { dayLabel, timeLabel } from '../../../core/team/next-up';
import { NextUpService } from '../../../core/team/next-up.service';
import { countdownLabel, daysUntil } from '../../../core/team/team';
import { TeamService } from '../../../core/team/team.service';
import { Button } from '../../../ui/button/button';
import { Hero } from '../../../ui/hero/hero';
import { Icon } from '../../../ui/icon/icon';
import type { StatusGroup } from '../../../ui/status-bar/status-segments';
import { Weather } from '../../../ui/weather/weather';
import { EventAreaMemory } from '../../event-rating/event-areas';

/**
 * Große Karte der Seite „Heute“ (SCRUM-319): der Termin, der gerade zählt, mit genau einer Hauptaktion je nach Uhrzeit –
 * vorher Zu- und Absagen, am Tag Live-Modus bzw. Anwesenheit, danach Bewerten. Ohne Termin und in einer Pause klein.
 */
@Component({
  selector: 'app-home-next',
  imports: [RouterLink, Button, Hero, Icon, Weather],
  templateUrl: './home-next.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeNext {
  protected readonly team = inject(TeamService);
  protected readonly events = inject(EventsService);
  private readonly squad = inject(SquadService);
  private readonly rsvp = inject(RsvpService);
  private readonly motifs = inject(CoachMotifService);
  private readonly areas = inject(EventAreaMemory);
  private readonly up = inject(NextUpService);

  protected readonly error = computed(() => (this.events.load() === 'error' ? this.events.error() || 'Die Termine konnten nicht geladen werden.' : ''));
  protected readonly loading = computed(() => !this.error() && this.events.load() !== 'ready');

  protected readonly view = computed(() => {
    const next = this.up.next();
    const today = this.up.today();
    if (!next) return null;
    const { event, phase, running } = next;
    const paused = this.up.paused();
    const days = daysUntil(event.date, today);
    const kind = event.type === 'Spiel' ? 'Spiel' : 'Training';
    const match = event.type === 'Spiel' && event.opponent ? `gegen ${event.opponent}` : '';
    const ratings = phase === 'after' ? this.up.ratings(event) : null;
    return {
      event,
      phase,
      paused,
      eyebrow: paused ? this.pause() : running ? `${kind} läuft` : phase === 'after' ? `${kind} vorbei` : `Nächstes ${kind}${days > 1 ? ` · ${countdownLabel(event.date, today)}` : ''}`,
      heading: event.title || kind,
      meta: [dayLabel(event.date, today), timeLabel(event)].filter(Boolean).join(' · '),
      note: [match, event.location].filter(Boolean).join(' · '),
      motif: this.motifs.motif('start-naechster-termin', { eventType: paused ? null : event.type, paused }),
      ...(paused ? { groups: undefined, groupsLabel: '', detail: '' } : phase === 'after' ? this.rated(ratings) : this.answers(event)),
      action: this.action(event, phase, ratings?.open ?? null),
    };
  });

  protected readonly pause = computed(() => this.up.pause()?.text ?? '');
  protected readonly emptyMotif = computed(() => this.motifs.motif('start-naechster-termin', { eventType: null, paused: this.up.paused() }));

  private action(event: TeamEvent, phase: 'before' | 'today' | 'after', open: number | null) {
    const page = ['/events', event.id];
    if (phase === 'after') return { label: open ? `Bewerten (${open} offen)` : 'Bewerten', link: page, live: false, rate: true };
    if (phase === 'before') return { label: 'Zu- und Absagen ansehen', link: page, live: false, rate: false };
    if (event.type === 'Training') return { label: 'Live-Modus starten', link: [...page, 'live'], live: true, rate: false };
    return { label: 'Anwesenheit eintragen', link: page, live: false, rate: false };
  }

  /** Zu- und Absagen als Zahlen; solange sie fehlen, steht das da statt einer falschen Null. */
  private answers(event: TeamEvent): { groups: readonly StatusGroup[] | undefined; groupsLabel: string; detail: string } {
    const none = { groups: undefined, groupsLabel: '' };
    if (this.squad.load() !== 'ready') return { ...none, detail: this.squad.load() === 'error' ? 'Kader nicht geladen' : '' };
    const players = this.squad.players();
    if (!players.length) return { ...none, detail: 'Noch keine Spieler im Kader' };
    const responses = this.rsvp.responsesFor(event.id);
    if (!responses) return { ...none, detail: 'Zu- und Absagen noch nicht geladen' };
    const { yes, no, open } = rsvpCounts(responses, players);
    return {
      groupsLabel: 'Zu- und Absagen',
      detail: '',
      groups: [
        { label: 'zugesagt', value: yes, tone: 'green' },
        { label: 'abgesagt', value: no, tone: 'red' },
        { label: 'offen', value: open, tone: 'neutral' },
      ],
    };
  }

  private rated(ratings: { readonly open: number; readonly total: number } | null): { groups: readonly StatusGroup[] | undefined; groupsLabel: string; detail: string } {
    if (!ratings) return { groups: undefined, groupsLabel: '', detail: '' };
    return {
      groupsLabel: 'Bewertungen',
      detail: '',
      groups: [
        { label: 'bewertet', value: ratings.total - ratings.open, tone: 'green' },
        { label: 'offen', value: ratings.open, tone: 'neutral' },
      ],
    };
  }

  /** Am selben Tag öffnet die Event-Seite sonst die Anwesenheit; „Bewerten“ führt direkt zur Bewertung. */
  protected remember(event: TeamEvent, rate: boolean): void {
    this.areas.remember(event.id, rate ? 'rating' : 'attendance');
  }
}
