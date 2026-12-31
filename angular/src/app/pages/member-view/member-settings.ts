import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PageHead } from '../../ui/page-head/page-head';
import { DeviceDataCard } from '../settings/device-data-card';
import { DisplaySettingsCard } from '../settings/display-settings-card';

/**
 * „Einstellungen“ unter „Ich“ für Spieler und Eltern (SCRUM-572): nur, was für dieses Gerät gilt. Alles zum Team, Verein,
 * zu Bewertungen und Konten bleibt auf der Trainerseite `/einstellungen`, die `trainerGuard` sperrt.
 */
@Component({
  selector: 'tk-member-settings',
  imports: [DeviceDataCard, DisplaySettingsCard, PageHead],
  template: `
    <section class="page">
      <!-- \u00ad: gewollte Trennstellen für sehr große Schrift auf schmalen Handys. -->
      <tk-page-head heading="Ein\u00adstel\u00adlungen" parent="/ansicht/ich" backOnDesktop>
        <p class="intro">Gilt nur für dieses Gerät.</p>
      </tk-page-head>
      <tk-display-settings-card />
      <tk-device-data-card />
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberSettings {}
