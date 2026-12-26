import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { SessionService } from '../../core/auth/session.service';
import type { Player } from '../../core/player/player';
import { type RankingEntry, type RankingView, isPlaced, monthPeriod, shownRank, trophyFor, weekPeriod } from '../../core/points/ranking';
import { RankingService } from '../../core/points/ranking.service';
import { todayIso } from '../../core/shared/dates';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Chip } from '../../ui/chip/chip';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { InfoButton } from '../../ui/info-button/info-button';
import { type SegmentOption, Segmented } from '../../ui/segmented/segmented';
import { Trophy } from '../../ui/trophy/trophy';

type Span = 'week' | 'month';

const SPANS: readonly SegmentOption<Span>[] = [
  { value: 'week', label: 'Woche' },
  { value: 'month', label: 'Monat' },
];

/** „2026-12-21“ → „21.12.“ – ohne Jahr, damit der Zeitraum auch bei großer Schrift in eine Zeile passt. */
const dayMonth = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

/**
 * Rangliste der Spieleransicht (SCRUM-559, SCRUM-571): Woche oder Monat mit der ganzen Mannschaft. Platz 1 gemeinsam als
 * MVP-Bereich, darunter schmale Zeilen; Plätze 1 bis 3 tragen einen Pokal. Berechnung und Gleichstand liegen in
 * `core/points`; die Daten sind nur Platz, Name und Punkte. Die eigene Zeile wird deshalb über den Namen erkannt. Den Kader
 * dürfen Spieler und Eltern nicht lesen: Steht der Name in einer der beiden Listen doppelt, wird nichts markiert. Die
 * Trainer-Startseite behält `<app-home-ranking>`.
 */
@Component({
  selector: 'tk-member-ranking',
  imports: [Button, Card, Chip, EmptyState, InfoButton, Segmented, Trophy],
  templateUrl: './member-ranking.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberRanking implements OnInit {
  protected readonly ranking = inject(RankingService);
  private readonly session = inject(SessionService);
  /** Das eigene Profil (bei Eltern: das Kind). */
  readonly player = input.required<Player>();

  protected readonly spans = SPANS;
  /** Eigene Wahl; bis dahin „Woche“, außer nur der Monat hat schon Punkte (beide kommen aus einem Dokument). */
  private readonly chosen = signal<Span | null>(null);
  protected readonly span = computed<Span>(
    () => this.chosen() ?? (!this.ranking.week().entries.some(isPlaced) && this.ranking.month().entries.some(isPlaced) ? 'month' : 'week'),
  );

  protected readonly view = computed<RankingView>(() => (this.span() === 'week' ? this.ranking.week() : this.ranking.month()));
  protected readonly leaders = computed(() => this.view().entries.filter((entry) => entry.rank === 1 && isPlaced(entry)));
  protected readonly others = computed(() => this.view().entries.filter((entry) => !(entry.rank === 1 && isPlaced(entry))));
  protected readonly trophy = trophyFor;
  /** Ein Satz zum Stand, wenn die Liste nicht einfach die Punkte der Mannschaft zeigt. */
  protected readonly note = computed(() => {
    const { state, entries } = this.view();
    const span = this.span() === 'week' ? 'in dieser Woche' : 'in diesem Monat';
    if (state === 'pending') return `Punkte ${span} noch nicht berechnet. Sie erscheinen, sobald ein Trainer die Seite „Heute“ öffnet.`;
    if (state === 'partial') return 'Noch nicht die ganze Mannschaft. Die Liste wird ergänzt, sobald ein Trainer die Seite „Heute“ öffnet.';
    if (entries.length === 0) return 'Noch keine Spieler im Kader';
    return entries.some(isPlaced) ? '' : `Noch keine Punkte ${span}`;
  });

  protected readonly range = computed(() => {
    const today = todayIso();
    if (this.span() === 'week') {
      const { from, to } = weekPeriod(today);
      return `${dayMonth(from)} – ${dayMonth(to)}`;
    }
    return new Date(`${monthPeriod(today).from}T00:00:00Z`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  });

  /** Name, dessen Zeile markiert wird; null, wenn er nicht eindeutig ist. */
  private readonly ownName = computed(() => {
    const name = this.player().name;
    const twice = [this.ranking.week(), this.ranking.month()].some((list) => list.entries.filter((entry) => entry.name === name).length > 1);
    return twice ? null : name;
  });
  /** „Du“, für Eltern der Vorname des Kindes. */
  protected readonly marker = computed(() => (this.session.role() === 'parent' ? this.player().name.trim().split(/\s+/)[0] : 'Du'));

  ngOnInit(): void {
    void this.ranking.start();
  }

  protected choose(span: Span): void {
    this.chosen.set(span);
  }

  protected isOwn(entry: RankingEntry): boolean {
    return entry.name === this.ownName();
  }

  protected placeOf(entry: RankingEntry): number | null {
    return shownRank(entry, this.view().entries);
  }

  protected pointsText(points: number): string {
    return Math.abs(points) === 1 ? `${points} Punkt` : `${points} Punkte`;
  }
}
