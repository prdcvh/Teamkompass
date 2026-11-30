import { eventFromDoc } from '../events/event';
import { type EventRating, averageGrade, gradedEvents, skillAverages } from '../profile/profile';
import { autoAbsenceRating } from '../records/availability';
import { rsvpAbsenceRating } from '../rsvp/rsvp';
import { scoutEntryFor, scoutViewFromDocs } from '../scout/scout-profile';
import { applyChange, calculatedGrade, docFromRating, isLegacyGrade, ratingFromDoc, ratingScaleOf } from './rating';

/**
 * SCRUM-259: Eine historische Gesamtnote (ältere Dokumente nur mit `grade`) bleibt lesbar und zählt weiter in
 * Notendurchschnitte – sie wird aber nie als vier Teilnoten ausgegeben und fließt in keine Kompetenz-/Domänenauswertung.
 */
describe('Altdaten: historische Gesamtnote ohne Einzelkriterien (SCRUM-259)', () => {
  const full = { attendance: 'present', effort: 1, technique: 2, tactics: 3, comprehension: 4 };
  /** Stichtag nach allen Testterminen (SCRUM-261: nur vergangene Termine zählen). */
  const TODAY = '2026-10-01';
  const event = (id: string, date: string) => eventFromDoc(id, { type: 'Training', title: id, date });
  const items = (docs: Record<string, Record<string, unknown>>): EventRating[] =>
    Object.entries(docs).map(([id, doc], index) => ({ event: event(id, `2026-09-0${index + 1}`), rating: ratingFromDoc(doc) }));

  describe('alter Datensatz (nur grade)', () => {
    const legacy = ratingFromDoc({ attendance: 'present', grade: 2 });

    it('zeigt eine historische Gesamtnote, aber keine vier Teilnoten', () => {
      expect([legacy.effort, legacy.technique, legacy.tactics, legacy.comprehension]).toEqual([null, null, null, null]);
      expect(legacy.legacyGrade).toBe(2);
      expect(calculatedGrade(legacy)).toBe(2);
      expect(isLegacyGrade(legacy)).toBe(true);
    });

    it('fließt in den Notendurchschnitt ein, aber in kein Kompetenzprofil', () => {
      const graded = gradedEvents(items({ a: { attendance: 'present', grade: 2 } }), TODAY);
      expect(averageGrade(graded)).toBe(2);
      expect(skillAverages(graded).map((skill) => skill.value)).toEqual([null, null, null, null]);
    });

    it('Speichern überschreibt das Dokument nicht mit erfundenen Teilnoten; die Gesamtnote bleibt erhalten', () => {
      expect(docFromRating(legacy)).toMatchObject({ grade: 2, effort: '', technique: '', tactics: '', comprehension: '' });
      const edited = applyChange(legacy, 'minutes', '30', 80).rating;
      expect(docFromRating(edited)).toMatchObject({ grade: 2, effort: '', minutes: 30 });
    });

    it('ist immer eine Schulnote, auch wenn das Team mit Stufen bewertet', () => {
      expect(ratingScaleOf(legacy, 'levels')).toBe('grades');
    });

    it('„Fehlt“ löscht auch die historische Gesamtnote (wie bisher die aufgefüllten Teilnoten)', () => {
      const absent = applyChange(legacy, 'attendance', 'absent', 80).rating;
      expect(absent.legacyGrade).toBeUndefined();
      expect(calculatedGrade(applyChange(absent, 'attendance', 'present', 80).rating)).toBeNull();
      expect(calculatedGrade(ratingFromDoc({ attendance: 'absent', grade: 2 }))).toBeNull();
    });

    it('gilt für die Automatiken als erfasste Bewertung und wird nicht durch „Fehlt“ ersetzt', () => {
      expect(autoAbsenceRating(legacy, 'Urlaub')).toBeNull();
      const openLegacy = ratingFromDoc({ grade: 2 });
      expect(autoAbsenceRating(openLegacy, 'Urlaub')).toBeNull();
      expect(rsvpAbsenceRating(openLegacy, { status: 'no', reason: 'Urlaub', by: 'player' })).toBeNull();
    });

    it('Scout-Sicht: getrennt als historische Gesamtnote, keine Teilnoten – und wieder lesbar', () => {
      const entry = scoutEntryFor(event('a', '2026-09-01'), legacy)!;
      expect(entry).toMatchObject({ effort: null, technique: null, tactics: null, comprehension: null, legacyGrade: 2 });
      const view = scoutViewFromDocs([{ id: 'p1', data: { playerId: 'p1', name: 'A', entries: [entry] } }]);
      const rating = view.items.get('p1')![0].rating!;
      expect(rating.effort).toBeNull();
      expect(calculatedGrade(rating)).toBe(2);
      // Vollständig bewertete Einträge bekommen kein neues Feld (die veröffentlichte Scout-Sicht bleibt unverändert).
      expect(scoutEntryFor(event('b', '2026-09-02'), ratingFromDoc(full))).not.toHaveProperty('legacyGrade');
    });
  });

  describe('vollständiger Datensatz (vier Teilnoten)', () => {
    it('berechnet denselben gewichteten Durchschnitt wie vor der Änderung, ein altes grade-Feld zählt nicht', () => {
      const rating = ratingFromDoc({ ...full, grade: 5 });
      expect(rating.legacyGrade).toBeUndefined();
      expect(calculatedGrade(rating)).toBe(2.3);
      expect(isLegacyGrade(rating)).toBe(false);
      expect(docFromRating(rating)).toMatchObject({ grade: 2.3, effort: 1, technique: 2, tactics: 3, comprehension: 4 });
    });
  });

  describe('gemischte Daten', () => {
    it('Teilnoten neben einer alten Gesamtnote: nur die tatsächlich erhobenen zählen, fehlende bleiben fehlend', () => {
      const rating = ratingFromDoc({ attendance: 'present', grade: 2, effort: 4 });
      expect([rating.effort, rating.technique, rating.tactics, rating.comprehension]).toEqual([4, null, null, null]);
      expect(calculatedGrade(rating)).toBe(2);
      expect(isLegacyGrade(rating)).toBe(true);
    });

    it('alte und neue Dokumente verzerren die Domänenwerte nicht', () => {
      const graded = gradedEvents(
        items({
          a: full,
          b: { attendance: 'present', grade: 6 },
          c: { attendance: 'present', grade: 1, effort: 3 },
        }),
        TODAY,
      );
      // Früher: Einsatz (1 + 6 + 3) / 3 = 3,3, Fehlerquote (2 + 6 + 1) / 3 = 3 … – jetzt nur echte Teilnoten.
      expect(skillAverages(graded).map((skill) => skill.value)).toEqual([2, 2, 3, 4]);
      // Die Gesamtnoten zählen alle drei: 2,3 + 6 + 1.
      expect(averageGrade(graded)).toBe(3.1);
    });

    it('sind alle vier Teilnoten nachgetragen, gilt wieder der gewichtete Durchschnitt', () => {
      let rating = ratingFromDoc({ attendance: 'present', grade: 5 });
      for (const [field, value] of [['effort', '1'], ['technique', '2'], ['tactics', '3'], ['comprehension', '4']] as const) {
        rating = applyChange(rating, field, value, 80).rating;
      }
      expect(calculatedGrade(rating)).toBe(2.3);
      expect(isLegacyGrade(rating)).toBe(false);
      expect(ratingFromDoc(docFromRating(rating)).legacyGrade).toBeUndefined();
    });
  });
});
