import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { COACH_IMAGES, type CoachMotif, NEUTRAL_MOTIF } from '../../core/motif/coach-motif';
import { CoachMotifService } from '../../core/motif/coach-motif.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { CoachBackdrop } from '../../ui/coach-backdrop/coach-backdrop';
import { Dialog } from '../../ui/dialog/dialog';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { InfoButton } from '../../ui/info-button/info-button';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { NameList } from '../../ui/name-list/name-list';
import { SectionHead } from '../../ui/section-head/section-head';
import { Switch } from '../../ui/switch/switch';
import { StyleguideBasics } from './styleguide-basics';
import { StyleguideCoach } from './styleguide-coach';
import { StyleguideControls } from './styleguide-controls';
import { StyleguideLists } from './styleguide-lists';

/** Entwickler-Seite: alle Basiskomponenten nebeneinander, zum Abgleich mit Figma. */
@Component({
  selector: 'app-styleguide',
  imports: [Button, Card, CoachBackdrop, Dialog, Disclosure, EmptyState, InfoButton, ListGroup, ListRow, NameList, RouterLink, SectionHead, StyleguideBasics, StyleguideCoach, StyleguideControls, StyleguideLists, Switch],
  templateUrl: './styleguide.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Styleguide {
  protected readonly dialogOpen = signal(false);
  protected readonly longOpen = signal(false);
  protected readonly longRows = Array.from({ length: 20 }, (_, index) => index + 1);
  /** Beispielnamen für die Namensliste (keine echten Spieler). */
  protected readonly sampleNames = ['Spieler A', 'Spieler B', 'Spieler C', 'Spieler D', 'Spieler E', 'Spieler F', 'Spieler G'];
  protected readonly fewNames = this.sampleNames.slice(0, 2);
  protected readonly captured = signal(0);

  /** Alle Motive je Anlass nebeneinander (in der App zieht `CoachMotifService` je Karte eines davon). */
  protected readonly motifCards = (
    [
      ['training', 'Training'],
      ['matchday', 'Spieltag'],
      ['break', 'Pause'],
    ] as const
  ).flatMap(([kind, title]) =>
    COACH_IMAGES[kind].map((image, index, pool) => ({ label: `Motiv ${index + 1} von ${pool.length}`, title, motif: { kind, image } })),
  );

  /** Kaderkarte mit zufälligem Motiv, ohne Anlass und mit fehlender Datei. */
  protected readonly motifStates: readonly { label: string; title: string; motif: CoachMotif }[] = [
    { label: 'Zufällig je Öffnen', title: 'Kader', motif: inject(CoachMotifService).motif('styleguide-kader', { squad: true }) },
    { label: 'Ohne Anlass', title: 'Neutral', motif: NEUTRAL_MOTIF },
    {
      label: 'Bild nicht ladbar',
      title: 'Neutral statt Bild',
      motif: { kind: 'training', image: { avif: 'assets/coach/fehlt.avif', webp: 'assets/coach/fehlt.webp', fallback: 'assets/coach/fehlt.webp', focus: '50%' } },
    },
  ];
}
