import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { formatDate } from '../../core/events/event';
import { mayStoreHealth } from '../../core/player/consent';
import type { Player } from '../../core/player/player';
import { GROWTH_SPURT_LABELS, GROWTH_SPURT_OPTION_LABELS, GROWTH_SPURT_STATUSES, type GrowthSpurtErrors, type GrowthSpurtStatus, MAX_GROWTH_SPURT_REASON, validateGrowthSpurt } from '../../core/records/growth-spurt';
import { MaturityService } from '../../core/records/maturity.service';
import { todayIso } from '../../core/shared/dates';
import { CurrentTeam } from '../../core/team/current-team.service';
import { Button } from '../../ui/button/button';
import { Dialog } from '../../ui/dialog/dialog';

/**
 * Wachstumsspitze von Hand einordnen (SCRUM-388) in der Reife-Karte: Trainer und Medizin wählen „eher vor / um / nach“
 * mit Pflicht-Begründung; es gilt der letzte Eintrag, mit Name und Datum. Getrennt von früh / im Schnitt / spät – die
 * App rechnet damit nirgends. Die Karte zeigt den Abschnitt bei widerrufener Einwilligung nicht.
 */
@Component({
  selector: 'tk-growth-spurt',
  imports: [Button, Dialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="growth-spurt" aria-labelledby="growth-spurt-title" data-test="growth-spurt">
      <h3 id="growth-spurt-title">Wachstumsspitze – Einordnung von Hand</h3>
      @if (entry(); as current) {
        <p><strong data-test="growth-spurt-status">{{ labels[current.status] }}</strong></p>
        <p class="muted" data-test="growth-spurt-by">von Hand eingeordnet von {{ current.by }} {{ dayText(current.at) }}</p>
        <p class="growth-spurt-reason" data-test="growth-spurt-reason">Begründung: {{ current.reason }}</p>
      } @else {
        <p class="muted" data-test="growth-spurt-none">Noch nicht eingeordnet.</p>
      }
      <p class="muted">Eine eigene Einschätzung, getrennt von früh / im Schnitt / spät. Sie ändert keine Berechnung.</p>

      @if (service.canClassify()) {
        @if (locked()) {
          <p class="consent-warning" role="status" data-test="growth-spurt-locked">Ohne dokumentierte Einwilligung lässt sich die Wachstumsspitze nicht eintragen.</p>
        }
        @if (editing()) {
          <form class="growth-spurt-form" (submit)="submit($event)" novalidate>
            <label class="tk-label">
              Wachstumsspitze
              <select #statusSelect class="tk-input" name="growthSpurtStatus" [value]="status()" [attr.aria-invalid]="errors().status ? 'true' : null" (change)="setStatus($event)">
                <option value="" [selected]="!status()">– bitte wählen –</option>
                @for (option of statuses; track option) {
                  <option [value]="option" [selected]="status() === option">{{ optionLabels[option] }}</option>
                }
              </select>
            </label>
            @if (errors().status) { <p class="error" role="alert">{{ errors().status }}</p> }
            <label class="tk-label">
              Begründung (Pflicht)
              <textarea class="tk-input" name="growthSpurtReason" rows="2" [attr.maxlength]="maxReason" placeholder="z. B. Wachstumskurve angesehen" [value]="reason()"
                [attr.aria-invalid]="errors().reason ? 'true' : null" (input)="setReason($event)"></textarea>
            </label>
            @if (errors().reason) { <p class="error" role="alert">{{ errors().reason }}</p> }
            @if (failed()) { <p class="error" role="alert">Speichern fehlgeschlagen. Bitte Verbindung prüfen und erneut versuchen.</p> }
            <div class="growth-spurt-actions">
              <button tkButton size="sm" type="button" (click)="close()">Abbrechen</button>
              <button tkButton size="sm" type="submit" variant="primary" [disabled]="busy() || locked()">{{ busy() ? 'Speichert …' : 'Einordnung speichern' }}</button>
            </div>
          </form>
        } @else {
          <div class="growth-spurt-actions">
            <button #editButton tkButton size="sm" type="button" data-test="growth-spurt-edit" [disabled]="locked()" (click)="open()">{{ entry() ? 'Einordnung ändern' : 'Von Hand einordnen' }}</button>
            @if (entry()) {
              <button tkButton variant="danger" size="sm" type="button" data-test="growth-spurt-remove" (click)="askRemove()">Einordnung entfernen</button>
            }
          </div>
        }
        <tk-dialog [open]="confirming()" title="Einordnung entfernen?" (closed)="confirming.set(false)">
          <!-- Inhalt nur bei Rückfrage, damit keine zweite „Bestätigen“-Zeile im Profil liegt. -->
          @if (confirming()) {
            <p>Die von Hand eingetragene Einordnung zur Wachstumsspitze wird entfernt. Das lässt sich nicht rückgängig machen.</p>
            @if (failed()) { <p class="error" role="alert">Entfernen fehlgeschlagen. Bitte Verbindung prüfen und erneut versuchen.</p> }
            <div class="confirm-actions">
              <button tkButton type="button" (click)="confirming.set(false)">Abbrechen</button>
              <button tkButton type="button" variant="danger" data-test="growth-spurt-remove-confirm" [disabled]="busy()" (click)="remove()">{{ busy() ? 'Entfernt …' : 'Entfernen' }}</button>
            </div>
          }
        </tk-dialog>
      }
    </section>
  `,
})
export class GrowthSpurtEntryBlock {
  protected readonly service = inject(MaturityService);
  private readonly team = inject(CurrentTeam);
  readonly player = input.required<Player>();

  protected readonly labels = GROWTH_SPURT_LABELS;
  protected readonly optionLabels = GROWTH_SPURT_OPTION_LABELS;
  protected readonly statuses = GROWTH_SPURT_STATUSES;
  protected readonly maxReason = MAX_GROWTH_SPURT_REASON;

  protected readonly entry = this.service.growthSpurt;
  /** Fremder Verein ohne dokumentierte Einwilligung: nichts neu eintragen (die Regeln sperren es), entfernen geht. */
  protected readonly locked = computed(() => !mayStoreHealth(this.player(), this.team.id()));

  protected readonly editing = signal(false);
  protected readonly status = signal<GrowthSpurtStatus | ''>('');
  protected readonly reason = signal('');
  protected readonly errors = signal<GrowthSpurtErrors>({});
  protected readonly failed = signal(false);
  protected readonly busy = signal(false);
  protected readonly confirming = signal(false);

  private readonly statusSelect = viewChild<ElementRef<HTMLSelectElement>>('statusSelect');
  private readonly editButton = viewChild('editButton', { read: ElementRef<HTMLButtonElement> });
  /** Nach dem Schließen des Formulars den Fokus zurück auf den Knopf (Tastatur). */
  private returnFocus = false;

  constructor() {
    // Spielerwechsel: nichts vom vorigen Spieler stehen lassen.
    effect(() => {
      this.service.playerId();
      untracked(() => {
        this.editing.set(false);
        this.confirming.set(false);
      });
    });
    effect(() => this.statusSelect()?.nativeElement.focus());
    effect(() => {
      const button = this.editButton();
      if (button && this.returnFocus) {
        this.returnFocus = false;
        button.nativeElement.focus();
      }
    });
  }

  /** „am 22.12.2026“; ohne bestätigten Zeitpunkt (noch nicht übertragen) ohne Datum. */
  protected dayText(at: string): string {
    return at ? `am ${formatDate(todayIso(new Date(at)))}` : '(noch nicht übertragen)';
  }

  protected open(): void {
    const current = this.entry();
    this.status.set(current?.status ?? '');
    this.reason.set(current?.reason ?? '');
    this.errors.set({});
    this.failed.set(false);
    this.editing.set(true);
  }

  protected close(): void {
    this.returnFocus = true;
    this.editing.set(false);
  }

  protected setStatus(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.status.set(this.statuses.find((entry) => entry === value) ?? '');
  }

  protected setReason(event: Event): void {
    this.reason.set((event.target as HTMLTextAreaElement).value);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || this.locked()) return;
    const status = this.status();
    const errors = validateGrowthSpurt(status, this.reason());
    this.errors.set(errors);
    if (!status || Object.keys(errors).length > 0) return;
    this.busy.set(true);
    this.failed.set(false);
    const ok = await this.service.saveGrowthSpurt({ status, reason: this.reason() });
    this.busy.set(false);
    if (ok) this.close();
    else this.failed.set(true);
  }

  protected askRemove(): void {
    this.failed.set(false);
    this.confirming.set(true);
  }

  protected async remove(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    const ok = await this.service.saveGrowthSpurt(null);
    this.busy.set(false);
    if (ok) {
      this.returnFocus = true;
      this.confirming.set(false);
    } else this.failed.set(true);
  }
}
