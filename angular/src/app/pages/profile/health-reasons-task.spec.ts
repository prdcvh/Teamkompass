import { clickByText, q, qa, renderProfile, settle, text } from './testing/profile-fixture';

describe('Profil: Gründe in Bewertungen und Absagen entfernen (SCRUM-248)', () => {
  async function revoked() {
    const context = await renderProfile({ view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      setup: (fb) => {
        fb.ratings.ratings.set('e1', new Map([['p2', { attendance: 'absent', note: 'Verletzt (ca. bis 12.12.2026)', autoAbsence: true, playerId: 'p2' }]]));
        fb.ratings.ratings.set('e2', new Map([['p2', { attendance: 'absent', note: 'Abgesagt: krank', rsvpAbsence: true, playerId: 'p2' }]]));
        fb.ratings.ratings.set('e3', new Map([['p2', { attendance: 'absent', note: 'Hat sich beim Trainer abgemeldet', playerId: 'p2' }]]));
        fb.rsvp.set('e2', 'p2', { playerId: 'p2', status: 'no', reason: 'krank', by: 'parent' });
        fb.rsvp.set('e3', 'p2', { playerId: 'p2', status: 'yes', reason: '', by: 'player' });
      },
    });
    await vi.waitFor(() => {
      context.fixture.detectChanges();
      expect(text(q(context.fixture, 'tk-health-reasons-task'))).toContain('Nur die Gründe entfernen');
    });
    return context;
  }

  it('listet automatisch eingetragene Gründe und Absagen mit Grund, Freitext nicht', async () => {
    const { fixture } = await revoked();
    const task = text(q(fixture, 'tk-health-reasons-task'));
    expect(task).toContain('2 Bewertung(en) mit Grund im Kommentar und 1 Absage(n) mit Grund.');
    expect(task).toContain('Bewertung: „Verletzt (ca. bis 12.12.2026)“');
    expect(task).toContain('Bewertung: „Abgesagt: krank“');
    expect(task).toContain('Absage: „krank“');
    const auto = text(q(fixture, 'tk-health-reasons-task .reasons > ul'));
    expect(auto).not.toContain('Hat sich beim Trainer abgemeldet');
  });

  it('entfernt erst nach Rückfrage und nur den Grund', async () => {
    const { fixture, firebase } = await revoked();
    clickByText(fixture, 'tk-health-reasons-task button', 'Nur die Gründe entfernen');
    await settle(fixture);
    expect(text(q(fixture, 'tk-health-reasons-task > tk-dialog'))).toContain('aus 3 Einträgen nur der Grund entfernt');
    clickByText(fixture, 'tk-health-reasons-task > tk-dialog button', 'Abbrechen');
    await settle(fixture);
    expect(firebase.ratings.ratings.get('e1')?.get('p2')?.['note']).toBe('Verletzt (ca. bis 12.12.2026)');
    expect(firebase.rsvp.responses.get('e2')?.get('p2')?.['reason']).toBe('krank');

    clickByText(fixture, 'tk-health-reasons-task button', 'Nur die Gründe entfernen');
    await settle(fixture);
    clickByText(fixture, 'tk-health-reasons-task > tk-dialog button', 'Gründe entfernen');
    await vi.waitFor(() => expect(firebase.rsvp.responses.get('e2')?.get('p2')?.['reason']).toBe(''));
    expect(firebase.ratings.ratings.get('e1')?.get('p2')).toMatchObject({ attendance: 'absent', note: 'Fehlt', autoAbsence: true });
    expect(firebase.ratings.ratings.get('e2')?.get('p2')).toMatchObject({ attendance: 'absent', note: 'Abgesagt', rsvpAbsence: true });
    expect(firebase.ratings.ratings.get('e3')?.get('p2')?.['note']).toBe('Hat sich beim Trainer abgemeldet');
    expect(firebase.rsvp.responses.get('e2')?.get('p2')).toMatchObject({ status: 'no', by: 'parent' });
    // Der selbst geschriebene Kommentar bleibt zum Prüfen stehen; solange heißt es nicht „keine Gründe“ (SCRUM-536).
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, 'tk-health-reasons-task'))).not.toContain('Nur die Gründe entfernen');
    });
    expect(text(q(fixture, 'tk-health-comments-check'))).toContain('Hat sich beim Trainer abgemeldet');
    expect(text(q(fixture, 'tk-health-reasons-task'))).not.toMatch(/keine Gründe/i);
  });

  it('meldet einen Fehler und lässt die Rückfrage offen', async () => {
    const { fixture, firebase } = await revoked();
    firebase.rsvp.saveError = { code: 'permission-denied' };
    clickByText(fixture, 'tk-health-reasons-task button', 'Nur die Gründe entfernen');
    await settle(fixture);
    clickByText(fixture, 'tk-health-reasons-task > tk-dialog button', 'Gründe entfernen');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, 'tk-health-reasons-task [role=alert]'))).toContain('Nicht alles hat geklappt');
    });
  });

  it('nur bei widerrufener Einwilligung: sonst keine Prüfung und keine Lesezugriffe auf Absagen', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'verwaltung', id: 'p2' });
    await settle(fixture);
    expect(qa(fixture, 'tk-health-reasons-task')).toHaveLength(0);
    expect(firebase.calls.some((call) => call.startsWith('readResponse'))).toBe(false);
  });
});

