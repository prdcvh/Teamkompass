import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { FirebaseConnection } from './firebase-connection';
import { SERVER_TIME } from '../ratings/player-view';

export interface WriteOperation {
  readonly path: readonly string[];
  readonly data: Readonly<Record<string, unknown>>;
  readonly merge: boolean;
  /** Einzeln und nach allen anderen schreiben: Regeln, die viele andere Dokumente lesen (Lese-Limit je Vorgang). */
  readonly alone?: boolean;
}

/** Wie viele Einzel-Schreibvorgänge gleichzeitig laufen. */
const PARALLEL = 10;

/** Schreibt eine Liste von Dokumenten des Teams (`teams/{teamId}/…`) in Blöcken; nur für das Einspielen einer Sicherung. */
@Injectable({ providedIn: 'root' })
export class BackupApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);

  /**
   * Schreibt in Blöcken (Limit 500 je Schreibvorgang), danach die Einzel-Vorgänge (`alone`, z. B. Anstrengung/Befinden,
   * SCRUM-280: deren Regeln prüfen Event, Teilnahme und Spieler, das sprengt in großen Blöcken das Lese-Limit der Regeln).
   * Bricht ein Block ab, bleiben bereits geschriebene Blöcke bestehen.
   */
  async writeAll(operations: readonly WriteOperation[]): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, serverTimestamp, setDoc, writeBatch } = await import('firebase/firestore');
    const resolve = (data: Readonly<Record<string, unknown>>) =>
      Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value === SERVER_TIME ? serverTimestamp() : value]));
    const grouped = operations.filter((op) => !op.alone);
    const single = operations.filter((op) => op.alone);
    for (let offset = 0; offset < grouped.length; offset += 450) {
      const batch = writeBatch(db);
      for (const op of grouped.slice(offset, offset + 450)) {
        const ref = doc(db, 'teams', this.team.id(), ...op.path);
        if (op.merge) batch.set(ref, resolve(op.data), { merge: true });
        else batch.set(ref, resolve(op.data));
      }
      await batch.commit();
    }
    for (let offset = 0; offset < single.length; offset += PARALLEL) {
      await Promise.all(
        single.slice(offset, offset + PARALLEL).map((op) => {
          const ref = doc(db, 'teams', this.team.id(), ...op.path);
          return op.merge ? setDoc(ref, resolve(op.data), { merge: true }) : setDoc(ref, resolve(op.data));
        }),
      );
    }
  }
}
