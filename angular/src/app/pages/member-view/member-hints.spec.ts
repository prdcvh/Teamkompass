import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { InstallMode } from '../../core/device/install-hint';
import { InstallHintService } from '../../core/device/install-hint.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { MemberAccess } from './member-access';
import { MemberHints } from './member-hints';
import { ANY_ROUTE, openTab } from './testing/member-tabs';

/** „Auf den Startbildschirm“ (SCRUM-328): schmale Zeile unter „Heute“, Anleitung unter „Ich“. */
describe('Hinweis „Auf den Startbildschirm“ für Spieler und Eltern', () => {
  function setup(mode: InstallMode | null) {
    const shown = signal(mode);
    const install = { mode: shown, available: signal(mode), later: vi.fn(() => shown.set(null)), install: vi.fn() };
    TestBed.configureTestingModule({ providers: [provideRouter(ANY_ROUTE), ...provideFakeFirebase(new FakeFirebase()), { provide: InstallHintService, useValue: install }] });
    return install;
  }

  it('führt zur Anleitung und lässt sich wegtippen; unter „Ich“ bleibt sie danach erreichbar', async () => {
    const install = setup('ios-steps');
    const hints = TestBed.createComponent(MemberHints);
    await hints.whenStable();
    const row = (hints.nativeElement as HTMLElement).querySelector('[data-testid="hint-install"]')!;
    expect(row.getAttribute('href')).toBe('/ansicht/ich#startbildschirm');
    (hints.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.later')!.click();
    await hints.whenStable();
    expect(install.later).toHaveBeenCalled();
    expect((hints.nativeElement as HTMLElement).querySelector('[data-testid="hint-install"]')).toBeNull();

    const access = TestBed.createComponent(MemberAccess);
    await access.whenStable();
    const toggle = (access.nativeElement as HTMLElement).querySelector('#startbildschirm .toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect((access.nativeElement as HTMLElement).querySelectorAll('tk-install-steps li')).toHaveLength(3);
  });

  it('kommt man von der Zeile, ist die Anleitung schon offen', async () => {
    setup('android-steps');
    const access = TestBed.createComponent(MemberAccess);
    await openTab('/ansicht/ich');
    await TestBed.inject(Router).navigateByUrl('/ansicht/ich#startbildschirm');
    await access.whenStable();
    expect((access.nativeElement as HTMLElement).querySelector('#startbildschirm .toggle')!.getAttribute('aria-expanded')).toBe('true');
  });

  it('bietet der Browser das Installieren selbst an, steht dort der Knopf', async () => {
    const install = setup('prompt');
    const access = TestBed.createComponent(MemberAccess);
    await access.whenStable();
    const button = [...(access.nativeElement as HTMLElement).querySelectorAll('button')].find((entry) => entry.textContent?.trim() === 'Installieren')!;
    button.click();
    expect(install.install).toHaveBeenCalled();
  });

  it('schon installiert: weder Zeile noch Anleitung', async () => {
    setup(null);
    const hints = TestBed.createComponent(MemberHints);
    const access = TestBed.createComponent(MemberAccess);
    await hints.whenStable();
    await access.whenStable();
    expect((hints.nativeElement as HTMLElement).querySelector('[data-testid="hint-install"]')).toBeNull();
    expect((access.nativeElement as HTMLElement).querySelector('#startbildschirm')).toBeNull();
  });
});
