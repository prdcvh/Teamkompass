import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject, EMPTY } from 'rxjs';
import { LayoutService } from '../../../core/shell/layout.service';
import { SessionService } from '../../../core/auth/session.service';
import { CurrentTeam } from '../../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../../core/testing/fake-firebase';
import { Profile } from '../profile';
import type { ProfileView } from '../profile-areas';

/** Test-Aufbau der Profilseite: Kader mit zwei Spielern, Events und Bewertungen bzw. Zusatzdaten. */

export const isMobile = signal(false);

export const grades = (grade: number, extra: Record<string, unknown> = {}) => ({ attendance: 'present', effort: grade, technique: grade, tactics: grade, comprehension: grade, ...extra });
export const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
export const q = <T extends Element>(fixture: { nativeElement: unknown }, selector: string) => root(fixture).querySelector<T>(selector);
export const qa = <T extends Element>(fixture: { nativeElement: unknown }, selector: string) => [...root(fixture).querySelectorAll<T>(selector)];
export const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

export async function renderProfile(
  options: { mobile?: boolean; id?: string; withData?: boolean; consent?: string; team?: string; fragment?: string; view?: ProfileView; setup?: (firebase: FakeFirebase) => void } = {},
) {
  const { mobile = false, id = '', withData = true, consent } = options;
  isMobile.set(mobile);
  const firebase = new FakeFirebase();
  firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Verletzt', injuryUntil: '2026-12-01', consentStatus: 'granted', consentDate: '2026-09-01' });
  firebase.players.players.set('p2', { name: '<b>Elias</b> Wagner', positions: ['RV', 'LV'], number: 2, birthdate: '2012-06-06', status: 'Fit', consentStatus: consent ?? 'pending' });
  if (withData) {
    firebase.events.events.set('e1', { type: 'Training', title: 'Training Montag', date: '2026-09-01', intensity: 2, notes: 'Passspiel' });
    firebase.events.events.set('e2', { type: 'Spiel', title: '<img src=x onerror=alert(1)>', date: '2026-09-08', intensity: 3, goalsFor: 3, goalsAgainst: 1, matchDuration: 80 });
    firebase.events.events.set('e3', { type: 'Training', title: 'Training Zukunft', date: '2099-01-01' });
    firebase.ratings.ratings.set('e1', new Map([['p1', grades(3, { note: '' })]]));
    firebase.ratings.ratings.set('e2', new Map([['p1', grades(1, { note: 'Starkes Spiel', minutes: 80, goals: 2, assists: 1 })]]));
    firebase.ratings.ratings.set('e3', new Map([['p1', { attendance: 'absent' }]]));
  }
  options.setup?.(firebase);
  const navigate = vi.fn().mockResolvedValue(true);
  TestBed.configureTestingModule({
    providers: [
      ...provideFakeFirebase(firebase),
      { provide: LayoutService, useValue: { isMobile } },
      { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap(id ? { id } : {})), queryParamMap: areaParams(options.view), fragment: new BehaviorSubject(options.fragment ?? null) } },
      { provide: Router, useValue: { navigate, events: EMPTY } },
    ],
  });
  if (options.team) TestBed.inject(CurrentTeam).id.set(options.team);
  TestBed.inject(SessionService).role.set('trainer');
  TestBed.inject(SessionService).uid.set('uid-trainer');
  TestBed.inject(SessionService).email.set('trainer@example.test');
  const fixture = TestBed.createComponent(Profile);
  await fixture.whenStable();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root(fixture).querySelector('tk-profile-hero, .notice, .empty')).not.toBeNull();
  });
  return { fixture, firebase, navigate };
}

/** Adresse `?bereich=…` (SCRUM-326); ohne Angabe die Übersicht. */
export const areaParams = (view?: ProfileView) => new BehaviorSubject(convertToParamMap(view ? { bereich: view } : {}));

/** Öffnet eine andere Ansicht des schon gezeigten Profils, so wie ein Tipp auf Reiter oder Zeile. */
export async function showView(fixture: ComponentFixture<Profile>, view: ProfileView) {
  (fixture.componentInstance as unknown as { show(view: ProfileView): void }).show(view);
  await settle(fixture);
}

