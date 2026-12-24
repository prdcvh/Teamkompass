import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { TeamEvent } from '../../core/events/event';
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
  ratingScaleOf,
} from '../../core/ratings/rating';
import { type ScaleOption, scaleOptions, scoreLabel } from '../../core/ratings/rating-scale';
import { RatingScaleService } from '../../core/ratings/rating-scale.service';
import { RatingsService } from '../../core/ratings/ratings.service';
import { RsvpService } from '../../core/rsvp/rsvp.service';
import { SquadService } from '../../core/player/squad.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Chip } from '../../ui/chip/chip';
import { SyncStatus } from '../../ui/sync-status/sync-status';
import { type ColumnSet, columnSets, publishHeight, storedText, valueColumnCount } from './desktop-view';
import { MatchCheck } from './match-check';
import { NOTE_KINDS, type NoteKind, RatingNotes } from './rating-notes';
import { rsvpBadge } from './rsvp-badge';
import { TacticScenesPanel } from './tactic-scenes-panel';
import { attendanceClear } from './attendance-clear';
import { AttendanceClearDialog } from './attendance-clear-dialog';

/**
 * Bereich „Bewertung“ der Event-Seite (Figma: Bewertungsmatrix Desktop, Stepper Handy): je Spieler Anwesenheit, vier
 * Teilnoten (daraus die Gesamtnote), bei Spielen Minuten/Tore/Vorlagen, bei Trainings die tatsächlichen Minuten
 * (SCRUM-271), sichtbares Feedback und interne Notiz. Desktop (SCRUM-480): eine Tabelle ohne eigenen Scrollbereich;
 * Kommentar und interne Notiz je Zeile aufklappbar. Die Entwürfe dazu (`RatingNotes`) gehören der Seite.
 */
@Component({
  selector: 'tk-rating-area',
  imports: [RouterLink, Button, Card, Chip, MatchCheck, TacticScenesPanel, SyncStatus, AttendanceClearDialog],
  templateUrl: './rating-area.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RatingArea {
  protected readonly ratings = inject(RatingsService);
  /** Bewertungsskala des Teams (SCRUM-188): Schulnoten oder Kompetenzstufen. */
  protected readonly scale = inject(RatingScaleService).scale;
  /** Legende der Kurzformen in der Matrix, sobald eine Zeile mit Stufen bewertet wird. */
  protected readonly showLegend = computed(() => this.scale() === 'levels' || this.allPlayers().some((player) => this.usesLevels(player)));
  protected readonly squad = inject(SquadService);
  private readonly rsvp = inject(RsvpService);
  private readonly team = inject(CurrentTeam);

  readonly event = input.required<TeamEvent>();
  /** Einzelkarten-Ansicht (Handy und schmales Fenster); sonst die Tabelle. */
  readonly mobile = input(false);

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

  protected readonly view = signal<RatingView>('all');
  protected readonly index = signal(0);

  protected readonly columns = signal<ColumnSet>('grades');
  /** Kommentar und interne Notiz je Zeile (aufgeklappt, Entwürfe). */
  protected readonly notes = inject(RatingNotes);
  /** Nicht anwesende Spieler, für die der Trainer trotzdem alle Felder sehen möchte. */
  private readonly fieldsShown = signal<ReadonlySet<string>>(new Set());
  private readonly bar = viewChild<ElementRef<HTMLElement>>('bar');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  private readonly eventId = computed(() => this.event().id);
  protected readonly isGame = computed(() => this.event().type === 'Spiel');
  protected readonly columnSets = computed(() => columnSets(this.isGame(), this.ratings.pointsActive()));
  protected readonly valueColumns = computed(() => valueColumnCount(this.columns(), this.isGame(), this.ratings.pointsActive()));
  protected readonly allPlayers = computed(() => [...this.squad.players()].sort((a, b) => a.number - b.number));
  protected readonly players = computed(() => this.allPlayers().filter((player) => matchesView(this.ratings.ratingFor(player.id), this.view()) || this.notes.hasDraft(player.id)));
  /** Stimmigkeit von Minuten, Tore und Vorlagen (SCRUM-395); nur bei Spielen, nur Hinweis, blockiert nichts. */
  protected readonly consistency = computed(() =>
    this.isGame() ? checkMatchConsistency(this.allPlayers().map((player) => this.ratings.ratingFor(player.id)), this.ratings.matchDuration()) : null,
  );
  protected readonly current = computed(() => this.players()[Math.min(this.index(), Math.max(0, this.players().length - 1))] ?? null);
  protected readonly currentIndex = computed(() => Math.min(this.index(), Math.max(0, this.players().length - 1)));

  /** Zu-/Absagen zu diesem Termin (SCRUM-205); nur für kommende und kürzlich vergangene Termine geladen. */
  private readonly responses = computed(() => this.rsvp.responsesFor(this.eventId()));

  /** Dieselbe Rückfrage wie in „Anwesenheit“, bevor „Fehlt“ oder „Nicht im Kader“ etwas löscht (SCRUM-535). */
  protected readonly clearing = attendanceClear(this.eventId, this.allPlayers, (id, attendance) => {
    this.fieldsShown.update((shown) => new Set([...shown].filter((entry) => entry !== id)));
    this.ratings.setField(id, 'attendance', attendance);
  });

  constructor() {
    // Das Event wechselt mit der Adresse: Stepper, Filter und Spaltenwahl zurücksetzen.
    effect(() => {
      this.eventId();
      untracked(() => {
        this.fieldsShown.set(new Set());
        this.columns.set('grades');
        this.index.set(0);
        this.view.set('all');
      });
    });
    // Fenster wird schmaler: Die Karte kennt keine Entwürfe, also vorher speichern.
    effect(() => {
      if (this.mobile()) untracked(() => this.notes.saveAll());
    });
    inject(DestroyRef).onDestroy(() => this.notes.saveAll());
    publishHeight(this.bar, this.host.nativeElement, '--rating-bar-height');
  }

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
  protected rsvpBadge(player: Player) {
    return rsvpBadge(this.responses(), player.id);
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

  /**
   * Die Liste zeigt sofort wieder den gespeicherten Wert: Nach „Abbrechen“ ändert sich die Bindung nicht, also stellt
   * auch nichts das Element zurück. Wird wirklich geschrieben, setzt die Bindung den neuen Wert. Der Fokus bleibt auf der
   * Liste, damit er nach der Rückfrage dorthin zurückkehrt (Safari fokussiert sie nicht immer selbst).
   */
  protected setAttendance(player: Player, event: Event): void {
    const select = event.target as HTMLSelectElement;
    const attendance = select.value as Attendance;
    select.value = this.attendanceOf(player);
    select.focus({ preventScroll: true });
    this.clearing.request(player.id, attendance);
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
}
