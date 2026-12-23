import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import { PlayerRecordsApi, type PlayerRecordKind } from '../firebase/player-records.api';
import type { RawDoc, SnapshotMeta } from '../firebase/types';
import { todayIso } from '../shared/dates';
import { SessionScope } from '../auth/session-scope.service';
import { SessionService } from '../auth/session.service';
import { SyncService } from '../shell/sync.service';
import { type Absence, absenceFromDoc } from './absence';
import { type FieldTestResult, fieldTestFromDoc, isFieldTestDoc } from './field-test';
import { type Measurement, growthMeasurementsFromDocs } from './measurement';
import { type DevelopmentPlan, planFromDoc } from './plan';

/**
 * Gemeinsamer Ladezustand der Zusatzdaten EINES Spielers (Förderpläne, Abwesenheiten, Messwerte): folgt der Datenbank
 * in Echtzeit und stellt die Schreib-Hilfen bereit, die {@link PlansService}, {@link AbsencesService} und
 * {@link MeasurementsService} gemeinsam nutzen. Geschrieben wird erst, wenn alle drei Listen geladen sind und kein
 * Fehler vorliegt; schreiben darf nur der Trainer (die Selbstreflexion schreibt der Spieler selbst).
 */
@Injectable({ providedIn: 'root' })
export class RecordsStateService {
  private readonly playerRecordsApi = inject(PlayerRecordsApi);
  private readonly session = inject(SessionService);
  private readonly sync = inject(SyncService);
  private readonly scope = inject(SessionScope);

  readonly playerId = signal<string | null>(null);
  readonly plans = signal<readonly DevelopmentPlan[]>([]);
  readonly absences = signal<readonly Absence[]>([]);
  readonly measurementList = signal<readonly Measurement[]>([]);
  /** Feldtest-Ergebnisse (SCRUM-263): gleiche Sammlung und damit gleiche Lese-/Schreibrechte wie die Messwerte. */
  readonly fieldTests = signal<readonly FieldTestResult[]>([]);
  readonly error = signal('');
  private readonly answered = signal<ReadonlySet<PlayerRecordKind>>(new Set());
  /** Welche Zusatzdaten die Rolle lesen darf: Medizin sieht keine Förderpläne (Regeln: players/{id}/developmentPlans). */
  private readonly expected = signal(3);

  readonly canWrite = computed(() => this.session.role() === 'trainer');
  readonly loading = computed(() => this.playerId() !== null && !this.error() && this.answered().size < this.expected());
  readonly ready = computed(() => this.playerId() !== null && !this.loading() && !this.error());

  private unsubscribers: (() => void)[] = [];
  private generation = 0;
  private healthHidden = false;

  constructor() {
    // Ohne Anmeldung dürfen keine Teamdaten im Speicher bleiben.
    effect(() => {
      if (this.session.role() === null) this.stop();
    });
  }

  /** Startet die Abos für den Spieler (ein anderer Spieler beendet die bisherigen). */
  start(playerId: string, options: { readonly healthHidden?: boolean } = {}): void {
    if (this.playerId() === playerId && this.healthHidden === !!options.healthHidden) return;
    this.stop();
    const generation = ++this.generation;
    this.playerId.set(playerId);
    const today = todayIso();
    const role = this.session.role();
    // Spieler und Eltern: nur Dokumente mit der eigenen playerId (so verlangen es die Regeln).
    const ownOnly = role === 'player' || role === 'parent';
    // Widerrufene Einwilligung (SCRUM-245): Spieler/Eltern dürfen Abwesenheiten und Messwerte nicht mehr lesen.
    const health = !(options.healthHidden && role !== 'trainer');
    this.healthHidden = !!options.healthHidden;
    this.expected.set((role === 'physio' ? 0 : 1) + (health ? 2 : 0));
    if (role !== 'physio') {
      this.open(generation, playerId, 'developmentPlans', ownOnly, (docs) => this.plans.set(docs.map((entry) => planFromDoc(entry.id, entry.data, today))));
    }
    if (!health) return;
    this.open(generation, playerId, 'absences', ownOnly, (docs) => this.absences.set(docs.map((entry) => absenceFromDoc(entry.id, entry.data))));
    this.open(generation, playerId, 'measurements', ownOnly, (docs) => {
      this.measurementList.set(growthMeasurementsFromDocs(docs, today));
      this.fieldTests.set(docs.filter((entry) => isFieldTestDoc(entry.data)).map((entry) => fieldTestFromDoc(entry.id, entry.data)));
    });
  }

