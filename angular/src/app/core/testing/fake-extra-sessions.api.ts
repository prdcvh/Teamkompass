import type { ExtraSessionChanges, ExtraSessionsApi, OtherTeamDocs } from '../firebase/extra-sessions.api';
import type { RawDoc, SnapshotMeta } from '../firebase/types';

interface Listener {
  readonly since?: string;
  readonly onData: (docs: RawDoc[], meta: SnapshotMeta) => void;
  readonly onError: (error: unknown) => void;
}

/**
 * Ersatz für {@link ExtraSessionsApi} (SCRUM-274): Einheiten je Spieler im Speicher. Eigene Aufrufliste `calls`, damit
 * Tests mit exakten Aufruffolgen anderer Themen unverändert bleiben.
 */
export class FakeExtraSessionsApi implements Pick<ExtraSessionsApi, keyof ExtraSessionsApi> {
  readonly calls: string[] = [];
  /** playerId → (ID → Daten). */
  readonly docs = new Map<string, Map<string, Record<string, unknown>>>();
  /** Fehler beim Abo je Spieler (z. B. permission-denied nach Widerruf). */
  readonly watchErrors = new Map<string, unknown>();
  saveError: unknown = null;
  /** Andere Teams: teamId → was der Spieler dort lesen darf. */
  readonly otherTeams = new Map<string, OtherTeamDocs>();
  now: () => Date = () => new Date();
  private nextId = 1;
  private readonly listeners = new Map<string, Set<Listener>>();

  set(playerId: string, id: string, data: Record<string, unknown>): void {
    const store = this.docs.get(playerId) ?? new Map<string, Record<string, unknown>>();
    store.set(id, data);
    this.docs.set(playerId, store);
    this.emit(playerId);
  }

  private emit(playerId: string): void {
    const docs = [...(this.docs.get(playerId) ?? new Map<string, Record<string, unknown>>())].map(([id, data]) => ({ id, data }));
    for (const listener of this.listeners.get(playerId) ?? []) {
      const since = listener.since;
      listener.onData(since ? docs.filter((entry) => String(entry.data['date'] ?? '') >= since) : docs, { fromCache: false, hasPendingWrites: false });
    }
  }

  async watchExtraSessions(
    playerId: string,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
    since?: string,
  ): Promise<() => void> {
    this.calls.push(`watch:${playerId}${since ? `:${since}` : ''}`);
    const listener: Listener = { since, onData, onError };
    const set = this.listeners.get(playerId) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(playerId, set);
    const error = this.watchErrors.get(playerId);
    if (error) onError(error);
    else this.emit(playerId);
    return () => set.delete(listener);
  }

  async watchAnyExtraSession(playerId: string, onData: (docs: RawDoc[], meta: SnapshotMeta) => void, onError: (error: unknown) => void): Promise<() => void> {
    this.calls.push(`watchAny:${playerId}`);
    const listener: Listener = { onData: (docs, meta) => onData(docs.slice(0, 1), meta), onError };
    const set = this.listeners.get(playerId) ?? new Set<Listener>();
    this.listeners.set(playerId, set.add(listener));
    const error = this.watchErrors.get(playerId);
    if (error) onError(error);
    else this.emit(playerId);
    return () => set.delete(listener);
  }

  async createExtraSession(playerId: string, id: string | null, data: Readonly<Record<string, unknown>>): Promise<string> {
    const docId = id ?? `auto${this.nextId++}`;
    this.calls.push(`create:${playerId}:${docId}`);
    if (this.saveError) throw this.saveError;
    if (this.docs.get(playerId)?.has(docId)) throw Object.assign(new Error('exists'), { code: 'permission-denied' });
    this.set(playerId, docId, { ...data, createdAt: this.now(), updatedAt: this.now() });
    return docId;
  }

  async readExtraSessions(playerId: string): Promise<RawDoc[]> {
    this.calls.push(`read:${playerId}`);
    return [...(this.docs.get(playerId) ?? new Map<string, Record<string, unknown>>())].map(([id, data]) => ({ id, data }));
  }

  async updateExtraSession(playerId: string, id: string, changes: ExtraSessionChanges): Promise<void> {
    this.calls.push(`update:${playerId}:${id}`);
    if (this.saveError) throw this.saveError;
    const current = this.docs.get(playerId)?.get(id);
    if (!current) throw Object.assign(new Error('missing'), { code: 'not-found' });
    this.set(playerId, id, { ...current, ...changes, updatedAt: this.now() });
  }

  async deleteExtraSession(playerId: string, id: string): Promise<void> {
    this.calls.push(`delete:${playerId}:${id}`);
    if (this.saveError) throw this.saveError;
    this.docs.get(playerId)?.delete(id);
    this.emit(playerId);
  }

  async readOtherTeam(teamId: string, playerId: string, since: string): Promise<OtherTeamDocs> {
    this.calls.push(`other:${teamId}:${playerId}:${since}`);
    return this.otherTeams.get(teamId) ?? { events: [], values: new Map(), selfReports: new Map() };
  }
}
