import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { InstallHintService } from '../../core/device/install-hint.service';
import { Button } from '../button/button';
import { Dialog } from '../dialog/dialog';
import { Icon } from '../icon/icon';
import { InstallSteps } from './install-steps';

/**
 * Hinweis „Zum Startbildschirm hinzufügen“ für die Startseiten von Trainern, Medizin und Scouts: eine schmale, schließbare Zeile
 * (SCRUM-319), Anleitung und „Nicht mehr anzeigen“ stehen im Dialog dahinter. Er steht im Seitenfluss
 * (nicht über dem Inhalt), verdeckt also weder Bedienelemente noch die untere Navigation. Spieler und Eltern bekommen die
 * Zeile unter „Heute“ und die Anleitung unter „Ich“ (`tk-member-hints`, `tk-member-access`, SCRUM-328).
 */
@Component({
  selector: 'tk-install-hint',
  imports: [Button, Dialog, Icon, InstallSteps],
  templateUrl: './install-hint.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstallHint {
  protected readonly hint = inject(InstallHintService);
  protected readonly steps = signal(false);

  protected install(): void {
    this.steps.set(false);
    void this.hint.install();
  }

  protected later(): void {
    this.steps.set(false);
    this.hint.later();
  }

  protected never(): void {
    this.steps.set(false);
    this.hint.never();
  }
}
