import { type Signal, computed, inject, linkedSignal } from '@angular/core';
import type { Player } from '../../core/player/player';
import { ATTENDANCE_LABELS, type Attendance, GRADE_FIELDS, type Rating } from '../../core/ratings/rating';
import { RatingsService } from '../../core/ratings/ratings.service';
import type { AttendanceClear } from './attendance-clear-dialog';

/** Gibt es zu diesem Termin schon etwas, das „Fehlt“ bzw. „Nicht im Kader“ löschen würde? */
const hasEntries = (rating: Rating): boolean =>
  GRADE_FIELDS.some((field) => rating[field] !== null) || rating.legacyGrade !== undefined || [rating.minutes, rating.goals, rating.assists].some((value) => !!value);

/**
 * Anwesenheit setzen, mit Rückfrage, falls dabei Noten oder Einsatzdaten verloren gingen (SCRUM-322, SCRUM-535).
 * Gemeinsam für „Anwesenheit“ und „Bewertung“; dazu gehört `<tk-attendance-clear-dialog>`. Im Injektionskontext aufrufen.
 */
export function attendanceClear(eventId: Signal<string>, players: Signal<readonly Player[]>, apply: (playerId: string, attendance: Attendance) => void) {
  const ratings = inject(RatingsService);
  /** Wahl, die erst nach einer Rückfrage geschrieben wird; ein anderes Event verwirft sie. */
  const asked = linkedSignal<string, { readonly id: string; readonly attendance: Attendance } | null>({ source: eventId, computation: () => null });
  return {
    pending: computed<AttendanceClear | null>(() => {
      const entry = asked();
      const player = entry && players().find((item) => item.id === entry.id);
      return player ? { name: `${player.number} · ${player.name}`, label: ATTENDANCE_LABELS[entry.attendance] } : null;
    }),
    request(playerId: string, attendance: Attendance): void {
      if (ratings.canWrite() && (attendance === 'absent' || attendance === 'excluded') && hasEntries(ratings.ratingFor(playerId))) asked.set({ id: playerId, attendance });
      else apply(playerId, attendance);
    },
    confirm(): void {
      const entry = asked();
      if (entry) apply(entry.id, entry.attendance);
      asked.set(null);
    },
    cancel(): void {
      asked.set(null);
    },
  };
}
