import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { TeamEvent } from '../../core/events/event';
import { healthLockedMessage, mayGiveReason, mayStoreHealth } from '../../core/player/consent';
import { type Player, consentRevokedMessage, isConsentRevoked } from '../../core/player/player';
import { SquadService } from '../../core/player/squad.service';
import { ATTENDANCES, ATTENDANCE_LABELS, type Attendance, GRADE_FIELDS, type Rating, attendanceTone } from '../../core/ratings/rating';
import { RatingsService } from '../../core/ratings/ratings.service';
import { rsvpCounts, rsvpReason } from '../../core/rsvp/rsvp';
import { RsvpService } from '../../core/rsvp/rsvp.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Chip } from '../../ui/chip/chip';
import { Icon, type IconName } from '../../ui/icon/icon';
import { ToastService } from '../../ui/toast/toast.service';
import { type AttendanceClear, AttendanceClearDialog } from './attendance-clear-dialog';
import { type AttendanceDetails, AttendanceReasonDialog } from './attendance-reason-dialog';

/** Die wählbaren Werte; „Offen“ ist „nichts gewählt“. */
type Choice = Exclude<Attendance, 'open'>;

const ICONS: Readonly<Record<Choice, IconName>> = { present: 'check', limited: 'partial', absent: 'close', excluded: 'ban' };
/** Spaltenüberschriften mit Trennstellen: Eine Spalte ist nur so breit wie ihr Knopf. */
const COLUMN_LABELS: Readonly<Record<Choice, string>> = { present: 'An\u00ADwesend', limited: 'Teil\u00ADweise', absent: 'Fehlt', excluded: 'Nicht im Kader' };
/** Längere Texte stehen erst im Blatt: So bleibt die Zeile niedrig und nichts wird abgeschnitten. */
const PREVIEW_MAX = 24;
/** Einträge ohne eigentlichen Grund: Hier fehlt er noch. */
const NO_REASON: readonly string[] = ['', 'Fehlt', 'Abgesagt'];

/** Gibt es zu diesem Termin schon etwas, das „Fehlt“ bzw. „Nicht im Kader“ löschen würde? */
const hasEntries = (rating: Rating): boolean =>
  GRADE_FIELDS.some((field) => rating[field] !== null) || rating.legacyGrade !== undefined || [rating.minutes, rating.goals, rating.assists].some((value) => !!value);

/** Was die Zeile eines Spielers außer Name und Auswahl zeigt. */
interface Line {
  readonly reply: { readonly text: string; readonly status: 'yes' | 'no' } | null;
  readonly reason: string;
  /** `reason` ist gespeicherter Text (Grund der Automatik oder Kommentar des Trainers), kein Hinweis zum Antippen. */
  readonly stored: boolean;
  /** Lässt sich antippen: Grund eintragen oder die volle Rückmeldung lesen. */
  readonly opens: boolean;
}

/**
 * Bereich „Anwesenheit“ der Event-Seite (SCRUM-321, SCRUM-322): der ganze Kader als kompakte Zeilen, ein Tipp setzt und
 * speichert die Anwesenheit. Darüber Zähler, Filter „Nur offene“ und „Alle anwesend“ mit „Rückgängig“.
 */
@Component({
  selector: 'tk-attendance-area',
  imports: [NgTemplateOutlet, RouterLink, Button, Card, Chip, Icon, AttendanceClearDialog, AttendanceReasonDialog],
  templateUrl: './attendance-area.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-options]': 'options().length' },
})
export class AttendanceArea {
  protected readonly ratings = inject(RatingsService);
  private readonly squad = inject(SquadService);
  private readonly rsvp = inject(RsvpService);
  private readonly team = inject(CurrentTeam);
  private readonly toast = inject(ToastService);

  readonly event = input.required<TeamEvent>();
  /** Schmale Ansicht: Hinweise stehen ausgeschrieben da, weil es kein Überfahren mit der Maus gibt. */
  readonly mobile = input(false);

