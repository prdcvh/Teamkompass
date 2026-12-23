import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LayoutService } from '../../core/shell/layout.service';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { infoText } from '../../core/testing/info-text';
import { visibleText } from '../../core/testing/visible-text';
import { Access } from './access';

// SCRUM-467: Sichtbar bleibt, was ein Zugang sehen darf bzw. der Sicherheitshinweis; der Ablauf steht hinter dem „?“.
describe('Zugänge: kompakte Darstellung (SCRUM-467)', () => {
  async function render() {
    const firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Anna Beispiel', positions: ['ZM'], number: 8, birthdate: '2012-03-12', status: 'Fit' });
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(false) } }] });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(Access);
    const page = fixture.nativeElement as HTMLElement;
    const flush = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('.empty')).not.toBeNull();
      expect(page.querySelector<HTMLButtonElement>('.head button')!.disabled).toBe(false);
    });
    const click = async (selector: string) => {
      page.querySelector<HTMLButtonElement>(selector)!.click();
      await flush();
    };
    return { fixture, page, click };
  }

  /** Erklärung des Reiters (ohne Liste und Einladungsdialog). */
  const note = (page: HTMLElement) => page.querySelector('.page > div.muted')!;

  it('Spieler: geteilter Zugang und „wie ein Passwort“ sichtbar, Ablauf hinter dem Info-Knopf', async () => {
    const { page } = await render();
    expect(visibleText(note(page))).toBe('Eltern und Spieler teilen sich einen Zugang. Ein Code gilt wie ein Passwort.');
    expect(infoText(note(page))).toContain('auf Wunsch befristet');
    expect(infoText(note(page))).toContain('nur einmal angezeigt');
    expect(infoText(note(page))).toContain('Gesperrte und abgelaufene Zugänge kommen auch mit E-Mail nicht mehr hinein');
  });

  it('Scouts: die Sichtbarkeitsgrenze bleibt sichtbar, Anmelden und Sperren stehen hinter dem Info-Knopf', async () => {
    const { page, click } = await render();
    await click('#access-tab-scouts');
    expect(visibleText(note(page))).toBe('Scouts lesen Kompetenzprofil, Notenverlauf und Statistik – keine Verletzungen, Abwesenheitsgründe, Messwerte oder Notizen.');
    expect(infoText(note(page))).toContain('mit E-Mail und Passwort an');
    expect(infoText(note(page))).toContain('verliert sie sofort den Zugriff');
  });

  it('Medizin: die Sichtbarkeitsgrenze bleibt sichtbar, Anmelden und Sperren stehen hinter dem Info-Knopf', async () => {
    const { page, click } = await render();
    await click('#access-tab-physios');
    expect(visibleText(note(page))).toBe('Medizin (z. B. Physio) liest Status, Abwesenheiten, Verletzungen und Messwerte aller Spieler, aber keine Noten.');
    expect(infoText(note(page))).toContain('mit E-Mail und Passwort an');
    expect(infoText(note(page))).toContain('verliert sie sofort den Zugriff');
  });

  it('Einladungsdialog: Sicherheitshinweise sichtbar, die Anleitung für die Familie hinter dem Info-Knopf', async () => {
    const { fixture, page, click } = await render();
    await click('.head button');
    const dialog = page.querySelector('tk-invite-dialog')!;
    const select = dialog.querySelector<HTMLSelectElement>('select[name="player"]')!;
    select.value = 'p1';
    select.dispatchEvent(new Event('change'));
    const days = dialog.querySelector<HTMLInputElement>('input[name="days"]')!;
    days.value = '14';
    days.dispatchEvent(new Event('input'));
    dialog.querySelector('form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(dialog.querySelector('[data-testid="invite-code"]')).not.toBeNull();
    });
    const result = dialog.querySelector('.result')!;
    const visible = visibleText(result);
    expect(visible).toContain('Er wird nur jetzt angezeigt');
    expect(visible).toContain('Behandle den Code wie ein Passwort. Er gilt nur für eine Anmeldung und läuft am');
    expect(visible).toContain('Spieler und Eltern teilen sich diesen Zugang.');
    expect(visible).not.toContain('jedem Gerät');
    expect(infoText(result)).toContain('jedem Gerät');
    expect(infoText(result)).toContain('wird der Code ungültig');
    expect(infoText(result)).toContain('noch einen Code');
  });
});
