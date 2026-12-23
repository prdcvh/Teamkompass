import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { SessionService } from '../auth/session.service';
import { MaturityApi } from '../firebase/maturity.api';
import { PlayerRecordsApi } from '../firebase/player-records.api';
import { SquadService } from '../player/squad.service';
import { todayIso } from '../shared/dates';
import { CurrentTeam } from '../team/current-team.service';
import type { BioBandingData } from './bio-banding';
import { decimalAge, inMaturityAgeRange } from './maturity';
import { type ComparisonValue, type TeamComparison, compareWithTeam, comparisonValue } from './maturity-comparison';
import { readMaturityData } from './maturity-data';

/** So lange gelten einmal gelesene Vergleichswerte, danach werden sie beim nächsten Bedarf neu gelesen. */
export const COMPARISON_CACHE_MS = 10 * 60 * 1000;

export interface ComparisonResult {
  readonly comparison: TeamComparison;
  /** Spieler, deren Werte nicht geladen werden konnten. */
  readonly failed: number;
}

interface Entry {
  readonly data: BioBandingData | null;
  readonly readAt: number;
}

/**
 * Vergleichswerte der Mannschaft für die Reife-Karte (SCRUM-386). Nur Trainer und Medizin (die Regeln sperren die
 * Angaben für alle anderen): Spieler, Eltern und Scouts laden hier nie etwas. Gelesen wird einmalig je Spieler, der
 * überhaupt zählen kann (Einwilligung erteilt, 12 bis 15 Jahre), ohne Abo; beim Abmelden oder Teamwechsel ist alles weg.
 */
@Injectable({ providedIn: 'root' })
export class MaturityComparisonService {
  private readonly session = inject(SessionService);
  private readonly squad = inject(SquadService);
  private readonly team = inject(CurrentTeam);
  private readonly maturityApi = inject(MaturityApi);
  private readonly recordsApi = inject(PlayerRecordsApi);

  readonly visible = computed(() => this.session.role() === 'trainer' || this.session.role() === 'physio');

  private readonly entries = signal<ReadonlyMap<string, Entry>>(new Map());
  private readonly pending = signal<ReadonlySet<string>>(new Set());
  private generation = 0;
  private readonly grantedIds = computed(() => new Set(this.squad.players().filter((player) => player.consentStatus === 'granted').map((player) => player.id)));
  /** Team, Konto und Rolle, für die gelesen wurde; ändert sich eins davon, wird alles verworfen. */
  private readonly owner = computed(() => `${this.team.id()}|${this.session.uid()}|${this.session.role()}`);
  private loadedFor = untracked(() => this.owner());

  constructor() {
    // Nur beim Wechsel verwerfen – nicht beim ersten Lauf, sonst ginge ein gerade begonnenes Lesen verloren.
    effect(() => {
      const owner = this.owner();
      untracked(() => {
        if (owner === this.loadedFor) return;
        this.loadedFor = owner;
        this.reset();
      });
    });
    // Widerrufene (oder nicht mehr erteilte, gelöschte) Spieler sofort aus dem Arbeitsspeicher entfernen.
    effect(() => {
      const granted = this.grantedIds();
      untracked(() => {
        if ([...this.entries().keys()].some((id) => !granted.has(id))) this.entries.update((entries) => new Map([...entries].filter(([id]) => granted.has(id))));
      });
    });
  }

  private candidates(today: string) {
    return this.squad.players().filter((player) => player.consentStatus === 'granted' && inMaturityAgeRange(decimalAge(player.birthdate, today)));
  }

  /** Liest die noch fehlenden (oder zu alten) Werte; bereits geladene werden nicht erneut gelesen. */
  async ensure(): Promise<void> {
    if (!this.visible()) return;
    const today = todayIso();
    const now = Date.now();
    const missing = this.candidates(today).filter((player) => {
      const entry = this.entries().get(player.id);
      return !this.pending().has(player.id) && (!entry || now - entry.readAt > COMPARISON_CACHE_MS);
    });
    if (!missing.length) return;
    const generation = this.generation;
    this.pending.update((ids) => new Set([...ids, ...missing.map((player) => player.id)]));
    const loaded = await Promise.all(
      missing.map(async (player): Promise<[string, Entry]> => {
        try {
          return [player.id, { data: await readMaturityData(this.maturityApi, this.recordsApi, player.id, today), readAt: now }];
        } catch (error) {
          console.error(error);
          return [player.id, { data: null, readAt: now }];
        }
      }),
    );
    if (generation !== this.generation) return;
    this.entries.update((entries) => new Map([...entries, ...loaded]));
    this.pending.update((ids) => new Set([...ids].filter((id) => !loaded.some(([loadedId]) => loadedId === id))));
  }

  /** Stand des gerade offenen Profils (live): spätere Vergleiche anderer Spieler nutzen ihn statt eines alten Lesens. */
  put(playerId: string, data: BioBandingData): void {
    if (this.visible() && this.grantedIds().has(playerId)) this.entries.update((entries) => new Map([...entries, [playerId, { data, readAt: Date.now() }]]));
  }

  /** Nicht geladene Werte erneut versuchen. */
  retry(): void {
    this.entries.update((entries) => new Map([...entries].filter(([, entry]) => entry.data !== null)));
    void this.ensure();
  }

  /** Einordnung von `subject` gegen die Mannschaft; null, solange noch gelesen wird. */
  compare(subject: ComparisonValue): ComparisonResult | null {
    const today = todayIso();
    const candidates = this.candidates(today).filter((player) => player.id !== subject.id);
    const entries = this.entries();
    if (candidates.some((player) => !entries.has(player.id))) return null;
    const members = candidates
      .map((player) => comparisonValue(player, entries.get(player.id)!.data, today))
      .filter((value): value is ComparisonValue => value !== null);
    return { comparison: compareWithTeam(subject, members), failed: candidates.filter((player) => entries.get(player.id)!.data === null).length };
  }

  private reset(): void {
    this.generation += 1;
    this.entries.set(new Map());
    this.pending.set(new Set());
  }
}
