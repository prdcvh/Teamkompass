import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { InstallHintService } from '../../core/device/install-hint.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { InstallSteps } from '../../ui/install-hint/install-steps';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { ConnectEmail } from './connect-email';

/**
 * Letzter Abschnitt unter „Ich“ (SCRUM-328): Zugang mit E-Mail sichern (SCRUM-114), Anleitung für den Startbildschirm und
 * „Abmelden“. Hängt nicht am Spielerprofil: Auch wer keins hat oder es nicht laden kann, muss sich abmelden können.
 */
@Component({
  selector: 'tk-member-access',
  imports: [Button, Card, ConnectEmail, Disclosure, InstallSteps, ListGroup, ListRow, RouterLink],
  template: `
    <section class="access" id="zugang" aria-labelledby="zugang-title">
      <h2 class="section-title" id="zugang-title">Zugang</h2>
      <tk-connect-email />
      @if (install.available(); as mode) {
        <tk-card class="fold" id="startbildschirm">
          <tk-disclosure summary="Auf den Startbildschirm" [(expanded)]="steps">
            <p>Dann öffnest du die App mit einem Tipp, wie jede andere.</p>
            <tk-install-steps [mode]="mode" />
            @if (mode === 'prompt') {
              <button tkButton variant="primary" type="button" (click)="install.install()">Installieren</button>
            }
          </tk-disclosure>
        </tk-card>
      }
      <tk-list-group>
        <a tkRow icon="logout" [danger]="true" [arrow]="false" routerLink="/abmelden">Abmelden</a>
      </tk-list-group>
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberAccess {
  protected readonly install = inject(InstallHintService);
  protected readonly steps = signal(false);

  constructor() {
    // Von der Zeile unter „Heute“: die Anleitung gleich aufgeklappt.
    const fragment = toSignal(inject(ActivatedRoute).fragment);
    effect(() => {
      if (fragment() === 'startbildschirm') this.steps.set(true);
    });
  }
}