  protected readonly labels = ATTENDANCE_LABELS;
  protected readonly icons = ICONS;
  protected readonly columnLabels = COLUMN_LABELS;
  protected readonly options = computed(() => ATTENDANCES.filter((option): option is Choice => option !== 'open' && (option !== 'excluded' || this.event().type === 'Spiel')));
  protected readonly players = computed(() => [...this.squad.players()].sort((a, b) => a.number - b.number));
  private readonly responses = computed(() => this.rsvp.responsesFor(this.event().id));
  protected readonly rsvpSummary = computed(() => {
    const responses = this.responses();
    return responses ? rsvpCounts(responses, this.players()) : null;
  });

  protected readonly counts = computed(() => {
    const counts: Record<Attendance, number> = { open: 0, present: 0, limited: 0, absent: 0, excluded: 0 };
    for (const player of this.players()) counts[this.attendanceOf(player)] += 1;
    return counts;
  });

  private readonly eventId = computed(() => this.event().id);
  /** null = alle Spieler; sonst die beim Einschalten offenen, damit beim Tippen keine Zeile unter dem Finger verschwindet. */
  private readonly filtered = linkedSignal<string, ReadonlySet<string> | null>({ source: this.eventId, computation: () => null });
  protected readonly onlyOpen = computed(() => this.filtered() !== null);
  protected readonly shown = computed(() => {
    const kept = this.filtered();
    if (!kept) return this.players();
    return this.players().filter((player) => kept.has(player.id) || this.attendanceOf(player) === 'open' || this.ratings.unsaved().has(player.id));
  });

  private readonly openedId = signal<string | null>(null);
  protected readonly details = computed<AttendanceDetails | null>(() => {
    const player = this.players().find((entry) => entry.id === this.openedId());
    if (!player) return null;
    return {
      playerId: player.id,
      name: `${player.number} · ${player.name}`,
      reply: this.replyText(player),
      editable: this.reasonEditable(player),
      note: this.ratings.ratingFor(player.id).note,
    };
  });

  /** Tipp, der erst nach einer Rückfrage geschrieben wird. */
  private readonly asked = linkedSignal<string, { readonly id: string; readonly choice: Choice } | null>({ source: this.eventId, computation: () => null });
  protected readonly clear = computed<AttendanceClear | null>(() => {
    const asked = this.asked();
    const player = asked && this.players().find((entry) => entry.id === asked.id);
    return player ? { name: `${player.number} · ${player.name}`, label: ATTENDANCE_LABELS[asked.choice] } : null;
  });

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

  protected attendanceOf(player: Player): Attendance {
    return this.ratings.ratingFor(player.id).attendance;
  }

  protected tone(player: Player) {
    return attendanceTone(this.attendanceOf(player));
  }

  protected line(player: Player): Line {
    const response = this.responses()?.get(player.id);
    const editable = this.reasonEditable(player);
    const note = this.ratings.ratingFor(player.id).note.trim();
    const why = response?.status === 'no' ? rsvpReason(response.reason) : '';
    // Der Text steht ohne „Grund:“ da: Es kann auch ein früherer Kommentar aus der Bewertung sein.
    const text = editable && !NO_REASON.includes(note) ? note.replace(/^Abgesagt: /, '') : '';
    const stored = text !== '' && text.length <= PREVIEW_MAX;
    const hidden = text !== '' || (!editable && why.length > PREVIEW_MAX);
    const reason = stored ? text : hidden ? 'Grund ansehen' : editable ? 'Grund eintragen' : '';
    if (!response) return { reply: null, reason, stored, opens: editable };
    // Ein kurzer Absagegrund steht direkt dahinter, außer er steht schon als Grund darunter.
    const label = this.replyLabel(player);
    const reply = !editable && why !== '' && why.length <= PREVIEW_MAX ? `${label}: ${why}` : label;
    return { reply: { text: reply, status: response.status }, reason, stored, opens: editable || why !== '' };
  }

