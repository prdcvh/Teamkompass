import { TestBed } from '@angular/core/testing';
import { PressFeedback } from './press-feedback.service';

describe('Gedrückter Zustand (SCRUM-315)', () => {
  let page: HTMLElement;
  const el = (selector: string) => page.querySelector<HTMLElement>(selector)!;
  const pressed = () => [...page.querySelectorAll('[data-pressed]')].map((target) => target.id);
  const fire = (type: string, target: string, init: Partial<PointerEventInit> = {}) =>
    el(target).dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, ...init }), { pointerId: init.pointerId ?? 1, pointerType: init.pointerType ?? 'touch' }));

  beforeEach(() => {
    page = document.createElement('div');
    page.innerHTML = `<button id="a"><span id="in">A</span></button><button id="b" disabled>B</button><a id="link" href="#">L</a>
      <label id="row">Schalter <input id="switch" type="checkbox"></label><label id="field">Name <input id="text"></label><p id="none">Text</p>`;
    document.body.append(page);
    vi.useFakeTimers();
    TestBed.inject(PressFeedback);
  });
  afterEach(() => {
    page.remove();
    vi.useRealTimers();
  });

  it('beim Aufsetzen sofort, beim Loslassen weg; ein kurzer Tipp bleibt 100 ms sichtbar', () => {
    fire('pointerdown', '#in');
    expect(pressed()).toEqual(['a']);
    fire('pointerup', '#in');
    expect(pressed()).toEqual(['a']);
    vi.advanceTimersByTime(100);
    expect(pressed()).toEqual([]);
  });

  it('Finger wegziehen oder scrollen hebt ihn auf', () => {
    fire('pointerdown', '#a', { clientX: 10, clientY: 10 });
    fire('pointermove', '#a', { clientX: 14, clientY: 14 });
    expect(pressed()).toEqual(['a']);
    fire('pointermove', '#a', { clientX: 10, clientY: 30 });
    expect(pressed()).toEqual([]);
    fire('pointerdown', '#link');
    fire('pointercancel', '#link');
    expect(pressed()).toEqual([]);
  });

  it('Maus: weg und wieder zurück', () => {
    fire('pointerdown', '#a', { pointerType: 'mouse' });
    fire('pointermove', '#none', { pointerType: 'mouse' });
    expect(pressed()).toEqual([]);
    fire('pointermove', '#in', { pointerType: 'mouse' });
    expect(pressed()).toEqual(['a']);
  });

  it('zwei Finger gleichzeitig (Live-Modus)', () => {
    fire('pointerdown', '#a');
    fire('pointerdown', '#link', { pointerId: 2 });
    expect(pressed()).toEqual(['a', 'link']);
  });

  it('Zeile mit Schalter samt Schalter; gesperrte Knöpfe, Textfelder und Text nicht', () => {
    fire('pointerdown', '#row');
    expect(pressed()).toEqual(['row', 'switch']);
    fire('pointercancel', '#row');
    for (const target of ['#b', '#field', '#none']) fire('pointerdown', target);
    expect(pressed()).toEqual([]);
  });

  it('Tastatur: Leertaste und Eingabe bis zum Loslassen', () => {
    el('#a').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(pressed()).toEqual(['a']);
    vi.advanceTimersByTime(200);
    el('#a').dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
    expect(pressed()).toEqual([]);
  });
});
