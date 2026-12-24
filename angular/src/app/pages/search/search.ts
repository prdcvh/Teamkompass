import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AppModulesService } from '../../core/modules/app-modules.service';
import { SessionService } from '../../core/auth/session.service';
import { PageHead } from '../../ui/page-head/page-head';
import { SearchBox } from './search-box';

/** Suche als eigene Seite (nur Trainer): über die Lupe in der Kopfzeile, die Seitenleiste oder Strg/⌘ + K. */
@Component({
  selector: 'app-search',
  imports: [PageHead, SearchBox],
  templateUrl: './search.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Search {
  private readonly session = inject(SessionService);
  private readonly modules = inject(AppModulesService);
  /** Gegner sind nur Teil der Suche, solange das Modul „Gegneranalyse“ eingeblendet ist (SCRUM-479). */
  protected readonly withOpponents = computed(() => this.modules.isVisible('opponents'));
  protected readonly isTrainer = computed(() => this.session.role() === 'trainer');
}