describe('Profil: selbst geschriebene Kommentare bei „Fehlt“ prüfen (SCRUM-536)', () => {
  const stored = { attendance: 'absent', note: 'Hat Pfeiffersches Drüsenfieber', effort: '', grade: '', minutes: '', rsvpAbsence: false, playerId: 'p2' };
  const CHECK = 'tk-health-comments-check';
  const DIALOG = `${CHECK} tk-dialog`;

  async function revoked(ratings: Record<string, Record<string, unknown>> = { e1: stored }) {
    const context = await renderProfile({
      view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      setup: (fb) => {
        for (const [eventId, doc] of Object.entries(ratings)) fb.ratings.ratings.set(eventId, new Map([['p2', { ...doc }]]));
      },
    });
    await vi.waitFor(() => {
      context.fixture.detectChanges();
      expect(text(q(context.fixture, CHECK))).toContain('Bitte prüfen');
      expect(text(q(context.fixture, 'tk-health-reasons-task'))).not.toContain('werden geprüft');
    });
    return context;
  }

  async function confirmRemoval(fixture: Awaited<ReturnType<typeof revoked>>['fixture']) {
    clickByText(fixture, `${CHECK} li button`, 'Kommentar entfernen');
    await settle(fixture);
    clickByText(fixture, `${DIALOG} button`, 'Kommentar entfernen');
    await settle(fixture);
  }

  it('zeigt Datum und Text in eigener Gruppe, ohne Vorauswahl und ohne Sammellöschung', async () => {
    const { fixture, firebase } = await revoked({ e1: stored, e2: { attendance: 'present', note: 'Starkes Spiel', playerId: 'p2' }, e3: { attendance: 'absent', note: 'Fehlt', playerId: 'p2' } });
    const group = text(q(fixture, CHECK));
    expect(group).toContain('Bitte prüfen (1)');
    expect(group).toContain('01.09.2026 Training Montag: „Hat Pfeiffersches Drüsenfieber“');
    expect(group).not.toContain('Starkes Spiel');
    expect(qa(fixture, `${CHECK} input`)).toHaveLength(0);
    expect(qa(fixture, `${CHECK} li button`)).toHaveLength(1);
    const task = text(q(fixture, 'tk-health-reasons-task'));
    expect(task).not.toMatch(/keine Gründe/i);
    expect(task).not.toContain('Nur die Gründe entfernen');
    expect(task).not.toContain('Spieler und Eltern sehen');
    expect(q<HTMLDialogElement>(fixture, `${DIALOG} dialog`)?.open).toBeFalsy();
    expect(firebase.calls.some((call) => call.startsWith('clearNote'))).toBe(false);
  });

  it('entfernt erst nach Rückfrage mit dem Text, und nur den Kommentar', async () => {
    const { fixture, firebase } = await revoked();
    clickByText(fixture, `${CHECK} li button`, 'Kommentar entfernen');
    await settle(fixture);
    expect(text(q(fixture, DIALOG))).toContain('„Hat Pfeiffersches Drüsenfieber“');
    clickByText(fixture, `${DIALOG} button`, 'Abbrechen');
    await settle(fixture);
    expect(firebase.ratings.ratings.get('e1')?.get('p2')).toEqual(stored);

    await confirmRemoval(fixture);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, 'tk-health-reasons-task'))).toContain('keine Gründe in Bewertungen oder Absagen gespeichert. Ältere Saisons sind nicht geprüft.');
    });
    expect(firebase.ratings.ratings.get('e1')?.get('p2')).toEqual({ ...stored, note: '' });
    expect(firebase.calls.some((call) => call.startsWith('saveRating'))).toBe(false);
  });

  it('Speichern schlägt fehl: Eintrag bleibt, Meldung steht da, erneuter Versuch klappt', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { fixture, firebase } = await revoked();
    firebase.ratings.saveRatingError = { code: 'unavailable' };
    await confirmRemoval(fixture);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, `${DIALOG} [role=alert]`))).toContain('Nicht entfernt.');
    });
    expect(text(q(fixture, `${CHECK} ul`))).toContain('Hat Pfeiffersches Drüsenfieber');
    expect(firebase.ratings.ratings.get('e1')?.get('p2')).toEqual(stored);

    firebase.ratings.saveRatingError = null;
    clickByText(fixture, `${DIALOG} button`, 'Kommentar entfernen');
    await vi.waitFor(() => expect(firebase.ratings.ratings.get('e1')?.get('p2')?.['note']).toBe(''));
  });

  it('inzwischen geänderter Kommentar wird nicht entfernt', async () => {
    const { fixture, firebase } = await revoked();
    clickByText(fixture, `${CHECK} li button`, 'Kommentar entfernen');
    await settle(fixture);
    firebase.ratings.ratings.get('e1')?.set('p2', { ...stored, note: 'Neuer Text eines zweiten Trainers' });
    clickByText(fixture, `${DIALOG} button`, 'Kommentar entfernen');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, `${DIALOG} [role=alert]`))).toContain('inzwischen geändert');
    });
    expect(firebase.ratings.ratings.get('e1')?.get('p2')?.['note']).toBe('Neuer Text eines zweiten Trainers');
  });

  it('viele Einträge: der Rest ist auf Abruf erreichbar', async () => {
    const ids = Array.from({ length: 10 }, (_, index) => `x${index}`);
    const context = await renderProfile({
      view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      setup: (fb) => {
        for (const id of ids) {
          fb.events.events.set(id, { type: 'Training', title: `Training ${id}`, date: '2026-08-01' });
          fb.ratings.ratings.set(id, new Map([['p2', { ...stored }]]));
        }
      },
    });
    const { fixture } = context;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, CHECK))).toContain('Bitte prüfen (10)');
    });
    expect(qa(fixture, `${CHECK} li`)).toHaveLength(8);
    clickByText(fixture, `${CHECK} button`, 'Alle 10 anzeigen');
    await settle(fixture);
    expect(qa(fixture, `${CHECK} li`)).toHaveLength(10);
  });
});
