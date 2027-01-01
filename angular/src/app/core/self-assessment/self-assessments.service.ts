import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import { SessionService } from '../auth/session.service';
import { SelfAssessmentsApi } from '../firebase/self-assessments.api';
import { SELF_STATEMENTS, type SelfAnswer, type SelfAssessment, docFromSelfAssessment, selfAssessmentFromDoc } from './self-assessment';

/**
 * Selbsteinschätzung EINES Spielers (SCRUM-406), einmalig geladen. Nur der Spieler selbst schreibt; Trainer lesen und
 * löschen. Eltern, Medizin und Scouts laden hier nie etwas (die Regeln sperren sie zusätzlich). Es gibt bewusst keine Sicht
 * über mehrere Spieler, und kein anderer Teil der App rechnet mit diesen Angaben.
 */
@Injectable({ providedIn: 'root' })
export class SelfAssessmentsService {
  private readonly api = inject(SelfAssessmentsApi);
  private readonly session = inject(SessionService);

  readonly playerId = signal<string | null>(null);
  readonly state = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  readonly error = signal('');
  readonly saving = signal(false);
  /** Antworten je Kriterium in der aktuellen Fassung der Sätze. */
  readonly answers = signal<ReadonlyMap<string, SelfAssessment>>(new Map());
  /** Kennungen aller gespeicherten Dokumente (auch nicht anzeigbarer) – zum Löschen. */
  private readonly stored = signal<readonly string[]>([]);
  readonly storedCount = computed(() => this.stored().length);

  private generation = 0;

  constructor() {
    effect(() => {
      if (this.session.role() === null) this.stop();
    });
  }

  /**
   * Lädt einmalig; derselbe Spieler wird erst nach {@link stop} oder einem Fehler erneut geladen – mit `fresh` auch dann,
   * wenn schon ein Stand da ist (zum Löschen darf es kein alter sein, SCRUM-586).
   */
  async load(playerId: string, fresh = false): Promise<void> {
    if (!this.mayRead(playerId)) {
      this.stop();
      return;
    }
    if (this.playerId() === playerId && this.state() !== 'error' && !(fresh && this.state() === 'ready')) return;
    this.stop();
    const generation = this.generation;
    this.playerId.set(playerId);
    this.state.set('loading');
    try {
      const docs = await this.api.readSelfAssessments(playerId);
      if (generation !== this.generation) return;
      this.stored.set(docs.map((entry) => entry.id));
      this.answers.set(new Map(docs.flatMap((entry) => selfAssessmentFromDoc(entry.id, entry.data) ?? []).map((entry) => [entry.criterionId, entry])));
      this.state.set('ready');
    } catch (error) {
      if (generation !== this.generation) return;
      console.warn('Selbsteinschätzung nicht lesbar', error);
      this.state.set('error');
      this.error.set(`Die Selbsteinschätzung konnte nicht geladen werden. ${authErrorMessage(errorCode(error), this.session.role())}`);
    }
  }

  stop(): void {
    this.generation += 1;
    this.playerId.set(null);
    this.answers.set(new Map());
    this.stored.set([]);
    this.state.set('idle');
    this.error.set('');
    this.saving.set(false);
  }

  /** Speichert geänderte Antworten des eigenen Kontos; `null` nimmt eine Antwort zurück (löscht sie). */
  async save(changes: ReadonlyMap<string, SelfAnswer | null>): Promise<boolean> {
    const playerId = this.playerId();
    const uid = this.session.uid();
    if (!playerId || !uid || this.session.role() !== 'player' || !this.mayRead(playerId) || this.state() !== 'ready') return false;
    const known = [...changes].filter(([id]) => SELF_STATEMENTS.some((statement) => statement.id === id));
    return this.write(playerId, new Map(known), (answer) => docFromSelfAssessment(playerId, answer, uid), 'Deine Antworten konnten nicht gespeichert werden.');
  }

  /** Löscht alle Angaben dieses Spielers (nur Trainer, z. B. nach Widerruf der Einwilligung). */
  async removeAll(): Promise<boolean> {
    const playerId = this.playerId();
    if (!playerId || this.session.role() !== 'trainer' || this.state() !== 'ready') return false;
    return this.write(playerId, new Map(this.stored().map((id) => [id, null])), () => ({}), 'Die Selbsteinschätzung konnte nicht gelöscht werden.');
  }

  private async write(playerId: string, changes: ReadonlyMap<string, SelfAnswer | null>, toDoc: (answer: SelfAnswer) => Record<string, unknown>, failure: string): Promise<boolean> {
    const generation = this.generation;
    this.saving.set(true);
    this.error.set('');
    try {
      await this.api.writeSelfAssessments(playerId, new Map([...changes].map(([id, answer]) => [id, answer ? toDoc(answer) : null])));
      if (generation !== this.generation) return true;
      const at = new Date();
      const next = new Map(this.answers());
      const stored = new Set(this.stored());
      for (const [criterionId, answer] of changes) {
        if (answer) {
          next.set(criterionId, { criterionId, answer, at });
          stored.add(criterionId);
        } else {
          next.delete(criterionId);
          stored.delete(criterionId);
        }
      }
      this.answers.set(next);
      this.stored.set([...stored]);
      return true;
    } catch (error) {
      console.error(error);
      if (generation === this.generation) this.error.set(`${failure} ${authErrorMessage(errorCode(error), this.session.role())}`);
      return false;
    } finally {
      if (generation === this.generation) this.saving.set(false);
    }
  }

  private mayRead(playerId: string): boolean {
    const role = this.session.role();
    return role === 'trainer' || (role === 'player' && this.session.playerId() === playerId);
  }
}
