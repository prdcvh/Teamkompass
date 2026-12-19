import { TestBed } from '@angular/core/testing';
import { BackupApi } from '../../core/firebase/backup.api';
import { FileOutput } from '../../core/export/file-output';
import { SessionService } from '../../core/auth/session.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import type { TeamPlan } from '../../core/plan/plan';
import { Export } from './export';

/** Gratis-Plan (SCRUM-431): Berichte sind Premium, die Datensicherung bleibt in jedem Plan. */
describe('Export – Berichte im Gratis-Plan (SCRUM-431)', () => {
  async function render(plan: TeamPlan | null) {
    const firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-02-05', status: 'Fit', consentStatus: 'granted' });
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        { provide: BackupApi, useValue: { writeAll: async () => undefined } },
        { provide: FileOutput, useValue: { saveText: () => undefined, print: () => undefined } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    if (plan) TestBed.inject(CurrentTeam).plan.set(plan);
    const fixture = TestBed.createComponent(Export);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(button(fixture, 'Sicherung herunterladen')).toBeDefined();
    });
    return fixture;
  }
  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
  const button = (fixture: { nativeElement: unknown }, label: string) =>
    [...root(fixture).querySelectorAll<HTMLButtonElement>('button')].find((entry) => entry.textContent?.includes(label));

  it('Gratis: PDF-Spielerprofil und Saisonbericht ausgeblendet, mit Hinweis; Sicherung bleibt', async () => {
    const fixture = await render({ id: 'free', until: null });
    expect(button(fixture, 'Bericht erstellen')).toBeUndefined();
    expect(root(fixture).querySelector('tk-season-report-panel')).toBeNull();
    expect(root(fixture).querySelector('[data-testid="premium-hint"]')?.getAttribute('data-feature')).toBe('reports');
  });

  it('ohne gespeicherten Plan (Premium) und in der Testphase: alles wie bisher', async () => {
    for (const plan of [null, { id: 'trial', until: new Date('2099-01-01T00:00:00Z') } as const]) {
      const fixture = await render(plan);
      expect(button(fixture, 'Bericht erstellen')).toBeDefined();
      expect(root(fixture).querySelector('tk-season-report-panel')).not.toBeNull();
      expect(root(fixture).querySelector('[data-testid="premium-hint"]')).toBeNull();
      TestBed.resetTestingModule();
    }
  });
});
