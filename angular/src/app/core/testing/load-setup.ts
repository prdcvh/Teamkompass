import { TestBed } from '@angular/core/testing';
import { ExtraSessionsService } from '../analysis/extra-sessions.service';
import type { Role } from '../auth/role';
import { SessionService } from '../auth/session.service';
import { playerFromDoc } from '../player/player';
import { ProfileService } from '../profile/profile.service';
import { RecordsStateService } from '../records/records-state.service';
import { SelfReportsService } from '../self-report/self-reports.service';
import { addDays } from '../shared/dates';
import { FakeFirebase, provideFakeFirebase } from './fake-firebase';

/** Stichtag der erfundenen Belastungsfälle; der Test stellt die Uhr darauf. */
export const LOAD_NOW = new Date('2026-11-04T10:00:00+01:00');
export const loadDay = (ago: number) => addDays('2026-11-04', -ago);

export interface LoadSetup {
  readonly consent?: string;
  readonly status?: string;
  /** Anstrengung je Termin (Tage vor dem Stichtag → Wert); Standard: vier ruhige Wochen. */
  readonly sessions?: Readonly<Record<number, number>>;
  readonly mutate?: (firebase: FakeFirebase) => void;
}

/** Erfundener Spieler p1 mit Terminen `t<Tage>`; Quellen der Belastung für die Rolle gestartet (SCRUM-554). */
export function setupLoad(role: Role, { consent = 'granted', status = 'Fit', sessions = {}, mutate }: LoadSetup = {}) {
  const firebase = new FakeFirebase();
  const doc = { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status, consentStatus: consent };
  firebase.players.players.set('p1', doc);
  const calm = Object.fromEntries([1, 4, 8, 11, 15, 18, 22, 25, 29, 32, 36, 39].map((day) => [day, 4]));
  for (const [day, exertion] of Object.entries({ ...calm, ...sessions })) {
    firebase.events.events.set(`t${day}`, { type: 'Training', title: `Training ${day}`, date: loadDay(Number(day)), exertion, startTime: '18:00', durationMinutes: 90 });
    firebase.ratings.ratings.set(`t${day}`, new Map([['p1', { attendance: 'present', playerId: 'p1', minutes: 90 }]]));
  }
  mutate?.(firebase);
  TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
  const session = TestBed.inject(SessionService);
  session.role.set(role);
  session.uid.set(`uid-${role}`);
  session.playerId.set(role === 'player' || role === 'parent' ? 'p1' : null);
  for (const service of [ProfileService, RecordsStateService, SelfReportsService, ExtraSessionsService]) TestBed.inject<{ start(id: string): void }>(service).start('p1');
  return { firebase, player: playerFromDoc('p1', doc) };
}

/** Befinden zu einem Termin, wie es gespeichert wird. */
export const wellnessDoc = (ago: number, value: number, more: Record<string, unknown> = {}) => ({
  playerId: 'p1', eventId: `t${ago}`, date: loadDay(ago), fatigue: value, sleep: value, soreness: value, stress: value, by: 'player', ...more,
});

/** Einheit außerhalb des Teams, wie sie gespeichert wird. */
export const extraDoc = (ago: number, minutes = 90, exertion = 6) => ({
  playerId: 'p1', date: loadDay(ago), kind: 'training', minutes, exertion, setting: 'school', originTeamId: null, originEventId: null, by: 'player', byUid: 'uid-player',
});
