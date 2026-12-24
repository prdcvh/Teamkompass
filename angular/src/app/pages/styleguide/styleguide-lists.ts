import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Chip } from '../../ui/chip/chip';
import { Button } from '../../ui/button/button';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { Menu, type MenuItem } from '../../ui/menu/menu';
import { Progress } from '../../ui/progress/progress';
import { Status } from '../../ui/status/status';
import { SwipeRow } from '../../ui/swipe-row/swipe-row';
import { Switch } from '../../ui/switch/switch';
import { ToastService } from '../../ui/toast/toast.service';
import { StateDemo } from './state-demo';

/** Styleguide: Listen, Menü, Kurzmeldung, Status und Leerzustand (SCRUM-314). Alle Namen sind erfunden. */
@Component({
  selector: 'tk-styleguide-lists',
  imports: [Button, Chip, EmptyState, ListGroup, ListRow, Menu, Progress, StateDemo, Status, SwipeRow, Switch],
  templateUrl: './styleguide-lists.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StyleguideLists {
  protected readonly toast = inject(ToastService);
  protected readonly done = signal(12);
  protected readonly visible = signal(true);
  protected readonly statuses = ['Fit', 'Angeschlagen', 'Beobachten', 'Nicht einsetzen', 'Abwesend'];

  protected readonly actions: readonly MenuItem[] = [
    { label: 'Bearbeiten', icon: 'edit', run: () => this.toast.show('Bearbeiten gewählt') },
    { label: 'Teilen', icon: 'share', run: () => this.toast.show('Teilen gewählt') },
    { label: 'Herunterladen', icon: 'download', disabled: true, run: () => undefined },
    { label: 'Löschen', icon: 'trash', danger: true, run: () => this.remove() },
  ];

  protected readonly swipeActions = this.actions.slice(0, 2);

  protected readonly retry = () => this.toast.show('Gespeichert');

  protected remove(): void {
    this.visible.set(false);
    this.toast.show('Gelöscht', { action: { label: 'Rückgängig', run: () => this.visible.set(true) } });
  }
}
