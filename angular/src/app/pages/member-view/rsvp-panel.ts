import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { SessionService } from '../../core/auth/session.service';
import { type TeamEvent, formatDate } from '../../core/events/event';
import { RSVP_REASON_MAX, type RsvpAnswer, type RsvpStatus, rsvpReason } from '../../core/rsvp/rsvp';
import { RsvpService } from '../../core/rsvp/rsvp.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Chip, type Tone } from '../../ui/chip/chip';
import { Icon, type IconName } from '../../ui/icon/icon';

/**
 * „Nächste Termine“ für Spieler und Eltern (SCRUM-205, wie SCRUM-175 in der bisherigen App): die Termine der laufenden Woche (weitere bis
 * zu den nächsten 10 auf Wunsch, SCRUM-401) mit Zu-/Absage für den eigenen Spieler. Jeder Termin ist eine eigene Karte mit
 * großem Stand, Daumen hoch/runter und – nur bei einer Absage – dem freiwilligen Grund (SCRUM-329). Für alle anderen Rollen
 * wird nichts angezeigt.
 */
@Component({
  selector: 'tk-rsvp-panel',
  imports: [Button, Card, Chip, Icon],
  template: `
    @if (rsvp.canAnswer()) {
      <section class="rsvp" [attr.aria-labelledby]="titleId()">
        <h2 [id]="titleId()">{{ next() ? 'Nächster Termin' : 'Nächste Termine' }}</h2>
        <!-- Meldungen zu Terminen, deren Karte nicht zu sehen ist (eingeklappt oder gelöscht). -->
        @for (error of hiddenErrors(); track error) {
          <p class="rsvp-error" role="alert">{{ error.text }}</p>
        }
        @for (event of visible(); track event.id) {
          <tk-card>
            <article class="rsvp-item" [attr.data-event]="event.id" [attr.data-status]="status(event)">
              <div class="rsvp-info">
                <strong>{{ event.title || event.type }}</strong>
                <small>{{ detail(event) }}</small>
              </div>
              <div class="rsvp-answer">
                <p class="rsvp-state" aria-live="polite">
                  <tk-chip [tone]="tone(event)"><tk-icon [name]="icon(event)" />{{ pill(event) }}</tk-chip>
                </p>
                <div class="rsvp-actions" role="group" [attr.aria-label]="'Antwort: ' + (event.title || event.type)">
                  <button
                    tkButton
                    type="button"
                    value="yes"
                    title="Zusagen"
                    [attr.aria-pressed]="status(event) === 'yes'"
                    [attr.aria-label]="(parent() ? 'Zusagen: ' : 'Ich bin dabei: ') + (event.title || event.type)"
                    (click)="answer(event, 'yes')"
                  ><tk-icon name="thumb-up" /></button>
                  <button
                    tkButton
                    type="button"
                    value="no"
                    title="Absagen"
                    [attr.aria-pressed]="status(event) === 'no'"
                    [attr.aria-label]="(parent() ? 'Absagen: ' : 'Ich kann nicht: ') + (event.title || event.type)"
                    (click)="answer(event, 'no')"
                  ><tk-icon name="thumb-down" /></button>
                </div>
              </div>
              <!-- Der Grund gehört nur zu einer Absage (SCRUM-329). -->
              @if (status(event) === 'no' && rsvp.reasonAllowed()) {
                @if (editing().has(event.id)) {
                  <form class="rsvp-form" (submit)="done($event, event)">
                    <label class="tk-label">
                      <span class="rsvp-label">Grund bei Absage (freiwillig, sieht nur das Trainerteam)</span>
                      <input
                        class="tk-input"
                        name="reason"
                        type="text"
                        autocomplete="off"
                        [attr.maxlength]="reasonMax"
                        placeholder="z. B. Familienfeier"
                        [value]="fieldValue(event)"
                        [attr.aria-label]="'Grund bei Absage: ' + (event.title || event.type)"
                      />
                    </label>
                    <div class="rsvp-form-actions">
                      <button tkButton variant="primary" type="submit">Fertig</button>
                      <button tkButton type="button" class="rsvp-skip" (click)="close(event)">Überspringen</button>
                    </div>
                  </form>
                } @else {
                  <div class="rsvp-reason">
                    @if (reasonOf(event); as reason) {
                      <p><span class="rsvp-label">Grund:</span> {{ reason }}</p>
                    }
                    <button
                      tkButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      class="rsvp-edit"
                      aria-expanded="false"
                      [attr.aria-label]="(reasonOf(event) ? 'Grund ändern: ' : 'Grund angeben: ') + (event.title || event.type)"
                      (click)="edit(event)"
                    >{{ reasonOf(event) ? 'Grund ändern' : 'Grund angeben' }}</button>
                  </div>
                }
              }
              <!-- Steht immer da, sonst wird der Hinweis oft nicht vorgelesen; leer nimmt er keinen Platz ein. -->
              <p class="rsvp-pending" role="status">@if (rsvp.waiting().has(event.id)) {Noch nicht gesendet – wird gespeichert, sobald Netz da ist.}</p>
              @if (rsvp.errors().get(event.id); as error) {
                <p class="rsvp-error" role="alert">{{ error.text }}</p>
              }
            </article>
          </tk-card>
        } @empty {
          <tk-card><p class="rsvp-hint">Keine anstehenden Termine.</p></tk-card>
        }
        @if (!next() && view().more.length > 0) {
          <button
            tkButton
            type="button"
            class="rsvp-more"
            [attr.aria-expanded]="expanded()"
            (click)="expanded.set(!expanded())"
          >{{ expanded() ? 'Weniger Termine anzeigen' : 'Weitere Termine anzeigen (' + view().more.length + ')' }}</button>
        }
      </section>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RsvpPanel {
  /** Nur diesen Termin zeigen, für die große Karte unter „Heute“ (SCRUM-558); die ganze Liste steht unter „Termine“. */
  readonly next = input<TeamEvent | null>(null);

  protected readonly titleId = computed(() => (this.next() ? 'rsvp-next-title' : 'rsvp-title'));
  protected readonly rsvp = inject(RsvpService);
  private readonly session = inject(SessionService);

  protected readonly parent = computed(() => this.session.role() === 'parent');
  protected readonly reasonMax = RSVP_REASON_MAX;
  protected readonly view = this.rsvp.weekView;
  protected readonly expanded = signal(false);
  /** Termine, bei denen das Feld für den Grund offen ist. */
  protected readonly editing = signal<ReadonlySet<string>>(new Set());
  /** Abgeschickte, noch nicht bestätigte Gründe: nach einem Fehler steht der Text wieder im Feld. */
  private readonly drafts = new Map<string, string>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  protected readonly visible = computed(() => {
    const { shown, more } = this.view();
    const next = this.next();
    if (next) return [next];
    return this.expanded() ? [...shown, ...more] : shown;
  });
  /** In der großen Karte nur der eigene Termin; andere meldet dort die Kopfzeile. */
  protected readonly hiddenErrors = computed(() => {
    if (this.next()) return [];
    const ids = new Set(this.visible().map((event) => event.id));
    return [...this.rsvp.errors()].filter(([id]) => !ids.has(id)).map(([, error]) => error);
  });

  protected status(event: TeamEvent): RsvpStatus {
    return this.rsvp.own(event.id)?.status ?? 'open';
  }

  protected pill(event: TeamEvent): string {
    const status = this.status(event);
    return status === 'yes' ? 'Zugesagt' : status === 'no' ? 'Abgesagt' : 'Noch offen';
  }

  protected tone(event: TeamEvent): Tone {
    const status = this.status(event);
    return status === 'yes' ? 'green' : status === 'no' ? 'red' : 'amber';
  }

  protected icon(event: TeamEvent): IconName {
    const status = this.status(event);
    return status === 'yes' ? 'check' : status === 'no' ? 'close' : 'question';
  }

  protected reasonOf(event: TeamEvent): string {
    const own = this.rsvp.own(event.id);
    return own?.status === 'no' ? own.reason : '';
  }

  protected fieldValue(event: TeamEvent): string {
    return this.drafts.get(event.id) ?? this.reasonOf(event);
  }

  protected detail(event: TeamEvent): string {
    return [
      formatDate(event.date) + (event.startTime ? `, ${event.startTime} Uhr` : ''),
      event.type,
      event.opponent ? `vs. ${event.opponent}` : '',
      event.location,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /** Ein Tipp auf den Daumen speichert sofort; nach „runter“ geht zusätzlich das freiwillige Feld auf. */
  protected answer(event: TeamEvent, status: RsvpAnswer): void {
    // Schon Getipptes geht beim erneuten Tipp auf „Absagen“ mit, nicht verloren.
    const reason = status === 'no' ? (this.typed(event.id) ?? this.reasonOf(event)) : '';
    if (status === 'yes') this.drafts.delete(event.id);
    this.setEditing(event.id, status === 'no');
    void this.rsvp.answer(event.id, status, reason);
  }

  /**
   * „Fertig“ (auch Eingabetaste): Grund speichern. Das Feld schließt sofort, auch ohne Netz (SCRUM-575); bei einem Fehler
   * geht es mit dem Text wieder auf.
   */
  protected done(domEvent: Event, event: TeamEvent): void {
    domEvent.preventDefault();
    const reason = this.typed(event.id) ?? '';
    if (rsvpReason(reason) === this.reasonOf(event)) return this.close(event);
    this.close(event);
    this.drafts.set(event.id, reason);
    void this.rsvp.answer(event.id, 'no', reason).then((ok) => {
      if (this.drafts.get(event.id) !== reason) return;
      if (ok) this.drafts.delete(event.id);
      // Überholt von einer neueren Antwort: keine Meldung, also auch nichts wieder öffnen.
      else if (this.rsvp.errors().has(event.id)) this.setEditing(event.id, true);
    });
  }

  protected edit(event: TeamEvent): void {
    this.drafts.delete(event.id);
    this.setEditing(event.id, true);
    this.focusLater(event.id, 'input[name="reason"]');
  }

  /** „Überspringen“: nichts speichern, die Absage gilt auch ohne Grund. */
  protected close(event: TeamEvent): void {
    this.setEditing(event.id, false);
    // Der gedrückte Knopf verschwindet: Fokus zurück zur Antwort dieses Termins.
    this.focusLater(event.id, 'button[value="no"]');
  }

  private setEditing(eventId: string, open: boolean): void {
    this.editing.update((set) => new Set([...set].filter((id) => id !== eventId).concat(open ? eventId : [])));
  }

  private element<T extends HTMLElement>(eventId: string, selector: string): T | null {
    return this.host.nativeElement.querySelector<T>(`[data-event="${eventId}"] ${selector}`);
  }

  private typed(eventId: string): string | null {
    return this.element<HTMLInputElement>(eventId, 'input[name="reason"]')?.value ?? null;
  }

  private focusLater(eventId: string, selector: string): void {
    afterNextRender(() => this.element(eventId, selector)?.focus({ preventScroll: true }), { injector: this.injector });
  }
}
