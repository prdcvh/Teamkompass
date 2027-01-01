import type { SelfAssessmentsApi } from '../firebase/self-assessments.api';
import type { RawDoc, SnapshotMeta } from '../firebase/types';

/** Ersatz für {@link SelfAssessmentsApi} (SCRUM-406), eigene Aufrufliste. */
export class FakeSelfAssessmentsApi implements Pick<SelfAssessmentsApi, keyof SelfAssessmentsApi> {
  readonly calls: string[] = [];
  /** playerId → (Kriterium → Daten). */
  readonly docs = new Map<string, Map<string, Record<string, unknown>>>();
  readError: unknown = null;
  saveError: unknown = null;
  private readonly listeners = new Map<string, Set<(docs: RawDoc[], meta: SnapshotMeta) => void>>();

  async watchAnySelfAssessment(playerId: string, onData: (docs: RawDoc[], meta: SnapshotMeta) => void, onError: (error: unknown) => void): Promise<() => void> {
    this.calls.push(`watchAny:${playerId}`);
    if (this.readError) {
      onError(this.readError);
      return () => undefined;
    }
    const set = this.listeners.get(playerId) ?? new Set();
    this.listeners.set(playerId, set.add(onData));
    onData(this.list(playerId).slice(0, 1), { fromCache: false, hasPendingWrites: false });
    return () => set.delete(onData);
  }

  async readSelfAssessments(playerId: string): Promise<RawDoc[]> {
    this.calls.push(`read:${playerId}`);
    if (this.readError) throw this.readError;
    return this.list(playerId);
  }

  async writeSelfAssessments(playerId: string, changes: ReadonlyMap<string, Readonly<Record<string, unknown>> | null>): Promise<void> {
    this.calls.push(`write:${playerId}:${[...changes].map(([id, data]) => `${id}=${data ? String(data['answer']) : '-'}`).join(',')}`);
    if (this.saveError) throw this.saveError;
    const store = this.docs.get(playerId) ?? new Map<string, Record<string, unknown>>();
    for (const [id, data] of changes) {
      if (data) store.set(id, { ...data, updatedAt: new Date() });
      else store.delete(id);
    }
    this.docs.set(playerId, store);
    for (const listener of this.listeners.get(playerId) ?? []) listener(this.list(playerId).slice(0, 1), { fromCache: false, hasPendingWrites: false });
  }

  private list(playerId: string): RawDoc[] {
    return [...(this.docs.get(playerId) ?? new Map<string, Record<string, unknown>>())].map(([id, data]) => ({ id, data }));
  }
}
