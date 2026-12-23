import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Button } from '../button/button';
import { ToastService } from './toast.service';

/**
 * Anzeige der Kurzmeldung, steht genau einmal in `app.html`. Seiten nutzen nur den `ToastService`.
 * Die Vorlese-Bereiche stehen immer im Dokument: Ein Bereich, der erst mit seinem Text erscheint, wird oft nicht vorgelesen.
 */
@Component({
  selector: 'tk-toast',
  imports: [Button],
  template: `
    <div class="box" [class.on]="toast.current()" [attr.data-tone]="toast.current()?.tone">
      <span role="status">
        @for (message of plain(); track message.id) {
          <span>{{ message.text }}</span>
        }
      </span>
      <span role="alert">
        @for (message of failed(); track message.id) {
          <span>{{ message.text }}</span>
        }
      </span>
      @if (toast.current()?.action; as action) {
        <button tkButton variant="ghost" type="button" class="action" (click)="run(action.run)">{{ action.label }}</button>
      }
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(mouseenter)': 'toast.pause()',
    '(mouseleave)': 'toast.resume()',
    '(focusin)': 'entered($event)',
    '(focusout)': 'toast.resume()',
    '(keydown.escape)': 'dismiss()',
  },
})
export class Toast {
  protected readonly toast = inject(ToastService);
  private cameFrom: HTMLElement | null = null;

  protected plain() {
    const message = this.toast.current();
    return message?.tone === 'plain' ? [message] : [];
  }

  protected failed() {
    const message = this.toast.current();
    return message?.tone === 'error' ? [message] : [];
  }

  protected entered(event: FocusEvent): void {
    this.toast.pause();
    this.cameFrom = event.relatedTarget as HTMLElement | null;
  }

  protected run(action: () => void): void {
    this.dismiss();
    action();
  }

  /** Der Knopf verschwindet mit der Meldung; der Fokus geht dorthin zurück, wo er vorher war. */
  protected dismiss(): void {
    if (this.cameFrom?.isConnected) this.cameFrom.focus();
    this.cameFrom = null;
    this.toast.dismiss();
  }
}
