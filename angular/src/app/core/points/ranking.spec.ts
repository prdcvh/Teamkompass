import { docFromRanking, inPeriod, isPlaced, monthPeriod, rankPlayers, rankingFromDoc, sameRanking, shownRank, trophyFor, viewFor, weekPeriod, withoutPoints } from './ranking';

describe('Zeiträume', () => {
  it('Woche geht von Montag bis Sonntag', () => {
    // 2026-10-21 ist ein Mittwoch.
    expect(weekPeriod('2026-10-21')).toEqual({ from: '2026-10-19', to: '2026-10-25' });
    expect(weekPeriod('2026-10-19')).toEqual({ from: '2026-10-19', to: '2026-10-25' });
    // Sonntag gehört noch zur alten Woche.
    expect(weekPeriod('2026-10-25')).toEqual({ from: '2026-10-19', to: '2026-10-25' });
    expect(weekPeriod('2026-10-26')).toEqual({ from: '2026-10-26', to: '2026-11-01' });
  });

  it('Woche über den Monatswechsel und Jahreswechsel', () => {
    // 2026-10-29 Donnerstag → Woche reicht in den November.
    expect(weekPeriod('2026-10-29')).toEqual({ from: '2026-10-26', to: '2026-11-01' });
    // 2027-01-01 ist ein Freitag.
    expect(weekPeriod('2027-01-01')).toEqual({ from: '2026-12-28', to: '2027-01-03' });
  });

  it('Monat ist der Kalendermonat, auch Februar im Schaltjahr und Dezember', () => {
    expect(monthPeriod('2026-10-23')).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(monthPeriod('2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthPeriod('2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthPeriod('2026-12-31')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('Monatswechsel: ein Event am letzten bzw. ersten Tag liegt im richtigen Monat', () => {
    const october = monthPeriod('2026-10-15');
    expect(inPeriod('2026-10-31', october)).toBe(true);
    expect(inPeriod('2026-11-01', october)).toBe(false);
    expect(inPeriod('2026-09-30', october)).toBe(false);
    const week = weekPeriod('2026-10-29');
    expect(inPeriod('2026-11-01', week)).toBe(true);
    expect(inPeriod('2026-11-01', october)).toBe(false);
  });
});

describe('rankPlayers', () => {
  const shape = (entries: ReturnType<typeof rankPlayers>) => entries.map((entry) => `${entry.rank}:${entry.name}:${entry.points}`);

  it('enthält alle Spieler, auch mehr als fünf sowie 0 und negative Punkte (SCRUM-571)', () => {
    const entries = rankPlayers([
      { name: 'Minus', points: -3 },
      { name: 'F', points: 1 },
      { name: 'A', points: 10 },
      { name: 'B', points: 9 },
      { name: 'Null', points: 0 },
      { name: 'C', points: 8 },
      { name: 'D', points: 7 },
      { name: 'E', points: 6 },
    ]);
    expect(shape(entries)).toEqual(['1:A:10', '2:B:9', '3:C:8', '4:D:7', '5:E:6', '6:F:1', '7:Null:0', '8:Minus:-3']);
  });

  it('Gleichstand teilt sich den Platz, der nächste Platz wird übersprungen; Reihenfolge stabil nach Name', () => {
    const players = [
      { name: 'Ben', points: 10 },
      { name: 'Cem', points: 4 },
      { name: 'Ali', points: 10 },
      { name: 'Eva', points: 0 },
      { name: 'Dan', points: 0 },
    ];
    expect(shape(rankPlayers(players))).toEqual(['1:Ali:10', '1:Ben:10', '3:Cem:4', '4:Dan:0', '4:Eva:0']);
    expect(shape(rankPlayers([...players].reverse()))).toEqual(shape(rankPlayers(players)));
  });

  it('gleiche Namen bleiben zwei Spieler', () => {
    expect(shape(rankPlayers([{ name: 'Ali', points: 2 }, { name: 'Ali', points: 0 }]))).toEqual(['1:Ali:2', '2:Ali:0']);
  });

  it('leerer Kader ergibt eine leere Liste', () => {
    expect(rankPlayers([])).toEqual([]);
  });

  it('Pokale nach dem Platz: Gold, Silber, Bronze, ab Platz 4 keiner', () => {
    const entries = rankPlayers([4, 3, 2, 1].map((points) => ({ name: `P${points}`, points })));
    expect(entries.map(trophyFor)).toEqual(['gold', 'silver', 'bronze', null]);
  });

  it('Pokalfarbe bei Gleichstand: 1, 1, 3 ohne Silber; 1, 2, 2 ohne Bronze', () => {
    const colours = (points: number[]) => rankPlayers(points.map((value, i) => ({ name: `P${i}`, points: value }))).map(trophyFor);
    expect(colours([9, 9, 5])).toEqual(['gold', 'gold', 'bronze']);
    expect(colours([9, 5, 5, 3])).toEqual(['gold', 'silver', 'silver', null]);
    expect(colours([9, 9, 9, 5])).toEqual(['gold', 'gold', 'gold', null]);
  });

  it('ohne Punkte über 0 gibt es weder Pokal noch MVP; hat niemand Punkte, auch keine Platzzahl', () => {
    const nobody = rankPlayers([{ name: 'A', points: 0 }, { name: 'B', points: 0 }, { name: 'C', points: -1 }]);
    expect(nobody.map(trophyFor)).toEqual([null, null, null]);
    expect(nobody.some(isPlaced)).toBe(false);
    expect(nobody.map((entry) => shownRank(entry, nobody))).toEqual([null, null, null]);

    const one = rankPlayers([{ name: 'A', points: 1 }, { name: 'B', points: 0 }, { name: 'C', points: 0 }, { name: 'D', points: -1 }]);
    expect(one.map(trophyFor)).toEqual(['gold', null, null, null]);
    expect(one.map((entry) => shownRank(entry, one))).toEqual([1, 2, 2, 4]);
  });

  it('withoutPoints entfernt die Punktzahlen; ohne Punkte über 0 bleibt kein Platz', () => {
    expect(withoutPoints([{ rank: 1, name: 'A', points: 3 }, { rank: 2, name: 'B', points: 0 }])).toEqual([{ rank: 1, name: 'A' }, { rank: 0, name: 'B' }]);
  });
});

describe('Ranglisten-Dokument', () => {
  const ranking = {
    week: { from: '2026-10-19', to: '2026-10-25', entries: [{ rank: 1, name: 'Ali', points: 3 }, { rank: 2, name: 'Ben' }] },
    month: { from: '2026-10-01', to: '2026-10-31', entries: [] },
    updatedAt: '2026-10-23T08:00:00.000Z',
  };

  it('wird hin und zurück gewandelt', () => {
    expect(rankingFromDoc(docFromRanking(ranking))).toEqual(ranking);
  });

  it('unbrauchbare Dokumente ergeben null, kaputte Einträge werden ausgelassen', () => {
    expect(rankingFromDoc(null)).toBeNull();
    expect(rankingFromDoc({ week: 1, month: 2 })).toBeNull();
    const doc = docFromRanking(ranking) as { week: { entries: unknown[] } };
    doc.week.entries.push({ rank: 'x', name: 5 }, null);
    expect(rankingFromDoc(doc)?.week.entries).toHaveLength(2);
  });

  describe('viewFor', () => {
    const current = { from: '2026-10-19', to: '2026-10-25' };
    const nextWeek = { from: '2026-10-26', to: '2026-11-01' };
    const full = {
      week: { ...current, entries: [{ rank: 1, name: 'Zoe', points: 3 }, { rank: 2, name: 'Ali', points: 0 }], complete: true },
      month: { from: '2026-10-01', to: '2026-10-31', entries: [{ rank: 1, name: 'Ali', points: 9 }, { rank: 2, name: 'Zoe', points: 3 }], complete: true },
      updatedAt: 'x',
    };

    it('zeigt den laufenden Zeitraum wie gespeichert', () => {
      expect(viewFor(full, 'week', current)).toEqual({ state: 'full', entries: full.week.entries });
    });

    it('nennt ein älteres Dokument (nur die ersten Plätze) unvollständig', () => {
      expect(viewFor(ranking, 'week', current)).toEqual({ state: 'partial', entries: ranking.week.entries });
    });

    it('zeigt für einen noch nicht berechneten Zeitraum nur die Namen, ohne Plätze und erfundene Punkte', () => {
      expect(viewFor(full, 'week', nextWeek)).toEqual({ state: 'pending', entries: [{ rank: 0, name: 'Ali' }, { rank: 0, name: 'Zoe' }] });
    });

    it('nimmt dafür keine unvollständige Liste und kommt ohne Dokument aus', () => {
      expect(viewFor(ranking, 'week', nextWeek)).toEqual({ state: 'pending', entries: [] });
      expect(viewFor(null, 'month', nextWeek)).toEqual({ state: 'pending', entries: [] });
    });
  });

  it('das Kennzeichen „ganze Mannschaft“ geht beim Speichern und Lesen nicht verloren', () => {
    const full = { ...ranking, week: { ...ranking.week, complete: true } };
    expect(rankingFromDoc(docFromRanking(full))).toEqual(full);
    expect(sameRanking(rankingFromDoc(docFromRanking(ranking)), full)).toBe(false);
  });

  it('sameRanking ignoriert den Zeitstempel', () => {
    expect(sameRanking(ranking, { ...ranking, updatedAt: 'später' })).toBe(true);
    expect(sameRanking(ranking, { ...ranking, month: { ...ranking.month, entries: [{ rank: 1, name: 'X' }] } })).toBe(false);
    expect(sameRanking(null, ranking)).toBe(false);
  });
});
