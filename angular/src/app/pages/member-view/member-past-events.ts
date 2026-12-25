import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { formatDate } from '../../core/events/event';
import { countsForStats, noteWord } from '../../core/profile/profile';
import { ATTENDANCE_LABELS, LEGACY_GRADE_HINT, calculatedGrade, isLegacyGrade } from '../../core/ratings/rating';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { MemberData } from './member-data';

/** So viele der neuesten vergangenen Termine stehen nach dem Aufklappen da (SCRUM-402). */
const PAST_PREVIEW = 5;

/**
 * Vergangene Termine mit den eigenen Werten für Spieler und Eltern: Note nur, wenn veröffentlicht, nie Kommentare
 * (SCRUM-115). Standardmäßig eingeklappt, dann zuerst die 5 neuesten (SCRUM-402).
 */
@Component({
  selector: 'tk-member-past-events',
  imports: [Button, Card],
  template: `
    <tk-card>
      @if (entries().length === 0) {
        <div class="empty"><p>Es gibt noch keine erfassten Termine.</p></div>
      } @else {
        <button tkButton size="sm" type="button" class="history-toggle" data-testid="history-toggle" aria-controls="past-events-list" [attr.aria-expanded]="open()" (click)="toggle()">
          @if (open()) { Vergangene Termine einklappen } @else { Vergangene Termine ({{ entries().length }}) anzeigen }
        </button>
        @if (open()) {
          <div id="past-events-list">
            <ul class="history">
              @for (entry of visible(); track entry.event.id) {
                <li>
                  <div>
                    <strong>{{ entry.event.title }}</strong>
                    <small>
                      {{ formatDate(entry.event.date) }} · {{ entry.event.type }}@if (entry.event.goalsFor !== null && entry.event.goalsAgainst !== null) { · {{ entry.event.goalsFor }}:{{ entry.event.goalsAgainst }}} · {{ attendanceLabels[entry.rating.attendance] }}@if (data.gradesShown() && entry.grade !== null) { · {{ noteWord(data.scaleOf(entry.rating)) }} {{ data.gradeOf({ rating: entry.rating, grade: entry.grade }) }}@if (isLegacyGrade(entry.rating)) { · {{ legacyGradeHint }}}}
                    </small>
                    @if (entry.event.type === 'Spiel' && entry.rating.attendance !== 'absent' && entry.rating.attendance !== 'excluded') {
                      <p class="muted">{{ entry.rating.minutes ?? 0 }} Min. · {{ entry.rating.goals ?? 0 }} Tore · {{ entry.rating.assists ?? 0 }} Vorlagen</p>
                    }
                  </div>
                  @if (data.gradesShown() && entry.grade !== null) {
                    <span class="badge">{{ data.gradeOf({ rating: entry.rating, grade: entry.grade }) }}</span>
                  }
                </li>
              }
            </ul>
            @if (older() > 0) {
              <button tkButton size="sm" type="button" class="history-more" data-testid="history-more" (click)="all.set(true)">Ältere anzeigen ({{ older() }})</button>
            }
          </div>
        }
      }
    </tk-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberPastEvents {
  protected readonly data = inject(MemberData);

  /** Alle vergangenen Termine mit gesetzter Anwesenheit, neueste zuerst. */
  protected readonly entries = computed(() =>
    this.data
      .items()
      .filter(({ event, rating }) => countsForStats(event, rating, this.data.today))
      .map(({ event, rating }) => ({ event, rating: rating!, grade: calculatedGrade(rating!) })),
  );
  protected readonly open = signal(false);
  protected readonly all = signal(false);
  protected readonly visible = computed(() => (this.all() ? this.entries() : this.entries().slice(0, PAST_PREVIEW)));
  protected readonly older = computed(() => this.entries().length - this.visible().length);

  protected readonly formatDate = formatDate;
  protected readonly noteWord = noteWord;
  protected readonly attendanceLabels = ATTENDANCE_LABELS;
  protected readonly isLegacyGrade = isLegacyGrade;
  protected readonly legacyGradeHint = LEGACY_GRADE_HINT;

  protected toggle(): void {
    this.open.update((open) => !open);
    this.all.set(false);
  }
}
