import { teamStats, teamTrend, eventTeamGrade } from '../analysis/analysis';
import { playerSummaries } from '../club/club-overview';
import { comparisonFromTeam } from '../club/club-comparison';
import { type TeamEvent, eventFromDoc } from '../events/event';
import { playerFromDoc } from '../player/player';
import { averageGrade, displayScaleFor, gradedEvents, profileFigures, skillAverages } from '../profile/profile';
import { profileReportHtml } from '../profile/profile-report';
import { type PlayerData, dashboardFigures, itemsFor, leaders } from '../team/team';
import { buildPlayerStats, ratingsFromPlayerStats } from '../team/player-stats';
import { evaluableGrade, isEvaluableAttendance, isEvaluableDate } from './evaluable';
import { BLANK_RATING, type Rating, ratingFromDoc } from './rating';

/**
 * SCRUM-261: Nur tatsächlich benotete und auswertbare Events (gültiges Datum bis heute, „Anwesend“/„Teilweise“,
 * Gesamtnote) fließen in Leistungskennzahlen. Gleicher Datensatz → gleiche Zahlen in Profil, Dashboard, Teamanalyse,
 * Vergleich, Vereinsübersicht und Bericht.
 */
const TODAY = '2026-11-30';
const NOW = new Date('2026-11-30T12:00:00');
const full = (grade: number, attendance: Rating['attendance'] = 'present'): Rating => ({
  ...BLANK_RATING,
  attendance,
  effort: grade,
  technique: grade,
  tactics: grade,
  comprehension: grade,
});

