import { Injectable, effect, inject, signal } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import { SessionScope } from '../auth/session-scope.service';
import { SessionService } from '../auth/session.service';
import { type TeamEvent, docFromEvent } from '../events/event';
import { EventsService } from '../events/events.service';
import { EventsApi } from '../firebase/events.api';
import { PlanningApi } from '../firebase/planning.api';
import { todayIso } from '../shared/dates';
import { SyncService } from '../shell/sync.service';
import { type BreakCreate, type BreakImpact, breakChangeText, breakScope, breakSummary, planCreates, planRemovals, removalRanges } from './break-change';
import { type BreakDraft, type BreakErrors, type PlanningBreak, breakFromDraft, docFromBreak, validateBreakDraft } from './breaks';
import { PlanningService } from './planning.service';
import { eventFromSeries, skippedFromPlanningDoc } from './series-events';

/** Stand der Prüfung, was beim Speichern der Pause gelöscht wird (für die Vorschau im Formular). */
export interface BreakCheck {
  /** Für welche Änderung nachgesehen wurde. */
  readonly key: string;
  readonly state: 'loading' | 'ready' | 'error';
  readonly impact: BreakImpact | null;
}

const NO_REMOVALS = { removals: [], rated: new Set<string>() } as const;

/**
 * Pausen (SCRUM-148, SCRUM-474): anlegen, ändern, verlängern, kürzen und löschen. Danach werden die Trainings in Ordnung
 * gebracht (siehe `break-change.ts`). Das Planungsdokument, die Meldung (`run`) und das Anlegen in Blöcken stammen aus
 * {@link PlanningService}, das Löschen eines Trainings samt Bewertungen aus {@link EventsService}.
 */
@Injectable({ providedIn: 'root' })
export class BreaksService {
  private readonly planning = inject(PlanningService);
  private readonly session = inject(SessionService);
  private readonly sync = inject(SyncService);
  private readonly scope = inject(SessionScope);
  private readonly api = inject(PlanningApi);
  private readonly events = inject(EventsService);
  private readonly eventsApi = inject(EventsApi);

  /** Stand der Prüfung für die Vorschau im Pausen-Formular. */
  readonly breakCheck = signal<BreakCheck | null>(null);
  private checkRun = 0;

  constructor() {
    // Beim Abmelden bzw. Beenden der Planung: Vorschau-Stand verwerfen.
    effect(() => {
      if (this.planning.load() === 'idle') this.resetCheck();
    });
  }

  private get run() {
    return this.planning.run;
  }

  /** Verwirft den Vorschau-Stand (neu geöffnetes Formular, Abmelden). */
  resetCheck(): void {
    this.checkRun += 1;
    this.breakCheck.set(null);
  }

  /** Die Pausen nach einer Änderung: die geänderte Pause ersetzt oder entfernt, alle anderen unverändert. */
  private breaksAfter(before: PlanningBreak | null, after: PlanningBreak | null): readonly PlanningBreak[] {
    const id = (after ?? before)?.id;
    return [...this.planning.breaks().filter((entry) => entry.id !== id), ...(after ? [after] : [])];
  }

  /** Alter und neuer Stand der Pause zu einem Entwurf; null, solange der Entwurf ungültig ist. */
  private breakStates(draft: BreakDraft): { readonly before: PlanningBreak | null; readonly after: PlanningBreak } | null {
    if (Object.keys(validateBreakDraft(draft)).length > 0) return null;
    const before = draft.id === null ? null : (this.planning.breaks().find((entry) => entry.id === draft.id) ?? null);
    return { before, after: breakFromDraft(draft, draft.id ?? 'neu') };
  }

  private breakKey(before: PlanningBreak | null, after: PlanningBreak): string {
    const text = (ranges: readonly { readonly from: string; readonly to: string }[]) => ranges.map((range) => `${range.from}/${range.to}`).join('+');
    return `${after.id}|${text(breakScope(before, after))}|${text(removalRanges(before, after))}`;
  }

