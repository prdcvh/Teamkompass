import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { type LiveRow, signedLabel } from '../../core/live/live';
import { type LiveTeamView, groupByTeam } from '../../core/live/live-teams';
import { LiveTeamsService } from '../../core/live/live-teams.service';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';
import { Icon } from '../../ui/icon/icon';
import { LiveDrawDialog } from './live-draw-dialog';
import { LiveSession } from './live-session';
import { LiveTeamDialog } from './live-team-dialog';

/** Tipp auf Minus/Plus einer Teamkarte samt den Spielern, die in diesem Moment darauf stehen. */
export interface TeamTap {
  readonly team: LiveTeamView;
  readonly members: readonly LiveRow[];
  readonly direction: 1 | -1;
}

/**
 * Ansicht „Teams“ im Live-Modus (SCRUM-561): je Team eine Karte mit Minus und Plus für alle seine anwesenden Spieler, dazu
 * anlegen, auslosen, bearbeiten und löschen. Die Punkte vergibt die Seite (`tapped`), hier wird nur eingeteilt.
 */
@Component({
  selector: 'app-live-teams',
  imports: [Button, Dialog, Icon, LiveDrawDialog, LiveTeamDialog],
  templateUrl: './live-teams.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LiveTeams {
  protected readonly service = inject(LiveTeamsService);
  private readonly session = inject(LiveSession);

  /** Anwesende Spieler in fester Reihenfolge. Wer fehlt, steht nicht darin und bekommt damit auch keine Teampunkte. */
  readonly rows = input.required<readonly LiveRow[]>();
  /** Punkte pro Tipp. */
  readonly step = input.required<number>();
  readonly tapped = output<TeamTap>();

  private readonly groups = computed(() => groupByTeam(this.rows(), this.service.teams(), this.service.assignments()));
  protected readonly cards = computed(() => this.service.teams().map((team) => ({ team, members: this.groups().byTeam.get(team.id) ?? [] })));
  protected readonly without = computed(() => this.groups().without);

  /** Offenes Blatt: Kennung des Teams, „new“ beim Anlegen, null = zu. */
  protected readonly editing = signal<string | null>(null);
  protected readonly clearing = signal(false);
  protected readonly drawing = signal(false);

  constructor() {
    // Ändert ein anderer Trainer die Teams, rücken Karten: Ein Tipp im selben Moment soll nicht das falsche Team treffen.
    const layout = computed(() => this.cards().map(({ team, members }) => `${team.id}:${members.map((row) => row.id).join()}`).join('|'));
    effect(() => {
      layout();
      untracked(() => this.session.rearranged());
    });
  }

  /** Aufschrift der Tasten, z. B. „+3“ und „−3“. */
  protected readonly signed = signedLabel;

  protected names(rows: readonly LiveRow[]): string {
    return rows.map((row) => row.label).join(', ');
  }

  protected retry(): void {
    this.drawing.set(false);
    const eventId = this.service.eventId();
    if (eventId) this.service.start(eventId);
  }

  protected clearAll(): void {
    this.service.remove(this.service.teams().map((team) => team.id));
    this.clearing.set(false);
  }
}
