import { Injectable, type OnDestroy, inject, signal } from '@angular/core';
import { PlayerRecordsApi } from '../firebase/player-records.api';

export type ObservationKind = 'behaviorObservations' | 'competenceObservations';
export const OBSERVATION_KINDS: readonly ObservationKind[] = ['behaviorObservations', 'competenceObservations'];
const LABELS: Readonly<Record<ObservationKind, string>> = { behaviorObservations: 'Verhaltensbeobachtungen', competenceObservations: 'Kompetenzbeobachtungen' };

/** `error` = nicht lesbar; `fromCache` = noch nicht vom Server bestätigt. */
interface Stored {
  readonly ids: readonly string[];
  readonly fromCache: boolean;
  readonly error: boolean;
}

/**
 * Noch gespeicherte Beobachtungen zu Verhalten und Kompetenzen EINES Spielers mit widerrufener Einwilligung (SCRUM-579,
 * nur Trainer), für die Aufgabe „prüfen und löschen“. Behalten werden nur die Dokument-IDs, kein Inhalt. Bewusst ohne
 * die Dienste der Profilkarten: die zeigen nur lesbare Einträge, gelöscht werden müssen alle.
 */
@Injectable()
export class RevokedObservations implements OnDestroy {
  private readonly records = inject(PlayerRecordsApi);

  private readonly playerId = signal<string | null>(null);
  private readonly stored = signal<ReadonlyMap<ObservationKind, Stored>>(new Map());
  private unsubscribers: (() => void)[] = [];
  private generation = 0;

  /** Beide Sammlungen dieses Spielers beobachten (null = alles beenden und verwerfen). */
  start(playerId: string | null): void {
    if (playerId === this.playerId()) return;
    const generation = ++this.generation;
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = [];
    this.stored.set(new Map());
    this.playerId.set(playerId);
    if (playerId === null) return;
    const set = (kind: ObservationKind, value: Stored) => {
      if (generation === this.generation) this.stored.update((map) => new Map(map).set(kind, value));
    };
    for (const kind of OBSERVATION_KINDS) {
      const fail = (error: unknown) => {
        console.warn(`${LABELS[kind]} nicht lesbar`, error);
        set(kind, { ids: [], fromCache: false, error: true });
      };
      this.records
        .watchPlayerRecords(playerId, kind, (docs, meta) => set(kind, { ids: docs.map((entry) => entry.id), fromCache: meta.fromCache, error: false }), fail)
        .then((unsubscribe) => {
          if (generation === this.generation) this.unsubscribers.push(unsubscribe);
          else unsubscribe();
        })
        .catch(fail);
    }
  }

  /** Beide Sammlungen haben für diesen Spieler geantwortet? */
  loaded(playerId: string): boolean {
    return this.playerId() === playerId && OBSERVATION_KINDS.every((kind) => this.stored().has(kind));
  }

  count(playerId: string, kind: ObservationKind): number {
    return this.playerId() === playerId ? (this.stored().get(kind)?.ids.length ?? 0) : 0;
  }

  /** Vom Server bestätigt: in beiden Sammlungen liegt nichts mehr. */
  allEmpty(playerId: string): boolean {
    return (
      this.playerId() === playerId &&
      OBSERVATION_KINDS.every((kind) => {
        const entry = this.stored().get(kind);
        return !!entry && !entry.error && !entry.fromCache && entry.ids.length === 0;
      })
    );
  }

  /** Nicht prüfbar (nicht lesbar oder leer nur aus dem Zwischenspeicher): Namen für die Anzeige. */
  unchecked(playerId: string): string[] {
    if (this.playerId() !== playerId) return [];
    return OBSERVATION_KINDS.filter((kind) => {
      const entry = this.stored().get(kind);
      return !!entry && (entry.error || (entry.fromCache && entry.ids.length === 0));
    }).map((kind) => LABELS[kind]);
  }

  /** Alle Einträge einer Sammlung löschen (nach Rückfrage); `false` = nicht (vollständig) gelöscht. */
  async removeAll(kind: ObservationKind): Promise<boolean> {
    const playerId = this.playerId();
    if (playerId === null) return false;
    try {
      await this.records.deletePlayerRecords(playerId, kind, this.stored().get(kind)?.ids ?? []);
      return true;
    } catch (error) {
      console.error(error);
      return false;
    }
  }

  ngOnDestroy(): void {
    this.start(null);
  }
}
