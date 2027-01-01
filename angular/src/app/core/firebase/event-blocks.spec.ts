import { MAX_EVENTS_PER_BLOCK, eventBlocks, ruleReadKey } from './event-blocks';

describe('eventBlocks (SCRUM-513)', () => {
  const eventOf = (item: string) => (item.startsWith('e') ? item.split('/')[0] : null);

  it('hält die Reihenfolge und nimmt höchstens acht Termine je Block', () => {
    const items = Array.from({ length: 20 }, (_, index) => [`e${index}`, `e${index}/r1`, `e${index}/r2`]).flat();
    const blocks = eventBlocks(items, eventOf, 450);
    expect(blocks.flat()).toEqual(items);
    expect(blocks.map((block) => new Set(block.map(eventOf)).size)).toEqual([MAX_EVENTS_PER_BLOCK, MAX_EVENTS_PER_BLOCK, 4]);
  });

  it('beachtet die Blockgröße, auch ohne Termine', () => {
    expect(eventBlocks(['a', 'b', 'c'], eventOf, 2)).toEqual([['a', 'b'], ['c']]);
    expect(eventBlocks(['e1/a', 'e1/b', 'e1/c'], eventOf, 2)).toEqual([['e1/a', 'e1/b'], ['e1/c']]);
    expect(eventBlocks([], eventOf, 2)).toEqual([]);
  });

  it('zählt auch Spieler, deren Dokument die Regeln nachschlagen (SCRUM-578)', () => {
    const key = (path: string) => ruleReadKey(path.split('/'));
    expect(key('events/e1/ratings/p1')).toBe('events/e1');
    for (const group of ['absences', 'measurements', 'maturity']) expect(key(`players/p1/${group}/x`)).toBe('players/p1');
    for (const path of ['players/p1', 'players/p1/developmentPlans/d1', 'opponents/o1']) expect(key(path)).toBeNull();
    const paths = Array.from({ length: 20 }, (_, index) => `players/p${index}/absences/a`);
    expect(eventBlocks(paths, key, 450).map((block) => block.length)).toEqual([MAX_EVENTS_PER_BLOCK, MAX_EVENTS_PER_BLOCK, 4]);
  });
});
