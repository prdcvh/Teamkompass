import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { COACH_IMAGES, type CoachMotif } from '../../core/motif/coach-motif';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Hero } from '../../ui/hero/hero';
import { Icon } from '../../ui/icon/icon';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { PlayerInitials } from '../../ui/player-initials/player-initials';
import { Stat } from '../../ui/stat/stat';
import { StatGroup } from '../../ui/stat/stat-group';
import { StatusBar } from '../../ui/status-bar/status-bar';
import type { StatusGroup } from '../../ui/status-bar/status-segments';
import { Status } from '../../ui/status/status';
import { ToastService } from '../../ui/toast/toast.service';

/** Styleguide: Foto-Hero-Karten, Kennzahlen, Statusbalken und Zeilen im Coach-Design (SCRUM-487). Alle Angaben sind erfunden. */
@Component({
  selector: 'tk-styleguide-coach',
  imports: [Button, Card, Hero, Icon, ListGroup, ListRow, PlayerInitials, Stat, StatGroup, Status, StatusBar],
  templateUrl: './styleguide-coach.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StyleguideCoach {
  protected readonly toast = inject(ToastService);

  protected readonly training: CoachMotif = { kind: 'training', image: COACH_IMAGES.training[0] };
  protected readonly squad: CoachMotif = { kind: 'squad', image: COACH_IMAGES.squad[2] };
  protected readonly matchday: CoachMotif = { kind: 'matchday', image: COACH_IMAGES.matchday[0] };
  /** Datei gibt es nicht: zeigt den Ladefehler des Bildes. */
  protected readonly broken: CoachMotif = {
    kind: 'training',
    image: { avif: 'assets/coach/fehlt.avif', webp: 'assets/coach/fehlt.webp', fallback: 'assets/coach/fehlt.webp', focus: '50%' },
  };

  protected readonly answers: readonly StatusGroup[] = [
    { label: 'zugesagt', value: 18, tone: 'green' },
    { label: 'abgesagt', value: 3, tone: 'red' },
    { label: 'offen', value: 4 },
  ];
  protected readonly fitness: readonly StatusGroup[] = [
    { label: 'Fit', value: 22, tone: 'green' },
    { label: 'Angeschlagen', value: 2, tone: 'amber' },
    { label: 'Verletzt', value: 1, tone: 'red' },
  ];

  protected readonly bars: readonly { note: string; label: string; groups: readonly StatusGroup[]; total?: number }[] = [
    { note: 'Rückmeldung zum Termin', label: 'Rückmeldungen', groups: this.answers },
    { note: 'Anwesenheit nach dem Termin', label: 'Anwesenheit', groups: [{ label: 'war da', value: 16, tone: 'green' }, { label: 'fehlte', value: 9, tone: 'red' }] },
    { note: 'Fitness, eine Gruppe mit 0', label: 'Fitness', groups: [{ label: 'Fit', value: 25, tone: 'green' }, { label: 'Angeschlagen', value: 0, tone: 'amber' }] },
    { note: 'Alles 0', label: 'Rückmeldungen', groups: [{ label: 'zugesagt', value: 0, tone: 'green' }, { label: 'abgesagt', value: 0, tone: 'red' }] },
    { note: 'Zahl fehlt, 3 von 25 ohne Angabe', label: 'Fitness', groups: [{ label: 'Fit', value: 22, tone: 'green' }, { label: 'Verletzt', value: null, tone: 'red' }], total: 25 },
    { note: 'Keine Gruppen', label: 'Fitness', groups: [] },
    {
      note: 'Viele Gruppen',
      label: 'Belastung und Status',
      groups: [
        { label: 'Fit', value: 11, tone: 'green' },
        { label: 'Beobachten', value: 3, tone: 'blue' },
        { label: 'Belastung anpassen', value: 2, tone: 'amber' },
        { label: 'Angeschlagen', value: 2, tone: 'amber' },
        { label: 'Verletzt', value: 1, tone: 'red' },
        { label: 'Gesperrt', value: 1, tone: 'red' },
        { label: 'Pause', value: 2 },
        { label: 'Abwesend', value: 3 },
      ],
    },
  ];

  protected readonly players = [
    { name: 'Max Muster', note: '#8 · ZM, OM', status: 'Fit' },
    { name: 'Jan van der Beispielhausen', note: '#6 · ZDM', status: 'Angeschlagen' },
    { name: 'Ben Probe', note: '#9 · ST', status: 'Verletzt' },
  ];

  /** Fehlerkarte: „Erneut versuchen“ lädt kurz und zeigt dann den Inhalt. */
  protected readonly failed = signal(true);
}
