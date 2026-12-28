import type { RawDoc, SnapshotMeta } from '../firebase/types';
import type { KnowledgeApi } from '../firebase/knowledge.api';
import type { SharedAudience } from '../knowledge/knowledge';

/** Ersatz für {@link KnowledgeApi} in Tests (Dokument meta/settings mit `knowledge`-Map und Sammlung sharedKnowledge). */
export class FakeKnowledgeApi implements Pick<KnowledgeApi, keyof KnowledgeApi> {
  constructor(readonly calls: string[] = []) {}

  doc: Record<string, unknown> | null = null;
  watchError: unknown = null;
  saveError: unknown = null;
  watchers = 0;
  errorListener: ((error: unknown) => void) | null = null;
  private listener: ((data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void) | null = null;

  async watchKnowledge(
    onData: (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    this.calls.push('watchKnowledge');
    if (this.watchError) throw this.watchError;
    this.watchers += 1;
    this.listener = onData;
    this.errorListener = onError;
    this.emit();
    return () => {
      this.watchers -= 1;
      this.listener = null;
    };
  }

  emit(meta: SnapshotMeta = { fromCache: false, hasPendingWrites: false }): void {
    this.listener?.(this.doc, meta);
  }

  get knowledge(): Record<string, unknown> {
    return (this.doc?.['knowledge'] as Record<string, unknown> | undefined) ?? {};
  }

  async saveEntry(id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    this.calls.push('saveEntry');
    if (this.saveError) throw this.saveError;
    this.doc = { ...this.doc, knowledge: { ...this.knowledge, [id]: data } };
    this.emit();
  }

  async deleteEntry(id: string): Promise<void> {
    this.calls.push('deleteEntry');
    if (this.saveError) throw this.saveError;
    const rest = { ...this.knowledge };
    delete rest[id];
    this.doc = { ...this.doc, knowledge: rest };
    this.emit();
  }

  /** Freigegebene Einträge (Sammlung sharedKnowledge). */
  readonly shared = new Map<string, Readonly<Record<string, unknown>>>();
  /** Fehler des Abos auf sharedKnowledge (z. B. `{ code: 'permission-denied' }`, solange die Regeln fehlen). */
  sharedError: unknown = null;
  private sharedListeners = new Set<() => void>();

  get sharedWatchers(): number {
    return this.sharedListeners.size;
  }

  async watchShared(
    audiences: readonly SharedAudience[] | null,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    this.calls.push(audiences === null ? 'watchShared' : `watchShared:${audiences.join('+')}`);
    if (this.sharedError) {
      onError(this.sharedError);
      return () => undefined;
    }
    // Wie die echte Abfrage: nur die verlangten Zielgruppen.
    const listener = () =>
      onData(
        [...this.shared].filter(([, data]) => audiences === null || audiences.includes(data['audience'] as SharedAudience)).map(([id, data]) => ({ id, data })),
        { fromCache: false, hasPendingWrites: false },
      );
    this.sharedListeners.add(listener);
    listener();
    return () => this.sharedListeners.delete(listener);
  }

  emitShared(): void {
    this.sharedListeners.forEach((listener) => listener());
  }

  async release(id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    this.calls.push('release');
    if (this.saveError) throw this.saveError;
    this.shared.set(id, data);
    this.removeFromMap(id);
    this.emitShared();
  }

  async withdraw(id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    this.calls.push('withdraw');
    if (this.saveError) throw this.saveError;
    this.doc = { ...this.doc, knowledge: { ...this.knowledge, [id]: data } };
    this.shared.delete(id);
    this.emit();
    this.emitShared();
  }

  async deleteShared(id: string): Promise<void> {
    this.calls.push('deleteShared');
    if (this.saveError) throw this.saveError;
    this.shared.delete(id);
    this.removeFromMap(id);
    this.emitShared();
  }

  private removeFromMap(id: string): void {
    const rest = { ...this.knowledge };
    delete rest[id];
    this.doc = { ...this.doc, knowledge: rest };
    this.emit();
  }
}
