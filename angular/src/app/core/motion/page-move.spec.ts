import { pageMove, type PageChange, type PageMove } from './page-move';

const move = (from: string, to: string, extra: Partial<PageChange> = {}): PageMove => pageMove({ from, to, steps: null, replaced: false, sidebar: false, ...extra });

describe('Richtung des Seitenwechsels (SCRUM-315)', () => {
  it.each([
    ['/kader?status=fit', '/profile/p1', 'forward'],
    ['/start', '/events/e1', 'forward'],
    ['/start', '/aufgaben', 'forward'],
    ['/mehr', '/planung', 'forward'],
    ['/events/e1', '/events/e1/live', 'forward'],
    ['/events/e1', '/aufstellung', 'forward'],
    ['/events/e1/live', '/events/e1', 'back'],
    ['/verein/U14', '/verein', 'back'],
    ['/planung', '/mehr', 'back'],
    ['/profile/p1', '/kader', 'back'],
    ['/kader', '/events', 'fade'],
    ['/profile/p1', '/events', 'fade'],
    ['/suche', '/kader', 'fade'],
  ] as const)('Handy: %s → %s = %s', (from, to, expected) => {
    expect(move(from, to)).toBe(expected);
  });

  it('gleiche Seite mit anderem Inhalt sowie Anmeldung, Teamwechsel und Abmelden: kein Übergang', () => {
    for (const [from, to] of [['/kader', '/kader?status=fit'], ['/profile/p1', '/profile/p2'], ['/profile', '/profile/p1'], ['/anmelden', '/start'], ['/start', '/abmelden'], ['/kader', '/team-waehlen']]) {
      expect(move(from, to), `${from} → ${to}`).toBe('none');
    }
  });

  it('Sprung im Verlauf: zurück, vor und der rückgängig gemachte Tabwechsel', () => {
    expect(move('/profile/p1', '/start', { steps: -2 })).toBe('back');
    expect(move('/events/e1', '/profile/p1', { steps: -1 })).toBe('back');
    expect(move('/kader', '/profile/p1', { steps: 1 })).toBe('forward');
    expect(move('/kader', '/events/e1', { steps: -1 })).toBe('fade');
    expect(move('/kader', '/start', { steps: -1 })).toBe('fade');
  });

  it('„‹“ ohne Herkunft ersetzt den Eintrag und geht trotzdem nach rechts zurück', () => {
    expect(move('/trainer-konto', '/zugaenge', { replaced: true })).toBe('back');
    expect(move('/trainer-konto', '/zugaenge')).toBe('forward');
  });

  it('Computer: Menüeinträge der Seitenleiste sind gleichrangig', () => {
    expect(move('/kader', '/planung', { sidebar: true })).toBe('fade');
    expect(move('/planung', '/einstellungen', { sidebar: true })).toBe('fade');
    expect(move('/kader', '/profile/p1', { sidebar: true })).toBe('forward');
    expect(move('/profile/p1', '/kader', { sidebar: true })).toBe('back');
  });
});
