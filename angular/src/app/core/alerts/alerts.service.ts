import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { SessionService } from '../auth/session.service';
import { MaturityApi } from '../firebase/maturity.api';
import { PlayerRecordsApi } from '../firebase/player-records.api';
import { SelfReportsApi } from '../firebase/self-reports.api';
import { type MaturityInputs, maturityInputsFromDoc } from '../records/maturity';
import { type GrowthReview, growthReviewFromDoc } from '../records/growth-review';
import { isConsentRevoked } from '../player/player';
import { SquadService } from '../player/squad.service';
import { type WellnessEntry, wellnessFromDoc } from '../self-report/self-report';
import { WELLNESS_BASELINE_DAYS, WELLNESS_CURRENT_DAYS } from '../self-report/self-report-hints';
import { addDays, todayIso } from '../shared/dates';
import { TeamSettingsService } from '../team-settings/team-settings.service';
import { TeamService } from '../team/team.service';
import { RevokedExtraSessions } from './revoked-extra-sessions';
import { RevokedStoredHealth, type StoredHealthKind } from './revoked-stored-health';
import { ALERT_LOG_DAYS, type AlertAudience, type AlertPlayerData, type AlertResult, DEFAULT_ALERT_SWITCHES, evaluateAlerts } from './alert-rules';

/** So weit zurück wird das Befinden geladen: Protokollfenster + jüngste Antwort + Normalwert davor. */
export const ALERT_WELLNESS_DAYS = ALERT_LOG_DAYS + WELLNESS_CURRENT_DAYS + WELLNESS_BASELINE_DAYS;

const EMPTY: AlertResult = { hints: [], log: [] };

/** Nach einem Widerruf ohne Zeitfenster zu prüfen: Von diesen Sammlungen lädt die Startseite sonst nur die letzten Monate. */
const WINDOWED_KINDS: readonly StoredHealthKind[] = ['absences', 'measurements', 'wellness'];

/**
 * Hinweise der Wenn-dann-Regeln (SCRUM-195) für Trainer und Medizin. Nur diese beiden Rollen starten etwas; für
 * Spieler, Eltern und Scouts bleibt alles leer und es wird nichts abonniert.
 *
 * - Trainer: Teamauswertung (Bewertungen, Abwesenheiten, Messwerte, Belastung) aus dem {@link TeamService}, die
 *   Schalter aus den Teameinstellungen, dazu das Befinden aller Spieler (eigenes Abo je Spieler, nur die letzten
 *   {@link ALERT_WELLNESS_DAYS} Tage).
 * - Medizin: Kaderliste (ohne Spieler mit widerrufener Einwilligung, wie die Regeln es verlangen) und das Befinden.
 *   Bewertungen und Teameinstellungen darf Medizin nicht lesen: Sie bekommt nur die beiden Befindens-Regeln, immer
 *   eingeschaltet.
 * Ist das Befinden eines Spielers nicht lesbar, schweigen die Befindens-Regeln für ihn.
 * Nach einem Widerruf gilt nicht Lesbares nie als „nichts gespeichert“: Der Hinweis nennt, was nicht geprüft werden
 * konnte (SCRUM-500, Einheiten außerhalb des Teams: SCRUM-464). Auch ältere Einträge zählen (SCRUM-509).
 * - Trainer zusätzlich: die Trainerprüfungen „Wachstum und Belastung“ (SCRUM-257) je Spieler, damit ein geprüfter
 *   Hinweis nicht wieder erscheint. Nicht lesbar = keine Prüfung bekannt (der Wachstumshinweis bleibt sichtbar).
 */
@Injectable({ providedIn: 'root' })
export class AlertsService {
  private readonly session = inject(SessionService);
  private readonly team = inject(TeamService);
  private readonly squad = inject(SquadService);
  private readonly settings = inject(TeamSettingsService);
  private readonly api = inject(SelfReportsApi);
  private readonly recordsApi = inject(PlayerRecordsApi);
  private readonly maturityApi = inject(MaturityApi);
  private readonly revokedExtra = inject(RevokedExtraSessions);
  private readonly revokedStored = inject(RevokedStoredHealth);

