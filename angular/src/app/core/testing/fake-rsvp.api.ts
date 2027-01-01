import type { ResponseRead, RsvpApi } from '../firebase/rsvp.api';
import type { RawDoc, SnapshotMeta } from '../firebase/types';

type Listener = (docs: RawDoc[]) => void;
type OwnListener = (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void;
type Doc = Record<string, unknown>;

/** Ein Speichern, das noch auf den Server wartet. */
interface ParkedWrite {
  readonly eventId: string;
  readonly playerId: string;
  readonly data: Doc;
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
}

/** Ersatz für {@link RsvpApi} in Tests: Zu-/Absagen je Event und Spieler; Abos bekommen jede Änderung sofort. */
export class FakeRsvpApi implements Pick<RsvpApi, keyof RsvpApi> {
  constructor(readonly calls: string[] = []) {}

  responses = new Map<string, Map<string, Record<string, unknown>>>();
  saveError: unknown = null;
  /** Ohne Internet: Gespeichertes kommt unbestätigt aus dem Zwischenspeicher, Unbekanntes wirft `unavailable`. */
  offline = false;
  /** Fehler, mit dem der „Server“ eine Änderung ablehnt (null = angenommen). */
  rejectWrite: ((eventId: string, data: Doc) => unknown) | null = null;
  private parked: ParkedWrite[] = [];
  /** Stand auf dem „Server“, solange Änderungen warten. */
  private confirmed = new Map<string, Doc | null>();
  readError: { eventId: string; error: unknown } | null = null;
  watchers = 0;
  private listeners = new Map<string, Set<Listener>>();
  private ownListeners = new Map<string, Set<OwnListener>>();

  async watchResponses(eventId: string, onData: Listener): Promise<() => void> {
    this.calls.push(`watchResponses:${eventId}`);
    return this.add(this.listeners, eventId, onData, () => onData(this.docs(eventId)));
  }

  async watchOwnResponse(eventId: string, playerId: string, onData: OwnListener): Promise<() => void> {
    this.calls.push(`watchOwnResponse:${eventId}:${playerId}`);
    return this.add(this.ownListeners, `${eventId}/${playerId}`, onData, () => onData(this.responses.get(eventId)?.get(playerId) ?? null, this.meta(eventId, playerId)));
  }

  async saveResponse(
    eventId: string,
    playerId: string,
    data: { readonly playerId: string; readonly status: string; readonly reason: string; readonly by: string },
  ): Promise<void> {
    this.calls.push(`saveResponse:${eventId}:${playerId}:${data.status}`);
    if (this.saveError) throw this.saveError;
    const doc: Doc = { ...data, updatedAt: 'server-time' };
    if (!this.offline) {
      const error = this.rejectWrite?.(eventId, doc);
      if (error) throw error;
      return this.set(eventId, playerId, doc);
    }
    const key = `${eventId}/${playerId}`;
    if (!this.confirmed.has(key)) this.confirmed.set(key, this.responses.get(eventId)?.get(playerId) ?? null);
    const sent = new Promise<void>((resolve, reject) => this.parked.push({ eventId, playerId, data: doc, resolve, reject }));
    this.set(eventId, playerId, doc);
    return sent;
  }

  /**
   * Funkloch nachstellen, wie Firestore ohne Netz (SCRUM-575): Gespeichertes ist sofort zu sehen (`hasPendingWrites`), das
   * Versprechen bleibt aber offen, bis {@link goOnline} die Änderungen der Reihe nach „überträgt“.
   */
  goOffline(): void {
    this.offline = true;
  }

  /** Netz ist wieder da. Lehnt {@link rejectWrite} eine Änderung ab, zeigt das Abo wieder den gespeicherten Stand. */
  goOnline(): void {
    this.offline = false;
    for (let write = this.parked.shift(); write; write = this.parked.shift()) {
      const { eventId, playerId, data } = write;
      const key = `${eventId}/${playerId}`;
      const error = this.rejectWrite?.(eventId, data);
      if (!error) this.confirmed.set(key, data);
      // Eine spätere, noch wartende Änderung liegt weiter darüber.
      const newer = this.parked.filter((other) => other.eventId === eventId && other.playerId === playerId).at(-1);
      this.set(eventId, playerId, newer?.data ?? this.confirmed.get(key) ?? null);
      if (!newer) this.confirmed.delete(key);
      if (error) write.reject(error);
      else write.resolve();
    }
  }

  private meta(eventId: string, playerId: string): SnapshotMeta {
    return { fromCache: this.offline, hasPendingWrites: this.parked.some((write) => write.eventId === eventId && write.playerId === playerId) };
  }

  async readResponse(eventId: string, playerId: string): Promise<ResponseRead> {
    this.calls.push(`readResponse:${eventId}:${playerId}`);
    if (this.readError?.eventId === eventId) throw this.readError.error;
    const data = this.responses.get(eventId)?.get(playerId) ?? null;
    if (this.offline && !data) throw { code: 'unavailable' };
    return { data, confirmed: !this.offline };
  }

  async clearReason(eventId: string, playerId: string): Promise<void> {
    this.calls.push(`clearReason:${eventId}:${playerId}`);
    if (this.saveError) throw this.saveError;
    const current = this.responses.get(eventId)?.get(playerId);
    if (!current) throw new Error('not-found');
    this.set(eventId, playerId, { ...current, reason: '' });
  }

  /** Test-Hilfe: setzt (oder löscht mit null) eine Rückmeldung und benachrichtigt die Abos – wie ein anderes Gerät. */
  set(eventId: string, playerId: string, data: Record<string, unknown> | null): void {
    const store = this.responses.get(eventId) ?? new Map<string, Record<string, unknown>>();
    if (data) store.set(playerId, data);
    else store.delete(playerId);
    this.responses.set(eventId, store);
    this.listeners.get(eventId)?.forEach((listener) => listener(this.docs(eventId)));
    this.ownListeners.get(`${eventId}/${playerId}`)?.forEach((listener) => listener(data, this.meta(eventId, playerId)));
  }

  private docs(eventId: string): RawDoc[] {
    return [...(this.responses.get(eventId) ?? new Map<string, Record<string, unknown>>())].map(([id, data]) => ({ id, data }));
  }

  private add<T>(map: Map<string, Set<T>>, key: string, listener: T, first: () => void): () => void {
    const set = map.get(key) ?? new Set<T>();
    set.add(listener);
    map.set(key, set);
    this.watchers += 1;
    first();
    return () => {
      set.delete(listener);
      this.watchers -= 1;
    };
  }
}
