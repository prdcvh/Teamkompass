import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { SessionService } from '../../core/auth/session.service';
import { type KnowledgeEntry, NO_FILTER, filterEntries, isNewEntry, urlHost } from '../../core/knowledge/knowledge';
import { KnowledgeService } from '../../core/knowledge/knowledge.service';
import { todayIso } from '../../core/shared/dates';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Chip } from '../../ui/chip/chip';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { Field, FieldInput } from '../../ui/field/field';
import { FilterChips } from '../../ui/filter-chips/filter-chips';
import { Icon } from '../../ui/icon/icon';

/**
 * Freigegebenes Wissen für Spieler und Eltern (SCRUM-366): Videos und Dokumente als Links (neueste zuerst) und das
 * Glossar (alphabetisch), mit Suche und Kategorie-Filter. Nur lesen. Ohne freigegebene Einträge bleibt der Bereich leer.
 * Zugeklappt (eine Zeile mit Anzahl und „neu“), damit der Tab kurz bleibt (SCRUM-328); offen, wenn sonst nichts im Tab steht.
 */
@Component({
  selector: 'tk-member-library',
  imports: [Button, Card, Chip, Disclosure, EmptyState, Field, FieldInput, FilterChips, Icon],
  templateUrl: './member-library.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberLibrary implements OnInit {
  protected readonly knowledge = inject(KnowledgeService);
  private readonly role = inject(SessionService).role;

  protected readonly host = urlHost;
  protected readonly today = todayIso();
  protected readonly isNew = (entry: KnowledgeEntry) => isNewEntry(entry, this.today);

  /** Sonst steht nichts im Tab: dann gleich aufgeklappt. */
  readonly alone = input(false);
  protected readonly open = linkedSignal(() => this.alone());

  protected readonly query = signal('');
  private readonly chosen = signal<readonly string[]>([]);

  /** Nur Freigegebenes – nie ein Eintrag „nur Trainer“, auch wenn der Dienst noch Trainerdaten hielte. */
  private readonly entries = computed(() => {
    const role = this.role();
    if (role !== 'player' && role !== 'parent') return [];
    return this.knowledge.entries().filter((entry) => entry.audience === 'members' || (entry.audience === 'parents' && role === 'parent'));
  });
  protected readonly count = computed(() => this.entries().length);
  protected readonly newHint = computed(() => {
    const fresh = this.entries().filter(this.isNew).length;
    return fresh > 0 ? `${fresh} neu` : undefined;
  });
  protected readonly categories = computed(() => this.knowledge.categories().map((category) => ({ value: category, label: category })));
  /** Gewählte Kategorien, ohne inzwischen verschwundene – sonst bliebe die Liste leer ohne sichtbaren Grund. */
  protected readonly selected = computed(() => this.chosen().filter((category) => this.categories().some((option) => option.value === category)));
  protected readonly filtered = computed(() => this.query().trim() !== '' || this.selected().length > 0);

  private readonly visible = computed(() => {
    const wanted = new Set(this.selected().map((category) => category.toLocaleLowerCase('de')));
    const found = filterEntries(this.entries(), { ...NO_FILTER, query: this.query() });
    return wanted.size === 0 ? found : found.filter((entry) => wanted.has(entry.category.toLocaleLowerCase('de')));
  });
  protected readonly links = computed(() =>
    this.visible()
      .filter((entry) => entry.type === 'link')
      .sort((a, b) => (b.releasedOn ?? '').localeCompare(a.releasedOn ?? '')),
  );
  protected readonly terms = computed(() => this.visible().filter((entry) => entry.type === 'glossary'));

  ngOnInit(): void {
    this.knowledge.start();
  }

  protected setQuery(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  protected choose(categories: readonly string[]): void {
    this.chosen.set(categories);
  }

  protected reset(): void {
    this.query.set('');
    this.chosen.set([]);
  }
}
