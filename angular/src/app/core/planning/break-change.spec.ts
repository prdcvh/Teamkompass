import { type TeamEvent } from '../events/event';
import type { RawDoc } from '../firebase/types';
import { type BreakImpact, breakChangeText, breakScope, breakSummary, needsConfirmation, planCreates, planRemovals, removalPeriodText, removalRanges } from './break-change';
import {
  type BreakDraft,
  type PlanningBreak,
  breakFromDoc,
  breakFromDraft,
  breaksFromDoc,
  docFromBreak,
  draftFromBreak,
  emptyBreakDraft,
  isInBreak,
  rangeWithout,
  validateBreakDraft,
} from './breaks';
import { type TrainingSeries, emptySeriesDraft, seriesFromDraft } from './planning';
import { eventFromSeries, planSeries, planSeriesChange, planText, seriesDates, seriesEventId } from './series-events';

/** Feste Uhr: Mittwoch, 14.10.2026. */
const TODAY = '2026-10-14';

// Dienstags-Serie bis 17.11.: 06.10. und 13.10. liegen vor heute; 20.10., 27.10., 03.11., 10.11., 17.11. sind künftig.
const series: TrainingSeries = seriesFromDraft(
  { ...emptySeriesDraft('2026-10-06', null), weekday: 2, startTime: '17:30', startDate: '2026-10-06', endDate: '2026-11-17' },
  'sabc',
);
const noSkips = new Map<string, Set<string>>();
const events = (): TeamEvent[] => seriesDates(series, series.startDate).map((date) => eventFromSeries(series, date));
const id = (date: string) => seriesEventId('sabc', date);
const pause = (startDate: string, endDate: string, name = 'Herbstferien', key = 'b1'): PlanningBreak => ({ id: key, name, startDate, endDate });
const none = new Set<string>();

describe('Pausen: Prüfungen', () => {
  const draft: BreakDraft = { ...emptyBreakDraft('2026-10-26'), name: 'Herbstferien', endDate: '2026-11-08' };

  it('nimmt eine gültige Pause an', () => {
    expect(validateBreakDraft(draft)).toEqual({});
    expect(validateBreakDraft({ ...draft, endDate: '2026-10-26' })).toEqual({});
  });

  it('verlangt einen Namen und die beiden Daten', () => {
    expect(validateBreakDraft({ ...draft, name: '   ' }).name).toContain('Namen');
    expect(validateBreakDraft({ ...draft, name: 'x'.repeat(200) }).name).toContain('höchstens');
    expect(validateBreakDraft({ ...draft, startDate: '' }).startDate).toContain('Von');
    expect(validateBreakDraft({ ...draft, endDate: '' }).endDate).toContain('Bis');
    expect(validateBreakDraft({ ...draft, endDate: '2026-02-30' }).endDate).toContain('ungültig');
  });

  it('lässt Bis nicht vor Von liegen', () => {
    expect(validateBreakDraft({ ...draft, endDate: '2026-10-25' }).endDate).toBe('Das Bis-Datum darf nicht vor dem Von-Datum liegen.');
  });

  it('wandelt Entwurf, Dokument und Pause ineinander um und liest nur Brauchbares', () => {
    const entry = breakFromDraft({ ...draft, name: '  Herbstferien ' }, 'b1');
    expect(entry).toEqual({ id: 'b1', name: 'Herbstferien', startDate: '2026-10-26', endDate: '2026-11-08' });
    expect(draftFromBreak(entry)).toEqual({ id: 'b1', name: 'Herbstferien', startDate: '2026-10-26', endDate: '2026-11-08' });
    expect(breakFromDoc('b1', docFromBreak(entry))).toEqual(entry);
    const doc = {
      breaks: {
        b2: { name: 'Winterpause', startDate: '2026-12-20', endDate: '2027-01-10' },
        b1: docFromBreak(entry),
        bad1: { name: 'x', startDate: '2026-11-08', endDate: '2026-10-26' },
        bad2: { name: 'x', startDate: 'morgen', endDate: '2026-10-26' },
        bad3: 'kaputt',
        b3: { startDate: '2026-12-01', endDate: '2026-12-02' },
      },
    };
    expect(breaksFromDoc(doc).map((item) => item.id)).toEqual(['b1', 'b3', 'b2']);
    expect(breaksFromDoc(doc)[1].name).toBe('Pause');
    expect(breaksFromDoc(null)).toEqual([]);
    expect(breaksFromDoc({ breaks: [1] })).toEqual([]);
  });

  it('erkennt Tage in einer Pause (beide Grenzen gehören dazu, Überlappung erlaubt)', () => {
    const breaks = [pause('2026-10-26', '2026-11-08'), pause('2026-11-05', '2026-11-12', 'Kurz', 'b2')];
    expect(['2026-10-25', '2026-10-26', '2026-11-08', '2026-11-12', '2026-11-13'].map((date) => isInBreak(date, breaks))).toEqual([false, true, true, true, false]);
    expect(isInBreak('2026-10-26', [])).toBe(false);
  });
});

