import type { Route } from '@angular/router';
import { routes } from '../../app.routes';
import { APP_ITEMS, MEMBER_ANCHORS, MEMBER_SETTINGS_PATH, MEMBER_TABS, MORE_GROUPS, NAV_ITEMS, TAB_ITEMS, activePath, activeTab, memberTab, pageLabel } from './navigation';

/** Alle Seiten im App-Rahmen aus den echten Routen, `:id` durch `x` ersetzt. */
function shellPages(): string[] {
  const paths: string[] = [];
  const walk = (list: readonly Route[], prefix = '') => {
    for (const route of list) {
      if (route.redirectTo !== undefined) continue;
      const path = route.path ? `${prefix}/${route.path}` : prefix;
      // Leere Kinderliste: Tab unter `/ansicht`, der keine eigene Komponente hat (SCRUM-328).
      if (route.children?.length) walk(route.children, path);
      else paths.push(path.replace(/:\w+/, 'x'));
    }
  };
  walk(routes.filter((route) => route.path === ''));
  return paths;
}

describe('Navigation (SCRUM-318)', () => {
  it('Leiste am Handy: Heute, Termine, Kader, Analyse (dazu „Mehr“)', () => {
    expect(TAB_ITEMS.map((item) => [item.label, item.path])).toEqual([['Heute', '/start'], ['Termine', '/events'], ['Kader', '/kader'], ['Analyse', '/teamanalyse']]);
  });

  it('„Mehr“: Gruppen und Reihenfolge', () => {
    expect(MORE_GROUPS.map((group) => [group.title, group.items.map((item) => item.label)])).toEqual([
      ['Training und Wissen', ['Planung', 'Wissen']],
      ['Mannschaft', ['Aufstellung', 'Messplan', 'Feldtests']],
      ['Analyse', ['Gegneranalyse']],
      ['Verwaltung', ['Zugänge', 'Trainer-Konto anlegen', 'Scout-Zugang anlegen', 'Medizin-Zugang anlegen', 'Daten exportieren', 'Verein']],
    ]);
    expect(APP_ITEMS.map((item) => item.label)).toEqual(['Einstellungen', 'Anpassung']);
  });

  it('jede Seite steht im Menü oder gehört zu einem Eintrag, kein Eintrag doppelt oder ohne Seite', () => {
    const pages = shellPages();
    expect(pages.length).toBeGreaterThan(20);
    const paths = NAV_ITEMS.map((item) => item.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.filter((path) => !pages.includes(path))).toEqual([]);
    // Ohne Eintrag: „Mehr“ selbst, die Suche (Lupe und Suchfeld) und die Ansicht der anderen Rollen.
    // Dazu die Geräte-Einstellungen von Spielern und Eltern: eine Unterseite ihres Tabs „Ich“ (SCRUM-572).
    const members = [...MEMBER_TABS.map((item) => item.path), MEMBER_SETTINGS_PATH];
    expect(pages.filter((page) => !paths.includes(activePath(page))).sort()).toEqual([...members, '/mehr', '/suche'].sort());
  });

  it('die Geräte-Einstellungen von Spielern und Eltern gehören zum Tab „Ich“, nicht zur Trainerseite (SCRUM-572)', () => {
    expect(activePath(MEMBER_SETTINGS_PATH)).toBe('/ansicht/ich');
    expect(memberTab(`${MEMBER_SETTINGS_PATH}?as=player`)).toBe('/ansicht/ich');
    expect(pageLabel(MEMBER_SETTINGS_PATH)).toBe('Einstellungen');
    expect(pageLabel('/ansicht/ich')).toBe('Ich');
  });

  it('Spieler und Eltern: fünf Tabs in fester Reihenfolge, jede Adresse führt in ihren Tab (SCRUM-328)', () => {
    expect(MEMBER_TABS.map((item) => [item.label, item.path])).toEqual([
      ['Heute', '/ansicht'],
      ['Termine', '/ansicht/termine'],
      ['Wissen', '/ansicht/wissen'],
      ['Rangliste', '/ansicht/rangliste'],
      ['Ich', '/ansicht/ich'],
    ]);
    for (const { path } of MEMBER_TABS) expect(memberTab(`${path}?as=x#zugang`)).toBe(path);
    expect(memberTab('/ansicht/gibt-es-nicht')).toBe('/ansicht');
    // Sprungmarken der früheren langen Seite zeigen nur auf Bereiche, die es gibt.
    for (const target of Object.values(MEMBER_ANCHORS)) expect(MEMBER_TABS.map((item) => item.path)).toContain(target);
  });

  it.each([
    ['/start', '/start'],
    ['/willkommen', '/start'],
    ['/aufgaben', '/start'],
    ['/events', '/events'],
    ['/events/e1?reiter=notizen#oben', '/events'],
    ['/kader?status=fit', '/kader'],
    ['/profile', '/kader'],
    ['/profile/p1#einwilligung', '/kader'],
    ['/teamanalyse', '/teamanalyse'],
    ['/mehr', '/mehr'],
    ['/suche', '/mehr'],
    ['/verein/U14', '/mehr'],
  ])('%s markiert den Tab %s', (url, tab) => {
    expect(activeTab(url)).toBe(tab);
  });

  it('alles aus „Mehr“ markiert „Mehr“ und in der Seitenleiste den eigenen Eintrag', () => {
    for (const { path } of [...MORE_GROUPS.flatMap((group) => group.items), ...APP_ITEMS]) {
      expect(activeTab(path)).toBe('/mehr');
      expect(activePath(`${path}?x=1`)).toBe(path);
    }
  });
});
