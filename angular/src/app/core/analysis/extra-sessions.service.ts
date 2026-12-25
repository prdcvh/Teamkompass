import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import { SessionService } from '../auth/session.service';
import { eventFromDoc } from '../events/event';
import { ExtraSessionsApi } from '../firebase/extra-sessions.api';
import { TeamsApi } from '../firebase/teams.api';
import { ratingFromDoc } from '../ratings/rating';
import { addDays, todayIso } from '../shared/dates';
import { SyncService } from '../shell/sync.service';
import { CurrentTeam, activeMemberships } from '../team/current-team.service';
import { IMPORT_WINDOW_DAYS, type ImportCandidate, type OtherTeamSession, importCandidates, inputFromCandidate } from './extra-session-import';
import {
  type ExtraSession,
  type ExtraSessionAuthor,
  type ExtraSessionInput,
  docFromExtraSession,
  extraSessionFromDoc,
  originSessionId,
} from './extra-sessions';

/**
 * Zusätzliche Einheiten außerhalb dieses Teams für EINEN Spieler (SCRUM-274), in Echtzeit. Gestartet vom Profil
 * (Trainer) und von „Mein Profil“ (Spieler, Eltern). Fehler beim Laden blockieren nichts: Dann rechnet die Belastung nur
 * mit den Terminen dieses Teams und sagt das ({@link readable} = false).
 */
@Injectable({ providedIn: 'root' })
export class ExtraSessionsService {
  private readonly api = inject(ExtraSessionsApi);
  private readonly teamsApi = inject(TeamsApi);
  private readonly session = inject(SessionService);
  private readonly team = inject(CurrentTeam);
  private readonly sync = inject(SyncService);

  readonly playerId = signal<string | null>(null);
  readonly sessions = signal<readonly ExtraSession[]>([]);
  /** Lesbar und geladen (sonst zählen nur die Termine dieses Teams). */
  readonly readable = signal(false);
  /** Laden fehlgeschlagen (keine Berechtigung, z. B. Einwilligung widerrufen, oder Verbindung). */
  readonly failed = signal(false);
  readonly saving = signal(false);
  /** Vorschläge aus dem eigenen anderen Team (null = noch nicht gesucht). */
  readonly candidates = signal<readonly ImportCandidate[] | null>(null);
  readonly candidatesLoading = signal(false);
  readonly candidatesError = signal('');
  /** Zählt jedes Zurücksetzen (anderer Spieler, „Erneut versuchen“, Abmelden): Ansichten verwerfen dann ihren Stand. */
  readonly resets = signal(0);

  private readonly role = computed(() => this.session.role());
  /** Eintragen dürfen der Trainer und der Spieler bzw. die Eltern für den eigenen Spieler (PO-Antwort 1). */
  readonly canAdd = computed(() => {
    const role = this.role();
    const playerId = this.playerId();
    if (!playerId) return false;
    return role === 'trainer' || ((role === 'player' || role === 'parent') && this.session.playerId() === playerId);
  });
  /** Spieler/Eltern übernehmen Einheiten aus dem eigenen anderen Team (nur sie haben dort Zugang). */
  readonly canImport = computed(() => this.canAdd() && this.role() !== 'trainer');

  private unsubscribe: (() => void) | null = null;
  private generation = 0;

  constructor() {
    effect(() => {
      if (this.session.role() === null) this.stop();
    });
  }

  /** Einheiten dieses Spielers, wenn sie lesbar und geladen sind; sonst null (nicht einbezogen). */
  sessionsFor(playerId: string): readonly ExtraSession[] | null {
    return this.playerId() === playerId && this.readable() ? this.sessions() : null;
  }

  /** Korrigieren/Löschen: Trainer jeden Eintrag, Spieler/Eltern nur Einträge von Spieler/Eltern (Regeln). */
  canEdit(entry: ExtraSession): boolean {
    return this.canAdd() && (this.role() === 'trainer' || entry.by !== 'trainer');
  }

  start(playerId: string): void {
    if (this.playerId() === playerId) return;
    this.stop();
    const generation = ++this.generation;
    this.playerId.set(playerId);
    const onError = (error: unknown) => {
      if (generation !== this.generation) return;
      console.warn('Zusätzliche Einheiten nicht lesbar', error);
      this.readable.set(false);
      this.failed.set(true);
    };
    this.api
      .watchExtraSessions(
        playerId,
        (docs, meta) => {
          if (generation !== this.generation) return;
          this.sessions.set(docs.flatMap((entry) => extraSessionFromDoc(entry.id, entry.data) ?? []));
          this.readable.set(true);
          this.failed.set(false);
          this.sync.applySnapshot(meta);
        },
        onError,
      )
      .then((unsubscribe) => {
        if (generation !== this.generation) unsubscribe();
        else this.unsubscribe = unsubscribe;
      })
      .catch(onError);
  }

  /** Nach einem Ladefehler dieselben Einheiten noch einmal abonnieren (SCRUM-555). */
  retry(): void {
    const playerId = this.playerId();
    if (!playerId) return;
    this.stop();
    this.start(playerId);
  }

