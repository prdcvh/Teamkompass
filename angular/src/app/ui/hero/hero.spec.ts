import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { COACH_IMAGES, type CoachMotif, NEUTRAL_MOTIF } from '../../core/motif/coach-motif';
import { Button } from '../button/button';
import type { StatusGroup } from '../status-bar/status-segments';
import { Hero } from './hero';

@Component({
  imports: [Button, Hero],
  template: `
    <tk-hero
      eyebrow="Nächster Termin" heading="Training" meta="Heute" note="Kunstrasen" groupsLabel="Rückmeldungen"
      [motif]="motif()" [groups]="groups()" [number]="number()" [status]="status()" [loading]="loading()" [error]="error()" (retry)="retries = retries + 1"
    >
      <span tkHeroAside>MaMus</span>
      <button tkButton variant="primary" tkHeroAction (click)="clicks = clicks + 1">Anwesenheit erfassen</button>
    </tk-hero>
    <tk-hero heading="22 / 25" unit="fit" [level]="1" />
  `,
})
class Host {
  readonly motif = signal<CoachMotif>({ kind: 'training', image: COACH_IMAGES.training[0] });
  readonly groups = signal<readonly StatusGroup[] | undefined>([{ label: 'zugesagt', value: 18, tone: 'green' }]);
  readonly number = signal<number | null>(null);
  readonly status = signal('');
  readonly loading = signal(false);
  readonly error = signal('');
  clicks = 0;
  retries = 0;
}

describe('tk-hero (SCRUM-487)', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const [hero, figure] = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('tk-hero');
    return { fixture, host: fixture.componentInstance, hero, figure, text: () => hero.textContent!.replace(/\s+/g, '') };
  }

  it('zeigt Titel als Überschrift, Angaben, Balken und Aktion', async () => {
    const { host, hero, text } = await render();
    expect(hero.querySelector('h2')!.textContent).toBe('Training');
    expect(text()).toBe('NächsterTerminHeuteTrainingKunstrasenMaMus18zugesagtAnwesenheiterfassen');
    expect(hero.querySelector('ul')!.getAttribute('aria-label')).toBe('Rückmeldungen');
    hero.querySelector('button')!.click();
    expect(host.clicks).toBe(1);
  });

  it('Kennzahl als Überschrift der gewünschten Ebene; was fehlt, hinterlässt nichts', async () => {
    const { figure } = await render();
    expect(figure.querySelector('h1')!.textContent).toBe('22 / 25 fit');
    expect(figure.querySelectorAll('p, tk-status, tk-status-bar, .hero-top')).toHaveLength(0);
  });

  it('Trikotnummer (auch 0) mit Bedeutung für Vorleseprogramme, Status als Wort mit Farbe', async () => {
    const { fixture, host, hero } = await render();
    expect(hero.querySelector('.hero-number')).toBeNull();
    host.number.set(0);
    host.status.set('Verletzt');
    await fixture.whenStable();
    expect(hero.querySelector('.hero-number')!.textContent).toBe('Rückennummer #0');
    const status = hero.querySelector<HTMLElement>('tk-status')!;
    expect([status.textContent, status.dataset['tone'], status.dataset['pill']]).toEqual(['Verletzt', 'red', '']);
  });

  it('ohne Motiv und nach einem Ladefehler des Bildes: gleicher Inhalt, Aktion bleibt bedienbar', async () => {
    const { fixture, host, hero, text } = await render();
    const before = text();
    hero.querySelector('img')!.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    expect(hero.querySelector('img')).toBeNull();
    expect(text()).toBe(before);
    host.motif.set(NEUTRAL_MOTIF);
    await fixture.whenStable();
    expect(hero.querySelector('tk-coach-backdrop')!.getAttribute('data-image')).toBe('none');
    expect(text()).toBe(before);
    hero.querySelector('button')!.click();
    expect(host.clicks).toBe(1);
  });

  it('Laden: sagt es an und zeigt weder alte Zahlen noch die Aktion', async () => {
    const { fixture, host, hero } = await render();
    host.loading.set(true);
    await fixture.whenStable();
    expect(hero.getAttribute('aria-busy')).toBe('true');
    expect(hero.querySelector('[role="status"]')!.textContent).toBe('Wird geladen …');
    expect(hero.querySelectorAll('h2, button, tk-status-bar')).toHaveLength(0);
    host.loading.set(false);
    await fixture.whenStable();
    expect(hero.hasAttribute('aria-busy')).toBe(false);
    expect(hero.querySelector('button')!.textContent).toBe('Anwesenheit erfassen');
  });

  it('Fehler: Text statt alter Zahlen, „Erneut versuchen“ meldet sich', async () => {
    const { fixture, host, hero } = await render();
    host.error.set('Termin konnte nicht geladen werden.');
    await fixture.whenStable();
    expect(hero.querySelector('[role="status"]')!.textContent).toBe('Termin konnte nicht geladen werden.');
    expect(hero.querySelector('tk-status-bar')).toBeNull();
    hero.querySelector('button')!.click();
    expect([host.retries, host.clicks]).toEqual([1, 0]);
  });
});
