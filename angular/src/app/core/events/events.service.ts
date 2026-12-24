import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import { type WarmupProgram } from './warmup';
import { type EventDraft, type EventErrors, type TeamEvent, docFromEvent, eventFromDoc, eventFromDraft, validateDraft } from './event';
import { EventWriteErrors } from './event-write-errors';
import { AbsenceSyncService } from '../records/absence-sync.service';
import { EventsApi } from '../firebase/events.api';
import { LineupApi } from '../firebase/lineup.api';
import { PlanningApi } from '../firebase/planning.api';
import { parseSeriesEventId } from '../planning/series-events';
import { SessionScope } from '../auth/session-scope.service';
import { SessionService } from '../auth/session.service';
import { seasonStartIso } from '../shared/season';
import { SquadService } from '../player/squad.service';
import { SyncService } from '../shell/sync.service';
import { CurrentTeam } from '../team/current-team.service';
import { MAX_IMPORT_ROWS } from './schedule-import';

export type EventsLoad = 'idle' | 'loading' | 'ready' | 'error';

/** season: nur Events ab Beginn der laufenden Saison (Standard, spart Lesezugriffe); all: alle Saisons. */
export type EventsScope = 'season' | 'all';

/**
 * Events des Teams: hält die Events im Speicher, folgt der Datenbank in Echtzeit und schreibt
 * Änderungen. Schreiben darf nur der Trainer (die Regeln erzwingen es zusätzlich serverseitig).
 * Beim Abmelden werden Abo und Daten sofort verworfen. Den Sync-Status teilt sich der Dienst mit
 * dem Kader; er setzt ihn nicht zurück, weil das den Kader-Zustand überschreiben würde.
 * Standardmäßig werden nur Events ab Saisonbeginn (1. Juli) geladen, weil Firestore jeden gelesenen Datensatz zählt
 * (SCRUM-199); ältere Saisons und alles für Export/Sicherung holt {@link showAllSeasons}.
 */
@Injectable({ providedIn: 'root' })
export class EventsService {
  private readonly eventsApi = inject(EventsApi);
  private readonly planningApi = inject(PlanningApi);
  private readonly lineupApi = inject(LineupApi);
  private readonly session = inject(SessionService);
  private readonly sync = inject(SyncService);
  private readonly sessionScope = inject(SessionScope);
  private readonly team = inject(CurrentTeam);
  private readonly absences = inject(AbsenceSyncService);
  private readonly squad = inject(SquadService);
  private readonly writeErrors = inject(EventWriteErrors);

  readonly events = signal<readonly TeamEvent[]>([]);
  readonly load = signal<EventsLoad>('idle');
  readonly error = signal('');
  /** false = die Liste stammt (noch) nur aus dem Zwischenspeicher: Es können Termine fehlen (SCRUM-525). */
  readonly confirmed = signal(false);
  readonly canWrite = computed(() => this.session.role() === 'trainer');
  readonly canEdit = computed(() => this.canWrite() && this.load() === 'ready');

  readonly scope = signal<EventsScope>('season');
  /** Erster Tag der laufenden Saison, festgehalten beim (Neu-)Start des Abos. */
  readonly seasonStart = signal(seasonStartIso());

  private unsubscribe: (() => void) | null = null;
  private waiters: (() => void)[] = [];
  /** Erhöht bei jedem start/stop, damit ein spät eintreffendes Abo eines alten Laufs verworfen wird. */
  private generation = 0;

  constructor() {
    // Ohne Anmeldung dürfen keine Teamdaten im Speicher bleiben.
    effect(() => {
      if (this.session.role() === null) {
        this.scope.set('season');
        this.stop();
      }
    });
  }

