import { TestBed } from '@angular/core/testing';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { injuryRisk } from '../../core/analysis/risk';
import { type Player, playerFromDoc } from '../../core/player/player';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { ComplaintSignal } from './complaint-signal';

/**
 * Beschwerden-Prüfhinweis im Profil (SCRUM-273): gemeldete Schmerzen bei Belastung 0 ergeben keine Entwarnung,
 * sondern einen eigenen, deutlichen Hinweis; keine Antwort heißt „keine Angabe“.
 */
describe('ComplaintSignal (Profil)', () => {
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const doc = { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted', complaintConsent: true };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-30T12:00:00+01:00'));
  });
  afterEach(() => vi.useRealTimers());

  async function render(role: Role, wellness: Record<string, unknown>[], player: Player = playerFromDoc('p1', doc)) {
    const firebase = new FakeFirebase();
    wellness.forEach((entry, i) => firebase.selfReports.set('p1', 'wellness', `e${i}`, entry));
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set(role);
    const reports = TestBed.inject(SelfReportsService);
    reports.start('p1');
    const fixture = TestBed.createComponent(ComplaintSignal);
    fixture.componentRef.setInput('player', player);
    const root = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      TestBed.tick();
      fixture.detectChanges();
      expect(reports.wellnessReadable()).toBe(true);
    });
    fixture.detectChanges();
    return root;
  }

  it('Schmerzen und Belastung 0: Belastung „Noch nicht beurteilbar“, dazu deutlicher Prüfhinweis statt Entwarnung', async () => {
    const player = playerFromDoc('p1', doc);
    expect(injuryRisk(player, [], [], [], new Date('2026-11-30T12:00:00')).level).toBe('Noch nicht beurteilbar');
    const root = await render('trainer', [{ date: '2026-11-29', fatigue: 7, sleep: 7, soreness: 7, stress: 7, complaint: 'pain', painArea: 'knee' }], player);
    const alert = root.querySelector('[data-test="complaint-reported"]');
    expect(alert?.getAttribute('role')).toBe('alert');
    expect(text(alert)).toContain('Beschwerden gemeldet – vorrangig prüfen');
    expect(text(alert)).toContain('Schmerzen (Knie) gemeldet am 29.11.2026');
    expect(text(alert)).toContain('Spieler persönlich prüfen – bei Bedarf medizinisch abklären lassen.');
    expect(text(alert)).toContain('keine Entwarnung');
    // Kein automatisches Okay und keine Sperre.
    expect(text(alert)).toContain('Kein automatisches Okay und keine automatische Sperre');
    expect(text(alert)).not.toMatch(/\bfit\b|nicht einsetzen|Diagnose:/i);
  });

  it('Krankheit bei laufender Verletzung: Kontext Vorverletzung (Medizin sieht es auch)', async () => {
    const player = playerFromDoc('p1', { ...doc, status: 'Verletzt' });
    const root = await render('physio', [{ date: '2026-11-30', complaint: 'ill' }], player);
    expect(text(root.querySelector('[data-test="complaint-context"]'))).toBe('Kontext: Aktuell als verletzt eingetragen');
  });

  it('keine Antwort: „keine Angabe“, nicht „beschwerdefrei“', async () => {
    const root = await render('trainer', [{ date: '2026-11-29', fatigue: 5 }]);
    expect(root.querySelector('[data-test="complaint-reported"]')).toBeNull();
    expect(text(root.querySelector('[data-test="complaint-unknown"]'))).toBe('Beschwerden: keine aktuelle Angabe – das heißt nicht beschwerdefrei.');
  });

  it('ausdrücklich „keine Beschwerden“: ruhige Zeile mit Datum', async () => {
    const root = await render('trainer', [{ date: '2026-11-28', complaint: 'none' }]);
    expect(text(root.querySelector('[data-test="complaint-none"]'))).toBe('Beschwerden: zuletzt keine angegeben (am 28.11.2026)');
  });

  it('ohne Zusatz-Einwilligung wird nicht gefragt – keine Zeile; Spieler, Eltern und Scouts sehen nie etwas', async () => {
    let root = await render('trainer', [], playerFromDoc('p1', { ...doc, complaintConsent: false }));
    expect(text(root)).toBe('');
    for (const role of ['player', 'parent', 'scout'] as const) {
      TestBed.resetTestingModule();
      root = await render(role, [{ date: '2026-11-29', complaint: 'pain' }]);
      expect(text(root)).toBe('');
    }
  });
});
