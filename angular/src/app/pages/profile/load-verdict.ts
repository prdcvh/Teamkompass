import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { LoadGuidance } from '../../core/analysis/load-guidance';
import type { LoadStatusKey } from '../../core/analysis/load-status';
import type { Tone } from '../../ui/chip/chip';

/**
 * Farben wie `<tk-chip>`. Die Stufe ist aber eine Überschrift und kein kurzes Schild: Bei großer Schrift muss sie
 * zwischen den Wörtern umbrechen dürfen, Schilder bleiben in der Spieleransicht einzeilig (SCRUM-560).
 * „Noch nicht beurteilbar“ bleibt neutral, nie grün: Fehlende Angaben sind keine Entwarnung.
 */
const TONES: Readonly<Record<LoadStatusKey, Tone>> = { continue: 'green', watch: 'blue', review: 'amber', insufficient: 'neutral' };

/**
 * Einordnung der Belastung in fester Reihenfolge (SCRUM-554): Stufe, wichtigster Grund, nächster Schritt, danach weitere
 * Warnung oder Datenlücke. Dieselbe Darstellung für Trainer, Spieler und Eltern; Texte aus `loadGuidance`. Der Inhalt
 * (Knöpfe) folgt darauf, weil er sich auf den Schritt oder die Datenlücke beziehen kann.
 */
@Component({
  selector: 'tk-load-verdict',
  template: `
    @let g = guidance();
    <h3 class="level"><span class="tk-sr-only">Einordnung: </span><span [attr.data-tone]="tone()" [attr.data-status]="g.status" data-testid="load-level">{{ g.level }}</span></h3>
    <p class="reason" data-test="load-reason">{{ g.reason.text }}</p>
    @if (!stepAsButton()) {
      <p data-test="load-step"><b>Jetzt:</b> {{ g.reason.step }}</p>
    }
    @if (g.also; as also) {
      <p class="also" data-test="load-also"><b>Außerdem:</b> {{ also.text }}</p>
    }
    @if (g.gap; as gap) {
      <p class="also" data-test="load-gap"><b>Angaben unvollständig:</b> {{ gap.text }}</p>
    }
    <ng-content />
    @if (g.limit) {
      <p class="limit" data-test="load-limit">{{ g.limit }}</p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadVerdict {
  readonly guidance = input.required<LoadGuidance>();
  /** Der Knopf im Inhalt sagt schon, was zu tun ist: kein zweites Mal als Satz. */
  readonly stepAsButton = input(false);
  protected readonly tone = computed(() => TONES[this.guidance().status]);
}
