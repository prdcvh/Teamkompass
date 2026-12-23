import type { Absence } from '../records/absence';
import {
  COMPLAINT_CURRENT_DAYS,
  complaintFromDoc,
  complaintLabel,
  complaintSignal,
  complaintSignalText,
  docFromComplaint,
  injuryContext,
} from './complaint';
import { docFromWellness, hasAnyWellnessAnswer, wellnessFromDoc } from './self-report';

/** Beschwerden im Check-in (SCRUM-273): Modell, Auswertung „jüngste Angabe zählt“ und Kontext Vorverletzung. */
describe('Beschwerden (SCRUM-273)', () => {
  const today = '2026-11-30';
  const entry = (date: string, complaint: 'none' | 'pain' | 'ill' | null, painArea: 'knee' | null = null, updatedAt: Date | null = null) => ({ date, complaint, painArea, painLevel: null, updatedAt });

  describe('complaintSignal', () => {
    it('meldet Schmerzen mit Stelle als Prüfsignal', () => {
      const signal = complaintSignal([entry('2026-11-29', 'pain', 'knee')], today);
      expect(signal).toEqual({ state: 'reported', complaint: 'pain', painArea: 'knee', painLevel: null, date: '2026-11-29' });
      expect(complaintSignalText(signal as Extract<typeof signal, { state: 'reported' }>)).toBe('Schmerzen (Knie) gemeldet am 29.11.2026');
    });

    it('nennt die Stärke der Schmerzen, mit und ohne Stelle (SCRUM-296)', () => {
      const text = (answer: { painArea: 'knee' | null; painLevel: number }) =>
        complaintSignalText(complaintSignal([{ date: '2026-11-29', complaint: 'pain', ...answer }], today) as Extract<ReturnType<typeof complaintSignal>, { state: 'reported' }>);
      expect(text({ painArea: 'knee', painLevel: 7 })).toBe('Schmerzen (Knie, Stärke 7 von 10) gemeldet am 29.11.2026');
      expect(text({ painArea: null, painLevel: 0 })).toBe('Schmerzen (Stärke 0 von 10) gemeldet am 29.11.2026');
      expect(complaintLabel({ complaint: 'pain', painArea: 'knee', painLevel: 10 })).toBe('Schmerzen (Knie, Stärke 10 von 10)');
    });

    it('meldet Krankheit ohne Stelle', () => {
      const signal = complaintSignal([entry('2026-11-30', 'ill')], today);
      expect(signal).toMatchObject({ state: 'reported', complaint: 'ill', painArea: null });
      expect(complaintSignalText(signal as Extract<typeof signal, { state: 'reported' }>)).toBe('Krankheitsgefühl gemeldet am 30.11.2026');
    });

    it('fehlende Antwort heißt „keine Angabe“, nicht „schmerzfrei“', () => {
      expect(complaintSignal([], today)).toEqual({ state: 'unknown' });
      // Nur die 4 Befindensfragen beantwortet (Feld fehlt) oder ausdrücklich ohne Angabe.
      expect(complaintSignal([{ date: '2026-11-29' }, entry('2026-11-30', null)], today)).toEqual({ state: 'unknown' });
    });

    it('die jüngste Angabe zählt: „keine Beschwerden“ nach Schmerzen beendet das Signal', () => {
      expect(complaintSignal([entry('2026-11-26', 'pain'), entry('2026-11-28', 'none')], today)).toEqual({ state: 'none', date: '2026-11-28' });
      // Eine spätere leere Antwort hebt eine Meldung NICHT auf.
      expect(complaintSignal([entry('2026-11-26', 'pain'), entry('2026-11-28', null)], today)).toMatchObject({ state: 'reported', date: '2026-11-26' });
    });

    it('am selben Tag zählt die zuletzt gespeicherte Angabe', () => {
      const signal = complaintSignal([entry('2026-11-29', 'none', null, new Date('2026-11-29T20:00:00Z')), entry('2026-11-29', 'ill', null, new Date('2026-11-29T21:00:00Z'))], today);
      expect(signal).toMatchObject({ state: 'reported', complaint: 'ill' });
    });

    it(`nur die letzten ${COMPLAINT_CURRENT_DAYS} Tage, keine Angaben aus der Zukunft`, () => {
      expect(complaintSignal([entry('2026-11-24', 'pain')], today)).toMatchObject({ state: 'reported' });
      expect(complaintSignal([entry('2026-11-23', 'pain')], today)).toEqual({ state: 'unknown' });
      expect(complaintSignal([entry('2026-12-01', 'pain')], today)).toEqual({ state: 'unknown' });
    });
  });

  describe('Dokument', () => {
    it('liest nur feste Werte; eine Stelle nur bei Schmerzen', () => {
      expect(complaintFromDoc({ complaint: 'pain', painArea: 'back' })).toEqual({ complaint: 'pain', painArea: 'back', painLevel: null });
      expect(complaintFromDoc({ complaint: 'ill', painArea: 'back', painLevel: 5 })).toEqual({ complaint: 'ill', painArea: null, painLevel: null });
      expect(complaintFromDoc({ complaint: 'krank', painArea: 'Knie links' })).toEqual({ complaint: null, painArea: null, painLevel: null });
      expect(complaintFromDoc({})).toEqual({ complaint: null, painArea: null, painLevel: null });
      // Stärke: nur ganze Zahlen 0–10.
      for (const level of [0, 10]) expect(complaintFromDoc({ complaint: 'pain', painLevel: level }).painLevel).toBe(level);
      for (const level of [-1, 11, 5.5, '7', null]) expect(complaintFromDoc({ complaint: 'pain', painLevel: level }).painLevel).toBeNull();
    });

    it('schreibt nur Beantwortetes', () => {
      expect(docFromComplaint({ complaint: null, painArea: 'knee', painLevel: 7 })).toEqual({});
      expect(docFromComplaint({ complaint: 'none', painArea: 'knee', painLevel: 7 })).toEqual({ complaint: 'none' });
      expect(docFromComplaint({ complaint: 'ill', painArea: null, painLevel: 7 })).toEqual({ complaint: 'ill' });
      expect(docFromComplaint({ complaint: 'pain', painArea: null, painLevel: null })).toEqual({ complaint: 'pain' });
      expect(docFromComplaint({ complaint: 'pain', painArea: 'knee', painLevel: null })).toEqual({ complaint: 'pain', painArea: 'knee' });
      expect(docFromComplaint({ complaint: 'pain', painArea: null, painLevel: 0 })).toEqual({ complaint: 'pain', painLevel: 0 });
    });

    it('Befinden-Dokument: Beschwerden nur mit Antwort; zählt als Angabe', () => {
      const event = { id: 'e1', date: '2026-11-29' } as Parameters<typeof docFromWellness>[1];
      const empty = { fatigue: null, sleep: null, soreness: null, stress: null };
      expect(docFromWellness('p1', event, empty, 'player', null)).toEqual({ playerId: 'p1', eventId: 'e1', date: '2026-11-29', ...empty, by: 'player' });
      expect(docFromWellness('p1', event, { ...empty, complaint: 'ill', painArea: null }, 'parent', 'u1')).toMatchObject({ complaint: 'ill', by: 'parent', byUid: 'u1' });
      expect(hasAnyWellnessAnswer(empty)).toBe(false);
      expect(hasAnyWellnessAnswer({ ...empty, complaint: 'none' })).toBe(true);
      expect(wellnessFromDoc('e1', { date: '2026-11-29', complaint: 'pain', painArea: 'thigh' })).toMatchObject({ complaint: 'pain', painArea: 'thigh', fatigue: null });
    });

    it('Kurztexte für den Verlauf', () => {
      expect(complaintLabel({ complaint: 'pain', painArea: 'hipGroin' })).toBe('Schmerzen (Hüfte/Leiste)');
      expect(complaintLabel({ complaint: 'none' })).toBe('keine Beschwerden');
      expect(complaintLabel({})).toBeNull();
    });
  });

  describe('injuryContext (Vorverletzung als zeitlich begrenzter Kontext)', () => {
    const fit = { status: 'Fit', injuryUntil: '' };
    const injury = (from: string, to: string): Absence => ({ id: from, kind: 'injury', label: 'Verletzung', detail: '', from, to });

    it('Rückkehr innerhalb von 21 Tagen, danach kein Kontext mehr', () => {
      expect(injuryContext(fit, [injury('2026-11-01', '2026-11-20')], today)).toBe('Rückkehr nach Verletzung (bis 20.11.2026)');
      expect(injuryContext(fit, [injury('2026-10-01', '2026-11-08')], today)).toBeNull();
      expect(injuryContext({ status: 'Fit', injuryUntil: '2026-11-25' }, [], today)).toBe('Rückkehr nach Verletzung (bis 25.11.2026)');
    });

    it('laufende Verletzung', () => {
      expect(injuryContext({ status: 'Verletzt', injuryUntil: '' }, [], today)).toBe('Aktuell als verletzt eingetragen');
      expect(injuryContext(fit, [injury('2026-11-28', '')], today)).toBe('Aktuell als verletzt eingetragen');
    });

    it('Urlaub ist keine Vorverletzung', () => {
      expect(injuryContext(fit, [{ id: 'u', kind: 'absence', label: 'Urlaub', detail: '', from: '2026-11-20', to: '2026-11-25' }], today)).toBeNull();
    });
  });
});
