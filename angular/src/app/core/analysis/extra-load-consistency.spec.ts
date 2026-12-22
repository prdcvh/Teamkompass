import { alertMatchesOn, ALERT_LOG_DAYS, ALERT_RULE_IDS, type AlertPlayerData, type AlertSwitches, evaluateAlerts, DEFAULT_ALERT_SWITCHES } from '../alerts/alert-rules';
import type { TeamEvent } from '../events/event';
import type { Player } from '../player/player';
import type { EventRating } from '../profile/profile';
import { profileReportHtml } from '../profile/profile-report';
import { BLANK_RATING, type Rating } from '../ratings/rating';
import { FRESH_DAYS } from '../records/growth-velocity';
import type { Measurement } from '../records/measurement';
import { addDays } from '../shared/dates';
import { EXTRA_SESSIONS_NOT_INCLUDED_TEXT, EXTRA_SESSIONS_REVOKED_TEXT, EXTRA_SESSIONS_WINDOW_DAYS, type ExtraSession, extraSessionFromDoc } from './extra-sessions';
import { buildLoadReport } from './load-report';
import { EXTRA_SOURCE_NOTE, loadReportHtml } from './load-report-html';
import { HABITUAL_WEEKS, injuryRisk } from './risk';

/** SCRUM-463: Profil, Belastungsprotokoll, Spielerprofil-PDF und automatische Hinweise rechnen mit derselben Gesamtlast. */
describe('Einheiten außerhalb des Teams: gleiche Gesamtlast überall', () => {
  const TODAY = '2026-10-16';
  const ago = (days: number) => addDays(TODAY, -days);
  const player = (overrides: Partial<Player> = {}): Player => ({
    id: 'p1', name: 'Jonas Keller', positions: ['ST'], number: 9, birthdate: '2012-01-01', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '', ...overrides,
  });
  const present: Rating = { ...BLANK_RATING, attendance: 'present' };
  const training = (id: string, days: number): EventRating => ({
    event: { id, type: 'Training', title: 'Training', date: ago(days), exertion: 5, intensity: 2, matchDuration: null, startTime: null, durationMinutes: 90 } as TeamEvent,
    rating: present,
  });
  /** Zwei Trainings je Woche (je 450), auch in der letzten Woche: allein unauffällig. */
  const items = Array.from({ length: 13 }, (_, week) => [1 + week * 7, 4 + week * 7]).flat().map((days, index) => training(`e${index}`, days));
  const extra = (id: string, date: string, more: Record<string, unknown> = {}): ExtraSession =>
    extraSessionFromDoc(id, { playerId: 'p1', date, kind: 'match', minutes: 150, exertion: 6, setting: 'selection', originTeamId: null, originEventId: null, by: 'player', byUid: 'u1', ...more })!;
  /** Drei Einheiten je 900 in den letzten 7 Tagen, dazu eine Doppelerfassung (zählt nicht). */
  const sessions = [extra('x1', ago(5)), extra('x2', ago(3)), extra('x3', ago(1)), extra('x3b', ago(1))];
  const measurements: Measurement[] = [
    { id: 'm1', date: ago(130), height: 160, weight: 45, quality: 'verified' },
    { id: 'm2', date: ago(10), height: 163, weight: 45, quality: 'verified' },
  ];
  const now = new Date(`${TODAY}T12:00:00`);

  const profile = (extraSessions: readonly ExtraSession[] | null, who = player()) => injuryRisk(who, items, [], measurements, now, null, extraSessions);
  const report = (extraSessions: readonly ExtraSession[] | null, who = player(), includeHealth = true) =>
    buildLoadReport({ teamName: 'T', player: who, items, absences: [], measurements, extraSessions, includeHealth, from: ago(27), to: TODAY, today: TODAY, createdBy: 'Trainer' });
  const pdf = (extraSessions: readonly ExtraSession[] | null, who = player()) => profileReportHtml({ teamName: 'T', player: who, items, absences: [], measurements, extraSessions, today: TODAY });
  const alerts = (rule: 'loadSpike' | 'growthLoad', extraSessions: readonly ExtraSession[] | null, who = player()) => {
    const data: AlertPlayerData = { player: who, items, absences: [], measurements, wellness: [], extraSessions };
    const only = Object.fromEntries(ALERT_RULE_IDS.map((id) => [id, id === rule])) as unknown as AlertSwitches;
    return alertMatchesOn([data], [], only, 'trainer', TODAY);
  };

  const TOTAL = 'Belastung letzte 7 Tage (alles Bekannte)';
  const TEAM = 'Belastung letzte 7 Tage (nur dieses Team)';
  const SPLIT = 'Termine dieses Teams 900 · außerhalb des Teams 2700';

  it('Profil, Protokoll, PDF und Hinweis nennen dieselbe Zahl und dieselbe Aufteilung', () => {
    const risk = profile(sessions);
    expect([risk.load, risk.teamLoad, risk.extraLoad, risk.spike]).toEqual([3600, 900, 2700, true]);

    const built = report(sessions);
    expect(built.assessment).toMatchObject({ load: risk.load, teamLoad: risk.teamLoad, extraLoad: risk.extraLoad, baseline: risk.baseline, status: risk.status, fatigue: risk.fatigue, fitness: risk.fitness, reasons: risk.reasons });
    const html = loadReportHtml(built);
    expect(html).toContain(`<span>${TOTAL}</span><strong>3600</strong><small>Davon: ${SPLIT}</small>`);

    expect(pdf(sessions)).toContain(`<th>${TOTAL}</th>`);
    expect(pdf(sessions)).toContain('<tbody><tr><td>3600</td>');
    expect(pdf(sessions)).toContain(SPLIT);

    const spike = alerts('loadSpike', sessions);
    expect(spike).toHaveLength(1);
    expect(spike[0].detail).toContain(`${TOTAL}: 3600, davon ${SPLIT}`);
    const growth = alerts('growthLoad', sessions);
    expect(growth).toHaveLength(1);
    expect(growth[0].detail).toContain(`${TOTAL}: `);
    expect(growth[0].detail).toContain('außerhalb des Teams');
  });

  it('das Protokoll führt die Einheiten auf und zählt sie in Woche, Summe und Erholungs-Hinweisen (ohne Doppelerfassung)', () => {
    const built = report([...sessions, extra('alt', ago(60)), extra('h1', ago(2), { exertion: 8, setting: 'school' }), extra('h2', ago(1), { exertion: 8, setting: 'school' })]);
    expect(built.extras.map((item) => item.date)).toEqual([ago(5), ago(3), ago(2), ago(1), ago(1)]);
    expect(built.weeks.at(-1)).toMatchObject({ load: 900 + 2700 + 2400, extraLoad: 5100 });
    expect(built.weeks[0]).toMatchObject({ load: 900, extraLoad: 0 });
    expect(built.markers.recovery.some((text) => text.startsWith('Zwei sehr harte Einheiten'))).toBe(true);
    expect(built.markers.recovery.some((text) => text.startsWith('Belastungsspitze in der Woche'))).toBe(true);
    const html = loadReportHtml(built);
    expect(html).toContain('<h2>Einheiten außerhalb des Teams</h2>');
    expect(html).toContain('Auswahl / Stützpunkt');
    expect(html).toContain('davon außerhalb des Teams 5 Einheiten, Belastung 5100');
    expect(html).not.toMatch(/undefined|NaN/);
  });

  it('widerrufene Einwilligung: nirgends fließt eine Zusatzeinheit ein', () => {
    const revoked = player({ consentStatus: 'revoked' });
    expect(profile(sessions, revoked).load).toBe(900);
    const built = report(sessions, revoked);
    expect(built.assessment).toMatchObject({ load: 900, extraLoad: 0 });
    expect(built.extras).toEqual([]);
    expect(built.weeks.every((week) => week.extraLoad === 0)).toBe(true);
    for (const html of [loadReportHtml(built), pdf(sessions, revoked)]) {
      expect(html).toContain(TEAM);
      expect(html).toContain(EXTRA_SESSIONS_REVOKED_TEXT);
      expect(html).not.toContain('Auswahl / Stützpunkt');
      expect(html).not.toContain('außerhalb des Teams 2700');
    }
    expect(alerts('loadSpike', sessions, revoked)).toEqual([]);
    expect(alerts('growthLoad', sessions, revoked)).toEqual([]);
  });

  it('nicht geladen: überall „nur dieses Team“ mit Hinweis, keine stille Entwarnung', () => {
    for (const html of [loadReportHtml(report(null)), pdf(null)]) {
      expect(html).toContain(TEAM);
      expect(html).toContain(EXTRA_SESSIONS_NOT_INCLUDED_TEXT);
      expect(html).not.toContain(TOTAL);
    }
  });

  it('Protokoll ohne Häkchen für Gesundheitsdaten: keine Einheiten außerhalb des Teams', () => {
    const built = report(sessions, player(), false);
    expect(built.assessment).toMatchObject({ load: 900, loadScope: 'team' });
    expect(built.extras).toEqual([]);
    const html = loadReportHtml(built);
    expect(html).toContain(TEAM);
    expect(html).toContain('Einheiten außerhalb des Teams nicht angegeben');
    expect(html).not.toContain('Auswahl / Stützpunkt');
  });

  it('Fußtext des Protokolls nennt die Herkunft der Zusatzeinheiten nur, wenn sie einbezogen sind', () => {
    expect(EXTRA_SOURCE_NOTE).toContain('vom Spieler oder von den Eltern');
    expect(loadReportHtml(report(sessions))).toContain(EXTRA_SOURCE_NOTE);
    for (const without of [report(null), report(sessions, player(), false), report(sessions, player({ consentStatus: 'revoked' }))]) {
      expect(loadReportHtml(without)).not.toContain(EXTRA_SOURCE_NOTE);
    }
  });

  it('Ladefenster der Teamübersicht: deckt Protokoll, jüngste Messung und Vorlauf ab; gleichmäßige Zusatzlast ist kein Sprung', () => {
    expect(EXTRA_SESSIONS_WINDOW_DAYS).toBeGreaterThanOrEqual(ALERT_LOG_DAYS + FRESH_DAYS + 7 * (HABITUAL_WEEKS + 1));
    // Seit über einem Jahr jede Woche dreimal Stützpunkt, Messung vor 88 Tagen: kein Hinweis aus dem Rand des Fensters.
    const steady = Array.from({ length: 60 }, (_, week) => [1, 3, 5].map((day) => extra(`s${week}-${day}`, ago(day + week * 7)))).flat();
    const team = Array.from({ length: 60 }, (_, week) => [1 + week * 7, 4 + week * 7]).flat().map((days, index) => training(`t${index}`, days));
    const data = (days: number): AlertPlayerData => ({
      player: player(), items: team, absences: [], wellness: [],
      measurements: [{ ...measurements[0], date: ago(208) }, { ...measurements[1], date: ago(88) }],
      extraSessions: steady.filter((entry) => entry.date >= ago(days)),
    });
    const rules = (days: number) => evaluateAlerts([data(days)], [], { ...DEFAULT_ALERT_SWITCHES, openRatings: false }, 'trainer', TODAY).log.map((entry) => entry.ruleId);
    expect(rules(EXTRA_SESSIONS_WINDOW_DAYS)).toEqual([]);
    // Gegenprobe: Mit dem alten Fenster von 90 Tagen entstünde ein falscher Hinweis.
    expect(rules(90)).toContain('growthLoad');
  });
});
