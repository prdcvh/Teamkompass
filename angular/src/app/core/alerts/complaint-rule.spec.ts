import type { Player } from '../player/player';
import type { WellnessEntry } from '../self-report/self-report';
import { addDays } from '../shared/dates';
import { ALERT_RULE_IDS, type AlertPlayerData, type AlertSwitches, DEFAULT_ALERT_SWITCHES, alertEmail, alertMatchesOn, alertRule, evaluateAlerts } from './alert-rules';

/**
 * Regel „Beschwerden gemeldet“ (SCRUM-273): vorrangiger Prüfhinweis über den bestehenden Hinweis-Mechanismus
 * (SCRUM-195), unabhängig von der Belastung; keine Gesundheitsdetails in der E-Mail.
 */
describe('alert-rules: Beschwerden gemeldet (SCRUM-273)', () => {
  const TODAY = '2026-11-30';
  const ago = (days: number) => addDays(TODAY, -days);
  const player = (overrides: Partial<Player> = {}): Player => ({
    id: 'p1', name: 'Jonas Keller', positions: ['ST'], number: 9, birthdate: '2012-01-01', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '', complaintConsent: true, ...overrides,
  });
  const wellness = (date: string, extra: Partial<WellnessEntry> = {}): WellnessEntry => ({
    eventId: `w-${date}`, date, fatigue: 6, sleep: 6, soreness: 7, stress: 6, updatedAt: null, ...extra,
  });
  // Keine Termine, keine Bewertungen: Belastung 0, Belastung „Noch nicht beurteilbar“.
  const data = (overrides: Partial<AlertPlayerData> = {}): AlertPlayerData => ({ player: player(), items: [], absences: [], measurements: [], wellness: [], ...overrides });
  const only = (id: (typeof ALERT_RULE_IDS)[number]): AlertSwitches => Object.fromEntries(ALERT_RULE_IDS.map((rule) => [rule, rule === id])) as unknown as AlertSwitches;

  it('Schmerzen bei Belastung 0 und sonst bestem Befinden: Hinweis mit Prüfaufforderung', () => {
    const result = alertMatchesOn([data({ wellness: [wellness(ago(1), { complaint: 'pain', painArea: 'knee' })] })], [], only('complaint'), 'trainer', TODAY);
    expect(result).toEqual([
      {
        key: 'complaint:p1',
        ruleId: 'complaint',
        playerId: 'p1',
        eventId: null,
        subject: 'Jonas Keller',
        detail: 'Schmerzen (Knie) gemeldet am 29.11.2026 · Spieler persönlich prüfen – bei Bedarf medizinisch abklären lassen.',
      },
    ]);
  });

  it('Krankheit; Medizin sieht den Hinweis ebenfalls (ohne Bewertungen)', () => {
    const physio = data({ items: null, wellness: [wellness(TODAY, { complaint: 'ill' })] });
    expect(alertMatchesOn([physio], [], DEFAULT_ALERT_SWITCHES, 'physio', TODAY).map((match) => match.ruleId)).toEqual(['complaint']);
    expect(alertRule('complaint').audience).toEqual(['trainer', 'physio']);
    expect(alertRule('complaint').health).toBe(true);
  });

  it('Vorverletzung erscheint als Kontext, entscheidet aber nichts', () => {
    const absences = [{ id: 'a', kind: 'injury' as const, label: 'Verletzung', detail: '', from: '2026-11-01', to: '2026-11-20' }];
    const [match] = alertMatchesOn([data({ absences, wellness: [wellness(ago(1), { complaint: 'pain' })] })], [], only('complaint'), 'trainer', TODAY);
    expect(match.detail).toBe('Schmerzen gemeldet am 29.11.2026 · Rückkehr nach Verletzung (bis 20.11.2026) · Spieler persönlich prüfen – bei Bedarf medizinisch abklären lassen.');
  });

  it('keine Angabe, „keine Beschwerden“ oder nur Muskelkater: kein Hinweis', () => {
    for (const entries of [[wellness(ago(1))], [wellness(ago(1), { complaint: 'none' })], [wellness(ago(1), { soreness: 1 })], [wellness(ago(3), { complaint: 'pain' }), wellness(ago(1), { complaint: 'none' })]]) {
      expect(alertMatchesOn([data({ wellness: entries })], [], only('complaint'), 'trainer', TODAY)).toEqual([]);
    }
    // Befinden nicht lesbar: Regel schweigt.
    expect(alertMatchesOn([data({ wellness: null })], [], only('complaint'), 'trainer', TODAY)).toEqual([]);
  });

  it('steht als erste Regel vor allen anderen Hinweisen', () => {
    const entries = [wellness(ago(3), { complaint: 'pain', painLevel: 6 }), wellness(ago(1), { complaint: 'pain', painLevel: 8 })];
    const { hints } = evaluateAlerts([data({ wellness: entries })], [], DEFAULT_ALERT_SWITCHES, 'trainer', TODAY);
    expect(hints.map((hint) => hint.ruleId)).toEqual(['complaint', 'pain']);
    expect(ALERT_RULE_IDS[0]).toBe('complaint');
  });

  it('nennt die Stärke, wenn sie angegeben ist (SCRUM-296)', () => {
    const [match] = alertMatchesOn([data({ wellness: [wellness(ago(1), { complaint: 'pain', painArea: 'knee', painLevel: 7 })] })], [], only('complaint'), 'trainer', TODAY);
    expect(match.detail).toContain('Schmerzen (Knie, Stärke 7 von 10) gemeldet am 29.11.2026');
  });

  it('E-Mail ohne Gesundheitsdetails: weder Name noch Beschwerde noch Stelle', () => {
    const { hints } = evaluateAlerts([data({ wellness: [wellness(ago(1), { complaint: 'pain', painArea: 'knee' })] })], [], only('complaint'), 'trainer', TODAY);
    const mail = alertEmail(hints)!;
    const text = `${mail.subject} ${mail.text}`;
    for (const detail of ['Jonas', 'Schmerz', 'Knie', 'Beschwerde', 'krank']) expect(text).not.toContain(detail);
  });
});
