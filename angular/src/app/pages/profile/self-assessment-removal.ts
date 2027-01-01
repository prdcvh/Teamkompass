import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import type { Player } from '../../core/player/player';
import { SelfAssessmentsService } from '../../core/self-assessment/self-assessments.service';
import { Button } from '../../ui/button/button';

/**
 * Noch gespeicherte Antworten der Selbsteinschätzung löschen (SCRUM-406), wenn sie nicht mehr angezeigt werden dürfen: in der
 * Karte des Trainerprofils und – nach einem Widerruf – in der Aufgabe „prüfen und löschen“. Nennt nur die Anzahl, nie Inhalte.
 */
@Component({
  selector: 'tk-self-assessment-removal',
  imports: [Button],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (count() > 0) {
      <p>Es sind noch {{ count() }} Antwort(en) aus der Selbsteinschätzung gespeichert. Sie werden nicht mehr angezeigt.</p>
      <div class="actions">
        @if (confirming()) {
          <button tkButton size="sm" variant="danger" type="button" [disabled]="service.saving()" (click)="remove()">Antworten endgültig löschen</button>
          <button tkButton size="sm" type="button" (click)="confirming.set(false)">Abbrechen</button>
        } @else {
          <button tkButton variant="danger" size="sm" type="button" (click)="confirming.set(true)">Antworten löschen</button>
        }
      </div>
    }
    @if (service.error()) {
      <p class="error" role="alert">{{ service.error() }}</p>
    }
    @if (failed()) {
      <div class="actions"><button tkButton size="sm" type="button" (click)="retry()">Erneut versuchen</button></div>
    }
  `,
})
export class SelfAssessmentRemoval {
  protected readonly service = inject(SelfAssessmentsService);

  readonly player = input.required<Player>();

  protected readonly count = computed(() => (this.service.playerId() === this.player().id ? this.service.storedCount() : 0));
  protected readonly confirming = signal(false);
  /** Nicht ladbar: ohne erneuten Versuch gäbe es keinen Löschen-Knopf (SCRUM-586). */
  protected readonly failed = computed(() => this.service.playerId() === this.player().id && this.service.state() === 'error');
  private readonly id = computed(() => this.player().id);

  constructor() {
    effect(() => {
      const playerId = this.id();
      untracked(() => {
        this.confirming.set(false);
        void this.service.load(playerId, true);
      });
    });
  }

  protected retry(): void {
    void this.service.load(this.player().id);
  }

  protected async remove(): Promise<void> {
    if (await this.service.removeAll()) this.confirming.set(false);
  }
}
