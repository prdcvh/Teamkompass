import type { MeasurementFlagUpdate, PlayerRecordsApi } from '../firebase/player-records.api';
import type { RawDoc, SnapshotMeta } from '../firebase/types';

/** Ersatz für {@link PlayerRecordsApi} in Tests: Förderpläne, Abwesenheiten und Messwerte je Spieler. */
export class FakePlayerRecordsApi implements Pick<PlayerRecordsApi, keyof PlayerRecordsApi> {
  constructor(readonly calls: string[] = []) {}

  /** Schlüssel: `${playerId}/${kind}`, dann Dokument-ID → Daten. */
  playerRecords = new Map<string, Map<string, Record<string, unknown>>>();
  watchPlayerRecordsError: unknown = null;
  savePlayerRecordError: unknown = null;
  deletePlayerRecordError: unknown = null;
  saveSelfReflectionError: unknown = null;
  recordWatchers = 0;
  private recordListeners = new Map<string, { onData: (docs: RawDoc[], meta: SnapshotMeta) => void; onError: (error: unknown) => void }>();

  private anyListeners = new Map<string, Set<(docs: RawDoc[], meta: SnapshotMeta) => void>>();

  private emitRecords(key: string): void {
    const docs = [...(this.playerRecords.get(key) ?? new Map())].map(([id, data]) => ({ id, data }));
    for (const listener of this.anyListeners.get(key) ?? []) listener(docs.slice(0, 1), { fromCache: false, hasPendingWrites: false });
    for (const listenerKey of [key, `${key}#recent`]) {
      const listener = this.recordListeners.get(listenerKey);
      if (!listener) continue;
      if (listenerKey === key) this.docsDelivered += docs.length;
      listener.onData(docs, { fromCache: false, hasPendingWrites: false });
    }
  }

  async watchPlayerRecords(
    playerId: string,
    name: string,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
    options: { readonly ownOnly?: boolean } = {},
  ): Promise<() => void> {
    this.calls.push(`watchPlayerRecords:${playerId}:${name}`);
    if (options.ownOnly) this.calls.push(`ownOnly:${playerId}:${name}`);
    if (this.watchPlayerRecordsError) throw this.watchPlayerRecordsError;
    this.recordWatchers += 1;
    const key = `${playerId}/${name}`;
    this.recordListeners.set(key, { onData, onError });
    this.emitRecords(key);
    return () => {
      this.recordWatchers -= 1;
      this.recordListeners.delete(key);
    };
  }

  async watchAnyRecord(playerId: string, name: string, onData: (docs: RawDoc[], meta: SnapshotMeta) => void): Promise<() => void> {
    this.calls.push(`watchAnyRecord:${playerId}:${name}`);
    if (this.watchPlayerRecordsError) throw this.watchPlayerRecordsError;
    const key = `${playerId}/${name}`;
    const set = this.anyListeners.get(key) ?? new Set();
    this.anyListeners.set(key, set.add(onData));
    this.emitRecords(key);
    return () => set.delete(onData);
  }

  /** Wie viele Dokumente die Abos bisher ausgeliefert haben (Firestore rechnet jedes ausgelieferte Dokument als Lesezugriff). */
  docsDelivered = 0;

  async watchRecentAbsences(playerId: string, since: string, onData: (docs: RawDoc[], meta: SnapshotMeta) => void, onError: (error: unknown) => void): Promise<() => void> {
    this.calls.push(`watchRecentAbsences:${playerId}`);
    // Spiegelt die Abfrage or(to >= since, to == ''): Einträge ohne Feld `to` kommen nicht vor.
    return this.watchFiltered(playerId, 'absences', (data) => typeof data['to'] === 'string' && (data['to'] === '' || data['to'] >= since), onData, onError);
  }

  async watchRecentMeasurements(playerId: string, since: string, onData: (docs: RawDoc[], meta: SnapshotMeta) => void, onError: (error: unknown) => void): Promise<() => void> {
    this.calls.push(`watchRecentMeasurements:${playerId}`);
    return this.watchFiltered(playerId, 'measurements', (data) => typeof data['date'] === 'string' && data['date'] >= since, onData, onError);
  }

  private async watchFiltered(
    playerId: string,
    name: string,
    keep: (data: Record<string, unknown>) => boolean,
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
  ): Promise<() => void> {
    if (this.watchPlayerRecordsError) throw this.watchPlayerRecordsError;
    this.recordWatchers += 1;
    const key = `${playerId}/${name}`;
    const listenerKey = `${key}#recent`;
    const emit = (docs: RawDoc[], meta: SnapshotMeta) => {
      const kept = docs.filter((entry) => keep(entry.data));
      this.docsDelivered += kept.length;
      onData(kept, meta);
    };
    this.recordListeners.set(listenerKey, { onData: emit, onError });
    this.emitRecords(key);
    return () => {
      this.recordWatchers -= 1;
      this.recordListeners.delete(listenerKey);
    };
  }

