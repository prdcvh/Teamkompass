import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Chip } from '../../ui/chip/chip';
import { Dialog } from '../../ui/dialog/dialog';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { InfoButton } from '../../ui/info-button/info-button';
import { NameList } from '../../ui/name-list/name-list';
import { SectionHead } from '../../ui/section-head/section-head';
import { Status } from '../../ui/status/status';
import { StyleguideBasics } from './styleguide-basics';

/** Entwickler-Seite: alle Basiskomponenten nebeneinander, zum Abgleich mit Figma. */
@Component({
  selector: 'app-styleguide',
  imports: [Button, Card, Chip, Dialog, Disclosure, EmptyState, InfoButton, NameList, SectionHead, Status, StyleguideBasics],
  templateUrl: './styleguide.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Styleguide {
  protected readonly dialogOpen = signal(false);
  protected readonly statuses = ['Fit', 'Angeschlagen', 'Beobachten', 'Nicht einsetzen', 'Abwesend'];
  /** Beispielnamen für die Namensliste (keine echten Spieler). */
  protected readonly sampleNames = ['Spieler A', 'Spieler B', 'Spieler C', 'Spieler D', 'Spieler E', 'Spieler F', 'Spieler G'];
  protected readonly fewNames = this.sampleNames.slice(0, 2);
  protected readonly captured = signal(0);
}
