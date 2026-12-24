import type { Route } from '@angular/router';
import { routes } from '../../app.routes';
import { APP_ITEMS, MORE_GROUPS, NAV_ITEMS, TAB_ITEMS, activePath, activeTab } from './navigation';

/** Alle Seiten im App-Rahmen aus den echten Routen, `:id` durch `x` ersetzt. */
function shellPages(): string[] {
  const paths: string[] = [];
  const walk = (list: readonly Route[], prefix = '') => {
    for (const route of list) {
      if (route.redirectTo !== undefined) continue;
      const path = route.path ? `${prefix}/${route.path}` : prefix;
      if (route.children) walk(route.children, path);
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
    expect(pages.filter((page) => !paths.includes(activePath(page))).sort()).toEqual(['/ansicht', '/mehr', '/suche']);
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
