import type { EventState, EventsApi } from '../firebase/events.api';
import type { RawDoc, SnapshotMeta } from '../firebase/types';

/** Ersatz für {@link EventsApi} in Tests (gleiches Muster wie bei den Spielern). */
export class FakeEventsApi implements Pick<EventsApi, keyof EventsApi> {
  constructor(readonly calls: string[] = []) {}

  events = new Map<string, Record<string, unknown>>();
  eventsMeta: SnapshotMeta = { fromCache: false, hasPendingWrites: false };
  watchEventsError: unknown = null;
  saveEventError: unknown = null;
  deleteEventError: unknown = null;
  keepEventError: unknown = null;
  findRecordsError: unknown = null;
  readBetweenError: unknown = null;
  /** 1-basiert: der n-te Aufruf von deleteEvent schlägt fehl. */
  failDeleteNumber: number | null = null;
  private deleteCalls = 0;
  /** 1-basiert: der n-te Aufruf von deleteUnratedEvents schlägt fehl. */
  failDeleteBatchNumber: number | null = null;
  private deleteBatchCalls = 0;
  /** Ob ein Event Bewertungen/Notizen hat; FakeFirebase verdrahtet das mit der Bewertungs-Attrappe. */
  hasRecords: (id: string) => boolean = () => false;
  /** 1-basiert: der n-te Aufruf von saveEventsBatch schlägt fehl. */
  failBatchNumber: number | null = null;
  private batchCalls = 0;
  eventWatchers = 0;
  /** `fromDate` des letzten Abos (null = alle Events). */
  lastFromDate: string | null | undefined = undefined;
  /** Nur wenn gesetzt, filtert die Attrappe wie die echte Abfrage `date >= fromDate` (sonst bleiben Tests mit festen Daten zeitunabhängig). */
  filterByDate = false;
  private eventsListener: ((docs: RawDoc[], meta: SnapshotMeta) => void) | null = null;
  private eventsErrorListener: ((error: unknown) => void) | null = null;

  async watchEvents(
    onData: (docs: RawDoc[], meta: SnapshotMeta) => void,
    onError: (error: unknown) => void,
    fromDate: string | null = null,
  ): Promise<() => void> {
    this.calls.push(fromDate ? `watchEvents:from:${fromDate}` : 'watchEvents');
    this.lastFromDate = fromDate;
    if (this.watchEventsError) throw this.watchEventsError;
    this.eventWatchers += 1;
    this.eventsListener = onData;
    this.eventsErrorListener = onError;
    this.emitEvents();
    return () => {
      this.eventWatchers -= 1;
      this.eventsListener = null;
      this.eventsErrorListener = null;
    };
  }

  emitEvents(meta: SnapshotMeta = this.eventsMeta): void {
    this.eventsMeta = meta;
    const from = this.filterByDate ? this.lastFromDate : null;
    this.eventsListener?.(
      [...this.events].filter(([, data]) => !from || String(data['date'] ?? '') >= from).map(([id, data]) => ({ id, data })),
      meta,
    );
  }

  failEvents(error: unknown): void {
    this.eventsErrorListener?.(error);
  }

  async saveEvent(id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    this.calls.push(`saveEvent:${id}`);
    if (this.saveEventError) throw this.saveEventError;
    this.events.set(id, { ...this.events.get(id), ...data });
    this.emitEvents();
  }

  async saveEventsBatch(entries: readonly { readonly id: string; readonly data: Readonly<Record<string, unknown>> }[]): Promise<void> {
    this.batchCalls += 1;
    this.calls.push(`saveEventsBatch:${entries.length}`);
    if (this.failBatchNumber === this.batchCalls) throw { code: 'unavailable' };
    for (const entry of entries) this.events.set(entry.id, { ...this.events.get(entry.id), ...entry.data });
    this.emitEvents();
  }

  async findEventsWithRecords(ids: readonly string[]): Promise<ReadonlySet<string>> {
    this.calls.push(`findEventsWithRecords:${ids.length}`);
    if (this.findRecordsError) throw this.findRecordsError;
    return new Set(ids.filter((id) => this.hasRecords(id)));
  }

  async readEventsBetween(from: string, to: string): Promise<RawDoc[]> {
    this.calls.push(`readEventsBetween:${from}:${to}`);
    if (this.readBetweenError) throw this.readBetweenError;
    return [...this.events].filter(([, data]) => String(data['date'] ?? '') >= from && String(data['date'] ?? '') <= to).map(([id, data]) => ({ id, data }));
  }

  /** Events, die erst nach der Prüfung bewertet wurden (ein zweiter Trainer war schneller, SCRUM-513). */
  ratedMeanwhile = new Set<string>();

  async deleteUnratedEvents(ids: readonly string[]): Promise<readonly string[]> {
    this.deleteBatchCalls += 1;
    this.calls.push(`deleteUnratedEvents:${ids.length}`);
    if (this.failDeleteBatchNumber === this.deleteBatchCalls) throw { code: 'unavailable' };
    for (const id of ids) if (!this.ratedMeanwhile.has(id)) this.events.delete(id);
    this.emitEvents();
    return ids.filter((id) => this.ratedMeanwhile.has(id));
  }

  /** Wie Firestore `updateDoc`: Ein inzwischen gelöschtes Event entsteht nicht neu. */
  async updateEvent(id: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    if (!this.events.has(id)) {
      this.calls.push(`saveEvent:${id}`);
      throw { code: 'not-found' };
    }
    await this.saveEvent(id, data);
  }

  async readEventState(id: string): Promise<EventState> {
    this.calls.push(`readEventState:${id}`);
    const event = this.events.get(id);
    return !event ? 'missing' : (event['deleting'] ?? null) === null ? 'active' : 'deleting';
  }

  async keepEvent(id: string): Promise<void> {
    this.calls.push(`keepEvent:${id}`);
    if (this.keepEventError) throw this.keepEventError;
    this.events.set(id, { ...this.events.get(id), deleting: null });
    this.emitEvents();
  }

  async deleteEvent(id: string): Promise<void> {
    this.calls.push(`deleteEvent:${id}`);
    this.deleteCalls += 1;
    if (this.deleteEventError) throw this.deleteEventError;
    if (this.failDeleteNumber === this.deleteCalls) throw { code: 'unavailable' };
    this.events.delete(id);
    this.emitEvents();
  }
}