  readPlayerRecordsError: unknown = null;

  async readPlayerRecords(playerId: string, name: string): Promise<RawDoc[]> {
    this.calls.push(`readPlayerRecords:${playerId}:${name}`);
    if (this.readPlayerRecordsError) throw this.readPlayerRecordsError;
    return [...(this.playerRecords.get(`${playerId}/${name}`) ?? new Map())].map(([id, data]) => ({ id, data }));
  }

  failPlayerRecords(playerId: string, name: string, error: unknown): void {
    this.recordListeners.get(`${playerId}/${name}`)?.onError(error);
    this.recordListeners.get(`${playerId}/${name}#recent`)?.onError(error);
  }

  async savePlayerRecord(playerId: string, name: string, id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    this.calls.push(`savePlayerRecord:${playerId}:${name}:${id}`);
    if (this.savePlayerRecordError) throw this.savePlayerRecordError;
    const key = `${playerId}/${name}`;
    const store = this.playerRecords.get(key) ?? new Map<string, Record<string, unknown>>();
    store.set(id, { ...data, playerId });
    this.playerRecords.set(key, store);
    this.emitRecords(key);
  }

  /** Wie im Original ergänzt die „Server-Seite“ den Zeitpunkt. */
  async saveGrowthReview(playerId: string, id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    await this.savePlayerRecord(playerId, 'growthReviews', id, { ...data, createdAt: { toDate: () => new Date() } });
  }

  saveMeasurementReviewError: unknown = null;

  async saveMeasurementReview(playerId: string, id: string, review: Readonly<Record<string, unknown>> | null): Promise<void> {
    this.calls.push(`saveMeasurementReview:${playerId}:${id}`);
    if (this.saveMeasurementReviewError) throw this.saveMeasurementReviewError;
    const key = `${playerId}/measurements`;
    const current = this.playerRecords.get(key)?.get(id);
    if (!current) throw new Error('not-found');
    const rest = { ...current };
    delete rest['review'];
    this.playerRecords.get(key)!.set(id, review ? { ...rest, review } : rest);
    this.emitRecords(key);
  }

  saveMeasurementFlagsError: unknown = null;

  async saveMeasurementFlags(playerId: string, updates: readonly MeasurementFlagUpdate[]): Promise<void> {
    if (updates.length === 0) return;
    this.calls.push(`saveMeasurementFlags:${playerId}:${updates.map((update) => update.id).join(',')}`);
    if (this.saveMeasurementFlagsError) throw this.saveMeasurementFlagsError;
    const key = `${playerId}/measurements`;
    const store = this.playerRecords.get(key);
    if (!updates.every((update) => store?.has(update.id))) throw new Error('not-found');
    for (const update of updates) {
      const rest: Record<string, unknown> = { ...store!.get(update.id), quality: update.quality };
      delete rest['flags'];
      if (update.flags.length) rest['flags'] = [...update.flags];
      if (update.dropReview) delete rest['review'];
      store!.set(update.id, rest);
    }
    this.emitRecords(key);
  }

  async deletePlayerRecord(playerId: string, name: string, id: string): Promise<void> {
    this.calls.push(`deletePlayerRecord:${playerId}:${name}:${id}`);
    if (this.deletePlayerRecordError) throw this.deletePlayerRecordError;
    const key = `${playerId}/${name}`;
    this.playerRecords.get(key)?.delete(id);
    this.emitRecords(key);
  }

  async deletePlayerRecords(playerId: string, name: string, ids: readonly string[]): Promise<void> {
    this.calls.push(`deletePlayerRecords:${playerId}:${name}:${ids.length}`);
    if (this.deletePlayerRecordError) throw this.deletePlayerRecordError;
    const key = `${playerId}/${name}`;
    for (const id of ids) this.playerRecords.get(key)?.delete(id);
    this.emitRecords(key);
  }

  async saveSelfReflection(playerId: string, planId: string, text: string, at: string): Promise<void> {
    this.calls.push(`saveSelfReflection:${playerId}:${planId}`);
    if (this.saveSelfReflectionError) throw this.saveSelfReflectionError;
    const key = `${playerId}/developmentPlans`;
    const store = this.playerRecords.get(key) ?? new Map<string, Record<string, unknown>>();
    store.set(planId, { ...store.get(planId), selfReflection: text, selfReflectionAt: at });
    this.playerRecords.set(key, store);
    this.emitRecords(key);
  }
}
