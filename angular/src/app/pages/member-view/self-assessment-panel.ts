import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { SessionService } from '../../core/auth/session.service';
import type { Player } from '../../core/player/player';
import { SELF_ANSWERS, SELF_ANSWER_LABELS, SELF_STATEMENTS, type SelfAnswer, selfAssessmentBlock } from '../../core/self-assessment/self-assessment';
import { SelfAssessmentsService } from '../../core/self-assessment/self-assessments.service';
import { formatDate, todayIso } from '../../core/shared/dates';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { InfoButton } from '../../ui/info-button/info-button';

/**
 * „So sehe ich mich“ (SCRUM-406): vier freiwillige Sätze in Ich-Form, nur für den Spieler selbst – nicht für Eltern (1a), erst
 * ab 12 Jahren (2a) und nur mit dokumentierter Einwilligung (3a); sonst erscheint gar nichts. Keine Note, keine Rückmeldung.
 * Technisch getrennt sind nur Konten mit der Rolle „Eltern“ (vor SCRUM-114). Seither teilen sich Spieler und Eltern einen
 * Spieler-Zugang – das sagt der Hinweis dem Spieler offen (kurz sichtbar, ausführlich hinter dem Info-Knopf, SCRUM-553).
 */
@Component({
  selector: 'tk-self-assessment-panel',
  imports: [Button, Card, InfoButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (offered()) {
      <tk-card>
        <form class="sa" data-testid="self-assessment" aria-labelledby="sa-title" (submit)="submit($event)">
          <div class="title-row">
            <h2 id="sa-title">So sehe ich mich</h2>
            <!-- SCRUM-553: Hintergrund auf Abruf; Freiwilligkeit, keine Noten und wer mitliest stehen sichtbar darunter. -->
            <tk-info topic="Was passiert mit deinen Antworten?">
              <p>Vier Aussagen über dich und die letzten Wochen. Jede Antwort ist freiwillig. Es gibt kein Richtig oder Falsch und keine Noten.</p>
              <p>Deine Antworten sehen du, deine Trainer und alle mit deinem Spielerzugang. Auch deine Eltern sehen sie, wenn sie einen Spielerzugang für dich nutzen.</p>
              <p>Du kannst jede Antwort später ändern oder mit „keine Antwort“ löschen. Gespeichert ist immer nur deine letzte Antwort.</p>
            </tk-info>
          </div>
          <div class="lead">
            <p>Dein Blick auf die letzten Wochen. Freiwillig, ohne Noten.</p>
            <p class="who" data-testid="self-assessment-visibility">Das sehen du, deine Trainer und alle mit deinem Spielerzugang.</p>
          </div>
          @switch (service.state()) {
            @case ('ready') {
              @for (statement of statements; track statement.id) {
                <fieldset [attr.data-testid]="'self-' + statement.id">
                  <legend>{{ statement.text }}</legend>
                  <div class="options">
                    @for (answer of answers; track answer) {
                      <label>
                        <input type="radio" [name]="statement.id" [value]="answer" [checked]="chosen(statement.id) === answer" (change)="pick(statement.id, answer)" />
                        <span>{{ labels[answer] }}</span>
                      </label>
                    }
                    <label class="none">
                      <input type="radio" [name]="statement.id" value="" [checked]="chosen(statement.id) === null" (change)="pick(statement.id, null)" />
                      <span>keine Antwort</span>
                    </label>
                  </div>
                  @if (answeredOn(statement.id); as date) {
                    <small>Deine Antwort vom {{ date }}</small>
                  }
                </fieldset>
              }
              @if (service.error()) {
                <p class="error" role="alert">{{ service.error() }}</p>
              }
              <div class="actions">
                <button tkButton type="submit" variant="primary" [disabled]="service.saving() || changes().size === 0">{{ service.saving() ? 'Wird gespeichert …' : 'Speichern' }}</button>
                <small role="status">{{ saved() ? 'Gespeichert.' : '' }}</small>
              </div>
              <small>Du kannst Antworten ändern oder löschen.</small>
            }
            @case ('error') {
              <p class="error" role="alert">{{ service.error() }}</p>
              <div><button tkButton size="sm" type="button" (click)="retry()">Erneut versuchen</button></div>
            }
            @default {
              <p role="status">Wird geladen …</p>
            }
          }
        </form>
      </tk-card>
    }
  `,
})
export class SelfAssessmentPanel {
  protected readonly service = inject(SelfAssessmentsService);
  private readonly session = inject(SessionService);

  readonly player = input.required<Player>();

  protected readonly statements = SELF_STATEMENTS;
  protected readonly answers = SELF_ANSWERS;
  protected readonly labels = SELF_ANSWER_LABELS;
  protected readonly offered = computed(() => this.session.role() === 'player' && this.session.playerId() === this.player().id && selfAssessmentBlock(this.player()) === null);
  /** Gewählt, aber noch nicht gespeichert. */
  private readonly draft = signal<ReadonlyMap<string, SelfAnswer | null>>(new Map());
  /** Nur echte Änderungen: So behält eine unveränderte Antwort ihr Datum. */
  protected readonly changes = computed(() => new Map([...this.draft()].filter(([id, answer]) => answer !== this.storedAnswer(id))));
  protected readonly saved = signal(false);

  constructor() {
    const id = computed(() => (this.offered() ? this.player().id : null));
    effect(() => {
      const playerId = id();
      untracked(() => {
        this.draft.set(new Map());
        this.saved.set(false);
        if (playerId) void this.service.load(playerId);
        else this.service.stop();
      });
    });
    inject(DestroyRef).onDestroy(() => this.service.stop());
  }

  protected chosen(id: string): SelfAnswer | null {
    const draft = this.draft().get(id);
    return draft === undefined ? this.storedAnswer(id) : draft;
  }

  protected answeredOn(id: string): string {
    const at = this.service.answers().get(id)?.at;
    return at ? formatDate(todayIso(at)) : '';
  }

  protected pick(id: string, answer: SelfAnswer | null): void {
    this.saved.set(false);
    this.draft.update((draft) => new Map(draft).set(id, answer));
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const changes = this.changes();
    if (this.service.saving() || changes.size === 0) return;
    if (!(await this.service.save(changes))) return;
    // Während des Speicherns neu Gewähltes bleibt als Entwurf stehen.
    this.draft.update((draft) => new Map([...draft].filter(([id, answer]) => changes.get(id) !== answer)));
    this.saved.set(true);
  }

  protected retry(): void {
    void this.service.load(this.player().id);
  }

  private storedAnswer(id: string): SelfAnswer | null {
    return this.service.answers().get(id)?.answer ?? null;
  }
}
