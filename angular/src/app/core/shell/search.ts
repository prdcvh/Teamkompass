/**
 * Globale Suche (Trainer): Bereiche, Spieler, Events und Gegner in einer Liste. Gleiche Regeln wie die bisherige
 * Suche (Strg/⌘ + K in Alt-App next-level.js): Treffer sind Teilstrings von „Name + Zusatz“ ohne
 * Beachtung der Groß-/Kleinschreibung, höchstens 12 Treffer, Reihenfolge Bereiche → Spieler → Events → Gegner.
 */
import { type TeamEvent } from '../events/event';
import type { NavItem } from './navigation';
import type { ModuleId } from '../modules/app-modules';
import { type Opponent } from '../opponents/opponent';
import type { Player } from '../player/player';

export const MAX_SEARCH_HITS = 12;

export type SearchKind = 'view' | 'player' | 'event' | 'opponent';

export interface SearchHit {
  readonly kind: SearchKind;
  readonly id: string;
  readonly label: string;
  readonly meta: string;
  /** Ziel für den Router. */
  readonly link: readonly string[];
  readonly queryParams?: Readonly<Record<string, string>>;
}

export interface SearchSource {
  /** Sichtbare Menüeinträge (`AppMenu.areas`). */
  readonly areas: readonly NavItem[];
  readonly players: readonly Player[];
  readonly events: readonly TeamEvent[];
  readonly opponents: readonly Opponent[];
  /** Vom Trainer ausgeblendete Module (SCRUM-479): auch ihre Inhalte erscheinen nicht als Treffer. */
  readonly hidden?: ReadonlySet<ModuleId>;
}

export function searchTeam(source: SearchSource, query: string, limit = MAX_SEARCH_HITS): SearchHit[] {
  const hidden = source.hidden ?? new Set<ModuleId>();
  const opponents = hidden.has('opponents') ? [] : source.opponents;
  const needle = query.trim().toLowerCase();
  const hits: SearchHit[] = [
    ...source.areas.map<SearchHit>((item) => ({ kind: 'view', id: item.path, label: item.title ?? item.label, meta: 'Bereich', link: [item.path] })),
    ...source.players.map<SearchHit>((player) => ({
      kind: 'player',
      id: player.id,
      label: player.name,
      meta: `Spieler · Nr. ${player.number}`,
      link: ['/profile', player.id],
    })),
    ...source.events.map<SearchHit>((event) => ({
      kind: 'event',
      id: event.id,
      label: event.title,
      meta: `${event.type} · ${event.date}`,
      link: ['/events', event.id],
    })),
    ...opponents.map<SearchHit>((opponent) => ({
      kind: 'opponent',
      id: opponent.id,
      label: opponent.name,
      meta: `Gegner${opponent.formation ? ` · ${opponent.formation}` : ''}`,
      link: ['/gegneranalyse'],
      queryParams: { suche: opponent.name },
    })),
  ];
  return hits.filter((hit) => !needle || `${hit.label} ${hit.meta}`.toLowerCase().includes(needle)).slice(0, limit);
}