describe('Pausen: offenes Löschen im Dokument (SCRUM-474)', () => {
  it('schreibt die Vormerkung immer mit und liest nur Brauchbares', () => {
    expect(docFromBreak(pause('2026-12-20', '2027-01-10'))).toMatchObject({ cleanup: [] });
    const open = { ...pause('2026-12-20', '2027-01-10'), cleanup: [{ from: '2026-12-20', to: '2027-01-10' }] };
    expect(breakFromDoc('b1', docFromBreak(open))).toEqual(open);
    expect(breakFromDoc('b1', { ...docFromBreak(open), cleanup: [null, 'x', { from: 'a', to: 'b' }, { from: '2027-01-10', to: '2026-12-20' }] })?.cleanup).toBeUndefined();
  });

  it('zieht einen Zeitraum von einem anderen ab', () => {
    const range = { from: '2026-12-20', to: '2027-01-10' };
    expect(rangeWithout(range, { from: '2026-12-24', to: '2026-12-31' })).toEqual([{ from: '2026-12-20', to: '2026-12-23' }, { from: '2027-01-01', to: '2027-01-10' }]);
    expect(rangeWithout(range, range)).toEqual([]);
    expect(rangeWithout(range, { from: '2027-01-11', to: '2027-02-01' })).toEqual([range]);
  });
});

describe('Pausen: Serien lassen Pausen aus (feste Uhr 14.10.2026)', () => {
  it('legt an Pausentagen nichts an und nennt es in der Vorschau', () => {
    const plan = planSeries(series, TODAY, new Set(), noSkips, [pause('2026-10-26', '2026-11-08')]);
    expect(plan.create).toEqual(['2026-10-20', '2026-11-10', '2026-11-17']);
    expect(plan.paused).toBe(2);
    expect(planText(plan)).toBe('3 Trainings werden angelegt. (2 Termine liegen vor heute und werden nicht angelegt; 2 Termine fallen in eine Pause und werden nicht angelegt.)');
  });

  it('hält Pausentage auch bei überlappenden Pausen frei', () => {
    const plan = planSeries(series, TODAY, new Set(), noSkips, [pause('2026-10-26', '2026-10-28'), pause('2026-10-27', '2026-11-04', 'Zweite', 'b2')]);
    expect(plan.create).toEqual(['2026-10-20', '2026-11-10', '2026-11-17']);
  });

  it('vergangene Tage in einer Pause zählen nicht als Pause-Termin', () => {
    const plan = planSeries(series, TODAY, new Set(), noSkips, [pause('2026-10-01', '2026-10-14')]);
    expect(plan.paused).toBe(0);
    expect(plan.past).toBe(2);
  });

  it('entfernt beim Speichern der Serie vorhandene unbewertete Termine in der Pause', () => {
    const plan = planSeriesChange('sabc', series, TODAY, events(), none, noSkips, [pause('2026-10-26', '2026-11-08')]);
    expect(plan.remove).toEqual([id('2026-10-27'), id('2026-11-03')]);
    expect(plan.create).toEqual([]);
  });
});

