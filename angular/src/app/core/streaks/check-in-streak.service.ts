import { Injectable, computed, inject } from '@angular/core';
import type { Player } from '../player/player';
import { BreaksStore } from '../planning/breaks-store';
import { ProfileService } from '../profile/profile.service';
import { RecordsStateService } from '../records/records-state.service';
import { SelfReportsService } from '../self-report/self-reports.service';
import { type StreakResult, checkInStreak } from './streak';

/**
 * `hidden`: keine Serie für diesen Zugang. Eine Zahl gibt es erst, wenn Angaben, Termine, Abwesenheiten und Pausen geladen sind
 * (sonst flackert sie, und ohne Pausen wäre sie zu niedrig).
 */
export type StreakState = 'hidden' | 'loading' | 'error' | 'ready';

/**
 * Die eigene Check-in-Serie (SCRUM-194) an einer Stelle: Flamme in der Kopfzeile und Bestätigung nach dem Check-in
 * (SCRUM-329) zeigen so immer dieselbe Zahl. Die Rechnung steht in `streak.ts`; die Pausen startet, wer sie zeigt.
 */
@Injectable({ providedIn: 'root' })
export class CheckInStreakService {
  private readonly reports = inject(SelfReportsService);
  private readonly profile = inject(ProfileService);
  private readonly records = inject(RecordsStateService);
  private readonly breaks = inject(BreaksStore);

  /** Pausen des Teams und Abwesenheiten/Verletzungen des Spielers: Sie schützen die Serie. */
  readonly pauses = computed(() => ({ breaks: this.breaks.breaks(), absences: this.records.absences() }));

  /** Termine mit Angabe. Eine neue zählt erst, wenn sie bestätigt gespeichert ist. */
  readonly answered = computed(() => [...this.reports.reports().keys()].filter((id) => !this.reports.checkIns.unconfirmed().has(id)));

  /** Ohne Einwilligung sind Abwesenheiten nicht lesbar: dann ließe sich der Pause-Schutz nicht zusichern, also keine Serie. */
  allowed(player: Player): boolean {
    return this.reports.canAnswer() && !player.healthHidden;
  }

  state(player: Player): StreakState {
    if (!this.allowed(player)) return 'hidden';
    if (this.reports.failed() || this.profile.error() || this.records.error() || this.breaks.load() === 'error') return 'error';
    return this.reports.loaded() && this.profile.playerId() !== null && !this.profile.loading() && this.records.ready() && this.breaks.load() === 'ready' ? 'ready' : 'loading';
  }

  of(answered: readonly string[], now: Date): StreakResult {
    return checkInStreak(this.profile.items(), new Set(answered), this.pauses(), now);
  }
}
