import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { clickByText, q, renderProfile, settle, showView, text } from './testing/profile-fixture';

/** Selbsteinschätzung des Spielers im Trainerprofil (SCRUM-406). */
describe('Profil: Selbsteinschätzung des Spielers', () => {
  const seed = (id: string, change: Record<string, unknown> = {}) => (firebase: FakeFirebase) => {
    firebase.selfAssessments.docs.set(id, new Map([['learning', { playerId: id, framework: 'selbst-1', answer: 'often', byUid: 'u1', updatedAt: new Date('2026-12-01T12:00:00') }]]));
    firebase.players.players.set(id, { ...firebase.players.players.get(id), ...change });
  };
  type Fixture = Awaited<ReturnType<typeof renderProfile>>['fixture'];
  const card = (fixture: Fixture) => q(fixture, '[data-testid="self-assessment-card"]');
  const until = (fixture: Fixture, check: () => void) =>
    vi.waitFor(() => {
      fixture.detectChanges();
      check();
    });

  it('eigene Karte mit Satz, Antwort und Datum, getrennt von den Beobachtungen und ohne Stufe', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'selbsteinschaetzung', id: 'p1', setup: seed('p1') });
    await until(fixture, () => expect(text(card(fixture))).toContain('Lernverhalten'));
    expect(text(card(fixture))).toContain('„Ich probiere neue Tipps im Training aus.“ – oft');
    expect(text(card(fixture))).toContain('Antwort vom 01.12.2026');
    expect(text(card(fixture))).toContain('keine Trainerbeobachtung');
    expect(text(card(fixture))).not.toContain('Stufe');
    expect(card(fixture)!.querySelector('input')).toBeNull();
    expect(q(fixture, '[data-testid="behavior-observations"]')).toBeNull();
    await showView(fixture, 'beobachtungen');
    expect(q(fixture, '[data-testid="behavior-observations"]')).not.toBeNull();
    expect(card(fixture)).toBeNull();
    expect(text(q(fixture, '[data-testid="behavior-observations"]'))).not.toContain('– oft');
    expect(firebase.selfAssessments.calls).toEqual(['read:p1']);
  });

  it.each([
    ['ohne dokumentierte Einwilligung', {}, 'wenn die Einwilligung im Profil dokumentiert ist', 'blocked'],
    ['ohne Geburtsdatum', { consentStatus: 'granted', birthdate: '' }, 'fehlt das Geburtsdatum', 'missing'],
  ] as const)('%s: Antworten nicht angezeigt, aber löschbar', async (_name, change, reason, kind) => {
    const { fixture, firebase } = await renderProfile({ view: 'selbsteinschaetzung', id: 'p2', setup: seed('p2', change) });
    await until(fixture, () => expect(text(card(fixture))).toContain('noch 1 Antwort(en) aus der Selbsteinschätzung gespeichert'));
    expect(text(q(fixture, '[data-testid="self-assessment-card"] .status'))).toContain(reason);
    expect(q(fixture, '[data-testid="self-assessment-card"] tk-section-head')!.getAttribute('data-kind')).toBe(kind);
    expect(text(card(fixture))).not.toContain('Ich probiere');
    clickByText(fixture, '[data-testid="self-assessment-card"] button', 'Antworten löschen');
    await settle(fixture);
    expect(firebase.selfAssessments.docs.get('p2')!.size).toBe(1);
    clickByText(fixture, '[data-testid="self-assessment-card"] button', 'Antworten endgültig löschen');
    await vi.waitFor(() => expect(firebase.selfAssessments.docs.get('p2')!.size).toBe(0));
  });

  it('Widerruf: Aufgabe „prüfen und löschen“ nennt die Selbsteinschätzung und löscht sie nach Bestätigung', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'verwaltung', id: 'p2', consent: 'revoked', setup: seed('p2') });
    const task = '.task tk-self-assessment-removal';
    await until(fixture, () => expect(text(q(fixture, task))).toContain('noch 1 Antwort(en) aus der Selbsteinschätzung'));
    clickByText(fixture, `${task} button`, 'Antworten löschen');
    await settle(fixture);
    expect(firebase.selfAssessments.docs.get('p2')!.size).toBe(1);
    clickByText(fixture, `${task} button`, 'Antworten endgültig löschen');
    await vi.waitFor(() => expect(firebase.selfAssessments.docs.get('p2')!.size).toBe(0));
    await until(fixture, () => expect(text(q(fixture, task))).toBe(''));
  });

  it('nicht ladbar: Meldung und erneuter Versuch', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'selbsteinschaetzung', id: 'p1', setup: (fb) => { seed('p1')(fb); fb.selfAssessments.readError = Object.assign(new Error('nein'), { code: 'unavailable' }); } });
    await until(fixture, () => expect(text(card(fixture))).toContain('konnte nicht geladen werden'));
    firebase.selfAssessments.readError = null;
    clickByText(fixture, '[data-testid="self-assessment-card"] button', 'Erneut versuchen');
    await until(fixture, () => expect(text(card(fixture))).toContain('– oft'));
  });
});
