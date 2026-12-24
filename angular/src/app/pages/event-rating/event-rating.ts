import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, effect, inject, linkedSignal, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { type TeamEvent, formatDate, resultText } from '../../core/events/event';
import { EventsService } from '../../core/events/events.service';
import { LineupService } from '../../core/lineup/lineup.service';
import { LayoutService, TABLE_MIN_WIDTH, injectNarrowViewport, maxWidth } from '../../core/shell/layout.service';
import { progress } from '../../core/ratings/rating';
import { RatingsService } from '../../core/ratings/ratings.service';
import { SquadService } from '../../core/player/squad.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Icon } from '../../ui/icon/icon';
import { PageHead } from '../../ui/page-head/page-head';
import { Segmented } from '../../ui/segmented/segmented';
import { Weather } from '../../ui/weather/weather';
import { EventDeleteDialog, type EventDeleted } from '../events/event-delete-dialog';
import { EventDialog } from '../events/event-dialog';
import { AttendanceArea } from './attendance-area';
import { DeletingNotice } from './deleting-notice';
import { publishHeight } from './desktop-view';
import { DetailsArea } from './details-area';
import { EVENT_AREAS, type EventArea, EventAreaMemory, defaultArea } from './event-areas';
import { RatingArea } from './rating-area';
import { RatingNotes } from './rating-notes';
import { SkippedConsentNotice } from './skipped-consent-notice';

/**
 * Karten statt Tabelle (SCRUM-480): Die kompakte Tabelle passt schon ab 1024 px neben das Seitenmenü, auf Touch-Geräten
 * (größere Schrift und Felder) wie bisher erst ab 1280 px.
 */
const CARDS_MEDIA = `${maxWidth(1023)}, ${maxWidth(TABLE_MIN_WIDTH - 1)} and (pointer: coarse)`;

/**
 * Event-Seite (SCRUM-321): Kopf mit Datum, Uhrzeit, Ort und Wetter, darunter die Bereiche „Anwesenheit“, „Bewertung“ und
 * „Details“ mit festem Fortschritt. Der Stift im Kopf (nur Trainer) öffnet das Event-Formular inkl. „Event löschen“
 * (SCRUM-285).
 */
