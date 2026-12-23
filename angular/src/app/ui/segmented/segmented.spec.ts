import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Segmented, type SegmentOption } from './segmented';

@Component({
  imports: [Segmented],
  template: `<tk-segmented label="Zeitraum" idPrefix="span" [panel]="panel()" [options]="options()" [value]="value()" (valueChange)="picked($event)" />`,
})
class Host {
  readonly panel = signal('');
  readonly value = signal<string | null>('week');
  readonly options = signal<readonly SegmentOption[]>([
    { value: 'week', label: 'Woche' },
    { value: 'month', label: 'Monat', disabled: true },
    { value: 'season', label: 'Saison' },
  ]);
  readonly events: string[] = [];
  picked(value: string): void {
    this.events.push(value);
    this.value.set(value);
  }
}

describe('Umschalter (SCRUM-314)', () => {
  async function render(setup?: (host: Host) => void) {
    const fixture = TestBed.createComponent(Host);
    setup?.(fixture.componentInstance);
    await fixture.whenStable();
    const group = (fixture.nativeElement as HTMLElement).querySelector('tk-segmented')!;
    const buttons = [...group.querySelectorAll('button')];
    const press = async (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(event);
      await fixture.whenStable();
      return event;
    };
    return { fixture, host: fixture.componentInstance, group, buttons, press };
  }

  it('ist eine benannte Auswahlgruppe mit einem einzigen Tab-Stopp', async () => {
    const { group, buttons } = await render();
    expect(group.getAttribute('role')).toBe('radiogroup');
    expect(group.getAttribute('aria-label')).toBe('Zeitraum');
    expect(buttons.map((b) => [b.id, b.getAttribute('role'), b.getAttribute('aria-checked'), b.tabIndex])).toEqual([
      ['span-week', 'radio', 'true', 0],
      ['span-month', 'radio', 'false', -1],
      ['span-season', 'radio', 'false', -1],
    ]);
  });

  it('meldet nur eine neue Wahl und folgt dem Wert des Aufrufers', async () => {
    const { fixture, host, buttons } = await render();
    buttons[0].click();
    expect(host.events).toEqual([]);
    buttons[2].click();
    await fixture.whenStable();
    expect(host.events).toEqual(['season']);
    expect(buttons[2].getAttribute('aria-checked')).toBe('true');
    expect(buttons.map((b) => b.tabIndex)).toEqual([-1, -1, 0]);
  });

  it('wählt mit Pfeiltasten reihum, überspringt Deaktiviertes; Pos1 und Ende springen', async () => {
    const { host, buttons, press } = await render();
    buttons[0].focus();
    expect((await press('ArrowRight')).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(buttons[2]);
    await press('ArrowDown');
    expect(document.activeElement).toBe(buttons[0]);
    await press('End');
    await press('Home');
    expect(host.events).toEqual(['season', 'week', 'season', 'week']);
    expect((await press('a')).defaultPrevented).toBe(false);
  });

  it('ohne Wahl ist die erste wählbare Möglichkeit erreichbar', async () => {
    const { buttons } = await render((host) => {
      host.value.set(null);
      host.options.update(([first, ...rest]) => [{ ...first, disabled: true }, ...rest]);
    });
    expect(buttons.map((b) => b.tabIndex)).toEqual([-1, -1, 0]);
  });

  it('wechselt er Bereiche, sind es Reiter; der offene Reiter meldet sich auch', async () => {
    const { host, group, buttons, press } = await render((h) => h.panel.set('panel'));
    expect(group.getAttribute('role')).toBe('tablist');
    expect(buttons[0].getAttribute('role')).toBe('tab');
    expect(buttons[0].getAttribute('aria-selected')).toBe('true');
    expect(buttons[0].getAttribute('aria-controls')).toBe('panel');
    expect(buttons[0].hasAttribute('aria-checked')).toBe(false);
    buttons[0].click();
    expect(host.events).toEqual(['week']);
    buttons[0].focus();
    expect((await press('ArrowDown')).defaultPrevented).toBe(false);
  });
});
