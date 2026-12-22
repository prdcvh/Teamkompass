import { Injectable, inject, signal } from '@angular/core';
import { ExtraSessionsApi } from '../firebase/extra-sessions.api';

/**
 * Wie viele zusätzliche Einheiten (SCRUM-274) bei Spielern mit widerrufener Einwilligung noch gespeichert sind
 * (SCRUM-464, nur Trainer). Alle Einheiten, ohne Zeitfenster: Die Teamauswertung lädt nur die letzten Monate, ältere
 * Einträge blieben sonst unbemerkt. Behalten wird nur die Anzahl, kein Inhalt (nach dem Widerruf nicht anzeigen).
 */
@Injectable({ providedIn: 'root' })
export class RevokedExtraSessions {
  private readonly api = inject(ExtraSessionsApi);

  /** Je Spieler: Anzahl, oder `null` = nicht prüfbar. Fehlt, solange noch keine Antwort da ist. */
  readonly counts = signal<ReadonlyMap<string, number | null>>(new Map());
  /** Laufende (oder gerade startende) Abos; jedes hat ein eigenes Objekt, damit späte Antworten erkannt werden. */
  private readonly watches = new Map<string, { stop?: () => void }>();

  /** Genau diese Spieler abonnieren (leer = alles beenden und verwerfen). */
  reconcile(ids: readonly string[]): void {
    const keep = new Set(ids);
    for (const [id, watch] of this.watches) {
      if (keep.has(id)) continue;
      watch.stop?.();
      this.watches.delete(id);
      this.counts.update((map) => new Map([...map].filter(([key]) => key !== id)));
    }
    for (const id of ids) if (!this.watches.has(id)) this.watch(id);
  }

  private watch(playerId: string): void {
    const watch: { stop?: () => void } = {};
    this.watches.set(playerId, watch);
    const current = () => this.watches.get(playerId) === watch;
    const set = (count: number | null) => {
      if (current()) this.counts.update((map) => new Map(map).set(playerId, count));
    };
    const fail = (error: unknown) => {
      console.warn('Zusätzliche Einheiten für die Hinweise nicht lesbar', error);
      set(null);
    };
    this.api
      // Leer aus dem Zwischenspeicher heißt nicht „nichts gespeichert“, sondern noch nicht geprüft.
      .watchExtraSessions(playerId, (docs, meta) => set(docs.length === 0 && meta.fromCache ? null : docs.length), fail)
      .then((stop) => {
        if (current()) watch.stop = stop;
        else stop();
      })
      .catch(fail);
  }
}
