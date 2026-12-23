import { TestBed } from '@angular/core/testing';
import { TextSizeService } from './text-size.service';

describe('TextSizeService (SCRUM-313)', () => {
  const root = document.documentElement;
  const screen = (width: number, rem: number) => {
    Object.defineProperty(root, 'clientWidth', { configurable: true, value: width });
    root.style.fontSize = `${rem}px`;
  };

  afterEach(() => {
    delete (root as { clientWidth?: number }).clientWidth;
    root.style.fontSize = '';
    root.removeAttribute('data-large-text');
  });

  it('lässt normale Schrift auch auf dem schmalsten Handy unverändert', () => {
    screen(320, 16);
    TestBed.inject(TextSizeService);
    expect(root.hasAttribute('data-large-text')).toBe(false);
  });

  it('erkennt große Schrift am Handy, am Rechner mit gleicher Schrift nicht', () => {
    screen(390, 32);
    TestBed.inject(TextSizeService);
    expect(root.hasAttribute('data-large-text')).toBe(true);
    screen(1440, 32);
    dispatchEvent(new Event('resize'));
    expect(root.hasAttribute('data-large-text')).toBe(false);
  });

  it('misst nach der Rückkehr in die App neu (Schrift in den Einstellungen geändert)', () => {
    screen(390, 16);
    TestBed.inject(TextSizeService);
    screen(390, 24);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(root.hasAttribute('data-large-text')).toBe(true);
  });
});
