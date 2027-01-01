import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { clickByText, q, qa, renderProfileExtras, rowAction, rowActions, settle, showView, text, typeInto } from './testing/profile-fixture';

/** Förderpläne, Abwesenheiten und Messungen als Zeilen mit Aktionen (SCRUM-326). */
describe('Profil: Einträge als Zeilen', () => {
  let firebase: FakeFirebase;

  async function renderExtras(...args: Parameters<typeof renderProfileExtras>) {
    const result = await renderProfileExtras(...args);
    firebase = result.firebase;
    return result.fixture;
  }

  it('Einträge sind Zeilen: Tippen bearbeitet, Löschen steht als letzte, rote Aktion hinter „…“ (SCRUM-326)', async () => {
    const fixture = await renderExtras('trainer', undefined, 'entwicklung');
    const cases = [
      ['entwicklung', 'dp1', 'Orientierung', 'tk-plan-dialog', 'Orientierung'],
      ['abwesenheiten', 'ab2', 'Urlaub', 'tk-absence-dialog', '2026-08-01'],
      ['messwerte', 'me1', '01.08.2026', 'tk-measurement-dialog', '2026-08-01'],
    ] as const;
    for (const [view, id, title, dialog, value] of cases) {
      await showView(fixture, view);
      expect(rowActions(fixture, title), view).toEqual(['Löschen']);
      expect(q(fixture, 'tk-swipe-row .swipe-actions > button:last-child')!.getAttribute('data-danger'), view).toBe('true');
      q<HTMLButtonElement>(fixture, `button.tk-row[data-id="${id}"]`)!.click();
      await settle(fixture);
      const values = [...q(fixture, dialog)!.querySelectorAll<HTMLInputElement>('input')].map((input) => input.value);
      expect(values, view).toContain(value);
    }
  });

  it('fremder Verein ohne dokumentierte Einwilligung: Einträge lassen sich nur löschen, nicht bearbeiten (SCRUM-245)', async () => {
    const fixture = await renderExtras('trainer', (fb) => fb.players.players.set('p1', { ...fb.players.players.get('p1')!, consentStatus: 'pending' }), 'abwesenheiten');
    TestBed.inject(CurrentTeam).id.set('Xy7Fremd0000Verein01');
    for (const [view, title] of [['abwesenheiten', 'Urlaub'], ['messwerte', '01.08.2026']] as const) {
      await showView(fixture, view);
      await settle(fixture);
      expect(q(fixture, 'button.tk-row[data-id]'), view).toBeNull();
      expect(qa(fixture, 'div.tk-row[data-id]').length, view).toBe(2);
      expect(rowActions(fixture, title), view).toEqual(['Löschen']);
      expect(q(fixture, 'tk-profile-extras .block-head button'), view).toBeNull();
    }
  });

  describe('Messung bestätigen (SCRUM-387)', () => {
    const flagged = (firebase: FakeFirebase) => firebase.records.playerRecords.get('p1/measurements')!.set('me2', { date: '2026-10-01', height: '149', weight: '43', quality: 'flagged', flags: ['height-drop'] });
    const button = (fixture: Awaited<ReturnType<typeof renderExtras>>, label: string) => qa<HTMLButtonElement>(fixture, 'tk-profile-extras button').find((entry) => entry.getAttribute('aria-label') === label);

    it('Trainer bestätigt mit Begründung: Markierung weg, „Geprüft am … von …“ sichtbar, Zurücknehmen möglich', async () => {
      const fixture = await renderExtras('trainer', flagged);
      const session = TestBed.inject(SessionService);
      session.uid.set('coach1');
      session.email.set('trainer.test@example.com');
      fixture.detectChanges();
      await settle(fixture);
      const item = () => text(q(fixture, 'button.tk-row[data-id="me2"]'));
      expect(item()).toContain('Messung prüfen');
      expect(item()).toContain('Prüfen:');
      expect(rowActions(fixture, '01.10.2026')).toEqual(['Messung stimmt', 'Löschen']);
      await rowAction(fixture, '01.10.2026', 'Messung stimmt');
      typeInto(q<HTMLTextAreaElement>(fixture, 'tk-profile-extras textarea.tk-input[placeholder^="z. B. Spieler"]')!, 'Zweimal nachgemessen');
      await settle(fixture);
      clickByText(fixture, 'tk-profile-extras .confirm-actions button', 'Messung stimmt');
      await vi.waitFor(() => expect(firebase.records.playerRecords.get('p1/measurements')!.get('me2')).toMatchObject({ height: '149', review: { by: 'trainer.test', byUid: 'coach1', reason: 'Zweimal nachgemessen' } }));
      await settle(fixture);
      expect(item()).toContain('Messung geprüft');
      expect(item()).not.toContain('Prüfen:');
      expect(item()).toMatch(/Geprüft am \d{2}\.\d{2}\.\d{4} von trainer\.test: Zweimal nachgemessen/);
      expect(rowActions(fixture, '01.10.2026')).toEqual(['Bestätigung zurücknehmen', 'Löschen']);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(q<HTMLButtonElement>(fixture, 'tk-swipe-row .swipe-actions > button')!.disabled).toBe(false);
      });
      await rowAction(fixture, '01.10.2026', 'Bestätigung zurücknehmen');
      await vi.waitFor(() => expect(firebase.records.playerRecords.get('p1/measurements')!.get('me2')).not.toHaveProperty('review'));
      await settle(fixture);
      expect(item()).toContain('Messung prüfen');
    });

    it('Medizin kann bestätigen; unmarkierte Messungen haben keinen Knopf', async () => {
      const fixture = await renderExtras('physio', flagged);
      TestBed.inject(SessionService).uid.set('medic1');
      fixture.detectChanges();
      await settle(fixture);
      expect(button(fixture, 'Messung stimmt: 01.10.2026')).toBeDefined();
      expect(button(fixture, 'Messung stimmt: 01.08.2026')).toBeUndefined();
      expect(q(fixture, 'tk-record-rows')).toBeNull(); // nichts zum Bearbeiten oder Löschen
    });
  });

  it('löscht erst nach Bestätigung', async () => {
    const fixture = await renderExtras();
    await rowAction(fixture, '01.08.2026', 'Löschen');
    expect(firebase.calls.some((call) => call.startsWith('deletePlayerRecord'))).toBe(false);
    expect(text(q(fixture, 'tk-profile-extras .confirm-actions')?.parentElement)).toContain('die Messung vom 01.08.2026');
    clickByText(fixture, 'tk-profile-extras .confirm-actions button', 'Endgültig löschen');
    await vi.waitFor(() => expect(firebase.calls).toContain('deletePlayerRecord:p1:measurements:me1'));
  });
});
