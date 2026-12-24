import { PROFILE_TABS, PROFILE_VIEWS, type ProfileView, tabOf, viewFromAddress } from './profile-areas';

describe('Bereiche des Spielerprofils (SCRUM-326)', () => {
  it('jede Unteransicht liegt unter einem der drei Reiter', () => {
    const tabs = PROFILE_TABS.map((tab) => tab.value);
    for (const view of Object.keys(PROFILE_VIEWS) as ProfileView[]) expect(tabs, view).toContain(tabOf(view));
    expect(tabOf('historie')).toBe('uebersicht');
    expect(tabOf('wachstum')).toBe('belastung');
  });

  it('Adresse: Bereich, Sprungziel, Unbekanntes', () => {
    expect(viewFromAddress(null, null)).toBe('uebersicht');
    expect(viewFromAddress('belastung', null)).toBe('belastung');
    expect(viewFromAddress('messwerte', null)).toBe('messwerte');
    expect(viewFromAddress('gibtesnicht', null)).toBe('uebersicht');
    expect(viewFromAddress('toString', null)).toBe('uebersicht');
  });

  it.each([
    ['einwilligung', 'verwaltung'],
    ['gl-title', 'wachstum'],
    ['plans-title', 'entwicklung'],
    ['absences-title', 'abwesenheiten'],
    ['measurements-title', 'messwerte'],
  ])('Sprungziel #%s öffnet „%s“, auch wenn ein anderer Bereich in der Adresse steht', (fragment, view) => {
    expect(viewFromAddress(null, fragment)).toBe(view);
    expect(viewFromAddress('entwicklung', fragment)).toBe(view);
  });

  it('ein unbekanntes Sprungziel lässt den Bereich stehen', () => {
    expect(viewFromAddress('belastung', 'irgendwas')).toBe('belastung');
  });
});
