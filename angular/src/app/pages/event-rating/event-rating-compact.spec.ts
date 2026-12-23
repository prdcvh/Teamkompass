import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { BIO_BANDING_HINT } from '../../core/records/bio-banding';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { infoText } from '../../core/testing/info-text';
import { visibleText } from '../../core/testing/visible-text';
import { EventRating } from './event-rating';

// SCRUM-470: Eventdetails und Taktikdiagnostik – kurzer Satz sichtbar, Erklärung hinter dem „?“; Sichtbarkeit und
// Einwilligung bleiben sichtbar.
describe('Bewertungsseite: kompakte Erklärungen (SCRUM-470)', () => {
  async function render() {
    const firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type: 'Training', title: 'Training Montag', date: '2026-10-05' });
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['ZM'], number: 8, birthdate: '2012-05-05', status: 'Fit' });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ...provideFakeFirebase(firebase),
        { provide: LayoutService, useValue: { isMobile: signal(false) } },
        { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({ id: 'e1' })) } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(EventRating);
    const page = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('tk-tactic-scenes-panel')).not.toBeNull();
      expect(page.querySelector('.bio-toggle button')).not.toBeNull();
    });
    return { fixture, page };
  }

  it('Aufwärmprogramm: Haken sichtbar, Nutzen und Anleitung hinter dem Info-Knopf', async () => {
    const { page } = await render();
    const warmup = page.querySelector('tk-event-details .warmup')!;
    expect(visibleText(warmup)).toContain('Aufwärmprogramm gemacht');
    expect(visibleText(warmup)).not.toContain('Verletzungen');
    expect(infoText(warmup)).toContain('deutlich weniger Verletzungen');
    expect(infoText(warmup)).toContain('Mehr zum Programm');
  });

  it('Bio-Banding: „nur ein Vorschlag“ sichtbar, Methode und Quelle hinter dem Info-Knopf', async () => {
    const { fixture, page } = await render();
    page.querySelector<HTMLButtonElement>('.bio-toggle button')!.click();
    fixture.detectChanges();
    const bio = page.querySelector('.bio-banding')!;
    expect(visibleText(bio)).toContain('Nur ein Vorschlag aus dem Reifestand – der Trainer entscheidet.');
    expect(visibleText(bio)).not.toContain('Khamis');
    expect(infoText(bio)).toContain(BIO_BANDING_HINT);
    expect(infoText(bio)).toContain('Khamis & Roche');
  });

  it('Taktikdiagnostik: Sichtbarkeit und Einwilligung zum Video bleiben sichtbar und am Feld', async () => {
    const { page } = await render();
    const panel = page.querySelector('tk-tactic-scenes-panel')!;
    expect(visibleText(panel.querySelector('.intro')!)).toBe('Entscheidung und Ausführung getrennt einordnen. Nur für Trainer sichtbar.');
    expect(infoText(panel.querySelector('.intro')!)).toContain('Spielwirkung');
    const video = panel.querySelector<HTMLInputElement>('input[name=videoUrl]')!;
    const consent = panel.querySelector(`#${video.getAttribute('aria-describedby')}`)!;
    expect(visibleText(consent)).toBe(
      'Nur einen internen Link eintragen, wenn für den Spieler die Einwilligung zu Videoaufnahmen vorliegt und der Zugriff auf das Video selbst geschützt ist.',
    );
    expect(infoText(panel.querySelector('.video-field')!)).toContain('nicht eingebettet');
    // Der Info-Knopf steht nicht im <label>: sonst hinge sein Text am Namen des Eingabefelds.
    expect(video.closest('label')!.querySelector('tk-info')).toBeNull();
  });
});
