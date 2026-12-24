import { ChangeDetectionStrategy, Component, ElementRef, OnInit, afterNextRender, booleanAttribute, computed, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EventsService } from '../../core/events/events.service';
import { AppModulesService } from '../../core/modules/app-modules.service';
import { OpponentsService } from '../../core/opponents/opponents.service';
import { AppMenu } from '../../core/shell/app-menu.service';
import { type SearchHit, searchTeam } from '../../core/shell/search';
import { SquadService } from '../../core/player/squad.service';
import { Card } from '../../ui/card/card';

const KIND_LABEL: Record<SearchHit['kind'], string> = {
  view: 'Bereiche',
  player: 'Spieler',
  event: 'Termine',
  opponent: 'Gegner',
};

/**
 * Suchfeld mit Treffern: Bereiche, Spieler, Termine und Gegner aus bereits geladenen Daten. Als eigene Seite (`Search`) lädt
 * es sofort und zeigt ohne Eingabe die Bereiche. Mit `browse` (Seite „Mehr“) steht ohne Eingabe der eigene Inhalt darunter;
 * geladen wird erst, wenn man das Feld antippt.
 */
@Component({
  selector: 'app-search-box',
  imports: [Card, RouterLink],
  templateUrl: './search-box.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SearchBox implements OnInit {
  readonly browse = input(false, { transform: booleanAttribute });

  private readonly menu = inject(AppMenu);
  private readonly squad = inject(SquadService);
  private readonly events = inject(EventsService);
  private readonly opponents = inject(OpponentsService);
  private readonly modules = inject(AppModulesService);
  /** Gegner sind nur Teil der Suche, solange das Modul „Gegneranalyse“ eingeblendet ist (SCRUM-479). */
  protected readonly withOpponents = computed(() => this.modules.isVisible('opponents'));

  protected readonly query = signal('');
  /** Ohne Eingabe auf „Mehr“: die Seite selbst statt Treffern. */
  protected readonly idle = computed(() => this.browse() && !this.query().trim());
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  protected readonly loading = computed(
    () => this.squad.load() !== 'ready' || this.events.load() !== 'ready' || (this.withOpponents() && this.opponents.load() !== 'ready'),
  );

  protected readonly hits = computed(() =>
    searchTeam(
      { areas: this.menu.areas(), players: this.squad.players(), events: this.events.events(), opponents: this.opponents.opponents(), hidden: this.modules.hidden() },
      this.query(),
    ),
  );

  /** Treffer nach Art gruppiert, in der Reihenfolge Bereiche → Spieler → Termine → Gegner. */
  protected readonly groups = computed(() =>
    (Object.keys(KIND_LABEL) as SearchHit['kind'][])
      .map((kind) => ({ kind, title: KIND_LABEL[kind], hits: this.hits().filter((hit) => hit.kind === kind) }))
      .filter((group) => group.hits.length > 0),
  );

  constructor() {
    // Die Suchseite wird zum Suchen geöffnet (auch per Strg/⌘ + K): der Cursor steht direkt im Feld.
    afterNextRender(() => {
      if (!this.browse()) this.field()?.nativeElement.focus();
    });
  }

  ngOnInit(): void {
    if (!this.browse()) this.start();
  }

  protected start(): void {
    this.squad.start();
    this.events.start();
    this.opponents.start();
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