  /**
   * Ein Tipp setzt den Wert; derselbe noch einmal nimmt ihn zurück auf „Offen“ (außer er ist noch nicht gespeichert).
   * Würde er Noten oder Einsatzdaten löschen, kommt zuerst eine Rückfrage.
   */
  protected choose(player: Player, choice: Choice): void {
    const again = this.attendanceOf(player) === choice && !this.ratings.unsaved().has(player.id);
    const next = again ? 'open' : choice;
    if ((next === 'absent' || next === 'excluded') && hasEntries(this.ratings.ratingFor(player.id))) this.asked.set({ id: player.id, choice });
    else this.ratings.setField(player.id, 'attendance', next);
  }

  protected confirmClear(): void {
    const asked = this.asked();
    if (asked) this.ratings.setField(asked.id, 'attendance', asked.choice);
    this.keepEntries();
  }

  protected keepEntries(): void {
    this.asked.set(null);
  }

  protected toggleOnlyOpen(): void {
    this.filtered.set(this.filtered() ? null : new Set(this.players().filter((player) => this.attendanceOf(player) === 'open').map((player) => player.id)));
  }

  /** Setzt nur die noch offenen Spieler auf anwesend und bietet „Rückgängig“ an. */
  protected allPresent(): void {
    const eventId = this.eventId();
    const changed: { id: string; revision: number }[] = [];
    let cancelled = 0;
    for (const player of this.players()) {
      if (this.attendanceOf(player) !== 'open' || !this.ratings.setField(player.id, 'attendance', 'present')) continue;
      changed.push({ id: player.id, revision: this.ratings.attendanceRevision(player.id) });
      if (this.responses()?.get(player.id)?.status === 'no') cancelled += 1;
    }
    if (changed.length === 0) return;
    const note = cancelled ? ` (${cancelled} mit Absage)` : '';
    this.toast.show(`${changed.length} Spieler auf anwesend gesetzt${note}`, { action: { label: 'Rückgängig', run: () => this.undo(eventId, changed) } });
  }

  /** Nimmt genau diese Spieler zurück – außer jemand hat ihre Anwesenheit danach selbst geändert. */
  private undo(eventId: string, changed: readonly { readonly id: string; readonly revision: number }[]): void {
    if (this.ratings.eventId() !== eventId || this.ratings.load() !== 'ready') {
      this.toast.show('Nicht rückgängig gemacht: Der Termin ist nicht mehr geöffnet.', { tone: 'error' });
      return;
    }
    let reverted = 0;
    for (const { id, revision } of changed) {
      if (this.ratings.attendanceRevision(id) !== revision || this.ratings.ratingFor(id).attendance !== 'present') continue;
      if (this.ratings.setField(id, 'attendance', 'open')) reverted += 1;
    }
    const kept = changed.length - reverted;
    this.toast.show(`${reverted} Spieler wieder offen${kept ? ` · ${kept} inzwischen geändert, bleibt so` : ''}`);
  }

  protected open(player: Player): void {
    this.openedId.set(player.id);
  }

  protected close(): void {
    this.openedId.set(null);
  }

  protected saveReason(value: string): void {
    const player = this.players().find((entry) => entry.id === this.openedId());
    if (player && this.reasonEditable(player) && value !== this.ratings.ratingFor(player.id).note) this.ratings.setField(player.id, 'note', value);
    this.close();
  }

  /** Dieselbe Grenze wie beim Absagegrund (SCRUM-245): nicht bei widerrufener bzw. im fremden Verein fehlender Einwilligung. */
  private reasonEditable(player: Player): boolean {
    return this.ratings.canWrite() && this.attendanceOf(player) === 'absent' && mayGiveReason(player, this.team.id());
  }

  private replyLabel(player: Player): string {
    const response = this.responses()?.get(player.id);
    if (!response) return '';
    return `${response.status === 'yes' ? 'Zugesagt' : 'Abgesagt'}${response.by === 'parent' ? ' (Eltern)' : ''}`;
  }

  private replyText(player: Player): string {
    const response = this.responses()?.get(player.id);
    const why = response?.status === 'no' ? rsvpReason(response.reason) : '';
    return why ? `${this.replyLabel(player)}: ${why}` : this.replyLabel(player);
  }
}