@Component({
  selector: 'app-event-rating',
  imports: [NgTemplateOutlet, RouterLink, Button, Card, Icon, PageHead, Segmented, Weather, AttendanceArea, RatingArea, DetailsArea, DeletingNotice, EventDialog, EventDeleteDialog, SkippedConsentNotice],
  providers: [RatingNotes],
  templateUrl: './event-rating.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EventRating implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly ratings = inject(RatingsService);
  protected readonly squad = inject(SquadService);
  protected readonly eventsService = inject(EventsService);
  private readonly lineupService = inject(LineupService);
  private readonly areaMemory = inject(EventAreaMemory);
  private readonly layoutMobile = inject(LayoutService).isMobile;
  private readonly narrow = injectNarrowViewport(CARDS_MEDIA);
  /** Einzelkarten-Ansicht (Handy und alles in CARDS_MEDIA); sonst die Tabelle. */
  protected readonly mobile = computed(() => this.layoutMobile() || this.narrow());

  protected readonly areaOptions = EVENT_AREAS;
  private readonly eventId = toSignal(this.route.paramMap.pipe(map((params) => params.get('id') ?? '')), { initialValue: '' });
  private readonly notes = inject(RatingNotes);
  private readonly areaBar = viewChild<ElementRef<HTMLElement>>('areaBar');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly event = this.ratings.event;
  private readonly shownId = computed(() => this.event()?.id ?? '');
  /**
   * Offener Bereich: die eigene letzte Wahl, sonst nach dem Datum. Steht fest, sobald das Event da ist – Mitternacht oder
   * neue Daten wechseln ihn nicht unter den Händen weg.
   */
  protected readonly area = linkedSignal<string, EventArea>({
    source: this.shownId,
    computation: (id) =>
      untracked(() => {
        const event = this.event();
        return event ? (this.areaMemory.recall(id) ?? defaultArea(event.date, new Date())) : 'attendance';
      }),
  });
  /**
   * Event im Bearbeiten-Dialog: ein fester Stand beim Klick auf den Stift, damit ein neuer Firestore-Stand (z. B. das
   * Aufwärmprogramm) die Eingaben im offenen Formular nicht überschreibt. null = Dialog zu.
   */
  protected readonly editing = signal<TeamEvent | null>(null);
  protected readonly deleting = signal<TeamEvent | null>(null);
  protected readonly ready = computed(() => this.ratings.load() === 'ready' && this.squad.load() === 'ready' && this.eventsService.load() === 'ready');
  protected readonly failed = computed(() => this.ratings.load() === 'error' || this.squad.load() === 'error' || this.eventsService.load() === 'error');
  protected readonly errorText = computed(() => this.ratings.error() || this.squad.error() || this.eventsService.error());

  /** Wird die Bewertung selbst gezeigt (nicht Laden, Fehler, unbekanntes oder gerade gelöschtes Event)? */
  protected readonly rateable = computed(() => {
    const event = this.event();
    return !this.failed() && this.ready() && event !== null && !event.deleting;
  });

  /** „Datum · Uhrzeit · Ort“ unter dem Titel. */
  protected readonly when = computed(() => {
    const event = this.event();
    if (!event) return '';
    return [formatDate(event.date), event.startTime ? `${event.startTime}\u00A0Uhr` : '', event.location].filter((part) => part.trim() !== '').join(' · ');
  });
  protected readonly liveAllowed = computed(() => {
    const event = this.event();
    return event !== null && event.type === 'Training' && this.ratings.canWrite() && !event.deleting;
  });
  protected readonly progress = computed(() => progress(this.squad.players().map((player) => this.ratings.ratingFor(player.id))));

  constructor() {
    // Das Event wechselt mit der Adresse: Abos neu starten.
    effect(() => {
      const id = this.eventId();
      untracked(() => {
        this.notes.reset(); // vor dem Start: Entwürfe gehören noch zum bisherigen Event
        if (id) this.ratings.start(id);
      });
    });
    inject(DestroyRef).onDestroy(() => this.notes.saveAll());
    publishHeight(this.areaBar, this.host.nativeElement, '--area-bar-height');
  }

  ngOnInit(): void {
    this.squad.start();
    this.eventsService.start();
    this.lineupService.start(); // startet nur für Trainer
  }

  protected resultText = resultText;

  protected selectArea(area: EventArea): void {
    this.notes.saveAll();
    this.area.set(area);
    this.areaMemory.remember(this.shownId(), area);
  }

  protected startEdit(): void {
    const event = this.event();
    if (event && this.eventsService.canWrite()) this.editing.set(event);
  }

  protected closeEdit(): void {
    this.editing.set(null);
  }

  /** „Event löschen“ im Formular: Formular schließen, Rückfrage (inkl. Serien-Auswahl) öffnen. */
  protected askDelete(event: TeamEvent): void {
    this.editing.set(null);
    this.deleting.set(event);
  }

  protected cancelDelete(): void {
    this.deleting.set(null);
  }

  /** Nach dem Löschen gibt es diese Seite nicht mehr: zurück zur Eventliste (dort steht der Fortschritt der Serien-Löschung). */
  protected onDeleted(result: EventDeleted): void {
    this.deleting.set(null);
    void this.router.navigate(['/events'], result.series ? { queryParams: { 'serie-geloescht': '1' } } : {});
  }

  protected retry(): void {
    this.ratings.stop();
    this.ratings.start(this.eventId());
    if (this.squad.load() === 'error') {
      this.squad.stop();
      this.squad.start();
    }
    if (this.eventsService.load() === 'error') {
      this.eventsService.stop();
      this.eventsService.start();
    }
  }
}
