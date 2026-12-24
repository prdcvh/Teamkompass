import { ChangeDetectionStrategy, Component, ElementRef, booleanAttribute, computed, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { type BackTarget, PageOrigin } from '../../core/shell/page-origin.service';
import { SyncService } from '../../core/shell/sync.service';
import { Icon } from '../icon/icon';
import { SyncStatus, syncSentence } from '../sync-status/sync-status';

/**
 * Seitenkopf aller Seiten (SCRUM-317). Am Handy steht oben ein großer Titel; beim Scrollen bleibt eine schmale,
 * durchscheinende Leiste mit kleinem Titel stehen. Am Computer ist es eine normale Kopfzeile.
 *
 * - `heading`: Seitentitel. `eyebrow`: Rubrik darüber, nur am Computer.
 * - `parent`: übergeordnete Seite. Gesetzt = Unterseite mit „‹ Herkunft“; das Ziel ist nur der Ersatz, wenn man nicht aus der
 *   App kam. Am Computer gibt es dafür die Seitenleiste; `backOnDesktop` zeigt den Weg zurück auch dort (Event, Verein).
 * - `small`: Text in der Leiste statt `heading`. `titleInBar` (nur am Handy setzen): Der Titel steht nur in der Leiste, weil
 *   gleich darunter eine Hero-Karte sagt, worum es geht (Spielerprofil); die Überschrift bleibt für Vorleseprogramme.
 * - `sync`: Speicher-Anzeige; aus, wenn die Seite sie woanders zeigt (Eventbewertung am Computer).
 * - `search`: Lupe rechts in der Leiste am Handy, auf jedem Hauptbereich (SCRUM-318). Zählt als eine der zwei Aktionen.
 *
 * Inhalt: ohne Kennzeichen unter dem Titel (Zähler, Einleitung). `headEyebrow` = Rubrik, die auch am Handy bleibt,
 * `headInfo` = „?“ neben dem Titel, `headExtra` = Auswahl unter bzw. am Computer neben dem Titel, `headActions` = höchstens
 * zwei Aktionen rechts. Ein Knopf mit Klasse `create` (`<tk-icon name="plus" /><span>…</span>`) wird am Handy zum „+“.
 */
@Component({
  selector: 'tk-page-head',
  imports: [Icon, RouterLink, SyncStatus],
  templateUrl: './page-head.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'head',
    '[attr.data-back]': "back() ? (backOnDesktop() ? 'always' : 'mobile') : null",
    '[class.stuck]': 'stuck()',
    '[class.compact]': 'compact()',
    '[class.title-in-bar]': 'titleInBar()',
    '[class.long]': 'heading().length > 8',
    '(window:scroll)': 'follow()',
  },
})
export class PageHead {
  readonly heading = input.required<string>();
  readonly eyebrow = input('');
  readonly parent = input('');
  readonly backOnDesktop = input(false, { transform: booleanAttribute });
  readonly small = input('');
  readonly titleInBar = input(false, { transform: booleanAttribute });
  readonly sync = input(true);
  /** Lupe zur Suche, nur am Handy; am Computer steht sie in der Seitenleiste. */
  readonly search = input(false, { transform: booleanAttribute });

  private readonly origin = inject(PageOrigin);
  private readonly syncService = inject(SyncService);
  private readonly bar = viewChild.required<ElementRef<HTMLElement>>('bar');
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  protected readonly back = computed(() => (this.parent() ? this.origin.target(this.parent()) : null));
  /** Offline und Fehler: ganzer Satz unter dem Titel, weil in der Leiste nur ein kurzes Wort Platz hat. */
  protected readonly note = computed(() => (this.sync() && /^(offline|error)$/.test(this.syncService.shown()) ? syncSentence(this.syncService) : ''));
  protected readonly state = this.syncService.shown;
  /** Unter der Leiste liegt Inhalt: Sie bekommt eine Fläche. */
  protected readonly stuck = signal(false);
  /** Der große Titel ist weggescrollt: Die Leiste zeigt den kleinen. */
  protected readonly compact = signal(false);

  protected follow(): void {
    const bar = this.bar().nativeElement.getBoundingClientRect();
    if (bar.height === 0) return; // Computer: keine feste Leiste
    if (this.titleInBar()) return this.stuck.set(window.scrollY > 4);
    const title = this.title().nativeElement.getBoundingClientRect();
    const gone = title.bottom <= bar.bottom - 8;
    // Ohne „Zurück“ steht der große Titel selbst in der Zeile der Leiste; dann erst mit Fläche, wenn er weg ist.
    const inRow = title.top + window.scrollY < bar.bottom - 8;
    this.compact.set(gone);
    this.stuck.set(gone || (!inRow && window.scrollY > 4));
  }

  protected goBack(event: MouseEvent, target: BackTarget): void {
    // Neuer Tab oder neues Fenster: dem Link folgen wie jedem anderen.
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    this.origin.go(target);
  }
}