  /** Prüft für die Vorschau, sobald der Zeitraum gültig ist; ist er schon geprüft, wird nicht noch einmal gefragt. */
  async loadBreakCheck(draft: BreakDraft): Promise<void> {
    const states = this.breakStates(draft);
    if (!states) return;
    const key = this.breakKey(states.before, states.after);
    const current = this.breakCheck();
    if (current && current.key === key && current.state !== 'error') return;
    this.breakCheck.set({ key, state: 'loading', impact: null });
    await this.checkBreak(draft);
  }

  /**
   * Schaut frisch auf dem Server nach, welche Trainings beim Speichern gelöscht würden und welche davon schon Bewertungen,
   * Anwesenheit oder Notizen haben. Ändert nichts. Null = es konnte nicht geprüft werden (z. B. keine Verbindung) oder der
   * Entwurf ist ungültig; dann darf auch nicht gespeichert werden. Ebenso nach Abmelden oder Teamwechsel: Der Dialog des alten
   * Teams speicherte sonst seine Pause im neuen (SCRUM-523).
   */
  async checkBreak(draft: BreakDraft): Promise<BreakImpact | null> {
    const states = this.breakStates(draft);
    if (!states) return null;
    const { before, after } = states;
    const key = this.breakKey(before, after);
    const run = ++this.checkRun;
    const startedAt = this.scope.stamp();
    const current = () => this.scope.isCurrent(startedAt);
    let impact: BreakImpact | null = null;
    try {
      const loaded = await this.events.whenLoaded();
      if (!current()) return null;
      if (this.events.load() === 'ready') {
        const breaks = this.breaksAfter(before, after);
        const docs = await Promise.all(removalRanges(before, after).map((range) => this.eventsApi.readEventsBetween(range.from, range.to)));
        if (!current()) return null;
        const removals = planRemovals(docs.flat(), breaks);
        const rated = await this.eventsApi.findEventsWithRecords(removals.map((entry) => entry.id));
        impact = { key, removals, rated, create: this.creates(before, after, loaded) };
      }
    } catch (error) {
      console.error(error);
    }
    if (!current()) return null;
    if (run === this.checkRun) this.breakCheck.set({ key, state: impact ? 'ready' : 'error', impact });
    return impact;
  }

  private creates(before: PlanningBreak | null, after: PlanningBreak | null, events: readonly TeamEvent[]): BreakCreate[] {
    return planCreates(this.planning.series(), todayIso(), events, skippedFromPlanningDoc(this.planning.stored()), this.breaksAfter(before, after), breakScope(before, after));
  }

  /** Das geprüfte Ergebnis, das die Vorschau zu diesem Entwurf gerade zeigt; null, solange es keines gibt. */
  shownImpact(draft: BreakDraft): BreakImpact | null {
    const states = this.breakStates(draft);
    const check = this.breakCheck();
    return states && check?.key === this.breakKey(states.before, states.after) ? check.impact : null;
  }

  /** Vorschau für das Pausen-Formular, z. B. „In der Pause „Herbstferien“: 4 Trainings werden gelöscht (…).“ Null, solange ungültig. */
  previewBreak(draft: BreakDraft): string | null {
    const states = this.breakStates(draft);
    if (!states) return null;
    const check = this.breakCheck();
    if (check === null || check.key !== this.breakKey(states.before, states.after) || check.state === 'loading') return 'Es wird geprüft, welche Trainings betroffen und schon bewertet sind …';
    if (check.impact === null) return 'Es konnte nicht geprüft werden, welche Trainings betroffen sind. Bitte Verbindung prüfen und erneut speichern; bis dahin wird nichts geändert.';
    return breakChangeText(`In der Pause „${states.after.name}“`, check.impact);
  }

