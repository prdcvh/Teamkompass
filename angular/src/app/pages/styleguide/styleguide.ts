import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { type CoachMotif, coachMotif } from '../../core/motif/coach-motif';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Chip } from '../../ui/chip/chip';
import { CoachBackdrop } from '../../ui/coach-backdrop/coach-backdrop';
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
  imports: [Button, Card, Chip, CoachBackdrop, Dialog, Disclosure, EmptyState, InfoButton, NameList, SectionHead, Status, StyleguideBasics],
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

  /** Beispielzeilen je Anlass; die letzte Karte zeigt, wie es ohne ladbare Datei aussieht. */
  protected readonly motifCards: readonly { label: string; title: string; size: 'hero' | 'compact'; motif: CoachMotif }[] = [
    { label: 'Nächster Termin', title: 'Training', size: 'hero', motif: coachMotif({ eventType: 'Training' }) },
    { label: 'Nächster Termin', title: 'Spieltag', size: 'hero', motif: coachMotif({ eventType: 'Spiel' }) },
    { label: 'Ohne Termin', title: 'Pause', size: 'hero', motif: coachMotif({ paused: true }) },
    { label: 'Verfügbarkeit', title: 'Kader', size: 'compact', motif: coachMotif({ squad: true }) },
    { label: 'Ohne Anlass', title: 'Neutral', size: 'compact', motif: coachMotif({}) },
    {
      label: 'Bild nicht ladbar',
      title: 'Neutral statt Bild',
      size: 'compact',
      motif: { kind: 'training', image: { avif: 'assets/coach/fehlt.avif', webp: 'assets/coach/fehlt.webp', fallback: 'assets/coach/fehlt.webp' } },
    },
  ];
}