describe('Auswertbare Noten (SCRUM-261)', () => {
  describe('evaluableGrade', () => {
    const past = { date: '2026-11-20' };

    it('zählt vollständig benotete vergangene Events mit „Anwesend“ oder „Teilweise“', () => {
      expect(evaluableGrade(past, full(2), TODAY)).toBe(2);
      expect(evaluableGrade(past, full(3, 'limited'), TODAY)).toBe(3);
      expect(evaluableGrade({ date: TODAY }, full(2), TODAY)).toBe(2); // heute zählt
    });

    it('künftige, undatierte und ungültig datierte Events zählen nicht', () => {
      expect(evaluableGrade({ date: '2026-12-01' }, full(1), TODAY)).toBeNull(); // morgen
      expect(evaluableGrade({ date: '2026-12-07' }, full(1), TODAY)).toBeNull(); // nächste Woche, vorab benotet
      expect(evaluableGrade({ date: '' }, full(1), TODAY)).toBeNull();
      expect(evaluableGrade({ date: '2026-13-45' }, full(1), TODAY)).toBeNull();
      expect(evaluableGrade({ date: '20.11.2026' }, full(1), TODAY)).toBeNull();
      expect(isEvaluableDate('2026-11-30', TODAY)).toBe(true);
      expect(isEvaluableDate('2026-12-01', TODAY)).toBe(false);
    });

    it('„Offen“ (z. B. importierte Altwerte), „Fehlt“ und „Nicht im Kader“ zählen nicht', () => {
      expect(evaluableGrade(past, full(2, 'open'), TODAY)).toBeNull();
      expect(evaluableGrade(past, ratingFromDoc({ grade: 2 }), TODAY)).toBeNull(); // Altdokument ohne Anwesenheit
      expect(evaluableGrade(past, full(2, 'absent'), TODAY)).toBeNull();
      expect(evaluableGrade(past, full(2, 'excluded'), TODAY)).toBeNull();
      expect(isEvaluableAttendance(full(2, 'open'))).toBe(false);
    });

    it('ohne alle Kriterien keine Note', () => {
      expect(evaluableGrade(past, { ...full(2), tactics: null }, TODAY)).toBeNull();
      expect(evaluableGrade(past, null, TODAY)).toBeNull();
      expect(evaluableGrade(past, undefined, TODAY)).toBeNull();
    });
  });

  describe('gleicher Datensatz → gleiche Kennzahlen überall', () => {
    const ev = (id: string, date: string, type: 'Training' | 'Spiel' = 'Training'): TeamEvent =>
      eventFromDoc(id, { type, title: id, date, matchDuration: type === 'Spiel' ? 80 : '' });
    const events: TeamEvent[] = [
      ev('t1', '2026-11-10'),
      ev('g1', '2026-11-15', 'Spiel'),
      ev('t2', '2026-11-20'),
      ev('heute', TODAY),
      ev('naechsteWoche', '2026-12-07', 'Spiel'), // vorab benotet
      ev('ohneDatum', ''),
      ev('alt', '2026-11-05'), // „Offen“ mit importierter Altnote
    ];
    const docs: Record<string, Record<string, Record<string, unknown>>> = {
      a: {
        t1: { attendance: 'present', effort: 2, technique: 2, tactics: 2, comprehension: 2 },
        g1: { attendance: 'limited', effort: 3, technique: 3, tactics: 3, comprehension: 3 },
        t2: { attendance: 'present', effort: 1, technique: 1, tactics: 1, comprehension: 1 },
        naechsteWoche: { attendance: 'present', effort: 6, technique: 6, tactics: 6, comprehension: 6 },
        ohneDatum: { attendance: 'present', effort: 6, technique: 6, tactics: 6, comprehension: 6 },
        alt: { grade: 6, effort: 6, technique: 6, tactics: 6, comprehension: 6 },
      },
      b: {
        t1: { attendance: 'present', effort: 4, technique: 4, tactics: 4, comprehension: 4 },
        heute: { attendance: 'present', effort: 2, technique: 2, tactics: 2, comprehension: 2 },
        naechsteWoche: { attendance: 'open', effort: 1, technique: 1, tactics: 1, comprehension: 1 },
        alt: { attendance: 'open', effort: 1, technique: 1, tactics: 1, comprehension: 1 },
      },
    };
    const ratings = new Map(
      events.map((event) => [event.id, new Map(Object.entries(docs).flatMap(([id, byEvent]) => (byEvent[event.id] ? [[id, ratingFromDoc(byEvent[event.id])]] : [])))]),
    );
    const players = ['a', 'b'].map((id, index) => playerFromDoc(id, { name: id.toUpperCase(), number: index + 1, birthdate: '2012-05-01' }));
    const data: PlayerData[] = players.map((player) => ({ player, items: itemsFor(player.id, events, ratings), absences: [], measurements: [] }));

    it('Profil: nur die drei bzw. zwei auswertbaren Events zählen', () => {
      const a = profileFigures(data[0].items, TODAY);
      expect([a.average, a.ratedEvents, a.gameAverage, a.trainingAverage, a.best?.grade]).toEqual([2, 3, 3, 1.5, 1]);
      expect(a.trend).toBe(2); // 3 (g1) → 1 (t2); die vorab vergebene 6 von nächster Woche zählt nicht
      expect(skillAverages(gradedEvents(data[0].items, TODAY)).map((skill) => skill.value)).toEqual([2, 2, 2, 2]);
      const b = profileFigures(data[1].items, TODAY);
      expect([b.average, b.ratedEvents]).toEqual([3, 2]);
    });

    it('vor dem Spiel nächste Woche ändern dessen Noten nichts – nach dem Spieltag zählen sie', () => {
      const withoutFuture = data.map((entry) => ({ ...entry, items: entry.items.filter(({ event }) => event.id !== 'naechsteWoche') }));
      expect(profileFigures(data[0].items, TODAY).average).toBe(profileFigures(withoutFuture[0].items, TODAY).average);
      expect(dashboardFigures(data, events, TODAY, NOW).teamGrade).toBe(dashboardFigures(withoutFuture, events, TODAY, NOW).teamGrade);
      expect(teamTrend(events, ratings, TODAY).points).toHaveLength(4);
      // Eine Woche später (Spiel gespielt): a bekommt die 6 dazu.
      expect(profileFigures(data[0].items, '2026-12-07').average).toBe(3);
    });

    it('Dashboard, Bestenliste, Teamanalyse, Vergleich, Vereinsübersicht und Bericht rechnen mit denselben Noten', () => {
      const averageA = averageGrade(gradedEvents(data[0].items, TODAY));
      const averageB = averageGrade(gradedEvents(data[1].items, TODAY));
      expect([averageA, averageB]).toEqual([2, 3]);

      expect(dashboardFigures(data, events, TODAY, NOW).teamGrade).toBe(2.5);
      expect(leaders(data, 5, TODAY).map((entry) => [entry.player.id, entry.grade, entry.recent])).toEqual([
        ['a', 2, [2, 3, 1]],
        ['b', 3, [4, 2]],
      ]);

      // Teamnote je Event: nur auswertbare Noten; kommende, undatierte und offene Events haben keine Teamnote.
      expect(teamTrend(events, ratings, TODAY).points.map((point) => [point.date, point.grade])).toEqual([
        ['2026-11-10', 3],
        ['2026-11-15', 3],
        ['2026-11-20', 1],
        [TODAY, 2],
      ]);
      expect(eventTeamGrade(events.find((event) => event.id === 'alt')!, ratings.get('alt'), TODAY)).toBeNull();
      expect(eventTeamGrade(events.find((event) => event.id === 'ohneDatum')!, ratings.get('ohneDatum'), TODAY)).toBeNull();
      expect(teamStats(events, ratings, TODAY).avgGrade).toBe(2.3); // (3 + 3 + 1 + 2) / 4 = 2,25

      const comparison = comparisonFromTeam('U14', data, events, ratings, TODAY);
      expect(comparison.players.map((player) => [player.id, player.average, player.rated])).toEqual([
        ['a', 2, 3],
        ['b', 3, 2],
      ]);

      // Vereinsübersicht aus den vorberechneten Zusammenfassungen je Spieler (ohne Datum – das kommt aus den Terminen).
      const stats = [...buildPlayerStats(events.map((event) => event.id), ratings)].map(([id, doc]) => ({ id, data: { ...doc } }));
      const summaries = playerSummaries(stats, events, TODAY);
      expect([summaries.get('a')?.average, summaries.get('b')?.average]).toEqual([2, 3]);
      // … und dieselben Zahlen, wenn die Teamdaten aus den Zusammenfassungen gelesen werden.
      const fromStats = ratingsFromPlayerStats(stats, events);
      expect(dashboardFigures(players.map((player) => ({ player, items: itemsFor(player.id, events, fromStats), absences: [], measurements: [] })), events, TODAY, NOW).teamGrade).toBe(2.5);

      // Bericht (Export als HTML)
      const html = profileReportHtml({ teamName: 'U14', player: players[0], items: data[0].items, absences: [], today: TODAY });
      expect(html).toMatch(/<span>Ø Note<\/span><strong>[^<]*2,0/);
      expect(html).toContain('<span>Bewertete Events</span><strong>3</strong>');
    });

    it('künftige und offene Bewertungen bleiben gespeichert und lesbar', () => {
      const future = data[0].items.find(({ event }) => event.id === 'naechsteWoche')!;
      expect(future.rating?.effort).toBe(6);
      const open = data[1].items.find(({ event }) => event.id === 'alt')!;
      expect(open.rating?.attendance).toBe('open');
      expect(open.rating?.effort).toBe(1);
    });

    it('Anzeige-Skala folgt der jüngsten auswertbaren Bewertung, nicht einer vorab vergebenen', () => {
      const items = [
        { event: ev('x', '2026-11-01'), rating: { ...full(3), scale: 'levels' as const } },
        { event: ev('y', '2026-12-10'), rating: { ...full(2), scale: 'grades' as const } },
      ];
      expect(displayScaleFor(items, 'grades', TODAY)).toBe('levels');
    });
  });
});
