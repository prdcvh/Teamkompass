import { eventFromDoc } from '../events/event';
import { dayLabel, finishedToday, greetingName, longDate, nextUp, pendingEvents, timeLabel } from './next-up';

const event = (id: string, data: Record<string, unknown>) => eventFromDoc(id, { type: 'Training', title: id, durationMinutes: 90, ...data });
/** Berliner Ortszeit im Winter (UTC+1). */
const at = (time: string) => new Date(`${time}:00+01:00`);
const none = () => 0;
const match = eventFromDoc('s', { type: 'Spiel', title: 's', date: '2027-01-16', startTime: '11:00', matchDuration: 70 });

describe('Heute: welcher Termin zählt (SCRUM-319)', () => {
  const training = event('t', { date: '2027-01-12', startTime: '18:00' });
  const events = [match, training];

  it('vor dem Tag, am Tag, während und nach dem Termin', () => {
    expect(nextUp(events, at('2027-01-11T12:00'), none)).toEqual({ event: training, phase: 'before', running: false });
    expect(nextUp(events, at('2027-01-12T08:00'), none)).toEqual({ event: training, phase: 'today', running: false });
    expect(nextUp(events, at('2027-01-12T18:30'), none)).toEqual({ event: training, phase: 'today', running: true });
    expect(nextUp(events, at('2027-01-12T19:30'), () => 5)).toEqual({ event: training, phase: 'after', running: false });
  });

  it('fertig bewertet: der nächste Termin; unbekannt viele offen: bleibt beim Bewerten', () => {
    expect(nextUp(events, at('2027-01-12T19:30'), none)?.event).toBe(match);
    expect(nextUp(events, at('2027-01-12T19:30'), () => null)?.phase).toBe('after');
  });

  it('wechselt um Mitternacht in Berlin, nicht um Mitternacht UTC', () => {
    // 23:59 Uhr in Berlin = 22:59 UTC; 00:00 Uhr in Berlin = 23:00 UTC des Vortags.
    expect(nextUp(events, at('2027-01-11T23:59'), none)?.phase).toBe('before');
    expect(nextUp(events, new Date('2027-01-11T23:00:00Z'), none)?.phase).toBe('today');
    expect(nextUp(events, at('2027-01-12T23:59'), () => 5)?.phase).toBe('after');
    expect(nextUp(events, at('2027-01-13T00:00'), () => 5)).toEqual({ event: match, phase: 'before', running: false });
    // Sommerzeit: Mitternacht in Berlin = 22:00 UTC.
    const summer = event('summer', { date: '2027-07-01', startTime: '18:00' });
    expect(nextUp([summer], new Date('2027-06-30T21:59:00Z'), none)?.phase).toBe('before');
    expect(nextUp([summer], new Date('2027-06-30T22:00:00Z'), none)?.phase).toBe('today');
  });

  it('ein Termin über Mitternacht läuft weiter', () => {
    const late = event('late', { date: '2027-01-12', startTime: '23:30' });
    expect(nextUp([late, match], at('2027-01-13T00:30'), none)).toEqual({ event: late, phase: 'today', running: true });
  });

  it('ohne Startzeit gilt der ganze Tag', () => {
    const open = event('open', { date: '2027-01-12', startTime: null });
    expect(nextUp([open], at('2027-01-12T23:59'), () => 5)).toEqual({ event: open, phase: 'today', running: false });
    expect(nextUp([open], at('2027-01-13T00:00'), () => 5)).toBeNull();
  });

  it('zwei Termine an einem Tag: erst der noch offene; der beendete bleibt eine Aufgabe', () => {
    const morning = event('morning', { date: '2027-01-12', startTime: '09:00' });
    const now = at('2027-01-12T12:00');
    expect(nextUp([training, morning], now, () => 5)).toEqual({ event: training, phase: 'today', running: false });
    expect(finishedToday([training, morning], now)).toEqual([morning]);
  });

  it('kein Termin, ohne Datum oder gerade im Löschen: nichts', () => {
    const now = at('2027-01-11T12:00');
    expect(nextUp([], now, none)).toBeNull();
    expect(pendingEvents([event('x', { date: '' }), { ...training, deleting: true }], now)).toEqual([]);
  });
});

describe('Heute: Texte', () => {
  it('nennt Tag und Uhrzeit', () => {
    expect(dayLabel('2027-01-12', '2027-01-12')).toBe('Heute');
    expect(dayLabel('2027-01-01', '2026-12-31')).toBe('Morgen');
    expect(dayLabel('2027-01-16', '2027-01-12')).toBe('Sa., 16.01.');
    expect(dayLabel('2027-01-12', '2026-12-24')).toBe('Di., 12.01.2027');
    expect(timeLabel(event('a', { date: '2027-01-12', startTime: '18:00' }))).toBe('18:00–19:30 Uhr');
    // Keine Dauer eingetragen bzw. Spiel mit Halbzeit: kein erfundenes Ende.
    expect(timeLabel(event('b', { date: '2027-01-12', startTime: '11:00', durationMinutes: null }))).toBe('11:00 Uhr');
    expect(timeLabel(match)).toBe('11:00 Uhr');
    expect(timeLabel(event('c', { date: '2027-01-12', startTime: null }))).toBe('');
  });

  it('das Datum folgt der Berliner Zeit', () => {
    expect(longDate(new Date('2027-01-11T22:59:00Z'))).toBe('Montag, 11. Januar');
    expect(longDate(new Date('2027-01-11T23:00:00Z'))).toBe('Dienstag, 12. Januar');
  });

  it('begrüßt nur mit einem klar erkennbaren Vornamen', () => {
    expect(greetingName('max.muster')).toBe('Max');
    expect(greetingName('Änne Muster')).toBe('Änne');
    for (const name of ['', 'trainer', 'coach.u14', 'u14.trainer', 'm.muster', 'max', 'info.verein', 'max3.muster']) expect(greetingName(name)).toBe('');
  });
});
