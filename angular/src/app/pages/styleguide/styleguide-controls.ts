import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ThemeService } from '../../core/device/theme.service';
import { Button, type ButtonVariant } from '../../ui/button/button';
import { Field, FieldInput } from '../../ui/field/field';
import { FilterChips, type FilterOption } from '../../ui/filter-chips/filter-chips';
import { Icon } from '../../ui/icon/icon';
import { Segmented, type SegmentOption } from '../../ui/segmented/segmented';
import { Switch } from '../../ui/switch/switch';
import { StateDemo } from './state-demo';

/** Styleguide: Bedienelemente in allen Zuständen (SCRUM-314). „Gedrückt“ und „Mit Fokus“ sind hier festgehalten, alles andere ist echt. */
@Component({
  selector: 'tk-styleguide-controls',
  imports: [Button, Field, FieldInput, FilterChips, Icon, Segmented, StateDemo, Switch],
  templateUrl: './styleguide-controls.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StyleguideControls {
  protected readonly theme = inject(ThemeService);

  protected readonly variants: readonly { variant: ButtonVariant; name: string; text: string }[] = [
    { variant: 'primary', name: 'Haupt', text: 'Speichern' },
    { variant: 'neutral', name: 'Neutral', text: 'Bearbeiten' },
    { variant: 'ghost', name: 'Dezent', text: 'Abbrechen' },
    { variant: 'danger', name: 'Zerstörend', text: 'Löschen' },
  ];
  protected readonly busy = signal(false);

  protected readonly spans: readonly SegmentOption[] = [
    { value: 'week', label: 'Woche' },
    { value: 'month', label: 'Monat' },
    { value: 'season', label: 'Saison' },
  ];
  protected readonly partly: readonly SegmentOption[] = [this.spans[0], this.spans[1], { ...this.spans[2], disabled: true }];
  protected readonly sides: readonly SegmentOption[] = [
    { value: 'home', label: 'Heim' },
    { value: 'away', label: 'Auswärts' },
  ];
  protected readonly span = signal('week');
  protected readonly side = signal<string | null>(null);

  protected readonly filters: readonly FilterOption[] = [
    { value: 'fit', label: 'Fit', count: 14 },
    { value: 'hurt', label: 'Verletzt', count: 2 },
    { value: 'away', label: 'Abwesend', count: 0, disabled: true },
    { value: 'guest', label: 'Gastspieler' },
  ];
  protected readonly active = signal<readonly string[]>(['fit']);
  protected readonly on = signal(true);

  protected readonly mail = signal('trainer@');
  protected readonly mailError = computed(() => (/^\S+@\S+\.\S+$/.test(this.mail()) ? '' : 'Bitte eine vollständige E-Mail-Adresse eingeben.'));

  protected typed(event: Event): void {
    this.mail.set((event.target as HTMLInputElement).value);
  }

  /** Beispiel für den Lade-Zustand: endet nach drei Sekunden von selbst. */
  protected load(): void {
    this.busy.set(true);
    setTimeout(() => this.busy.set(false), 3_000);
  }
}
