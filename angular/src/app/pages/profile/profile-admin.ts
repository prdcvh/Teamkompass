import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ExtraSession } from '../../core/analysis/extra-sessions';
import type { Player } from '../../core/player/player';
import { ProfileService } from '../../core/profile/profile.service';
import { RecordsStateService } from '../../core/records/records-state.service';
import { Card } from '../../ui/card/card';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { SectionHead } from '../../ui/section-head/section-head';
import { ConsentPanel } from './consent-panel';
import { GradeReleasePanel } from './grade-release-panel';
import { LoadReportAction } from './load-report-action';

/** Ansicht „Verwaltung“ des Profils (SCRUM-326), nur für Trainer: Einwilligung, Noten veröffentlichen, Berichte, Zugang, Bearbeiten. */
@Component({
  selector: 'tk-profile-admin',
  imports: [Card, ConsentPanel, GradeReleasePanel, ListGroup, ListRow, LoadReportAction, RouterLink, SectionHead],
  template: `
    <tk-consent-panel [player]="player()" />
    <!-- Noten für Spieler/Eltern veröffentlichen (SCRUM-115). -->
    <tk-grade-release-panel [player]="player()" />

    @if (reportAllowed()) {
      <tk-card>
        <tk-section-head heading="Berichte">
          <tk-load-report-action [player]="player()" [items]="profile.items()" [absences]="records.absences()" [measurements]="records.measurementList()" [extraSessions]="extraSessions()" />
        </tk-section-head>
      </tk-card>
    }

    <tk-list-group heading="Spieler und Zugang">
      <button tkRow icon="edit" note="Name, Nummer, Geburtsdatum, Positionen" (click)="edit.emit()">Spieler bearbeiten</button>
      <button tkRow icon="repeat" (click)="changeStatus.emit()">Status ändern</button>
      <a tkRow icon="key" routerLink="/zugaenge">Spieler-Zugänge verwalten</a>
      <a tkRow icon="download" routerLink="/export">Weitere Berichte und Export</a>
    </tk-list-group>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileAdmin {
  readonly player = input.required<Player>();
  readonly reportAllowed = input(false);
  /** null = nicht geladen; das Protokoll sagt es dann (SCRUM-463). */
  readonly extraSessions = input<readonly ExtraSession[] | null>(null);
  readonly edit = output<void>();
  readonly changeStatus = output<void>();

  protected readonly profile = inject(ProfileService);
  protected readonly records = inject(RecordsStateService);
}
