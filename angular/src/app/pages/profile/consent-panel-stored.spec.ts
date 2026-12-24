import { q, renderProfile, text } from './testing/profile-fixture';

/** „Nichts mehr gespeichert“ erst nach bestätigter Antwort; Ladefehler sind keine Entwarnung (SCRUM-509). */
describe('Profil: Aufgabe „prüfen und löschen“ nach Widerruf', () => {
  const nothing = 'Keine Gesundheitsdaten mehr gespeichert';
  const task = (fixture: Parameters<typeof q>[0]) => text(q(fixture, '.task'));

  it('widerrufen: leer nur aus dem Zwischenspeicher meldet nicht „nichts gespeichert“, erst die Antwort vom Server (SCRUM-509)', async () => {
    let answer = (): void => undefined;
    const { fixture } = await renderProfile({ view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      withData: false,
      setup: (fb) =>
        vi.spyOn(fb.records, 'watchAnyRecord').mockImplementation(async (_id, name, onData) => {
          onData([], { fromCache: name === 'measurements', hasPendingWrites: false });
          if (name === 'measurements') answer = () => onData([], { fromCache: false, hasPendingWrites: false });
          return () => undefined;
        }),
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(task(fixture)).toContain('Nicht geprüft: Messwerte. Es können noch Daten gespeichert sein.');
    });
    expect(task(fixture)).not.toContain(nothing);
    answer();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(task(fixture)).toContain(nothing);
    });
    expect(task(fixture)).not.toContain('Nicht geprüft');
  });

  it('widerrufen: Reife-Angaben leer nur aus dem Zwischenspeicher sind nicht geprüft (SCRUM-509)', async () => {
    let answer = (): void => undefined;
    const { fixture } = await renderProfile({ view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      withData: false,
      setup: (fb) =>
        vi.spyOn(fb.maturity, 'watchMaturity').mockImplementation(async (_id, onData) => {
          onData(null, { fromCache: true, hasPendingWrites: false });
          answer = () => onData(null, { fromCache: false, hasPendingWrites: false });
          return () => undefined;
        }),
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(task(fixture)).toContain('Nicht geprüft: Angaben für den Reife-Kompass.');
    });
    expect(task(fixture)).not.toContain(nothing);
    answer();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(task(fixture)).toContain(nothing);
    });
  });

  it.each(['absences', 'measurements'])('widerrufen: lassen sich %s nicht laden, bleibt die Aufgabe nicht bei „Daten werden geladen“ (SCRUM-509)', async (broken) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { fixture } = await renderProfile({ view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      withData: false,
      setup: (fb) => {
        const original = fb.records.watchPlayerRecords.bind(fb.records);
        vi.spyOn(fb.records, 'watchPlayerRecords').mockImplementation((id, name, onData, onError, options) =>
          name === broken ? Promise.reject(new Error('permission-denied')) : original(id, name, onData, onError, options),
        );
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(task(fixture)).toContain('Abwesenheiten und Messwerte konnten nicht geladen werden.');
    });
    expect(task(fixture)).not.toContain('Daten werden geladen');
    expect(task(fixture)).not.toContain(nothing);
  });
});
