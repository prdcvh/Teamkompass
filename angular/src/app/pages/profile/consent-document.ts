import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { FileOutput } from '../../core/export/file-output';
import { CONSENT_PRINT_CSS, CONSENT_SIGNATURE_LINE, CONSENT_TITLE, consentPrintHtml, consentTextParagraphs } from '../../core/player/consent';
import type { Player } from '../../core/player/player';
import { CurrentTeam } from '../../core/team/current-team.service';
import { Button } from '../../ui/button/button';

/** Einwilligungstext zum Lesen und Drucken (SCRUM-245), Teil von {@link ConsentPanel}; dessen Styles gelten auch hier. */
@Component({
  selector: 'tk-consent-document',
  imports: [Button],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details class="text">
      <summary>Einwilligungstext anzeigen</summary>
      <h3>{{ title }}</h3>
      @for (paragraph of paragraphs(); track $index) {
        <p>{{ paragraph }}</p>
      }
      <p class="muted">{{ signature }}</p>
      <p class="muted">Hinweis: Der Text sollte vom Verein oder dem Datenschutzbeauftragten geprüft werden.</p>
    </details>
    <button tkButton size="sm" type="button" (click)="print()">Einwilligung drucken</button>
  `,
})
export class ConsentDocument {
  private readonly team = inject(CurrentTeam);
  private readonly files = inject(FileOutput);

  readonly player = input.required<Player>();

  protected readonly title = CONSENT_TITLE;
  protected readonly signature = CONSENT_SIGNATURE_LINE;
  protected readonly paragraphs = computed(() => consentTextParagraphs(this.team.title()));

  protected print(): void {
    this.files.print(consentPrintHtml(this.team.title(), this.player().name), CONSENT_PRINT_CSS);
  }
}
