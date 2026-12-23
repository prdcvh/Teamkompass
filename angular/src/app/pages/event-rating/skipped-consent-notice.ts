import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { isConsentRevoked } from '../../core/player/player';
import { SquadService } from '../../core/player/squad.service';
import { AbsenceSyncService } from '../../core/records/absence-sync.service';
import { Disclosure } from '../../ui/disclosure/disclosure';

/**
 * Sammelmeldung für automatische „Fehlt“-Einträge, die wegen der Einwilligung übersprungen wurden (SCRUM-245/485):
 * statt eines langen Absatzes je Spieler eine Zeile mit Anzahl, die Namen mit Profillink klappen darunter auf.
 * Fehlende und widerrufene Einwilligung bleiben getrennte Meldungen. Nur Anzeige: was übersprungen wird, entscheidet
 * `AbsenceSyncService`; die Warnung am einzelnen Spieler bleibt bei seiner Bewertung.
 */
@Component({
  selector: 'tk-skipped-consent-notice',
  imports: [RouterLink, Disclosure],
  templateUrl: './skipped-consent-notice.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SkippedConsentNotice {
  private readonly skips = inject(AbsenceSyncService).lockedSkips;
  private readonly squad = inject(SquadService);

  protected readonly groups = computed(() => {
    const revoked = new Set(this.squad.players().filter(isConsentRevoked).map((player) => player.id));
    return [
      { key: 'missing', reason: 'Einwilligung fehlt', players: this.skips().filter((skip) => !revoked.has(skip.id)) },
      { key: 'revoked', reason: 'Einwilligung widerrufen', players: this.skips().filter((skip) => revoked.has(skip.id)) },
    ]
      .filter((group) => group.players.length > 0)
      .map((group) => ({ ...group, summary: `⚠ ${group.players.length} Spieler: „Fehlt“ nicht eingetragen – ${group.reason}` }));
  });

  /** Für Screenreader: nur die Kurzfassung ansagen, nicht die aufgeklappte Namensliste. */
  protected readonly announcement = computed(() => this.groups().map((group) => group.summary).join('. '));
}
