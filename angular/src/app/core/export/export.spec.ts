import { describe, expect, it } from 'vitest';
import { buildExport, exportFileName, revokedPlayers } from './export';
import { type TeamEvent } from '../events/event';
import { type Opponent } from '../opponents/opponent';
import type { Player } from '../player/player';
import { BLANK_RATING, type Rating } from '../ratings/rating';
import type { Absence } from '../records/absence';
import { EMPTY_MATURITY_INPUTS } from '../records/maturity';
import type { Measurement } from '../records/measurement';
import type { DevelopmentPlan } from '../records/plan';

const player = (id: string, name: string, consentStatus: Player['consentStatus'] = 'granted'): Player => ({
  id,
  name,
  positions: ['ST'],
  number: 9,
  birthdate: '2012-02-05',
  status: 'Fit',
  injuryUntil: '',
  injuredSince: '',
  consentStatus,
  consentDate: '',
});
const event = (id: string, title: string, date: string) => ({ id, title, date, type: 'Training', intensity: 2, location: '', trainingFocus: '', opponent: '', goalsFor: null, goalsAgainst: null, matchDuration: null, notes: '' }) as TeamEvent;

describe('buildExport', () => {
  const rating: Rating = { ...BLANK_RATING, attendance: 'present', effort: 2, technique: 2, tactics: 2, comprehension: 2, note: 'gut' };
  const input = {
    teamId: 'U14',
    now: new Date('2026-10-12T20:00:00Z'),
    players: [player('p1', 'Ali'), player('p2', 'Ben')],
    events: [event('e2', 'Später', '2026-10-05'), event('e1', 'Früher', '2026-10-01')],
    ratings: new Map([['e1', new Map([['p1', rating]])]]),
    plans: new Map([['p1', [{ id: 'f1', focus: 'Kopfball' } as DevelopmentPlan]]]),
    absences: new Map(),
    measurements: new Map(),
    opponents: [{ id: 'o2', name: 'Zeta' } as Opponent, { id: 'o1', name: 'Alpha' } as Opponent],
  };

  it('enthält Spieler, Events (älteste zuerst) mit ihren Bewertungen, Pläne und Gegner (alphabetisch)', () => {
    const data = buildExport(input);
    expect(data.app).toBe('TeamKompass');
    expect(data.teamId).toBe('U14');
    expect(data.exportedAt).toBe('2026-10-12T20:00:00.000Z');
    expect(data.players.map((entry) => entry['name'])).toEqual(['Ali', 'Ben']);
    expect(data.events.map((entry) => entry['id'])).toEqual(['e1', 'e2']);
    expect(Object.keys(data.events[0]['ratings'] as object)).toEqual(['p1']);
    expect(data.events[1]['ratings']).toEqual({});
    expect(data.developmentPlans['p1'][0]['focus']).toBe('Kopfball');
    expect(data.developmentPlans['p2']).toBeUndefined();
    expect(data.opponents.map((entry) => entry['name'])).toEqual(['Alpha', 'Zeta']);
  });

  it('lässt interne Trainer-Notizen weg', () => {
    expect(JSON.stringify(buildExport(input))).not.toContain('privateNotes');
  });

  it('kann als JSON geschrieben werden', () => {
    expect(() => JSON.parse(JSON.stringify(buildExport(input)))).not.toThrow();
  });
});

