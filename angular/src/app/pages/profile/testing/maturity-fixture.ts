import { maturityAt } from '../../../core/records/maturity';
import type { FakeFirebase } from '../../../core/testing/fake-firebase';

/** Gemeinsame Testdaten der Reife-Karte. Jonas (p1) ist am 05.05.2012 geboren, die Tests stellen „heute“ auf den 03.11.2026. */

export const measurements = (firebase: FakeFirebase) =>
  firebase.records.playerRecords.set(
    'p1/measurements',
    new Map([
      ['me1', { date: '2026-04-01', height: '160', weight: '47' }],
      ['me2', { date: '2026-10-01', height: '165', weight: '51' }],
    ]),
  );

export const parents = { playerId: 'p1', sex: 'm', parentsConsent: true, motherHeight: 168, fatherHeight: 182, updatedAt: '2026-11-01T10:00:00.000Z' };

export const expected = (date: string, height: number, weight: number) =>
  maturityAt({ id: date, date, height, weight }, '2012-05-05', { sex: 'm', parentsConsent: true, motherHeight: 168, fatherHeight: 182 })!;

/** Mitspieler desselben Jahrgangs mit vollständigen Angaben; Größe je Spieler. */
export const mates = (firebase: FakeFirebase, count: number, height = '165', consentStatus = 'granted') => {
  for (let i = 0; i < count; i += 1) {
    const id = `x${i}`;
    firebase.players.players.set(id, { name: `Mitspieler ${i}`, positions: ['ST'], number: 20 + i, birthdate: `2012-05-${String(5 + i).padStart(2, '0')}`, status: 'Fit', consentStatus });
    firebase.maturity.docs.set(id, { ...parents, playerId: id });
    firebase.records.playerRecords.set(`${id}/measurements`, new Map([['me1', { date: '2026-10-01', height, weight: '51' }]]));
  }
};
