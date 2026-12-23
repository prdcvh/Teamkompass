import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Menu, type MenuItem } from './menu';

@Component({
  imports: [Menu],
  template: `<div role="button" tabindex="0" (click)="outer = outer + 1" (keydown)="keys.push($event.key)"><tk-menu label="Aktionen für Max" [items]="items" /></div><button id="next">Weiter</button>`,
})
class Host {
  outer = 0;
  readonly keys: string[] = [];
  readonly done: string[] = [];
  readonly items: readonly MenuItem[] = [
    { label: 'Bearbeiten', icon: 'edit', run: () => this.done.push('edit') },
    { label: 'Herunterladen', disabled: true, run: () => this.done.push('never') },
    { label: 'Löschen', danger: true, run: () => this.done.push(`delete, Fokus: ${document.activeElement?.getAttribute('aria-label')}`) },
  ];
}

describe('Menü „…“ (SCRUM-314)', () => {
  // jsdom blendet [popover] aus, kennt aber showPopover() nicht; ausgeblendete Elemente nehmen dort keinen Fokus an.
  beforeEach(() => {
    HTMLElement.prototype.showPopover = function (this: HTMLElement) {
      this.style.display = 'grid';
    };
  });
  afterEach(() => {
    delete (HTMLElement.prototype as Partial<HTMLElement>).showPopover;
  });

  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const trigger = root.querySelector<HTMLButtonElement>('tk-menu > button')!;
    const open = async () => {
      trigger.click();
      await fixture.whenStable();
    };
    const press = async (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(event);
      await fixture.whenStable();
      return event;
    };
    return { fixture, host: fixture.componentInstance, root, trigger, open, press, menu: () => root.querySelector('[role="menu"]') };
  }
  const focused = () => document.activeElement?.textContent?.trim();

  it('öffnet benannt, sagt den Zustand an und setzt den Fokus auf den ersten Eintrag', async () => {
    const { trigger, open, menu } = await render();
    expect([trigger.getAttribute('aria-label'), trigger.getAttribute('aria-haspopup'), trigger.getAttribute('aria-expanded')]).toEqual(['Aktionen für Max', 'menu', 'false']);
    expect(menu()).toBeNull();
    await open();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(menu()?.id).toBe(trigger.getAttribute('aria-controls'));
    expect([...menu()!.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent?.trim())).toEqual(['Bearbeiten', 'Herunterladen', 'Löschen']);
    expect(focused()).toBe('Bearbeiten');
  });

  it('Pfeile laufen reihum und überspringen Deaktiviertes, Anfangsbuchstabe springt', async () => {
    const { open, press } = await render();
    await open();
    await press('ArrowDown');
    expect(focused()).toBe('Löschen');
    await press('ArrowDown');
    expect(focused()).toBe('Bearbeiten');
    await press('ArrowUp');
    expect(focused()).toBe('Löschen');
    await press('Home');
    expect(focused()).toBe('Bearbeiten');
    await press('l');
    expect(focused()).toBe('Löschen');
    await press('x');
    expect(focused()).toBe('Löschen');
  });

  it('Auswählen schließt erst, gibt den Fokus zurück und handelt dann', async () => {
    const { fixture, host, open, press, menu } = await render();
    await open();
    await press('End');
    (document.activeElement as HTMLElement).click();
    await fixture.whenStable();
    expect(host.done).toEqual(['delete, Fokus: Aktionen für Max']);
    expect(menu()).toBeNull();
  });

  it('Esc schließt nur das Menü, Klicks lösen die Zeile darum nicht aus', async () => {
    const { host, open, press, menu, trigger } = await render();
    await open();
    const event = await press('Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(event.defaultPrevented).toBe(true);
    expect(host.keys).toEqual([]);
    expect(host.outer).toBe(0);
  });

  it('Tippen daneben, Fokuswechsel und Rollen schließen', async () => {
    const { fixture, root, open, menu } = await render();
    await open();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await fixture.whenStable();
    expect(menu()).toBeNull();
    await open();
    root.querySelector<HTMLElement>('#next')!.focus();
    await fixture.whenStable();
    expect(menu()).toBeNull();
    await open();
    window.dispatchEvent(new Event('scroll'));
    await fixture.whenStable();
    expect(menu()).toBeNull();
  });
});
