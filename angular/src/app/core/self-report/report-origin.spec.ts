import { eventFromDoc } from '../events/event';
import { accountText, dateMismatchText, originText } from './report-origin';
import { type SelfReport, selfReportFromDoc, wellnessFromDoc } from './self-report';

/** Wer hat eingetragen, und passt das Datum noch? (SCRUM-494) */
describe('Herkunft einer Spielerangabe', () => {
  const at = (iso: string) => ({ toDate: () => new Date(iso) });
  const accounts = new Map<string, Record<string, unknown>>([
    ['u1', { role: 'player', playerId: 'p1', createdAt: at('2026-12-03T18:04:00') }],
    ['u2', { role: 'parent', playerId: 'p1' }],
    ['u3', { role: 'player', playerId: 'p2' }],
    ['u4', { role: 'trainer' }],
  ]);

  it('nennt den Zugang in Worten, nie die Kennung', () => {
    expect(accountText('u1', 'p1', accounts)).toBe('Spieler-Zugang vom 03.12.2026, 18:04 Uhr');
    expect(accountText('u2', 'p1', accounts)).toBe('Eltern-Zugang');
    expect(accountText('u3', 'p1', accounts)).toBe('Spieler-Zugang eines anderen Spielers');
    expect(accountText('u4', 'p1', accounts)).toBe('Trainer-Konto');
    expect(accountText('weg', 'p1', accounts)).toBe('gelöschter Zugang');
    expect(accountText(undefined, 'p1', accounts)).toBe('Konto nicht gespeichert');
  });

  it('behauptet ohne geladene Zugänge nicht „gelöscht“', () => {
    expect(accountText('u1', 'p1', null)).toBe('Zugang wird geladen …');
    expect(accountText('u1', 'p1', 'error')).toBe('Zugang gerade nicht abrufbar');
  });

  it('fasst gleiche Konten zusammen und trennt verschiedene', () => {
    expect(originText({ byUid: 'u2' }, { byUid: 'u2' }, 'p1', accounts)).toBe('Eingetragen mit: Eltern-Zugang');
    expect(originText(null, { byUid: 'u2' }, 'p1', accounts)).toBe('Eingetragen mit: Eltern-Zugang');
    expect(originText({ byUid: 'weg' }, {}, 'p1', accounts)).toBe('Eingetragen mit: Anstrengung – gelöschter Zugang; Befinden – Konto nicht gespeichert');
  });

  it('liest das Konto nur, wenn es gespeichert ist', () => {
    expect(selfReportFromDoc('e1', { exertion: 5, date: '2026-12-01', byUid: 'u1' })?.byUid).toBe('u1');
    expect(wellnessFromDoc('e1', { date: '2026-12-01', byUid: 'u1' }).byUid).toBe('u1');
    expect(selfReportFromDoc('e1', { exertion: 5, date: '2026-12-01' })).not.toHaveProperty('byUid');
  });

  describe('Datum', () => {
    const event = (date: string) => eventFromDoc('e1', { type: 'Training', title: 'T', date, exertion: 4, startTime: '18:00', durationMinutes: 90 });
    const report: SelfReport = { eventId: 'e1', date: '2026-12-22', exertion: 9, updatedAt: new Date('2026-12-22T20:00:00+01:00') };

    it('passt: kein Hinweis, auch nicht bei Angaben ohne Datum', () => {
      expect(dateMismatchText(event('2026-12-22'), report, null)).toBeNull();
      expect(dateMismatchText(event('2026-12-01'), { ...report, date: '' }, null)).toBeNull();
      expect(dateMismatchText(event('2026-12-01'), null, null)).toBeNull();
    });

    it('zurückverschoben: Hinweis, und die Anstrengung zählt nicht', () => {
      expect(dateMismatchText(event('2026-12-01'), report, null)).toBe(
        'Datum passt nicht: eingetragen für den 22.12.2026, der Termin steht jetzt am 01.12.2026. Die Anstrengung des Spielers zählt hier nicht, es gilt der Wert des Trainerteams.',
      );
    });

    it('nach hinten verschoben: Hinweis, die Anstrengung zählt weiter; Befinden allein genügt', () => {
      const wellness = wellnessFromDoc('e1', { date: '2026-12-22', fatigue: 3 });
      const text = 'Datum passt nicht: eingetragen für den 22.12.2026, der Termin steht jetzt am 24.12.2026.';
      expect(dateMismatchText(event('2026-12-24'), report, wellness)).toBe(text);
      expect(dateMismatchText(event('2026-12-24'), null, wellness)).toBe(text);
    });
  });
});
