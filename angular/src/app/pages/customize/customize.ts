import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { APP_MODULES, MODULE_PARAM, type ModuleId } from '../../core/modules/app-modules';
import { AppModulesService } from '../../core/modules/app-modules.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { InfoButton } from '../../ui/info-button/info-button';
import { PageHead } from '../../ui/page-head/page-head';
import { Switch } from '../../ui/switch/switch';

/**
 * „Anpassung“ (SCRUM-479, Figma „08 App anpassen“): optionale Module ein- und ausblenden, je Trainer und Team. Jeder
 * Schalter gilt sofort. Wer ein ausgeblendetes Modul direkt aufruft, landet mit einem Hinweis hier (`moduleGuard`).
 */
@Component({
  selector: 'app-customize',
  imports: [Button, Card, InfoButton, RouterLink, PageHead, Switch],
  templateUrl: './customize.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Customize {
  protected readonly modules = inject(AppModulesService);
  protected readonly team = inject(CurrentTeam);
  protected readonly list = APP_MODULES;
  protected readonly ready = computed(() => this.modules.load() === 'ready');
  protected readonly allVisible = computed(() => this.modules.hidden().size === 0);

  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap);
  /** Modul, dessen Adresse aufgerufen wurde, obwohl es ausgeblendet war. */
  protected readonly requested = computed(() => {
    const name = this.params()?.get(MODULE_PARAM);
    return name ? (APP_MODULES.find((module) => module.path === `/${name}`) ?? null) : null;
  });

  protected async toggle(id: ModuleId, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    await this.modules.setVisible(id, input.checked);
    // Schlägt das Speichern sofort fehl, sieht die Bindung keine Änderung: Schalter von Hand auf den gültigen Stand setzen.
    input.checked = this.modules.isVisible(id);
  }
}
