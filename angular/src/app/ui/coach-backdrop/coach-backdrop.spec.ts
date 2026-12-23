import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { COACH_MOTIFS, type CoachMotif, coachMotif } from '../../core/motif/coach-motif';
import { CoachBackdrop } from './coach-backdrop';

@Component({
  imports: [CoachBackdrop],
  template: `<tk-coach-backdrop [motif]="motif()" [size]="size()"><h3>{{ title() }}</h3><button type="button">Öffnen</button></tk-coach-backdrop>`,
})
class Host {
  readonly motif = signal<CoachMotif>(coachMotif({ eventType: 'Training' }));
  readonly size = signal<'hero' | 'compact'>('hero');
  readonly title = signal('Mannschaftstraining');
}

describe('CoachBackdrop (SCRUM-486)', () => {
  const render = () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const element = (fixture.nativeElement as HTMLElement).querySelector('tk-coach-backdrop')!;
    const img = () => element.querySelector('img');
    const fail = () => {
      img()!.dispatchEvent(new Event('error'));
      fixture.detectChanges();
    };
    return { fixture, element, img, fail, host: fixture.componentInstance };
  };

  it('zeigt das Motiv als Schmuck mit AVIF und WebP aus der App', () => {
    const { element, img } = render();
    expect(element.getAttribute('data-motif')).toBe('training');
    expect(element.getAttribute('data-image')).toBe('yes');
    expect([...element.querySelectorAll('source')].map((s) => s.getAttribute('type'))).toEqual(['image/avif', 'image/webp']);
    expect(element.querySelector('source')!.getAttribute('srcset')).toBe(COACH_MOTIFS.training.image!.avif);
    expect(img()!.getAttribute('src')).toBe('assets/coach/training-720.webp');
    expect(img()!.getAttribute('alt')).toBe('');
    expect(element.querySelector('picture')!.getAttribute('aria-hidden')).toBe('true');
  });

  it.each(['matchday', 'break', 'neutral'] as const)('%s: neutrale Fläche ohne Bild, Inhalt bleibt', (kind) => {
    const { fixture, element, host } = render();
    host.motif.set(COACH_MOTIFS[kind]);
    fixture.detectChanges();
    expect(element.querySelector('picture')).toBeNull();
    expect(element.getAttribute('data-image')).toBe('none');
    expect(element.querySelector('h3')!.textContent).toBe('Mannschaftstraining');
    expect(element.querySelector('button')).not.toBeNull();
  });

  it('Ladefehler: Bild verschwindet, Fläche, Größe und Inhalt bleiben', () => {
    const { element, fail } = render();
    fail();
    expect(element.querySelector('picture')).toBeNull();
    expect(element.getAttribute('data-image')).toBe('none');
    expect(element.getAttribute('data-motif')).toBe('training');
    expect(element.getAttribute('data-size')).toBe('hero');
    expect(element.querySelector('h3')!.textContent).toBe('Mannschaftstraining');
  });

  it('nach einem Ladefehler wird ein anderes Bild neu versucht', () => {
    const { fixture, element, img, fail, host } = render();
    fail();
    host.motif.set({ kind: 'matchday', image: { avif: 'a.avif 720w', webp: 'a.webp 720w', fallback: 'a.webp' } });
    fixture.detectChanges();
    expect(element.getAttribute('data-image')).toBe('yes');
    expect(img()!.getAttribute('src')).toBe('a.webp');
  });

  it.each(['1. FC Königstein U14', 'SG Sehr-Lange-Vereinsnamen-Gemeinschaft Oberursel/Steinbach 1946 e. V. U19', ''])(
    'trägt beliebige Teamdaten, ohne das Motiv zu ändern: „%s“',
    (title) => {
      const { fixture, element, host } = render();
      host.title.set(title);
      host.size.set('compact');
      fixture.detectChanges();
      expect(element.querySelector('h3')!.textContent).toBe(title);
      expect(element.getAttribute('data-motif')).toBe('training');
      expect(element.getAttribute('data-size')).toBe('compact');
    },
  );
});