  readonly active = signal(false);
  readonly audience = computed<AlertAudience | null>(() => {
    const role = this.session.role();
    return role === 'trainer' || role === 'physio' ? role : null;
  });
  /** Befinden je Spieler (fehlt, solange nicht geladen oder nicht lesbar). */
  private readonly wellness = signal<ReadonlyMap<string, readonly WellnessEntry[]>>(new Map());
  private readonly failed = signal<ReadonlySet<string>>(new Set());
  /** Trainerprüfungen je Spieler (nur Trainer); ein Eintrag heißt: Antwort da, `null` = nicht prüfbar. */
  private readonly reviews = signal<ReadonlyMap<string, readonly GrowthReview[] | null>>(new Map());

  /**
   * Reife-Kompass-Angaben je Spieler mit widerrufener Einwilligung (SCRUM-304, nur Trainer; Medizin darf das Dokument
   * nicht lesen). Ein Eintrag heißt: Antwort da, `null` = nicht prüfbar.
   */
  private readonly maturity = signal<ReadonlyMap<string, MaturityInputs | null>>(new Map());

  readonly ready = computed(() => {
    if (!this.active()) return false;
    const audience = this.audience();
    // Trainer: erst rechnen, wenn die Schalter da sind (sonst blitzen ausgeschaltete Regeln kurz auf); bei Ladefehler gilt der Standard.
    const base = audience === 'trainer' ? this.team.ready() && ['ready', 'error'].includes(this.settings.load()) : this.squad.load() === 'ready';
    // Jeder Spieler braucht eine erste Antwort (Befinden geladen oder nicht lesbar), sonst fehlen Hinweise kurz.
    const wellness = this.wellness();
    const failed = this.failed();
    const reviews = this.reviews();
    const maturity = this.maturity();
    const extra = this.revokedExtra.counts();
    return (
      base &&
      this.squad
        .players()
        .every(
          (player) =>
            (wellness.has(player.id) || failed.has(player.id)) &&
            (audience !== 'trainer' || (reviews.has(player.id) && (player.consentStatus !== 'revoked' ||
              (maturity.has(player.id) && extra.has(player.id) && WINDOWED_KINDS.every((kind) => this.revokedStored.answer(player.id, kind) !== undefined))))),
        )
    );
  });
  /** Befinden mindestens eines Spielers nicht lesbar (Hinweis in der Anzeige). */
  readonly incomplete = computed(() => this.failed().size > 0);

  /**
   * Einheiten außerhalb des Teams (SCRUM-463) mindestens eines Spielers nicht lesbar: Seine Belastungs-Hinweise zählen nur
   * Termine dieses Teams, ein Sprung kann also fehlen. Bei widerrufener Einwilligung zählen sie ohnehin nicht.
   */
  readonly loadIncomplete = computed(() => {
    const switches = this.settings.alertSwitches();
    return (
      this.audience() === 'trainer' &&
      this.ready() &&
      (switches.loadSpike || switches.growthLoad) &&
      this.team.data().some(({ player, extraSessions }) => !extraSessions && !isConsentRevoked(player))
    );
  });

  readonly result = computed<AlertResult>(() => {
    const audience = this.audience();
    if (!audience || !this.ready()) return EMPTY;
    const wellness = this.wellness();
    const today = todayIso();
    if (audience === 'trainer') {
      const reviews = this.reviews();
      const maturity = this.maturity();
      const players: AlertPlayerData[] = this.team.data().map((entry) => ({
        ...entry,
        wellness: wellness.get(entry.player.id) ?? null,
        growthReviews: reviews.get(entry.player.id) ?? null,
        maturity: maturity.get(entry.player.id) ?? null,
        storedExtraSessions: this.revokedExtra.counts().get(entry.player.id),
        storedHealth: WINDOWED_KINDS.some((kind) => this.revokedStored.answer(entry.player.id, kind) === true),
        uncheckedHealth: isConsentRevoked(entry.player) ? this.uncheckedHealth(entry.player.id) : [],
      }));
      return evaluateAlerts(players, this.team.events(), this.settings.alertSwitches(), 'trainer', today);
    }
    const players: AlertPlayerData[] = this.squad.players().map((player) => ({ player, items: null, absences: [], measurements: [], wellness: wellness.get(player.id) ?? null }));
    return evaluateAlerts(players, [], DEFAULT_ALERT_SWITCHES, 'physio', today);
  });

