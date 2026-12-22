import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { TEAM_COMPARISON_NOTE } from '../../core/records/maturity-comparison';
import { maturityAt, percentText } from '../../core/records/maturity';
import { MaturityComparisonService } from '../../core/records/maturity-comparison.service';
import { MaturityService } from '../../core/records/maturity.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import type { FakeFirebase as FakeFirebaseType } from '../../core/testing/fake-firebase';
import { q, qa, renderProfile, renderProfileExtras, settle, text, typeInto } from './testing/profile-fixture';

/** Reife-Kompass im Spielerprofil (SCRUM-190). Jonas (p1) ist am 05.05.2012 geboren, heute = 03.11.2026 (14,5 Jahre). */
describe('Profil: Reife-Kompass', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-03T12:00:00') }));
  afterEach(() => vi.useRealTimers());

  const measurements = (firebase: FakeFirebaseType) =>
    firebase.records.playerRecords.set(
      'p1/measurements',
      new Map([
        ['me1', { date: '2026-04-01', height: '160', weight: '47' }],
        ['me2', { date: '2026-10-01', height: '165', weight: '51' }],
      ]),
    );
  const parents = { playerId: 'p1', sex: 'm', parentsConsent: true, motherHeight: 168, fatherHeight: 182, updatedAt: '2026-11-01T10:00:00.000Z' };
  const card = (fixture: { nativeElement: unknown }) => q<HTMLElement>(fixture, 'tk-maturity-card');
  const expected = (date: string, height: number, weight: number) =>
    maturityAt({ id: date, date, height, weight }, '2012-05-05', { sex: 'm', parentsConsent: true, motherHeight: 168, fatherHeight: 182 })!;

  /** Mitspieler desselben Jahrgangs mit vollständigen Angaben; Größe je Spieler. */
  const mates = (firebase: FakeFirebaseType, count: number, height = '165', consentStatus = 'granted') => {
    for (let i = 0; i < count; i += 1) {
      const id = `x${i}`;
      firebase.players.players.set(id, { name: `Mitspieler ${i}`, positions: ['ST'], number: 20 + i, birthdate: `2012-05-${String(5 + i).padStart(2, '0')}`, status: 'Fit', consentStatus });
      firebase.maturity.docs.set(id, { ...parents, playerId: id });
      firebase.records.playerRecords.set(`${id}/measurements`, new Map([['me1', { date: '2026-10-01', height, weight: '51' }]]));
    }
  };

  it('zeigt dem Trainer Reifestand, Einordnung im Team-Vergleich, Hinweis zu den Noten und den Verlauf', async () => {
    const { fixture, firebase } = await renderProfile({
      setup: (firebase) => {
        measurements(firebase);
        firebase.maturity.docs.set('p1', parents);
        mates(firebase, 9, '145');
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="maturity-standing"]')).not.toBeNull();
    });
    const latest = expected('2026-10-01', 165, 51);
    const earlier = expected('2026-04-01', 160, 47);
    const content = text(card(fixture));
    expect(text(q(fixture, '.maturity-percent'))).toBe(percentText(latest.percent));
    expect(content).toContain('der geschätzten Erwachsenengröße');
    // SCRUM-386: 20 cm größer als die neun Mitspieler → früher; angezeigt wird nur die Anzahl, keine Werte oder Namen.
    expect(text(q(fixture, '[data-test="maturity-standing"]'))).toBe('im Vergleich zur Mannschaft früher');
    expect(text(q(fixture, '[data-test="maturity-comparison"]'))).toContain('Verglichen mit 9 anderen Spielern der Mannschaft.');
    expect(text(q(fixture, '[data-test="maturity-comparison-note"]'))).toBe(TEAM_COMPARISON_NOTE);
    expect(content).not.toContain('Mitspieler');
    expect(content).not.toMatch(/früh entwickelt\b.*85|85–95|über 95 %/);
    // Je Mitspieler wird genau einmal gelesen, ohne Dauer-Abo.
    expect(firebase.maturity.calls.filter((call) => call === 'readMaturity:x0')).toHaveLength(1);
    expect(firebase.maturity.calls.filter((call) => call.startsWith('watchMaturity'))).toEqual(['watchMaturity:p1']);
    expect(firebase.maturity.calls).not.toContain('readMaturity:p2'); // Einwilligung nicht erteilt
    expect(text(q(fixture, '[data-test="maturity-sentence"]'))).toBe(
      `Stand 01.10.2026 · etwa ${percentText(latest.percent)} der geschätzten Erwachsenengröße (heute 165 cm, geschätzt ca. ${Math.round(latest.predictedAdultCm)} cm erwachsen)`,
    );
    // Datengrundlage, Eingabestand und Methodenversion (SCRUM-256)
    expect(text(q(fixture, '[data-test="maturity-basis"]'))).toContain('2 mit Größe vom 01.04.2026 bis 01.10.2026, davon 2 mit Reifewert');
    expect(text(q(fixture, '[data-test="maturity-inputs-date"]'))).toBe('Angaben für die Berechnung gespeichert am 01.11.2026');
    expect(text(q(fixture, '[data-test="maturity-method"]'))).toContain('Methodenversion 1.1');
    expect(text(q(fixture, '[data-test="maturity-range"]'))).toContain('keine Sicherheitsangabe');
    expect(q(fixture, '[data-test="maturity-causes"]')).toBeNull();
    expect(text(q(fixture, '[data-test="maturity-phv"]'))).toContain('nicht automatisch');
    expect(text(q(fixture, '[data-test="maturity-help"]'))).toContain('kein Knochenalter');
    expect(content).toContain('Noten und Tests im Licht des Reifestands lesen');
    expect(content).toContain('nicht umgerechnet');
    expect(content).toContain('nur für Trainer und Medizin sichtbar');
    expect(q(fixture, '.maturity-standing')?.getAttribute('data-standing')).toBe('earlier');
    const rows = qa(fixture, 'tk-maturity-card .items li').map(text);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('01.10.2026');
    expect(rows[1]).toContain(percentText(earlier.percent));
  });

  it('zu wenige Vergleichswerte: nur die Prozentzahl und der Grund mit Anzahl (SCRUM-386)', async () => {
    const { fixture, firebase } = await renderProfile({
      setup: (fb) => {
        measurements(fb);
        fb.maturity.docs.set('p1', parents);
        mates(fb, 4);
        mates(fb, 0);
        fb.players.players.set('r1', { name: 'Widerruf', positions: ['ST'], number: 30, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'revoked' });
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="maturity-too-few"]')).not.toBeNull();
    });
    expect(text(q(fixture, '[data-test="maturity-too-few"]'))).toContain('zu wenige Vergleichswerte: 4 von mindestens 8');
    expect(q(fixture, '.maturity-percent')).not.toBeNull();
    expect(q(fixture, '[data-test="maturity-standing"]')).toBeNull();
    expect(firebase.maturity.calls).not.toContain('readMaturity:r1'); // widerrufen
  });

  it('nicht ladbare Vergleichswerte werden genannt und lassen sich erneut laden (SCRUM-386)', async () => {
    const { fixture, firebase } = await renderProfile({
      setup: (fb) => {
        measurements(fb);
        fb.maturity.docs.set('p1', parents);
        mates(fb, 9);
        fb.maturity.readError = new Error('offline');
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="maturity-comparison-failed"]')).not.toBeNull();
    });
    expect(text(q(fixture, '[data-test="maturity-too-few"]'))).toContain('0 von mindestens 8');
    firebase.maturity.readError = null;
    q<HTMLButtonElement>(fixture, '[data-test="maturity-comparison-failed"] button')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-test="maturity-standing"]'))).toBe('im Vergleich zur Mannschaft ähnlich');
    });
    expect(q(fixture, '[data-test="maturity-comparison-failed"]')).toBeNull();
  });

  it('widerruft ein Mitspieler, zählt er sofort nicht mehr mit (SCRUM-386)', async () => {
    const { fixture, firebase } = await renderProfile({
      setup: (fb) => {
        measurements(fb);
        fb.maturity.docs.set('p1', parents);
        mates(fb, 9);
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-test="maturity-comparison"]'))).toContain('9 anderen Spielern');
    });
    firebase.players.players.set('x0', { ...firebase.players.players.get('x0')!, consentStatus: 'revoked' });
    firebase.players.emitPlayers();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-test="maturity-comparison"]'))).toContain('8 anderen Spielern');
    });
  });

  it('ohne Angaben: kein Wert, sondern was fehlt; Größenfelder gesperrt bis zum Häkchen; Speichern berechnet den Wert', async () => {
    const { fixture, firebase } = await renderProfile({ setup: measurements });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="maturity-missing"]')).not.toBeNull();
    });
    expect(q(fixture, '.maturity-percent')).toBeNull();
    expect(text(q(fixture, '[data-test="maturity-missing"]'))).toContain('Geschlecht für die Berechnung, Einverständnis der Eltern zur Speicherung ihrer Größe');
    const mother = q<HTMLInputElement>(fixture, 'input[name="motherHeight"]')!;
    const father = q<HTMLInputElement>(fixture, 'input[name="fatherHeight"]')!;
    expect(mother.disabled).toBe(true);
    expect(father.disabled).toBe(true);

    typeInto(q<HTMLSelectElement>(fixture, 'select[name="sex"]')!, 'm', 'change');
    const consent = q<HTMLInputElement>(fixture, 'input[name="parentsConsent"]')!;
    consent.checked = true;
    consent.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(mother.disabled).toBe(false);
    typeInto(mother, '168');
    typeInto(father, '182');
    q<HTMLFormElement>(fixture, 'tk-maturity-card form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(firebase.maturity.docs.get('p1')).toBeDefined());
    expect(firebase.maturity.docs.get('p1')).toMatchObject({ playerId: 'p1', sex: 'm', parentsConsent: true, motherHeight: 168, fatherHeight: 182 });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '.maturity-percent'))).toBe(percentText(expected('2026-10-01', 165, 51).percent));
    });
  });

  it('Häkchen entfernen löscht beim Speichern die Größen der Eltern', async () => {
    const { fixture, firebase } = await renderProfile({
      setup: (fb) => {
        measurements(fb);
        fb.maturity.docs.set('p1', parents);
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, 'input[name="parentsConsent"]')).not.toBeNull();
    });
    const consent = q<HTMLInputElement>(fixture, 'input[name="parentsConsent"]')!;
    consent.checked = false;
    consent.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(text(card(fixture))).toContain('werden die gespeicherten Größen der Eltern beim Speichern gelöscht');
    q<HTMLFormElement>(fixture, 'tk-maturity-card form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(firebase.maturity.docs.get('p1')?.['parentsConsent']).toBe(false));
    expect(firebase.maturity.docs.get('p1')).toMatchObject({ motherHeight: null, fatherHeight: null, sex: 'm' });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '.maturity-percent')).toBeNull();
    });
  });

  it('Herkunft der Elterngröße: speichern und in der Karte anzeigen, Bestand = nicht angegeben (SCRUM-303)', async () => {
    const { fixture, firebase } = await renderProfile({
      setup: (fb) => {
        measurements(fb);
        fb.maturity.docs.set('p1', parents);
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="maturity-parent-basis"]')).not.toBeNull();
    });
    expect(text(q(fixture, '[data-test="maturity-parent-basis"]'))).toContain('Mutter: Herkunft nicht angegeben · Vater: Herkunft nicht angegeben');
    typeInto(q<HTMLSelectElement>(fixture, 'select[name="motherSource"]')!, 'measured', 'change');
    typeInto(q<HTMLSelectElement>(fixture, 'select[name="fatherSource"]')!, 'reported', 'change');
    q<HTMLFormElement>(fixture, 'tk-maturity-card form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(firebase.maturity.docs.get('p1')?.['motherHeightSource']).toBe('measured'));
    expect(firebase.maturity.docs.get('p1')).toMatchObject({ fatherHeightSource: 'reported' });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-test="maturity-parent-basis"]'))).toContain('Mutter: gemessen · Vater: angegeben');
    });
  });

  it('prüft die Größe der Eltern', async () => {
    const { fixture, firebase } = await renderProfile({ setup: (fb) => fb.maturity.docs.set('p1', { ...parents, motherHeight: null, fatherHeight: null }) });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, 'input[name="motherHeight"]')).not.toBeNull();
    });
    typeInto(q<HTMLInputElement>(fixture, 'input[name="motherHeight"]')!, '17');
    q<HTMLFormElement>(fixture, 'tk-maturity-card form')!.dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(text(q(fixture, 'tk-maturity-card .error'))).toContain('100 bis 250');
    expect(firebase.maturity.docs.get('p1')?.['motherHeight']).toBeNull();
  });

  it('außerhalb von 12 bis 15 Jahren erscheint kein Wert', async () => {
    const { fixture } = await renderProfile({
      setup: (firebase) => {
        measurements(firebase);
        firebase.maturity.docs.set('p1', parents);
        firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2010-05-05', status: 'Fit', consentStatus: 'granted' });
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="maturity-age"]')).not.toBeNull();
    });
    expect(q(fixture, '.maturity-percent')).toBeNull();
  });

  it('widerrufene Einwilligung: kein Reifestand, kein Verlauf, kein Formular (SCRUM-252)', async () => {
    const { fixture, firebase } = await renderProfile({
      setup: (fb) => {
        measurements(fb);
        fb.maturity.docs.set('p1', parents);
        fb.players.players.set('p1', { ...fb.players.players.get('p1'), consentStatus: 'revoked' });
      },
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="maturity-stopped"]')).not.toBeNull();
    });
    expect(text(q(fixture, '[data-test="maturity-stopped"]'))).toContain('nicht mehr berechnet');
    expect(q(fixture, '.maturity-percent')).toBeNull();
    expect(qa(fixture, 'tk-maturity-card .items li')).toHaveLength(0);
    expect(q(fixture, 'tk-maturity-card form')).toBeNull();
    // Nichts wurde automatisch gelöscht.
    expect(firebase.maturity.docs.get('p1')).toMatchObject({ motherHeight: 168 });
    expect(firebase.maturity.calls.filter((call) => call.startsWith('deleteMaturity') || call.startsWith('saveMaturity'))).toEqual([]);
  });

  it('neues Häkchen speichert den Nachweis (Tag und Konto) und zeigt ihn an (SCRUM-252)', async () => {
    const { fixture, firebase } = await renderProfile({ setup: measurements });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, 'input[name="parentsConsent"]')).not.toBeNull();
    });
    const consent = q<HTMLInputElement>(fixture, 'input[name="parentsConsent"]')!;
    consent.checked = true;
    consent.dispatchEvent(new Event('change'));
    await settle(fixture);
    typeInto(q<HTMLInputElement>(fixture, 'input[name="motherHeight"]')!, '168');
    typeInto(q<HTMLInputElement>(fixture, 'input[name="fatherHeight"]')!, '182');
    q<HTMLFormElement>(fixture, 'tk-maturity-card form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(firebase.maturity.docs.get('p1')).toBeDefined());
    expect(firebase.maturity.docs.get('p1')).toMatchObject({ parentsConsentDate: '2026-11-03', parentsConsentBy: 'trainer@example.test', parentsConsentByUid: 'uid-trainer' });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-test="maturity-consent-record"]'))).toContain('eingetragen am 03.11.2026 von trainer@example.test');
    });
  });

  describe('Offline und Wiederverbindung (SCRUM-252)', () => {
    it('Trainer: geänderte Angaben aus dem Server (nach Wiederverbindung) rechnen den Wert neu bzw. nehmen ihn weg', async () => {
      const { fixture, firebase } = await renderProfile({ setup: measurements });
      firebase.maturity.set('p1', parents);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(q(fixture, '.maturity-percent')).not.toBeNull();
      });
      const before = text(q(fixture, '.maturity-percent'));
      firebase.maturity.set('p1', { ...parents, fatherHeight: 192 });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(text(q(fixture, '.maturity-percent'))).not.toBe(before);
      });
      // Angaben auf einem anderen Gerät gelöscht → hier verschwindet der Wert, sobald die Änderung ankommt.
      firebase.maturity.set('p1', null);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(q(fixture, '.maturity-percent')).toBeNull();
      });
    });

    it('Medizin: lehnt der Server das Abo ab (Widerruf, nach Wiederverbindung), bleibt nichts sichtbar', async () => {
      const { fixture, firebase } = await renderProfileExtras('physio');
      firebase.maturity.set('p1', parents);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(q(fixture, '.maturity-percent')).not.toBeNull();
      });
      firebase.maturity.failListeners('p1', Object.assign(new Error('denied'), { code: 'permission-denied' }));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(q(fixture, '.maturity-percent')).toBeNull();
      });
      expect(text(card(fixture))).toContain('konnte nicht geladen werden');
      expect(TestBed.inject(MaturityService).inputs().motherHeight).toBeNull();
    });
  });

  it('Medizin sieht den Reifestand samt Team-Vergleich, aber kein Formular', async () => {
    const { fixture, firebase } = await renderProfileExtras('physio', (fb) => mates(fb, 8));
    firebase.maturity.set('p1', parents);
    // Fixture-Messungen: 01.10.2026 155 cm / 43 kg.
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-test="maturity-standing"]')).not.toBeNull();
    });
    expect(q(fixture, 'tk-maturity-card form')).toBeNull();
  });
});

describe('MaturityService: Rollen', () => {
  it.each(['player', 'parent', 'scout'] as const)('%s lädt die Angaben gar nicht erst', (role) => {
    const firebase = new FakeFirebase();
    firebase.maturity.docs.set('p1', { playerId: 'p1', sex: 'm', parentsConsent: true, motherHeight: 168, fatherHeight: 182 });
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set(role);
    const service = TestBed.inject(MaturityService);
    service.start('p1');
    expect(firebase.maturity.calls).toEqual([]);
    void TestBed.inject(MaturityComparisonService).ensure();
    expect(firebase.maturity.calls).toEqual([]);
    expect(service.state()).toBe('idle');
    expect(service.inputs().motherHeight).toBeNull();
  });

  it('Medizin darf nicht speichern', async () => {
    const firebase = new FakeFirebase();
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set('physio');
    const service = TestBed.inject(MaturityService);
    service.start('p1');
    await vi.waitFor(() => expect(service.state()).toBe('ready'));
    expect(await service.save({ sex: 'm', parentsConsent: true, motherHeight: 168, fatherHeight: 182 }, '2026-11-03')).toBe(false);
    expect(firebase.maturity.calls).not.toContain('saveMaturity:p1');
  });
});