  /** Vorschau für die Rückfrage beim Löschen einer Pause. */
  deleteBreakPreview(id: string): string | null {
    const before = this.planning.breaks().find((entry) => entry.id === id);
    if (!before || this.events.load() !== 'ready') return null;
    return breakChangeText(`Pause „${before.name}“ wird gelöscht`, { ...NO_REMOVALS, create: this.creates(before, null, this.events.events()) });
  }

  /**
   * Speichert eine Pause (neu oder geändert) und löscht danach genau die Trainings aus `impact` samt Bewertungen. `impact`
   * ist das Ergebnis von {@link checkBreak} zu diesem Entwurf, das der Trainer gesehen und bei bewerteten Trainings
   * bestätigt hat. Gibt die Fehler der Prüfung zurück; leer = gespeichert.
   */
  saveBreak(draft: BreakDraft, impact: BreakImpact): BreakErrors {
    if (!this.planning.canWrite() || this.planning.load() !== 'ready') return { startDate: 'Die Planung ist noch nicht geladen. Bitte kurz warten und erneut speichern.' };
    if (this.run().state === 'running') return { startDate: 'Es läuft noch eine andere Änderung an den Terminen. Bitte kurz warten und erneut speichern.' };
    const errors = validateBreakDraft(draft);
    if (Object.keys(errors).length > 0) return errors;
    const { before, after: checked } = this.breakStates(draft)!;
    if (impact.key !== this.breakKey(before, checked)) return { startDate: 'Die Pause hat sich inzwischen geändert. Bitte erneut speichern.' };
    // Solange nicht alles gelöscht ist, steht das in der Pause: So lässt sich ein Abbruch später nachholen.
    const after: PlanningBreak = {
      ...checked,
      id: draft.id ?? `b${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`,
      cleanup: impact.removals.length > 0 ? removalRanges(before, checked) : [],
    };
    void this.applyBreak(after, impact);
    return {};
  }

  /** Löscht die Pause: erst entstehen die Serien-Trainings wieder, dann wird die Pause entfernt (bei Fehler bleibt sie bestehen). */
  deleteBreak(id: string): boolean {
    const before = this.planning.breaks().find((entry) => entry.id === id);
    if (!before || !this.planning.canWrite() || this.planning.load() !== 'ready' || this.run().state === 'running') return false;
    void this.removeBreak(before);
    return true;
  }

  private async applyBreak(after: PlanningBreak, impact: BreakImpact): Promise<void> {
    const startedAt = this.scope.stamp();
    this.run.set({ state: 'running', text: 'Termine werden aktualisiert …' });
    const saved = await this.planning.write(this.api.saveBreak(after.id, docFromBreak(after)), 'Die Pause konnte nicht gespeichert werden.');
    if (!this.scope.isCurrent(startedAt)) return;
    if (!saved) {
      this.run.set({ state: 'error', text: 'Die Pause wurde nicht gespeichert, deshalb wurden keine Termine geändert.' });
      return;
    }
    const failure = (await this.executeCreates(impact.create, 'Bitte die Pause erneut speichern, dann wird der Rest erledigt.', startedAt)) ?? (await this.executeRemovals(after, impact, startedAt));
    // Abgemeldet oder Team gewechselt: keine Meldung, der Rest bleibt in der Pause des alten Teams vorgemerkt (SCRUM-523).
    if (!this.scope.isCurrent(startedAt)) return;
    if (this.planning.load() === 'idle') return this.run.set({ state: 'idle', text: '' }); // Planung beendet: keine Meldung stehen lassen
    this.run.set(failure ? { state: 'error', text: failure } : { state: 'done', text: breakSummary(impact.removals.length, impact.create) });
  }

