import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import type { LiveRow } from '../../core/live/live';
import { type LiveTeam, MAX_TEAM_NAME, TEAM_COLORS, type TeamColor, defaultTeamName, newTeamId, nextColor, pickedChanges } from '../../core/live/live-teams';
import { LiveTeamsService } from '../../core/live/live-teams.service';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';
import { Icon } from '../../ui/icon/icon';

/**
 * Blatt „Team anlegen“ / „Team bearbeiten“ (SCRUM-561): Farbe, Name, anwesende Spieler antippen, fertig. Gespeichert werden nur
 * die eigenen Änderungen; was ein anderer Trainer währenddessen ändert, bleibt und ist hier sofort zu sehen.
 */
@Component({
  selector: 'app-live-team-dialog',
  imports: [Button, Dialog, Icon],
  templateUrl: './live-team-dialog.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LiveTeamDialog {
  private readonly service = inject(LiveTeamsService);

  /** Kennung des Teams, „new“ beim Anlegen, null = geschlossen. */
  readonly target = input.required<string | null>();
  readonly rows = input.required<readonly LiveRow[]>();
  readonly closed = output<void>();

  protected readonly colors = TEAM_COLORS;
  protected readonly maxName = MAX_TEAM_NAME;
  protected readonly color = signal<TeamColor>('red');
  protected readonly name = signal('');
  /** Kennung, unter der gespeichert wird; beim Anlegen schon beim Öffnen vergeben, damit doppeltes „Fertig“ kein zweites Team anlegt. */
  private teamId = '';
  /** Stand beim Öffnen: Nur was davon abweicht, wird geschrieben. */
  private before: Pick<LiveTeam, 'name' | 'color'> | null = null;
  /** Angetippte Spieler: sollen sie ins Team? Alle anderen folgen dem gemeinsamen Stand. */
  private readonly picks = signal<ReadonlyMap<string, boolean>>(new Map());

  protected readonly isNew = computed(() => this.target() === 'new');
  /** Ein anderer Trainer hat das Team gelöscht, während das Blatt offen ist. */
  protected readonly gone = computed(() => !this.isNew() && !this.service.teams().some((team) => team.id === this.target()));
  protected readonly players = computed(() => {
    const labels = new Map(this.service.teams().map((team) => [team.id, team.label]));
    const assignments = this.service.assignments();
    return this.rows().map((row) => {
      const current = assignments.get(row.id);
      const own = !this.isNew() && current === this.target();
      const picked = this.picks().get(row.id) ?? own;
      return { ...row, picked, other: picked || own ? '' : (labels.get(current ?? '') ?? '') };
    });
  });
  protected readonly count = computed(() => this.players().filter((player) => player.picked).length);

  constructor() {
    effect(() => {
      const target = this.target();
      if (target !== null) untracked(() => this.begin(target));
    });
  }

  private begin(target: string): void {
    const teams = this.service.teams();
    const team = teams.find((entry) => entry.id === target);
    this.teamId = team?.id ?? newTeamId();
    this.before = team ? { name: team.name, color: team.color } : null;
    this.picks.set(new Map());
    this.color.set(team?.color ?? nextColor(teams));
    this.name.set(team?.name ?? this.suggestion(this.color()));
  }

  private suggestion(color: TeamColor): string {
    return defaultTeamName(color, this.service.teams().filter((team) => team.id !== this.teamId).map((team) => team.label));
  }

  /** Der Name folgt der Farbe, solange ihn niemand selbst geschrieben hat. */
  protected chooseColor(color: TeamColor): void {
    const automatic = !this.name().trim() || this.name().trim() === this.suggestion(this.color());
    this.color.set(color);
    if (automatic) this.name.set(this.suggestion(color));
  }

  protected toggle(id: string, picked: boolean): void {
    this.picks.update((picks) => new Map(picks).set(id, picked));
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (this.target() === null) return;
    const name = this.name().trim().slice(0, MAX_TEAM_NAME).trim() || this.suggestion(this.color());
    const color = this.color();
    const { before, teamId: id } = this;
    const players = pickedChanges(id, this.picks(), this.service.assignments());
    if (before) {
      const update = { ...(name === before.name ? {} : { name }), ...(color === before.color ? {} : { color }) };
      this.service.save({ id, ...(Object.keys(update).length ? { update } : {}), ...players });
    } else {
      // Auch bei verstellter Uhr kommt das neue Team nach den vorhandenen.
      const order = Math.max(Date.now(), ...this.service.teams().map((team) => team.order + 1));
      this.service.save({ id, create: { name, color, order }, ...players });
    }
    this.closed.emit();
  }

  protected remove(): void {
    this.service.remove([this.teamId]);
    this.closed.emit();
  }
}