  stop(): void {
    this.generation += 1;
    this.resets.update((count) => count + 1);
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.playerId.set(null);
    this.sessions.set([]);
    this.readable.set(false);
    this.failed.set(false);
    this.saving.set(false);
    this.candidates.set(null);
    this.candidatesLoading.set(false);
    this.candidatesError.set('');
  }

  /** Neu eintragen (`id` leer) oder korrigieren. Gibt `true` zurück, wenn gespeichert. */
  async save(input: ExtraSessionInput, id: string | null = null): Promise<boolean> {
    const playerId = this.playerId();
    const role = this.role();
    const uid = this.session.uid();
    if (!playerId || !role || !uid || !this.canAdd()) return false;
    const existing = id ? this.sessions().find((entry) => entry.id === id) : null;
    if (id && (!existing || !this.canEdit(existing))) return false;
    this.saving.set(true);
    if (!this.sync.isFailed()) this.sync.state.set('syncing');
    try {
      if (existing) {
        // Eine übernommene Einheit behält Datum und Art ihres Ursprungs.
        const fixed = existing.originTeamId !== null;
        await this.api.updateExtraSession(playerId, existing.id, {
          ...(fixed ? {} : { date: input.date, kind: input.kind, setting: input.setting }),
          minutes: input.minutes,
          exertion: input.exertion,
        });
      } else {
        const docId = originSessionId(input.originTeamId, input.originEventId);
        await this.api.createExtraSession(playerId, docId, docFromExtraSession(playerId, input, role as ExtraSessionAuthor, uid));
      }
      this.sync.clearError();
      return true;
    } catch (error) {
      console.error(error);
      this.sync.fail(`Die Einheit konnte nicht gespeichert werden. ${authErrorMessage(errorCode(error), role)}`);
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  async remove(id: string): Promise<boolean> {
    const playerId = this.playerId();
    const entry = this.sessions().find((item) => item.id === id);
    if (!playerId || !entry || !this.canEdit(entry)) return false;
    try {
      await this.api.deleteExtraSession(playerId, id);
      return true;
    } catch (error) {
      console.error(error);
      this.sync.fail(`Die Einheit konnte nicht gelöscht werden. ${authErrorMessage(errorCode(error), this.role())}`);
      return false;
    }
  }

  /** Alle Einträge löschen (nur Trainer, z. B. nach Widerruf der Einwilligung). `false`, wenn etwas übrig blieb. */
  async removeAll(): Promise<boolean> {
    const playerId = this.playerId();
    if (!playerId || this.role() !== 'trainer') return false;
    try {
      for (const entry of this.sessions()) await this.api.deleteExtraSession(playerId, entry.id);
      return true;
    } catch (error) {
      console.error(error);
      return false;
    }
  }

  /**
   * Sucht Termine der letzten {@link IMPORT_WINDOW_DAYS} Tage in den anderen Teams, in denen dieses Konto selbst
   * Spieler bzw. Eltern ist. Nur der eigene Zugang dort zählt; kein Trainer liest dabei fremde Daten.
   */
  async findCandidates(): Promise<void> {
    const uid = this.session.uid();
    const playerId = this.playerId();
    if (!uid || !playerId || !this.canImport()) return;
    const generation = this.generation;
    this.candidatesLoading.set(true);
    this.candidatesError.set('');
    try {
      const today = todayIso();
      const since = addDays(today, -(IMPORT_WINDOW_DAYS - 1));
      const others = activeMemberships(await this.teamsApi.readMyMemberships(uid)).filter(
        (entry) => entry.teamId !== this.team.id() && (entry.role === 'player' || entry.role === 'parent') && !!entry.playerId,
      );
      const lists = await Promise.all(
        others.map(async (membership) => {
          const docs = await this.api.readOtherTeam(membership.teamId, membership.playerId!, since);
          const sessions: OtherTeamSession[] = docs.events.map((entry) => {
            const value = docs.values.get(entry.id);
            const report = docs.selfReports.get(entry.id);
            const exertion = report?.['exertion'];
            return {
              event: eventFromDoc(entry.id, entry.data),
              rating: value ? ratingFromDoc(value) : null,
              selfExertion: Number.isInteger(exertion) && (exertion as number) >= 0 && (exertion as number) <= 10 ? (exertion as number) : null,
            };
          });
          const meta = this.team.choices().find((choice) => choice.teamId === membership.teamId)?.meta;
          return importCandidates(membership.teamId, meta?.label || meta?.name || 'anderes Team', sessions, this.sessions(), today);
        }),
      );
      if (generation !== this.generation) return;
      this.candidates.set(lists.flat().sort((a, b) => b.date.localeCompare(a.date)));
    } catch (error) {
      console.error(error);
      if (generation === this.generation) this.candidatesError.set(`Termine aus dem anderen Team konnten nicht geladen werden. ${authErrorMessage(errorCode(error), this.role())}`);
    } finally {
      if (generation === this.generation) this.candidatesLoading.set(false);
    }
  }

  /** Übernimmt einen Vorschlag (mit Ursprung, einmal je Einheit). */
  async importCandidate(candidate: ImportCandidate): Promise<boolean> {
    if (candidate.imported || !this.canImport()) return false;
    const ok = await this.save(inputFromCandidate(candidate));
    if (ok) this.candidates.update((list) => list?.map((item) => (item === candidate ? { ...item, imported: true } : item)) ?? null);
    return ok;
  }
}
