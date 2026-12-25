import { DRAW_COUNTS, MAX_TEAM_NAME, TEAM_COLORS, type LiveTeam, defaultTeamName, draftTeams, drawTeams, groupByTeam, newTeamId, nextColor, pickedChanges, teamFromDoc, teamViews } from './live-teams';

const team = (id: string, name: string, order: number, color: LiveTeam['color'] = 'red'): LiveTeam => ({ id, name, color, order });
const row = (id: string) => ({ id, label: id.toUpperCase(), name: id });

describe('Live-Teams (Logik, SCRUM-561)', () => {
  it('Name zur Farbe; gibt es ihn schon, mit Nummer; jeder Vorschlag passt ins Feld', () => {
    expect(defaultTeamName('red', [])).toBe('Team Rot');
    expect(defaultTeamName('red', ['team rot', 'Team Rot 2'])).toBe('Team Rot 3');
    for (const color of TEAM_COLORS) expect(defaultTeamName(color.key, [`Team ${color.label}`]).length).toBeLessThanOrEqual(MAX_TEAM_NAME);
  });

  it('schlägt die erste freie Farbe vor, auch wenn alle vergeben sind', () => {
    expect(nextColor([])).toBe('red');
    expect(nextColor([team('a', 'A', 1, 'red'), team('b', 'B', 2, 'yellow')])).toBe('blue');
    expect(nextColor(TEAM_COLORS.map((color, index) => team(color.key, color.label, index, color.key)))).toBe('red');
  });

  it('feste Reihenfolge nach dem Anlegen; gleiche Namen werden nummeriert', () => {
    const views = teamViews([team('z', 'Team Rot', 3), team('b', 'Team Blau', 1), team('a', 'Team Rot', 2)]);
    expect(views.map((view) => `${view.id}:${view.label}`)).toEqual(['b:Team Blau', 'a:Team Rot', 'z:Team Rot 2']);
  });

  it('verträgt unvollständige Daten', () => {
    expect(teamFromDoc('x', {})).toEqual({ id: 'x', name: 'Team', color: 'white', order: 0 });
    expect(teamFromDoc('x', { name: ' Füchse ', color: 'pink', order: '1' })).toEqual({ id: 'x', name: 'Füchse', color: 'white', order: 0 });
  });

  it('verteilt nur Anwesende; Zuordnungen zu unbekannten Teams zählen als „Ohne Team“', () => {
    const groups = groupByTeam([row('a'), row('b'), row('c')], [team('t1', 'Rot', 1)], new Map([['a', 't1'], ['b', 'weg'], ['fehlt', 't1']]));
    expect(groups.byTeam.get('t1')?.map((entry) => entry.id)).toEqual(['a']);
    expect(groups.without.map((entry) => entry.id)).toEqual(['b', 'c']);
  });

  it('nur angetippte Spieler werden geändert, verglichen mit dem jetzigen Stand', () => {
    const now = new Map([['a', 't1'], ['b', 't2'], ['c', 't2']]);
    // d: angetippt und wieder abgewählt; c: abgewählt, aber ein anderer Trainer hat ihn schon umgesetzt.
    const picks = new Map([['a', true], ['b', true], ['c', false], ['d', false]]);
    expect(pickedChanges('t1', picks, now)).toEqual({ assign: ['b'], release: [] });
    expect(pickedChanges('t2', new Map([['b', false]]), now)).toEqual({ assign: [], release: ['b'] });
  });

  it('Kennungen passen zu den Datenbank-Regeln', () => {
    for (let i = 0; i < 50; i++) expect(newTeamId()).toMatch(/^[A-Za-z0-9]{8,40}$/);
  });
});

describe('Teams auslosen (Logik, SCRUM-563)', () => {
  const ids = (count: number) => Array.from({ length: count }, (_, index) => `p${index}`);
  /** Feste Folge statt Zufall: dieselbe Saat gibt dieselbe Verteilung. */
  const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

  it('verteilt jeden genau einmal, gleichmäßig auch bei ungerader Zahl', () => {
    for (const count of DRAW_COUNTS) {
      for (const players of [count, 7, 11, 12, 22]) {
        const teams = drawTeams(ids(players), count, seeded(players));
        expect(teams).toHaveLength(count);
        expect(teams.flat().sort()).toEqual(ids(players).sort());
        const sizes = teams.map((team) => team.length);
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('weniger Spieler als Teams: keine Teams', () => {
    expect(drawTeams(ids(1), 2, seeded(1))).toEqual([]);
    expect(drawTeams(ids(3), 4, seeded(1))).toEqual([]);
    expect(drawTeams([], 2, seeded(1))).toEqual([]);
  });

  it('mischt nach dem übergebenen Zufall (Fisher-Yates), jede Reihenfolge kommt vor', () => {
    expect(drawTeams(ids(4), 2, () => 0)).toEqual([['p1', 'p3'], ['p2', 'p0']]);
    const orders = new Set<string>();
    for (const a of [0, 1, 2]) for (const b of [0, 1]) {
      const picks = [(a + 0.5) / 3, (b + 0.5) / 2];
      orders.add(drawTeams(ids(3), 3, () => picks.shift()!).flat().join());
    }
    expect(orders.size).toBe(6);
  });

  it('neue Teams: Farben ab der ersten, Namen dazu, eigene Kennungen, Reihenfolge', () => {
    const drafts = draftTeams([['a'], ['b'], ['c']], 100);
    expect(drafts.map((draft) => `${draft.create.name}:${draft.create.color}:${draft.create.order}`)).toEqual(['Team Rot:red:100', 'Team Blau:blue:101', 'Team Gelb:yellow:102']);
    expect(new Set(drafts.map((draft) => draft.id)).size).toBe(3);
  });
});
