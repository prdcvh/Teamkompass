import type { LiveTeamsApi, LiveTeamsCollection } from '../firebase/live-teams.api';
import type { RawDoc, SnapshotMeta } from '../firebase/types';
import type { LiveTeamChange, LiveTeamDraft } from '../live/live-teams';

interface Listener {
  readonly name: LiveTeamsCollection;
  readonly eventId: string;
  readonly onData: (docs: RawDoc[], meta: SnapshotMeta) => void;
  readonly onError: (error: unknown) => void;
}
type Store = Map<string, Map<string, Record<string, unknown>>>;

/** Ersatz für {@link LiveTeamsApi} in Tests: Teams und Zuordnungen je Termin, Regeln der Datenbank nur so weit wie nötig. */
export class FakeLiveTeamsApi implements Pick<LiveTeamsApi, keyof LiveTeamsApi> {
  readonly calls: string[] = [];
  readonly liveTeams: Store = new Map();
  readonly liveTeamPlayers: Store = new Map();
  watchError: unknown = null;
  writeError: unknown = null;
  /** Funkloch wie bei Firestore: sofort lokal sichtbar, die Bestätigung kommt erst mit `goOnline()`. */
  offline = false;
  private parked: (() => void)[] = [];
  private readonly listeners = new Set<Listener>();
  get watchers(): number {
    return this.listeners.size;
  }

  store(name: LiveTeamsCollection, eventId: string): Map<string, Record<string, unknown>> {
    const found = this[name].get(eventId) ?? new Map<string, Record<string, unknown>>();
    this[name].set(eventId, found);
    return found;
  }

  /** Test-Hilfe: ein Team samt Spielern, wie von einem anderen Trainer gespeichert (ohne Abos zu benachrichtigen). */
  put(eventId: string, id: string, team: { name: string; color: string; order: number }, players: readonly string[] = []): void {
    this.store('liveTeams', eventId).set(id, { ...team });
    for (const playerId of players) this.store('liveTeamPlayers', eventId).set(playerId, { playerId, team: id });
  }

  async watch(name: LiveTeamsCollection, eventId: string, onData: Listener['onData'], onError: Listener['onError']): Promise<() => void> {
    this.calls.push(`watch:${name}:${eventId}`);
    if (this.watchError) {
      onError(this.watchError);
      return () => undefined;
    }
    const listener = { name, eventId, onData, onError };
    this.listeners.add(listener);
    this.send(listener);
    return () => this.listeners.delete(listener);
  }

  save(eventId: string, change: LiveTeamChange): Promise<void> {
    this.calls.push(`save:${eventId}:${change.id}`);
    return this.write(eventId, () => {
      const teams = this.store('liveTeams', eventId);
      const players = this.store('liveTeamPlayers', eventId);
      if (change.create) teams.set(change.id, { ...change.create });
      else if (!teams.has(change.id) && (change.update || change.assign.length > 0)) throw { code: 'permission-denied' };
      else if (change.update) teams.set(change.id, { ...teams.get(change.id), ...change.update });
      for (const playerId of change.assign) players.set(playerId, { playerId, team: change.id });
      for (const playerId of change.release) players.delete(playerId);
    });
  }

  deleteTeams(eventId: string, ids: readonly string[]): Promise<void> {
    this.calls.push(`deleteTeams:${eventId}:${ids.join()}`);
    return this.write(eventId, () => ids.forEach((id) => this.store('liveTeams', eventId).delete(id)));
  }

  replaceTeams(eventId: string, removeIds: readonly string[], drafts: readonly LiveTeamDraft[]): Promise<void> {
    this.calls.push(`replaceTeams:${eventId}:${removeIds.join()}`);
    return this.write(eventId, () => {
      const teams = this.store('liveTeams', eventId);
      removeIds.forEach((id) => teams.delete(id));
      for (const { id, create, members } of drafts) {
        teams.set(id, { ...create });
        for (const playerId of members) this.store('liveTeamPlayers', eventId).set(playerId, { playerId, team: id });
      }
    });
  }

  goOffline(): void {
    this.offline = true;
    this.emit();
  }

  goOnline(): void {
    this.offline = false;
    this.parked.splice(0).forEach((release) => release());
    this.emit();
  }

  emit(): void {
    for (const listener of [...this.listeners]) this.send(listener);
  }

  fail(error: unknown): void {
    for (const listener of [...this.listeners]) listener.onError(error);
  }

  private async write(eventId: string, apply: () => void): Promise<void> {
    if (this.writeError) throw this.writeError;
    apply();
    const sent = this.offline ? new Promise<void>((resolve) => this.parked.push(resolve)) : Promise.resolve();
    this.emit();
    await sent;
  }

  private send({ name, eventId, onData }: Listener): void {
    onData([...this.store(name, eventId)].map(([id, data]) => ({ id, data })), { fromCache: this.offline, hasPendingWrites: this.parked.length > 0 });
  }
}
