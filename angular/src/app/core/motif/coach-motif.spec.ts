import { EVENT_TYPES, type TeamEvent } from '../events/event';
import { COACH_MOTIFS, type CoachMotifKind, coachMotif } from './coach-motif';

describe('Bildpool: Auswahl des Motivs (SCRUM-486)', () => {
  it.each([
    ['Training', { eventType: 'Training' }, 'training'],
    ['Spiel', { eventType: 'Spiel' }, 'matchday'],
    ['Pause ohne Termin', { paused: true, eventType: null }, 'break'],
    ['Kader', { squad: true }, 'squad'],
    ['kein Termin', { eventType: null }, 'neutral'],
    ['nichts bekannt', {}, 'neutral'],
    ['Training in einer Pause', { eventType: 'Training', paused: true }, 'training'],
    ['Spiel in einer Pause', { eventType: 'Spiel', paused: true }, 'matchday'],
  ] as const)('%s', (_name, state, kind) => {
    expect(coachMotif(state).kind).toBe(kind);
  });

  it('jede Terminart der App hat einen Anlass', () => {
    for (const eventType of EVENT_TYPES) expect(coachMotif({ eventType }).kind).not.toBe('neutral');
  });

  it('Training und Kader zeigen das Platz-Motiv, Spieltag, Pause und neutral den neutralen Hintergrund', () => {
    expect(COACH_MOTIFS.training.image).not.toBeNull();
    expect(COACH_MOTIFS.squad.image).toBe(COACH_MOTIFS.training.image);
    for (const kind of ['matchday', 'break', 'neutral'] as const) expect(COACH_MOTIFS[kind].image).toBeNull();
  });

  it('bleibt bei jedem Aufruf gleich (kein Zufall, kein neues Objekt)', () => {
    const first = coachMotif({ eventType: 'Training' });
    for (let i = 0; i < 50; i++) expect(coachMotif({ eventType: 'Training' })).toBe(first);
  });

  it('hängt nur von der Terminart ab, nicht von Verein, Team, Gegner oder Ort', () => {
    const events: Pick<TeamEvent, 'type' | 'title' | 'opponent' | 'location'>[] = [
      { type: 'Training', title: 'Mannschaftstraining', opponent: '', location: 'Kunstrasen · Königstein' },
      { type: 'Training', title: 'Athletik U19', opponent: '', location: '' },
      { type: 'Training', title: 'Ein sehr langer Titel eines anderen Vereins mit vielen Wörtern', opponent: 'x', location: 'y' },
    ];
    const chosen = new Set(events.map((event) => coachMotif({ eventType: event.type })));
    expect([...chosen]).toEqual([COACH_MOTIFS.training]);
  });

  it('nutzt nur Dateien aus der eigenen App, keine fremden Adressen', () => {
    for (const kind of Object.keys(COACH_MOTIFS) as CoachMotifKind[]) {
      const image = COACH_MOTIFS[kind].image;
      if (!image) continue;
      const urls = [image.avif, image.webp, image.fallback].flatMap((set) => set.split(', ').map((entry) => entry.split(' ')[0]));
      for (const url of urls) expect(url).toMatch(/^assets\/coach\/[a-z0-9-]+\.(avif|webp)$/);
    }
  });
});