  stop(): void {
    this.generation += 1;
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = [];
    this.playerId.set(null);
    this.plans.set([]);
    this.absences.set([]);
    this.measurementList.set([]);
    this.fieldTests.set([]);
    this.answered.set(new Set());
    this.error.set('');
    this.healthHidden = false;
  }

  retry(): void {
    const playerId = this.playerId();
    const healthHidden = this.healthHidden;
    this.stop();
    if (playerId) this.start(playerId, { healthHidden });
  }

  // --- Schreib-Hilfen für die Fach-Services -------------------------------------------------------------------

  /** Der Spieler, in dessen Profil gerade geschrieben werden darf (null = nicht erlaubt oder noch nicht geladen). */
  writablePlayer(): string | null {
    const playerId = this.playerId();
    return this.canWrite() && playerId !== null && !this.loading() && !this.error() ? playerId : null;
  }

  /** Löscht einen Eintrag. Rückgabe: erfolgreich? Nach Abmelden oder Teamwechsel immer false, ohne Anzeige oder Meldung (SCRUM-523). */
  async remove<T extends { id: string }>(
    kind: PlayerRecordKind,
    id: string,
    text: string,
    set: (list: readonly T[]) => void,
    current: readonly T[],
  ): Promise<boolean> {
    const playerId = this.writablePlayer();
    if (!playerId) return false;
    const startedAt = this.scope.stamp();
    this.markSyncing();
    try {
      await this.playerRecordsApi.deletePlayerRecord(playerId, kind, id);
      if (!this.scope.isCurrent(startedAt)) return false;
      set(current.filter((item) => item.id !== id));
      this.sync.clearError();
      return true;
    } catch (error) {
      if (this.scope.isCurrent(startedAt)) this.failWrite(error, text);
      else console.error(error);
      return false;
    }
  }

  /** `current` = false nach dem Schreiben (Abmelden, Teamwechsel, SCRUM-520): das Ergebnis betrifft die Anzeige nicht mehr. */
  write(text: string, action: () => Promise<void>, current: () => boolean = () => true): void {
    this.markSyncing();
    void action()
      .then(() => {
        if (current()) this.sync.clearError();
      })
      .catch((error) => {
        if (current()) this.failWrite(error, text);
        else console.error(error);
      });
  }

  markSyncing(): void {
    if (!this.sync.isFailed()) this.sync.state.set('syncing');
  }

  failWrite(error: unknown, text: string): void {
    console.error(error);
    this.sync.fail(`${text} ${authErrorMessage(errorCode(error), this.session.role())}`);
  }

  clearSyncError(): void {
    this.sync.clearError();
  }

  private open(generation: number, playerId: string, kind: PlayerRecordKind, ownOnly: boolean, apply: (docs: RawDoc[]) => void): void {
    this.playerRecordsApi
      .watchPlayerRecords(
        playerId,
        kind,
        (docs, meta: SnapshotMeta) => {
          if (generation !== this.generation) return;
          apply(docs);
          untracked(() => this.answered.update((set) => new Set(set).add(kind)));
          this.sync.applySnapshot(meta);
        },
        (error) => {
          if (generation === this.generation) this.failLoad(error);
        },
        { ownOnly },
      )
      .then((unsubscribe) => {
        if (generation !== this.generation || this.error()) unsubscribe();
        else this.unsubscribers.push(unsubscribe);
      })
      .catch((error) => {
        if (generation === this.generation) this.failLoad(error);
      });
  }

  private failLoad(error: unknown): void {
    console.error(error);
    this.error.set(`Die Zusatzdaten konnten nicht geladen werden. ${authErrorMessage(errorCode(error), this.session.role())}`);
    this.sync.fail('Laden fehlgeschlagen', 'load');
  }
}
