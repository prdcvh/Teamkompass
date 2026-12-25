import { TestBed } from '@angular/core/testing';
import { ExtraSessionsService } from '../../core/analysis/extra-sessions.service';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { type Player, playerFromDoc } from '../../core/player/player';
import { CurrentTeam } from '../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { ExtraSessionsCard } from './extra-sessions-card';

/**
 * Einheiten außerhalb des Teams (SCRUM-274): Eintragen, Korrigieren, Löschen, Doppelerfassungen, Einwilligung und die
 * Übernahme aus dem eigenen anderen Team. Kurzansicht, Hilfe und die erst beim Öffnen suchende Übernahme (SCRUM-555). Rechte je Rolle prüfen zusätzlich die Regeln (tests/rules/extra-sessions.test.mjs).
 */
describe('ExtraSessionsCard', () => {
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const stored = (extra: Record<string, unknown> = {}) => ({
    playerId: 'p1', date: '2026-12-14', kind: 'match', minutes: 60, exertion: 8, setting: 'selection',
    originTeamId: null, originEventId: null, by: 'trainer', byUid: 'coach', createdAt: new Date('2026-12-14T20:00:00Z'), updatedAt: new Date('2026-12-14T20:00:00Z'), ...extra,
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T12:00:00+01:00'));
  });
  afterEach(() => vi.useRealTimers());

  async function render(role: Role, options: { player?: Partial<Record<string, unknown>>; mutate?: (firebase: FakeFirebase) => void } = {}) {
    const firebase = new FakeFirebase();
    options.mutate?.(firebase);
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    const session = TestBed.inject(SessionService);
    session.role.set(role);
    session.uid.set(role === 'trainer' ? 'coach' : 'u1');
    session.playerId.set(role === 'player' || role === 'parent' ? 'p1' : null);
    TestBed.inject(CurrentTeam).id.set('U14');
    const player: Player = playerFromDoc('p1', { name: 'Mila', number: 7, birthdate: '2012-03-01', consentStatus: 'granted', ...options.player });
    const service = TestBed.inject(ExtraSessionsService);
    service.start('p1');
    const fixture = TestBed.createComponent(ExtraSessionsCard);
    fixture.componentRef.setInput('player', player);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async (check: () => void) =>
      vi.waitFor(() => {
        TestBed.tick();
        fixture.detectChanges();
        check();
      });
    await settle(() => expect(root.querySelector('[data-testid="extra-sessions"]')).not.toBeNull());
    return { firebase, fixture, root, settle, service };
  }

  function fill(root: HTMLElement, values: { date?: string; kind?: string; setting?: string; minutes?: string; exertion?: number }) {
    const form = root.querySelector<HTMLFormElement>('[data-testid="xs-form"]')!;
    const set = (name: string, value: string) => {
      const field = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
      if (field) field.value = value;
    };
    if (values.date !== undefined) set('date', values.date);
    if (values.kind !== undefined) set('kind', values.kind);
    if (values.setting !== undefined) set('setting', values.setting);
    if (values.minutes !== undefined) set('minutes', values.minutes);
    if (values.exertion !== undefined) form.querySelector<HTMLInputElement>(`input[name="exertion"][value="${values.exertion}"]`)!.click();
    form.dispatchEvent(new Event('submit', { cancelable: true }));
  }

  it('Trainer trägt ein Spiel ein: 60 Minuten × Anstrengung 8 = 480, Autor Trainerteam', async () => {
    const { firebase, root, settle } = await render('trainer');
    expect(text(root.querySelector('tk-section-head .status'))).toContain('Noch keine Einheit');
    root.querySelector<HTMLButtonElement>('[data-testid="xs-add"]')!.click();
    await settle(() => expect(root.querySelector('[data-testid="xs-form"]')).not.toBeNull());
    fill(root, { date: '2026-12-14', kind: 'match', setting: 'selection', minutes: '60', exertion: 8 });
    await settle(() => expect(root.querySelectorAll('.xs-list li')).toHaveLength(1));
    const [saved] = [...firebase.extraSessions.docs.get('p1')!.values()];
    expect(saved).toMatchObject({ playerId: 'p1', date: '2026-12-14', kind: 'match', minutes: 60, exertion: 8, setting: 'selection', by: 'trainer', byUid: 'coach', originTeamId: null });
    expect(Object.keys(saved)).not.toContain('note');
    expect(text(root.querySelector('.xs-list li'))).toContain('60 Min. · sehr anstrengend (8/10)');
    expect(text(root.querySelector('.xs-list li'))).toContain('eingetragen von: Trainerteam');
    // Die Rechnung steht zugeklappt darunter.
    expect(root.querySelector('.xs-list li')!.textContent).not.toContain('×');
    expect(root.querySelector<HTMLElement>('[data-testid="xs-calc"] .panel')!.hidden).toBe(true);
    expect(text(root.querySelector('[data-testid="xs-calc"]'))).toContain('60 Min. × Anstrengung 8 = 480');
  });

  it('prüft die Eingabe: ohne Minuten oder in der Zukunft wird nichts gespeichert', async () => {
    const { firebase, root, settle } = await render('trainer');
    root.querySelector<HTMLButtonElement>('[data-testid="xs-add"]')!.click();
    await settle(() => expect(root.querySelector('[data-testid="xs-form"]')).not.toBeNull());
    fill(root, { minutes: '', exertion: 6 });
    await settle(() => expect(text(root.querySelector('[data-testid="xs-error"]'))).toContain('echten Minuten'));
    fill(root, { date: '2026-12-20', minutes: '60' });
    await settle(() => expect(text(root.querySelector('[data-testid="xs-error"]'))).toContain('schon stattgefunden'));
    expect(firebase.extraSessions.calls.filter((call) => call.startsWith('create'))).toEqual([]);
  });

  it('Korrigieren und Löschen aktualisieren die Liste', async () => {
    const { firebase, root, settle } = await render('trainer', { mutate: (f) => f.extraSessions.set('p1', 'a1', stored()) });
    await settle(() => expect(root.querySelectorAll('.xs-list li')).toHaveLength(1));
    const button = (label: string) => [...root.querySelectorAll<HTMLButtonElement>('.xs-list button')].find((entry) => text(entry).startsWith(label))!;
    button('Korrigieren').click();
    await settle(() => expect(root.querySelector('[data-testid="xs-form"]')).not.toBeNull());
    fill(root, { minutes: '90' });
    await settle(() => expect(text(root.querySelector('[data-testid="xs-calc"]'))).toContain('90 Min. × Anstrengung 8 = 720'));
    expect(text(root.querySelector('.xs-list li'))).toContain('90 Min.');
    expect(firebase.extraSessions.calls).toContain('update:p1:a1');
    button('Löschen').click();
    await settle(() => expect(text(button('Wirklich'))).toBe('Wirklich löschen?'));
    button('Wirklich').click();
    await settle(() => expect(text(root.querySelector('tk-section-head .status'))).toContain('Noch keine Einheit'));
    expect(firebase.extraSessions.docs.get('p1')!.size).toBe(0);
  });

  it('Spieler: trägt selbst ein, ändert aber keine Einträge des Trainerteams; Doppelerfassung zählt einmal', async () => {
    const { firebase, root, settle } = await render('player', {
      mutate: (f) => {
        f.extraSessions.set('p1', 'vomTrainer', stored());
        f.extraSessions.set('p1', 'vomSpieler', stored({ by: 'player', byUid: 'u1', updatedAt: new Date('2026-12-15T08:00:00Z') }));
      },
    });
    await settle(() => expect(root.querySelectorAll('.xs-list li')).toHaveLength(2));
    const items = [...root.querySelectorAll('.xs-list li')];
    const own = items.find((item) => text(item).includes('Spieler'))!;
    const coach = items.find((item) => text(item).includes('Trainerteam'))!;
    expect(own.querySelectorAll('button')).toHaveLength(2);
    expect(coach.querySelectorAll('button')).toHaveLength(0);
    // Gleicher Tag, Art und Rahmen: nur einer zählt (der zuletzt geänderte), der andere ist markiert.
    expect(root.querySelectorAll('[data-testid="xs-duplicate"]')).toHaveLength(1);
    expect(text(coach.querySelector('[data-testid="xs-duplicate"]'))).toContain('Zählt nicht doppelt');
    root.querySelector<HTMLButtonElement>('[data-testid="xs-add"]')!.click();
    await settle(() => expect(root.querySelector('[data-testid="xs-form"]')).not.toBeNull());
    fill(root, { date: '2026-12-15', kind: 'training', setting: 'school', minutes: '45', exertion: 5 });
    await settle(() => expect(root.querySelectorAll('.xs-list li')).toHaveLength(3));
    expect([...firebase.extraSessions.docs.get('p1')!.values()].at(-1)).toMatchObject({ by: 'player', byUid: 'u1', setting: 'school' });
  });

  it('Eltern: Frage nennt das Kind', async () => {
    const { root, settle } = await render('parent');
    root.querySelector<HTMLButtonElement>('[data-testid="xs-add"]')!.click();
    await settle(() => expect(text(root.querySelector('[data-testid="xs-form"]'))).toContain('Wie anstrengend war die Einheit für Mila?'));
  });

  it('Einwilligung widerrufen: keine Anzeige und kein Eintragen; der Trainer kann vorhandene Einträge nur löschen', async () => {
    const { firebase, root, settle } = await render('trainer', { player: { consentStatus: 'revoked' }, mutate: (f) => f.extraSessions.set('p1', 'a1', stored()) });
    await settle(() => expect(root.querySelector('[data-testid="xs-remove-all"]')).not.toBeNull());
    expect(text(root)).toContain('Die Einwilligung ist widerrufen');
    expect(root.querySelector('.xs-list')).toBeNull();
    expect(root.querySelector('[data-testid="xs-add"]')).toBeNull();
    expect(root.querySelector('[data-testid="xs-import"]')).toBeNull();
    root.querySelector<HTMLButtonElement>('[data-testid="xs-remove-all"]')!.click();
    await settle(() => expect(text(root.querySelector('[data-testid="xs-remove-all"]'))).toContain('Wirklich alle 1'));
    root.querySelector<HTMLButtonElement>('[data-testid="xs-remove-all"]')!.click();
    await settle(() => expect(root.querySelector('[data-testid="xs-remove-all"]')).toBeNull());
    expect(firebase.extraSessions.docs.get('p1')!.size).toBe(0);
  });

  it('Fremder Verein ohne dokumentierte Einwilligung: nichts eintragen', async () => {
    const { root, settle } = await render('trainer', { player: { consentStatus: 'pending' } });
    TestBed.inject(CurrentTeam).id.set('FREMD');
    await settle(() => expect(root.querySelector('[data-testid="xs-locked"]')).not.toBeNull());
    expect(root.querySelector('[data-testid="xs-add"]')).toBeNull();
  });

  it('Spieler ohne Einwilligung bzw. mit widerrufener: weder Eintragen noch Übernahme', async () => {
    for (const [consentStatus, hint] of [['pending', 'xs-locked'], ['revoked', 'xs-revoked']] as const) {
      TestBed.resetTestingModule();
      const { firebase, root, settle } = await render('player', { player: { consentStatus }, mutate: secondTeam });
      TestBed.inject(CurrentTeam).id.set('FREMD');
      await settle(() => expect(root.querySelector(`[data-testid="${hint}"]`)).not.toBeNull());
      expect(root.querySelector('[data-testid="xs-add"]')).toBeNull();
      expect(root.querySelector('[data-testid="xs-import"]')).toBeNull();
      expect(otherReads(firebase)).toEqual([]);
    }
  });

  it('Nicht lesbar: sagt, dass nur die Termine dieses Teams zählen', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { root, settle } = await render('trainer', { mutate: (f) => f.extraSessions.watchErrors.set('p1', { code: 'permission-denied' }) });
    await settle(() => expect(text(root.querySelector('[data-testid="xs-failed"]'))).toContain('nur die Termine dieses Teams'));
    // Ein Ladefehler sieht nie wie „nichts eingetragen“ aus.
    expect(root.querySelector('tk-section-head .status')).toBeNull();
    expect(root.querySelector('[data-testid="xs-add"]')).toBeNull();
  });

  it('nach einem Ladefehler lädt „Erneut versuchen“ die Einträge', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { firebase, root, settle } = await render('player', {
      mutate: (f) => {
        f.extraSessions.watchErrors.set('p1', { code: 'unavailable' });
        f.extraSessions.set('p1', 'a1', stored({ by: 'player', byUid: 'u1' }));
      },
    });
    await settle(() => expect(root.querySelector('[data-testid="xs-retry"]')).not.toBeNull());
    firebase.extraSessions.watchErrors.delete('p1');
    root.querySelector<HTMLButtonElement>('[data-testid="xs-retry"]')!.click();
    await settle(() => expect(root.querySelectorAll('.xs-list li')).toHaveLength(1));
    expect(root.querySelector('[data-testid="xs-failed"]')).toBeNull();
  });

  /** Zweites Team U19 (mit einem Spiel vorgestern) und ein abgelaufener Zugang, der nie gelesen wird. */
  const secondTeam = (f: FakeFirebase) => {
    f.teams.memberships.set('u1', [
      { teamId: 'U14', role: 'player', playerId: 'p1', expiresAt: null },
      { teamId: 'U19', role: 'player', playerId: 'q1', expiresAt: null },
      { teamId: 'ALT', role: 'player', playerId: 'q2', expiresAt: new Date('2026-01-01') },
    ]);
    f.extraSessions.otherTeams.set('U19', {
      events: [{ id: 'g1', data: { type: 'Spiel', title: 'Spiel', date: '2026-12-14', exertion: 6, matchDuration: 80 } }],
      values: new Map([['g1', { attendance: 'present', minutes: 60 }]]),
      selfReports: new Map([['g1', { exertion: 8, date: '2026-12-14' }]]),
    });
  };
  const toggle = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid="xs-import"] > .toggle')!;
  const otherReads = (firebase: FakeFirebase) => firebase.extraSessions.calls.filter((call) => call.startsWith('other:'));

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

  it('Trainer bekommt keine Übernahme aus anderen Teams angeboten', async () => {
    const { root } = await render('trainer');
    expect(root.querySelector('[data-testid="xs-import"]')).toBeNull();
  });

  it('Medizin und Scout sehen den Abschnitt nicht', async () => {
    for (const role of ['physio', 'scout'] as const) {
      TestBed.resetTestingModule();
      const firebase = new FakeFirebase();
      TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
      TestBed.inject(SessionService).role.set(role);
      const fixture = TestBed.createComponent(ExtraSessionsCard);
      fixture.componentRef.setInput('player', playerFromDoc('p1', { name: 'Mila', consentStatus: 'granted' }));
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid="extra-sessions"]')).toBeNull();
    }
  });
});