  /**
   * Löscht die Trainings einzeln, jedes mit allem, was daran hängt. Rückgabe: null = alles geschafft, sonst die Meldung. Nach
   * Abmelden oder Teamwechsel hört es still auf (null); der Aufrufer prüft das selbst.
   */
  private async executeRemovals(entry: PlanningBreak, impact: BreakImpact, startedAt: string): Promise<string | null> {
    const total = impact.removals.length;
    if (total === 0) return null;
    const current = () => this.scope.isCurrent(startedAt);
    let done = 0;
    try {
      for (const removal of impact.removals) {
        if (!current()) return null;
        // Planung nicht mehr geladen: nicht weiterlöschen, der Rest bleibt in der Pause vorgemerkt.
        if (this.planning.load() !== 'ready') throw new Error('Das Löschen wurde unterbrochen.');
        this.run.set({ state: 'running', text: `Trainings werden gelöscht: ${done + 1} von ${total} …` });
        await this.events.deleteCompletely(removal.id, removal.rememberSkipped, current);
        done += 1;
      }
    } catch (error) {
      console.error(error);
      if (!current()) return null;
      if (this.planning.load() === 'idle') return 'Das Löschen wurde unterbrochen.';
      const reason = authErrorMessage(errorCode(error), this.session.role());
      this.sync.fail(`Nicht alle Trainings in der Pause konnten gelöscht werden. ${reason}`);
      return `Die Pause ist gespeichert, aber es wurden nur ${done} von ${total} Trainings gelöscht. Bitte die Pause „${entry.name}“ noch einmal bearbeiten und speichern, dann wird der Rest gelöscht. ${reason}`;
    }
    if (!current()) return null; // „alles gelöscht“ nie in ein anderes Team schreiben
    if (await this.planning.write(this.api.saveBreak(entry.id, docFromBreak({ ...entry, cleanup: [] })), 'Der Abschluss der Pause konnte nicht gespeichert werden.')) return null;
    return `Die Pause ist gespeichert und alle ${total} Trainings sind gelöscht, aber der Abschluss konnte nicht gespeichert werden. Bitte die Pause „${entry.name}“ noch einmal bearbeiten und speichern.`;
  }

  private async removeBreak(before: PlanningBreak): Promise<void> {
    const startedAt = this.scope.stamp();
    this.run.set({ state: 'running', text: 'Pause wird gelöscht …' });
    const events = await this.events.whenLoaded();
    if (!this.scope.isCurrent(startedAt)) return;
    if (this.events.load() !== 'ready') {
      this.run.set({ state: 'error', text: 'Die Pause wurde nicht gelöscht, denn die vorhandenen Events konnten nicht geladen werden. Es wurden keine Termine geändert. Bitte später erneut löschen.' });
      return;
    }
    const create = this.creates(before, null, events);
    const failure = await this.executeCreates(create, 'Die Pause besteht noch; bitte erneut löschen, dann wird der Rest erledigt.', startedAt);
    if (!this.scope.isCurrent(startedAt)) return;
    if (failure) {
      this.run.set({ state: 'error', text: failure });
      return;
    }
    const deleted = await this.planning.write(this.api.deleteBreak(before.id), 'Die Pause konnte nicht gelöscht werden.');
    if (!this.scope.isCurrent(startedAt)) return;
    if (!deleted) {
      this.run.set({ state: 'error', text: 'Die Serien-Trainings wurden wieder angelegt, aber die Pause konnte nicht gelöscht werden. Bitte erneut löschen.' });
      return;
    }
    this.run.set({ state: 'done', text: `Die Pause „${before.name}“ wurde gelöscht. ${breakSummary(0, create)}` });
  }

  private async executeCreates(create: readonly BreakCreate[], retryHint: string, startedAt: string): Promise<string | null> {
    if (create.length === 0) return null;
    const creates = create.flatMap((entry) =>
      entry.dates.map((date) => {
        const event = eventFromSeries(entry.series, date);
        return { id: event.id, data: docFromEvent(event) };
      }),
    );
    return this.planning.writeChunks(creates, [], [], retryHint, startedAt);
  }
}
