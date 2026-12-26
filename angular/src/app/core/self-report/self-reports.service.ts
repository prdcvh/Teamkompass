import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { errorCode } from '../auth/auth-errors';
import { SessionScope } from '../auth/session-scope.service';
import { SessionService } from '../auth/session.service';
import { EventWriteErrors } from '../events/event-write-errors';
import type { TeamEvent } from '../events/event';
import { type SelfReportKind, SelfReportsApi } from '../firebase/self-reports.api';
import type { RawDoc, SnapshotMeta } from '../firebase/types';
import { SyncService } from '../shell/sync.service';
import {
  type SelfReport,
  type WellnessAnswers,
  type WellnessEntry,
  docFromSelfReport,
  docFromWellness,
  hasAnyWellnessAnswer,
  selfReportFromDoc,
  wellnessFromDoc,
} from './self-report';
import { CheckInConfirmations } from './check-in-confirmations';
import type { ComplaintAnswer } from './complaint';

/**
 * Angaben EINES Spielers nach den Terminen (SCRUM-138): Anstrengung und Befinden in Echtzeit. Gestartet von Profil
 * (Trainer) und „Mein Profil“ (Spieler, Eltern, Medizin), zusammen mit den übrigen Zusatzdaten.
 *
 * Fehler beim Laden blockieren das Profil nicht: Ohne Spielerangaben rechnet die App einfach mit dem Trainerwert.
 * Das Befinden fehlt still, wenn die Rolle es nicht lesen darf (z. B. Einwilligung widerrufen, Regeln).
 */
@Injectable({ providedIn: 'root' })
export class SelfReportsService {
  private readonly api = inject(SelfReportsApi);
  private readonly session = inject(SessionService);
  private readonly writeErrors = inject(EventWriteErrors);
  private readonly sync = inject(SyncService);
  private readonly scope = inject(SessionScope);

  readonly playerId = signal<string | null>(null);
  /** Anstrengung je Event-ID. */
  readonly reports = signal<ReadonlyMap<string, SelfReport>>(new Map());
  /** Befinden je Event-ID. */
  readonly wellness = signal<ReadonlyMap<string, WellnessEntry>>(new Map());
  /** Anstrengung geladen (oder Laden fehlgeschlagen – dann gilt der Trainerwert). */
  readonly loaded = signal(false);
  /** Laden der Anstrengung fehlgeschlagen (Hinweis in der Anzeige). */
  readonly failed = signal(false);
  /** Befinden lesbar und geladen. */
  readonly wellnessReadable = signal(false);
  /** Laden des Befindens fehlgeschlagen (keine Berechtigung, Verbindung). */
  readonly wellnessFailed = signal(false);
  readonly saving = signal(false);
  /** Termine, bei denen die Schmerzstärke nicht mitgespeichert werden konnte (Hinweis an den Spieler, SCRUM-296). */
  readonly painLevelMissing = signal<ReadonlySet<string>>(new Set());

  /** Welche neuen Angaben schon bestätigt gespeichert sind (Serie, SCRUM-556). */
  readonly checkIns = new CheckInConfirmations();

  /** Spieler und Eltern antworten nur für den eigenen Spieler. */
  readonly canAnswer = computed(() => {
    const role = this.session.role();
    return (role === 'player' || role === 'parent') && this.playerId() !== null && this.session.playerId() === this.playerId();
  });

  private unsubscribers: (() => void)[] = [];
  private generation = 0;

  constructor() {
    effect(() => {
      if (this.session.role() === null) this.stop();
    });
  }

  /** Angaben dieses Spielers (leer, solange ein anderer Spieler geladen ist). */
  reportsFor(playerId: string): ReadonlyMap<string, SelfReport> {
    return this.playerId() === playerId ? this.reports() : new Map();
  }

  start(playerId: string): void {
    if (this.playerId() === playerId) return;
    this.stop();
    const generation = ++this.generation;
    this.playerId.set(playerId);
    this.open(generation, playerId, 'selfReports');
    this.open(generation, playerId, 'wellness');
  }

