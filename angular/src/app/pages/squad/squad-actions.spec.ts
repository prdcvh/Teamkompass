import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firebase, q, qa, render, rowAction, text, type } from './testing/squad-fixture';

describe('Kader: Aktionen an einer Zeile', () => {
  it('„Bearbeiten“ in der Zeile öffnet den Dialog mit Status als Auswahlleiste und navigiert nicht', async () => {
    const fixture = await render('trainer', true);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    rowAction(fixture, 2, 'Bearbeiten').click();
    fixture.detectChanges();
    expect(navigate).not.toHaveBeenCalled();
    expect(q<HTMLInputElement>(fixture, 'input[name="name"]')!.value).toBe('Jan Braun');
    const radios = qa<HTMLButtonElement>(fixture, 'tk-player-dialog [role="radio"]');
    expect(radios.map(text)).toEqual(['Fit', 'Angeschlagen', 'Verletzt', 'Pause']);
    expect(radios[2].getAttribute('aria-checked')).toBe('true');
    radios[0].click();
    fixture.detectChanges();
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
    expect(q(fixture, 'input[name="injuryUntil"]')).toBeNull();
  });

  it('bedient die Status-Auswahl per Pfeiltasten (nur der gewählte Eintrag ist per Tab erreichbar)', async () => {
    const fixture = await render('trainer', true);
    rowAction(fixture, 0, 'Bearbeiten').click();
    fixture.detectChanges();
    const radios = () => qa<HTMLButtonElement>(fixture, 'tk-player-dialog [role="radio"]');
    expect(radios().map((r) => r.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1']);
    radios()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(radios()[1].getAttribute('aria-checked')).toBe('true');
    expect(radios().map((r) => r.getAttribute('tabindex'))).toEqual(['-1', '0', '-1', '-1']);
    radios()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    radios()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(radios()[3].getAttribute('aria-checked')).toBe('true'); // springt von Fit nach Pause
  });

  it('„Status ändern“ speichert dieselben Felder wie das Formular und lässt alles andere stehen (SCRUM-325)', async () => {
    const fixture = await render('trainer', true);
    const before = { ...firebase.players.players.get('p1') };
    rowAction(fixture, 0, 'Status ändern').click();
    await fixture.whenStable();
    const dialog = q(fixture, 'tk-status-dialog')!;
    expect(text(dialog.querySelector('.player-name'))).toBe('Jonas Keller');
    const radios = [...dialog.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.map(text)).toEqual(['Fit', 'Angeschlagen', 'Verletzt', 'Pause']);
    expect(dialog.querySelector('input')).toBeNull();
    radios[2].click();
    await fixture.whenStable();
    type(dialog.querySelector('input')!, '2026-12-31');
    // Inzwischen woanders geändert: Das darf „Status ändern“ nicht zurückdrehen.
    firebase.players.players.set('p1', { ...before, name: 'Jonas Keller-Neu' });
    firebase.players.emitPlayers();
    dialog.querySelector('form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(firebase.players.players.get('p1')?.['status']).toBe('Verletzt'));
    expect(firebase.players.players.get('p1')).toMatchObject({ ...before, name: 'Jonas Keller-Neu', status: 'Verletzt', injuryUntil: '2026-12-31' });
    expect(firebase.players.players.get('p1')?.['injuredSince']).not.toBe('');
  });

  it('„Status ändern“ braucht im fremden Verein die Einwilligung wie das Formular und nennt unvollständige Daten', async () => {
    const fixture = await render('trainer', true, 'Xy7Fremd0000Verein01');
    const save = async (row: number, status: string) => {
      rowAction(fixture, row, 'Status ändern').click();
      await fixture.whenStable();
      const dialog = q(fixture, 'tk-status-dialog')!;
      [...dialog.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((b) => text(b) === status)!.click();
      dialog.querySelector('form')!.dispatchEvent(new Event('submit'));
      await fixture.whenStable();
      return dialog.querySelector('.error');
    };
    const locked = await save(0, 'Verletzt');
    expect(text(locked)).toContain('fehlt die dokumentierte Einwilligung');
    expect(locked!.querySelector('a')!.getAttribute('href')).toBe('/profile/p1#einwilligung');
    firebase.players.players.set('p2', { ...firebase.players.players.get('p2'), birthdate: '' });
    firebase.players.emitPlayers();
    await fixture.whenStable();
    expect(text(await save(1, 'Fit'))).toContain('Geburtsdatum');
    expect(firebase.calls.some((c) => c.startsWith('savePlayer'))).toBe(false);
  });

  it('verhindert Doppelklick beim Löschen', async () => {
    const fixture = await render();
    qa<HTMLButtonElement>(fixture, 'tbody tr')[0].querySelectorAll('button')[1].click();
    fixture.detectChanges();
    const confirm = qa<HTMLButtonElement>(fixture, '.confirm-actions button')[1];
    confirm.click();
    confirm.click();
    await vi.waitFor(() => expect(firebase.players.players.has('p1')).toBe(false));
    expect(firebase.calls.filter((c) => c === 'deletePlayer:p1')).toHaveLength(1);
  });
});
