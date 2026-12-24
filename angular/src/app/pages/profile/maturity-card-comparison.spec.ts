import { mates, measurements, parents } from './testing/maturity-fixture';
import { q, renderProfile, text } from './testing/profile-fixture';

/** Reife-Karte: Einordnung im Vergleich zur Mannschaft (SCRUM-386) – Grenzfälle. */
describe('Profil: Reife-Kompass, Team-Vergleich', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-03T12:00:00') }));
  afterEach(() => vi.useRealTimers());

  it('zu wenige Vergleichswerte: nur die Prozentzahl und der Grund mit Anzahl (SCRUM-386)', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'reife',
      setup: (fb) => {
        measurements(fb);
        fb.maturity.docs.set('p1', parents);
        mates(fb, 4);
        mates(fb, 0);
        fb.players.players.set('r1', { name: 'Widerruf', positions: ['ST'], number: 30, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'revoked' });
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="maturity-too-few"]')).not.toBeNull();
    });
    expect(text(q(fixture, '[data-test="maturity-too-few"]'))).toContain('zu wenige Vergleichswerte: 4 von mindestens 8');
    expect(q(fixture, '.maturity-percent')).not.toBeNull();
    expect(q(fixture, '[data-test="maturity-standing"]')).toBeNull();
    expect(firebase.maturity.calls).not.toContain('readMaturity:r1'); // widerrufen
  });

  it('nicht ladbare Vergleichswerte werden genannt und lassen sich erneut laden (SCRUM-386)', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'reife',
      setup: (fb) => {
        measurements(fb);
        fb.maturity.docs.set('p1', parents);
        mates(fb, 9);
        fb.maturity.readError = new Error('offline');
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="maturity-comparison-failed"]')).not.toBeNull();
    });
    expect(text(q(fixture, '[data-test="maturity-too-few"]'))).toContain('0 von mindestens 8');
    firebase.maturity.readError = null;
    q<HTMLButtonElement>(fixture, '[data-test="maturity-comparison-failed"] button')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-test="maturity-standing"]'))).toBe('im Vergleich zur Mannschaft ähnlich');
    });
    expect(q(fixture, '[data-test="maturity-comparison-failed"]')).toBeNull();
  });

  it('widerruft ein Mitspieler, zählt er sofort nicht mehr mit (SCRUM-386)', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'reife',
      setup: (fb) => {
        measurements(fb);
        fb.maturity.docs.set('p1', parents);
        mates(fb, 9);
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-test="maturity-comparison"]'))).toContain('9 anderen Spielern');
    });
    firebase.players.players.set('x0', { ...firebase.players.players.get('x0')!, consentStatus: 'revoked' });
    firebase.players.emitPlayers();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-test="maturity-comparison"]'))).toContain('8 anderen Spielern');
    });
  });
});
