import { SelfAssessmentsService } from '../../core/self-assessment/self-assessments.service';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { clickByText, q, renderProfile, settle, text } from './testing/profile-fixture';

/** Die Lösch-Aufgabe nach einem Widerruf zählt die Selbsteinschätzung mit und nennt nur, was es gibt (SCRUM-586). */
describe('Profil: Selbsteinschätzung in der Aufgabe „prüfen und löschen“', () => {
  const nothing = 'Keine Gesundheitsdaten mehr gespeichert';
  const task = (fixture: Parameters<typeof q>[0]) => text(q(fixture, '.task'));
  const removal = '.task tk-self-assessment-removal';
  const answers = () => new Map([['learning', { playerId: 'p2', framework: 'selbst-1', answer: 'often', byUid: 'u1' }]]);
  const render = (setup: (fb: FakeFirebase) => void) => renderProfile({ view: 'verwaltung', id: 'p2', consent: 'revoked', withData: false, setup });
  const until = (fixture: Awaited<ReturnType<typeof render>>['fixture'], assertion: () => void) =>
    vi.waitFor(() => {
      fixture.detectChanges();
      assertion();
    });

  it('keine Fertig-Meldung, solange Antworten gespeichert sind; gelöscht wird erst nach Rückfrage', async () => {
    const { fixture, firebase } = await render((fb) => fb.selfAssessments.docs.set('p2', answers()));
    await until(fixture, () => expect(text(q(fixture, removal))).toContain('noch 1 Antwort(en)'));
    expect(task(fixture)).not.toContain(nothing);
    clickByText(fixture, `${removal} button`, 'Antworten löschen');
    await settle(fixture);
    expect(firebase.selfAssessments.docs.get('p2')!.size).toBe(1);
    clickByText(fixture, `${removal} button`, 'Antworten endgültig löschen');
    await until(fixture, () => expect(task(fixture)).toContain(nothing));
    expect(firebase.selfAssessments.docs.get('p2')!.size).toBe(0);
  });

  it('nicht ladbar ist keine Entwarnung; nach erneutem Versuch lässt sich löschen', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { fixture, firebase } = await render((fb) => {
      fb.selfAssessments.docs.set('p2', answers());
      fb.selfAssessments.readError = Object.assign(new Error('nein'), { code: 'unavailable' });
    });
    await until(fixture, () => expect(task(fixture)).toContain('Nicht geprüft: Antworten der Selbsteinschätzung.'));
    expect(task(fixture)).not.toContain(nothing);
    firebase.selfAssessments.readError = null;
    clickByText(fixture, `${removal} button`, 'Erneut versuchen');
    await until(fixture, () => expect(text(q(fixture, removal))).toContain('noch 1 Antwort(en)'));
  });

  it('ein früher geladener Stand wird für die Aufgabe neu gelesen', async () => {
    const { fixture, firebase, inject } = await render(() => undefined).then((result) => ({ ...result, inject: result.fixture.debugElement.injector }));
    await until(fixture, () => expect(task(fixture)).toContain(nothing));
    const service = inject.get(SelfAssessmentsService);
    firebase.selfAssessments.docs.set('p2', answers());
    await service.load('p2');
    expect(service.storedCount()).toBe(0);
    await service.load('p2', true);
    expect(service.storedCount()).toBe(1);
  });

  it.each([
    ['nur Feldtests', false, '1 Feldtest-Ergebnis(se)', 'Messwert(e)'],
    ['nur Messwerte', true, '1 Messwert(e)', 'Feldtest-Ergebnis(se)'],
  ])('%s: nennt nur, wovon es Einträge gibt', async (_name, measurement, named, absent) => {
    const doc = measurement ? { playerId: 'p2', date: '2026-09-01', height: 150 } : { playerId: 'p2', date: '2026-09-01', kind: 'fieldTest', protocolId: 'sprint10' };
    const { fixture } = await render((fb) => fb.records.playerRecords.set('p2/measurements', new Map([['m1', doc]])));
    await until(fixture, () => expect(task(fixture)).toContain(named));
    expect(task(fixture)).not.toContain(absent);
    clickByText(fixture, '.task li button', 'Alle löschen');
    await settle(fixture);
    const dialog = text(q(fixture, 'tk-consent-panel > tk-dialog'));
    expect(dialog).toContain(`Alle ${named} von`);
    expect(dialog).not.toContain(absent);
  });
});
