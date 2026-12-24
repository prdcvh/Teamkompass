import { choice, q, qa, render, text, type } from './testing/squad-fixture';

describe('Kader: suchen, filtern, sortieren', () => {
  it('sucht, filtert nach Position und Status und setzt Filter zurück', async () => {
    const fixture = await render();
    type(q<HTMLInputElement>(fixture, 'input[type="search"]')!, 'wagner');
    fixture.detectChanges();
    expect(qa(fixture, 'tbody tr')).toHaveLength(1);
    type(q<HTMLInputElement>(fixture, 'input[type="search"]')!, 'xyz');
    fixture.detectChanges();
    expect(text(q(fixture, '.empty'))).toContain('Kein Spieler passt');
    qa<HTMLButtonElement>(fixture, '.empty button')[0].click();
    fixture.detectChanges();
    expect(qa(fixture, 'tbody tr')).toHaveLength(3);

    q<HTMLButtonElement>(fixture, '.filter-button')!.click();
    await fixture.whenStable();
    expect(text(q(fixture, 'dialog[open] h2') ?? q(fixture, 'tk-squad-filter h2'))).toBe('Filtern und sortieren');
    choice(fixture, 'RA').click();
    await fixture.whenStable();
    expect(qa(fixture, 'tbody tr').map(text)[0]).toContain('Jan Braun');
    expect(q(fixture, '.filter-button')!.getAttribute('aria-label')).toBe('Filtern und sortieren, 1 aktiv');
    choice(fixture, 'TW').click(); // es gilt immer nur eine Position
    await fixture.whenStable();
    expect(qa(fixture, 'tbody tr').map(text)[0]).toContain('Jonas Keller');
    choice(fixture, 'TW').click(); // nochmals antippen hebt auf
    await fixture.whenStable();
    expect(qa(fixture, 'tbody tr')).toHaveLength(3);
  });

  it('Status-Zähler ist zugleich Filter: antippen filtert, nochmals antippen hebt auf (SCRUM-325)', async () => {
    const fixture = await render();
    const hurt = () => qa<HTMLButtonElement>(fixture, '.bar-legend button').find((b) => text(b).endsWith('Verletzt'))!;
    hurt().click();
    await fixture.whenStable();
    expect(hurt().getAttribute('aria-pressed')).toBe('true');
    expect(qa(fixture, 'tbody a.name-link').map(text)).toEqual(['17 · Jan Braun']);
    expect(text(q(fixture, '.hero-title'))).toBe('2 / 3 fit'); // die Zähler bleiben
    hurt().click();
    await fixture.whenStable();
    expect(hurt().getAttribute('aria-pressed')).toBe('false');
    expect(qa(fixture, 'tbody tr')).toHaveLength(3);
  });

  it('sortiert nach Name; aktive Filter und Sortierung sind einzeln entfernbar (SCRUM-325)', async () => {
    const fixture = await render();
    choice(fixture, 'Name (A–Z)').click();
    qa<HTMLButtonElement>(fixture, '.bar-legend button')[0].click();
    await fixture.whenStable();
    expect(qa(fixture, 'tbody tr strong').map(text)).toEqual(['2 · Elias Wagner', '1 · Jonas Keller']);
    const active = () => qa<HTMLButtonElement>(fixture, '.active button');
    expect(active().map((b) => b.getAttribute('aria-label'))).toEqual(['Entfernen: Fit', 'Entfernen: Sortiert: Name (A–Z)']);
    active()[0].click();
    await fixture.whenStable();
    expect(qa(fixture, 'tbody tr strong').map(text)).toEqual(['2 · Elias Wagner', '17 · Jan Braun', '1 · Jonas Keller']);
    active()[0].click();
    await fixture.whenStable();
    expect(active()).toHaveLength(0);
    expect(qa(fixture, 'tbody tr strong').map(text)[0]).toBe('1 · Jonas Keller');
  });
});
