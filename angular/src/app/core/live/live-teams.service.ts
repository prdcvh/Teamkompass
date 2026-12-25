import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import { SessionScope } from '../auth/session-scope.service';
import { SessionService } from '../auth/session.service';
import { EventWriteErrors } from '../events/event-write-errors';
import { LiveTeamsApi, type LiveTeamsCollection } from '../firebase/live-teams.api';
import type { RawDoc, SnapshotMeta } from '../firebase/types';
import { SyncService } from '../shell/sync.service';
import { type LiveTeam, type LiveTeamChange, type LiveTeamDraft, teamFromDoc, teamViews } from './live-teams';

const NO_META: SnapshotMeta = { fromCache: false, hasPendingWrites: false };

/**
 * Gemeinsame Teams eines Trainings (SCRUM-561). Folgt der Datenbank in Echtzeit: Was ein Trainer einteilt, sehen die anderen
 * von selbst. Lässt sich die Einteilung nicht laden, betrifft das nur die Ansicht „Teams“, nie die Spielerliste.
 */
@Injectable({ providedIn: 'root' })
export class LiveTeamsService {
  private readonly api = inject(LiveTeamsApi);
  private readonly session = inject(SessionService);
  private readonly scope = inject(SessionScope);
  private readonly sync = inject(SyncService);
  private readonly writeErrors = inject(EventWriteErrors);

  readonly eventId = signal<string | null>(null);
  readonly load = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  readonly error = signal('');
  private readonly raw = signal<readonly LiveTeam[]>([]);
  private readonly links = signal<ReadonlyMap<string, string>>(new Map());
  private readonly metas = signal<Readonly<Record<LiveTeamsCollection, SnapshotMeta>>>({ liveTeams: NO_META, liveTeamPlayers: NO_META });

  readonly teams = computed(() => teamViews(this.raw()));
  /** Spieler → Team. Zuordnungen zu gelöschten Teams kommen nicht vor. */
  readonly assignments = computed<ReadonlyMap<string, string>>(() => {
    const ids = new Set(this.raw().map((team) => team.id));
    return new Map([...this.links()].filter(([, team]) => ids.has(team)));
  });
  /** Warten Änderungen an der Einteilung noch auf den Server? (Speicherhinweis im Live-Modus) */
  readonly hasPendingWrites = computed(() => Object.values(this.metas()).some((meta) => meta.hasPendingWrites));

  private unsubscribers: (() => void)[] = [];
  /** Zählt jeden Start und Stopp: Was ein früheres Abo noch meldet, zählt nicht mehr. */
  private generation = 0;

  constructor() {
    // Abmelden oder Teamwechsel: keine Teamdaten im Speicher behalten.
    let owner = this.scope.owner();
    effect(() => {
      const now = this.scope.owner();
      if (now === owner) return;
      owner = now;
      untracked(() => this.stop());
    });
  }

  start(eventId: string): void {
    if (this.eventId() === eventId && this.load() !== 'error') return;
    this.stop();
    if (this.session.role() !== 'trainer') return;
    const generation = this.generation;
    this.eventId.set(eventId);
    this.load.set('loading');
    const waiting = new Set<LiveTeamsCollection>(['liveTeams', 'liveTeamPlayers']);
    const subscribe = (name: LiveTeamsCollection, apply: (docs: RawDoc[]) => void) => {
      const fail = (error: unknown) => {
        if (generation === this.generation) this.fail(error);
      };
      this.api
        .watch(
          name,
          eventId,
          (docs, meta) => {
            if (generation !== this.generation) return;
            apply(docs);
            this.metas.update((metas) => ({ ...metas, [name]: meta }));
            waiting.delete(name);
            if (waiting.size === 0) this.load.set('ready');
          },
          fail,
        )
        .then((unsubscribe) => (generation === this.generation ? this.unsubscribers.push(unsubscribe) : unsubscribe()))
        .catch(fail);
    };
    subscribe('liveTeams', (docs) => this.raw.set(docs.map((entry) => teamFromDoc(entry.id, entry.data))));
    subscribe('liveTeamPlayers', (docs) => this.links.set(new Map(docs.map((entry) => [entry.id, String(entry.data['team'] ?? '')]))));
  }

  stop(): void {
    this.reset();
    this.eventId.set(null);
    this.load.set('idle');
    this.error.set('');
  }

  /** Speichert „Fertig“ (nur, wenn sich etwas ändert). Wirkt sofort, ohne Netz wird später gesendet. */
  save(change: LiveTeamChange): void {
    if (!change.create && !change.update && change.assign.length === 0 && change.release.length === 0) return;
    this.write((eventId) => this.api.save(eventId, change), 'Team konnte nicht gespeichert werden.', change.create ? null : change.id);
  }

  remove(ids: readonly string[]): void {
    if (ids.length === 0) return;
    this.write((eventId) => this.api.deleteTeams(eventId, ids), ids.length === 1 ? 'Team konnte nicht gelöscht werden.' : 'Teams konnten nicht gelöscht werden.', null);
  }

  /** „Übernehmen“ nach dem Auslosen (SCRUM-563): ersetzt alle Teams bei allen Trainern in einem Schreibvorgang. */
  replace(drafts: readonly LiveTeamDraft[]): void {
    const old = this.raw().map((team) => team.id);
    this.write((eventId) => this.api.replaceTeams(eventId, old, drafts), 'Teams konnten nicht übernommen werden.', null);
  }

  private write(run: (eventId: string) => Promise<void>, text: string, existing: string | null): void {
    const eventId = this.eventId();
    if (!eventId || this.load() !== 'ready') return;
    const startedAt = this.scope.stamp();
    run(eventId)
      .then(() => {
        if (this.scope.isCurrent(startedAt)) this.sync.clearError();
      })
      .catch(async (error: unknown) => {
        if (!this.scope.isCurrent(startedAt)) return;
        console.error(error);
        const reason = await this.reason(eventId, existing, error);
        if (this.scope.isCurrent(startedAt)) this.sync.fail(`${text} ${reason}`);
      });
  }

  /** Meist wurde der Termin oder das Team inzwischen gelöscht; die Datenbank sagt dann nur „verweigert“ oder „gibt es nicht“. */
  private async reason(eventId: string, existing: string | null, error: unknown): Promise<string> {
    const code = errorCode(error);
    const denied = code.includes('not-found') || code.includes('permission-denied');
    if (denied && existing && !(await this.writeErrors.isGone(eventId, { code: 'permission-denied' })) && !this.raw().some((team) => team.id === existing)) {
      return 'Ein anderer Trainer hat das Team inzwischen gelöscht.';
    }
    return this.writeErrors.text(eventId, code.includes('not-found') ? { code: 'permission-denied' } : error);
  }

  private fail(error: unknown): void {
    console.error(error);
    this.reset();
    this.load.set('error');
    this.error.set(`Die Teams konnten nicht geladen werden. ${authErrorMessage(errorCode(error), this.session.role())}`);
  }

  private reset(): void {
    this.generation += 1;
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = [];
    this.raw.set([]);
    this.links.set(new Map());
    this.metas.set({ liveTeams: NO_META, liveTeamPlayers: NO_META });
  }
}
