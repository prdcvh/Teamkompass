import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { type ClubComparisonEntry, keyPlayers, mainFocus } from '../../core/club/club-comparison';
import { ClubComparisonService } from '../../core/club/club-comparison.service';
import { scoreLabel } from '../../core/ratings/rating-scale';
import { RatingScaleService } from '../../core/ratings/rating-scale.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { InfoButton } from '../../ui/info-button/info-button';
import { SectionHead } from '../../ui/section-head/section-head';

interface TeamView {
  readonly entry: ClubComparisonEntry;
  readonly own: boolean;
  readonly focus: string;
  readonly keys: readonly { readonly id: string; readonly name: string; readonly grade: string }[];
}

/**
 * Vereinsvergleich in der Teamanalyse (SCRUM-197): die Teams des eigenen Vereins nebeneinander – Teilnahme, Belastung
 * (Ø Anstrengung), Trainingsfokus, Ø Teamnote und Schlüsselspieler. Nur Trainer; fremde Vereine erscheinen nie.
 */
@Component({
  selector: 'tk-club-comparison-card',
  imports: [Button, Card, InfoButton, SectionHead],
  template: `
    <!-- Ausgeschaltet (oder noch nicht bekannt): gar nicht zeigen (SCRUM-482). -->
    @if (shown()) {
    <tk-card [class.tk-compact]="status() !== ''">
      <section class="panel" data-testid="club-comparison" aria-labelledby="club-comparison-title">
        <tk-section-head heading="Vereinsvergleich" headingId="club-comparison-title" [kind]="comparison.state() === 'no-club' ? 'setup' : 'none'" [status]="status()">
          <tk-info topic="Was zeigt der Vereinsvergleich?">
            <p>
              Verglichen werden nur Teams deines Vereins{{ clubName() ? ' (' + clubName() + ')' : '' }}. Ein Team erscheint, sobald sein Trainer die App
              einmal geöffnet hat. Gesundheitsdaten, Notizen und Elternangaben anderer Teams werden nicht geteilt.
            </p>
          </tk-info>
        </tk-section-head>
        @switch (comparison.state()) {
          @case ('error') {
            <p class="error" role="alert">Der Vereinsvergleich konnte nicht geladen werden.</p>
            <button tkButton type="button" (click)="comparison.load()">Erneut versuchen</button>
          }
          @case ('ready') {
            @if (!status()) {
            <p class="muted">Noten vergibt jedes Trainerteam selbst – Unterschiede können auch an der Bewertung liegen.</p>
            <div class="teams">
              @for (team of teams(); track team.entry.teamId) {
                <article class="team" [class.own]="team.own" [attr.data-team]="team.entry.teamId">
                  <h3>{{ team.entry.teamName || 'Team' }}{{ team.own ? ' (dein Team)' : '' }}</h3>
                  <dl class="facts">
                    <div><dt>Spieler</dt><dd>{{ team.entry.team.playerCount }}</dd></div>
                    <div><dt>Teilnahme</dt><dd>{{ percent(team.entry.team.attendanceRate) }}</dd></div>
                    <div><dt>Ø Anstrengung</dt><dd>{{ decimal(team.entry.team.avgExertion) }}</dd></div>
                    <div><dt>Ø Teamnote</dt><dd>{{ grade(team.entry.team.avgGrade) }}</dd></div>
                    <div><dt>Trainings · Spiele</dt><dd>{{ team.entry.team.trainings }} · {{ team.entry.team.games }}</dd></div>
                    <div><dt>Trainingsfokus</dt><dd>{{ team.focus }}</dd></div>
                  </dl>
                  <h4>Schlüsselspieler</h4>
                  @if (team.keys.length === 0) {
                    <p class="muted">Noch keine Bewertungen.</p>
                  } @else {
                    <ul class="keys">
                      @for (player of team.keys; track player.id) {
                        <li><span>{{ player.name }}</span><span class="badge">{{ player.grade }}</span></li>
                      }
                    </ul>
                  }
                  @if (!team.own && team.entry.updatedAt) {
                    <p class="stand">Stand {{ day(team.entry.updatedAt) }}</p>
                  }
                </article>
              }
            </div>
          }
          }
        }
      </section>
    </tk-card>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClubComparisonCard implements OnInit {
  protected readonly comparison = inject(ClubComparisonService);
  private readonly current = inject(CurrentTeam);
  private readonly scale = inject(RatingScaleService).scale;
  protected readonly clubName = this.current.clubName;

  protected readonly teams = computed<TeamView[]>(() => {
    const ownId = this.current.id();
    return this.comparison.entries().map((entry) => {
      const focus = mainFocus(entry.team);
      return {
        entry,
        own: entry.teamId === ownId,
        focus: focus ? `${focus.name} (${focus.share}\u00a0%)` : '–',
        keys: keyPlayers(entry).map((player) => ({ id: player.id, name: player.name, grade: this.grade(player.average) })),
      };
    });
  });

  protected readonly shown = computed(() => ['no-club', 'error', 'ready'].includes(this.comparison.state()));
  protected readonly status = computed(() => {
    const state = this.comparison.state();
    if (state === 'no-club') return 'Dein Team gehört noch zu keinem Verein in TeamKompass';
    return state === 'ready' && !this.teams().some((team) => !team.own) ? 'Noch keine anderen Teams im Vergleich' : '';
  });

  ngOnInit(): void {
    void this.comparison.load();
  }

  protected grade(value: number | null): string {
    return scoreLabel(value, this.scale());
  }

  protected percent(value: number | null): string {
    return value === null ? '–' : `${value}\u00a0%`;
  }

  protected decimal(value: number | null): string {
    return value === null ? '–' : value.toFixed(1).replace('.', ',');
  }

  protected day(value: Date): string {
    return value.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
}
