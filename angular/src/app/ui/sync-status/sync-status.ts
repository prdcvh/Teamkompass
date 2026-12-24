import { ChangeDetectionStrategy, Component, booleanAttribute, computed, inject, input } from '@angular/core';
import { SyncService } from '../../core/shell/sync.service';
import { Icon, type IconName } from '../icon/icon';

/**
 * Speicher-Anzeige (SCRUM-317): ein kleines Zeichen (Haken, Kreislauf oder farbiger Punkt), Text nur bei „Speichert …“, „Offline“ und Fehlern. Vorleseprogramme
 * bekommen immer den ganzen Satz samt Einzelheiten. `wide` schreibt auch sichtbar den ganzen Satz (Leiste der Eventbewertung);
 * in der Kopfzeile steht er darunter, siehe `ui/page-head`.
 */
@Component({
  selector: 'tk-sync-status',
  imports: [Icon],
  template: `
    @if (icon(); as name) {
      <tk-icon [name]="name" />
    }
    @if (sync.short(); as text) {
      <span class="text" aria-hidden="true">{{ wide() ? full() : text }}</span>
    }
    <span class="tk-sr-only">{{ full() }}</span>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'sync', role: 'status', '[attr.data-state]': 'sync.shown()' },
})
export class SyncStatus {
  readonly wide = input(false, { transform: booleanAttribute });
  protected readonly sync = inject(SyncService);
  protected readonly icon = computed<IconName | null>(() => {
    switch (this.sync.shown()) {
      case 'saved':
        return 'check';
      case 'syncing':
        return 'repeat';
      default:
        return null;
    }
  });
  protected readonly full = computed(() => syncSentence(this.sync));
}

/** Ganzer Satz mit Einzelheiten; leer, solange noch nichts feststeht. */
export function syncSentence(sync: SyncService): string {
  if (sync.shown() === 'idle') return '';
  return sync.detail() ? `${sync.label()} – ${sync.detail()}` : sync.label();
}
