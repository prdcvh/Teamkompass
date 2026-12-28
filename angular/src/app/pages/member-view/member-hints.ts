import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { SessionService } from '../../core/auth/session.service';
import { InstallHintService } from '../../core/device/install-hint.service';
import { Icon } from '../../ui/icon/icon';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';

/**
 * Schmale Zeilen unter „Heute“ (SCRUM-328): Zugang noch nicht mit E-Mail gesichert, App noch nicht auf dem Startbildschirm.
 * Die Einzelheiten stehen unter „Ich“ ({@link MemberAccess}), dorthin führen sie.
 */
@Component({
  selector: 'tk-member-hints',
  imports: [Icon, ListGroup, ListRow, RouterLink],
  template: `
    @if (unsecured() || install.mode()) {
      <tk-list-group>
        @if (unsecured()) {
          <a tkRow icon="key" routerLink="/ansicht/ich" fragment="zugang" [error]="auth.notice()" data-testid="hint-email">Zugang mit E-Mail sichern</a>
        }
        @if (install.mode()) {
          <div>
            <a tkRow icon="download" routerLink="/ansicht/ich" fragment="startbildschirm" data-testid="hint-install">Auf den Start&shy;bild&shy;schirm</a>
            <button type="button" class="later" aria-label="Hinweis schließen, später erinnern" (click)="install.later()"><tk-icon name="close" /></button>
          </div>
        }
      </tk-list-group>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberHints {
  protected readonly auth = inject(AuthService);
  protected readonly install = inject(InstallHintService);
  private readonly session = inject(SessionService);
  protected readonly unsecured = computed(() => !this.session.email());
}
