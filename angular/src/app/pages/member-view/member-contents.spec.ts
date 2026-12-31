import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { isMember } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { LayoutService } from '../../core/shell/layout.service';
import { MEMBER_TABS } from '../../core/shell/navigation';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { MemberView } from './member-view';
import before from './testing/contents-before.json';
import { collectContents } from './testing/member-contents';
import { NOW, SCENARIOS, type MemberScenario, type ScenarioName, seedScenario } from './testing/member-scenarios';
import { ANY_ROUTE, openTab } from './testing/member-tabs';

/** Darf wegfallen: Überschriften und Einleitung der alten langen Seite, und was sonst in zwei Tabs stünde. */
const GONE: Readonly<Record<string, string>> = {
  'Diese Woche': 'Bereich der langen Seite, jetzt ein Tab',
  Entwicklung: 'Bereich der langen Seite, jetzt ein Tab',
  'Meine Entwicklung': 'Bereich der langen Seite, jetzt ein Tab',
  Mitmachen: 'Bereich der langen Seite, jetzt ein Tab',
  Rückblick: 'Bereich der langen Seite, jetzt ein Tab',
  'aria-label: Bereiche der Seite': 'Sprungleiste entfällt',
  Übersicht: 'heißt jetzt „Kennzahlen“',
  'aria-label: Übersicht': 'heißt jetzt „Kennzahlen“',
  Notenschnitt: 'heißt jetzt „Ø Note“ (SCRUM-558)',
  'TW · 05.05.2012 · 14 Jahre': 'steht jetzt in zwei Zeilen: Position und Alter, Geburtstag (SCRUM-558)',
  'Bewertete Events': 'heißt jetzt „Bewertete Termine“',
  'Deine Einsätze, deine freigegebenen Bewertungen, dein Förderplan und deine Entwicklung.': 'Einleitung der langen Seite',
  'Profil, Einsätze, freigegebene Bewertungen und Förderplan.': 'Einleitung der langen Seite',
  Lernpfade: 'Kurzfassung; der ganze Lernpfad steht unter „Wissen“',
  '1/3': 'Kurzfassung; unter „Wissen“ „1 von 3 Stufen bestätigt“',
  'Bestätigt:': 'Kurzfassung; unter „Wissen“ je Stufe mit Datum',
  'Stufe 1 Grundstellung (08.12.2026)': 'Kurzfassung; unter „Wissen“ je Stufe mit Datum',
  'Nächster Schritt: Stufe 2 – Flache Bälle': 'Kurzfassung; unter „Wissen“ ausführlich',
  // SCRUM-329: Daumen statt Textknöpfen, keine Hinweistexte, Grund nur beim abgesagten Termin, Check-in Frage für Frage.
  'Ich bin dabei': 'jetzt Daumen hoch; der Name für Vorlesegeräte bleibt',
  'Ich kann nicht': 'jetzt Daumen runter; der Name für Vorlesegeräte bleibt',
  Zusagen: 'jetzt Daumen hoch; der Name für Vorlesegeräte bleibt',
  Absagen: 'jetzt Daumen runter; der Name für Vorlesegeräte bleibt',
  'Sag dem Trainerteam, ob du dabei bist.': 'Hinweistext entfernt',
  'Sag für dein Kind zu oder ab.': 'Hinweistext entfernt',
  'aria-label: Grund bei Absage: Hallentraining im Januar': 'Termin ist nicht abgesagt: kein Feld',
  'aria-label: Grund bei Absage: Training morgen': 'Termin ist nicht abgesagt: kein Feld',
  'aria-label: Grund bei Absage: Training nächste Woche': 'Termin ist nicht abgesagt: kein Feld',
  'keine Angabe': 'heißt bei den Befindensfragen „Überspringen“',
  'aria-label: Hast du gerade Schmerzen oder fühlst du dich krank? Training gestern': 'Antippfelder statt Auswahlliste; die Frage steht als Überschrift der Gruppe',
  'Wie geht es dir?': 'Überschrift erst ab Frage 2 (self-report-panel.spec.ts)',
  Speichern: 'erst bei der letzten Frage, vorher „Weiter“',
  ', Platz 1': 'SCRUM-571: Vorlesetext steckt im Pokal („Goldpokal, Platz 1“)',
  Platz: 'SCRUM-571: Platz 2 und 3 liest man im Pokal („Silberpokal, Platz 2“)',
  'Die Woche geht von Montag bis Sonntag. Gezeigt werden die ersten fünf Plätze; bei gleichen Punkten teilt man sich den Platz.':
    'SCRUM-571: Erklärung nennt jetzt die ganze Mannschaft statt fünf Plätze',
};
/** Darf dazukommen: Überschriften und Wege, keine Angabe über jemanden. */
const NEW: readonly string[] = [
  'Hallo Jonas!', 'Hallo!', 'Termine', 'Wissen', 'Rangliste', 'MVP der Woche', 'MVP des Monats', 'Nächster Termin', 'Kennzahlen',
  'Bewertete Termine', 'Zugang', 'Alle Stufen', 'freiwillig', 'href: /ansicht/ich#zugang',
  // SCRUM-558: Überschriften der Gruppen und Wege; dieselben Angaben wie bisher, nur auf Terminkarte, Profilkopf und Kacheln verteilt.
  'Zu erledigen', 'Leistung', 'Belastung und Gesundheit', 'aria-label: Kennzahlen', 'href: /ansicht/ich#belastung',
  'Nächstes Training', 'Morgen · 17:30 Uhr', 'Kunstrasen', 'Rückennummer', 'TW · 14 Jahre', 'Geboren am 05.05.2012', '2,3', 'gut',
  // SCRUM-329: die eigene Absage mit Grund als Text, Schritte des Check-ins.
  'Grund:', 'Familienfeier', 'Grund ändern', 'aria-label: Grund ändern: Testspiel', 'Fertig', 'Überspringen', 'Weiter',
  'Die Antwort speichert den Check-in. Bei Schmerzen fragen wir noch kurz nach.',
  // Weg zu den Geräte-Einstellungen (SCRUM-572).
  'Einstellungen', 'href: /ansicht/ich/einstellungen',
  // SCRUM-571: Pokale und die neue Erklärung.
  'Goldpokal, Platz 1', 'Silberpokal, Platz 2',
  'Die Woche geht von Montag bis Sonntag. Gezeigt wird die ganze Mannschaft; bei gleichen Punkten teilt man sich den Platz. Pokale gibt es für die Plätze 1 bis 3 mit mehr als 0 Punkten.',
];
/** Neue Namen für Vorlesegeräte und die Zählung der Fragen (SCRUM-329). */
const NEW_SHAPES = [/^aria-label: Antwort: /, /^(aria-label: )?Frage \d von \d(: |$)/];
/** Steht in den Beispieldaten, geht aber weder Spieler noch Eltern etwas an. */
const SECRET = ['GEHEIM', 'Fremder Fritz', 'Nur für Fritz', 'Bänderriss', 'Interne Planung'];