  /** Nach einem Widerruf: was nicht geprüft werden konnte (Wortlaut im Hinweis). */
  private uncheckedHealth(playerId: string): string[] {
    return [
      this.maturity().get(playerId) === null ? 'Angaben für den Reife-Kompass' : '',
      this.reviews().get(playerId) === null ? 'Prüfungen „Wachstum und Belastung“' : '',
      this.revokedStored.answer(playerId, 'absences') === null ? 'Abwesenheiten' : '',
      this.revokedStored.answer(playerId, 'measurements') === null ? 'Messwerte' : '',
      this.revokedStored.answer(playerId, 'wellness') === null ? 'Befinden-Angaben' : '',
    ].filter(Boolean);
  }

  private readonly unsubscribers = new Map<string, () => void>();
  /** Abos, deren Start (Promise) noch läuft. */
  private readonly opening = new Set<string>();
  private readonly reviewUnsubscribers = new Map<string, () => void>();
  private readonly reviewOpening = new Set<string>();
  private readonly maturityUnsubscribers = new Map<string, () => void>();
  private readonly maturityOpening = new Set<string>();
  private generation = 0;
  private lastAudience: AlertAudience | null = null;

  constructor() {
    effect(() => {
      const ids = this.active() && this.audience() ? this.squad.players().map((player) => player.id) : [];
      untracked(() => this.reconcile(ids));
    });
    effect(() => {
      const ids = this.active() && this.audience() === 'trainer' ? this.squad.players().map((player) => player.id) : [];
      untracked(() => this.reconcileReviews(ids));
    });
    effect(() => {
      const ids =
        this.active() && this.audience() === 'trainer' ? this.squad.players().filter((player) => player.consentStatus === 'revoked').map((player) => player.id) : [];
      untracked(() => {
        this.reconcileMaturity(ids);
        this.revokedExtra.reconcile(ids);
        this.revokedStored.reconcile(ids, WINDOWED_KINDS);
      });
    });
    // Abmelden oder Rollenwechsel (anderes Team): nichts darf im Speicher bleiben.
    effect(() => {
      const audience = this.audience();
      untracked(() => {
        if (audience !== this.lastAudience && (audience === null || this.lastAudience !== null)) this.stop();
        this.lastAudience = audience;
      });
    });
  }

  start(): void {
    const audience = this.audience();
    if (this.active() || !audience) return;
    this.generation += 1;
    this.active.set(true);
    if (audience === 'trainer') {
      this.team.start();
      this.settings.start();
    } else {
      this.squad.start();
    }
  }

  stop(): void {
    this.generation += 1;
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers.clear();
    this.opening.clear();
    this.reviewUnsubscribers.forEach((unsubscribe) => unsubscribe());
    this.reviewUnsubscribers.clear();
    this.reviewOpening.clear();
    this.maturityUnsubscribers.forEach((unsubscribe) => unsubscribe());
    this.maturityUnsubscribers.clear();
    this.maturityOpening.clear();
    this.active.set(false);
    this.wellness.set(new Map());
    this.failed.set(new Set());
    this.reviews.set(new Map());
    this.maturity.set(new Map());
    this.revokedExtra.reconcile([]);
    this.revokedStored.reconcile([], []);
  }

  /** Reife-Kompass-Angaben der Spieler mit widerrufener Einwilligung abonnieren (nur Trainer). Fehler oder nur leer aus dem Zwischenspeicher: nicht prüfbar. */
  private reconcileMaturity(ids: readonly string[]): void {
    const keep = new Set(ids);
    for (const [id, unsubscribe] of this.maturityUnsubscribers) {
      if (keep.has(id)) continue;
      unsubscribe();
      this.maturityUnsubscribers.delete(id);
    }
    this.maturity.update((map) => {
      const stale = [...map.keys()].filter((id) => !keep.has(id));
      return stale.length === 0 ? map : new Map([...map].filter(([id]) => keep.has(id)));
    });
    const generation = this.generation;
    for (const playerId of ids) {
      if (this.maturityUnsubscribers.has(playerId) || this.maturityOpening.has(playerId)) continue;
      this.maturityOpening.add(playerId);
      const fail = (error: unknown) => {
        if (generation !== this.generation) return;
        console.warn('Reife-Kompass-Angaben für die Hinweise nicht lesbar', error);
        this.maturity.update((map) => new Map(map).set(playerId, null));
      };
      this.maturityApi
        .watchMaturity(
          playerId,
          (data, meta) => {
            if (generation !== this.generation) return;
            // Leer aus dem Zwischenspeicher heißt nicht „nichts gespeichert“ (wie bei den Einheiten, SCRUM-464).
            this.maturity.update((map) => new Map(map).set(playerId, !data && meta.fromCache ? null : maturityInputsFromDoc(data)));
          },
          fail,
        )
        .then((unsubscribe) => {
          if (generation === this.generation) this.maturityOpening.delete(playerId);
          if (generation !== this.generation || !keepNow(this.squad.players().filter((player) => player.consentStatus === 'revoked'), playerId)) unsubscribe();
          else this.maturityUnsubscribers.set(playerId, unsubscribe);
        })
        .catch((error) => {
          if (generation === this.generation) this.maturityOpening.delete(playerId);
          fail(error);
        });
    }
  }

