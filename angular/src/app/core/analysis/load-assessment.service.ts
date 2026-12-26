import { Injectable, inject } from '@angular/core';
import { type Player, isConsentRevoked } from '../player/player';
import { ProfileService } from '../profile/profile.service';
import { MeasurementsService } from '../records/measurements.service';
import { RecordsStateService } from '../records/records-state.service';
import { SelfReportsService } from '../self-report/self-reports.service';
import { ExtraSessionsService } from './extra-sessions.service';
import { type LoadAssessment, type LoadSource, type ReportedComplaint, assessLoad, reportedComplaint } from './load-assessment';

/**
 * Stand der Belastungseinordnung. `loading` und `failed` tragen keine Stufe, damit sie nie wie eine Entwarnung
 * aussehen; schon bekannte Beschwerden bleiben trotzdem sichtbar.
 */
export type LoadState =
  | { readonly kind: 'loading' | 'failed'; readonly complaint: ReportedComplaint | null }
  | { readonly kind: 'ready'; readonly assessment: LoadAssessment };

/**
 * Belastungseinordnung des geladenen Spielers (SCRUM-554) – für Profil (Trainer) und „Mein Profil“ (Spieler, Eltern)
 * aus denselben Quellen. Was eine Rolle nicht lesen darf, laden die Quellen gar nicht erst.
 */
@Injectable({ providedIn: 'root' })
export class LoadAssessmentService {
  private readonly profile = inject(ProfileService);
  private readonly records = inject(RecordsStateService);
  private readonly measurements = inject(MeasurementsService);
  private readonly selfReports = inject(SelfReportsService);
  private readonly extraSessions = inject(ExtraSessionsService);

  state(player: Player, now: Date): LoadState {
    const revoked = isConsentRevoked(player);
    const mine = this.selfReports.playerId() === player.id;
    const wellness = mine ? [...this.selfReports.wellness().values()] : [];
    const complaint = reportedComplaint(player, wellness, now);
    if (this.records.error() || this.profile.error()) return { kind: 'failed', complaint };

    const ownLoaded = mine && (this.selfReports.loaded() || this.selfReports.failed());
    const wellnessLoaded = revoked || (mine && (this.selfReports.wellnessReadable() || this.selfReports.wellnessFailed()));
    const extraLoaded = revoked || (this.extraSessions.playerId() === player.id && (this.extraSessions.readable() || this.extraSessions.failed()));
    const recordsLoaded = this.records.playerId() === player.id && this.records.ready();
    const itemsLoaded = this.profile.playerId() === player.id && !this.profile.loading();
    if (!recordsLoaded || !itemsLoaded || !ownLoaded || !wellnessLoaded || !extraLoaded) return { kind: 'loading', complaint };

    const failed: LoadSource[] = [];
    if (this.selfReports.failed()) failed.push('own');
    if (!revoked && !this.selfReports.wellnessReadable()) failed.push('wellness');
    if (!revoked && !this.extraSessions.readable()) failed.push('extra');
    return {
      kind: 'ready',
      assessment: assessLoad(
        {
          player,
          items: this.profile.items(),
          absences: this.records.absences(),
          measurements: this.measurements.measurements(),
          wellness,
          extraSessions: this.extraSessions.sessionsFor(player.id) ?? [],
          failed,
        },
        now,
      ),
    };
  }

  /** Nur das neu laden, was fehlt – Geladenes und offene Eingaben bleiben stehen. */
  retry(): void {
    if (this.profile.error()) this.profile.retry();
    if (this.records.error()) this.records.retry();
    this.selfReports.reloadFailed();
    if (this.extraSessions.failed()) this.extraSessions.retry();
  }
}
