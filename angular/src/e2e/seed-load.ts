import { addDays, todayIso } from '../app/core/shared/dates';
import type { FakeFirebase } from '../app/core/testing/fake-firebase';

/** Erfundene Fälle der Belastungsanzeige (SCRUM-554): `?last=<Fall>` ersetzt die Termine und Angaben von p1. */
export function seedLoad(fake: FakeFirebase, scenario: string | null): void {
  if (!scenario) return;
  const today = todayIso();
  const ago = (days: number) => addDays(today, -days);
  const cases = scenario.split(',');
  const is = (...names: string[]) => names.some((name) => cases.includes(name));

  fake.events.events.clear();
  fake.ratings.ratings.clear();
  for (const kind of ['selfReports', 'wellness']) fake.selfReports.docs.delete(`p1/${kind}`);
  fake.extraSessions.docs.delete('p1');
  for (const kind of ['absences', 'measurements']) fake.records.playerRecords.set(`p1/${kind}`, new Map());
  fake.players.players.set('p1', { ...fake.players.players.get('p1'), status: 'Fit', injuryUntil: '', consentStatus: is('widerruf') ? 'revoked' : 'granted', complaintConsent: !is('widerruf') });
  if (is('widerruf')) {
    // Nach dem Widerruf lesen Spieler und Eltern nur noch die bereinigte Karte; Einheiten und Befinden sind gesperrt.
    const denied = Object.assign(new Error('Beispiel'), { code: 'permission-denied' });
    fake.players.readablePlayerDocs = new Set();
    fake.players.cards.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05' });
    if (new URLSearchParams(location.search).get('as') === 'player') {
      fake.selfReports.watchErrors.set('wellness', denied);
      fake.extraSessions.watchErrors.set('p1', denied);
    }
  }

  const session = (days: number, exertion: number, attendance: string | null = 'present', minutes = 90) => {
    const id = `last-${days}`;
    fake.events.events.set(id, { type: 'Training', title: 'Training', date: ago(days), exertion, startTime: '17:30', durationMinutes: minutes });
    fake.ratings.ratings.set(id, new Map(attendance ? [['p1', { attendance, playerId: 'p1', minutes }]] : []));
  };
  // Grundlage: zwölf Wochen mit zwei gewohnten Einheiten, zuletzt gestern.
  const weeks = is('keine') ? 0 : is('neu') ? 1 : 12;
  for (let week = 0; week < weeks; week++) {
    const busy = is('gewohnt') && week >= 7;
    for (const day of busy ? [1, 2, 4] : [1, 4]) {
      const paused = is('pause') && week >= 1 && week <= 3;
      const missing = (is('luecken') && week <= 3 && !(day === 4)) || (is('luecken') && week === 0) || (is('null-offen') && week === 0);
      session(week * 7 + day, busy ? 6 : 4, missing ? null : paused || (is('null') && week === 0) ? 'absent' : 'present', busy ? 120 : 90);
    }
  }
  if (is('sprung', 'gewohnt')) for (const day of [1, 2, 4]) session(day, 6, 'present', 120);
  if (is('hart')) for (const [day, exertion] of [[1, 1], [3, 8], [4, 8]]) session(day, exertion);
  if (is('veraltet')) for (const day of [1, 4, 8, 11, 15]) { fake.events.events.delete(`last-${day}`); fake.ratings.ratings.delete(`last-${day}`); }
  if (is('verletzung')) fake.records.playerRecords.set('p1/absences', new Map([['ab', { kind: 'injury', label: 'Verletzung', detail: '', from: ago(30), to: ago(6), playerId: 'p1' }]]));
  if (is('wachstum')) {
    const height = (days: number, value: string) => ({ date: ago(days), height: value, weight: '45', playerId: 'p1' });
    fake.records.playerRecords.set('p1/measurements', new Map([['m1', height(130, '152')], ['m2', height(10, '156')]]));
  }
  const wellness = (days: number, value: number, more: Record<string, unknown> = {}) =>
    fake.selfReports.set('p1', 'wellness', `last-${days}`, { playerId: 'p1', eventId: `last-${days}`, date: ago(days), fatigue: value, sleep: value, soreness: value, stress: value, by: 'player', updatedAt: null, ...more });
  if (!is('ohne-befinden', 'keine', 'widerruf')) for (const day of [8, 11, 15, 18, 22, 25]) wellness(day, 6);
  if (is('erholung')) wellness(4, 2);
  if (is('schmerz')) wellness(4, 5, { complaint: 'pain', painArea: 'knee', painLevel: 6 });
  if (is('krank')) wellness(4, 4, { complaint: 'ill' });
  if (is('einheiten')) fake.extraSessions.set('p1', 'x1', { playerId: 'p1', date: ago(3), kind: 'training', minutes: 60, exertion: 4, setting: 'school', originTeamId: null, originEventId: null, by: 'player', byUid: 'e2e-player', createdAt: new Date(), updatedAt: new Date() });

  const never = () => new Promise<() => void>(() => undefined);
  if (is('laedt')) fake.records.watchPlayerRecords = never;
  if (is('einheiten-laedt')) fake.extraSessions.watchExtraSessions = never;
  if (is('fehler')) fake.records.watchPlayerRecordsError = Object.assign(new Error('Beispiel'), { code: 'unavailable' });
  if (is('einheiten-fehler')) fake.extraSessions.watchErrors.set('p1', Object.assign(new Error('Beispiel'), { code: 'unavailable' }));
  if (is('befinden-fehler')) fake.selfReports.watchErrors.set('wellness', Object.assign(new Error('Beispiel'), { code: 'unavailable' }));
}
