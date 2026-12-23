import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, untracked } from '@angular/core';
import { SessionService } from '../../core/auth/session.service';
import type { Player } from '../../core/player/player';
import { BLOCK_TEXTS, SELF_ANSWER_LABELS, SELF_STATEMENTS, selfAssessmentBlock } from '../../core/self-assessment/self-assessment';
import { SelfAssessmentsService } from '../../core/self-assessment/self-assessments.service';
import { formatDate, todayIso } from '../../core/shared/dates';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { InfoButton } from '../../ui/info-button/info-button';
import { SectionHead, type SectionStatusKind } from '../../ui/section-head/section-head';
import { SelfAssessmentRemoval } from './self-assessment-removal';

/**
 * „Selbsteinschätzung des Spielers“ im Trainerprofil (SCRUM-406): eigene Karte, getrennt von den Beobachtungen, nur lesend.
 * Ohne Einwilligung oder unter 12 Jahren zeigt sie keine Antworten, sondern nur, ob noch welche zu löschen sind.
 */
@Component({
  selector: 'tk-self-assessment-card',
  imports: [Button, Card, InfoButton, SectionHead, SelfAssessmentRemoval],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (trainer()) {
      <tk-card [class.tk-compact]="emptyStatus() !== ''">
        <section class="sac" data-testid="self-assessment-card" aria-labelledby="sac-title">
          <!-- Ohne Antworten nur die Statuszeile, Erklärung auf Abruf (SCRUM-482). -->
          <tk-section-head heading="Selbsteinschätzung des Spielers" headingId="sac-title" [kind]="emptyKind()" [status]="emptyStatus()">
            <tk-info topic="Was ist die Selbsteinschätzung?">
              <p>
                Eigene, freiwillige Angaben – keine Trainerbeobachtung. Sie fließen nirgends ein: nicht in Noten, Ranglisten, Berichte oder PDFs. Sichtbar für Trainer und den Spieler. Eltern sehen sie nur, wenn sie den Zugang des Spielers mitbenutzen.
              </p>
            </tk-info>
          </tk-section-head>
          @if (blockText()) {
            <tk-self-assessment-removal [player]="player()" />
          } @else {
            @switch (service.state()) {
              @case ('ready') {
                @if (rows().length > 0) {
                  <p class="muted">Eigene Angaben des Spielers, keine Trainerbeobachtung. Sichtbar für Trainer und den Spieler.</p>
                  <ul>
                    @for (row of rows(); track row.id) {
                      <li [attr.data-testid]="'self-' + row.id">
                        <strong>{{ row.label }}</strong>
                        <span>„{{ row.text }}“ – <b>{{ row.answer }}</b></span>
                        @if (row.date) { <small class="muted">Antwort vom {{ row.date }}</small> }
                      </li>
                    }
                  </ul>
                  @if (rows().length < total) {
                    <p class="muted">Die übrigen Sätze hat der Spieler nicht beantwortet. Das ist in Ordnung.</p>
                  }
                }
              }
              @case ('error') {
                <p class="error" role="alert">{{ service.error() }}</p>
                <div class="actions"><button tkButton size="sm" type="button" (click)="retry()">Erneut versuchen</button></div>
              }
              @default {
                <p class="muted" role="status">Wird geladen …</p>
              }
            }
          }
        </section>
      </tk-card>
    }
  `,
})
export class SelfAssessmentCard {
  protected readonly service = inject(SelfAssessmentsService);
  private readonly session = inject(SessionService);

  readonly player = input.required<Player>();

  protected readonly trainer = computed(() => this.session.role() === 'trainer');
  protected readonly total = SELF_STATEMENTS.length;
  private readonly block = computed(() => selfAssessmentBlock(this.player()));
  protected readonly blockText = computed(() => {
    const block = this.block();
    return block ? BLOCK_TEXTS[block] : '';
  });
  /** Fehlende Einwilligung, fehlendes Geburtsdatum und „zu jung“ sind etwas anderes als „noch keine Antwort“ (SCRUM-482). */
  protected readonly emptyKind = computed<SectionStatusKind>(() => {
    const block = this.block();
    return block === 'consent' ? 'blocked' : block === 'age' ? 'na' : block === 'birthdate' ? 'missing' : 'none';
  });
  protected readonly emptyStatus = computed(() => {
    if (this.blockText()) return this.blockText();
    return this.service.state() === 'ready' && this.rows().length === 0 ? 'Noch keine Antwort, das Beantworten ist freiwillig' : '';
  });
  protected readonly rows = computed(() =>
    SELF_STATEMENTS.flatMap((statement) => {
      const entry = this.service.answers().get(statement.id);
      return entry ? [{ ...statement, answer: SELF_ANSWER_LABELS[entry.answer], date: entry.at ? formatDate(todayIso(entry.at)) : '' }] : [];
    }),
  );

  constructor() {
    const id = computed(() => this.player().id);
    effect(() => {
      const playerId = id();
      untracked(() => void this.service.load(playerId));
    });
    inject(DestroyRef).onDestroy(() => this.service.stop());
  }

  protected retry(): void {
    void this.service.load(this.player().id);
  }
}