  stop(): void {
    this.generation += 1;
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = [];
    this.playerId.set(null);
    this.reports.set(new Map());
    this.wellness.set(new Map());
    this.loaded.set(false);
    this.failed.set(false);
    this.wellnessReadable.set(false);
    this.wellnessFailed.set(false);
    this.saving.set(false);
    this.painLevelMissing.set(new Set());
    this.checkIns.reset();
  }

  /** Nach einem Ladefehler neu laden. */
  retry(): void {
    const playerId = this.playerId();
    this.stop();
    if (playerId) this.start(playerId);
  }

  /** Nur die nicht geladenen Angaben neu abonnieren: Geladenes und ein offenes Formular bleiben stehen (SCRUM-554). */
  reloadFailed(): void {
    const playerId = this.playerId();
    if (!playerId) return;
    if (this.failed()) this.open(this.generation, playerId, 'selfReports');
    if (this.wellnessFailed()) this.open(this.generation, playerId, 'wellness');
  }

  /**
   * Speichert die Anstrengung und – falls übergeben – das Befinden des eigenen Spielers. `wellness` nur bei
   * dokumentierter Einwilligung übergeben (sonst lehnen die Regeln ab), Beschwerden nur mit Zusatz-Einwilligung
   * (SCRUM-273). Leeres Befinden wird nur geschrieben, wenn es schon eine Antwort gab (zum Zurücknehmen); sonst bleibt
   * es ganz weg.
   */
  async save(event: TeamEvent, exertion: number, wellness: (WellnessAnswers & Partial<ComplaintAnswer>) | null): Promise<boolean> {
    const playerId = this.playerId();
    const role = this.session.role();
    const uid = this.session.uid();
    if (!this.canAnswer() || !playerId || !role || !Number.isInteger(exertion) || exertion < 0 || exertion > 10) return false;
    const generation = this.generation;
    const startedAt = this.scope.stamp();
    // Nach Abmelden, Team- oder Spielerwechsel gehört die Bestätigung nicht mehr zur gezeigten Serie.
    const current = () => generation === this.generation && this.scope.isCurrent(startedAt);
    const seq = this.checkIns.begin(event.id, !this.loaded() || this.failed() || (this.reports().has(event.id) && !this.checkIns.unconfirmed().has(event.id)));
    let exertionSaved = false;
    this.saving.set(true);
    if (!this.sync.isFailed()) this.sync.state.set('syncing');
    try {
      await this.write(playerId, 'selfReports', event.id, docFromSelfReport(playerId, event, exertion, role, uid));
      exertionSaved = true;
      if (current()) this.checkIns.confirm(event.id, seq);
      if (wellness && (hasAnyWellnessAnswer(wellness) || this.wellness().has(event.id))) {
        await this.saveWellness(playerId, event.id, docFromWellness(playerId, event, wellness, role, uid));
      }
      this.sync.clearError();
      return true;
    } catch (error) {
      console.error(error);
      if (!exertionSaved && current()) this.checkIns.reject(event.id, this.reports().has(event.id));
      const what = exertionSaved ? 'Deine Anstrengung ist gespeichert, dein Befinden aber nicht.' : 'Deine Angabe konnte nicht gespeichert werden.';
      this.sync.fail(`${what} ${await this.writeErrors.text(event.id, error)}`);
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * App und Datenbankregeln gehen nicht gleichzeitig live (SCRUM-296): Lehnen noch die alten Regeln die Schmerzstärke
   * ab, wird das Befinden einmal ohne sie gespeichert und {@link painLevelMissing} sagt es der Anzeige – so geht die
   * übrige Angabe nicht verloren. Eine echte Ablehnung (Frist, Einwilligung) trifft auch den zweiten Versuch.
   */
  private async saveWellness(playerId: string, eventId: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    let dropped = false;
    try {
      await this.write(playerId, 'wellness', eventId, data);
    } catch (error) {
      const { painLevel, ...rest } = data;
      if (painLevel === undefined || !errorCode(error).includes('permission-denied')) throw error;
      await this.write(playerId, 'wellness', eventId, rest);
      dropped = true;
    }
    this.painLevelMissing.update((set) => {
      const next = new Set(set);
      if (dropped) next.add(eventId);
      else next.delete(eventId);
      return next;
    });
  }

  /**
   * Schreibt eine Angabe mit dem eigenen Konto (SCRUM-494). App und Regeln gehen nicht gleichzeitig live: Lehnen noch
   * die alten Regeln das neue Feld ab, wird die Angabe einmal ohne Konto gespeichert, statt den Spieler scheitern zu
   * lassen. Eine echte Ablehnung (Frist, Teilnahme) trifft auch den zweiten Versuch. Entfällt, sobald das Feld Pflicht ist (SCRUM-501).
   */
  private async write(playerId: string, kind: SelfReportKind, eventId: string, data: Readonly<Record<string, unknown>>): Promise<void> {
    try {
      await this.api.saveSelfReport(playerId, kind, eventId, data);
    } catch (error) {
      const { byUid, ...rest } = data;
      if (!byUid || !errorCode(error).includes('permission-denied')) throw error;
      await this.api.saveSelfReport(playerId, kind, eventId, rest);
    }
  }

  /**
   * Löscht das gesamte Befinden dieses Spielers (nur Trainer; Aufgabe „Gesundheitsdaten prüfen und löschen“ nach
   * Widerruf der Einwilligung, SCRUM-281). Die Anstrengung (kein Gesundheitsdatum) bleibt. Gibt `false` zurück, wenn
   * etwas nicht gelöscht werden konnte; Bereits Gelöschtes bleibt gelöscht.
   */
  async removeAllWellness(): Promise<boolean> {
    const playerId = this.playerId();
    if (!playerId || this.session.role() !== 'trainer') return false;
    try {
      for (const eventId of [...this.wellness().keys()]) await this.api.deleteSelfReport(playerId, 'wellness', eventId);
      return true;
    } catch (error) {
      console.error(error);
      return false;
    }
  }

  /**
   * Löscht die Befinden-Einträge mit einer Beschwerden-Angabe (nur Trainer; nach Widerruf der Zusatz-Einwilligung,
   * SCRUM-273). Die Regeln erlauben dem Trainer nur ganze Dokumente zu löschen – die 4 Befindensfragen dieser Tage
   * gehen mit. Gibt `false` zurück, wenn etwas nicht gelöscht werden konnte.
   */
  async removeComplaintEntries(): Promise<boolean> {
    const playerId = this.playerId();
    if (!playerId || this.session.role() !== 'trainer') return false;
    try {
      for (const [eventId, entry] of [...this.wellness()]) if (entry.complaint) await this.api.deleteSelfReport(playerId, 'wellness', eventId);
      return true;
    } catch (error) {
      console.error(error);
      return false;
    }
  }

  private apply(kind: SelfReportKind, docs: RawDoc[], meta: SnapshotMeta): void {
    if (kind === 'wellness') {
      this.wellness.set(new Map(docs.map((entry) => [entry.id, wellnessFromDoc(entry.id, entry.data)])));
      this.wellnessReadable.set(true);
      this.wellnessFailed.set(false);
      return;
    }
    const entries = docs.flatMap((entry) => {
      const report = selfReportFromDoc(entry.id, entry.data);
      return report ? [[entry.id, report] as const] : [];
    });
    this.reports.set(new Map(entries));
    this.loaded.set(true);
    this.failed.set(false);
    this.checkIns.received(!meta.hasPendingWrites);
  }

  private open(generation: number, playerId: string, kind: SelfReportKind): void {
    const onError = (error: unknown) => {
      if (generation !== this.generation) return;
      console.warn(`Spielerangaben (${kind}) nicht lesbar`, error);
      if (kind === 'selfReports') {
        this.failed.set(true);
        this.loaded.set(true);
      } else {
        this.wellnessReadable.set(false);
        this.wellnessFailed.set(true);
      }
    };
    this.api
      .watchSelfReports(
        playerId,
        kind,
        (docs, meta) => {
          if (generation !== this.generation) return;
          this.apply(kind, docs, meta);
          this.sync.applySnapshot(meta);
        },
        onError,
      )
      .then((unsubscribe) => {
        if (generation !== this.generation) unsubscribe();
        else this.unsubscribers.push(unsubscribe);
      })
      .catch(onError);
  }
}
