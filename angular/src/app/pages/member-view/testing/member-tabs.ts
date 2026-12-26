import { TestBed } from '@angular/core/testing';
import { Router, type Routes } from '@angular/router';
import { MEMBER_TABS, type MemberTabPath } from '../../../core/shell/navigation';

/** Für `provideRouter` in Tests, die `MemberView` ohne App-Rahmen zeigen: Jede Adresse ist erlaubt, geprüft wird die Ansicht. */
export const ANY_ROUTE: Routes = [{ path: '**', children: [] }];

/** Wechselt den Tab über die Adresse, wie die Leiste es tut. */
export async function openTab(path: MemberTabPath): Promise<void> {
  await TestBed.inject(Router).navigateByUrl(path);
  TestBed.tick();
}

/** Öffnet alle fünf Tabs nacheinander; der letzte („Ich“) bleibt offen, die anderen sind da, aber ausgeblendet. */
export async function openAllTabs(): Promise<void> {
  for (const { path } of MEMBER_TABS) await openTab(path);
}
