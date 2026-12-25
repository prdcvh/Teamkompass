import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { formatDate } from '../../core/events/event';
import { type Player, positionText } from '../../core/player/player';
import { ageFromBirthdate } from '../../core/shared/dates';
import { Card } from '../../ui/card/card';
import { PlayerInitials } from '../../ui/player-initials/player-initials';
import { Status } from '../../ui/status/status';
import { LoadReportAction } from '../profile/load-report-action';
import { MemberData } from './member-data';

/** Spielerkarte (SCRUM-403): wer, Status, Ø Note und Belastungsprotokoll auf einen Blick. */
@Component({
  selector: 'tk-member-card',
  imports: [Card, LoadReportAction, PlayerInitials, Status],
  template: `
    @let p = player();
    <tk-card>
      <div class="header">
        <div class="badge-col">
          <tk-player-initials [name]="p.name" size="lg" />
          <span class="number">{{ p.number }}</span>
        </div>
        <div class="who">
          <strong>{{ p.name }}</strong>
          <span>{{ positionText(p) }} · {{ formatDate(p.birthdate) }} · {{ age() }} Jahre</span>
          @if (p.healthHidden) {
            <small class="muted health-hidden">Gesundheitsangaben ausgeblendet (Einwilligung widerrufen)</small>
          } @else if (!data.scout()) {
            <span class="status-line"><tk-status [label]="data.status()" />{{ injury() }}</span>
          }
        </div>
        @if (!data.physio() && data.gradesShown()) {
          <div class="grade">
            <span>{{ data.scale() === 'levels' ? 'Ø Stufe' : 'Ø Note' }}</span>
            <strong>{{ data.gradeLabel(data.figures().average) }}</strong>
          </div>
        }
      </div>
      @if (data.reportAllowed()) {
        <div class="report-actions">
          <tk-load-report-action [player]="p" [items]="data.profile.items()" [absences]="data.records.absences()" [measurements]="data.records.measurementList()" [extraSessions]="data.extraSessionList()" />
        </div>
      }
    </tk-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberCard {
  readonly player = input.required<Player>();

  protected readonly data = inject(MemberData);
  protected readonly formatDate = formatDate;
  protected readonly positionText = positionText;
  protected readonly age = computed(() => String(ageFromBirthdate(this.player().birthdate) ?? '–'));
  protected readonly injury = computed(() => {
    const until = this.player().injuryUntil;
    return this.data.status() === 'Verletzt' && until ? ` (ca. bis ${formatDate(until)})` : '';
  });
}
