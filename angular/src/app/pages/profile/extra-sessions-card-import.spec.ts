import { otherReads, render, secondTeam, stored, text, toggle } from './testing/extra-sessions-fixture';

/**
 * Einheiten außerhalb des Teams: Kurzansicht, Hilfe und die Übernahme aus dem eigenen anderen Team (SCRUM-274), die
 * erst beim Öffnen sucht (SCRUM-555).
 */
describe('ExtraSessionsCard: Kurzansicht und Übernahme', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T12:00:00+01:00'));
  });
  afterEach(() => vi.useRealTimers());

  it('Kurzansicht: Status, Hauptaktion, zugeklappte Übernahme ohne Erklärabsatz und ohne Lesezugriff auf andere Teams', async () => {
    const { firebase, root, settle } = await render('player', { mutate: secondTeam });
    await settle(() => expect(root.querySelector('[data-testid="xs-add"]')).not.toBeNull());
    expect(text(root.querySelector('tk-section-head .status'))).toBe('Noch keine Einheit eingetragen');
    expect(root.querySelector('[data-testid="xs-add"]')!.getAttribute('data-variant')).toBe('primary');
    // Erst die Hauptaktion, dann die Nebenaktion.
    expect(root.querySelector('[data-testid="xs-add"]')!.compareDocumentPosition(toggle(root)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(text(toggle(root))).toBe('Aus anderem Team übernehmen');
    expect(toggle(root).getAttribute('aria-expanded')).toBe('false');
    // Außerhalb des Hilfedialogs steht nichts zu zweitem Team, Übernahmefeldern oder Formel.
    const visible = root.cloneNode(true) as HTMLElement;
    visible.querySelectorAll('tk-dialog').forEach((dialog) => dialog.remove());
    expect(text(visible)).not.toMatch(/zweiten Team|Übernommen werden|Anstrengung|Belastung =/);
    expect(otherReads(firebase)).toEqual([]);
    expect(firebase.teams.calls.filter((call) => call.startsWith('memberships:'))).toEqual([]);
  });

  it('Hilfe: „?“ erklärt Einheiten, Formel und die Übernahme', async () => {
    const { root, settle } = await render('player');
    await settle(() => expect(root.querySelector('[data-testid="xs-add"]')).not.toBeNull());
    const help = root.querySelector<HTMLButtonElement>('[data-testid="xs-info"] > .trigger')!;
    expect(help.getAttribute('aria-label')).toContain('Einheiten außerhalb des Teams');
    help.click();
    await settle(() => expect(help.getAttribute('aria-expanded')).toBe('true'));
    const body = text(root.querySelector('[data-testid="xs-info"] .body'));
    expect(body).toContain('Belastung = echte Minuten × Anstrengung');
    expect(body).toContain('Geht nur, wenn du mit diesem Zugang auch in einem zweiten Team');
    expect(body).toContain('keine Noten, keine Notizen');
  });

  it('Spieler übernimmt eine Einheit aus seinem anderen TeamKompass-Team – erst beim Öffnen gesucht, einmal, mit Ursprung', async () => {
    const { firebase, root, settle } = await render('player', { mutate: secondTeam });
    await settle(() => expect(root.querySelector('[data-testid="xs-import"]')).not.toBeNull());
    expect(otherReads(firebase)).toEqual([]);
    toggle(root).click();
    await settle(() => expect(root.querySelectorAll('.xs-candidates li')).toHaveLength(1));
    expect(toggle(root).getAttribute('aria-expanded')).toBe('true');
    expect(otherReads(firebase)).toEqual(['other:U19:q1:2026-12-03']);
    // Vor dem Übernehmen sichtbar, was übernommen wird.
    expect(text(root.querySelector('[data-testid="xs-takes"]'))).toBe('Übernommen werden nur Datum, Art, Minuten und Anstrengung – keine Noten, keine Notizen.');
    expect(text(root.querySelector('.xs-candidates li'))).toContain('60 Min. · Anstrengung 8 (eigene Angabe) = 480');
    root.querySelector<HTMLButtonElement>('.xs-candidates button')!.click();
    await settle(() => expect(text(root.querySelector('.xs-candidates li'))).toContain('übernommen'));
    expect(firebase.extraSessions.docs.get('p1')!.get('U19__g1')).toMatchObject({ originTeamId: 'U19', originEventId: 'g1', setting: 'second-team', minutes: 60, exertion: 8, by: 'player' });
    expect(text(root.querySelector('.xs-list li'))).toContain('übernommen aus dem anderen TeamKompass-Team');
    // Zuklappen und wieder öffnen liest nicht noch einmal.
    toggle(root).click();
    await settle(() => expect(root.querySelector('.xs-candidates')).toBeNull());
    toggle(root).click();
    await settle(() => expect(root.querySelector('.xs-candidates')).not.toBeNull());
    expect(otherReads(firebase)).toHaveLength(1);
  });

  it('Suche ohne Treffer: Zeitraum, manueller Eintrag, keine Aussage über ein zweites Team; Eltern-Ansprache', async () => {
    const { root, settle } = await render('parent', {
      mutate: (f) => {
        f.teams.memberships.set('u1', [{ teamId: 'U14', role: 'parent', playerId: 'p1', expiresAt: null }]);
      },
    });
    await settle(() => expect(root.querySelector('[data-testid="xs-import"]')).not.toBeNull());
    toggle(root).click();
    await settle(() => expect(text(root.querySelector('[data-testid="xs-none"]'))).toBe('Keine passenden Termine gefunden (letzte 14 Tage).'));
    expect(text(root.querySelector('[data-testid="xs-import"]'))).toContain('wenn dein Kind mit diesem Zugang');
    root.querySelector<HTMLButtonElement>('[data-testid="xs-add-manual"]')!.click();
    await settle(() => expect(root.querySelector('[data-testid="xs-form"]')).not.toBeNull());
    expect(text(root.querySelector('[data-testid="xs-form"]'))).toContain('Freiwillig. Das Trainerteam sieht den Eintrag');
  });

  it('Fehler beim Suchen und Übernehmen: benannt, nicht als „keine Termine“, mit nächstem Schritt', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { firebase, root, settle } = await render('player', { mutate: secondTeam });
    await settle(() => expect(root.querySelector('[data-testid="xs-import"]')).not.toBeNull());
    const read = vi.spyOn(firebase.extraSessions, 'readOtherTeam').mockRejectedValueOnce({ code: 'unavailable' });
    toggle(root).click();
    await settle(() => expect(text(root.querySelector('[data-testid="xs-import"] [role="alert"]'))).toContain('konnten nicht geladen werden'));
    expect(root.querySelector('[data-testid="xs-none"]')).toBeNull();
    root.querySelector<HTMLButtonElement>('[data-testid="xs-search-again"]')!.click();
    await settle(() => expect(root.querySelectorAll('.xs-candidates li')).toHaveLength(1));
    expect(read).toHaveBeenCalledTimes(2);
    firebase.extraSessions.saveError = { code: 'unavailable' };
    root.querySelector<HTMLButtonElement>('.xs-candidates button')!.click();
    await settle(() => expect(text(root.querySelector('[data-testid="xs-take-error"]'))).toContain('Übernehmen hat nicht geklappt'));
    expect(text(root.querySelector('.xs-candidates button'))).toBe('Übernehmen');
  });

  it('Suchen und Speichern laufen: Rückmeldung an der Aktion, kein zweites Auslösen', async () => {
    const { firebase, root, settle, service } = await render('player', { mutate: secondTeam });
    await settle(() => expect(root.querySelector('[data-testid="xs-import"]')).not.toBeNull());
    let finish!: () => void;
    const original = firebase.extraSessions.readOtherTeam.bind(firebase.extraSessions);
    const read = vi.spyOn(firebase.extraSessions, 'readOtherTeam').mockImplementation(async (...args) => {
      await new Promise<void>((done) => (finish = done));
      return original(...args);
    });
    toggle(root).click();
    await settle(() => expect(text(root.querySelector('[data-testid="xs-import"]'))).toContain('Termine werden gesucht'));
    toggle(root).click();
    await settle(() => expect(toggle(root).getAttribute('aria-expanded')).toBe('false'));
    toggle(root).click();
    await settle(() => expect(read).toHaveBeenCalledTimes(1));
    finish();
    await settle(() => expect(root.querySelector('.xs-candidates')).not.toBeNull());

    const save = vi.spyOn(service, 'importCandidate');
    let store!: () => void;
    const create = firebase.extraSessions.createExtraSession.bind(firebase.extraSessions);
    vi.spyOn(firebase.extraSessions, 'createExtraSession').mockImplementation(async (...args) => {
      await new Promise<void>((done) => (store = done));
      return create(...args);
    });
    const take = root.querySelector<HTMLButtonElement>('.xs-candidates button')!;
    take.click();
    await settle(() => expect(text(take)).toBe('Wird übernommen …'));
    take.click();
    expect(save).toHaveBeenCalledTimes(1);
    store();
    await settle(() => expect(text(root.querySelector('.xs-candidates li'))).toContain('übernommen'));
  });

  it('Löschen schlägt fehl: der Eintrag bleibt und der Fehler steht in der Karte', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { firebase, root, settle } = await render('trainer', { mutate: (f) => f.extraSessions.set('p1', 'a1', stored()) });
    await settle(() => expect(root.querySelectorAll('.xs-list li')).toHaveLength(1));
    firebase.extraSessions.saveError = { code: 'unavailable' };
    const remove = () => root.querySelectorAll<HTMLButtonElement>('.xs-list button')[1];
    remove().click();
    await settle(() => expect(text(remove())).toBe('Wirklich löschen?'));
    remove().click();
    await settle(() => expect(text(root.querySelector('[data-testid="xs-remove-error"]'))).toContain('Löschen hat nicht geklappt'));
    expect(root.querySelectorAll('.xs-list li')).toHaveLength(1);
  });

  it('Zurücksetzen des Dienstes klappt die Übernahme zu und verwirft Fehler, ohne selbst neu zu suchen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { firebase, root, settle, service } = await render('player', {
      mutate: (f) => {
        secondTeam(f);
        f.extraSessions.set('p1', 'a1', stored({ by: 'player', byUid: 'u1' }));
      },
    });
    await settle(() => expect(root.querySelector('[data-testid="xs-import"]')).not.toBeNull());
    toggle(root).click();
    await settle(() => expect(root.querySelector('.xs-candidates button')).not.toBeNull());
    firebase.extraSessions.saveError = { code: 'unavailable' };
    root.querySelector<HTMLButtonElement>('.xs-candidates button')!.click();
    await settle(() => expect(root.querySelector('[data-testid="xs-take-error"]')).not.toBeNull());
    const remove = () => root.querySelectorAll<HTMLButtonElement>('.xs-list button')[1];
    remove().click();
    await settle(() => expect(text(remove())).toBe('Wirklich löschen?'));
    remove().click();
    await settle(() => expect(root.querySelector('[data-testid="xs-remove-error"]')).not.toBeNull());

    service.retry();
    await settle(() => expect(root.querySelectorAll('.xs-list li')).toHaveLength(1));
    expect(toggle(root).getAttribute('aria-expanded')).toBe('false');
    expect(root.querySelector('.xs-import-body')).toBeNull();
    expect(root.querySelector('[data-testid="xs-remove-error"]')).toBeNull();
    expect(otherReads(firebase)).toHaveLength(1);
    // Erst der nächste Tipp sucht wieder; der alte Fehler ist weg.
    toggle(root).click();
    await settle(() => expect(root.querySelector('.xs-candidates')).not.toBeNull());
    expect(otherReads(firebase)).toHaveLength(2);
    expect(root.querySelector('[data-testid="xs-take-error"]')).toBeNull();
  });
});
