import { Injectable, computed, inject, signal } from '@angular/core';
import { HapticsService } from '../../core/device/haptics.service';
import { DOUBLE_TAP_MS, type LiveChange, UNDO_VISIBLE_MS, addSessionDelta, createTapGuard, feedbackText, popChange, pushChange, undoLabel } from '../../core/live/live';
import { SquadService } from '../../core/player/squad.service';
import { RatingsService } from '../../core/ratings/ratings.service';

/**
 * Punkte-Tipps einer Live-Sitzung (SCRUM-215/217, für Teams SCRUM-561): Doppeltipp-Schutz, Rückgängig-Stapel, Rückmeldung und
 * Summen für die Zusammenfassung. Lebt so lange wie die Seite; die Punkte selbst speichert der RatingsService.
 */
@Injectable()
export class LiveSession {
  private readonly ratings = inject(RatingsService);
  private readonly squad = inject(SquadService);
  private readonly haptics = inject(HapticsService);

  /** In dieser Sitzung vergebene Punkte je Spieler (alle Tipps, Rücknahmen und Korrekturen). */
  readonly deltas = signal<ReadonlyMap<string, number>>(new Map());
  private readonly undoStack = signal<LiveChange[]>([]);
  /** Rückmeldung zum letzten Tipp: `text` wird vorgelesen („Max +2 → 7“), unten steht dazu kurz der Rückgängig-Knopf. */
  readonly feedback = signal<{ text: string; direction: 1 | -1; undone: boolean } | null>(null);
  readonly undoOffer = computed(() => {
    const change = this.undoStack().at(-1);
    return this.feedback() && change ? { text: undoLabel(change), direction: change.delta < 0 ? -1 : 1 } : null;
  });
  private feedbackTimer: ReturnType<typeof setTimeout> | undefined;
  readonly tapGuard = createTapGuard();
  /** Wann sich zuletzt verschoben hat, was unter dem Finger liegt (Suche auf/zu/geleert, Team dazu/weg, Spieler gewechselt). */
  private rearrangedAt = -Infinity;

  rearranged(): void {
    this.rearrangedAt = Date.now();
  }

  /** Ein nachprellender Tipp träfe die Karte, die jetzt zufällig unter dem Finger liegt. */
  private justRearranged(): boolean {
    const since = Date.now() - this.rearrangedAt;
    return since >= 0 && since < DOUBLE_TAP_MS;
  }

  /** Vergibt Punkte. Ein Team-Tipp ist EINE Änderung und merkt sich genau die Spieler, die ihn bekommen. false = nichts passiert. */
  give(change: LiveChange): boolean {
    if (this.justRearranged()) return false;
    const direction = change.delta < 0 ? -1 : 1;
    if (!this.tapGuard(`${change.teamId ?? change.playerIds[0]}:${direction}`, Date.now())) return false; // Prellen: zählt nur einmal
    if (!this.apply(change.playerIds, change.delta)) return false;
    this.undoStack.update((stack) => pushChange(stack, change));
    this.show(feedbackText(change, this.ratings.pointsFor(change.playerIds[0])), direction);
    return true;
  }

  /** Nimmt die letzte Änderung zurück (wiederholt: Schritt für Schritt weiter zurück). Rückgabe: was zurückgenommen wurde. */
  undo(): LiveChange | null {
    if (this.justRearranged() || !this.tapGuard('undo', Date.now())) return null;
    const { change, rest } = popChange(this.undoStack());
    if (!change) return null;
    // Wer seitdem ganz gelöscht wurde, hat keine Punkte mehr: Ein Eintrag für ihn bliebe nur als Rest liegen.
    const known = new Set(this.squad.players().map((player) => player.id));
    const playerIds = change.playerIds.filter((id) => known.has(id));
    if (playerIds.length > 0 && !this.apply(playerIds, -change.delta)) return null;
    this.undoStack.set(rest);
    const undone = { ...change, playerIds };
    this.show(`Zurückgenommen: ${feedbackText(undone, this.ratings.pointsFor(change.playerIds[0]))}`, change.delta < 0 ? 1 : -1, true);
    return undone;
  }

  /** Punktzahl in der Zusammenfassung korrigieren (wie in der Bewertung: ganze Zahl, auch negativ). */
  correct(id: string, value: string): void {
    const before = this.ratings.pointsFor(id);
    if (this.ratings.setPoints(id, value)) this.count([id], this.ratings.pointsFor(id) - before);
  }

  hideFeedback(): void {
    clearTimeout(this.feedbackTimer);
    this.feedback.set(null);
  }

  /** Anderer Termin: Stapel und Summen gehören zum alten. */
  reset(): void {
    this.hideFeedback();
    this.undoStack.set([]);
    this.deltas.set(new Map());
  }

  private apply(playerIds: readonly string[], delta: number): boolean {
    if (!this.ratings.addPointsToAll(playerIds, delta)) return false;
    this.count(playerIds, delta);
    return true;
  }

  private count(playerIds: readonly string[], delta: number): void {
    this.deltas.update((map) => playerIds.reduce<ReadonlyMap<string, number>>((all, id) => addSessionDelta(all, id, delta), map));
  }

  private show(text: string, direction: 1 | -1, undone = false): void {
    this.feedback.set({ text, direction, undone });
    clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => this.feedback.set(null), UNDO_VISIBLE_MS);
    this.haptics.play('tap');
  }
}
