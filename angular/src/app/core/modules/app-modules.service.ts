import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { SessionService } from '../auth/session.service';
import { ModulePreferencesApi } from '../firebase/module-preferences.api';
import { CurrentTeam } from '../team/current-team.service';
import { MODULE_IDS, type ModuleId, hiddenModulesFromDoc } from './app-modules';

/** So lange warten Seiten höchstens auf die Auswahl, bevor sie mit allen Modulen erscheinen. */
export const MODULES_MAX_WAIT_MS = 3000;
/** Liegt die Auswahl schon im Gerätespeicher, bekommt der Server nur noch so lange Zeit für einen neueren Stand. */
export const MODULES_CACHE_WAIT_MS = 800;

interface Context {
  readonly key: string;
  readonly teamId: string;
  readonly uid: string;
}

interface Watch {
  readonly key: string;
  readonly settled: Promise<void>;
  readonly settle: () => void;
  unsubscribe: (() => void) | null;
}

interface State {
  readonly key: string | null;
  readonly load: 'idle' | 'loading' | 'ready' | 'error';
  /** Gespeicherter Stand. */
  readonly stored: ReadonlySet<ModuleId>;
  /** Gerade gewählter, noch nicht bestätigter Stand. */
  readonly draft: ReadonlySet<ModuleId> | null;
  readonly save: 'idle' | 'saving' | 'saved' | 'failed';
}

const IDLE: State = { key: null, load: 'idle', stored: new Set(), draft: null, save: 'idle' };

/**
 * Welche optionalen Module der angemeldete Trainer im geöffneten Team sehen will (SCRUM-479). Gespeichert je Trainer und
 * Team in der Cloud. Ohne Auswahl, für alle anderen Rollen und wenn die Auswahl nicht lesbar ist (offline, Regel noch
 * nicht veröffentlicht) sind immer alle Module sichtbar – nie ein Fehler außerhalb der Seite „Anpassung“.
 */
@Injectable({ providedIn: 'root' })
export class AppModulesService {
  private readonly api = inject(ModulePreferencesApi);
  private readonly session = inject(SessionService);
  private readonly team = inject(CurrentTeam);

  /** `clearCount` im Schlüssel: auch Abmelden und Wechsel hin und zurück beginnen neu (wie SCRUM-520). */
  private readonly context = computed<Context | null>(
    () => {
      const uid = this.session.uid();
      const teamId = this.team.id();
      if (this.session.role() !== 'trainer' || !uid) return null;
      return { key: `${this.session.clearCount}|${teamId}|${uid}`, teamId, uid };
    },
    { equal: (a, b) => a?.key === b?.key },
  );
  private readonly state = signal<State>(IDLE);
  /** Nur der Stand des aktuellen Kontos und Teams; ein alter Stand zählt sofort nicht mehr. */
  private readonly view = computed(() => {
    const state = this.state();
    return state.key !== null && state.key === this.context()?.key ? state : IDLE;
  });
  private watch: Watch | null = null;
  private saveCount = 0;

  readonly load = computed(() => this.view().load);
  readonly saveState = computed(() => this.view().save);
  readonly hidden = computed<ReadonlySet<ModuleId>>(() => this.view().draft ?? this.view().stored);

  constructor() {
    effect(() => {
      this.context();
      untracked(() => this.ensure());
    });
  }

  isVisible(id: ModuleId): boolean {
    return !this.hidden().has(id);
  }

  /** Für die Router-Guards: fertig, sobald die Auswahl feststeht (oder nach {@link MODULES_MAX_WAIT_MS}). */
  async whenReady(maxWaitMs = MODULES_MAX_WAIT_MS): Promise<void> {
    this.ensure();
    const watch = this.watch;
    if (!watch) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([watch.settled, new Promise<void>((resolve) => (timer = setTimeout(resolve, maxWaitMs)))]);
    clearTimeout(timer);
  }

  retry(): void {
    this.stop();
    this.ensure();
  }

  setVisible(id: ModuleId, visible: boolean): Promise<void> {
    const next = new Set(this.hidden());
    if (visible) next.delete(id);
    else next.add(id);
    return this.save(next);
  }

  /** Standard: alle Module sichtbar. */
  reset(): Promise<void> {
    return this.save(new Set());
  }

  private async save(hidden: ReadonlySet<ModuleId>): Promise<void> {
    // Konto und Team beim Aufruf festhalten; gespeichert wird nur dorthin (wie SCRUM-520/523).
    const context = this.context();
    if (!context || this.load() !== 'ready') return;
    const count = ++this.saveCount;
    const latest = () => count === this.saveCount && this.context()?.key === context.key;
    this.patch(context.key, { draft: hidden, save: 'saving' });
    try {
      await this.api.saveModules(context.teamId, context.uid, MODULE_IDS.filter((id) => hidden.has(id)));
      if (latest()) this.patch(context.key, { stored: hidden, draft: null, save: 'saved' });
    } catch (error) {
      console.error(error);
      if (latest()) this.patch(context.key, { draft: null, save: 'failed' });
    }
  }

  private ensure(): void {
    const context = this.context();
    if ((context?.key ?? null) === (this.watch?.key ?? null)) return;
    this.stop();
    if (!context) return;
    let settle!: () => void;
    const settled = new Promise<void>((resolve) => (settle = resolve));
    const watch: Watch = { key: context.key, settled, settle, unsubscribe: null };
    this.watch = watch;
    this.state.set({ ...IDLE, key: context.key, load: 'loading' });
    const fail = (error: unknown) => {
      if (this.watch !== watch) return;
      console.warn('Modulauswahl nicht lesbar, alle Module bleiben sichtbar', error);
      this.patch(watch.key, { load: 'error', stored: IDLE.stored, draft: null });
      settle();
    };
    this.api
      .watchModules(
        context.teamId,
        context.uid,
        (data, meta) => {
          if (this.watch !== watch) return;
          // Nur aus dem Gerätespeicher: „nichts da“ ist noch keine Antwort; ein vorhandener Stand gilt vorläufig.
          if (data || !meta.fromCache) this.patch(watch.key, { load: 'ready', stored: hiddenModulesFromDoc(data) });
          if (meta.fromCache) setTimeout(settle, MODULES_CACHE_WAIT_MS);
          else settle();
        },
        fail,
      )
      .then((unsubscribe) => {
        if (this.watch === watch) watch.unsubscribe = unsubscribe;
        else unsubscribe();
      }, fail);
  }

  private stop(): void {
    const watch = this.watch;
    this.watch = null;
    watch?.unsubscribe?.();
    watch?.settle();
    if (watch) this.state.set(IDLE);
  }

  private patch(key: string, change: Partial<State>): void {
    this.state.update((state) => (state.key === key ? { ...state, ...change } : state));
  }
}
