import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionService } from '../../core/auth/session.service';
import type { TeamEvent } from '../../core/events/event';
import { EventsService } from '../../core/events/events.service';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { infoText } from '../../core/testing/info-text';
import { visibleText } from '../../core/testing/visible-text';
import { EventDeleteDialog } from './event-delete-dialog';
import { EventDialog } from './event-dialog';
import { ScheduleImportDialog } from './schedule-import-dialog';

// SCRUM-470: in den Termin-Dialogen bleiben Datenschutz, Sichtbarkeit und Lösch-Warnungen sichtbar; Anleitungen stehen
// hinter dem „?“.
describe('Termin-Dialoge: kompakte Darstellung (SCRUM-470)', () => {
  async function setup<T>(component: new () => T) {
    const firebase = new FakeFirebase();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(false) } }],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const events = TestBed.inject(EventsService);
    events.start();
    await vi.waitFor(() => expect(events.load()).toBe('ready'));
    const fixture = TestBed.createComponent(component);
    const flush = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const set = async (name: string, value: unknown) => {
      fixture.componentRef.setInput(name, value);
      await flush();
    };
    return { firebase, fixture, set, flush, host: fixture.nativeElement as HTMLElement };
  }

  it('Spielplan-Import: Datenschutz und „erst nach der Vorschau“ sichtbar, Aufbau der Datei hinter dem Info-Knopf', async () => {
    const { host, set } = await setup(ScheduleImportDialog);
    await set('open', true);
    const visible = visibleText(host);
    expect(visible).toContain('Sie bleibt auf deinem Gerät; die Spiele werden erst nach der Vorschau angelegt.');
    for (const detail of ['TT.MM.JJJJ', 'Pflicht', 'fussball.de', 'als Fehler markiert']) {
      expect(visible).not.toContain(detail);
      expect(infoText(host)).toContain(detail);
    }
    expect(visible).toContain('Name deiner Mannschaft (nur bei Kalenderdatei, wie im Termintitel)');
  });

  it('Termin-Dialog: Gesundheitsdaten-Hinweis bleibt sichtbar und beschreibt das Notizfeld, der Rest steht hinter „?“', async () => {
    const { host, set, flush, firebase } = await setup(EventDialog);
    await set('open', true);
    const hint = host.querySelector('#notes-hint')!;
    expect(visibleText(hint)).toBe(
      'Für alle Teammitglieder sichtbar (Spieler, Eltern, Medizin-Zugang) – bitte keine Gesundheitsangaben (z. B. Verletzungen, Krankheiten) eintragen.',
    );
    expect(hint.querySelector('tk-info')).toBeNull();
    expect(visibleText(host)).not.toContain('Interne Notiz');
    expect(infoText(host)).toContain('Interne Notiz (nur Trainer)');

    // Der „?“-Knopf sitzt im Formular: er darf weder speichern noch den Termin-Dialog schließen.
    let closed = 0;
    const before = firebase.events.events.size;
    const trigger = host.querySelector<HTMLButtonElement>('tk-info button.trigger')!;
    expect(trigger.type).toBe('button');
    trigger.click();
    await flush();
    // Esc im Info-Dialog schließt nur diesen.
    const [outer, inner] = [...host.querySelectorAll('dialog')];
    outer.addEventListener('cancel', () => (closed += 1));
    inner.dispatchEvent(new Event('cancel', { cancelable: true }));
    await flush();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(closed).toBe(0);
    expect(firebase.events.events.size).toBe(before);
  });

  it('Termin löschen: die Warnungen zum Datenverlust bleiben vollständig sichtbar', async () => {
    const { host, set } = await setup(EventDeleteDialog);
    await set('event', { id: 'e1', type: 'Training', title: 'Training Montag', date: '2099-03-02' } as TeamEvent);
    expect(visibleText(host)).toContain('„Training Montag“ wird mit Anwesenheit, Bewertungen, internen Notizen, Zu-/Absagen und eigenen Angaben der Spieler (Anstrengung, Befinden) gelöscht. Das lässt sich nicht rückgängig machen.');
    expect(host.querySelector('tk-info')).toBeNull();
  });
});
