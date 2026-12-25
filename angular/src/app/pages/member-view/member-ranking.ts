import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { SessionService } from '../../core/auth/session.service';
import type { Player } from '../../core/player/player';
import { type RankingEntry, monthPeriod, weekPeriod } from '../../core/points/ranking';
import { RankingService } from '../../core/points/ranking.service';
import { todayIso } from '../../core/shared/dates';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Chip } from '../../ui/chip/chip';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { InfoButton } from '../../ui/info-button/info-button';
import { type SegmentOption, Segmented } from '../../ui/segmented/segmented';

type Span = 'week' | 'month';

const SPANS: readonly SegmentOption<Span>[] = [
  { value: 'week', label: 'Woche' },
  { value: 'month', label: 'Monat' },
];

/** „2026-12-21“ → „21.12.“ – ohne Jahr, damit der Zeitraum auch bei großer Schrift in eine Zeile passt. */
const dayMonth = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

/**
 * Rangliste der Spieleransicht (SCRUM-559): Woche oder Monat, Platz 1 gemeinsam als MVP-Bereich, darunter schmale Zeilen.
 * Berechnung, Gleichstand und Top 5 liegen unverändert in `core/points`; die Daten sind nur Platz, Name und Punkte.
 * Die eigene Zeile wird deshalb über den Namen erkannt. Den Kader dürfen Spieler und Eltern nicht lesen: Steht der Name
 * in einer der beiden Listen doppelt, wird nichts markiert. Die Trainer-Startseite behält `<app-home-ranking>`.
 */
@Component({
  selector: 'tk-member-ranking',
  imports: [Button, Card, Chip, EmptyState, InfoButton, Segmented],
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
  protected readonly span = computed<Span>(() => this.chosen() ?? (this.ranking.week().length === 0 && this.ranking.month().length > 0 ? 'month' : 'week'));

  private readonly entries = computed<readonly RankingEntry[]>(() => (this.span() === 'week' ? this.ranking.week() : this.ranking.month()));
  protected readonly leaders = computed(() => this.entries().filter((entry) => entry.rank === 1));
  protected readonly others = computed(() => this.entries().filter((entry) => entry.rank !== 1));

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
    const twice = [this.ranking.week(), this.ranking.month()].some((list) => list.filter((entry) => entry.name === name).length > 1);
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

  protected pointsText(points: number): string {
    return points === 1 ? '1 Punkt' : `${points} Punkte`;
  }
}
