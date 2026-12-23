import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { MAX_TITLE_LENGTH } from '../../core/events/event';
import { type BreakImpact, breakChangeText, needsConfirmation, removalPeriodText } from '../../core/planning/break-change';
import { type BreakDraft, type BreakErrors, type PlanningBreak, draftFromBreak, emptyBreakDraft, validateBreakDraft } from '../../core/planning/breaks';
import { BreaksService } from '../../core/planning/breaks.service';
import { todayIso } from '../../core/shared/dates';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';

const CHECK_DELAY_MS = 350;

/**
 * Pause (Ferien, Winter-/Sommerpause) anlegen oder ändern. Die Vorschau nennt, wie viele Trainings gelöscht werden und wie
 * viele davon bewertet sind; bei bewerteten fragt der Dialog vor dem Speichern noch einmal ausdrücklich nach (SCRUM-474).
 */
@Component({
  selector: 'tk-break-dialog',
  imports: [Dialog, Button],
  templateUrl: './break-dialog.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BreakDialog {
  private readonly breaks = inject(BreaksService);

  readonly open = input(false);
  /** Zu bearbeitende Pause; leer = neue Pause. */
  readonly entry = input<PlanningBreak | null>(null);
  readonly closed = output<void>();
  readonly deleteRequested = output<PlanningBreak>();

  protected readonly maxName = MAX_TITLE_LENGTH;
  protected readonly draft = signal<BreakDraft>(emptyBreakDraft(todayIso()));
  protected readonly errors = signal<BreakErrors>({});
  protected readonly editing = computed(() => this.entry() !== null);
  protected readonly heading = computed(() => (this.editing() ? 'Pause bearbeiten' : 'Pause anlegen'));
  /** Was beim Speichern passiert, z. B. „In der Pause „Herbstferien“: 4 Trainings werden gelöscht (…).“ */
  protected readonly preview = computed(() => this.breaks.previewBreak(this.draft()));
  /** Rückfrage vor dem endgültigen Löschen: das geprüfte Ergebnis, dem der Trainer zustimmen soll; null = Formular. */
  protected readonly confirming = signal<BreakImpact | null>(null);
  /** Die Rückfrage erscheint erneut, weil sich zwischen Anzeige und Speichern etwas geändert hat. */
  protected readonly changed = signal(false);
  protected readonly busy = signal(false);
  protected readonly periodText = removalPeriodText;
  private readonly warning = viewChild<ElementRef<HTMLElement>>('warning');
  /** Erhöht beim Öffnen und Schließen: Eine noch laufende Prüfung speichert danach nichts mehr. */
  private attempt = 0;

  constructor() {
    effect(() => {
      const open = this.open();
      const entry = this.entry();
      untracked(() => {
        this.attempt += 1;
        this.busy.set(false);
        this.confirming.set(null);
        this.changed.set(false);
        if (!open) return;
        this.draft.set(entry ? draftFromBreak(entry) : emptyBreakDraft(todayIso()));
        this.errors.set({});
        this.breaks.resetCheck();
      });
    });
    // Sobald der Zeitraum gültig ist, nachsehen, was betroffen ist – kurz verzögert, damit beim Tippen einer Jahreszahl
    // nicht jeder Zwischenstand („0202“) abgefragt wird.
    effect((onCleanup) => {
      if (!this.open() || this.confirming()) return;
      const draft = this.draft();
      const timer = setTimeout(() => void this.breaks.loadBreakCheck(draft), CHECK_DELAY_MS);
      onCleanup(() => clearTimeout(timer));
    });
    // Die Rückfrage ersetzt das Formular: Fokus dorthin, sonst ginge er mit dem Knopf „Speichern“ verloren.
    effect(() => this.warning()?.nativeElement.focus());
  }

  protected patch(change: Partial<BreakDraft>): void {
    this.draft.update((draft) => ({ ...draft, ...change }));
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected confirmText(impact: BreakImpact): string {
    return breakChangeText(`In der Pause „${this.draft().name.trim()}“`, impact);
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (this.busy() || this.confirming()) return;
    const errors = validateBreakDraft(this.draft());
    this.errors.set(errors);
    if (Object.keys(errors).length === 0) void this.save(this.breaks.shownImpact(this.draft()), false);
  }

  protected confirm(impact: BreakImpact): void {
    if (!this.busy()) void this.save(impact, true);
  }

  protected back(): void {
    this.confirming.set(null);
    this.changed.set(false);
  }

  /**
   * Prüft unmittelbar vor dem Speichern noch einmal frisch. Gespeichert (und gelöscht) wird nur, was der Trainer schon
   * gesehen (`shown`) und bei bewerteten Trainings bestätigt hat; sonst erscheint die Rückfrage mit dem neuen Stand.
   */
  private async save(shown: BreakImpact | null, confirmed: boolean): Promise<void> {
    const attempt = ++this.attempt;
    const draft = this.draft();
    this.busy.set(true);
    const fresh = await this.breaks.checkBreak(draft);
    if (attempt !== this.attempt) return; // inzwischen abgebrochen
    this.busy.set(false);
    if (!fresh) return this.back(); // die Vorschau nennt den Grund
    if (draft !== this.draft()) return; // während der Prüfung geändert: erneut speichern
    if (needsConfirmation(fresh, shown, confirmed)) {
      this.changed.set(confirmed);
      this.confirming.set(fresh);
      return;
    }
    const errors = this.breaks.saveBreak(draft, fresh);
    this.errors.set(errors);
    if (Object.keys(errors).length > 0) this.back();
    else this.closed.emit();
  }

  protected askDelete(): void {
    const entry = this.entry();
    if (entry) this.deleteRequested.emit(entry);
  }
}
