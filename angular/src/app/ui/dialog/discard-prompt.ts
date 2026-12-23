import { afterNextRender, ChangeDetectionStrategy, Component, ElementRef, output, viewChild } from '@angular/core';
import { Button } from '../button/button';

/** Rückfrage vor dem Verwerfen ungespeicherter Eingaben; steht als eigenes Fenster über dem Dialog (SCRUM-316). */
@Component({
  selector: 'tk-discard-prompt',
  imports: [Button],
  template: `
    <dialog #dialog role="alertdialog" aria-label="Änderungen verwerfen?" (cancel)="stay($event)">
      <strong>Änderungen verwerfen?</strong>
      <p>Deine Eingaben sind noch nicht gespeichert.</p>
      <div class="choice">
        <button tkButton type="button" class="discard" (click)="leave()">Verwerfen</button>
        <button tkButton type="button" variant="primary" autofocus (click)="stay()">Weiter bearbeiten</button>
      </div>
    </dialog>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiscardPrompt {
  readonly kept = output<void>();
  readonly discarded = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal?.());
  }

  protected stay(event?: Event): void {
    event?.preventDefault();
    this.close();
    this.kept.emit();
  }

  protected leave(): void {
    this.close();
    this.discarded.emit();
  }

  /** Vor dem Entfernen schließen: So gibt der Browser den Fokus an das Feld im Dialog zurück. */
  private close(): void {
    this.dialog().nativeElement.close?.();
  }
}
