import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { MenuItem } from '../menu/menu';
import { SwipeRow } from './swipe-row';

@Component({
  imports: [SwipeRow],
  template: `
    @for (name of ['Max', 'Ben']; track name) {
      <tk-swipe-row [label]="'Aktionen für ' + name" [actions]="actions"><button class="row" (click)="opened.push(name)">{{ name }}</button></tk-swipe-row>
    }
    <tk-swipe-row label="Ohne" [actions]="[]"><button class="row">Nur lesen</button></tk-swipe-row>
  `,
})
class Host {
  readonly opened: string[] = [];
  readonly done: string[] = [];
  readonly actions: readonly MenuItem[] = [
    { label: 'Bearbeiten', icon: 'edit', run: () => this.done.push('edit') },
    { label: 'Status ändern', icon: 'repeat', run: () => this.done.push('status') },
  ];
}

const WIDTH = 184;

describe('Zeile mit Wisch-Aktionen (SCRUM-325)', () => {
  let clock = 0;

  beforeEach(() => {
    // „Bewegung reduzieren“: Die Zeile steht nach dem Loslassen sofort am Ziel, das Federn selbst prüft spring.spec.ts.
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(WIDTH);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const rows = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('tk-swipe-row')];
    const target = (row: number) => rows[row].querySelector<HTMLElement>('.row')!;
    const send = (row: number, type: string, x: number, y = 100, ms = 16) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
      clock += ms;
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'touch' }, isPrimary: { value: true }, timeStamp: { value: clock } });
      target(row).dispatchEvent(event);
    };
    /** Finger über die Stellen `xs`, langsam, dann loslassen. */
    const swipe = (row: number, xs: number[], end = 'pointerup') => {
      send(row, 'pointerdown', xs[0]);
      for (const x of xs.slice(1)) send(row, 'pointermove', x, 100, 200);
      send(row, end, xs.at(-1)!, 100, 200);
    };
    const shift = (row: number) => Number(/translate3d\((-?[\d.]+)px/.exec(rows[row].querySelector<HTMLElement>('.swipe-content')!.style.transform)?.[1] ?? 0);
    return { fixture, host: fixture.componentInstance, rows, target, send, swipe, shift };
  }

  it('bewegt sich erst ab 10 px, folgt dann dem Finger und springt dabei nicht', async () => {
    const { send, shift, rows } = await render();
    send(0, 'pointerdown', 300);
    send(0, 'pointermove', 291);
    expect(shift(0)).toBe(0);
    send(0, 'pointermove', 289);
    expect(shift(0)).toBe(-1);
    send(0, 'pointermove', 230);
    expect(shift(0)).toBe(-60);
    expect(rows[0].hasAttribute('data-swiped')).toBe(true);
  });

  it('rastet über der Hälfte ein und federt darunter zurück; der Klick danach öffnet nichts', async () => {
    const { host, swipe, shift, target } = await render();
    swipe(0, [300, 250, 240]);
    expect(shift(0)).toBe(0);
    swipe(0, [300, 200, 180]);
    expect(shift(0)).toBe(-WIDTH);
    target(0).click();
    expect(host.opened).toEqual([]);
  });

  it('Umkehren vor dem Loslassen schließt wieder', async () => {
    const { send, shift } = await render();
    send(0, 'pointerdown', 300);
    send(0, 'pointermove', 120);
    for (const x of [140, 160, 180]) send(0, 'pointermove', x);
    send(0, 'pointerup', 180, 100, 1);
    expect(shift(0)).toBe(0);
  });

  it('lässt senkrechtes Scrollen, Wischen nach rechts und die Zurück-Geste am linken Rand in Ruhe', async () => {
    const { send, swipe, shift, host, target } = await render();
    send(0, 'pointerdown', 300);
    send(0, 'pointermove', 295, 120);
    send(0, 'pointermove', 100, 130);
    expect(shift(0)).toBe(0);
    send(0, 'pointerup', 100, 130);
    swipe(0, [100, 200]);
    expect(shift(0)).toBe(0);
    send(0, 'pointerdown', 20);
    send(0, 'pointermove', 2);
    expect(shift(0)).toBe(0);
    send(0, 'pointerup', 2);
    send(0, 'pointerdown', 200);
    send(0, 'pointerup', 200);
    target(0).click();
    expect(host.opened).toEqual(['Max']); // einfaches Tippen geht weiter
  });

  it('Abbruch durch den Browser stellt den Stand vor der Geste wieder her', async () => {
    const { swipe, shift } = await render();
    swipe(0, [300, 140], 'pointercancel');
    expect(shift(0)).toBe(0);
    swipe(0, [300, 140]);
    swipe(0, [100, 250], 'pointercancel');
    expect(shift(0)).toBe(-WIDTH);
  });

  it('es ist nur eine Zeile offen; Tippen auf sie, daneben und Esc schließen', async () => {
    const { host, swipe, shift, target, send } = await render();
    swipe(0, [300, 140]);
    swipe(1, [300, 140]);
    expect([shift(0), shift(1)]).toEqual([0, -WIDTH]);
    send(1, 'pointerdown', 50);
    send(1, 'pointerup', 50);
    target(1).click();
    expect([shift(1), host.opened]).toEqual([0, []]);
    swipe(0, [300, 140]);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(shift(0)).toBe(0);
    swipe(0, [300, 140]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(shift(0)).toBe(0);
  });

  it('eine Aktion schließt die Zeile, setzt den Fokus auf „…“ und läuft dann', async () => {
    const { host, swipe, shift, rows } = await render();
    swipe(0, [300, 140]);
    rows[0].querySelectorAll<HTMLButtonElement>('.swipe-actions button')[1].click();
    expect([shift(0), host.done]).toEqual([0, ['status']]);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Aktionen für Max');
  });

  it('langes Drücken öffnet dasselbe Menü, ohne die Zeile zu öffnen; Bewegung vorher verhindert es', async () => {
    const { fixture, host, send, rows, target } = await render();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    send(0, 'pointerdown', 200);
    send(0, 'pointermove', 200, 130);
    vi.advanceTimersByTime(600);
    fixture.detectChanges();
    expect(rows[0].querySelector('[role="menu"]')).toBeNull();
    send(0, 'pointerup', 200, 130);
    send(0, 'pointerdown', 200);
    vi.advanceTimersByTime(600);
    fixture.detectChanges();
    expect([...rows[0].querySelectorAll('[role="menuitem"]')].map((item) => item.textContent?.trim())).toEqual(['Bearbeiten', 'Status ändern']);
    send(0, 'pointerup', 200);
    const touchend = new Event('touchend', { bubbles: true, cancelable: true });
    target(0).dispatchEvent(touchend);
    expect(touchend.defaultPrevented).toBe(true);
    target(0).click();
    expect(host.opened).toEqual([]);
  });

  it('ohne Aktionen ist es eine gewöhnliche Zeile', async () => {
    const { swipe, shift, rows } = await render();
    swipe(2, [300, 100]);
    expect(shift(2)).toBe(0);
    expect(rows[2].querySelector('.swipe-actions, tk-menu')).toBeNull();
  });
});
