import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DOUBLE_TAP_MS, type LiveRow } from '../../core/live/live';
import { DRAW_COUNTS, type LiveTeamDraft, draftTeams, drawTeams } from '../../core/live/live-teams';
import { LiveTeamsService } from '../../core/live/live-teams.service';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';
import { type SegmentOption, Segmented } from '../../ui/segmented/segmented';

/** Ergebnis einer Auslosung; `present` = für wen gelost wurde. */
interface Draw {
  readonly teams: readonly LiveTeamDraft[];
  readonly present: string;
}

const presentKey = (rows: readonly LiveRow[]): string => rows.map((row) => row.id).sort().join();

/**
 * Blatt „Teams auslosen“ (SCRUM-563): Anzahl wählen, Ergebnis ansehen, neu losen oder übernehmen. Die Vorschau bleibt auf
 * diesem Gerät; erst „Übernehmen“ ersetzt die Teams bei allen Trainern. Ändert sich währenddessen etwas, steht es im Blatt.
 */
@Component({
  selector: 'app-live-draw-dialog',
  imports: [Button, Dialog, Segmented],
  templateUrl: './live-draw-dialog.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LiveDrawDialog {
  protected readonly service = inject(LiveTeamsService);

  readonly open = input.required<boolean>();
  /** Anwesende Spieler. */
  readonly rows = input.required<readonly LiveRow[]>();
  readonly closed = output<void>();

  protected readonly count = signal<number>(2);
  private readonly draw = signal<Draw | null>(null);
  protected readonly counts = computed<readonly SegmentOption<number>[]>(() =>
    DRAW_COUNTS.map((count) => ({ value: count, label: String(count), disabled: count > this.rows().length })),
  );
  protected readonly possible = computed(() => this.rows().length >= DRAW_COUNTS[0]);

  /** Gemeinsamer Stand der Teams samt Zuordnungen, zum Vergleichen. */
  private readonly state = computed(() =>
    JSON.stringify([this.service.teams().map((team) => [team.id, team.name, team.color]), [...this.service.assignments()].sort()]),
  );
  private readonly seen = signal('');
  /** Ein anderer Trainer hat seit dem Öffnen Teams geändert. Bleibt stehen, auch nach „Neu losen“. */
  protected readonly changed = computed(() => this.state() !== this.seen());
  /** Seit dem Losen ist jemand dazugekommen oder gegangen: So wird nicht übernommen. */
  protected readonly stale = computed(() => !!this.draw() && this.draw()?.present !== presentKey(this.rows()));

  /** Namen in derselben Reihenfolge wie später auf den Teamkarten; wer gegangen ist, steht nicht mehr da. */
  protected readonly preview = computed(() => {
    return (this.draw()?.teams ?? []).map(({ id, create, members }) => ({
      id,
      name: create.name,
      color: create.color,
      members: this.rows().filter((row) => members.includes(row.id)).map((row) => row.label),
    }));
  });

  /** Wann sich zuletzt geändert hat, was im Blatt steht: Ein nachprellender Tipp soll nichts übernehmen, das noch niemand sah. */
  private shownAt = 0;
  private applied = false;

  constructor() {
    effect(() => {
      if (this.open()) untracked(() => this.begin());
    });
    effect(() => {
      this.state();
      untracked(() => (this.shownAt = Date.now()));
    });
  }

  private begin(): void {
    this.applied = false;
    this.seen.set(this.state());
    const existing = this.service.teams().length;
    this.count.set(DRAW_COUNTS.some((count) => count === existing) && existing <= this.rows().length ? existing : DRAW_COUNTS[0]);
    this.redraw();
  }

  protected chooseCount(count: number): void {
    this.count.set(count);
    this.redraw();
  }

  protected redraw(): void {
    // Sind inzwischen weniger da als gewählte Teams, gilt die größte Anzahl, die noch geht.
    const count = Math.max(DRAW_COUNTS[0], Math.min(this.count(), this.rows().length));
    this.count.set(count);
    // Auch bei verstellter Uhr kommen die neuen Teams nach den vorhandenen.
    const order = Math.max(Date.now(), ...this.service.teams().map((team) => team.order + 1));
    const teams = draftTeams(drawTeams(this.rows().map((row) => row.id), count, Math.random), order);
    this.draw.set(teams.length ? { teams, present: presentKey(this.rows()) } : null);
    this.shownAt = Date.now();
  }

  protected apply(): void {
    const draw = this.draw();
    if (this.applied || !draw || this.stale() || Date.now() - this.shownAt < DOUBLE_TAP_MS) return;
    this.applied = true; // doppeltes Tippen ersetzt nur einmal
    this.service.replace(draw.teams);
    this.closed.emit();
  }
}
