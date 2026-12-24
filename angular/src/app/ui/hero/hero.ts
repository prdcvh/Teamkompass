import { ChangeDetectionStrategy, Component, booleanAttribute, input, output } from '@angular/core';
import { type CoachMotif, NEUTRAL_MOTIF } from '../../core/motif/coach-motif';
import { Button } from '../button/button';
import type { Tone } from '../chip/chip';
import { CoachBackdrop } from '../coach-backdrop/coach-backdrop';
import { Skeleton } from '../skeleton/skeleton';
import { StatusBar } from '../status-bar/status-bar';
import type { StatusGroup } from '../status-bar/status-segments';
import { Status } from '../status/status';

/**
 * Hero-Karte oben auf einer Seite (SCRUM-487): dunkle Fläche mit Motiv, Titel, höchstens ein Statusbalken und eine Hauptaktion.
 * Ein Baustein für den nächsten Termin, die Verfügbarkeit im Kader und das Spielerprofil; alle Angaben außer `heading` können
 * fehlen. Ohne Motiv oder bei einem Ladefehler des Bildes bleibt eine dunkle Fläche mit demselben Inhalt.
 *
 * ```html
 * <tk-hero eyebrow="Nächster Termin" heading="Training" meta="Heute · 18:00" [motif]="motif()" groupsLabel="Rückmeldungen" [groups]="groups()">
 *   <a tkButton variant="primary" tkHeroAction routerLink="/events/e1">Anwesenheit erfassen<tk-icon name="chevron-right" /></a>
 * </tk-hero>
 * <tk-hero [heading]="player.name" [number]="8" status="Fit"><tk-player-initials tkHeroAside [name]="player.name" size="lg" /></tk-hero>
 * ```
 */
@Component({
  selector: 'tk-hero',
  imports: [Button, CoachBackdrop, Skeleton, Status, StatusBar],
  templateUrl: './hero.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.aria-busy]': 'loading() ? "true" : null' },
})
export class Hero {
  readonly heading = input.required<string>();
  /** Ebene der Überschrift: 1, wenn die Karte die Seite benennt (Profil), sonst 2; 3 in einem Abschnitt. */
  readonly level = input<1 | 2 | 3>(2);
  /** Macht aus der Überschrift eine große Kennzahl: `heading="22 / 25" unit="fit"`. */
  readonly unit = input('');
  readonly eyebrow = input('');
  /** Schild rechts oben, z. B. „Heute · 18:00–20:00“. */
  readonly meta = input('');
  readonly note = input('');
  readonly detail = input('');
  /** Trikotnummer. */
  readonly number = input<number | string | null>();
  /** Statuswort, z. B. „Fit“; Farbe wie bei `<tk-status>`, für andere Wörter `statusTone`. */
  readonly status = input('');
  readonly statusTone = input<Tone>();

  /** Statusbalken: was gezählt wird, die Gruppen und die Gesamtzahl, siehe `<tk-status-bar>`. */
  readonly groups = input<readonly StatusGroup[]>();
  readonly groupsLabel = input('');
  readonly total = input<number | null>();

  readonly motif = input<CoachMotif>(NEUTRAL_MOTIF);
  readonly size = input<'hero' | 'compact'>('hero');

  /** Daten laden: Platzhalter statt Inhalt, die Aktion fehlt so lange. */
  readonly loading = input(false, { transform: booleanAttribute });
  /** Laden der Daten fehlgeschlagen (Text in Worten): ersetzt den Inhalt, `retry` meldet „Erneut versuchen“. */
  readonly error = input('');
  readonly retry = output();
}
