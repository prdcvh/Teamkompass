import { ChangeDetectionStrategy, Component, ElementRef, computed, input, signal, viewChild } from '@angular/core';
import { Button } from '../button/button';
import { Dialog } from '../dialog/dialog';

/**
 * Info-Knopf „?“ (SCRUM-449, Muster für SCRUM-426): kleiner runder Knopf direkt am Element, der einen Hilfetext öffnet.
 * Der Text steht im gemeinsamen Dialog – auf dem Handy als Sheet vom unteren Rand, am Desktop als kleines Fenster.
 * Bedienung per Tippen, Klick oder Tastatur (Enter/Leertaste); kein Hover nötig. Schließen mit ×, „Verstanden“, Esc
 * oder Tippen auf den Hintergrund; danach liegt der Fokus wieder auf dem Knopf.
 *
 * Nutzung: `<h3>Notenverlauf</h3> <tk-info topic="Wie wird der Notenverlauf berechnet?">Text …</tk-info>`.
 * Neben die Überschrift setzen, nicht hinein (der Dialog bringt eine eigene Überschrift mit).
 * Pflichthinweise (Warnungen, fehlende Daten, Sichtbarkeit, Einwilligungen) gehören NICHT hierher, sondern sichtbar
 * daneben – hier steht nur vertiefende Erklärung.
 */
@Component({
  selector: 'tk-info',
  imports: [Button, Dialog],
  template: `
    <button
      #trigger
      type="button"
      class="trigger"
      aria-haspopup="dialog"
      [attr.aria-label]="accessibleName()"
      [attr.aria-expanded]="open()"
      (click)="open.set(true)"
    >
      <span class="dot" aria-hidden="true">?</span>
    </button>
    <tk-dialog [title]="topic()" [open]="open()" (closed)="close()">
      <div class="body"><ng-content /></div>
      <button tkButton type="button" variant="neutral" class="done" (click)="close()">Verstanden</button>
    </tk-dialog>
  `,
  styleUrl: './info-button.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Der Dialog liegt im DOM unter dem Knopf: Klicks auf „?“, „Verstanden“ oder × dürfen keine Aktion der
  // umgebenden Zeile auslösen (z. B. eine klickbare Spielerzeile, die sonst ins Profil springt).
  host: { '(click)': '$event.stopPropagation()' },
})
export class InfoButton {
  /** Thema der Erklärung; Überschrift im Dialog und Teil der zugänglichen Beschriftung des Knopfs. */
  readonly topic = input.required<string>();
  /** Optional eigene Beschriftung für Screenreader; sonst „Erklärung: <Thema>“. */
  readonly label = input<string>();

  protected readonly open = signal(false);
  protected readonly accessibleName = computed(() => this.label() ?? `Erklärung: ${this.topic()}`);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  protected close(): void {
    if (!this.open()) return;
    this.open.set(false);
    // Fokus zurück an den Ausgangspunkt, damit Tastatur- und Screenreader-Nutzer nicht am Seitenanfang landen.
    this.trigger().nativeElement.focus();
  }
}
