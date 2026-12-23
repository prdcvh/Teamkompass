import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Button } from './button';

@Component({
  imports: [Button],
  template: `
    <button tkButton type="submit" variant="danger" [loading]="busy()" (click)="clicks = clicks + 1">Löschen</button>
    <button tkButton size="icon" truncate class="own" [attr.aria-busy]="own()" aria-label="Bearbeiten"></button>
  `,
})
class Host {
  readonly busy = signal(false);
  readonly own = signal(true);
  clicks = 0;
}

describe('Knopf (SCRUM-314)', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const [first, second] = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')];
    return { fixture, first, second };
  }

  it('gibt Variante, Größe und Kürzen als Attribute weiter', async () => {
    const { first, second } = await render();
    expect(first.dataset['variant']).toBe('danger');
    expect(first.type).toBe('submit');
    expect(first.hasAttribute('data-truncate')).toBe(false);
    expect(second.dataset['size']).toBe('icon');
    expect(second.hasAttribute('data-truncate')).toBe(true);
  });

  it('lädt: Kreisel, aria-busy, Klicks wirkungslos, Fokus bleibt', async () => {
    const { fixture, first } = await render();
    first.click();
    expect(fixture.componentInstance.clicks).toBe(1);
    first.focus();
    fixture.componentInstance.busy.set(true);
    await fixture.whenStable();
    expect(first.querySelector('.tk-loading')).not.toBeNull();
    expect(first.getAttribute('aria-busy')).toBe('true');
    expect(first.getAttribute('aria-disabled')).toBe('true');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    first.dispatchEvent(click);
    expect(fixture.componentInstance.clicks).toBe(1);
    expect(click.defaultPrevented).toBe(true); // auch kein Abschicken des Formulars
    expect(document.activeElement).toBe(first);

    fixture.componentInstance.busy.set(false);
    await fixture.whenStable();
    expect(first.querySelector('.tk-loading')).toBeNull();
    expect(first.hasAttribute('aria-busy')).toBe(false);
    expect(first.hasAttribute('aria-disabled')).toBe(false);
    first.click();
    expect(fixture.componentInstance.clicks).toBe(2);
  });

  it('lässt ein aria-busy der Seite stehen', async () => {
    const { second } = await render();
    expect(second.getAttribute('aria-busy')).toBe('true');
  });
});