describe('Pausen: welche Trainings gelöscht werden (SCRUM-474)', () => {
  const winter = pause('2026-12-20', '2027-01-10', 'Winterpause');
  const doc = (docId: string, date: string, type = 'Training'): RawDoc => ({ id: docId, data: { date, type } });

  it('neue Pause: der ganze Zeitraum; Verlängern: nur die neuen Tage; nur umbenennen oder kürzen: nichts', () => {
    expect(removalRanges(null, winter)).toEqual([{ from: '2026-12-20', to: '2027-01-10' }]);
    expect(removalRanges(winter, { ...winter, endDate: '2027-01-17' })).toEqual([{ from: '2027-01-11', to: '2027-01-17' }]);
    expect(removalRanges(winter, { ...winter, startDate: '2026-12-15', endDate: '2027-01-17' })).toEqual([{ from: '2026-12-15', to: '2026-12-19' }, { from: '2027-01-11', to: '2027-01-17' }]);
    expect(removalRanges(winter, { ...winter, name: 'Weihnachten' })).toEqual([]);
    expect(removalRanges(winter, { ...winter, endDate: '2027-01-03' })).toEqual([]);
  });

  it('holt ein abgebrochenes Löschen nach, aber nur, soweit es noch in der Pause liegt', () => {
    const open = { ...winter, cleanup: [{ from: '2026-12-20', to: '2027-01-10' }] };
    expect(removalRanges(open, winter)).toEqual([{ from: '2026-12-20', to: '2027-01-10' }]);
    expect(removalRanges(open, { ...winter, startDate: '2027-01-01' })).toEqual([{ from: '2027-01-01', to: '2027-01-10' }]);
    expect(removalRanges(open, { ...winter, startDate: '2027-02-01', endDate: '2027-02-03' })).toEqual([{ from: '2027-02-01', to: '2027-02-03' }]);
  });

  it('nimmt Serien- und Einzeltrainings, aber keine Spiele, sortiert und ohne Doppelte', () => {
    const docs = [doc('e1', '2027-01-05'), doc('spiel', '2026-12-22', 'Spiel'), doc(id('2026-12-22'), '2026-12-22'), doc('alt', '2026-12-21'), { id: 'ohne', data: { date: '2026-12-30' } }, doc('e1', '2027-01-05')];
    expect(planRemovals(docs, [winter]).map((entry) => entry.id)).toEqual(['alt', id('2026-12-22'), 'ohne', 'e1']);
  });

  it('merkt sich Serien-Trainings, die von außerhalb in die Pause verlegt wurden', () => {
    const docs = [doc(id('2026-12-22'), '2026-12-22'), doc(id('2026-12-15'), '2026-12-21')];
    expect(planRemovals(docs, [winter]).map((entry) => [entry.id, entry.rememberSkipped])).toEqual([[id('2026-12-15'), true], [id('2026-12-22'), false]]);
  });
});