  /** Startet das Echtzeit-Abo (mehrfacher Aufruf ist harmlos). */
  start(): void {
    // Auch „ready“ ohne Abmeldefunktion zählt als laufend: die ersten Daten können vor dem Abo-Handle ankommen (SCRUM-205).
    if (this.unsubscribe || this.load() === 'loading' || this.load() === 'ready') return;
    const generation = ++this.generation;
    this.load.set('loading');
    this.error.set('');
    this.seasonStart.set(seasonStartIso());
    this.eventsApi
      .watchEvents(
        (docs, meta) => {
          if (generation !== this.generation) return;
          this.events.set(docs.map((entry) => eventFromDoc(entry.id, entry.data)));
          this.load.set('ready');
          this.confirmed.set(!meta.fromCache);
          this.flushWaiters();
          this.sync.applySnapshot(meta);
        },
        (error) => {
          if (generation !== this.generation) return;
          this.failLoad(error);
        },
        this.scope() === 'all' ? null : this.seasonStart(),
      )
      .then((unsubscribe) => {
        // Wurde inzwischen gestoppt oder ist das Abo schon fehlgeschlagen, wird es sofort wieder beendet.
        if (generation !== this.generation || this.load() === 'error') unsubscribe();
        else this.unsubscribe = unsubscribe;
      })
      .catch((error) => {
        if (generation === this.generation) this.failLoad(error);
      });
  }

  /** Lädt zusätzlich alle älteren Saisons (Saison-Auswahl, Export/Sicherung). Die Liste bleibt dabei stehen. */
  showAllSeasons(): void {
    this.switchScope('all');
  }

  /** Zurück zur laufenden Saison (spart Lesezugriffe, wenn die älteren nicht mehr gebraucht werden). */
  showCurrentSeason(): void {
    this.switchScope('season');
  }

  private switchScope(scope: EventsScope): void {
    if (this.scope() === scope) return;
    this.scope.set(scope);
    if (!this.unsubscribe && this.load() !== 'loading') return; // läuft noch nicht: gilt beim nächsten Start
    this.generation += 1;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.load.set('idle');
    this.confirmed.set(false);
    this.start();
  }

  stop(): void {
    this.generation += 1;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.events.set([]);
    this.confirmed.set(false);
    this.load.set('idle');
    this.error.set('');
    this.flushWaiters();
  }

  /** Startet das Abo (falls nötig) und liefert die Events, sobald sie geladen sind; bei Fehler oder Abbruch leer. */
  async whenLoaded(): Promise<readonly TeamEvent[]> {
    this.start();
    if (this.load() === 'loading') await new Promise<void>((resolve) => this.waiters.push(resolve));
    return this.load() === 'ready' ? this.events() : [];
  }

  private flushWaiters(): void {
    const waiting = this.waiters;
    this.waiters = [];
    waiting.forEach((resolve) => resolve());
  }

  /**
   * Prüft die Eingaben und löst das Speichern aus. Bei Fehlern in den Eingaben kommen sie zurück
   * und es wird nichts geschrieben. Die Änderung ist durch das Abo sofort sichtbar (auch offline);
   * das Ergebnis der Cloud zeigt der Sync-Status.
   */
  save(draft: EventDraft): EventErrors {
    if (!this.canWrite()) return { title: 'Nur Trainer dürfen Events ändern.' };
    if (this.load() !== 'ready') return { title: 'Die Events sind noch nicht geladen. Bitte kurz warten und erneut versuchen.' };
    const errors = validateDraft(draft);
    if (Object.keys(errors).length > 0) return errors;
    const id = draft.id ?? `e${crypto.randomUUID()}`;
    const previous = this.events().find((entry) => entry.id === id);
    if (previous?.deleting) return { title: 'Der Termin wird gerade gelöscht und lässt sich nicht mehr ändern.' };
    // Das Aufwärmprogramm (SCRUM-178) steckt nicht im Formular und bleibt beim Bearbeiten unverändert.
    const event = { ...eventFromDraft(draft, id), ...(previous?.warmup ? { warmup: previous.warmup } : {}) };
    // Ein Event vor dem Saisonbeginn würde sonst gleich nach dem Speichern aus der Liste verschwinden.
    if (event.date < this.seasonStart()) this.showAllSeasons();
    if (!this.sync.isFailed()) this.sync.state.set('syncing');
    // Serien-Training (SCRUM-147): Wird es einzeln geändert, merken wir das; die Serie überschreibt es dann nie mehr.
    const edited = previous !== undefined && parseSeriesEventId(id) !== null && JSON.stringify(docFromEvent(previous)) !== JSON.stringify(docFromEvent(event));
    const data = edited ? { ...docFromEvent(event), seriesEdited: true } : docFromEvent(event);
    // Bestehendes Event nur ändern: Hat es inzwischen jemand gelöscht, entsteht es nicht neu (SCRUM-513).
    const startedAt = this.sessionScope.stamp();
    void (draft.id === null ? this.eventsApi.saveEvent(id, data) : this.eventsApi.updateEvent(id, data))
      .then(() => this.clearError(startedAt))
      // Neues Event oder neues Datum: Spieler mit Abwesenheit im Zeitraum automatisch auf „Fehlt“ setzen (SCRUM-80).
      .then(() => (!previous || previous.date !== event.date ? this.absences.reconcileEvent(event, this.squad.players(), startedAt) : 0))
      .catch((error) => this.failEventWrite(id, error, `„${event.title}“ konnte nicht gespeichert werden.`, startedAt));
    return {};
  }

