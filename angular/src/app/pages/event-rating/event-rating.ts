import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { type TeamEvent, formatDate, resultText } from '../../core/events/event';
import { EventsService } from '../../core/events/events.service';
import { LineupService } from '../../core/lineup/lineup.service';
import { lineupIsEmpty, lineupSummary } from '../../core/lineup/lineup';
import { LayoutService, TABLE_MIN_WIDTH, injectNarrowViewport, maxWidth } from '../../core/shell/layout.service';
import { checkMatchConsistency } from '../../core/ratings/match-consistency';
import { type Player, consentRevokedMessage, isConsentRevoked } from '../../core/player/player';
import { CurrentTeam } from '../../core/team/current-team.service';
import { healthLockedMessage, mayStoreHealth } from '../../core/player/consent';
import {
  ATTENDANCES,
  ATTENDANCE_LABELS,
  type Attendance,
  type AttendanceTone,
  GRADE_FIELDS,
  GRADE_LABELS,
  LEGACY_GRADE_HINT,
  MAX_GOALS_OR_ASSISTS,
  MAX_NOTE_LENGTH,
  RATING_VIEWS,
  type RatingField,
  type RatingView,
  attendanceTone,
  calculatedGrade,
  isLegacyGrade,
  matchesView,
  progress,
  ratingScaleOf,
} from '../../core/ratings/rating';
import { type ScaleOption, scaleOptions, scoreLabel } from '../../core/ratings/rating-scale';
import { RatingScaleService } from '../../core/ratings/rating-scale.service';
import { RatingsService } from '../../core/ratings/ratings.service';
import { rsvpCounts, rsvpReason } from '../../core/rsvp/rsvp';
import { RsvpService } from '../../core/rsvp/rsvp.service';
import { SquadService } from '../../core/player/squad.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Chip, type Tone } from '../../ui/chip/chip';
import { Icon } from '../../ui/icon/icon';
import { Weather } from '../../ui/weather/weather';
import { EventDeleteDialog, type EventDeleted } from '../events/event-delete-dialog';
import { EventDialog } from '../events/event-dialog';
import { DeletingNotice } from './deleting-notice';
import { type ColumnSet, columnSets, headFacts, keepHeadersBelowBar, storedText, valueColumnCount } from './desktop-view';
import { EventDetails } from './event-details';
import { MatchCheck } from './match-check';
import { NOTE_KINDS, type NoteKind, RatingNotes } from './rating-notes';
import { SkippedConsentNotice } from './skipped-consent-notice';
import { TacticScenesPanel } from './tactic-scenes-panel';
import { PageHead } from '../../ui/page-head/page-head';
import { SyncStatus } from '../../ui/sync-status/sync-status';

/**
 * Karten statt Tabelle (SCRUM-480): Die kompakte Tabelle passt schon ab 1024 px neben das Seitenmenü, auf Touch-Geräten
 * (größere Schrift und Felder) wie bisher erst ab 1280 px.
 */
const CARDS_MEDIA = `${maxWidth(1023)}, ${maxWidth(TABLE_MIN_WIDTH - 1)} and (pointer: coarse)`;

/**
 * Event bewerten (Figma: Bewertungsmatrix Desktop, Stepper Handy): je Spieler Anwesenheit, vier Teilnoten
 * (daraus die Gesamtnote), bei Spielen Minuten/Tore/Vorlagen, bei Trainings die tatsächlichen Minuten (SCRUM-271), sichtbares Feedback und interne Notiz.
 * Desktop (SCRUM-480): kompakter Kopf, Details auf Abruf, eine Tabelle ohne eigenen Scrollbereich; Kommentar und interne Notiz je Zeile aufklappbar.
 * Darüber die Eventdetails; deren Stift (nur Trainer) öffnet das Event-Formular inkl. „Event löschen“ (SCRUM-285).
 */
