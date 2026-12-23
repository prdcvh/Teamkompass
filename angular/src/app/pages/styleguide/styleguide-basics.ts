import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ThemeService } from '../../core/device/theme.service';
import { PlayerInitials } from '../../ui/player-initials/player-initials';
import { contrastRatio } from './contrast';

/** Farbpaar im Vergleich: Text oder Rand auf einer Fläche, mit dem geforderten Mindestwert (Text 4,5, Rand 3). */
interface Pair {
  readonly label: string;
  readonly front: string;
  readonly back: string;
  readonly min: 4.5 | 3;
}

/** Design-Grundwerte als lebende Referenz (SCRUM-313): Alles hier liest die Werte aus styles/tokens.css, nichts ist abgetippt. */
@Component({
  selector: 'tk-styleguide-basics',
  imports: [PlayerInitials],
  templateUrl: './styleguide-basics.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StyleguideBasics {
  private readonly theme = inject(ThemeService);

  protected readonly type = [
    { token: '--tk-text-title', name: 'Großtitel', use: 'Seitentitel, eine große Kennzahl' },
    { token: '--tk-text-xl', name: 'Titel', use: 'Dialogtitel, Kennzahlen' },
    { token: '--tk-text-lg', name: 'Überschrift', use: 'Überschrift einer Karte' },
    { token: '--tk-text-md', name: 'Fließtext', use: 'Text, Namen, Knöpfe, Felder' },
    { token: '--tk-text-sm', name: 'Nebentext', use: 'Zusatzangaben, Tabellen' },
    { token: '--tk-text-xs', name: 'Beschriftung', use: 'Schilder, Achsen; kleinste Größe' },
  ];
  protected readonly spaces = ['--tk-space-1', '--tk-space-2', '--tk-space-3', '--tk-space-4', '--tk-space-5', '--tk-space-6'];
  protected readonly radii = ['--tk-radius-sm', '--tk-radius-md', '--tk-radius-lg', '--tk-radius-xl', '--tk-radius-pill'];
  protected readonly surfaces = [
    { level: 'background', name: 'Hintergrund', use: 'Trägt die Seite. Ohne Kante und Schatten.' },
    { level: 'card', name: 'Karte', use: 'Trägt Inhalt. Feine Kante, leichter Schatten. Nie in einer anderen Karte.' },
    { level: 'float', name: 'Schwebend', use: 'Dialog, Menüblatt, Hinweis. Feine Kante, tiefer Schatten.' },
  ];
  protected readonly pairs: readonly Pair[] = [
    { label: 'Text auf Karte', front: '--tk-ink', back: '--tk-surface', min: 4.5 },
    { label: 'Nebentext auf Hintergrund', front: '--tk-muted', back: '--tk-bg', min: 4.5 },
    { label: 'Platzhalter im Feld', front: '--tk-placeholder', back: '--tk-surface', min: 4.5 },
    { label: 'Weiß auf rotem Knopf', front: '--tk-on-red', back: '--tk-red-fill', min: 4.5 },
    { label: 'Roter Text auf Karte', front: '--tk-red', back: '--tk-surface', min: 4.5 },
    { label: 'Fit (Grün) auf Karte', front: '--tk-green', back: '--tk-surface', min: 4.5 },
    { label: 'Angeschlagen (Gelb) auf Karte', front: '--tk-amber', back: '--tk-surface', min: 4.5 },
    { label: 'Angeschlagen (Gelb) auf Hellgelb', front: '--tk-amber', back: '--tk-soft-amber', min: 4.5 },
    { label: 'Beobachten (Blau) auf Hellblau', front: '--tk-blue', back: '--tk-soft-blue', min: 4.5 },
    { label: 'Kürzel auf dem Spieler-Platzhalter', front: '--tk-red', back: '--tk-soft-red', min: 4.5 },
    { label: 'Rand von Feldern und Knöpfen', front: '--tk-line-strong', back: '--tk-surface', min: 3 },
  ];

  /** Gemessen im aktuellen Design; ein Wechsel hell/dunkel misst neu. */
  protected readonly measured = computed(() => {
    this.theme.dark();
    return this.pairs.map((pair) => {
      const ratio = contrastRatio(this.read(pair.front), this.read(pair.back));
      return { ...pair, text: ratio === null ? '–' : `${ratio.toFixed(1).replace('.', ',')} : 1`, ok: ratio !== null && ratio >= pair.min };
    });
  });

  private read(token: string): string {
    return getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  }
}
