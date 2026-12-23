import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { visibleText } from '../../core/testing/visible-text';
import { Export } from './export';

// SCRUM-453: Inhaltsliste der Sicherung auf Abruf; der Schutzhinweis zu Gesundheitsdaten bleibt sichtbar.
describe('Export: kompakte Darstellung (SCRUM-453)', () => {
  async function render() {
    const firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-02-05', status: 'Fit', consentStatus: 'granted' });
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(Export);
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Sicherung');
    });
    return fixture.nativeElement as HTMLElement;
  }
  const card = (page: HTMLElement, title: string) => [...page.querySelectorAll('tk-card')].find((entry) => entry.textContent?.includes(title))!;

  it('Sicherung: Warnung vor Gesundheitsdaten sichtbar, Inhaltsliste hinter dem Info-Knopf', async () => {
    const backup = card(await render(), 'Sicherung');
    expect(visibleText(backup)).toContain('persönliche Daten und Gesundheitsdaten: sicher aufbewahren und nicht weitergeben');
    expect(visibleText(backup)).toContain('Interne Notizen sind nicht dabei');
    expect(visibleText(backup)).not.toContain('Gegnerprofile');
    expect(backup.querySelector('tk-info')!.textContent).toContain('Gegnerprofile');
  });

  it('Sicherung: sichtbarer Hinweis, dass Beschwerden absichtlich fehlen (SCRUM-495)', async () => {
    const backup = card(await render(), 'Sicherung');
    expect(visibleText(backup)).toContain('Beschwerden (Schmerzen mit Körperstelle, krank) fehlen absichtlich');
  });

  it('Sicherung einspielen: „Es wird nichts gelöscht“ bleibt sichtbar, der Ablauf steht hinter dem Info-Knopf', async () => {
    const restore = card(await render(), 'Sicherung einspielen');
    expect(visibleText(restore)).toContain('Es wird nichts gelöscht');
    expect(visibleText(restore)).not.toContain('Einträge, die es schon gibt, bekommen den Stand aus der Sicherung');
    expect(restore.querySelector('tk-info')!.textContent).toContain('Einträge, die es schon gibt, bekommen den Stand aus der Sicherung');
  });
});