describe('Pausen: welche Trainings wieder entstehen (feste Uhr 14.10.2026)', () => {
  const creates = (before: PlanningBreak, after: PlanningBreak | null, list: readonly TeamEvent[], skipped = noSkips, others: readonly PlanningBreak[] = []) =>
    planCreates([series], TODAY, list, skipped, [...others, ...(after ? [after] : [])], breakScope(before, after)).flatMap((entry) => entry.dates);
  const without = (...dates: string[]) => events().filter((event) => !dates.map(id).includes(event.id));

  it('gekürzte Pause lässt die Termine wieder entstehen', () => {
    expect(creates(pause('2026-10-26', '2026-11-11'), pause('2026-10-26', '2026-10-30'), without('2026-10-27', '2026-11-03', '2026-11-10'))).toEqual(['2026-11-03', '2026-11-10']);
  });

  it('gelöschte Pause lässt die Termine wieder entstehen, außer von Hand gelöschte und vergangene', () => {
    expect(creates(pause('2026-10-01', '2026-11-08'), null, without('2026-10-06', '2026-10-20', '2026-10-27', '2026-11-03'), new Map([['sabc', new Set(['2026-11-03'])]]))).toEqual(['2026-10-20', '2026-10-27']);
  });

  it('eine andere, überlappende Pause hält die Tage weiter frei', () => {
    expect(creates(pause('2026-10-26', '2026-11-08'), null, without('2026-10-27', '2026-11-03'), noSkips, [pause('2026-10-26', '2026-11-04', 'Andere', 'b2')])).toEqual([]);
  });
});

describe('Pausen: Vorschau und Rückfrage (SCRUM-474)', () => {
  const impact = (ids: readonly string[], rated: readonly string[] = [], dates: readonly string[] = []): BreakImpact => ({
    key: 'k',
    removals: ids.map((entry) => ({ id: entry, date: '2026-12-22', rememberSkipped: false })),
    rated: new Set(rated),
    create: dates.length > 0 ? [{ series, dates }] : [],
  });

  it('nennt die Zahl der Trainings und wie viele davon bewertet sind', () => {
    expect(breakChangeText('X', impact(['a', 'b', 'c'], ['a', 'b']))).toBe('X: 3 Trainings werden gelöscht (2 davon mit Bewertungen, Anwesenheit oder Notizen).');
    expect(breakChangeText('X', impact(['a'], ['a']))).toBe('X: 1 Training wird gelöscht (mit Bewertungen, Anwesenheit oder Notizen).');
    expect(breakChangeText('X', impact(['a', 'b']))).toBe('X: 2 Trainings werden gelöscht (nichts davon ist bewertet).');
    expect(breakChangeText('X', impact(['a'], [], ['2026-11-03']))).toBe('X: 1 Training wird gelöscht (nichts davon ist bewertet); 1 Training entsteht wieder.');
    expect(breakChangeText('X', impact([]))).toBe('X: Es sind keine Trainings betroffen.');
    expect(breakSummary(0, [])).toBe('Es mussten keine Trainings geändert werden.');
  });

  it('nennt den Zeitraum auch über den Jahreswechsel', () => {
    const { removals } = impact(['a', 'b']);
    expect(removalPeriodText({ removals: [removals[0], { ...removals[1], date: '2027-01-05' }] })).toBe('22.12.2026 bis 05.01.2027');
    expect(removalPeriodText({ removals: [removals[0]] })).toBe('22.12.2026');
  });

  it('fragt bei bewerteten Trainings nach und immer, wenn etwas Neues dazugekommen ist', () => {
    expect(needsConfirmation(impact([]), null, false)).toBe(false);
    expect(needsConfirmation(impact(['a']), null, false)).toBe(true); // noch nichts angezeigt
    expect(needsConfirmation(impact(['a']), impact(['a']), false)).toBe(false);
    expect(needsConfirmation(impact(['a'], ['a']), impact(['a'], ['a']), false)).toBe(true);
    expect(needsConfirmation(impact(['a'], ['a']), impact(['a'], ['a']), true)).toBe(false);
    expect(needsConfirmation(impact(['a'], ['a']), impact(['a']), true)).toBe(true); // inzwischen bewertet
    expect(needsConfirmation(impact(['a', 'b']), impact(['a']), true)).toBe(true); // inzwischen dazugekommen
    expect(needsConfirmation(impact(['a']), impact(['a', 'b'], ['b']), true)).toBe(false); // weniger ist in Ordnung
  });
});