/** Profil mit Zusatzdaten; `view` = die Ansicht, um die es im Test geht. */
export async function renderProfileExtras(role: 'trainer' | 'physio' = 'trainer', setup?: (firebase: FakeFirebase) => void, view: ProfileView = 'messwerte') {
  isMobile.set(false);
  const firebase = new FakeFirebase();
  firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted' });
  firebase.events.events.set('e1', { type: 'Training', title: 'Training Montag', date: '2026-09-01', intensity: 2 });
  firebase.records.playerRecords.set('p1/developmentPlans', new Map([['dp1', { focus: 'Orientierung', goal: 'Blick vor dem Ball', status: 'In Arbeit', dueDate: '2026-12-01', createdAt: '2026-09-01', selfReflection: 'Lief gut', coachReview: 'Weiter so' }]]));
  firebase.records.playerRecords.set('p1/absences', new Map([
    ['ab1', { kind: 'injury', label: 'Verletzung', detail: 'Zerrung', from: '2020-01-01', to: '' }],
    ['ab2', { kind: 'absence', label: 'Urlaub', from: '2026-08-01', to: '2026-08-10' }],
  ]));
  firebase.records.playerRecords.set('p1/measurements', new Map([
    ['me1', { date: '2026-08-01', height: '150', weight: '40' }],
    ['me2', { date: '2026-10-01', height: '155', weight: '43' }],
  ]));
  setup?.(firebase);
  const navigate = vi.fn().mockResolvedValue(true);
  TestBed.configureTestingModule({
    providers: [
      ...provideFakeFirebase(firebase),
      { provide: LayoutService, useValue: { isMobile } },
      { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({})), queryParamMap: areaParams(view) } },
      { provide: Router, useValue: { navigate, events: EMPTY } },
    ],
  });
  TestBed.inject(SessionService).role.set(role);
  const fixture = TestBed.createComponent(Profile);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root(fixture).querySelector('.area-panel')).not.toBeNull();
    expect(root(fixture).textContent).not.toMatch(/werden geladen …/);
  });
  return { fixture, firebase, navigate };
}

export const clickByText = (fixture: { nativeElement: unknown }, selector: string, label: string) => {
  const button = qa<HTMLButtonElement>(fixture, selector).find((entry) => text(entry) === label);
  expect(button, `${selector} „${label}“`).toBeDefined();
  button!.click();
};
export const settle = async (fixture: { detectChanges: () => void; whenStable: () => Promise<unknown> }) => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
};
export const typeInto = (element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string, event = 'input') => {
  element.value = value;
  element.dispatchEvent(new Event(event));
};
/** Aktion aus dem Menü „…“ einer Zeile (`<tk-swipe-row>`); dieselbe Aktion liegt am Handy hinter dem Wischen. */
export async function rowAction(fixture: ComponentFixture<unknown>, row: string, label: string) {
  const menu = () => qa<HTMLElement>(fixture, 'tk-swipe-row tk-menu').find((entry) => entry.querySelector('button')?.getAttribute('aria-label') === `Aktionen für ${row}`);
  menu()!.querySelector<HTMLButtonElement>('button.trigger')!.click();
  await settle(fixture);
  const item = [...menu()!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((entry) => text(entry) === label);
  expect(item, `„${label}“ bei ${row}`).toBeDefined();
  item!.click();
  await settle(fixture);
}
/** Namen der Aktionen einer Zeile. */
export const rowActions = (fixture: { nativeElement: unknown }, row: string) =>
  [...(qa(fixture, 'tk-swipe-row').find((entry) => entry.querySelector('tk-menu > button')?.getAttribute('aria-label') === `Aktionen für ${row}`)?.querySelectorAll('.swipe-actions > button') ?? [])].map(text);
/** Kennzahlen der Statistik: große Werte und Liste, je „Bezeichnung: Wert“. */
export const statValues = (fixture: { nativeElement: unknown }) =>
  Object.fromEntries([
    ...qa(fixture, 'tk-profile-performance tk-stat').map((entry) => [text(entry.querySelector('.stat-label')), text(entry.querySelector('.stat-value'))]),
    ...qa(fixture, '[data-testid="stats-more"] > div').map((entry) => [text(entry.querySelector('dt')), text(entry.querySelector('dd'))]),
  ]) as Record<string, string>;
