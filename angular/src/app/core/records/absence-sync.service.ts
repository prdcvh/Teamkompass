import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { authErrorMessage, errorCode } from '../auth/auth-errors';
import { type TeamEvent } from '../events/event';
import { EventWriteErrors } from '../events/event-write-errors';
import { PlayerRecordsApi } from '../firebase/player-records.api';
import { RatingsApi } from '../firebase/ratings.api';
import type { Player } from '../player/player';
import { hidesHealthReason, mayStoreHealth } from '../player/consent';
import { CurrentTeam } from '../team/current-team.service';
import { type Rating, docFromRating, ratingFromDoc } from '../ratings/rating';
import { type Absence, absenceFromDoc } from './absence';
import { autoAbsenceRating, keepPastOpenInjury, unavailabilityReason } from './availability';
import { NEUTRAL_ABSENCE_NOTE } from './health-reasons';
import { SessionService } from '../auth/session.service';
import { SyncService } from '../shell/sync.service';

export interface ReconcilePlayerOptions {
  /** Schon bekannte Abwesenheiten des Spielers (z. B. gerade gespeichert); sonst werden sie einmal gelesen. */
  readonly absences?: readonly Absence[];
  /**
   * Termine vor diesem Tag (ISO-Datum) werden nicht angefasst: Der Status „Verletzt“ ohne Datum wirkt nur nach vorn.
   * Leer = alle Termine prüfen.
   */
  readonly pastBefore?: string;
  /**
   * Der Status „Verletzt“ ohne Datum wurde zurückgenommen: Termine vor `pastBefore` behalten ihr automatisch gesetztes
   * „Fehlt“ dauerhaft (siehe `keepPastOpenInjury`), nur künftige werden zurückgesetzt.
   */
  readonly keepPastOpenInjury?: boolean;
  /** `stamp()` vom Beginn des Ablaufs, wenn er vor dem Abgleich noch speichert oder liest (SCRUM-519/520). */
  readonly startedAt?: string;
}

/**
 * Belegt „Fehlt“ in Event-Bewertungen automatisch vor (Regel aus SCRUM-18), wenn sich ein Event oder ein Spieler
 * ändert: neue Events oder ein neues Datum prüfen alle Spieler, ein geänderter Spieler (Status, „verletzt bis“,
 * Abwesenheiten) prüft alle Events. Nur unbearbeitete Bewertungen werden vorbelegt, nur markierte Einträge
 * zurückgesetzt, von Hand gesetzte bleiben (siehe `autoAbsenceRating`). Liest die Daten einmalig, hält also keine
 * eigenen Abos; die Abwesenheiten je Spieler werden dabei nur einmal gelesen (SCRUM-159).
 * Nach Abmelden oder Teamwechsel bricht ein begonnener Abgleich still ab: kein Lesen, Schreiben oder Melden mehr (SCRUM-520).
 */
@Injectable({ providedIn: 'root' })
export class AbsenceSyncService {
  private readonly playerRecordsApi = inject(PlayerRecordsApi);
  private readonly ratingsApi = inject(RatingsApi);
  private readonly session = inject(SessionService);
  private readonly sync = inject(SyncService);
  private readonly team = inject(CurrentTeam);
  private readonly writeErrors = inject(EventWriteErrors);

  /**
   * Spieler, bei denen ein automatisches „Fehlt“ mit Grund übersprungen wurde, weil in einem fremden Verein die
   * dokumentierte Einwilligung fehlt (SCRUM-245). Kein Fehler – der Trainer bekommt nur einen Hinweis. Gehört zu Team,
   * Konto und Rolle, in denen sie angefallen ist: bei Teamwechsel und Abmelden wird sie geleert (SCRUM-519).
   */
  readonly lockedSkips = signal<readonly { readonly id: string; readonly name: string }[]>([]);

  private readonly owner = computed(() => `${this.team.id()}|${this.session.uid()}|${this.session.role()}`);
  private loadedFor = untracked(() => this.owner());

  constructor() {
    effect(() => {
      const owner = this.owner();
      untracked(() => {
        if (owner === this.loadedFor) return;
        this.loadedFor = owner;
        this.lockedSkips.set([]);
      });
    });
  }

  /**
   * Für wen ein Ablauf arbeitet (Team, Konto, Rolle und Zahl der Abmeldungen/Teamwechsel). Vor dem ersten `await` holen
   * und an den Abgleich mitgeben. Wird sofort gelesen, nicht erst im nächsten Effektlauf.
   */
  stamp(): string {
    return `${this.session.clearCount}|${this.owner()}`;
  }

  /** false = seit `startedAt` abgemeldet oder Team gewechselt: dann nichts mehr lesen, schreiben oder melden. */
  isCurrent(startedAt: string): boolean {
    return startedAt === this.stamp();
  }

  /** Dürfen für den Spieler Gesundheitsdaten (auch als Grund in der Bewertung) gespeichert werden? */
  mayStore(player: Player): boolean {
    return mayStoreHealth(player, this.team.id());
  }

