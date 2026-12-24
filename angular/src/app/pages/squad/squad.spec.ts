import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { SquadService } from '../../core/player/squad.service';
import { SquadAbsencesService } from '../../core/records/squad-absences.service';
import { firebase, q, qa, render, rowAction, text, type } from './testing/squad-fixture';

describe('Squad (Kader-Seite)', () => {
  describe('Desktop', () => {
    it('zeigt Spieler als Tabelle mit Zählern je Status', async () => {
      const fixture = await render();
      expect(qa(fixture, 'tbody tr')).toHaveLength(3);
      expect(text(qa(fixture, 'tbody tr')[0])).toContain('1 · Jonas Keller');
      expect(text(qa(fixture, 'tbody tr')[0])).toContain('TW');
      expect(text(q(fixture, '.hero-title'))).toBe('2 / 3 fit');
      expect(qa(fixture, '.bar-legend button').map(text)).toEqual(['2 Fit', '1 Verletzt']); // nur, was vorkommt
      expect(qa<HTMLAnchorElement>(fixture, 'tbody a.name-link').map((a) => a.getAttribute('href'))).toEqual(['/profile/p1', '/profile/p2', '/profile/p3']);
      expect(text(q(fixture, '.meta'))).toBe('3 Spieler · U14');
      expect(q(fixture, '.sync')?.getAttribute('data-state')).toBe('saved');
    });

    it('legt einen Spieler an und speichert ihn in der Cloud', async () => {
      const fixture = await render();
      qa<HTMLButtonElement>(fixture, '.head button').find((b) => text(b).includes('Spieler anlegen'))!.click();
      fixture.detectChanges();
      expect(text(q(fixture, 'dialog h2'))).toBe('Spieler anlegen');
      expect(q<HTMLInputElement>(fixture, 'input[name="number"]')!.value).toBe('3'); // nächste freie Nummer

      // Erst leer abschicken: Fehler statt Speichern.
      q<HTMLFormElement>(fixture, 'form')!.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
      expect(qa(fixture, 'dialog .error').length).toBeGreaterThanOrEqual(3);
      expect(firebase.calls.some((c) => c.startsWith('savePlayer'))).toBe(false);

      type(q<HTMLInputElement>(fixture, 'input[name="name"]')!, 'Luca Weber');
      type(q<HTMLInputElement>(fixture, 'input[name="birthdate"]')!, '2012-03-12');
      qa<HTMLButtonElement>(fixture, 'button.position').filter((b) => ['ZM', 'OM'].includes(text(b))).forEach((b) => b.click());
      fixture.detectChanges();
      type(q<HTMLSelectElement>(fixture, 'select[name="status"]')!, 'Verletzt', 'change');
      fixture.detectChanges();
      type(q<HTMLInputElement>(fixture, 'input[name="injuryUntil"]')!, '2026-12-01');
      q<HTMLFormElement>(fixture, 'form')!.dispatchEvent(new Event('submit'));
      await vi.waitFor(() => expect(firebase.players.players.size).toBe(4));
      const saved = [...firebase.players.players.values()].find((p) => p['name'] === 'Luca Weber')!;
      expect(saved).toMatchObject({ number: 3, positions: ['ZM', 'OM'], status: 'Verletzt', injuryUntil: '2026-12-01', consentStatus: 'pending' });
      fixture.detectChanges();
      expect(qa(fixture, 'tbody tr')).toHaveLength(4);
    });

    it('lehnt eine vergebene Rückennummer im Dialog ab', async () => {
      const fixture = await render();
      qa<HTMLButtonElement>(fixture, '.head button')[0].click();
      fixture.detectChanges();
      type(q<HTMLInputElement>(fixture, 'input[name="name"]')!, 'Doppel');
      type(q<HTMLInputElement>(fixture, 'input[name="birthdate"]')!, '2012-03-12');
      type(q<HTMLInputElement>(fixture, 'input[name="number"]')!, '17');
      qa<HTMLButtonElement>(fixture, 'button.position')[0].click();
      q<HTMLFormElement>(fixture, 'form')!.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
      expect(text(q(fixture, '#err-number'))).toContain('bereits vergeben');
      expect(firebase.calls.some((c) => c.startsWith('savePlayer'))).toBe(false);
    });

    it('fremder Verein ohne dokumentierte Einwilligung: Status „Verletzt“ gesperrt, Hinweis mit Link zum Profil (SCRUM-245)', async () => {
      const fixture = await render('trainer', false, 'Xy7Fremd0000Verein01');
      qa<HTMLButtonElement>(fixture, 'tbody tr')[0].querySelector<HTMLButtonElement>('button')!.click();
      fixture.detectChanges();
      type(q<HTMLSelectElement>(fixture, 'select[name="status"]')!, 'Verletzt', 'change');
      fixture.detectChanges();
      q<HTMLFormElement>(fixture, 'form')!.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
      expect(text(q(fixture, '#err-status'))).toContain('fehlt die dokumentierte Einwilligung');
      const link = q<HTMLAnchorElement>(fixture, '#err-status a')!;
      expect(link.getAttribute('href')).toBe('/profile/p1#einwilligung');
      expect(firebase.calls.some((c) => c.startsWith('savePlayer'))).toBe(false);
    });

    it('bearbeitet einen Spieler: Formular ist vorbefüllt, Speichern ändert den Eintrag', async () => {
      const fixture = await render();
      qa<HTMLButtonElement>(fixture, 'tbody tr')[0].querySelector<HTMLButtonElement>('button')!.click();
      fixture.detectChanges();
      expect(text(q(fixture, 'dialog h2'))).toBe('Spieler bearbeiten');
      expect(q<HTMLInputElement>(fixture, 'input[name="name"]')!.value).toBe('Jonas Keller');
      expect(q<HTMLInputElement>(fixture, 'input[name="number"]')!.value).toBe('1');
      expect(qa(fixture, 'button.position').find((b) => text(b) === 'TW')!.getAttribute('aria-pressed')).toBe('true');
      type(q<HTMLInputElement>(fixture, 'input[name="name"]')!, 'Jonas K.');
      q<HTMLFormElement>(fixture, 'form')!.dispatchEvent(new Event('submit'));
      await vi.waitFor(() => expect(firebase.players.players.get('p1')?.['name']).toBe('Jonas K.'));
      expect(firebase.players.players.size).toBe(3);
    });

    it('löscht erst nach Bestätigung', async () => {
      const fixture = await render();
      const deleteButton = () => qa<HTMLButtonElement>(fixture, 'tbody tr')[2].querySelectorAll('button')[1];
      deleteButton().click();
      fixture.detectChanges();
      expect(text(qa(fixture, 'dialog h2').find((h) => text(h) === 'Spieler löschen?'))).toBe('Spieler löschen?');
      expect(firebase.calls.some((c) => c.startsWith('deletePlayer'))).toBe(false);
      // Abbrechen löscht nichts.
      qa<HTMLButtonElement>(fixture, '.confirm-actions button')[0].click();
      fixture.detectChanges();
      expect(firebase.players.players.size).toBe(3);
      deleteButton().click();
      fixture.detectChanges();
      qa<HTMLButtonElement>(fixture, '.confirm-actions button')[1].click();
      await vi.waitFor(() => expect(firebase.players.players.has('p3')).toBe(false));
    });

    it('zeigt „verletzt bis“ und die Datennutzung', async () => {
      const fixture = await render();
      firebase.players.players.set('p3', { ...firebase.players.players.get('p3'), injuryUntil: '2026-11-01', consentStatus: 'granted' });
      firebase.players.emitPlayers();
      fixture.detectChanges();
      const row = qa(fixture, 'tbody tr').find((r) => text(r).includes('Jan Braun'))!;
      expect(text(row)).toContain('bis 01.11.2026');
      expect(text(row)).toContain('Einwilligung dokumentiert');
      expect(text(qa(fixture, 'tbody tr')[0])).toContain('Einwilligung offen');
    });

    it('meldet einen Ladefehler mit Wiederholen-Schaltfläche', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const fixture = await render();
      firebase.players.failPlayers({ code: 'permission-denied' });
      fixture.detectChanges();
      expect(q(fixture, '[role="alert"]')?.textContent).toContain('konnte nicht geladen werden');
      q<HTMLButtonElement>(fixture, '.notice button')!.click();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(q(fixture, 'tk-hero')).not.toBeNull();
      });
    });
  });

  describe('Handy', () => {
    it('zeigt Zeilen mit Nummer, Name, Angaben und Status; ohne Zugänge, „+“ steht im Kopf (SCRUM-325)', async () => {
      const fixture = await render('trainer', true);
      const rows = qa(fixture, '.player-row');
      expect(rows).toHaveLength(3);
      expect([text(rows[0].querySelector('.number')), text(rows[0].querySelector('.label')), text(rows[0].querySelector('.positions')), text(rows[0].querySelector('.age')), text(rows[0].querySelector('tk-status'))]).toEqual(['1', 'Jonas Keller', 'TW', '14 J.', 'Fit']);
      expect(rows[0].querySelector('.arrow')).not.toBeNull();
      expect(rows[0].getAttribute('aria-label')).toBeNull(); // sonst läse ein Vorleseprogramm Status und Position nicht vor
      expect(q(fixture, 'table')).toBeNull();
      expect(qa(fixture, 'a').filter((a) => a.getAttribute('href') === '/zugaenge')).toHaveLength(0);
      expect(text(q(fixture, '.head button.create'))).toBe('Spieler anlegen');
    });

    it('zeigt das Ende einer Verletzung kurz; ab einem Jahr Abstand nur das Jahr', async () => {
      const fixture = await render('trainer', true);
      const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
      const until = async (date: string) => {
        firebase.players.players.set('p3', { ...firebase.players.players.get('p3'), injuryUntil: date });
        firebase.players.emitPlayers();
        await fixture.whenStable();
        return text(q(fixture, '.until'));
      };
      const soon = inDays(60);
      expect(await until(soon)).toBe(`bis ${soon.slice(8)}.${soon.slice(5, 7)}.`); // auch über den Jahreswechsel
      const late = inDays(800);
      expect(await until(late)).toBe(`bis ${late.slice(0, 4)}`);
    });

    it('öffnet per Tipp auf die Karte das Spielerprofil, ohne den Bearbeiten-Dialog', async () => {
      const fixture = await render('trainer', true);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const card = qa<HTMLAnchorElement>(fixture, 'a.player-row')[2];
      card.click();
      expect(card.getAttribute('href')).toBe('/profile/p3');
      expect(navigate.mock.calls.map((call) => String(call[0]))).toEqual(['/profile/p3']);
    });

    it('legt über den Knopf einen Spieler an', async () => {
      const fixture = await render('trainer', true);
      q<HTMLButtonElement>(fixture, '.head button.create')!.click();
      fixture.detectChanges();
      expect(text(q(fixture, 'dialog h2'))).toBe('Spieler anlegen');
    });
  });

  describe('Wirksamer Status: laufende Abwesenheit überlagert den gespeicherten Status (SCRUM-164)', () => {
    async function renderWithAbsences(mobile = false) {
      const fixture = await render('trainer', mobile);
      firebase.records.playerRecords.set('p1/absences', new Map([['a1', { kind: 'injury', label: 'Verletzung', detail: 'Bänderriss', from: '2020-01-01', to: '' }]]));
      firebase.records.playerRecords.set('p2/absences', new Map([['a2', { kind: 'absence', label: 'Sperre', detail: '', from: '2020-01-01', to: '2099-12-31' }]]));
      // Die Abos laufen schon (leer); neu ausliefern wie Firestore bei einer Änderung.
      TestBed.inject(SquadService).stop();
      TestBed.inject(SquadAbsencesService).stop();
      TestBed.inject(SquadService).start();
      TestBed.inject(SquadAbsencesService).start();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(text(q(fixture, '.bar-legend'))).toContain('Gesperrt');
      });
      return fixture;
    }

    it('Tabelle, Zähler und Filter nutzen den wirksamen Status', async () => {
      const fixture = await renderWithAbsences();
      const rows = qa(fixture, 'tbody tr').map(text);
      expect(rows[0]).toContain('Jonas Keller');
      expect(rows[0]).toContain('Verletzt');
      expect(rows[0]).toContain('Ende offen');
      expect(rows[1]).toContain('Gesperrt');
      expect(rows[1]).toContain('bis 31.12.2099');
      const groups = () => qa<HTMLButtonElement>(fixture, '.bar-legend button');
      expect(groups().map(text)).toEqual(['2 Verletzt', '1 Gesperrt']);
      expect(text(q(fixture, '.hero-title'))).toBe('0 / 3 fit');
      groups()[1].click();
      await fixture.whenStable();
      expect(qa(fixture, 'tbody tr').map(text)[0]).toContain('Elias Wagner');
    });

    it('Handy-Karten zeigen den wirksamen Status', async () => {
      const fixture = await renderWithAbsences(true);
      const cards = qa(fixture, '.player-row').map(text);
      expect(cards.find((card) => card.includes('Jonas Keller'))).toContain('Verletzt');
      expect(cards.find((card) => card.includes('Elias Wagner'))).toContain('Gesperrt');
      expect(cards.find((card) => card.includes('Jonas Keller'))).toContain('Ende offen');
      // Im Blatt steht, warum die Liste etwas anderes zeigt als den gespeicherten Status.
      rowAction(fixture, 1, 'Status ändern').click();
      await fixture.whenStable();
      expect(text(q(fixture, 'tk-status-dialog .overlay'))).toContain('„Gesperrt“');
    });
  });

  describe('nur Lesen (Medizin)', () => {
    it.each([false, true])('zeigt keine Schreibfunktionen (Handy: %s)', async (mobile) => {
      const fixture = await render('physio', mobile);
      expect(qa(fixture, mobile ? '.player-row' : 'tbody tr')).toHaveLength(3);
      for (const selector of ['button.create', 'tk-player-actions', 'tk-menu', '.swipe-actions', 'tk-player-dialog', 'tbody tr button', '.head button']) {
        expect(q(fixture, selector), selector).toBeNull();
      }
      expect(qa(fixture, 'a').filter((a) => a.getAttribute('href') === '/zugaenge')).toHaveLength(0);
    });
  });
});
