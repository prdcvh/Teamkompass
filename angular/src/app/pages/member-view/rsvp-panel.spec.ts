import { TestBed } from '@angular/core/testing';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { addDays, todayIso } from '../../core/shared/dates';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { RsvpPanel } from './rsvp-panel';

describe('RsvpPanel: Nächste Termine (SCRUM-205)', () => {
  afterEach(() => vi.restoreAllMocks());
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  async function render(role: Role, playerId: string | null = 'p1', extra = false) {
    const firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type: 'Training', title: 'Training morgen', date: addDays(todayIso(), 1), startTime: '17:30' });
    firebase.events.events.set('alt', { type: 'Training', title: 'Training gestern', date: addDays(todayIso(), -1) });
    if (extra) {
      // Sicher nach dieser Woche, egal an welchem Wochentag der Test läuft.
      firebase.events.events.set('spaet', { type: 'Spiel', title: 'Spiel später', date: addDays(todayIso(), 10) });
      firebase.events.events.set('spaeter', { type: 'Training', title: 'Training noch später', date: addDays(todayIso(), 16) });
    }
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    const session = TestBed.inject(SessionService);
    session.role.set(role);
    session.playerId.set(playerId);
    const fixture = TestBed.createComponent(RsvpPanel);
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, root, firebase };
  }

  type Rendered = Awaited<ReturnType<typeof render>>;
  async function until({ fixture }: Rendered, check: () => void) {
    await vi.waitFor(() => {
      TestBed.tick();
      fixture.detectChanges();
      check();
    });
  }
  const item = (root: HTMLElement, id = 'e1') => root.querySelector<HTMLElement>(`[data-event="${id}"]`)!;
  const thumb = (root: HTMLElement, answer: 'yes' | 'no', id = 'e1') => item(root, id).querySelector<HTMLButtonElement>(`.rsvp-actions button[value="${answer}"]`)!;
  const reason = (root: HTMLElement, id = 'e1') => item(root, id).querySelector<HTMLInputElement>('input[name="reason"]');
  const stored = (firebase: FakeFirebase, id = 'e1') => firebase.rsvp.responses.get(id)?.get('p1');
  const button = (root: HTMLElement, label: string, id = 'e1') => [...item(root, id).querySelectorAll('button')].find((entry) => text(entry) === label);

  it('offen: großer Stand in Worten mit Zeichen, zwei Daumen mit Namen, kein Grund und keine Hinweistexte', async () => {
    const view = await render('player');
    const { root } = view;
    await until(view, () => expect(root.querySelectorAll('.rsvp-item')).toHaveLength(1));
    expect(text(item(root).querySelector('strong'))).toBe('Training morgen');
    expect(text(item(root).querySelector('tk-chip'))).toBe('Noch offen');
    expect(item(root).querySelector('tk-chip tk-icon')?.getAttribute('data-icon')).toBe('question');
    expect([...item(root).querySelectorAll('.rsvp-actions tk-icon')].map((icon) => icon.getAttribute('data-icon'))).toEqual(['thumb-up', 'thumb-down']);
    expect([...item(root).querySelectorAll('.rsvp-actions button')].map((entry) => entry.getAttribute('aria-label'))).toEqual(['Ich bin dabei: Training morgen', 'Ich kann nicht: Training morgen']);
    expect([...item(root).querySelectorAll('.rsvp-actions button')].map((entry) => entry.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
    expect(item(root).querySelector('input, label')).toBeNull();
    expect(text(root)).not.toContain('Sag dem Trainerteam');
    expect(text(root)).not.toContain('Diese Woche keine Termine');
    // Jeder Termin ist eine eigene Karte.
    expect(item(root).closest('tk-card')!.querySelectorAll('.rsvp-item')).toHaveLength(1);
  });

  it('Daumen hoch: sofort gespeichert und markiert, weiterhin kein Grund', async () => {
    const view = await render('player');
    const { root, firebase } = view;
    await until(view, () => expect(root.querySelector('.rsvp-item')).not.toBeNull());
    thumb(root, 'yes').click();
    await vi.waitFor(() => expect(stored(firebase)).toMatchObject({ status: 'yes', reason: '', by: 'player' }));
    await until(view, () => expect(text(item(root).querySelector('tk-chip'))).toBe('Zugesagt'));
    expect(thumb(root, 'yes').getAttribute('aria-pressed')).toBe('true');
    expect(item(root).querySelector('tk-chip tk-icon')?.getAttribute('data-icon')).toBe('check');
    expect(reason(root)).toBeNull();
    expect(button(root, 'Grund angeben')).toBeUndefined();
  });

  it('Daumen runter: Absage gilt sofort ohne Grund; das Feld öffnet sich, „Fertig“ speichert den Grund', async () => {
    const view = await render('player');
    const { root, firebase } = view;
    await until(view, () => expect(root.querySelector('.rsvp-item')).not.toBeNull());
    thumb(root, 'no').click();
    await vi.waitFor(() => expect(stored(firebase)).toMatchObject({ status: 'no', reason: '' }));
    await until(view, () => expect(reason(root)).not.toBeNull());
    expect(text(item(root).querySelector('tk-chip'))).toBe('Abgesagt');
    expect(reason(root)!.getAttribute('aria-label')).toBe('Grund bei Absage: Training morgen');
    reason(root)!.value = '  Familienfeier ';
    button(root, 'Fertig')!.click();
    await vi.waitFor(() => expect(stored(firebase)).toMatchObject({ status: 'no', reason: 'Familienfeier', by: 'player' }));
    await until(view, () => expect(reason(root)).toBeNull());
    expect(text(item(root).querySelector('.rsvp-reason p'))).toBe('Grund: Familienfeier');
    // Erneut öffnen: der gespeicherte Grund steht im Feld.
    button(root, 'Grund ändern')!.click();
    view.fixture.detectChanges();
    expect(reason(root)!.value).toBe('Familienfeier');
  });

  it('„Überspringen“: die Absage bleibt ohne Grund, nichts wird noch einmal gespeichert', async () => {
    const view = await render('player');
    const { root, firebase } = view;
    await until(view, () => expect(root.querySelector('.rsvp-item')).not.toBeNull());
    thumb(root, 'no').click();
    await until(view, () => expect(reason(root)).not.toBeNull());
    reason(root)!.value = 'doch nicht';
    const writes = firebase.calls.length;
    button(root, 'Überspringen')!.click();
    view.fixture.detectChanges();
    expect(reason(root)).toBeNull();
    expect(firebase.calls).toHaveLength(writes);
    expect(stored(firebase)).toMatchObject({ status: 'no', reason: '' });
    expect(button(root, 'Grund angeben')).toBeDefined();
  });

  it('Wechsel zurück zur Zusage: Feld und Grund verschwinden; erneute Absage beginnt ohne Grund', async () => {
    const view = await render('player');
    const { root, firebase } = view;
    firebase.rsvp.set('e1', 'p1', { playerId: 'p1', status: 'no', reason: 'Familienfeier', by: 'player' });
    await until(view, () => expect(text(item(root).querySelector('.rsvp-reason p'))).toBe('Grund: Familienfeier'));
    thumb(root, 'yes').click();
    await until(view, () => expect(text(item(root).querySelector('tk-chip'))).toBe('Zugesagt'));
    expect(item(root).querySelector('.rsvp-reason, .rsvp-form')).toBeNull();
    expect(stored(firebase)).toMatchObject({ status: 'yes', reason: '' });
    thumb(root, 'no').click();
    await until(view, () => expect(reason(root)?.value).toBe(''));
  });

  it('SCRUM-401/329: mehrere Termine – erst diese Woche, jede Aktion trifft ihren Termin', async () => {
    const view = await render('player', 'p1', true);
    const { root, firebase } = view;
    const more = () => root.querySelector<HTMLButtonElement>('.rsvp-more');
    const titles = () => [...root.querySelectorAll('.rsvp-item strong')].map(text);
    await until(view, () => expect(titles()).toEqual(['Training morgen']));
    expect(text(more())).toBe('Weitere Termine anzeigen (2)');
    more()!.click();
    view.fixture.detectChanges();
    expect(titles()).toEqual(['Training morgen', 'Spiel später', 'Training noch später']);
    expect(root.querySelectorAll('.rsvp tk-card')).toHaveLength(3);
    thumb(root, 'no', 'spaet').click();
    await until(view, () => expect(reason(root, 'spaet')).not.toBeNull());
    expect(root.querySelectorAll('input[name="reason"]')).toHaveLength(1);
    reason(root, 'spaet')!.value = 'Klassenfahrt';
    button(root, 'Fertig', 'spaet')!.click();
    await vi.waitFor(() => expect(stored(firebase, 'spaet')).toMatchObject({ status: 'no', reason: 'Klassenfahrt' }));
    expect(stored(firebase, 'e1')).toBeUndefined();
    expect(stored(firebase, 'spaeter')).toBeUndefined();
    expect(text(item(root).querySelector('tk-chip'))).toBe('Noch offen');
    thumb(root, 'yes', 'spaeter').click();
    await vi.waitFor(() => expect(stored(firebase, 'spaeter')).toMatchObject({ status: 'yes' }));
    expect(stored(firebase, 'spaet')).toMatchObject({ status: 'no' });
    more()!.click();
    view.fixture.detectChanges();
    expect(titles()).toEqual(['Training morgen']);
  });

  const pending = (root: HTMLElement, id = 'e1') => text(item(root, id).querySelector('.rsvp-pending'));
  const disabled = (root: HTMLElement) => root.querySelectorAll('button:disabled').length;

  /** Ohne Netz: Gespeichertes ist sofort zu sehen, die Bestätigung kommt erst mit `goOnline()`. */
  async function offline(extra = false) {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = await render('player', 'p1', extra);
    await until(view, () => expect(view.root.querySelector('.rsvp-item')).not.toBeNull());
    if (extra) {
      view.root.querySelector<HTMLButtonElement>('.rsvp-more')!.click();
      view.fixture.detectChanges();
    }
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    view.firebase.rsvp.goOffline();
    return view;
  }

  it('SCRUM-575: ohne Netz bleibt nichts gesperrt – andere Termine beantworten und die Antwort ändern', async () => {
    const view = await offline(true);
    const { root, firebase } = view;
    thumb(root, 'yes').click();
    await until(view, () => expect(pending(root)).toBe('Noch nicht gesendet – wird gespeichert, sobald Netz da ist.'));
    expect(disabled(root)).toBe(0);
    expect(pending(root, 'spaet')).toBe('');
    thumb(root, 'no', 'spaet').click();
    await until(view, () => expect(reason(root, 'spaet')).not.toBeNull());
    reason(root, 'spaet')!.value = 'Klassenfahrt';
    button(root, 'Fertig', 'spaet')!.click();
    // Das Feld schließt sofort, der Grund steht da.
    await until(view, () => expect(text(item(root, 'spaet').querySelector('.rsvp-reason p'))).toBe('Grund: Klassenfahrt'));
    thumb(root, 'no').click();
    await until(view, () => expect(text(item(root).querySelector('tk-chip'))).toBe('Abgesagt'));

    firebase.rsvp.goOnline();
    await until(view, () => expect(pending(root)).toBe(''));
    expect(stored(firebase)).toMatchObject({ status: 'no', reason: '' });
    expect(stored(firebase, 'spaet')).toMatchObject({ status: 'no', reason: 'Klassenfahrt' });
    expect(root.querySelector('.rsvp-error')).toBeNull();
  });

  it('SCRUM-575: Doppeltipp auf denselben Daumen schreibt nur einmal', async () => {
    const view = await offline();
    const { root, firebase } = view;
    thumb(root, 'no').click();
    thumb(root, 'no').click();
    view.fixture.detectChanges();
    thumb(root, 'no').click();
    expect(firebase.calls.filter((call) => call.startsWith('saveResponse'))).toHaveLength(1);
  });

  it('SCRUM-575: späte Ablehnung – Meldung in der richtigen Karte, Stand zurück', async () => {
    const view = await offline(true);
    const { root, firebase } = view;
    firebase.rsvp.rejectWrite = (eventId) => (eventId === 'spaet' ? { code: 'permission-denied' } : null);
    thumb(root, 'yes').click();
    thumb(root, 'yes', 'spaet').click();
    await until(view, () => expect(text(item(root, 'spaet').querySelector('tk-chip'))).toBe('Zugesagt'));
    firebase.rsvp.goOnline();
    await until(view, () => expect(text(item(root, 'spaet').querySelector('.rsvp-error'))).toContain('Rückmeldung zu „Spiel später“'));
    expect(text(item(root, 'spaet').querySelector('tk-chip'))).toBe('Noch offen');
    expect(item(root).querySelector('.rsvp-error')).toBeNull();
    expect(text(item(root).querySelector('tk-chip'))).toBe('Zugesagt');
    // Eingeklappt: Die Meldung bleibt oben zu sehen.
    root.querySelector<HTMLButtonElement>('.rsvp-more')!.click();
    view.fixture.detectChanges();
    expect(text(root.querySelector('.rsvp > .rsvp-error'))).toContain('„Spiel später“');
  });

  it('SCRUM-575: abgelehnter Grund – die Absage bleibt, das Feld geht mit dem Text wieder auf', async () => {
    const view = await offline();
    const { root, firebase } = view;
    firebase.rsvp.rejectWrite = (_, data) => (data['reason'] ? { code: 'permission-denied' } : null);
    thumb(root, 'no').click();
    await until(view, () => expect(reason(root)).not.toBeNull());
    reason(root)!.value = 'Zahnarzt';
    button(root, 'Fertig')!.click();
    await until(view, () => expect(reason(root)).toBeNull());
    firebase.rsvp.goOnline();
    await until(view, () => expect(reason(root)?.value).toBe('Zahnarzt'));
    expect(text(item(root).querySelector('.rsvp-error'))).toContain('konnte nicht gespeichert werden');
    expect(stored(firebase)).toMatchObject({ status: 'no', reason: '' });
  });

  it('Speichern fehlgeschlagen: Meldung, das Feld bleibt mit dem Text offen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = await render('player');
    const { root, firebase } = view;
    await until(view, () => expect(root.querySelector('.rsvp-item')).not.toBeNull());
    thumb(root, 'no').click();
    await until(view, () => expect(reason(root)).not.toBeNull());
    vi.spyOn(firebase.rsvp, 'saveResponse').mockRejectedValue({ code: 'unavailable' });
    reason(root)!.value = 'Zahnarzt';
    button(root, 'Fertig')!.click();
    await until(view, () => expect(text(root.querySelector('.rsvp-error'))).toContain('konnte nicht gespeichert werden'));
    expect(reason(root)!.value).toBe('Zahnarzt');
  });

  it('Eltern: Daumen „Zusagen“/„Absagen“, Antwort für das eigene Kind', async () => {
    const view = await render('parent');
    const { root, firebase } = view;
    await until(view, () => expect(root.querySelectorAll('.rsvp-actions button')).toHaveLength(2));
    expect([...root.querySelectorAll('.rsvp-actions button')].map((entry) => entry.getAttribute('aria-label'))).toEqual(['Zusagen: Training morgen', 'Absagen: Training morgen']);
    thumb(root, 'yes').click();
    await vi.waitFor(() => expect(stored(firebase)).toMatchObject({ status: 'yes', by: 'parent' }));
  });

  it('Trainer, Medizin, Scout und Zugänge ohne Spieler sehen nichts', async () => {
    for (const [role, playerId] of [['trainer', null], ['physio', null], ['scout', null], ['player', null]] as const) {
      TestBed.resetTestingModule();
      const { root } = await render(role, playerId);
      expect(root.querySelector('.rsvp')).toBeNull();
    }
  });
});
