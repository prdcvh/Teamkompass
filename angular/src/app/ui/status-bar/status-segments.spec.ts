import { type StatusGroup, UNASSIGNED, statusSegments } from './status-segments';

const sumOfShares = (groups: readonly StatusGroup[], total?: number) => statusSegments(groups, total).segments.reduce((sum, { share }) => sum + share, 0);

describe('statusSegments (SCRUM-487)', () => {
  it('verteilt den Balken genau nach den Werten', () => {
    const { segments } = statusSegments([
      { label: 'zugesagt', value: 18, tone: 'green' },
      { label: 'abgesagt', value: 3, tone: 'red' },
      { label: 'offen', value: 4 },
    ]);
    expect(segments.map(({ share }) => share)).toEqual([72, 12, 16]);
    expect(segments.map(({ tone }) => tone)).toEqual(['green', 'red', 'neutral']);
  });

  it('0 bekommt kein Balkenteil, bleibt aber in der Legende', () => {
    const { segments, legend } = statusSegments([{ label: 'Fit', value: 5 }, { label: 'Verletzt', value: 0, tone: 'red' }]);
    expect(segments.map(({ label, share }) => [label, share])).toEqual([['Fit', 100]]);
    expect(legend[1]).toEqual({ label: 'Verletzt', tone: 'red', value: 0 });
  });

  it('alles 0 oder keine Gruppen: leerer Balken statt Division durch 0', () => {
    expect(statusSegments([{ label: 'Fit', value: 0 }]).segments).toEqual([]);
    expect(statusSegments([], 0)).toEqual({ segments: [], legend: [] });
  });

  it.each([null, undefined, Number.NaN, -2, Number.POSITIVE_INFINITY])('unbekannt (%s) ist nicht 0 und trägt keine Statusfarbe', (value) => {
    const { segments, legend } = statusSegments([{ label: 'Fit', value: 4 }, { label: 'Verletzt', value, tone: 'red' }]);
    expect(segments).toHaveLength(1);
    expect(legend[1]).toEqual({ label: 'Verletzt', tone: 'neutral', value: null });
  });

  it('zeigt den Rest bis zur Gesamtzahl als „ohne Angabe“, statt ihn auf die Gruppen zu verteilen', () => {
    const { segments, legend } = statusSegments([{ label: 'Fit', value: 20 }], 25);
    expect(segments.map(({ label, share }) => [label, share])).toEqual([['Fit', 80], [UNASSIGNED, 20]]);
    expect(legend.at(-1)).toEqual({ label: UNASSIGNED, tone: 'neutral', value: 5 });
  });

  it('eine zu kleine Gesamtzahl sprengt den Balken nicht', () => {
    expect(statusSegments([{ label: 'Fit', value: 20 }], 10).segments).toEqual([{ label: 'Fit', tone: 'neutral', value: 20, share: 100 }]);
  });

  it('auch viele, sehr ungleiche Gruppen ergeben zusammen 100 %', () => {
    const groups = Array.from({ length: 30 }, (_, i) => ({ label: `Gruppe ${i}`, value: i === 0 ? 997 : i % 4 }));
    expect(sumOfShares(groups)).toBeCloseTo(100, 9);
    expect(sumOfShares(groups, 5000)).toBeCloseTo(100, 9);
  });
});