describe('buildExport: alle Unterdaten eines Spielers (SCRUM-280)', () => {
  const full = {
    teamId: 'U14',
    now: new Date('2026-10-12T20:00:00Z'),
    players: [player('p1', 'Ali'), player('p2', 'Ben')],
    events: [],
    ratings: new Map(),
    plans: new Map([['p1', [{ id: 'f1', focus: 'Kopfball' } as DevelopmentPlan]]]),
    absences: new Map([['p1', [{ id: 'a1', kind: 'injury', label: 'Verletzung', detail: '', from: '2026-09-20', to: '' } as Absence]]]),
    measurements: new Map([['p1', [{ id: 'm1', date: '2026-09-01', height: 151, weight: 40 } as unknown as Measurement]]]),
    opponents: [],
    selfReports: new Map([['p1', [{ id: 'e1', data: { playerId: 'p1', eventId: 'e1', date: '2026-09-01', exertion: 6, by: 'player', updatedAt: new Date('2026-09-01T20:00:00Z'), fremd: 'x' } }, { id: 'kaputt', data: { exertion: 99 } }]]]),
    wellness: new Map([['p1', [{ id: 'e1', data: { playerId: 'p1', eventId: 'e1', date: '2026-09-01', fatigue: 2, sleep: 3, soreness: 4, stress: 5, by: 'player', byUid: 'geheim' } }]]]),
    growthReviews: new Map([['p1', [{ id: 'g1', data: { playerId: 'p1', planId: 'f1', hintKey: 'k', date: '2026-09-02', by: 'Tom', byUid: 'u1', action: 'Pause', createdAt: '2026-09-02T10:00:00Z', fremd: 'x' } }]]]),
    behaviorObservations: new Map([['p1', [{ id: 'b1', data: { playerId: 'p1', framework: 'anker-1', criterionId: 'communication', value: 3, date: '2026-09-02', periodFrom: '2026-08-01', periodTo: '2026-09-01', opportunities: 6, eventId: null, evidence: '', source: 'trainer', by: 'Tom', byUid: 'u1', createdAt: '2026-09-02T10:00:00Z' } }]]]),
    competenceObservations: new Map([['p1', [{ id: 'c1', data: { playerId: 'p1', framework: 'raster-1', criterionId: 'tech.passing', value: 2, date: '2026-09-02', occasion: 'training', eventId: null, position: null, source: 'trainer', note: '', by: 'Tom', byUid: 'u1', createdAt: '2026-09-02T10:00:00Z' } }]]]),
    maturity: new Map([['p1', { ...EMPTY_MATURITY_INPUTS, sex: 'f' as const, parentsConsent: true, motherHeight: 170, fatherHeight: 180, motherHeightSource: 'reported' as const, parentsConsentDate: '2026-10-01', parentsConsentBy: 'a@b.de', parentsConsentByUid: 'u1' }], ['p2', EMPTY_MATURITY_INPUTS]]),
  };

  it('legt Förderpläne, Abwesenheiten, Messwerte, Anstrengung, Befinden, Reife-Angaben, Wachstums-Prüfungen sowie Verhaltens- und Kompetenzbeobachtungen des Spielers in die Datei', () => {
    const data = buildExport(full);
    expect(data.developmentPlans['p1']).toHaveLength(1);
    expect(data.absences['p1']).toHaveLength(1);
    expect(data.measurements['p1']).toHaveLength(1);
    expect(data.selfReports['p1']).toEqual([{ id: 'e1', playerId: 'p1', eventId: 'e1', date: '2026-09-01', exertion: 6, by: 'player', updatedAt: '2026-09-01T20:00:00.000Z' }]);
    // Das Konto an der Angabe (SCRUM-494) gehört nicht in die Datei.
    expect(JSON.stringify(data)).not.toContain('geheim');
    expect(data.wellness['p1'][0]).toMatchObject({ id: 'e1', fatigue: 2, sleep: 3, soreness: 4, stress: 5 });
    expect(data.growthReviews['p1']).toEqual([{ id: 'g1', playerId: 'p1', planId: 'f1', hintKey: 'k', date: '2026-09-02', by: 'Tom', byUid: 'u1', action: 'Pause', createdAt: '2026-09-02T10:00:00Z' }]);
    expect(data.behaviorObservations['p1'][0]).toMatchObject({ id: 'b1', criterionId: 'communication', value: 3, opportunities: 6 });
    expect(data.competenceObservations['p1'][0]).toMatchObject({ id: 'c1', criterionId: 'tech.passing', value: 2, occasion: 'training' });
    expect(data.maturity['p1']).toMatchObject({ sex: 'f', parentsConsent: true, motherHeight: 170, fatherHeight: 180, motherHeightSource: 'reported', parentsConsentDate: '2026-10-01', parentsConsentBy: 'a@b.de' });
  });

  it('Wachstums-Prüfungen: Server-Zeitstempel als ISO-Text, bei wiederhergestellten der ursprüngliche Zeitpunkt (SCRUM-397)', () => {
    const stored = full.growthReviews.get('p1')![0].data;
    const server = { toDate: () => new Date('2026-10-01T08:00:00Z') };
    const data = buildExport({ ...full, growthReviews: new Map([['p1', [
      { id: 'neu', data: { ...stored, createdAt: server } },
      { id: 'wieder', data: { ...stored, createdAt: server, originalCreatedAt: '2026-09-02T10:00:00Z' } },
    ]]]) });
    expect(data.growthReviews['p1'].map((entry) => entry['createdAt'])).toEqual(['2026-10-01T08:00:00.000Z', '2026-09-02T10:00:00Z']);
    expect(data.growthReviews['p1'][1]).not.toHaveProperty('originalCreatedAt');
  });

  it('Beobachtungen: Server-Zeitstempel, alter Text und ursprünglicher Zeitpunkt immer als ISO-Text (SCRUM-493)', () => {
    const server = { toDate: () => new Date('2026-10-01T08:00:00Z') };
    const docs = [
      { id: 'neu', data: { by: 'a', createdAt: server } },
      { id: 'alt', data: { by: 'a', createdAt: '2026-08-02T10:00:00Z' } },
      { id: 'wieder', data: { by: 'a', createdAt: server, originalCreatedAt: '2026-09-02T10:00:00Z' } },
    ];
    const data = buildExport({ ...full, behaviorObservations: new Map([['p1', docs]]), competenceObservations: new Map([['p1', docs]]) });
    for (const list of [data.behaviorObservations['p1'], data.competenceObservations['p1']]) {
      expect(list.map((entry) => entry['createdAt'])).toEqual(['2026-10-01T08:00:00.000Z', '2026-08-02T10:00:00Z', '2026-09-02T10:00:00Z']);
      expect(list[2]).not.toHaveProperty('originalCreatedAt');
    }
  });

  it('SCRUM-495: gemeldete Beschwerden (complaint/painArea) landen absichtlich nicht in der Sicherung', () => {
    const data = buildExport({ ...full, wellness: new Map([['p1', [{ id: 'e1', data: { playerId: 'p1', eventId: 'e1', date: '2026-09-01', fatigue: 2, complaint: 'pain', painArea: 'knee', by: 'player' } }]]]) });
    expect(data.wellness['p1'][0]).toMatchObject({ id: 'e1', fatigue: 2 });
    expect(JSON.stringify(data)).not.toMatch(/complaint|painArea|knee/);
  });

  it('lässt Spieler ohne solche Angaben weg und exportiert nichts Fremdes', () => {
    const data = buildExport(full);
    expect(data.selfReports['p2']).toBeUndefined();
    expect(data.wellness['p2']).toBeUndefined();
    expect(data.maturity['p2']).toBeUndefined();
    expect(data.growthReviews['p2']).toBeUndefined();
    expect(data.behaviorObservations['p2']).toBeUndefined();
    expect(data.competenceObservations['p2']).toBeUndefined();
    expect(JSON.stringify(data)).not.toContain('fremd');
    expect(() => JSON.parse(JSON.stringify(data))).not.toThrow();
  });

  it('ohne diese Angaben im Input bleiben die Abschnitte leer', () => {
    const { selfReports, wellness, maturity, growthReviews, behaviorObservations, competenceObservations, ...rest } = full;
    void selfReports; void wellness; void maturity; void growthReviews; void behaviorObservations; void competenceObservations;
    const data = buildExport(rest);
    expect(data.selfReports).toEqual({});
    expect(data.wellness).toEqual({});
    expect(data.maturity).toEqual({});
    expect(data.growthReviews).toEqual({});
    expect(data.behaviorObservations).toEqual({});
    expect(data.competenceObservations).toEqual({});
  });
});

