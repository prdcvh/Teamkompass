import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import { SessionService } from '../auth/session.service';
import { KnowledgeApi } from '../firebase/knowledge.api';
import type { RawDoc } from '../firebase/types';
import { todayIso } from '../shared/dates';
import { SyncService } from '../shell/sync.service';
import { CurrentTeam } from '../team/current-team.service';
import {
  type KnowledgeDraft,
  type KnowledgeEntry,
  type KnowledgeErrors,
  type SharedAudience,
  categoriesOf,
  docFromEntry,
  entriesFromDoc,
  entriesFromSharedDocs,
  entryFromDraft,
  mergeEntries,
  releaseDate,
  sharedDocFromEntry,
  validateKnowledgeDraft,
} from './knowledge';

/** `denied`: die Regeln lehnen die freigegebenen Einträge ab – z. B. weil die neuen Regeln (SCRUM-366) noch fehlen. */
export type SharedLoad = 'idle' | 'loading' | 'ready' | 'denied' | 'error';

export const RELEASE_UNAVAILABLE = 'Freigeben geht gerade nicht. Bitte später noch einmal versuchen.';

/**
 * Wissen (SCRUM-106): Einträge lesen, anlegen, ändern und löschen. Seit SCRUM-366 kann der Trainer einen Eintrag freigeben:
 * - Trainer: die eigenen Einträge (Dokument `meta/settings`) und die freigegebenen (`sharedKnowledge`); nur er schreibt.
 * - Spieler: nur die für „Spieler und Eltern“ freigegebenen; Eltern-Zugänge auch „Nur Eltern“ (mehr erlauben die Regeln nicht).
 * - Medizin und Scout: nichts.
 * Beim Abmelden, Rollen- und Teamwechsel werden Abos und Daten verworfen.
 */
@Injectable({ providedIn: 'root' })
export class KnowledgeService {
  private readonly api = inject(KnowledgeApi);
  private readonly session = inject(SessionService);
  private readonly sync = inject(SyncService);
  private readonly team = inject(CurrentTeam);

  private readonly stored = signal<Readonly<Record<string, unknown>> | null>(null);
  private readonly ownLoad = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  private readonly sharedDocs = signal<readonly RawDoc[]>([]);
  readonly sharedLoad = signal<SharedLoad>('idle');

  readonly canWrite = computed(() => this.session.role() === 'trainer');
  readonly canRelease = computed(() => this.canWrite() && this.sharedLoad() === 'ready');
  readonly load = computed<'idle' | 'loading' | 'ready' | 'error'>(() => {
    const shared = this.sharedLoad();
    // Spieler und Eltern: Ohne Zugriff (noch keine Regeln) gibt es für sie einfach nichts Freigegebenes.
    if (!this.canWrite()) return shared === 'denied' ? 'ready' : shared;
    const own = this.ownLoad();
    if (own !== 'ready') return own;
    return shared === 'idle' || shared === 'loading' ? 'loading' : 'ready';
  });
  readonly entries = computed<readonly KnowledgeEntry[]>(() => mergeEntries(entriesFromDoc(this.stored()), entriesFromSharedDocs(this.sharedDocs())));
  readonly categories = computed(() => categoriesOf(this.entries()));

  /** Wessen Daten gerade geladen sind (Team und Rolle). */
  private readonly scope = computed(() => `${this.team.id()}:${this.session.role()}`);
  private loadedScope: string | null = null;
  private unsubscribeOwn: (() => void) | null = null;
  private unsubscribeShared: (() => void) | null = null;
  private generation = 0;

  constructor() {
    effect(() => {
      const scope = this.scope();
      untracked(() => {
        if (this.loadedScope !== null && this.loadedScope !== scope) this.stop();
      });
    });
  }

  /** Lädt passend zur Rolle; nach einem Fehler holt ein erneuter Aufruf das Fehlende nach. */
  start(): void {
    const role = this.session.role();
    const audiences: readonly SharedAudience[] | null | undefined =
      role === 'trainer' ? null : role === 'player' ? ['members'] : role === 'parent' ? ['members', 'parents'] : undefined;
    if (audiences === undefined) return;
    if (this.loadedScope !== this.scope()) this.stop();
    this.loadedScope = this.scope();
    if (audiences === null && !this.unsubscribeOwn && this.ownLoad() !== 'loading') this.startOwn();
    if (!this.unsubscribeShared && this.sharedLoad() !== 'loading') this.startShared(audiences);
  }

  /** Nach einem Ladefehler erneut versuchen. */
  retry(): void {
    this.stop();
    this.start();
  }

