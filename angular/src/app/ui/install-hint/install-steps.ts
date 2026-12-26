import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { InstallMode } from '../../core/device/install-hint';
import { Icon } from '../icon/icon';

/** Anleitung „Zum Startbildschirm hinzufügen“ in drei Schritten; bietet der Browser es selbst an, gibt es nichts zu erklären. */
@Component({
  selector: 'tk-install-steps',
  imports: [Icon],
  template: `
    @if (mode() === 'ios-steps') {
      <ol class="steps">
        <li>
          <span class="symbol"><tk-icon name="share" /></span>
          <span>Tippe unten in Safari auf das <strong>Teilen-Symbol</strong> (Quadrat mit Pfeil nach oben).</span>
        </li>
        <li>
          <span class="symbol"><tk-icon name="plus" /></span>
          <span>Wähle <strong>„Zum Home-Bildschirm“</strong>.</span>
        </li>
        <li>
          <span class="symbol"><tk-icon name="check" /></span>
          <span>Tippe oben rechts auf <strong>„Hinzufügen“</strong>.</span>
        </li>
      </ol>
    } @else if (mode() === 'android-steps') {
      <ol class="steps">
        <li>
          <span class="symbol"><tk-icon name="more-vertical" /></span>
          <span>Tippe oben rechts im Browser auf das <strong>Menü (drei Punkte)</strong>.</span>
        </li>
        <li>
          <span class="symbol"><tk-icon name="plus" /></span>
          <span>Wähle <strong>„Zum Startbildschirm hinzufügen“</strong> oder <strong>„App installieren“</strong>.</span>
        </li>
        <li>
          <span class="symbol"><tk-icon name="check" /></span>
          <span>Bestätige mit <strong>„Hinzufügen“</strong> bzw. <strong>„Installieren“</strong>.</span>
        </li>
      </ol>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstallSteps {
  readonly mode = input.required<InstallMode>();
}