describe('buildExport: Beschwerden bleiben draußen (PO-Entscheidung SCRUM-495)', () => {
  it('exportiert weder Art noch Stelle noch Stärke der Schmerzen (SCRUM-296)', () => {
    const data = buildExport({
      teamId: 'U14', now: new Date('2026-12-22T10:00:00Z'), players: [player('p1', 'Ali', 'granted')], events: [], ratings: new Map(), plans: new Map(), absences: new Map(), measurements: new Map(), opponents: [],
      wellness: new Map([['p1', [{ id: 'e1', data: { playerId: 'p1', eventId: 'e1', date: '2026-09-01', fatigue: 2, sleep: 3, soreness: 4, stress: 5, complaint: 'pain', painArea: 'knee', painLevel: 7, by: 'player' } }]]]),
    });
    expect(data.wellness['p1'][0]).toMatchObject({ fatigue: 2 });
    for (const field of ['complaint', 'painArea', 'painLevel']) expect(data.wellness['p1'][0]).not.toHaveProperty(field);
  });
});

describe('exportFileName', () => {
  it('nennt den lokalen Kalendertag', () => {
    expect(exportFileName(new Date(2026, 9, 3, 23, 30))).toBe('teamkompass-export-2026-10-03.json');
  });
});

describe('revokedPlayers', () => {
  it('nennt nur Spieler mit widerrufener Einwilligung', () => {
    const players = [player('p1', 'Ali', 'revoked'), player('p2', 'Ben', 'pending'), player('p3', 'Cem', 'granted')];
    expect(revokedPlayers(players).map((entry) => entry.name)).toEqual(['Ali']);
  });
});
