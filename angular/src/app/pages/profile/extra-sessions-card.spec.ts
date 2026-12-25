import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { playerFromDoc } from '../../core/player/player';
import { CurrentTeam } from '../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { ExtraSessionsCard } from './extra-sessions-card';
import { fill, otherReads, render, secondTeam, stored, text } from './testing/extra-sessions-fixture';

/**
 * Einheiten außerhalb des Teams (SCRUM-274): Eintragen, Korrigieren, Löschen, Doppelerfassungen, Einwilligung und
 * Ladefehler. Kurzansicht und Übernahme: extra-sessions-card-import.spec.ts.
 * Rechte je Rolle prüfen zusätzlich die Regeln (tests/rules/extra-sessions.test.mjs).
 */
describe('ExtraSessionsCard', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T12:00:00+01:00'));
  });
  afterEach(() => vi.useRealTimers());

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
