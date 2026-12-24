import { q, qa, renderProfile, renderProfileExtras, text } from './testing/profile-fixture';

describe('Profil: Aktionen am Spieler (SCRUM-325)', () => {
  it('Trainer haben oben ein Menü mit denselben Aktionen wie im Kader und dem Weg zu den Zugängen', async () => {
    const fixture = (await renderProfile()).fixture;
    const open = async (label: string) => {
      q<HTMLButtonElement>(fixture, 'tk-player-actions tk-menu > button')!.click();
      await fixture.whenStable();
      const items = qa<HTMLButtonElement>(fixture, 'tk-player-actions [role="menuitem"]');
      items.find((item) => text(item) === label)!.click();
      await fixture.whenStable();
      return items.map(text);
    };
    expect(q(fixture, 'tk-player-actions tk-menu > button')!.getAttribute('aria-label')).toBe('Aktionen für Jonas Keller');
    expect(await open('Status ändern')).toEqual(['Bearbeiten', 'Status ändern', 'Spieler-Zugänge verwalten']);
    expect(text(q(fixture, 'tk-status-dialog .player-name'))).toBe('Jonas Keller');
    expect(q<HTMLInputElement>(fixture, 'tk-status-dialog input[type="date"]')!.value).toBe('2026-12-01');
    await open('Bearbeiten');
    expect(q<HTMLInputElement>(fixture, 'tk-player-dialog input')!.value).toBe('Jonas Keller');
  });

  it('ohne Trainerrolle gibt es das Menü nicht', async () => {
    const { fixture } = await renderProfileExtras('physio');
    expect(q(fixture, 'tk-player-actions')).toBeNull();
  });
});
