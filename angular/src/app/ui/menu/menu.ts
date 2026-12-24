import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, booleanAttribute, effect, inject, input, signal, viewChild } from '@angular/core';
import { Button } from '../button/button';
import { Icon, type IconName } from '../icon/icon';

export interface MenuItem {
  readonly label: string;
  readonly icon?: IconName;
  /** Zerstörend (rot), ans Ende stellen. Die Aktion fragt nach oder lässt sich rückgängig machen. */
  readonly danger?: boolean;
  readonly disabled?: boolean;
  readonly run: () => void;
}

const EDGE = 8;
let nextId = 0;

/**
 * Menü „…“ für seltene Aktionen einer Zeile oder Seite; die häufigste Aktion bleibt sichtbar daneben. Klappt am Knopf auf
 * (nach oben, wenn unten kein Platz ist) und liegt über allem, auch in einem Dialog. Pfeiltasten, Pos1, Ende und
 * Anfangsbuchstabe wählen, Esc, Tab, Rollen und Tippen daneben schließen; der Fokus geht zurück auf den Knopf.
 *
 * Nutzung: `<tk-menu label="Aktionen für Max Muster" [items]="actions" />`.
 */
@Component({
  selector: 'tk-menu',
  imports: [Button, Icon],
  template: `
    <button
      tkButton
      type="button"
      size="icon"
      variant="ghost"
      class="trigger"
      aria-haspopup="menu"
      [attr.aria-label]="label()"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="open() ? id : null"
      [disabled]="disabled()"
      (click)="open() ? close() : show()"
      (keydown.arrowdown)="show($event)"
    ><tk-icon name="more" /></button>
    @if (open()) {
      <div #popup class="popup" role="menu" tabindex="-1" popover="manual" [id]="id" [attr.aria-label]="label()" (keydown)="onKey($event)">
        @for (item of items(); track $index) {
          <button type="button" role="menuitem" tabindex="-1" [attr.data-danger]="item.danger || null" [disabled]="!!item.disabled" (click)="pick(item)">
            @if (item.icon; as icon) {<tk-icon [name]="icon" />}<span>{{ item.label }}</span>
          </button>
        }
      </div>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Das Menü steht oft neben oder in einer antippbaren Fläche; deren Aktion soll nicht mit auslösen.
  host: { '(click)': '$event.stopPropagation()' },
})
export class Menu {
  /** Worauf sich die Aktionen beziehen, z. B. „Aktionen für Max Muster“. */
  readonly label = input.required<string>();
  readonly items = input.required<readonly MenuItem[]>();
  readonly disabled = input(false, { transform: booleanAttribute });

  protected readonly open = signal(false);
  protected readonly id = `tk-menu-${++nextId}`;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly popup = viewChild<ElementRef<HTMLElement>>('popup');

  constructor() {
    effect((onCleanup) => {
      if (!this.open()) return;
      const outside = (event: Event) => {
        if (!this.host.contains(event.target as Node)) this.open.set(false);
      };
      const away = (event: Event) => {
        if (event.target !== this.popup()?.nativeElement) this.open.set(false);
      };
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('focusin', outside, true);
      window.addEventListener('scroll', away, true);
      window.addEventListener('resize', away);
      onCleanup(() => {
        document.removeEventListener('pointerdown', outside, true);
        document.removeEventListener('focusin', outside, true);
        window.removeEventListener('scroll', away, true);
        window.removeEventListener('resize', away);
      });
    });
  }

  /** Öffnet das Menü; öffentlich, damit auch langes Drücken auf die Zeile es öffnen kann (`<tk-swipe-row>`). */
  show(event?: Event): void {
    event?.preventDefault();
    if (this.open()) return;
    this.open.set(true);
    afterNextRender(
      () => {
        const popup = this.popup()?.nativeElement;
        if (!popup) return;
        popup.showPopover?.();
        this.place(popup);
        this.entries()[0]?.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  protected close(): void {
    this.open.set(false);
    this.host.querySelector<HTMLElement>('.trigger')?.focus({ preventScroll: true });
  }

  protected pick(item: MenuItem): void {
    // Erst schließen (Fokus am Knopf), dann handeln: Ein Dialog, den die Aktion öffnet, findet so dorthin zurück.
    this.close();
    item.run();
  }

  protected onKey(event: KeyboardEvent): void {
    const entries = this.entries();
    const at = entries.indexOf(document.activeElement as HTMLButtonElement);
    const focus = (index: number) => entries[(index + entries.length) % entries.length]?.focus();
    if (event.key === 'ArrowDown') focus(at + 1);
    else if (event.key === 'ArrowUp') focus(at < 0 ? -1 : at - 1);
    else if (event.key === 'Home') focus(0);
    else if (event.key === 'End') focus(-1);
    else if (event.key === 'Escape') this.close();
    else if (event.key === 'Tab') {
      this.close(); // Tab läuft vom Knopf aus weiter
      return;
    } else if (/^\p{L}$/u.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const wanted = event.key.toLocaleLowerCase('de');
      const starts = entries.map((entry) => !!entry.textContent?.trim().toLocaleLowerCase('de').startsWith(wanted));
      const next = starts.indexOf(true, at + 1);
      focus(next >= 0 ? next : Math.max(starts.indexOf(true), at));
    } else return;
    // Esc soll nur das Menü schließen, nicht den Dialog darum.
    event.preventDefault();
    event.stopPropagation();
  }

  private entries(): HTMLButtonElement[] {
    return [...(this.popup()?.nativeElement.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
  }

  /** Rechtsbündig unter den Knopf, innerhalb des Fensters. */
  private place(popup: HTMLElement): void {
    const anchor = this.host.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = popup;
    const below = window.innerHeight - anchor.bottom - EDGE;
    const up = height > below && anchor.top > below;
    popup.style.left = `${Math.max(EDGE, Math.min(anchor.right - width, window.innerWidth - width - EDGE))}px`;
    popup.style.top = `${up ? Math.max(EDGE, anchor.top - height) : anchor.bottom}px`;
    popup.style.maxHeight = `${(up ? anchor.top : below) - (up ? EDGE : 0)}px`;
  }
}