  stop(): void {
    this.generation += 1;
    this.loadedScope = null;
    this.unsubscribeOwn?.();
    this.unsubscribeOwn = null;
    this.unsubscribeShared?.();
    this.unsubscribeShared = null;
    this.stored.set(null);
    this.sharedDocs.set([]);
    this.ownLoad.set('idle');
    this.sharedLoad.set('idle');
  }

  /** Prüft und speichert einen Eintrag (neu oder geändert). Gibt die Fehler der Prüfung zurück; leer = gespeichert. */
  saveEntry(draft: KnowledgeDraft, today: string = todayIso()): KnowledgeErrors {
    if (!this.canWrite() || this.load() !== 'ready') return { title: 'Das Wissen ist noch nicht geladen. Bitte kurz warten und erneut speichern.' };
    const errors = validateKnowledgeDraft(draft);
    if (Object.keys(errors).length > 0) return errors;
    const current = this.entries().find((entry) => entry.id === draft.id) ?? null;
    const released = current !== null && current.audience !== 'trainer';
    if ((released || draft.audience !== 'trainer') && !this.canRelease()) return { audience: RELEASE_UNAVAILABLE };
    const id = draft.id ?? `k${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
    const entry = entryFromDraft(draft, id, releaseDate(current, draft.audience, today));
    // Nie freigegebene Einträge werden wie bisher gespeichert – auch dann, wenn die neuen Regeln noch fehlen.
    const write =
      entry.audience !== 'trainer'
        ? this.api.release(id, sharedDocFromEntry(entry))
        : released
          ? this.api.withdraw(id, docFromEntry(entry))
          : this.api.saveEntry(id, docFromEntry(entry));
    this.run(write, 'Der Eintrag konnte nicht gespeichert werden.');
    return {};
  }

  /** Löscht einen Eintrag. Rückgabe: false, wenn nicht erlaubt oder nicht vorhanden. */
  deleteEntry(id: string): boolean {
    const current = this.entries().find((entry) => entry.id === id);
    if (!this.canWrite() || this.load() !== 'ready' || !current) return false;
    const released = current.audience !== 'trainer';
    if (released && !this.canRelease()) {
      this.sync.fail(`Der Eintrag konnte nicht gelöscht werden. ${RELEASE_UNAVAILABLE}`);
      return false;
    }
    this.run(released ? this.api.deleteShared(id) : this.api.deleteEntry(id), 'Der Eintrag konnte nicht gelöscht werden.');
    return true;
  }

  private startOwn(): void {
    const generation = this.generation;
    this.ownLoad.set('loading');
    const fail = (error: unknown) => {
      if (generation !== this.generation) return;
      console.error(error);
      this.unsubscribeOwn?.();
      this.unsubscribeOwn = null;
      this.ownLoad.set('error');
    };
    this.api
      .watchKnowledge((data, meta) => {
        if (generation !== this.generation) return;
        this.stored.set(data);
        this.ownLoad.set('ready');
        this.sync.applySnapshot(meta);
      }, fail)
      .then((unsubscribe) => {
        if (generation !== this.generation || this.ownLoad() === 'error') unsubscribe();
        else this.unsubscribeOwn = unsubscribe;
      })
      .catch(fail);
  }

  private startShared(audiences: readonly SharedAudience[] | null): void {
    const generation = this.generation;
    this.sharedLoad.set('loading');
    const fail = (error: unknown) => {
      if (generation !== this.generation) return;
      console.error(error);
      this.unsubscribeShared?.();
      this.unsubscribeShared = null;
      // Spieler und Eltern sehen nach einem Fehler nichts mehr. Dem Trainer bleiben die Einträge stehen, damit ein
      // freigegebener nicht als „nur Trainer“ ein zweites Mal gespeichert wird.
      if (audiences !== null) this.sharedDocs.set([]);
      this.sharedLoad.set(errorCode(error) === 'permission-denied' ? 'denied' : 'error');
    };
    this.api
      .watchShared(
        audiences,
        (docs, meta) => {
          if (generation !== this.generation) return;
          this.sharedDocs.set(docs);
          this.sharedLoad.set('ready');
          this.sync.applySnapshot(meta);
        },
        fail,
      )
      .then((unsubscribe) => {
        if (generation !== this.generation || this.sharedLoad() === 'denied' || this.sharedLoad() === 'error') unsubscribe();
        else this.unsubscribeShared = unsubscribe;
      })
      .catch(fail);
  }

  private run(write: Promise<void>, failure: string): void {
    if (!this.sync.isFailed()) this.sync.state.set('syncing');
    void write.then(
      () => this.sync.clearError(),
      (error) => {
        console.error(error);
        this.sync.fail(`${failure} ${authErrorMessage(errorCode(error), this.session.role())}`);
      },
    );
  }
}
