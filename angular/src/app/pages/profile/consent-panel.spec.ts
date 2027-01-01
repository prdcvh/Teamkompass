import { TestBed } from '@angular/core/testing';
import { FileOutput } from '../../core/export/file-output';
import { clickByText, q, qa, renderProfile, settle, showView, text } from './testing/profile-fixture';

const FOREIGN = 'Xy7Fremd0000Verein01';

describe('Profil: Einwilligung (SCRUM-245)', () => {
  it('zeigt Stand, Text zum Lesen und Drucken', async () => {
    const { fixture } = await renderProfile({ view: 'verwaltung', id: 'p1' });
    const panel = q(fixture, '#einwilligung');
    expect(panel).not.toBeNull();
    expect(text(panel)).toContain('dokumentiert am 01.09.2026');
    expect(text(q(fixture, '.consent details'))).toContain('Einwilligung in die Verarbeitung von Gesundheitsdaten');
    const print = vi.spyOn(TestBed.inject(FileOutput), 'print').mockImplementation(() => undefined);
    clickByText(fixture, '.consent button', 'Einwilligung drucken');
    expect(print).toHaveBeenCalledOnce();
    expect(print.mock.calls[0][0]).toContain('Jonas Keller');
    // Schon dokumentiert: kein Knopf zum Dokumentieren.
    expect(qa(fixture, '.consent button').map(text)).not.toContain('Einwilligung liegt vor – als dokumentiert eintragen');
  });

  it('als dokumentiert eintragen: erst nach Rückfrage, mit Datum und Konto', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'verwaltung', id: 'p2' });
    clickByText(fixture, '.consent button', 'Einwilligung liegt vor – als dokumentiert eintragen');
    await settle(fixture);
    expect(firebase.players.players.get('p2')?.['consentStatus']).toBe('pending');
    expect(qa(fixture, 'tk-dialog button').find((button) => text(button) === 'Ja, liegt vor')?.getAttribute('data-variant')).toBe('primary'); // SCRUM-466
    clickByText(fixture, 'tk-dialog button', 'Ja, liegt vor');
    await vi.waitFor(() => expect(firebase.players.players.get('p2')?.['consentStatus']).toBe('granted'));
    expect(firebase.players.players.get('p2')).toMatchObject({ consentByUid: 'uid-trainer', consentBy: 'trainer@example.test' });
    await settle(fixture);
    expect(text(q(fixture, '#einwilligung'))).toContain('von trainer@example.test');
  });

  it('widerrufen: Aufgabe „prüfen und löschen“, gelöscht wird erst nach Bestätigung', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      setup: (fb) => {
        fb.players.players.set('p2', { ...fb.players.players.get('p2'), status: 'Angeschlagen' });
        fb.records.playerRecords.set('p2/absences', new Map([['ab1', { kind: 'injury', label: 'Verletzung', detail: 'Zerrung', from: '2026-01-01', to: '2026-01-10' }]]));
        fb.records.playerRecords.set('p2/measurements', new Map([['me1', { date: '2026-08-01', height: '150', weight: '40' }]]));
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '.task'))).toContain('1 Abwesenheit');
    });
    const task = text(q(fixture, '.task'));
    expect(task).toContain('Aufgabe: Gesundheitsdaten prüfen und löschen');
    expect(task).toContain('Status „Angeschlagen“');
    expect(task).toContain('1 Messwert');

    clickByText(fixture, '.task button', 'Alle löschen');
    await settle(fixture);
    // Nichts gelöscht, solange nicht bestätigt.
    expect(firebase.records.playerRecords.get('p2/absences')?.size).toBe(1);
    clickByText(fixture, 'tk-dialog button', 'Abbrechen');
    await settle(fixture);
    expect(firebase.records.playerRecords.get('p2/absences')?.size).toBe(1);

    clickByText(fixture, '.task button', 'Alle löschen');
    await settle(fixture);
    expect(qa(fixture, 'tk-dialog button').find((button) => text(button) === 'Endgültig löschen')?.getAttribute('data-variant')).toBe('danger'); // SCRUM-466
    clickByText(fixture, 'tk-dialog button', 'Endgültig löschen');
    await vi.waitFor(() => expect(firebase.records.playerRecords.get('p2/absences')?.size ?? 0).toBe(0));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '.task'))).not.toContain('Abwesenheit');
      expect(qa(fixture, 'tk-dialog button').map(text)).not.toContain('Bitte warten …');
    });

    clickByText(fixture, '.task button', 'Auf „Fit“ zurücksetzen');
    await settle(fixture);
    clickByText(fixture, 'tk-dialog button', 'Zurücksetzen');
    await vi.waitFor(() => expect(firebase.players.players.get('p2')?.['status']).toBe('Fit'));
    expect(firebase.records.playerRecords.get('p2/measurements')?.size).toBe(1);
  });

  it('widerrufen: Aufgabe listet die Angaben für den Reife-Kompass und löscht sie erst nach Bestätigung (SCRUM-252)', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      setup: (fb) =>
        fb.maturity.docs.set('p2', { playerId: 'p2', sex: 'm', parentsConsent: true, motherHeight: 168, fatherHeight: 182, updatedAt: '2026-11-01T10:00:00.000Z' }),
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="consent-task-maturity"]')).not.toBeNull();
    });
    expect(text(q(fixture, '[data-test="consent-task-maturity"]'))).toContain('Größe der Eltern');
    clickByText(fixture, '.task button', 'Angaben löschen');
    await settle(fixture);
    expect(firebase.maturity.docs.has('p2')).toBe(true);
    expect(qa(fixture, 'tk-dialog').map(text).join(' ')).toContain('Reifestand lässt sich danach nicht mehr berechnen');
    clickByText(fixture, 'tk-dialog button', 'Endgültig löschen');
    await vi.waitFor(() => expect(firebase.maturity.docs.has('p2')).toBe(false));
    expect(firebase.maturity.calls).toContain('deleteMaturity:p2');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="consent-task-maturity"]')).toBeNull();
    });
  });

  it('widerrufen: auch nur eine Einordnung zur Wachstumsspitze ist eine Lösch-Aufgabe (SCRUM-388)', async () => {
    const { fixture } = await renderProfile({ view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      setup: (fb) => fb.maturity.docs.set('p2', { playerId: 'p2', growthSpurt: { status: 'mid', reason: 'Kurve', by: 'coach', byUid: 'u1', at: '2026-10-20T10:00:00.000Z' } }),
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-test="consent-task-maturity"]'))).toContain('Wachstumsspitze');
    });
  });

  it('widerrufen: Aufgabe listet die Prüfungen „Wachstum und Belastung“ und löscht sie nach Bestätigung (SCRUM-257)', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      setup: (fb) =>
        fb.records.playerRecords.set('p2/growthReviews', new Map([
          ['gr1', { planId: 'dp1', hintKey: 'growthLoad:p2:a>b', date: '2026-10-01', by: 'Trainer', byUid: 'uid-trainer', action: 'Umfang reduziert', createdAt: '2026-10-01T18:00:00.000Z' }],
        ])),
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="consent-task-growth-reviews"]')).not.toBeNull();
    });
    expect(text(q(fixture, '[data-test="consent-task-growth-reviews"]'))).toContain('1 Prüfung(en)');
    clickByText(fixture, '[data-test="consent-task-growth-reviews"] button', 'Alle löschen');
    await settle(fixture);
    expect(firebase.records.playerRecords.get('p2/growthReviews')?.size).toBe(1);
    clickByText(fixture, 'tk-dialog button', 'Endgültig löschen');
    await vi.waitFor(() => expect(firebase.records.playerRecords.get('p2/growthReviews')?.size ?? 0).toBe(0));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="consent-task-growth-reviews"]')).toBeNull();
    });
  });

  it('widerrufen: Aufgabe listet das Befinden aus dem Check-in und löscht es nach Bestätigung, die Anstrengung bleibt (SCRUM-281)', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      setup: (fb) => {
        fb.selfReports.set('p2', 'wellness', 'e1', { playerId: 'p2', eventId: 'e1', date: '2026-09-01', fatigue: 3, sleep: 4, soreness: 2, stress: 5, by: 'player' });
        fb.selfReports.set('p2', 'wellness', 'e2', { playerId: 'p2', eventId: 'e2', date: '2026-09-08', fatigue: 2, sleep: 6, soreness: 1, stress: 1, by: 'player' });
        fb.selfReports.set('p2', 'selfReports', 'e1', { playerId: 'p2', eventId: 'e1', date: '2026-09-01', exertion: 6, by: 'player' });
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="consent-task-wellness"]')).not.toBeNull();
    });
    expect(text(q(fixture, '[data-test="consent-task-wellness"]'))).toContain('2 Befinden-Angabe(n)');
    clickByText(fixture, '[data-test="consent-task-wellness"] button', 'Alle löschen');
    await settle(fixture);
    expect(qa(fixture, 'tk-dialog').map(text).join(' ')).toContain('Anstrengung nach den Terminen bleibt');
    // Nichts gelöscht, solange nicht bestätigt.
    expect(firebase.selfReports.docs.get('p2/wellness')?.size).toBe(2);
    clickByText(fixture, 'tk-dialog button', 'Abbrechen');
    await settle(fixture);
    expect(firebase.selfReports.docs.get('p2/wellness')?.size).toBe(2);

    clickByText(fixture, '[data-test="consent-task-wellness"] button', 'Alle löschen');
    await settle(fixture);
    clickByText(fixture, 'tk-dialog button', 'Endgültig löschen');
    await vi.waitFor(() => expect(firebase.selfReports.docs.get('p2/wellness')?.size ?? 0).toBe(0));
    expect(firebase.selfReports.docs.get('p2/selfReports')?.size).toBe(1);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="consent-task-wellness"]')).toBeNull();
    });
  });

  it('widerrufen: schlägt das Löschen des Befindens fehl, bleibt der Dialog mit Fehlermeldung offen (SCRUM-281)', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      setup: (fb) => fb.selfReports.set('p2', 'wellness', 'e1', { playerId: 'p2', eventId: 'e1', date: '2026-09-01', fatigue: 3, by: 'player' }),
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="consent-task-wellness"]')).not.toBeNull();
    });
    firebase.selfReports.deleteError = new Error('offline');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    clickByText(fixture, '[data-test="consent-task-wellness"] button', 'Alle löschen');
    await settle(fixture);
    clickByText(fixture, 'tk-dialog button', 'Endgültig löschen');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(qa(fixture, 'tk-dialog').map(text).join(' ')).toContain('Das hat nicht geklappt');
    });
    expect(firebase.selfReports.docs.get('p2/wellness')?.size).toBe(1);
  });

  const extraSession = { playerId: 'p2', date: '2025-01-10', kind: 'training', minutes: 77, exertion: 7, setting: 'selection', originTeamId: null, originEventId: null, by: 'trainer', byUid: 'u' };

  it('widerrufen: die Aufgabe nennt Einheiten außerhalb des Teams nur mit Anzahl und löscht sie nach Rückfrage (SCRUM-464)', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'verwaltung', id: 'p2', consent: 'revoked', setup: (fb) => fb.extraSessions.set('p2', 'a1', extraSession) });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="consent-task-extra-sessions"]')).not.toBeNull();
    });
    expect(text(q(fixture, '[data-test="consent-task-extra-sessions"] span'))).toBe('1 Einheit(en) außerhalb des Teams');
    expect(text(q(fixture, '#einwilligung'))).not.toContain('77');
    clickByText(fixture, '[data-test="consent-task-extra-sessions"] button', 'Alle löschen');
    await settle(fixture);
    expect(firebase.extraSessions.docs.get('p2')?.size).toBe(1);
    clickByText(fixture, 'tk-dialog button', 'Endgültig löschen');
    await vi.waitFor(() => expect(firebase.extraSessions.docs.get('p2')?.size).toBe(0));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="consent-task-extra-sessions"]')).toBeNull();
    });
  });

  it('widerrufen: nicht lesbare Einheiten sehen nicht wie „nichts gespeichert“ aus (SCRUM-464)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { fixture } = await renderProfile({ view: 'verwaltung', id: 'p2', consent: 'revoked', withData: false, setup: (fb) => fb.extraSessions.watchErrors.set('p2', new Error('permission-denied')) });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '#einwilligung'))).toContain('Die Einheiten außerhalb des Teams konnten nicht gelesen werden.');
    });
    expect(text(q(fixture, '#einwilligung'))).not.toContain('Keine Gesundheitsdaten mehr gespeichert');
    await showView(fixture, 'einheiten');
    expect(text(q(fixture, '[data-testid="xs-revoked-failed"]'))).toContain('konnte nicht geprüft werden');
  });

  /** Bereiche des Profils, in denen etwas eingetragen wird, mit den Knöpfen ihrer Abschnitte. */
  const HEALTH_VIEWS = ['abwesenheiten', 'messwerte'] as const;
  const inEach = async (fixture: Parameters<typeof showView>[0], check: (view: string) => void) => {
    for (const view of HEALTH_VIEWS) {
      await showView(fixture, view);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(q(fixture, '.block'), view).not.toBeNull();
      });
      check(view);
    }
  };
  const actions = (fixture: Parameters<typeof qa>[0]) => qa(fixture, '.block-head button').map(text);

  it('eigenes Team, offen: keine Sperre, Einträge wie bisher', async () => {
    const { fixture } = await renderProfile({ view: 'verwaltung', id: 'p2' });
    expect(q(fixture, '#einwilligung')).not.toBeNull();
    expect(q(fixture, '.lock')).toBeNull();
    const labels: string[] = [];
    await inEach(fixture, (view) => {
      expect(q(fixture, '.health-lock'), view).toBeNull();
      labels.push(...actions(fixture));
    });
    expect(labels).toEqual(expect.arrayContaining(['Abwesenheit eintragen', 'Messung eintragen']));
  });

  it('fremder Verein ohne dokumentierte Einwilligung: Hinweis mit Sprung zur Einwilligung, kein „+ Eintrag“', async () => {
    const { fixture } = await renderProfile({ view: 'verwaltung', id: 'p2', team: FOREIGN });
    expect(text(q(fixture, '.lock'))).toContain('fehlt die dokumentierte Einwilligung');
    expect(text(q(fixture, '#einwilligung'))).toContain('offen – Gesundheitsdaten gesperrt');
    await inEach(fixture, (view) => {
      expect(text(q(fixture, '.health-lock')), view).toContain('fehlt die dokumentierte Einwilligung');
      expect(actions(fixture), view).toEqual([]);
    });
    // Der Hinweis steht auch schon über dem Bereich „Belastung“.
    await showView(fixture, 'belastung');
    expect(text(q(fixture, '.area-panel .consent-warning'))).toContain('fehlt die dokumentierte Einwilligung');
    await showView(fixture, 'entwicklung');
    expect(actions(fixture)).toContain('Förderplan anlegen');
    // Der Sprung öffnet „Verwaltung“ und steht dort auf der Einwilligung.
    await showView(fixture, 'abwesenheiten');
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    clickByText(fixture, '.health-lock button', 'Zur Einwilligung');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '.area-panel')!.getAttribute('data-view')).toBe('verwaltung');
      expect(scroll.mock.contexts).toContain(q(fixture, '#einwilligung'));
    });
  });

  it('fremder Verein mit dokumentierter Einwilligung: Einträge möglich', async () => {
    const { fixture } = await renderProfile({ view: 'verwaltung', id: 'p1', team: FOREIGN });
    expect(q(fixture, '.lock')).toBeNull();
    const labels: string[] = [];
    await inEach(fixture, () => labels.push(...actions(fixture)));
    expect(labels).toEqual(['Abwesenheit eintragen', 'Messung eintragen']);
  });
});
