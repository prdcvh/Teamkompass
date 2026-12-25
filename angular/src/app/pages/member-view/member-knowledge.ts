import { ChangeDetectionStrategy, Component, computed, inject, input, viewChild } from '@angular/core';
import { LearningService } from '../../core/learning/learning.service';
import type { Player } from '../../core/player/player';
import { PuzzleService } from '../../core/puzzles/puzzle.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { LearningPanel } from './learning-panel';
import { PuzzlePanel } from './puzzle-panel';

/**
 * Bereich „Wissen“ (SCRUM-328): Lernpfad und Situationsrätsel mit eigener Wertung. Beide zeigen ohne Inhalt nichts an;
 * als eigener Tab braucht die Seite dann einen Satz dazu.
 */
@Component({
  selector: 'tk-member-knowledge',
  imports: [Button, Card, EmptyState, LearningPanel, PuzzlePanel],
  template: `
    <tk-learning-panel [player]="player()" />
    <tk-puzzle-panel [player]="player()" />
    @switch (state()) {
      @case ('loading') {
        <p class="muted" role="status">Wissen wird geladen …</p>
      }
      @case ('error') {
        <div class="notice" role="alert">
          <p>{{ parent() ? 'Lernpfade und Rätsel' : 'Deine Lernpfade und Rätsel' }} lassen sich gerade nicht laden.</p>
          <button tkButton type="button" (click)="retry()">Erneut versuchen</button>
        </div>
      }
      @case ('empty') {
        <tk-card><tk-empty icon="book" text="Hier ist noch nichts. Lernpfade und Rätsel legt das Trainerteam an." /></tk-card>
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberKnowledge {
  readonly player = input.required<Player>();
  readonly parent = input(false);

  private readonly learning = inject(LearningService);
  private readonly puzzles = inject(PuzzleService);
  private readonly learningPanel = viewChild.required(LearningPanel);
  private readonly puzzlePanel = viewChild.required(PuzzlePanel);

  protected readonly state = computed<'filled' | 'loading' | 'error' | 'empty'>(() => {
    const loads = [this.learning.load(), this.puzzles.load()];
    if (loads.includes('error')) return 'error';
    if (this.learningPanel().filled() || this.puzzlePanel().filled()) return 'filled';
    return loads.some((load) => load === 'idle' || load === 'loading') ? 'loading' : 'empty';
  });

  protected retry(): void {
    if (this.learning.load() === 'error') this.learning.retry();
    if (this.puzzles.load() === 'error') this.puzzles.retry();
  }
}