  /**
   * Grund für „Fehlt“ in der Rückmeldung: wie berechnet; bei widerrufener Einwilligung nur „Fehlt“ ohne Grund (SCRUM-248);
   * 'skip', wenn in einem fremden Verein die Einwilligung fehlt (dann Hinweis merken, SCRUM-245). Wer vorher speichert oder
   * liest, gibt als `startedAt` den `stamp()` vom Beginn mit, sonst landet der Hinweis nach einem Teamwechsel beim neuen Team.
   */
  allowedReason(player: Player, reason: string | null, startedAt: string = this.stamp()): string | null | 'skip' {
    if (!reason) return reason;
    if (mayStoreHealth(player, this.team.id())) return hidesHealthReason(player) ? NEUTRAL_ABSENCE_NOTE : reason;
    if (this.isCurrent(startedAt) && !this.lockedSkips().some((entry) => entry.id === player.id)) this.lockedSkips.update((list) => [...list, { id: player.id, name: player.name }]);
    return 'skip';
  }

  /** Neues oder verschobenes Event: für alle Spieler prüfen. Rückgabe: Anzahl geänderter Bewertungen. */
  reconcileEvent(event: TeamEvent, players: readonly Player[], startedAt?: string): Promise<number> {
    return this.reconcileEvents([event], players, { startedAt });
  }

  /**
   * Mehrere Events für alle Spieler prüfen, z. B. frisch angelegte Serien-Trainings. Mit `fresh` (gerade neu angelegt,
   * es kann noch keine automatisch gesetzte Bewertung geben) wird eine Bewertung nur gelesen, wenn der Spieler an
   * dem Tag fehlt; so bleiben es auch bei vielen Terminen wenige Lesezugriffe.
   */
  async reconcileEvents(events: readonly TeamEvent[], players: readonly Player[], options: { readonly fresh?: boolean; readonly startedAt?: string } = {}): Promise<number> {
    const startedAt = options.startedAt ?? this.stamp();
    const dated = events.filter((event) => event.date && !event.deleting);
    if (!this.isCurrent(startedAt) || this.session.role() !== 'trainer' || dated.length === 0 || players.length === 0) return 0;
    const results = await Promise.all(
      players.map(async (player) => {
        const absences = await this.readAbsences(player, startedAt);
        if (!absences) return 0;
        const changed = await Promise.all(
          dated.map((event) => {
            const reason = this.allowedReason(player, unavailabilityReason(player, absences, event.date), startedAt);
            if (reason === 'skip' || (!reason && options.fresh)) return 0;
            return this.apply(event, player, startedAt, (existing) => autoAbsenceRating(existing, reason));
          }),
        );
        return sum(changed);
      }),
    );
    return sum(results);
  }

  /** Geänderter Spieler (Status, „verletzt bis“ oder Abwesenheiten): für alle Events dieses Spielers prüfen. */
  async reconcilePlayer(player: Player, events: readonly TeamEvent[], options: ReconcilePlayerOptions = {}): Promise<number> {
    const startedAt = options.startedAt ?? this.stamp();
    if (!this.isCurrent(startedAt) || this.session.role() !== 'trainer') return 0;
    const absences = options.absences ?? (await this.readAbsences(player, startedAt));
    if (!absences) return 0;
    const pastBefore = options.pastBefore ?? '';
    const changed = await Promise.all(
      events
        .filter((event) => event.date && !event.deleting)
        .map((event) => {
          if (pastBefore && event.date < pastBefore) {
            if (!options.keepPastOpenInjury) return 0;
            const covered = !!unavailabilityReason(player, absences, event.date);
            return this.apply(event, player, startedAt, (existing) => keepPastOpenInjury(existing, covered));
          }
          const reason = this.allowedReason(player, unavailabilityReason(player, absences, event.date), startedAt);
          if (reason === 'skip') return 0;
          return this.apply(event, player, startedAt, (existing) => autoAbsenceRating(existing, reason));
        }),
    );
    return sum(changed);
  }

  /** null = nicht lesbar oder der Ablauf ist überholt (Abmelden, Teamwechsel). */
  private async readAbsences(player: Player, startedAt: string): Promise<readonly Absence[] | null> {
    if (!this.isCurrent(startedAt)) return null;
    try {
      const docs = await this.playerRecordsApi.readPlayerRecords(player.id, 'absences');
      return this.isCurrent(startedAt) ? docs.map((entry) => absenceFromDoc(entry.id, entry.data)) : null;
    } catch (error) {
      this.fail(error, startedAt);
      return null;
    }
  }

  /** Liest die Bewertung, berechnet die neue und schreibt sie, falls sich etwas ändert. Rückgabe: 1 = geändert. */
  private async apply(event: TeamEvent, player: Player, startedAt: string, decide: (existing: Rating | null) => Rating | null): Promise<number> {
    const current = () => this.isCurrent(startedAt);
    if (!current()) return 0;
    try {
      const ratingDoc = await this.ratingsApi.readRatingDoc(event.id, player.id);
      if (!current()) return 0;
      const next = decide(ratingDoc ? ratingFromDoc(ratingDoc) : null);
      if (!next) return 0;
      await this.ratingsApi.saveRating(event.id, player.id, docFromRating(next, { clearAuto: true }), ratingDoc, current);
      return 1;
    } catch (error) {
      // Termin inzwischen gelöscht (SCRUM-513): nichts vorzubelegen. Überholt: nicht mehr nachsehen.
      if (current() && (await this.writeErrors.isGone(event.id, error))) return 0;
      this.fail(error, startedAt);
      return 0;
    }
  }

  private fail(error: unknown, startedAt: string): void {
    console.error(error);
    if (!this.isCurrent(startedAt)) return; // keine Meldung beim neuen Team oder nach dem Abmelden
    this.sync.fail(`Abwesenheit konnte nicht in die Bewertung übernommen werden. ${authErrorMessage(errorCode(error), this.session.role())}`);
  }
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