/**
 * Wer was sieht, bleibt gleich (SCRUM-328): `contents-before.json` hält fest, was die lange Seite vor dem Umbau je Rolle,
 * Freigabe und Einwilligung zeigte und aus der Datenbank las. Verglichen wird mit allem, was die fünf Tabs zusammen zeigen.
 */
describe('Spieleransicht: sichtbare Inhalte vorher und nachher', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOW }));
  afterEach(() => vi.useRealTimers());

  async function collect(scenario: MemberScenario) {
    const firebase = new FakeFirebase();
    seedScenario(firebase, scenario);
    TestBed.configureTestingModule({ providers: [provideRouter(ANY_ROUTE), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(true) } }] });
    const session = TestBed.inject(SessionService);
    session.role.set(scenario.role);
    session.uid.set('uid-1');
    session.email.set(scenario.email ?? null);
    session.playerId.set(isMember(scenario.role) && !scenario.unlinked ? 'p1' : null);
    firebase.calls.length = 0;
    const fixture = TestBed.createComponent(MemberView);
    const settle = async () => {
      for (let i = 0; i < 15; i++) {
        await new Promise((done) => setTimeout(done, 4));
        TestBed.tick();
        fixture.detectChanges();
        await fixture.whenStable();
      }
    };
    const contents = new Set<string>();
    for (const { path } of isMember(scenario.role) ? MEMBER_TABS : [{ path: '/ansicht' as const }]) {
      await openTab(path);
      for (const text of await collectContents(fixture.nativeElement as HTMLElement, settle)) contents.add(text);
    }
    return { contents, reads: new Set(firebase.calls) };
  }
  const recorded = (list: Readonly<Record<string, string>>, name: ScenarioName) => {
    const index = before.scenarios.indexOf(name);
    return Object.keys(list).filter((entry) => list[entry][index] === 'x');
  };

  it('die Aufzeichnung deckt genau die geprüften Fälle ab', () => {
    expect(before.scenarios).toEqual(Object.keys(SCENARIOS));
  });

  it.each(Object.keys(SCENARIOS) as ScenarioName[])('%s', async (name) => {
    const scenario: MemberScenario = SCENARIOS[name];
    const was = new Set(recorded(before.contents, name));
    const { contents, reads } = await collect(scenario);
    const missing = [...was].filter((text) => !contents.has(text));
    const added = [...contents].filter((text) => !was.has(text));
    if (isMember(scenario.role)) {
      expect(missing.filter((text) => !(text in GONE)), 'fehlt nach dem Umbau').toEqual([]);
      expect(added.filter((text) => !NEW.includes(text) && !NEW_SHAPES.some((shape) => shape.test(text))), 'war vorher nicht zu sehen').toEqual([]);
      for (const secret of SECRET) expect([...contents].filter((text) => text.includes(secret))).toEqual([]);
    } else {
      // Medizin und Scout: Wort für Wort dieselbe Seite.
      expect({ missing, added }).toEqual({ missing: [], added: [] });
    }
    // Dieselben Daten werden gelesen, kein Dokument mehr und keins weniger – außer dem freigegebenen Wissen (SCRUM-366):
    // Spieler und Eltern nur „Spieler und Eltern“; Medizin und Scout gar nicht.
    expect([...reads].sort()).toEqual([...recorded(before.reads, name), ...(isMember(scenario.role) && !scenario.unlinked ? ['watchShared:members'] : [])].sort());
  });
});