@Component({
  selector: 'app-event-rating',
  imports: [NgTemplateOutlet, RouterLink, Button, Card, Chip, Icon, Weather, EventDetails, DeletingNotice, EventDialog, EventDeleteDialog, MatchCheck, TacticScenesPanel, SkippedConsentNotice, PageHead, SyncStatus],
  providers: [RatingNotes],
  templateUrl: './event-rating.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EventRating implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly ratings = inject(RatingsService);
  /** Bewertungsskala des Teams (SCRUM-188): Schulnoten oder Kompetenzstufen. */
  protected readonly scale = inject(RatingScaleService).scale;
  /** Legende der Kurzformen in der Matrix, sobald eine Zeile mit Stufen bewertet wird. */
  protected readonly showLegend = computed(() => this.scale() === 'levels' || this.allPlayers().some((player) => this.usesLevels(player)));
  protected readonly squad = inject(SquadService);
  protected readonly eventsService = inject(EventsService);
  private readonly lineupService = inject(LineupService);
  private readonly rsvp = inject(RsvpService);
  private readonly team = inject(CurrentTeam);
  private readonly layoutMobile = inject(LayoutService).isMobile;
  private readonly narrow = injectNarrowViewport(CARDS_MEDIA);
  /** Einzelkarten-Ansicht (Handy und alles in CARDS_MEDIA); sonst die Tabelle. */
  protected readonly mobile = computed(() => this.layoutMobile() || this.narrow());

  protected readonly attendances = ATTENDANCES;
  protected readonly attendanceLabels = ATTENDANCE_LABELS;
  protected readonly gradeFields = GRADE_FIELDS;
  protected readonly gradeLabels = GRADE_LABELS;
  protected readonly views = RATING_VIEWS;
  protected readonly noteKinds = NOTE_KINDS;
  protected readonly limits = { note: MAX_NOTE_LENGTH, goals: MAX_GOALS_OR_ASSISTS };
  /** Hinweis zu den Trainingsminuten (SCRUM-271): leer lassen = die Belastung wird geschätzt. */
  protected readonly trainingMinutesHint =
    'Tatsächlich trainierte Minuten. Leer = ganze Einheit, bei „Teilweise“ 60 % davon – die Belastung gilt dann als geschätzt.';

  private readonly eventId = toSignal(this.route.paramMap.pipe(map((params) => params.get('id') ?? '')), { initialValue: '' });
  protected readonly view = signal<RatingView>('all');
  protected readonly index = signal(0);

  /** Desktop (SCRUM-480): Eventdetails im Kopf aufgeklappt? */
  protected readonly detailsOpen = signal(false);
  protected readonly columns = signal<ColumnSet>('grades');
  /** Kommentar und interne Notiz je Zeile (aufgeklappt, Entwürfe). */
  protected readonly notes = inject(RatingNotes);
  /** Nicht anwesende Spieler, für die der Trainer trotzdem alle Felder sehen möchte. */
  private readonly fieldsShown = signal<ReadonlySet<string>>(new Set());
  private readonly bar = viewChild<ElementRef<HTMLElement>>('bar');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly event = this.ratings.event;
  /**
   * Event im Bearbeiten-Dialog: ein fester Stand beim Klick auf den Stift, damit ein neuer Firestore-Stand (z. B. das
   * Aufwärmprogramm) die Eingaben im offenen Formular nicht überschreibt. null = Dialog zu.
   */
  protected readonly editing = signal<TeamEvent | null>(null);
  protected readonly deleting = signal<TeamEvent | null>(null);
  protected readonly isGame = computed(() => this.event()?.type === 'Spiel');
  protected readonly ready = computed(() => this.ratings.load() === 'ready' && this.squad.load() === 'ready' && this.eventsService.load() === 'ready');
  protected readonly failed = computed(() => this.ratings.load() === 'error' || this.squad.load() === 'error' || this.eventsService.load() === 'error');
  protected readonly errorText = computed(() => this.ratings.error() || this.squad.error() || this.eventsService.error());

  /** Wird die Bewertung selbst gezeigt (nicht Laden, Fehler, unbekanntes oder gerade gelöschtes Event)? */
  protected readonly rateable = computed(() => {
    const event = this.event();
    return !this.failed() && this.ready() && event !== null && !event.deleting;
  });

  /** Am Desktop unter dem Titel; diese Angaben fehlen dafür in den Eventdetails. */
  protected readonly headFacts = computed(() => {
    const event = this.event();
    return event ? headFacts(event, this.ratings.matchDuration()) : '';
  });
  protected readonly columnSets = computed(() => columnSets(this.isGame(), this.ratings.pointsActive()));
  protected readonly valueColumns = computed(() => valueColumnCount(this.columns(), this.isGame(), this.ratings.pointsActive()));

  /** Für dieses Spiel gespeicherte Aufstellung (nur lesend, nur Trainer; fehlt sie oder lädt sie nicht, bleibt der Block weg). */
  protected readonly lineupView = computed(() => {
    const event = this.event();
    if (!event || event.type !== 'Spiel' || !this.lineupService.canWrite() || this.lineupService.load() !== 'ready') return null;
    const entry = this.lineupService.eventLineups()[event.id];
    return entry && !lineupIsEmpty(entry.assignments) ? lineupSummary(entry.assignments, this.allPlayers()) : null;
  });

  protected readonly allPlayers = computed(() => [...this.squad.players()].sort((a, b) => a.number - b.number));
  protected readonly players = computed(() => this.allPlayers().filter((player) => matchesView(this.ratings.ratingFor(player.id), this.view()) || this.notes.hasDraft(player.id)));
  protected readonly progress = computed(() => progress(this.allPlayers().map((player) => this.ratings.ratingFor(player.id))));
  /** Stimmigkeit von Minuten, Tore und Vorlagen (SCRUM-395); nur bei Spielen, nur Hinweis, blockiert nichts. */
  protected readonly consistency = computed(() =>
    this.isGame() ? checkMatchConsistency(this.allPlayers().map((player) => this.ratings.ratingFor(player.id)), this.ratings.matchDuration()) : null,
  );
  protected readonly current = computed(() => this.players()[Math.min(this.index(), Math.max(0, this.players().length - 1))] ?? null);
  protected readonly currentIndex = computed(() => Math.min(this.index(), Math.max(0, this.players().length - 1)));

  /** Zu-/Absagen zu diesem Termin (SCRUM-205); nur für kommende und kürzlich vergangene Termine geladen. */
  private readonly responses = computed(() => this.rsvp.responsesFor(this.eventId()));
  protected readonly rsvpSummary = computed(() => {
    const responses = this.responses();
    return responses ? rsvpCounts(responses, this.allPlayers()) : null;
  });

  constructor() {
    // Das Event wechselt mit der Adresse: Abos neu starten, Stepper und Filter zurücksetzen.
    effect(() => {
      const id = this.eventId();
      untracked(() => {
        this.notes.reset(); // vor dem Start: Entwürfe gehören noch zum bisherigen Event
        this.fieldsShown.set(new Set());
        this.detailsOpen.set(false);
        this.columns.set('grades');
        this.index.set(0);
        this.view.set('all');
        if (id) this.ratings.start(id);
      });
    });
    // Fenster wird schmaler: Die Karte kennt keine Entwürfe, also vorher speichern.
    effect(() => {
      if (this.mobile()) untracked(() => this.notes.saveAll());
    });
    inject(DestroyRef).onDestroy(() => this.notes.saveAll());
    keepHeadersBelowBar(this.bar, this.host.nativeElement);
  }

  ngOnInit(): void {
    this.squad.start();
    this.eventsService.start();
    this.lineupService.start(); // startet nur für Trainer
  }

  protected formatDate = formatDate;
  protected resultText = resultText;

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

  /** Schild „Zugesagt“, „Abgesagt (Eltern): Grund“ oder „Offen“ je Spieler; null, solange keine Rückmeldungen geladen sind. */
  protected rsvpBadge(player: Player): { readonly label: string; readonly tone: Tone } | null {
    const responses = this.responses();
    if (!responses) return null;
    const response = responses.get(player.id);
    if (!response) return { label: 'Offen', tone: 'neutral' };
    const by = response.by === 'parent' ? ' (Eltern)' : '';
    if (response.status === 'yes') return { label: `Zugesagt${by}`, tone: 'green' };
    const reason = rsvpReason(response.reason);
    return { label: `Abgesagt${by}${reason ? `: ${reason}` : ''}`, tone: 'red' };
  }

  /** Gesamtnote aus Altdaten ohne Einzelkriterien (SCRUM-259): Hinweis statt vier erfundener Teilnoten. */
  protected legacyHint(player: Player): string {
    return isLegacyGrade(this.ratings.ratingFor(player.id)) ? LEGACY_GRADE_HINT : '';
  }

  protected total(player: Player): string {
    const rating = this.ratings.ratingFor(player.id);
    return scoreLabel(calculatedGrade(rating), ratingScaleOf(rating, this.scale()));
  }

  /** Auswahl je Spieler: die Skala seiner Bewertung, ohne Teilnote die des Teams (eine Bewertung mischt nie zwei Skalen). */
  protected optionsFor(player: Player): readonly ScaleOption[] {
    return scaleOptions(ratingScaleOf(this.ratings.ratingFor(player.id), this.scale()));
  }

  protected usesLevels(player: Player): boolean {
    return ratingScaleOf(this.ratings.ratingFor(player.id), this.scale()) === 'levels';
  }

  protected attendanceOf(player: Player): Attendance {
    return this.ratings.ratingFor(player.id).attendance;
  }

  protected tone(player: Player): AttendanceTone {
    return attendanceTone(this.attendanceOf(player));
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected set(player: Player, field: RatingField, value: string): void {
    this.ratings.setField(player.id, field, value);
  }

  /**
   * Minuten eintragen (SCRUM-271). Ein ungültiger Wert (größer als die Dauer, negativ) wird nicht gespeichert; das Feld
   * zeigt danach wieder den gespeicherten Wert, damit nichts angezeigt wird, was nicht zählt.
   */
  protected setMinutes(player: Player, event: Event): void {
    const input = event.target as HTMLInputElement;
    this.ratings.setField(player.id, 'minutes', input.value);
    const stored = this.ratings.ratingFor(player.id).minutes;
    input.value = stored === null ? '' : String(stored);
  }

  /** Punkte im Feld: leer bei 0, damit das Feld nicht mit Nullen gefüllt wirkt. */
  protected pointsText(player: Player): string {
    const points = this.ratings.pointsFor(player.id);
    return points !== 0 ? String(points) : '';
  }

  /** Speichert die Punkte und zeigt im Feld den bereinigten Wert (ungültig wird zu leer = 0). */
  protected setPoints(player: Player, event: Event): void {
    const input = event.target as HTMLInputElement;
    this.ratings.setPoints(player.id, input.value);
    input.value = this.pointsText(player);
  }

  protected setAttendance(player: Player, value: string): void {
    this.fieldsShown.update((shown) => new Set([...shown].filter((id) => id !== player.id)));
    this.set(player, 'attendance', value);
  }

  /** „Fehlt“ und „Nicht im Kader“ brauchen keine Noten und Werte (sie zählen dort auch nicht). */
  protected fieldsHidden(player: Player): boolean {
    const attendance = this.attendanceOf(player);
    return (attendance === 'absent' || attendance === 'excluded') && !this.fieldsShown().has(player.id);
  }

  /** Trotz Abwesenheit gespeicherte Werte der gezeigten Spalten; ohne: „Keine Noten nötig“. */
  protected absentText(player: Player): string {
    const points = this.ratings.pointsActive() ? this.ratings.pointsFor(player.id) : 0;
    const stored = storedText(this.ratings.ratingFor(player.id), points, this.columns(), this.optionsFor(player));
    return stored || (this.columns() === 'grades' ? 'Keine Noten nötig' : 'Keine Werte nötig');
  }

  /** Zeigt die Felder eines nicht anwesenden Spielers; der Fokus geht vom verschwindenden Knopf auf das erste Feld. */
  protected showFields(player: Player, event: Event): void {
    const row = (event.target as HTMLElement).closest('tr');
    this.fieldsShown.update((shown) => new Set(shown).add(player.id));
    afterNextRender(() => row?.querySelector<HTMLElement>('.grade-select, .small')?.focus(), { injector: this.injector });
  }

  protected toggleNotes(player: Player): void {
    if (this.notes.open().has(player.id)) this.closeNotes(player);
    else this.notes.show(player.id);
  }

  /** Der Fokus landet auf dem Knopf der Zeile statt im Nichts. */
  protected closeNotes(player: Player): void {
    this.host.nativeElement.querySelector<HTMLElement>(`[id="note-toggle-${player.id}"]`)?.focus();
    this.notes.hide(player.id);
  }

  protected saveNote(player: Player, kind: NoteKind, value: string): void {
    this.notes.draft(player.id, kind, value);
    this.notes.save(player.id, kind);
  }

  protected setNote(player: Player, value: string): void {
    this.ratings.setPrivateNote(player.id, value);
  }

  protected previous(): void {
    this.index.set(Math.max(0, this.currentIndex() - 1));
  }

  protected next(): void {
    this.index.set(Math.min(this.players().length - 1, this.currentIndex() + 1));
  }

  protected jump(value: string): void {
    this.index.set(Number(value));
  }

  protected setView(value: string): void {
    this.notes.saveAll();
    this.view.set(value as RatingView);
    this.index.set(0);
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
