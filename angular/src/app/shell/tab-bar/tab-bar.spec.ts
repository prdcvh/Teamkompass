import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { TabBar } from './tab-bar';

@Component({ template: '' })
class Page {}

describe('TabBar: Tipp auf den aktiven Bereich (SCRUM-317)', () => {
  async function render(url: string, reducedMotion = false) {
    TestBed.configureTestingModule({ imports: [TabBar], providers: [provideRouter(['start', 'kader', 'events', 'events/:id', 'profile/:id', 'mehr', 'planung'].map((path) => ({ path, component: Page }))), ...provideFakeFirebase(new FakeFirebase())] });
    vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(TabBar);
    await fixture.whenStable();
    const tap = (label: string) => [...(fixture.nativeElement as HTMLElement).querySelectorAll('a')].find((link) => link.textContent?.trim() === label)!.click();
    const active = () => {
      fixture.detectChanges();
      return [...(fixture.nativeElement as HTMLElement).querySelectorAll('a.active')].map((link) => [link.textContent?.trim(), link.getAttribute('aria-current')]);
    };
    return { scroll, tap, active };
  }
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('scrollt an den Anfang, auch wenn die Adresse Angaben trägt', async () => {
    const { scroll, tap } = await render('/kader?status=fit');
    tap('Kader');
    expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('ohne Bewegung, wenn das Gerät „Bewegung reduzieren“ meldet', async () => {
    const { scroll, tap } = await render('/kader', true);
    tap('Kader');
    expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  it('auf einer Unterseite und bei einem anderen Bereich wechselt der Tipp nur die Seite', async () => {
    const { scroll, tap } = await render('/events/e1');
    tap('Termine');
    tap('Heute');
    expect(scroll).not.toHaveBeenCalled();
  });

  it('markiert immer genau einen Tab und folgt dem Seitenwechsel (SCRUM-318)', async () => {
    const { active } = await render('/start');
    expect(active()).toEqual([['Heute', 'page']]);
    for (const [url, tab, current] of [['/profile/p1', 'Kader', 'true'], ['/events/e1?reiter=notizen', 'Termine', 'true'], ['/planung', 'Mehr', 'true'], ['/mehr', 'Mehr', 'page']]) {
      await TestBed.inject(Router).navigateByUrl(url);
      expect(active(), url).toEqual([[tab, current]]);
    }
  });
});
