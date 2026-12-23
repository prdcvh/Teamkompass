import { MAX_EVENTS_PER_BLOCK, eventBlocks } from './event-blocks';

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
});
