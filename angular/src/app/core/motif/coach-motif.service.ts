import { Injectable, InjectionToken, inject } from '@angular/core';
import { COACH_IMAGES, type CoachImage, type CoachMotif, type CoachMotifState, coachMotifKind, pickCoachImage } from './coach-motif';

/** Zufallsquelle der Bildauswahl (0 bis unter 1); Tests setzen eine feste Folge ein. */
export const COACH_RANDOM = new InjectionToken<() => number>('COACH_RANDOM', { providedIn: 'root', factory: () => () => Math.random() });

/**
 * Wählt je Karte ein zufälliges Motiv (SCRUM-486) und merkt es sich, solange die App läuft: Erneutes Zeichnen, neue Daten
 * oder ein Seitenwechsel tauschen das Bild nicht, erst das nächste Öffnen oder Neuladen. Nichts wird auf dem Gerät
 * gespeichert.
 *
 * Aufruf: `computed(() => motifs.motif('start-naechster-termin', { eventType: next()?.type ?? null }))`. Der erste Wert
 * benennt die Karte; bei gleichem Anlass liefert derselbe Name dasselbe Objekt.
 */
@Injectable({ providedIn: 'root' })
export class CoachMotifService {
  private readonly random = inject(COACH_RANDOM);
  private readonly chosen = new Map<string, CoachMotif>();
  /** Zuletzt vergebenes Bild je Pool, damit zwei Karten nacheinander nicht dasselbe bekommen. */
  private readonly last = new Map<readonly CoachImage[], CoachImage>();

  motif(card: string, state: CoachMotifState): CoachMotif {
    const kind = coachMotifKind(state);
    const key = `${kind}:${card}`;
    let motif = this.chosen.get(key);
    if (!motif) {
      const pool = COACH_IMAGES[kind];
      const image = pickCoachImage(pool, this.random, this.last.get(pool));
      if (image) this.last.set(pool, image);
      motif = { kind, image };
      this.chosen.set(key, motif);
    }
    return motif;
  }
}
