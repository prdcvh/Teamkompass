import { Injectable, inject } from '@angular/core';
import { CurrentTeam } from '../team/current-team.service';
import { eventBlocks, ruleReadKey } from './event-blocks';
import { FirebaseConnection } from './firebase-connection';
import { SERVER_TIME } from '../ratings/player-view';

export interface WriteOperation {
  readonly path: readonly string[];
  readonly data: Readonly<Record<string, unknown>>;
  readonly merge: boolean;
  /** Einzeln und nach allen anderen schreiben: Regeln, die viele andere Dokumente lesen (Lese-Limit je Vorgang). */
  readonly alone?: boolean;
  /** Vorgänge mit gleichem Wert gehen gemeinsam in einen eigenen Schreibvorgang (Rätsel und Lösung, SCRUM-576). */
  readonly together?: string;
}

/** Wie viele Einzel-Schreibvorgänge gleichzeitig laufen. */
const PARALLEL = 10;

const hasServerTime = (value: unknown): value is Readonly<Record<string, unknown>> => !!value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).includes(SERVER_TIME);

/** Schreibt eine Liste von Dokumenten des Teams (`teams/{teamId}/…`) in Blöcken; nur für das Einspielen einer Sicherung. */
@Injectable({ providedIn: 'root' })
export class BackupApi {
  private readonly connection = inject(FirebaseConnection);
  private readonly team = inject(CurrentTeam);

  /**
   * Schreibt in Blöcken (Limit 500 je Schreibvorgang, nur wenige Termine und Spieler je Block, SCRUM-513, SCRUM-578), danach die Einzel-Vorgänge (`alone`, z. B. Beobachtungen,
   * SCRUM-411: deren Regeln prüfen Spieler, Förderplan und Termin, das sprengt in großen Blöcken das Lese-Limit der Regeln).
   * Bricht ein Block ab, bleiben bereits geschriebene Blöcke bestehen.
   */
  async writeAll(operations: readonly WriteOperation[]): Promise<void> {
    const { db } = await this.connection.get();
    const { doc, serverTimestamp, setDoc, writeBatch } = await import('firebase/firestore');
    // Platzhalter für die Server-Zeit, auch eine Ebene tiefer (Bestätigung einer Messung: `review.at`, SCRUM-493). Andere
    // Objekte (z. B. gespeicherte Zeitstempel) bleiben, wie sie sind.
    const resolve = (data: Readonly<Record<string, unknown>>): Record<string, unknown> =>
      Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value === SERVER_TIME ? serverTimestamp() : hasServerTime(value) ? resolve(value) : value]));
    const grouped = operations.filter((op) => !op.alone && !op.together);
    const single = operations.filter((op) => op.alone);
    // Eigene Gruppen nie teilen und nicht mit anderen mischen: ihre Regeln lesen weitere Dokumente (Lese-Limit je Vorgang).
    const groups = new Map<string, WriteOperation[]>();
    for (const op of operations) if (op.together) groups.set(op.together, [...(groups.get(op.together) ?? []), op]);
    for (const block of [...eventBlocks(grouped, (op) => ruleReadKey(op.path), 450), ...groups.values()]) {
      const batch = writeBatch(db);
      for (const op of block) {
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
