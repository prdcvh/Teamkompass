import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input } from '@angular/core';
import { type RankingEntry, isPlaced, monthPeriod, shownRank, trophyFor, weekPeriod } from '../../../core/points/ranking';
import { RankingService } from '../../../core/points/ranking.service';
import { formatDate, todayIso } from '../../../core/shared/dates';
import { Button } from '../../../ui/button/button';
import { Card } from '../../../ui/card/card';
import { Trophy } from '../../../ui/trophy/trophy';

const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/**
 * „MVP der Woche“ und „MVP des Monats“ (SCRUM-105, SCRUM-571): zwei Ranglisten der ganzen Mannschaft aus den
 * Trainingspunkten, Plätze 1 bis 3 mit Pokal. Platz 1 ist der MVP und wird hervorgehoben; Gleichplatzierte teilen sich den Platz. Am Handy untereinander, sonst nebeneinander.
 * Für die Trainer-Startseite; die Spieleransicht zeigt dieselben Daten mit `<tk-member-ranking>` (SCRUM-559). Die Daten
 * kommen aus {@link RankingService}.
 */
@Component({
  selector: 'app-home-ranking',
  imports: [Button, Card, Trophy],
  templateUrl: './home-ranking.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeRanking implements OnInit {
  protected readonly ranking = inject(RankingService);
  readonly mobile = input(false);
  /** Aus, wenn die Seite selbst lädt (sonst würde ein Ladefehler beim Einblenden sofort neu laden). */
  readonly autoStart = input(true);

  protected readonly lists = computed(() => {
    const today = todayIso();
    const week = weekPeriod(today);
    const month = monthPeriod(today);
    const monthNumber = Number(month.from.slice(5, 7));
    return [
      { key: 'week', span: 'in dieser Woche', title: 'MVP der Woche', range: `${formatDate(week.from)} – ${formatDate(week.to)}`, entries: this.ranking.week().entries },
      { key: 'month', span: 'in diesem Monat', title: 'MVP des Monats', range: `${MONTH_NAMES[monthNumber - 1] ?? ''} ${month.from.slice(0, 4)}`, entries: this.ranking.month().entries },
    ];
  });

  protected readonly empty = computed(() => this.lists().every((list) => list.entries.length === 0));

  ngOnInit(): void {
    if (this.autoStart()) void this.ranking.start();
  }

  protected isMvp(entry: RankingEntry): boolean {
    return entry.rank === 1 && isPlaced(entry);
  }

  protected readonly trophy = trophyFor;
  protected readonly placeOf = shownRank;

  protected hasPoints(entries: readonly RankingEntry[]): boolean {
    return entries.some(isPlaced);
  }

  protected pointsText(points: number): string {
    return Math.abs(points) === 1 ? `${points} Punkt` : `${points} Punkte`;
  }
}
