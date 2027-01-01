import { TestBed } from '@angular/core/testing';
import { CACHE_CLEAR_RETRY_MS } from '../../core/auth/auth-helpers';
import { SessionService } from '../../core/auth/session.service';
import { NOTHING_UNSENT, type UnsentChanges, UnsentChangesService } from '../../core/auth/unsent-changes.service';
import { AppUpdateService } from '../../core/device/app-update.service';
import { CLEARED_KEY } from '../../core/device/device-data.service';
import { TEAM_DATA_PREFIX } from '../../core/device/local-data';
import { WORKSPACE_KEY } from '../../core/device/workspace';
import { OUTBOX_STORAGE_KEY } from '../../core/live/live-outbox';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { DeviceDataCard } from './device-data-card';

/** „Daten auf diesem Gerät löschen“ (SCRUM-573); dieselbe Karte bei Trainern, Spielern und Eltern. */
describe('DeviceDataCard (SCRUM-573)', () => {
  const clean = () => {
    localStorage.clear();
    sessionStorage.clear();
  };
  beforeEach(clean);
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    clean();
  });

  function render(check: () => Promise<UnsentChanges> = async () => NOTHING_UNSENT) {
    const firebase = new FakeFirebase();
    TestBed.configureTestingModule({
      imports: [DeviceDataCard],
      providers: [...provideFakeFirebase(firebase), { provide: UnsentChangesService, useValue: { check } }],
    });
    const session = TestBed.inject(SessionService);
    session.role.set('trainer');
    session.uid.set('u1');
    const reload = vi.spyOn(TestBed.inject(AppUpdateService), 'reload').mockImplementation(() => undefined);
    const fixture = TestBed.createComponent(DeviceDataCard);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const text = () => root.textContent!.replace(/\s+/g, ' ');
    const button = (label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
    const until = (expectation: () => void) =>
      vi.waitFor(() => {
        fixture.detectChanges();
        expectation();
      });
    const open = () => {
      button('Daten auf diesem Gerät löschen').click();
      fixture.detectChanges();
    };
    return { firebase, reload, fixture, root, text, button, until, open };
  }

  it('löscht Firestore-Speicher, Einträge der alten App, Live-Postausgang und Verlauf, bleibt angemeldet und lädt neu', async () => {
    localStorage.setItem(`${TEAM_DATA_PREFIX}players`, '[]');
    localStorage.setItem('teamkompass-theme', 'dark');
    localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify([{ id: 'aaaaaaaa1', uid: 'u1', teamId: 'X', eventId: 'e1', playerId: 'p1', delta: 1, at: 1 }]));
    localStorage.setItem(WORKSPACE_KEY, JSON.stringify({ retentionDays: 30, activity: [{ id: '1', at: '2026-10-01T10:00:00.000Z', action: 'Spielerprofil als PDF vorbereitet (Jonas Keller)' }] }));
    const view = render();
    view.open();
    expect(view.text()).toContain('Was für das Team gespeichert ist, bleibt erhalten.');
    expect(view.text()).toContain('Eingaben, die noch nicht gespeichert sind, gehen verloren.');
    expect(view.text()).toContain('Deine Einstellungen zur Darstellung bleiben.');
    expect(view.text()).toContain('Du bleibst angemeldet.');
    await view.until(() => expect(view.button('Daten löschen').disabled).toBe(false));
    expect(view.firebase.calls).toEqual([]);
    view.button('Daten löschen').click();
    await view.until(() => expect(view.reload).toHaveBeenCalledOnce());
    // Kein Schreiben zum Team, kein Abmelden.
    expect(view.firebase.calls).toEqual(['clearLocalCache']);
    expect(localStorage.getItem(`${TEAM_DATA_PREFIX}players`)).toBeNull();
    expect(localStorage.getItem(OUTBOX_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem('teamkompass-theme')).toBe('dark');
    const workspace = JSON.parse(localStorage.getItem(WORKSPACE_KEY)!);
    expect(workspace.activity.map((item: { action: string }) => item.action)).toEqual(['Daten auf diesem Gerät gelöscht']);
    expect(workspace).not.toHaveProperty('retentionDays');
    expect(sessionStorage.getItem(CLEARED_KEY)).toBe('1');
  });

  it('meldet keinen Erfolg, wenn der Speicher auch beim zweiten Versuch nicht geleert werden konnte', async () => {
    vi.useFakeTimers();
    const view = render();
    view.firebase.auth.clearCacheResult = false;
    view.open();
    await vi.advanceTimersByTimeAsync(0);
    view.fixture.detectChanges();
    view.button('Daten löschen').click();
    view.fixture.detectChanges();
    expect(view.button('Wird gelöscht …').disabled).toBe(true);
    expect(view.button('Abbrechen').disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(CACHE_CLEAR_RETRY_MS);
    expect(view.firebase.auth.cacheClears).toBe(2);
    view.fixture.detectChanges();
    expect(view.root.querySelector('[role="alert"]')?.textContent).toContain('konnten nicht vollständig gelöscht werden');
    expect(view.text()).toContain('Schließe alle anderen Tabs');
    expect(sessionStorage.getItem(CLEARED_KEY)).toBeNull();
    expect(localStorage.getItem(WORKSPACE_KEY)).toBeNull();
    expect(view.text()).not.toContain('wurden gelöscht');
    // Nicht von selbst neu laden, sonst sähe niemand die Meldung.
    expect(view.reload).not.toHaveBeenCalled();
    view.button('App neu laden').click();
    expect(view.reload).toHaveBeenCalledOnce();
  });

  it('meldet das Löschen genau einmal nach dem Neuladen', () => {
    sessionStorage.setItem(CLEARED_KEY, '1');
    const view = render();
    expect(view.root.querySelector('[role="status"]')?.textContent).toContain('wurden gelöscht');
    expect(sessionStorage.getItem(CLEARED_KEY)).toBeNull();
    view.fixture.destroy();
    const again = TestBed.createComponent(DeviceDataCard);
    again.detectChanges();
    expect((again.nativeElement as HTMLElement).querySelector('[role="status"]')).toBeNull();
  });

  it('warnt vor Änderungen, die noch auf das Netz warten; „Warten“ löscht nichts', async () => {
    const view = render(async () => ({ live: 2, waiting: true }));
    view.open();
    await view.until(() => expect(view.text()).toContain('2 Änderungen sind noch nicht gespeichert – erst wieder Netz abwarten?'));
    expect(view.button('Trotzdem löschen').disabled).toBe(false);
    view.button('Warten').click();
    view.fixture.detectChanges();
    expect(view.firebase.calls).toEqual([]);
    expect(view.reload).not.toHaveBeenCalled();
  });

  it('löscht erst, wenn die Prüfung fertig ist', async () => {
    let finish!: (changes: UnsentChanges) => void;
    const view = render(() => new Promise((resolve) => (finish = resolve)));
    view.open();
    expect(view.button('Wird geprüft …').disabled).toBe(true);
    finish(NOTHING_UNSENT);
    await view.until(() => expect(view.button('Daten löschen').disabled).toBe(false));
  });
});
