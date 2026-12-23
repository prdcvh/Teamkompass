import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Dialog } from '../../ui/dialog/dialog';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { InfoButton } from '../../ui/info-button/info-button';
import { NameList } from '../../ui/name-list/name-list';
import { SectionHead } from '../../ui/section-head/section-head';
import { StyleguideBasics } from './styleguide-basics';
import { StyleguideControls } from './styleguide-controls';
import { StyleguideLists } from './styleguide-lists';

/** Entwickler-Seite: alle Basiskomponenten nebeneinander, zum Abgleich mit Figma. */
@Component({
  selector: 'app-styleguide',
  imports: [Button, Card, Dialog, Disclosure, EmptyState, InfoButton, NameList, SectionHead, StyleguideBasics, StyleguideControls, StyleguideLists],
  templateUrl: './styleguide.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Styleguide {
  protected readonly dialogOpen = signal(false);
  /** Beispielnamen für die Namensliste (keine echten Spieler). */
  protected readonly sampleNames = ['Spieler A', 'Spieler B', 'Spieler C', 'Spieler D', 'Spieler E', 'Spieler F', 'Spieler G'];
  protected readonly fewNames = this.sampleNames.slice(0, 2);
  protected readonly captured = signal(0);
}
