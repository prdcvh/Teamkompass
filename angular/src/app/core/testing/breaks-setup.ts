import { TestBed } from '@angular/core/testing';
import { SessionService } from '../auth/session.service';
import { EventsService } from '../events/events.service';
import { type BreakDraft, emptyBreakDraft } from '../planning/breaks';
import { BreaksService } from '../planning/breaks.service';
import { type SeriesDraft, emptySeriesDraft } from '../planning/planning';
import { PlanningService } from '../planning/planning.service';
import { parseSeriesEventId, seriesEventId } from '../planning/series-events';
import { FakeFirebase, provideFakeFirebase } from './fake-firebase';

/** Gemeinsamer Aufbau der Pausen-Tests (SCRUM-148, SCRUM-474). Feste Uhr: Mittwoch, 14.10.2026. */
const NOW = new Date('2026-10-14T12:00:00Z');

// Dienstage vom 06.10. bis 29.12.2026: künftig sind 20.10., 27.10., 03.11., 10.11., 17.11., 24.11., 01.12., 08.12., 15.12., 22.12., 29.12.
export const base: SeriesDraft = { ...emptySeriesDraft('2026-10-20', null), weekday: 2, startTime: '17:30', title: 'Training', startDate: '2026-10-06', endDate: '2026-12-29' };
export const herbst: BreakDraft = { ...emptyBreakDraft('2026-10-26'), name: 'Herbstferien', endDate: '2026-11-08' };
export const finished = (planning: PlanningService) => vi.waitFor(() => expect(['done', 'error']).toContain(planning.run().state));
export const idle = (planning: PlanningService) => planning.run.set({ state: 'idle', text: '' });

/** Angemeldeter Trainer mit geladener Planung und der Dienstags-Serie {@link base}. */
export async function setupBreaks() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  const firebase = new FakeFirebase();
  TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
  TestBed.inject(SessionService).role.set('trainer');
  const planning = TestBed.inject(PlanningService);
  const svc = TestBed.inject(BreaksService);
  planning.start();
  await vi.waitFor(() => expect(planning.load()).toBe('ready'));
  const events = TestBed.inject(EventsService);
  await events.whenLoaded();
  planning.saveSeries(base);
  await finished(planning);
  idle(planning);
  const futureDates = (seriesId: string) =>
    [...firebase.events.events.keys()]
      .map((id) => parseSeriesEventId(id))
      .filter((parsed) => parsed !== null && parsed.seriesId === seriesId && parsed.date >= '2026-10-14')
      .map((parsed) => parsed?.date);
  const has = (seriesId: string, date: string) => firebase.events.events.has(seriesEventId(seriesId, date));
  return { firebase, planning, svc, events, saved: planning.series()[0], futureDates, has };
}

/** Prüfen und speichern wie der Dialog, nachdem der Trainer zugestimmt hat. */
export async function saveBreak(svc: BreaksService, draft: BreakDraft) {
  const impact = await svc.checkBreak(draft);
  if (!impact) throw new Error('Prüfung fehlgeschlagen');
  return svc.saveBreak(draft, impact);
}
