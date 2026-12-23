import { TestBed } from '@angular/core/testing';
import { Toast } from './toast';
import { TOAST_ACTION_MS, TOAST_MS, ToastService } from './toast.service';

describe('Kurzmeldung (SCRUM-314)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function render() {
    const fixture = TestBed.createComponent(Toast);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const service = TestBed.inject(ToastService);
    const said = (role: string) => root.querySelector(`[role="${role}"]`)?.textContent?.trim();
    return { root, service, said, update: () => fixture.detectChanges() };
  }

  it('die Vorlese-Bereiche stehen schon vor der ersten Meldung da', () => {
    const { root, service, said, update } = render();
    const region = root.querySelector('[role="status"]');
    expect(region).not.toBeNull();
    service.show('Gespeichert');
    update();
    expect(root.querySelector('[role="status"]')).toBe(region);
    expect(said('status')).toBe('Gespeichert');
    expect(said('alert')).toBe('');
  });

  it('dieselbe Meldung zweimal ist ein neuer Text (wird erneut vorgelesen)', () => {
    const { root, service, update } = render();
    service.show('Gespeichert');
    update();
    const before = root.querySelector('[role="status"] > span');
    service.show('Gespeichert');
    update();
    expect(root.querySelector('[role="status"] > span')).not.toBe(before);
  });

  it('Fehler melden sich sofort', () => {
    const { service, said, update } = render();
    service.show('Nicht gespeichert', { tone: 'error' });
    update();
    expect([said('status'), said('alert')]).toEqual(['', 'Nicht gespeichert']);
  });

  it('verschwindet von selbst; mit Aktion erst später', () => {
    const { service } = render();
    service.show('Gespeichert');
    vi.advanceTimersByTime(TOAST_MS);
    expect(service.current()).toBeNull();
    service.show('Gelöscht', { action: { label: 'Rückgängig', run: () => undefined } });
    vi.advanceTimersByTime(TOAST_ACTION_MS - 1);
    expect(service.current()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(service.current()).toBeNull();
  });

  it('eine neue Meldung ersetzt die alte und bekommt ihre volle Zeit', () => {
    const { service } = render();
    service.show('Eins');
    vi.advanceTimersByTime(TOAST_MS - 100);
    service.show('Zwei');
    vi.advanceTimersByTime(TOAST_MS - 100);
    expect(service.current()?.text).toBe('Zwei');
  });

  it('wartet, solange Maus oder Fokus darauf liegt', () => {
    const { root, service } = render();
    service.show('Gespeichert');
    root.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(TOAST_ACTION_MS * 2);
    expect(service.current()).not.toBeNull();
    root.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(TOAST_MS);
    expect(service.current()).toBeNull();
  });

  it('„Rückgängig“ läuft genau einmal, schließt und gibt den Fokus zurück', () => {
    const { root, service, update } = render();
    const before = document.body.appendChild(document.createElement('button'));
    before.focus();
    const run = vi.fn();
    service.show('Gelöscht', { action: { label: 'Rückgängig', run } });
    update();
    const action = root.querySelector('button')!;
    expect(action.textContent?.trim()).toBe('Rückgängig');
    action.focus();
    action.click();
    update();
    expect(run).toHaveBeenCalledTimes(1);
    expect(root.querySelector('button')).toBeNull();
    expect(document.activeElement).toBe(before);
    before.remove();
  });

  it('eine Aktion darf selbst wieder eine Meldung zeigen; Esc schließt', () => {
    const { root, service, update } = render();
    service.show('Nicht gespeichert', { tone: 'error', action: { label: 'Erneut versuchen', run: () => service.show('Gespeichert') } });
    update();
    root.querySelector('button')!.click();
    expect(service.current()?.text).toBe('Gespeichert');
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(service.current()).toBeNull();
  });
});
