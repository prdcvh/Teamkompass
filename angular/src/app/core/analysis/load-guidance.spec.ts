import type { Player } from '../player/player';
import type { EventRating } from '../profile/profile';
import { type Attendance, BLANK_RATING } from '../ratings/rating';
import type { Absence } from '../records/absence';
import type { Measurement } from '../records/measurement';
import type { WellnessEntry } from '../self-report/self-report';
import { addDays } from '../shared/dates';
import type { ExtraSession } from './extra-sessions';
import { type LoadAssessment, type LoadInputs, assessLoad } from './load-assessment';
import { type LoadGuidance, loadGuidance } from './load-guidance';
import type { LoadAudience } from './load-member-texts';
import { injuryRisk } from './risk';

/** Einordnung der Belastung für Trainer, Spieler und Eltern (SCRUM-554) mit erfundenen Verläufen, Stichtag 16.10.2026. */
describe('Einordnung der Belastung (SCRUM-554)', () => {
  const NOW = new Date('2026-10-16T15:30:00');
  const ago = (days: number) => addDays('2026-10-16', -days);
  const PLAYER = { id: 'p', name: 'Test Spieler', positions: ['ST'], number: 9, birthdate: '2012-01-01', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '' } as Player;

  const entry = (days: number, exertion = 4, attendance: Attendance | null = 'present', minutes = 90): EventRating =>
    ({
      event: {
        id: `e${days}`, type: 'Training', title: 'T', date: ago(days), exertion, intensity: 2, location: '', trainingFocus: '', opponent: '', goalsFor: null, goalsAgainst: null,
        matchDuration: null, startTime: '10:00', durationMinutes: minutes, locationCoords: null, notes: '',
      },
      rating: attendance ? { ...BLANK_RATING, attendance, minutes } : null,
    }) as EventRating;
  /** Zwei gewohnte Einheiten je Woche, von Woche `from` bis `to` zurück. */
  const weeks = (from: number, to: number, attendance: Attendance | null = 'present') =>
    Array.from({ length: to - from + 1 }, (_, i) => [1, 4].map((day) => entry((from + i) * 7 + day, 4, attendance))).flat();
  const feel = (days: number, value: number, more: Partial<WellnessEntry> = {}): WellnessEntry =>
    ({ eventId: `e${days}`, date: ago(days), fatigue: value, sleep: value, soreness: value, stress: value, complaint: null, painArea: null, painLevel: null, updatedAt: null, ...more }) as WellnessEntry;
  const usual = [8, 11, 15, 18, 22, 25].map((days) => feel(days, 6));
  const pain = feel(2, 6, { complaint: 'pain', painArea: 'knee', painLevel: 6 });

  const assess = (more: Partial<LoadInputs> = {}): LoadAssessment =>
    assessLoad({ player: PLAYER, items: weeks(0, 11), absences: [], measurements: [], wellness: usual, extraSessions: [], failed: [], ...more }, NOW);
  const all = (more: Partial<LoadInputs> = {}) => {
    const assessment = assess(more);
    const [trainer, player, parent] = (['trainer', 'player', 'parent'] as const).map((audience) => loadGuidance(assessment, audience));
    return { assessment, trainer, player, parent };
  };

  const spike = [1, 2, 4].map((days) => entry(days, 6, 'present', 120));
  const hard = [entry(1, 1), entry(3, 8), entry(4, 8)];
  const injured: Absence = { id: 'i', kind: 'injury', label: 'Verletzung', detail: '', from: ago(30), to: ago(6) } as Absence;
  const growing = [{ id: 'm1', date: ago(130), height: 152, weight: 45 }, { id: 'm2', date: ago(10), height: 156, weight: 46 }] as unknown as Measurement[];

  const CASES: Record<string, { inputs: Partial<LoadInputs>; status: string; key: string }> = {
    'nichts aufgefallen': { inputs: {}, status: 'continue', key: 'nothing' },
    'ungewohnter Anstieg': { inputs: { items: [...spike, ...weeks(1, 11)] }, status: 'watch', key: 'spike' },
    'hohe, gewohnte Belastung': {
      inputs: { items: [...spike, ...weeks(1, 6), ...[7, 8, 9].flatMap((week) => [1, 2, 4].map((day) => entry(week * 7 + day, 6, 'present', 120)))] },
      status: 'continue',
      key: 'habituated',
    },
    'harte Folgeeinheiten': { inputs: { items: [...hard, ...weeks(1, 11)] }, status: 'watch', key: 'hard-sessions' },
    'Wiedereinstieg nach Pause': { inputs: { items: [...weeks(0, 0), ...weeks(1, 3, 'absent'), ...weeks(4, 11)] }, status: 'continue', key: 'reentry' },
    'Rückkehr nach Verletzung': { inputs: { absences: [injured] }, status: 'watch', key: 'injury-return' },
    Wachstum: { inputs: { measurements: growing }, status: 'watch', key: 'growth' },
    'schlechte Erholung': { inputs: { wellness: [...usual, feel(1, 2)] }, status: 'watch', key: 'recovery' },
    Schmerzen: { inputs: { wellness: [...usual, pain] }, status: 'watch', key: 'complaint' },
    Krankheitsgefühl: { inputs: { wellness: [...usual, feel(2, 6, { complaint: 'ill' })] }, status: 'watch', key: 'complaint' },
    'Anstieg und Schmerzen': { inputs: { items: [...spike, ...weeks(1, 11)], wellness: [...usual, pain] }, status: 'review', key: 'complaint' },
    'harte Einheiten und Wachstum': { inputs: { items: [...hard, ...weeks(1, 11)], measurements: growing }, status: 'review', key: 'hard-sessions' },
    '0, bestätigt nicht dabei': { inputs: { items: [...weeks(0, 0, 'absent'), ...weeks(1, 11)] }, status: 'continue', key: 'no-load' },
    '0, kein Termin': { inputs: { items: weeks(1, 11) }, status: 'continue', key: 'no-load' },
    '0, Angabe fehlt': { inputs: { items: [...weeks(0, 0, null), ...weeks(1, 11)] }, status: 'insufficient', key: 'week' },
    'lückenhafte Teilnahme': { inputs: { items: [entry(1), entry(4, 4, null), entry(8), ...[11, 15, 18, 25].map((days) => entry(days, 4, null)), entry(22)] }, status: 'insufficient', key: 'gaps' },
    veraltet: { inputs: { items: [entry(16), ...weeks(3, 11)] }, status: 'insufficient', key: 'stale' },
    'zu wenig Vergleich': { inputs: { items: weeks(0, 0) }, status: 'insufficient', key: 'history' },
    'keine Termine': { inputs: { items: [] }, status: 'insufficient', key: 'none' },
    'Einheiten nicht geladen': { inputs: { failed: ['extra'] }, status: 'insufficient', key: 'failed' },
    'Befinden nicht geladen': { inputs: { failed: ['wellness'], wellness: [] }, status: 'insufficient', key: 'failed' },
  };

  describe.each(Object.entries(CASES))('%s', (_, { inputs, status, key }) => {
    it('hat in jeder Rolle dieselbe Stufe und denselben Grund, dazu einen eigenen Schritt', () => {
      const { assessment, trainer, player, parent } = all(inputs);
      for (const guidance of [trainer, player, parent]) {
        expect([guidance.status, guidance.reason.key]).toEqual([status, key]);
        expect(guidance.reason.text).toMatch(/[.!]$/);
        expect(guidance.reason.step).toMatch(/[.!]$/);
      }
      expect(player.also?.key).toBe(trainer.also?.key);
      expect(player.gap?.key).toBe(trainer.gap?.key);
      const others = ({ more, reason }: LoadGuidance) => more.map((entry) => entry.key).filter((other) => other !== reason.key);
      expect(others(player)).toEqual(others(trainer));
      // Rechenmodell und Regelwerk bleiben unverändert: dieselben Werte wie die Rechnung ohne diese Anzeige.
      const without = assessment.failed.includes('extra') ? null : [];
      const wellness = assessment.failed.includes('wellness') ? null : (inputs.wellness ?? usual);
      expect(assessment.risk).toEqual(injuryRisk(PLAYER, inputs.items ?? weeks(0, 11), inputs.absences ?? [], inputs.measurements ?? [], NOW, wellness, without));
    });

    it('spricht Spieler und Eltern verständlich an: keine Werte, Fachwörter, Diagnose oder Traineraufgabe', () => {
      const { player, parent } = all(inputs);
      const words = ({ reason, also, gap, more }: LoadGuidance) => [reason, also, gap, ...more].flatMap((entry) => (entry ? [entry.text, entry.step] : [])).join(' ');
      for (const guidance of [player, parent]) {
        expect(words(guidance)).not.toMatch(/%|\bAU\b|Ratio|Verhältnis|Fitness|Belastungsspitze|Risiko|Gefahr|Spieler\b|Anwesenheit|nachtragen\.$/);
      }
      expect(words(parent)).not.toMatch(/\b(du|dich|dir)\b|\bdeine?[mnrs]?\b(?! Kind)/i);
    });
  });

  it('Anstieg: Wortlaut aus dem Ticket für beide Rollen', () => {
    const { trainer, player } = all(CASES['ungewohnter Anstieg'].inputs);
    expect(player.reason).toMatchObject({ text: 'Zuletzt deutlich mehr Belastung als für dich gewohnt.', step: 'Sprich vor der nächsten harten Einheit mit deinem Trainer über Umfang und Erholung.' });
    expect(trainer.reason).toMatchObject({
      text: 'Zuletzt deutlich mehr Belastung als für diesen Spieler gewohnt.',
      step: 'Vor der nächsten harten Einheit nach Erholung fragen und Umfang bzw. Anstrengung gemeinsam überprüfen.',
    });
  });

  it('starker Anstieg: „Belastung überprüfen“ und „sehr viel mehr“ in beiden Rollen', () => {
    const { trainer, player } = all({ items: [...[0, 1, 2, 3].map((days) => entry(days, 6, 'present', 120)), ...weeks(1, 11)] });
    expect([trainer.level, player.level]).toEqual(['Belastung überprüfen', 'Belastung überprüfen']);
    expect(trainer.reason.text).toBe('Zuletzt sehr viel mehr Belastung als für diesen Spieler gewohnt.');
    expect(player.reason.text).toBe('Zuletzt sehr viel mehr Belastung als für dich gewohnt.');
  });

  describe('Beschwerden', () => {
    it('stehen bei unauffälliger Last nie unter „Weiter wie geplant“, obwohl die Rechnung das ergibt', () => {
      const { assessment, player } = all(CASES['Schmerzen'].inputs);
      expect(assessment.risk.status).toBe('continue');
      expect(player.level).toBe('Genauer hinschauen');
      expect(player.reason.text).toBe(`Schmerzen (Knie, Stärke 6 von 10) gemeldet am 14.10.2026.`);
      expect(player.reason.step).toContain('Sag deinem Trainerteam vor der nächsten Einheit direkt Bescheid');
    });

    it('stehen vor dem Lastsprung; der Sprung bleibt als zweite Warnung sichtbar', () => {
      const { player, trainer } = all(CASES['Anstieg und Schmerzen'].inputs);
      expect(player.also?.key).toBe('spike');
      expect(trainer.also?.key).toBe('spike');
      expect(player.more.find((entry) => entry.key === 'spike')?.step).toContain('Sprich');
    });

    it('werden von einer Datenlücke nicht verdrängt: beides sichtbar', () => {
      const { player, trainer } = all({ items: [...weeks(0, 0, null), ...weeks(1, 11)], wellness: [...usual, pain] });
      expect([player.reason.key, player.gap?.key]).toEqual(['complaint', 'week']);
      expect(player.gap?.text).toBe('In den letzten 7 Tagen fehlt bei 2 Terminen noch, ob du dabei warst.');
      expect(trainer.attendanceMissing).toBe(true);
    });

    it('bleiben auch bei fehlenden Einheiten und fehlendem Befinden-Nachladen zuerst', () => {
      const { player } = all({ failed: ['extra'], wellness: [...usual, pain] });
      expect([player.status, player.reason.key, player.gap?.key]).toEqual(['watch', 'complaint', 'failed']);
    });

    it('zählen nicht mehr, wenn später „keine Beschwerden“ angegeben ist', () => {
      expect(all({ wellness: [...usual, pain, feel(1, 6, { complaint: 'none' })] }).player.status).toBe('continue');
    });
  });

  describe('Belastung 0', () => {
    const textOf = (name: string, audience: LoadAudience) => loadGuidance(assess(CASES[name].inputs), audience).reason;

    it('sagt, warum: nicht dabei, kein Termin, oder die Angabe fehlt', () => {
      expect(textOf('0, bestätigt nicht dabei', 'player').text).toBe('Keine Belastung erfasst in den letzten 7 Tagen: Du warst bei keinem Termin dabei.');
      expect(textOf('0, kein Termin', 'trainer').text).toBe('Keine Belastung erfasst in den letzten 7 Tagen: Es gab keinen Termin.');
      expect(textOf('0, Angabe fehlt', 'player')).toMatchObject({ text: 'In den letzten 7 Tagen fehlt bei 2 Terminen noch, ob du dabei warst.', step: 'Bitte dein Trainerteam, die Teilnahme nachzutragen.' });
    });

    it('ein Training, das heute erst noch stattfindet, ist keine fehlende Angabe', () => {
      const later = entry(0, 4, null);
      const items = [{ ...later, event: { ...later.event, startTime: '18:00' } } as EventRating, ...weeks(1, 11)];
      expect(all({ items }).trainer.reason.key).toBe('no-load');
    });

    it('Einheiten außerhalb des Teams zählen: dann ist es keine 0, auch wenn im Team die Angabe fehlt', () => {
      const extra = { id: 'x', playerId: 'p', date: ago(2), kind: 'training', minutes: 60, exertion: 4, setting: 'school', originTeamId: null, originEventId: null, by: 'player', byUid: 'u', createdAt: null, updatedAt: null } as ExtraSession;
      const { assessment } = all({ items: [...weeks(0, 0, null), ...weeks(1, 11)], extraSessions: [extra] });
      expect(assessment.risk).toMatchObject({ load: 240, teamLoad: 0, extraLoad: 240, loadScope: 'known-total' });
    });
  });

  describe('Einwilligung widerrufen', () => {
    const revoked = { ...PLAYER, consentStatus: 'revoked' } as Player;

    it('Befinden, Beschwerden und Einheiten außerhalb zählen in keiner Rolle; die Anzeige sagt es', () => {
      const extra = { id: 'x', playerId: 'p', date: ago(2), kind: 'match', minutes: 90, exertion: 9, setting: 'school', originTeamId: null, originEventId: null, by: 'player', byUid: 'u', createdAt: null, updatedAt: null } as ExtraSession;
      const { assessment, trainer, player } = all({ player: revoked, wellness: [...usual, pain], extraSessions: [extra] });
      expect(assessment.complaint).toBeNull();
      expect(assessment.risk).toMatchObject({ load: 720, extraLoad: 0, loadScope: 'revoked' });
      expect(trainer.reason.key).toBe('nothing');
      expect(trainer.limit).toBe('Einwilligung widerrufen: Befinden und Einheiten außerhalb des Teams zählen hier nicht mit.');
      expect(player.limit).toContain('Ohne Einwilligung zählen hier nur die Termine dieses Teams.');
    });

    it('gesperrte Angaben sind kein Ladefehler', () => {
      expect(all({ player: revoked, failed: ['wellness', 'extra'], wellness: [] }).player.status).toBe('continue');
    });

    it('ausgeblendete Gesundheitsangaben: kein „weiter nach Plan“, denn die Verfügbarkeit ist unbekannt', () => {
      expect(all({ player: { ...revoked, healthHidden: true } }).player.reason.step).toBe('Halte dich an das, was mit deinem Trainerteam abgesprochen ist.');
    });
  });

  it('nicht fit gemeldet: Stufe bleibt, aber der Schritt heißt nicht „weiter nach Plan“', () => {
    const { trainer, player } = all({ player: { ...PLAYER, status: 'Verletzt' } });
    expect([trainer.status, player.status]).toEqual(['continue', 'continue']);
    expect(player.reason.step).toBe('Halte dich an das, was mit deinem Trainerteam abgesprochen ist.');
    expect(trainer.reason.step).toBe('Die eingetragene Verfügbarkeit geht vor. Rückmeldungen weiter beobachten.');
  });

  it('zählt die Quellen der letzten 7 Tage und nennt den jüngsten offenen Termin', () => {
    const own = { ...entry(1), selfExertion: true };
    const assessment = assess({ items: [own, entry(3, 4, null), entry(4), ...weeks(1, 11)] });
    expect(assessment).toMatchObject({ ownValues: 1, trainerValues: 1, estimated: 0, openEventId: 'e3', week: { recorded: 2, unrecorded: 1, sessions: 2 } });
  });
});
