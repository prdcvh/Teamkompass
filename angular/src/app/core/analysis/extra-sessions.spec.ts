import { type TeamEvent } from '../events/event';
import type { Player } from '../player/player';
import { type EventRating } from '../profile/profile';
import { BLANK_RATING } from '../ratings/rating';
import {
  EXTRA_SESSIONS_INCOMPLETE_TEXT,
  type ExtraSession,
  accountExtraSessions,
  countedExtraSessions,
  docFromExtraSession,
  duplicateText,
  extraSessionFromDoc,
  extraSessionInputError,
  extraSessionLoad,
  extraSessionSummary,
  originSessionId,
} from './extra-sessions';
import { injuryRisk, playerLoadCurve } from './risk';

/** Zusätzliche Einheiten außerhalb dieses Teams (SCRUM-274). */
describe('Zusätzliche Einheiten außerhalb des Teams (SCRUM-274)', () => {
  const NOW = new Date('2026-12-15T15:30:00');
  const dayAgo = (n: number): string => {
    const date = new Date(2026, 11, 15 - n);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const player = (overrides: Partial<Player> = {}): Player =>
    ({ id: 'p1', name: 'Test', positions: ['ST'], number: 9, birthdate: '2009-01-01', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '', ...overrides }) as Player;
  const entry = (ago: number, exertion = 5, minutes = 90): EventRating => ({
    event: {
      id: `e${ago}`, type: 'Training', title: 'T', date: dayAgo(ago), exertion, intensity: 2, location: '', trainingFocus: '', opponent: '',
      goalsFor: null, goalsAgainst: null, matchDuration: null, startTime: null, durationMinutes: minutes, locationCoords: null, notes: '',
    } as TeamEvent,
    rating: { ...BLANK_RATING, attendance: 'present', minutes },
  });
  const session = (id: string, overrides: Partial<ExtraSession> = {}): ExtraSession => ({
    id, playerId: 'p1', date: dayAgo(1), kind: 'match', minutes: 60, exertion: 8, setting: 'selection', originTeamId: null, originEventId: null,
    by: 'trainer', byUid: 'coach', createdAt: new Date('2026-12-14T20:00:00Z'), updatedAt: new Date('2026-12-14T20:00:00Z'), ...overrides,
  });
  /** 4 normale Wochen: je 2 Trainings à 90 Minuten × 5 = 900 pro Woche. */
  const teamItems = [1, 3, 8, 10, 15, 17, 22, 24].map((ago) => entry(ago));

  describe('Belastung', () => {
    it('ein zusätzliches Spiel mit 60 Minuten × Anstrengung 8 erhöht die Gesamtlast um 480', () => {
      expect(extraSessionLoad({ minutes: 60, exertion: 8 })).toBe(480);
      const teamOnly = injuryRisk(player(), teamItems, [], [], NOW);
      const withExtra = injuryRisk(player(), teamItems, [], [], NOW, null, [session('x1')]);
      expect(withExtra.load - teamOnly.load).toBe(480);
      expect(withExtra.extraLoad).toBe(480);
    });

    it('trennt eigene Teambelastung und bekannte Gesamtbelastung', () => {
      const result = injuryRisk(player(), teamItems, [], [], NOW, null, [session('x1')]);
      expect(result.teamLoad).toBe(900);
      expect(result.extraLoad).toBe(480);
      expect(result.load).toBe(1380);
      expect(result.loadScope).toBe('known-total');
      expect(result.loadScopeText).toBe(EXTRA_SESSIONS_INCOMPLETE_TEXT);
      // Ohne geladene Einheiten: nur Team – und die Anzeige sagt das, statt Vollständigkeit zu behaupten.
      const teamOnly = injuryRisk(player(), teamItems, [], [], NOW);
      expect(teamOnly.loadScope).toBe('team');
      expect(teamOnly.load).toBe(teamOnly.teamLoad);
      expect(teamOnly.extraLoad).toBe(0);
      expect(teamOnly.loadScopeText).toContain('Nur Termine dieses Teams');
      // Leere Liste: einbezogen, aber nichts eingetragen – trotzdem nur „bekannt“.
      expect(injuryRisk(player(), teamItems, [], [], NOW, null, []).loadScopeText).toContain('Was nicht eingetragen ist, fehlt');
    });

    it('zählt Einheiten in der Zukunft und älter als 7 Tage nicht in die Woche, ältere aber in die Kurve', () => {
      const result = injuryRisk(player(), teamItems, [], [], NOW, null, [session('future', { date: dayAgo(-1) }), session('old', { date: dayAgo(9) })]);
      expect(result.extraLoad).toBe(0);
      expect(result.load).toBe(900);
      expect(result.baseline).toBeGreaterThan(injuryRisk(player(), teamItems, [], [], NOW).baseline);
    });

    it('die Datendeckung beschreibt weiter nur die Termine des Teams; „Einsätze“ zählt keine Zusatzeinheit', () => {
      const teamOnly = injuryRisk(player(), teamItems, [], [], NOW);
      const withExtra = injuryRisk(player(), teamItems, [], [], NOW, null, [session('x1')]);
      expect(withExtra.coverage).toEqual(teamOnly.coverage);
      expect(withExtra.recentEvents).toBe(teamOnly.recentEvents);
    });

    it('eine harte Zusatzeinheit neben einem harten Termin ergibt den Hinweis „zwei sehr harte Einheiten“', () => {
      const items = [...teamItems.filter((item) => item.event.date !== dayAgo(1)), entry(2, 8)];
      expect(injuryRisk(player(), items, [], [], NOW).reasons.join()).not.toContain('Zwei sehr harte Einheiten');
      const result = injuryRisk(player(), items, [], [], NOW, null, [session('x1', { exertion: 9 })]);
      expect(result.reasons.join()).toContain('Zwei sehr harte Einheiten');
    });

    it('eine große Zusatzlast kann eine Belastungsspitze auslösen, die das Team allein nicht sieht', () => {
      const extra = [0, 1, 2].map((ago) => session(`x${ago}`, { date: dayAgo(ago), minutes: 120, exertion: 8, kind: 'training' }));
      expect(injuryRisk(player(), teamItems, [], [], NOW).spike).toBe(false);
      expect(injuryRisk(player(), teamItems, [], [], NOW, null, extra).spike).toBe(true);
    });

    it('die Belastungskurve rechnet Zusatzeinheiten mit', () => {
      const without = playerLoadCurve(teamItems, dayAgo(0)).at(-1)!;
      const withExtra = playerLoadCurve(teamItems, dayAgo(0), [{ date: dayAgo(1), load: 480 }]).at(-1)!;
      expect(withExtra.fatigue).toBeGreaterThan(without.fatigue);
    });
  });

  describe('Doppelerfassungen', () => {
    it('gleiche Einheit aus dem zweiten Team (gleicher Ursprung) zählt nur einmal', () => {
      const origin = { originTeamId: 'U17', originEventId: 'ev9', setting: 'second-team' as const };
      const sessions = [session('U17__ev9', { ...origin, by: 'player' }), session('copy', { ...origin, by: 'parent', updatedAt: new Date('2026-12-14T21:00:00Z') })];
      expect(countedExtraSessions(sessions)).toHaveLength(1);
      const result = injuryRisk(player(), teamItems, [], [], NOW, null, sessions);
      expect(result.extraLoad).toBe(480);
      const duplicate = accountExtraSessions(sessions).find((item) => !item.counted)!;
      expect(duplicate.duplicateReason).toBe('origin');
      expect(duplicateText(duplicate)).toContain('aus dem anderen Team');
    });

    it('Trainer und Spieler tragen dieselbe Einheit ein (gleicher Tag, Art, Rahmen): zählt einmal, der zuletzt geänderte Eintrag', () => {
      const trainer = session('a', { minutes: 60, updatedAt: new Date('2026-12-14T20:00:00Z') });
      const playerEntry = session('b', { minutes: 70, by: 'player', byUid: 'pl1', updatedAt: new Date('2026-12-14T22:00:00Z') });
      const entries = accountExtraSessions([trainer, playerEntry]);
      expect(entries.filter((item) => item.counted).map((item) => item.session.id)).toEqual(['b']);
      expect(entries.find((item) => item.session.id === 'a')).toMatchObject({ counted: false, duplicateOf: 'b', duplicateReason: 'same-slot' });
      expect(injuryRisk(player(), teamItems, [], [], NOW, null, [trainer, playerEntry]).extraLoad).toBe(70 * 8);
    });

    it('eine übernommene Einheit hat Vorrang vor einem gleichen Eintrag ohne Ursprung', () => {
      const manual = session('m', { setting: 'second-team', updatedAt: new Date('2026-12-14T23:00:00Z') });
      const imported = session('U17__ev9', { setting: 'second-team', originTeamId: 'U17', originEventId: 'ev9', by: 'player' });
      expect(countedExtraSessions([manual, imported]).map((item) => item.id)).toEqual(['U17__ev9']);
    });

    it('verschiedene Einheiten am selben Tag zählen beide (anderer Rahmen, andere Art oder zwei Termine des anderen Teams)', () => {
      const sessions = [
        session('a'),
        session('b', { setting: 'school' }),
        session('c', { kind: 'training' }),
        session('U17__e1', { setting: 'second-team', originTeamId: 'U17', originEventId: 'e1' }),
        session('U17__e2', { setting: 'second-team', originTeamId: 'U17', originEventId: 'e2' }),
      ];
      expect(countedExtraSessions(sessions)).toHaveLength(5);
    });

    it('Korrigieren und Löschen ändern die Rechnung sofort (neue Liste = neues Ergebnis)', () => {
      const before = injuryRisk(player(), teamItems, [], [], NOW, null, [session('x1')]);
      const corrected = injuryRisk(player(), teamItems, [], [], NOW, null, [session('x1', { minutes: 90, exertion: 6 })]);
      const deleted = injuryRisk(player(), teamItems, [], [], NOW, null, []);
      expect(before.extraLoad).toBe(480);
      expect(corrected.extraLoad).toBe(540);
      expect(deleted.extraLoad).toBe(0);
      expect(deleted.load).toBe(900);
    });
  });

  describe('Einwilligung', () => {
    it('bei widerrufener Einwilligung zählt keine Zusatzeinheit und die Anzeige sagt warum', () => {
      const result = injuryRisk(player({ consentStatus: 'revoked' }), teamItems, [], [], NOW, null, [session('x1')]);
      expect(result.extraLoad).toBe(0);
      expect(result.load).toBe(900);
      expect(result.loadScope).toBe('revoked');
      expect(result.loadScopeText).toContain('Einwilligung ist widerrufen');
    });
  });

  describe('Dokumente', () => {
    it('liest gültige Dokumente und verwirft unplausible', () => {
      const data = { playerId: 'p1', date: '2026-12-14', kind: 'match', minutes: 60, exertion: 8, setting: 'selection', originTeamId: null, originEventId: null, by: 'player', byUid: 'u1', updatedAt: new Date('2026-12-14T20:00:00Z') };
      expect(extraSessionFromDoc('x', data)).toMatchObject({ id: 'x', minutes: 60, exertion: 8, kind: 'match', by: 'player' });
      expect(extraSessionFromDoc('x', { ...data, minutes: 0 })).toBeNull();
      expect(extraSessionFromDoc('x', { ...data, minutes: 301 })).toBeNull();
      expect(extraSessionFromDoc('x', { ...data, exertion: 11 })).toBeNull();
      expect(extraSessionFromDoc('x', { ...data, kind: 'gym' })).toBeNull();
      expect(extraSessionFromDoc('x', { ...data, setting: 'frei' })).toBeNull();
      expect(extraSessionFromDoc('x', { ...data, date: '14.12.2026' })).toBeNull();
      // Ursprung nur vollständig (Team und Termin).
      expect(extraSessionFromDoc('x', { ...data, originTeamId: 'U17' })).toMatchObject({ originTeamId: null, originEventId: null });
    });

    it('schreibt nur die erlaubten Felder, ohne Kommentar oder Befinden', () => {
      const doc = docFromExtraSession('p1', { date: '2026-12-14', kind: 'match', minutes: 60, exertion: 8, setting: 'selection' }, 'parent', 'u2');
      expect(Object.keys(doc).sort()).toEqual(['by', 'byUid', 'date', 'exertion', 'kind', 'minutes', 'originEventId', 'originTeamId', 'playerId', 'setting']);
      expect(doc).toMatchObject({ originTeamId: null, originEventId: null, by: 'parent' });
      expect(originSessionId('U17', 'ev9')).toBe('U17__ev9');
      expect(originSessionId(null, 'ev9')).toBeNull();
    });

    it('prüft Eingaben wie die Regeln', () => {
      const ok = { date: '2026-12-14', kind: 'match' as const, minutes: 60, exertion: 8, setting: 'selection' as const };
      expect(extraSessionInputError(ok, '2026-12-15')).toBeNull();
      expect(extraSessionInputError({ ...ok, date: '2026-12-16' }, '2026-12-15')).toContain('schon stattgefunden');
      expect(extraSessionInputError({ ...ok, minutes: 0 }, '2026-12-15')).toContain('Minuten');
      expect(extraSessionInputError({ ...ok, minutes: 12.5 }, '2026-12-15')).toContain('Minuten');
      expect(extraSessionInputError({ ...ok, exertion: undefined }, '2026-12-15')).toContain('Anstrengung');
      expect(extraSessionSummary(session('x'))).toBe('Spiel · Auswahl / Stützpunkt · 60 Min. · Anstrengung 8 = 480');
    });
  });
});
