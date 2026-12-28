import { ChangeDetectionStrategy, Component, afterRenderEffect, computed, inject, input, signal, viewChild } from '@angular/core';
import { KnowledgeService } from '../../core/knowledge/knowledge.service';
import { LearningService } from '../../core/learning/learning.service';
import type { Player } from '../../core/player/player';
import { PuzzleService } from '../../core/puzzles/puzzle.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { LearningPanel } from './learning-panel';
import { MemberLibrary } from './member-library';
import { PuzzlePanel } from './puzzle-panel';

/**
 * Bereich „Wissen“ (SCRUM-328): Lernpfad, Situationsrätsel mit eigener Wertung und freigegebenes Material samt Glossar
 * (SCRUM-366). Alle zeigen ohne Inhalt nichts an; als eigener Tab braucht die Seite dann einen Satz dazu.
 */
@Component({
  selector: 'tk-member-knowledge',
  imports: [Button, Card, EmptyState, LearningPanel, MemberLibrary, PuzzlePanel],
  template: `
    <tk-member-library [alone]="alone()" />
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
        <tk-card><tk-empty icon="book" text="Hier ist noch nichts. Material, Lernpfade und Rätsel legt das Trainerteam an." /></tk-card>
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
  private readonly knowledge = inject(KnowledgeService);
  private readonly learningPanel = viewChild.required(LearningPanel);
  private readonly puzzlePanel = viewChild.required(PuzzlePanel);

  /** Weder Lernpfad noch Rätsel (fertig geladen): Dann steht das Material gleich offen da. */
  protected readonly alone = signal(false);

  constructor() {
    // Erst nach dem Aufbau: Das Material steht im Template vor den beiden Bereichen, deren Eingaben vorher noch fehlen.
    afterRenderEffect(() => {
      const settled = ![this.learning.load(), this.puzzles.load()].some((load) => load === 'idle' || load === 'loading');
      this.alone.set(settled && !this.learningPanel().filled() && !this.puzzlePanel().filled());
    });
  }

  protected readonly state = computed<'filled' | 'loading' | 'error' | 'empty'>(() => {
    const loads = [this.learning.load(), this.puzzles.load()];
    if (loads.includes('error')) return 'error';
    const library = this.knowledge.load();
    // Ein Fehler beim Material steht dort selbst; „Hier ist noch nichts“ wäre dann falsch.
    if (this.learningPanel().filled() || this.puzzlePanel().filled() || this.knowledge.entries().length > 0 || library === 'error') return 'filled';
    return [...loads, library].some((load) => load === 'idle' || load === 'loading') ? 'loading' : 'empty';
  });

  protected retry(): void {
    if (this.learning.load() === 'error') this.learning.retry();
    if (this.puzzles.load() === 'error') this.puzzles.retry();
  }
}