  /**
   * Spielplan-Import (SCRUM-189): legt alle Spiele in EINEM Schreibvorgang an (alles oder nichts). Jeder Entwurf läuft
   * durch dieselbe Prüfung und Umwandlung wie {@link save} (`validateDraft`, `eventFromDraft`, `docFromEvent`), die
   * angelegten Spiele haben also dieselben Felder wie von Hand angelegte. Rückgabe: Fehlertext oder leer bei Erfolg.
   */
  async importGames(drafts: readonly EventDraft[]): Promise<string> {
    if (!this.canWrite()) return 'Nur Trainer dürfen Events ändern.';
    if (this.load() !== 'ready') return 'Die Events sind noch nicht geladen. Bitte kurz warten und erneut versuchen.';
    if (drafts.length === 0) return 'Es gibt nichts anzulegen.';
    if (drafts.length > MAX_IMPORT_ROWS) return `Pro Import sind höchstens ${MAX_IMPORT_ROWS} Spiele erlaubt.`;
    const bad = drafts.findIndex((draft) => Object.keys(validateDraft(draft)).length > 0);
    if (bad >= 0) return `Das ${bad + 1}. Spiel ist ungültig. Es wurde nichts angelegt.`;
    const created = drafts.map((draft) => eventFromDraft(draft, `e${crypto.randomUUID()}`));
    // Spiele vor dem Saisonbeginn würden sonst gleich nach dem Anlegen aus der Liste verschwinden.
    if (created.some((event) => event.date < this.seasonStart())) this.showAllSeasons();
    if (!this.sync.isFailed()) this.sync.state.set('syncing');
    const startedAt = this.sessionScope.stamp();
    try {
      await this.eventsApi.saveEventsBatch(created.map((event) => ({ id: event.id, data: docFromEvent(event) })));
    } catch (error) {
      this.failWrite(error, 'Der Spielplan konnte nicht angelegt werden.', startedAt);
      return 'Der Spielplan konnte nicht angelegt werden. Es wurde nichts angelegt. Bitte Verbindung prüfen und erneut versuchen.';
    }
    this.clearError(startedAt);
    // Spieler mit Abwesenheit im Zeitraum automatisch auf „Fehlt“ setzen (SCRUM-80), wie beim einzelnen Anlegen.
    void this.absences.reconcileEvents(created, this.squad.players(), { fresh: true, startedAt }).catch((error) => console.error(error));
    return '';
  }

  /**
   * Hält fest, welches Aufwärmprogramm im Training gemacht wurde (`null` = nicht gemacht), ohne das übrige Event
   * anzufassen (SCRUM-178). Nur Trainer, nur für Trainings. Rückgabe: wurde der Schreibvorgang gestartet?
   */
  setWarmup(id: string, program: WarmupProgram | null): boolean {
    const event = this.events().find((entry) => entry.id === id);
    if (!this.canEdit() || !event || event.type !== 'Training' || event.deleting) return false;
    if (!this.sync.isFailed()) this.sync.state.set('syncing');
    const startedAt = this.sessionScope.stamp();
    void this.eventsApi
      .updateEvent(id, { warmup: program })
      .then(() => this.clearError(startedAt))
      .catch((error) => this.failEventWrite(id, error, `Das Aufwärmprogramm für „${event.title}“ konnte nicht gespeichert werden.`, startedAt));
    return true;
  }

