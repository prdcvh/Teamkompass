import { TestBed } from '@angular/core/testing';
import { FileOutput } from '../../core/export/file-output';
import { type PlayerDraft, draftFromPlayer, docFromPlayer, playerFromDoc, playerFromDraft } from '../../core/player/player';
import { clickByText, q, qa, renderProfile, settle, text } from './testing/profile-fixture';

/** Gesonderte Zusatz-Einwilligung für die Beschwerden-Frage (SCRUM-273) im Profil und im Spielermodell. */
describe('Zusatz-Einwilligung Beschwerden (SCRUM-273)', () => {
  describe('Spielermodell', () => {
    const granted = playerFromDoc('p1', { name: 'A', consentStatus: 'granted', complaintConsent: true, complaintConsentDate: '2026-11-01' });
    const draft = (overrides: Partial<PlayerDraft>): PlayerDraft => ({ ...draftFromPlayer(granted), ...overrides });
    const now = new Date('2026-11-30T12:00:00');

    it('bleibt beim normalen Speichern erhalten (mit Datum)', () => {
      expect(playerFromDraft(draft({}), 'p1', granted, now)).toMatchObject({ complaintConsent: true, complaintConsentDate: '2026-11-01' });
    });

    it('fällt weg, sobald die Einwilligung offen oder widerrufen ist', () => {
      for (const consentStatus of ['pending', 'revoked'] as const) {
        expect(playerFromDraft(draft({ consentStatus }), 'p1', granted, now)).toMatchObject({ complaintConsent: false, complaintConsentDate: '' });
      }
      // Ohne dokumentierte Einwilligung lässt sich der Zusatz nicht eintragen.
      const pending = playerFromDoc('p2', { name: 'B', consentStatus: 'pending' });
      expect(playerFromDraft({ ...draftFromPlayer(pending), complaintConsent: true }, 'p2', pending, now).complaintConsent).toBe(false);
    });

    it('ältere Dokumente ohne Feld bleiben unverändert', () => {
      const old = playerFromDoc('p3', { name: 'C', consentStatus: 'granted' });
      expect('complaintConsent' in docFromPlayer(playerFromDraft(draftFromPlayer(old), 'p3', old, now))).toBe(false);
    });
  });

  describe('Profil', () => {
    it('eintragen nach Rückfrage, dann widerrufen; der Ausdruck enthält den Zusatz', async () => {
      const { fixture, firebase } = await renderProfile({ view: 'verwaltung', id: 'p1' });
      expect(text(q(fixture, '[data-test="complaint-consent"]'))).toContain('Nicht eingetragen – die Frage nach Schmerzen oder Krankheit wird nicht gestellt.');
      const print = vi.spyOn(TestBed.inject(FileOutput), 'print').mockImplementation(() => undefined);
      clickByText(fixture, '.consent button', 'Einwilligung drucken');
      expect(print.mock.calls[0][0]).toContain('Zusatz (freiwillig, gesondert): Frage nach Schmerzen oder Krankheit im Check-in');

      clickByText(fixture, '[data-test="complaint-consent"] button', 'Zusatz liegt vor – als dokumentiert eintragen');
      await settle(fixture);
      expect(firebase.players.players.get('p1')?.['complaintConsent']).toBeUndefined();
      expect(qa(fixture, 'tk-complaint-consent tk-dialog button').find((button) => text(button) === 'Ja, liegt vor')?.getAttribute('data-variant')).toBe('primary'); // SCRUM-466
      clickByText(fixture, 'tk-complaint-consent tk-dialog button', 'Ja, liegt vor');
      await vi.waitFor(() => expect(firebase.players.players.get('p1')?.['complaintConsent']).toBe(true));
      expect(firebase.players.players.get('p1')?.['complaintConsentDate']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      await settle(fixture);
      expect(text(q(fixture, '[data-test="complaint-consent"]'))).toContain('Zusatz-Einwilligung dokumentiert am');

      clickByText(fixture, '[data-test="complaint-consent"] button', 'Zusatz widerrufen');
      await settle(fixture);
      expect(qa(fixture, 'tk-complaint-consent tk-dialog button').find((button) => text(button) === 'Widerrufen')?.getAttribute('data-variant')).toBe('danger'); // SCRUM-466
      clickByText(fixture, 'tk-complaint-consent tk-dialog button', 'Widerrufen');
      await vi.waitFor(() => expect(firebase.players.players.get('p1')?.['complaintConsent']).toBe(false));
    });

    it('nach Widerruf des Zusatzes: Einträge mit Beschwerden löschen (nur nach Bestätigung)', async () => {
      const { fixture, firebase } = await renderProfile({ view: 'verwaltung',
        id: 'p1',
        setup: (fb) => {
          fb.players.players.set('p1', { ...fb.players.players.get('p1'), complaintConsent: false });
          fb.selfReports.set('p1', 'wellness', 'e1', { date: '2026-09-01', fatigue: 5, complaint: 'pain', painArea: 'knee' });
          fb.selfReports.set('p1', 'wellness', 'e2', { date: '2026-09-08', fatigue: 4 });
        },
      });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(qa(fixture, '[data-test="complaint-consent"] button').map(text)).toContain('1 Check-in(s) mit Beschwerden löschen');
      });
      clickByText(fixture, '[data-test="complaint-consent"] button', '1 Check-in(s) mit Beschwerden löschen');
      await settle(fixture);
      expect(firebase.selfReports.docs.get('p1/wellness')?.size).toBe(2);
      expect(qa(fixture, 'tk-complaint-consent tk-dialog button').find((button) => text(button) === 'Endgültig löschen')?.getAttribute('data-variant')).toBe('danger'); // SCRUM-466
      clickByText(fixture, 'tk-complaint-consent tk-dialog button', 'Endgültig löschen');
      await vi.waitFor(() => expect(firebase.selfReports.docs.get('p1/wellness')?.size).toBe(1));
      expect(firebase.selfReports.docs.get('p1/wellness')?.has('e2')).toBe(true);
    });

    it('Beschwerden im Profil: deutlicher Prüfhinweis über der Belastungsampel', async () => {
      const { fixture } = await renderProfile({ view: 'belastung',
        id: 'p1',
        setup: (fb) => {
          fb.players.players.set('p1', { ...fb.players.players.get('p1'), complaintConsent: true });
          fb.selfReports.set('p1', 'wellness', 'eX', { date: new Date().toISOString().slice(0, 10), complaint: 'ill' });
        },
      });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(q(fixture, '[data-test="complaint-reported"]')).not.toBeNull();
      });
      // Reihenfolge: Hinweis vor der Ampel.
      const order = qa(fixture, '[data-test="complaint-reported"], .risk');
      expect(order.map((element) => element.className.includes('risk') ? 'risk' : 'complaint')).toEqual(['complaint', 'risk']);
      expect(text(q(fixture, '[data-test="complaint-reported"]'))).toContain('Krankheitsgefühl gemeldet am');
    });
  });
});
