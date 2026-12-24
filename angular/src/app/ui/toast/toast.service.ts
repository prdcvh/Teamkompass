import { Injectable, inject, signal } from '@angular/core';
import { HapticsService } from '../../core/device/haptics.service';

export interface ToastMessage {
  readonly id: number;
  readonly text: string;
  /** `error` wird sofort vorgelesen und bleibt länger stehen. */
  readonly tone: 'plain' | 'error';
  /** Eine Aktion, z. B. „Rückgängig“ oder „Erneut versuchen“. */
  readonly action: { readonly label: string; readonly run: () => void } | null;
}

/** Lesezeit; mit Aktion oder Fehler länger, damit der Knopf auch per Tastatur erreichbar bleibt. */
export const TOAST_MS = 4_000;
export const TOAST_ACTION_MS = 10_000;

/**
 * Kurzmeldung am unteren Rand, z. B. `toast.show('Gespeichert')` oder
 * `toast.show('Gelöscht', { action: { label: 'Rückgängig', run: () => … } })`. Es gibt immer nur eine; eine neue ersetzt die alte.
 *
 * Erst zeigen, wenn ein Dialog zu ist: Solange er offen ist, liegt alles andere dahinter und ist nicht bedienbar. Meldungen,
 * die man nicht verpassen darf (Speichern fehlgeschlagen), zusätzlich an Ort und Stelle zeigen.
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly message = signal<ToastMessage | null>(null);
  readonly current = this.message.asReadonly();
  private readonly haptics = inject(HapticsService);
  private lastId = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  show(text: string, options: Partial<Pick<ToastMessage, 'tone' | 'action'>> = {}): void {
    this.message.set({ id: ++this.lastId, text, tone: options.tone ?? 'plain', action: options.action ?? null });
    // „Gespeichert“ meldet der Speicher-Status selbst, sobald es wirklich stimmt (SyncService); hier vibriert nur ein Fehler.
    if (options.tone === 'error') this.haptics.play('error');
    this.resume();
  }

  dismiss(): void {
    clearTimeout(this.timer);
    this.message.set(null);
  }

  /** Solange Maus oder Fokus auf der Meldung liegt, läuft die Zeit nicht ab. */
  pause(): void {
    clearTimeout(this.timer);
  }

  resume(): void {
    clearTimeout(this.timer);
    const message = this.message();
    if (message) this.timer = setTimeout(() => this.message.set(null), message.action || message.tone === 'error' ? TOAST_ACTION_MS : TOAST_MS);
  }
}
