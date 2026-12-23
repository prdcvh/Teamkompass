import type { ModulePreferencesApi } from '../firebase/module-preferences.api';
import type { SnapshotMeta } from '../firebase/types';

type Listener = (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => void;

/** Ersatz für {@link ModulePreferencesApi} in Tests: ein Dokument je Team und Konto (Schlüssel „team/uid“). */
export class FakeModulePreferencesApi implements Pick<ModulePreferencesApi, keyof ModulePreferencesApi> {
  readonly calls: string[] = [];
  readonly docs = new Map<string, Record<string, unknown>>();
  readonly listeners = new Map<string, Listener>();
  watchError: unknown = null;
  saveError: unknown = null;
  /** Solange gesetzt, warten Antworten bzw. Speichern darauf (langsame Verbindung). */
  watchGate: Promise<void> | null = null;
  saveGate: Promise<void> | null = null;

  async watchModules(teamId: string, uid: string, onData: Listener, onError: (error: unknown) => void): Promise<() => void> {
    const key = `${teamId}/${uid}`;
    this.calls.push(`watch:${key}`);
    let stopped = false;
    this.listeners.set(key, onData);
    const answer = () => {
      if (stopped) return;
      if (this.watchError) onError(this.watchError);
      else onData(this.docs.get(key) ?? null, { fromCache: false, hasPendingWrites: false });
    };
    if (this.watchGate) void this.watchGate.then(answer);
    else answer();
    return () => {
      stopped = true;
      if (this.listeners.get(key) === onData) this.listeners.delete(key);
    };
  }

  async saveModules(teamId: string, uid: string, hidden: readonly string[]): Promise<void> {
    const key = `${teamId}/${uid}`;
    this.calls.push(`save:${key}:${hidden.join(',')}`);
    const error = this.saveError;
    if (this.saveGate) await this.saveGate;
    if (error) throw error;
    this.docs.set(key, { hidden: [...hidden] });
    this.listeners.get(key)?.(this.docs.get(key)!, { fromCache: false, hasPendingWrites: false });
  }
}
