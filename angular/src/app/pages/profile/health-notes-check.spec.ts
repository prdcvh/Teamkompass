import { TestBed } from '@angular/core/testing';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { HEALTH_CHECK_WAIT_MS } from './health-reasons-task';
import { clickByText, q, qa, renderProfile, settle, text, typeInto } from './testing/profile-fixture';

describe('Profil: interne Notizen prüfen (SCRUM-542)', () => {
  const noteDoc = { playerId: 'p2', note: 'Trägt eine Zahnspange und hat Asthma', points: 4, live: { c1: 2 } };
  const CHECK = 'tk-health-comments-check';
  const NOTES = `${CHECK} section[data-kind="note"]`;
  const DIALOG = `${CHECK} tk-dialog`;
  const TASK = 'tk-health-reasons-task';
  const NONE = 'keine Gründe in Bewertungen oder Absagen gespeichert. Ältere Saisons sind nicht geprüft.';

  async function revoked(setup: (fb: FakeFirebase) => void = (fb) => void fb.ratings.privateNotes.set('e1', new Map([['p2', { ...noteDoc }]]))) {
    TestBed.overrideProvider(HEALTH_CHECK_WAIT_MS, { useValue: 0 });
    const context = await renderProfile({ view: 'verwaltung', id: 'p2', consent: 'revoked', setup });
    await vi.waitFor(() => {
      context.fixture.detectChanges();
      expect(q(context.fixture, TASK)).not.toBeNull();
      expect(text(q(context.fixture, TASK))).not.toContain('werden geprüft');
    });
    return context;
  }

  const until = (fixture: { detectChanges: () => void }, check: () => void) =>
    vi.waitFor(() => {
      fixture.detectChanges();
      check();
    });

  it('zeigt die Notizen getrennt von den Kommentaren, unabhängig von der Anwesenheit, neueste zuerst', async () => {
    const { fixture, firebase } = await revoked((fb) => {
      fb.ratings.ratings.set('e1', new Map([['p2', { attendance: 'absent', note: 'Arzttermin laut Mutter', playerId: 'p2' }]]));
      fb.ratings.ratings.set('e2', new Map([['p2', { attendance: 'present', note: '', playerId: 'p2' }]]));
      fb.ratings.privateNotes.set('e1', new Map([['p2', { playerId: 'p2', note: 'Allergie' }]]));
      fb.ratings.privateNotes.set('e2', new Map([['p2', { playerId: 'p2', note: 'Knie getapet' }]]));
      // Zukünftiger Termin ohne Bewertung, leere Notiz (nur Punkte) und die Notiz eines anderen Spielers.
      fb.ratings.privateNotes.set('e3', new Map([['p2', { playerId: 'p2', note: '  ', points: 3 }], ['p1', { playerId: 'p1', note: 'Gehört Jonas' }]]));
    });
    const notes = qa(fixture, `${NOTES} li > span`).map((entry) => text(entry));
    expect(notes).toEqual(['08.09.2026 <img src=x onerror=alert(1)>: „Knie getapet“', '01.09.2026 Training Montag: „Allergie“']);
    expect(text(q(fixture, `${NOTES} h6`))).toBe('Interne Notizen (2)');
    expect(text(q(fixture, `${CHECK} section[data-kind="comment"]`))).toContain('Arzttermin laut Mutter');
    expect(text(q(fixture, `${CHECK} section[data-kind="comment"]`))).not.toContain('Allergie');
    const task = text(q(fixture, TASK));
    expect(task).toContain('Bitte prüfen (3)');
    expect(task).not.toContain('Gehört Jonas');
    expect(task).not.toMatch(/keine Gründe/i);
    expect(task).not.toContain('Interne Notizen und Kommentare');
    expect(task).toContain('Kommentare zu Terminen ohne „Fehlt“ stehen hier nicht');
    expect(firebase.calls.some((call) => call.startsWith('clearPrivateNote'))).toBe(false);
  });

  it('liest dafür nichts zusätzlich: je Termin bleibt es beim einen Zugriff des Profils', async () => {
    const { firebase } = await revoked();
    const reads = firebase.calls.filter((call) => /PrivateDoc|PrivateNotes/.test(call));
    expect([...reads].sort()).toEqual(['watchPrivateDoc:e1:p2', 'watchPrivateDoc:e2:p2', 'watchPrivateDoc:e3:p2']);
  });

  it('entfernt erst nach Rückfrage, und nur die Notiz: Punkte und Bewertung bleiben', async () => {
    const rating = { attendance: 'present', note: 'Gut gespielt', effort: 2, playerId: 'p2' };
    const { fixture, firebase } = await revoked((fb) => {
      fb.ratings.ratings.set('e1', new Map([['p2', { ...rating }]]));
      fb.ratings.privateNotes.set('e1', new Map([['p2', { ...noteDoc }]]));
    });
    clickByText(fixture, `${NOTES} li button`, 'Notiz entfernen');
    await settle(fixture);
    const dialog = text(q(fixture, DIALOG));
    expect(dialog).toContain('Interne Notiz entfernen?');
    expect(dialog).toContain('wird nur diese interne Notiz entfernt, Punkte und Bewertung bleiben');
    expect(dialog).toContain(`„${noteDoc.note}“`);
    clickByText(fixture, `${DIALOG} button`, 'Abbrechen');
    await settle(fixture);
    expect(firebase.ratings.privateNotes.get('e1')?.get('p2')).toEqual(noteDoc);

    clickByText(fixture, `${NOTES} li button`, 'Notiz entfernen');
    await settle(fixture);
    clickByText(fixture, `${DIALOG} button`, 'Notiz entfernen');
    await until(fixture, () => {
      expect(text(q(fixture, TASK))).toContain(NONE);
      expect(text(q(fixture, TASK))).not.toContain(noteDoc.note);
    });
    expect(q<HTMLDialogElement>(fixture, `${DIALOG} dialog`)?.open).toBeFalsy();
    expect(firebase.ratings.privateNotes.get('e1')?.get('p2')).toEqual({ ...noteDoc, note: '' });
    expect(firebase.ratings.ratings.get('e1')?.get('p2')).toEqual(rating);
    expect(firebase.calls.filter((call) => /^(save|clear|add)/.test(call))).toEqual(['clearPrivateNote:e1:p2']);
  });

  it('inzwischen geänderte Notiz wird nicht entfernt', async () => {
    const { fixture, firebase } = await revoked();
    clickByText(fixture, `${NOTES} li button`, 'Notiz entfernen');
    await settle(fixture);
    firebase.ratings.privateNotes.get('e1')?.set('p2', { ...noteDoc, note: 'Neu vom zweiten Trainer' });
    clickByText(fixture, `${DIALOG} button`, 'Notiz entfernen');
    await until(fixture, () => expect(text(q(fixture, `${DIALOG} [role=alert]`))).toContain('Die Notiz wurde inzwischen geändert.'));
    expect(firebase.ratings.privateNotes.get('e1')?.get('p2')?.['note']).toBe('Neu vom zweiten Trainer');
  });

  it('Speichern schlägt fehl: Eintrag bleibt, Meldung ohne Text, erneuter Versuch klappt', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { fixture, firebase } = await revoked();
    firebase.ratings.savePrivateNoteError = { code: 'unavailable' };
    clickByText(fixture, `${NOTES} li button`, 'Notiz entfernen');
    await settle(fixture);
    clickByText(fixture, `${DIALOG} button`, 'Notiz entfernen');
    await until(fixture, () => expect(text(q(fixture, `${DIALOG} [role=alert]`))).toBe('Nicht entfernt. Bitte Verbindung prüfen und erneut versuchen.'));
    expect(JSON.stringify(log.mock.calls)).not.toContain('Asthma');
    expect(firebase.ratings.privateNotes.get('e1')?.get('p2')).toEqual(noteDoc);

    firebase.ratings.savePrivateNoteError = null;
    clickByText(fixture, `${DIALOG} button`, 'Notiz entfernen');
    await vi.waitFor(() => expect(firebase.ratings.privateNotes.get('e1')?.get('p2')?.['note']).toBe(''));
  });

  it('ohne Antwort des Servers heißt es nicht „keine Gründe“; „Erneut versuchen“ liest neu', async () => {
    const { fixture, firebase } = await revoked((fb) => (fb.ratings.privateDocFromCache = true));
    await until(fixture, () => expect(text(q(fixture, `${TASK} [role=alert]`))).toBe('Nicht vollständig geprüft – es können Einträge fehlen. Bitte Verbindung prüfen.'));
    expect(text(q(fixture, TASK))).not.toMatch(/keine Gründe/i);

    firebase.ratings.privateDocFromCache = false;
    firebase.ratings.privateNotes.set('e1', new Map([['p2', { ...noteDoc }]]));
    clickByText(fixture, `${TASK} button`, 'Erneut versuchen');
    await until(fixture, () => expect(text(q(fixture, NOTES))).toContain(noteDoc.note));
    expect(q(fixture, `${TASK} [role=alert]`)).toBeNull();
  });

  it('abgelehntes Lesen: Fehlermeldung mit „Erneut versuchen“, nie „keine Gründe“', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { fixture } = await renderProfile({
      view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      setup: (fb) => (fb.ratings.watchPrivateDocError = { code: 'permission-denied' }),
    });
    await until(fixture, () => expect(text(q(fixture, '.notice[role=alert]'))).toContain('Erneut versuchen'));
    expect(text(q(fixture, '.page'))).not.toMatch(/keine Gründe/i);
  });

  it('Spielerwechsel bei offener Rückfrage: kein Text des vorigen Spielers, nichts wird entfernt', async () => {
    const { fixture, firebase } = await revoked((fb) => {
      fb.players.players.set('p3', { name: 'Ben Fuchs', positions: ['ST'], number: 9, birthdate: '2012-01-01', status: 'Fit', consentStatus: 'revoked' });
      fb.ratings.privateNotes.set('e1', new Map([['p2', { ...noteDoc }], ['p3', { playerId: 'p3', note: 'Gehört Ben' }]]));
    });
    clickByText(fixture, `${NOTES} li button`, 'Notiz entfernen');
    await settle(fixture);
    typeInto(q<HTMLSelectElement>(fixture, '.picker select')!, 'p3', 'change');
    fixture.detectChanges();
    expect(text(q(fixture, '.page'))).not.toContain('Asthma');
    await until(fixture, () => expect(text(q(fixture, NOTES))).toContain('Gehört Ben'));
    expect(text(q(fixture, '.page'))).not.toContain('Asthma');
    expect(q<HTMLDialogElement>(fixture, `${DIALOG} dialog`)?.open).toBeFalsy();
    expect(firebase.ratings.privateNotes.get('e1')?.get('p2')).toEqual(noteDoc);
  });
});
