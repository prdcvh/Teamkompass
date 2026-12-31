import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { HapticsService } from '../../core/device/haptics.service';
import { ThemeService } from '../../core/device/theme.service';
import { Card } from '../../ui/card/card';
import { Switch } from '../../ui/switch/switch';

/** „Darstellung“: Dunkelmodus und Vibration, nur für dieses Gerät. In den Einstellungen der Trainer und unter „Ich“ (SCRUM-572). */
@Component({
  selector: 'tk-display-settings-card',
  imports: [Card, Switch],
  template: `
    <tk-card>
      <div class="panel">
        <h2>Darstellung</h2>
        <label class="row">
          <span>Dunkelmodus</span>
          <input tkSwitch [checked]="theme.dark()" (change)="theme.toggle()" />
        </label>
        <label class="row">
          <span>Vibration</span>
          <input tkSwitch aria-describedby="vibration-note" [checked]="haptics.enabled()" [disabled]="!haptics.supported" (change)="haptics.set(!haptics.enabled())" />
        </label>
        <p class="muted" id="vibration-note">
          {{ haptics.supported ? 'Kurz nach dem Speichern, bei Fehlern, beim Aufstellen und im Live-Modus.' : 'Dieses Gerät kann im Browser nicht vibrieren. Das geht nur auf Android-Handys.' }}
        </p>
      </div>
    </tk-card>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DisplaySettingsCard {
  protected readonly theme = inject(ThemeService);
  protected readonly haptics = inject(HapticsService);
}