  /** Trainerprüfungen je Spieler abonnieren (nur Trainer). Fehler oder nur leer aus dem Zwischenspeicher: nicht prüfbar. */
  private reconcileReviews(ids: readonly string[]): void {
    const keep = new Set(ids);
    for (const [id, unsubscribe] of this.reviewUnsubscribers) {
      if (keep.has(id)) continue;
      unsubscribe();
      this.reviewUnsubscribers.delete(id);
      this.reviews.update((map) => without(map, id));
    }
    const generation = this.generation;
    for (const playerId of ids) {
      if (this.reviewUnsubscribers.has(playerId) || this.reviewOpening.has(playerId)) continue;
      this.reviewOpening.add(playerId);
      const fail = (error: unknown) => {
        if (generation !== this.generation) return;
        console.warn('Prüfungen Wachstum und Belastung nicht lesbar', error);
        this.reviews.update((map) => new Map(map).set(playerId, null));
      };
      this.recordsApi
        .watchPlayerRecords(
          playerId,
          'growthReviews',
          (docs, meta) => {
            if (generation !== this.generation) return;
            const list = docs.map((entry) => growthReviewFromDoc(entry.id, entry.data)).filter((entry): entry is GrowthReview => entry !== null);
            this.reviews.update((map) => new Map(map).set(playerId, docs.length === 0 && meta.fromCache ? null : list));
          },
          fail,
        )
        .then((unsubscribe) => {
          if (generation === this.generation) this.reviewOpening.delete(playerId);
          if (generation !== this.generation || !keepNow(this.squad.players(), playerId)) unsubscribe();
          else this.reviewUnsubscribers.set(playerId, unsubscribe);
        })
        .catch((error) => {
          if (generation === this.generation) this.reviewOpening.delete(playerId);
          fail(error);
        });
    }
  }

  private reconcile(ids: readonly string[]): void {
    const keep = new Set(ids);
    for (const [id, unsubscribe] of this.unsubscribers) {
      if (keep.has(id)) continue;
      unsubscribe();
      this.unsubscribers.delete(id);
      this.wellness.update((map) => without(map, id));
      this.failed.update((set) => withoutKey(set, id));
    }
    const generation = this.generation;
    for (const id of ids) {
      if (this.unsubscribers.has(id) || this.opening.has(id)) continue;
      this.opening.add(id);
      const since = addDays(todayIso(), -ALERT_WELLNESS_DAYS);
      this.api
        .watchSelfReports(
          id,
          'wellness',
          (docs) => {
            if (generation !== this.generation) return;
            this.wellness.update((map) => new Map(map).set(id, docs.map((entry) => wellnessFromDoc(entry.id, entry.data))));
            this.failed.update((set) => withoutKey(set, id));
          },
          (error) => {
            if (generation !== this.generation) return;
            console.warn('Befinden für die Hinweise nicht lesbar', error);
            this.wellness.update((map) => without(map, id));
            this.failed.update((set) => new Set(set).add(id));
          },
          since,
        )
        .then((unsubscribe) => {
          if (generation === this.generation) this.opening.delete(id);
          if (generation !== this.generation || !keepNow(this.squad.players(), id)) {
            unsubscribe();
            if (generation === this.generation) this.wellness.update((map) => without(map, id));
          } else this.unsubscribers.set(id, unsubscribe);
        })
        .catch((error) => {
          if (generation !== this.generation) return;
          this.opening.delete(id);
          console.warn('Befinden für die Hinweise nicht lesbar', error);
          this.failed.update((set) => new Set(set).add(id));
        });
    }
  }
}

const keepNow = (players: readonly { id: string }[], id: string) => players.some((player) => player.id === id);

function without<V>(map: ReadonlyMap<string, V>, key: string): ReadonlyMap<string, V> {
  const next = new Map(map);
  next.delete(key);
  return next;
}

function withoutKey(set: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(set);
  next.delete(key);
  return next;
}