  /** Löscht das Event (inkl. Bewertungen, internen Notizen und der gespeicherten Aufstellung). Rückgabe: erfolgreich? Nach Abmelden oder Teamwechsel immer false (SCRUM-523). */
  async remove(id: string): Promise<boolean> {
    if (!this.canEdit()) return false;
    if (!this.sync.isFailed()) this.sync.state.set('syncing');
    const startedAt = this.sessionScope.stamp();
    try {
      await this.deleteCompletely(id, true, () => this.sessionScope.isCurrent(startedAt));
      this.clearError(startedAt);
      return this.sessionScope.isCurrent(startedAt);
    } catch (error) {
      this.failWrite(error, 'Event konnte nicht vollständig gelöscht werden.', startedAt);
      return false;
    }
  }

  /**
   * Löscht das Event mit allem, was daran hängt; ein Fehler wird weitergereicht (für {@link remove} und die Pausen,
   * SCRUM-474). Mit `rememberSkipped` entsteht ein Serien-Training auch später nicht neu: Der Merker kommt zuerst
   * (SCRUM-146); scheitert das Löschen danach, ist er harmlos (das Event existiert ja noch). Sagt `current` nach dem Merker
   * false (Abmelden, Teamwechsel), beginnt das Löschen nicht; ein begonnenes wird im alten Team fertig (SCRUM-523).
   */
  async deleteCompletely(id: string, rememberSkipped: boolean, current: () => boolean): Promise<void> {
    const teamId = this.team.id();
    const fromSeries = rememberSkipped ? parseSeriesEventId(id) : null;
    if (fromSeries) await this.planningApi.markSkipped(fromSeries.seriesId, fromSeries.date);
    if (!current()) return;
    await this.eventsApi.deleteEvent(id);
    await this.lineupApi.deleteEventLineup(id, teamId); // gespeicherte Aufstellung des Spiels (SCRUM-128)
  }

  /** „Termin behalten“ (SCRUM-513): bricht ein hängen gebliebenes Löschen ab. Rückgabe: erfolgreich? */
  async keep(id: string): Promise<boolean> {
    if (!this.canEdit()) return false;
    if (!this.sync.isFailed()) this.sync.state.set('syncing');
    const startedAt = this.sessionScope.stamp();
    try {
      await this.eventsApi.keepEvent(id);
      this.clearError(startedAt);
      return this.sessionScope.isCurrent(startedAt);
    } catch (error) {
      await this.failEventWrite(id, error, 'Der Termin konnte nicht freigegeben werden.', startedAt);
      return false;
    }
  }

  private failLoad(error: unknown): void {
    console.error(error);
    this.unsubscribe?.();
    this.unsubscribe = null; // erlaubt „Erneut versuchen“
    this.load.set('error');
    this.flushWaiters();
    this.error.set(`Die Events konnten nicht geladen werden. ${authErrorMessage(errorCode(error), this.session.role())}`);
    this.sync.fail('Laden fehlgeschlagen', 'load');
  }

  private clearError(startedAt: string): void {
    if (this.sessionScope.isCurrent(startedAt)) this.sync.clearError();
  }

  /** Nach Abmelden oder Teamwechsel weder nachsehen (das wäre das neue Team) noch melden (SCRUM-523). */
  private async failEventWrite(id: string, error: unknown, text: string, startedAt: string): Promise<void> {
    console.error(error);
    if (!this.sessionScope.isCurrent(startedAt)) return;
    const reason = await this.writeErrors.text(id, error);
    if (this.sessionScope.isCurrent(startedAt)) this.sync.fail(`${text} ${reason}`);
  }

  private failWrite(error: unknown, text: string, startedAt: string): void {
    console.error(error);
    if (!this.sessionScope.isCurrent(startedAt)) return;
    this.sync.fail(`${text} ${authErrorMessage(errorCode(error), this.session.role())}`);
  }
}
