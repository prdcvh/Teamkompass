import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject, EMPTY } from 'rxjs';
import { LayoutService } from '../../core/shell/layout.service';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { visibleText } from '../../core/testing/visible-text';
import { Profile } from './profile';
import { clickByText, isMobile, q, qa, root, settle, text, typeInto, renderProfileExtras } from './testing/profile-fixture';

describe('Profile: Zusatzdaten', () => {
  afterEach(() => vi.useRealTimers());
  let firebase: FakeFirebase;

  async function renderExtras(...args: Parameters<typeof renderProfileExtras>) {
    const result = await renderProfileExtras(...args);
    firebase = result.firebase;
    return result.fixture;
  }

  it('zeigt Förderplan, Abwesenheiten und Messwerte mit Verlaufsdiagramm', async () => {
    const fixture = await renderExtras();
    const items = qa(fixture, 'tk-profile-extras .items').map(text);
    expect(items[0]).toContain('In Arbeit');
    expect(items[0]).toContain('Orientierung');
    expect(items[0]).toContain('Ziel bis 01.12.2026');
    expect(items[0]).toContain('Selbstreflexion: Lief gut');
    expect(items[0]).toContain('Trainerreview: Weiter so');
    expect(items[1]).toContain('Verletzung · Zerrung');
    expect(items[1]).toContain('seit 01.01.2020 · Ende offen');
    expect(items[1]).toContain('01.08.2026 – 10.08.2026');
    expect(items[2]).toContain('01.10.2026');
    expect(items[2]).toContain('155 cm · 43 kg · BMI 17,9');
    expect(q(fixture, 'tk-profile-extras svg')).not.toBeNull(); // Diagramm nur sichtbar, wenn die Messungen jünger als 12 Monate sind
  });

  it('zeigt die Wachstumsgeschwindigkeit mit Tabelle unter den Messwerten (SCRUM-254)', async () => {
    const fixture = await renderExtras();
    const card = text(q(fixture, 'tk-growth-velocity-card'));
    expect(card).toContain('Wachstumsgeschwindigkeit');
    expect(card).toContain('cm/Jahr');
    expect(card).toContain('Messqualität nicht dokumentiert');
    expect(qa(fixture, 'tk-growth-velocity-card tbody tr').length).toBeGreaterThan(0);
  });

  it('Wachstumsverlauf: fehlende Werte sind direkt am Diagramm erklärt (SCRUM-339)', async () => {
    const fixture = await renderExtras('trainer', (f) => {
      f.records.playerRecords.set('p1/measurements', new Map([
        ['me1', { date: '2026-01-10', height: '150', weight: '40' }],
        ['me2', { date: '2026-06-10', height: '153', weight: '42' }],
      ]));
    });
    expect(visibleText(q(fixture, 'tk-growth-velocity-card')!)).toContain('Wo kein Balken steht, gibt es keinen Wert.');
  });

  it('die laufende Verletzung überlagert den Status und trennt Verfügbarkeit und Belastung', async () => {
    // Fester Zeitpunkt: der Wachstumshinweis zählt nur frische Messungen (SCRUM-157, SCRUM-305).
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-02T12:00:00') });
    const fixture = await renderExtras();
    expect(text(q(fixture, '.status-line'))).toContain('Verletzt');
    const risk = text(q(fixture, '.risk'));
    expect(risk).toContain('Belastung letzte 7 Tage');
    expect(risk).toContain('Schnitt der 3 Wochen davor');
    expect(risk).not.toContain('%');
    // Verfügbarkeit steht für sich: „Nicht einsetzen“ kommt nur von der Verletzung, nicht aus der Belastungsstufe.
    expect(risk).toContain('Verfügbarkeit (getrennt von der Belastung): Verletzt – Nicht einsetzen');
    // Die Verletzung hebt die Belastungsstufe nicht an. Die beiden Messwerte liegen nur 61 Tage auseinander: zu kurz für
    // eine Wachstumsrate (Mindestabstand 90 Tage, SCRUM-305), also auch kein Wachstumshinweis (vorher „2,5 cm/Monat“).
    expect(risk).not.toContain('Wachstumsschub');
    expect(q(fixture, '.risk')?.getAttribute('data-status')).toBe('insufficient');
  });

  it('Einheiten außerhalb des Teams (SCRUM-274): Gesamtbelastung +480, Teambelastung getrennt, keine Vollständigkeit', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-02T12:00:00') });
    const fixture = await renderExtras('trainer', (f) =>
      f.extraSessions.set('p1', 'x1', {
        playerId: 'p1', date: '2026-10-01', kind: 'match', minutes: 60, exertion: 8, setting: 'selection',
        originTeamId: null, originEventId: null, by: 'player', byUid: 'u1', createdAt: new Date(), updatedAt: new Date(),
      }),
    );
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-test="risk-load-scope"]'))).toContain('außerhalb des Teams 480');
    });
    const risk = text(q(fixture, '.risk'));
    expect(risk).toContain('Belastung letzte 7 Tage (alles Bekannte)480');
    expect(risk).toContain('Termine dieses Teams 0');
    expect(risk).toContain('Was nicht eingetragen ist, fehlt');
    expect(text(q(fixture, 'tk-extra-sessions-card'))).toContain('60 Min. × Anstrengung 8 = 480');
    // Gelöscht: die Rechnung aktualisiert sich sofort.
    void firebase.extraSessions.deleteExtraSession('p1', 'x1');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-test="risk-load-scope"]'))).toContain('außerhalb des Teams 0');
    });
  });

  it('ohne lesbare Einheiten außerhalb des Teams: „nur dieses Team“ (SCRUM-274)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fixture = await renderExtras('trainer', (f) => f.extraSessions.watchErrors.set('p1', { code: 'permission-denied' }));
    const risk = text(q(fixture, '.risk'));
    expect(risk).toContain('Belastung letzte 7 Tage (nur dieses Team)');
    expect(risk).toContain('Nur Termine dieses Teams');
  });

  it('Belastungsampel: markierte Messung, die den Wachstumshinweis ändern würde, ist gekennzeichnet (SCRUM-306)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-02T12:00:00') });
    const flaggedNewest = (fb: FakeFirebase) => {
      fb.records.playerRecords.set('p1/measurements', new Map([
        ['me1', { date: '2026-07-01', height: '150', weight: '40' }],
        ['me2', { date: '2026-10-01', height: '154', weight: '43', quality: 'flagged', flags: ['height-spread'] }],
      ]));
    };
    const fixture = await renderExtras('trainer', flaggedNewest);
    expect(text(q(fixture, '[data-test="risk-measurement-check"]'))).toBe('Einordnung unsicher – Messung prüfen');
    expect(text(q(fixture, '.risk'))).toContain('Messung vom 01.10.2026 zur Prüfung markiert');
    // Die Stufe bleibt: die markierte Messung zählt für die Rate weiterhin nicht.
    expect(q(fixture, '.risk')?.getAttribute('data-status')).toBe('insufficient');
    TestBed.resetTestingModule();
    const plain = await renderExtras();
    expect(q(plain, '[data-test="risk-measurement-check"]')).toBeNull();
  });

  it('legt einen Förderplan an und prüft Pflichtfelder', async () => {
    const fixture = await renderExtras();
    clickByText(fixture, 'tk-profile-extras .block-head button', 'Förderplan anlegen');
    await settle(fixture);
    const dialog = q<HTMLElement>(fixture, 'tk-plan-dialog')!;
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(text(dialog.querySelector('#err-focus'))).toBe('Bitte einen Schwerpunkt eingeben.');
    expect(text(dialog.querySelector('#err-goal'))).toBe('Bitte ein Ziel eingeben.');
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="focus"]')!, 'Mut');
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="goal"]')!, 'Mehr 1 gegen 1');
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect([...firebase.records.playerRecords.get('p1/developmentPlans')!.values()].some((data) => data['focus'] === 'Mut')).toBe(true));
    await settle(fixture);
    expect(text(qa(fixture, 'tk-profile-extras .items')[0])).toContain('Mut');
  });

  it('trägt eine Abwesenheit ein; ein offenes Ende geht nur bei einer Verletzung', async () => {
    const fixture = await renderExtras();
    clickByText(fixture, 'tk-profile-extras .block-head button', 'Abwesenheit eintragen');
    await settle(fixture);
    const dialog = q<HTMLElement>(fixture, 'tk-absence-dialog')!;
    typeInto(dialog.querySelector<HTMLSelectElement>('select[name="reason"]')!, 'Klassenfahrt', 'change');
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="from"]')!, '2026-10-12');
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(text(dialog.querySelector('#err-to'))).toContain('Enddatum');
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="to"]')!, '2026-10-16');
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect([...firebase.records.playerRecords.get('p1/absences')!.values()].some((data) => data['label'] === 'Klassenfahrt')).toBe(true));
    // Das Event vom 01.09. liegt nicht in der Klassenfahrt, wohl aber in der laufenden Verletzung ohne Ende (seit 2020):
    // der Spieler wird dafür automatisch auf „Fehlt“ gesetzt (SCRUM-18).
    await vi.waitFor(() => expect(firebase.ratings.ratings.get('e1')?.get('p1')).toMatchObject({ attendance: 'absent', autoAbsence: true, note: 'Verletzung · Zerrung (Ende offen)' }));
  });

  it('trägt eine Messung ein und prüft die Werte', async () => {
    const fixture = await renderExtras();
    clickByText(fixture, 'tk-profile-extras .block-head button', 'Messung eintragen');
    await settle(fixture);
    const dialog = q<HTMLElement>(fixture, 'tk-measurement-dialog')!;
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(text(dialog.querySelector('#err-height'))).toContain('Größe');
    expect(text(dialog.querySelector('.guide'))).toContain('Schuhe aus');
    expect(dialog.querySelector('input[name="height3"]')).toBeNull();
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="height1"]')!, '155,5');
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="height2"]')!, '156,0');
    await settle(fixture);
    // Abweichung 0,5 cm: dritte Messung wird angefordert, Speichern geht noch nicht
    expect(text(dialog.querySelector('#status-height'))).toContain('drittes Mal');
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(text(dialog.querySelector('#err-height'))).toContain('drittes Mal');
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="height3"]')!, '155,7');
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="weight1"]')!, '48');
    await settle(fixture);
    expect(text(dialog.querySelector('#status-height'))).toContain('Verwendet: 155,7 cm');
    expect(text(dialog)).toContain('Alter am Messtag');
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await vi.waitFor(() =>
      expect([...firebase.records.playerRecords.get('p1/measurements')!.values()].find((data) => data['height'] === '155.7')).toMatchObject({ weight: '48', heightReadings: [155.5, 156, 155.7], weightReadings: [48], quality: 'verified' }),
    );
    await settle(fixture);
    const items = qa(fixture, 'tk-profile-extras .items li').map(text);
    expect(items.find((item) => item.includes('155,7 cm'))).toContain('Messung geprüft');
    expect(items.find((item) => item.includes('155,7 cm'))).toContain('Größe gemessen: 155,5 / 156 / 155,7 cm');
    expect(items.find((item) => item.includes('150 cm'))).toContain('Messqualität nicht dokumentiert');
  });

  it('Sitzhöhe mit Sitzkasten und Korrektur einer Bestandsmessung mit Grund', async () => {
    const fixture = await renderExtras();
    clickByText(fixture, 'tk-profile-extras .block-head button', 'Messung eintragen');
    await settle(fixture);
    const dialog = q<HTMLElement>(fixture, 'tk-measurement-dialog')!;
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="height1"]')!, '156');
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="height2"]')!, '156,2');
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="sitting1"]')!, '120');
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(text(dialog)).toContain('Sitzkastens');
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="boxHeight"]')!, '40');
    await settle(fixture);
    expect(text(dialog)).toContain('Verwendet: 80 cm Sitzhöhe');
    expect(text(dialog)).toContain('Beinlänge (Größe − Sitzhöhe): 76,1 cm');
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await vi.waitFor(() =>
      expect([...firebase.records.playerRecords.get('p1/measurements')!.values()].find((data) => data['height'] === '156.1')).toMatchObject({ sittingReadings: [120], sittingBoxCm: 40, sittingHeight: 80 }),
    );
    await settle(fixture);
    expect(qa(fixture, 'tk-profile-extras .items li').map(text).find((item) => item.includes('156,1 cm'))).toContain('Sitzhöhe: 80 cm (abgelesen 120 cm, Sitzkasten 40 cm abgezogen)');

    // Bestandsmessung korrigieren: nur mit Grund
    qa<HTMLButtonElement>(fixture, 'tk-profile-extras button').find((entry) => entry.getAttribute('aria-label') === 'Messung bearbeiten: 01.08.2026')!.click();
    await settle(fixture);
    expect(text(dialog)).toContain('Messqualität nicht dokumentiert');
    expect(dialog.querySelector('input[name="height2"]')).toBeNull();
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="height1"]')!, '151');
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(text(dialog.querySelector('#err-reason'))).toContain('warum');
    typeInto(dialog.querySelector<HTMLTextAreaElement>('textarea[name="reason"]')!, 'Tippfehler');
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(firebase.records.playerRecords.get('p1/measurements')!.get('me1')).toMatchObject({ height: '151', changes: [{ reason: 'Tippfehler' }] }));
    await settle(fixture);
    expect(qa(fixture, 'tk-profile-extras .items li').map(text).find((item) => item.includes('151 cm'))).toContain('Tippfehler (vorher 150 cm · 40 kg');
  });

  it('Medizin sieht Einzelmessungen und Sitzhöhe, aber keinen Messassistenten', async () => {
    const fixture = await renderExtras('physio');
    expect(q(fixture, 'tk-measurement-dialog')).toBeNull();
    expect(text(q(fixture, 'tk-profile-extras'))).toContain('Messqualität nicht dokumentiert');
  });

  describe('Messung bestätigen (SCRUM-387)', () => {
    const flagged = (firebase: FakeFirebase) => firebase.records.playerRecords.get('p1/measurements')!.set('me2', { date: '2026-10-01', height: '149', weight: '43', quality: 'flagged', flags: ['height-drop'] });
    const button = (fixture: Awaited<ReturnType<typeof renderExtras>>, label: string) => qa<HTMLButtonElement>(fixture, 'tk-profile-extras button').find((entry) => entry.getAttribute('aria-label') === label);

    it('Trainer bestätigt mit Begründung: Markierung weg, „Geprüft am … von …“ sichtbar, Zurücknehmen möglich', async () => {
      const fixture = await renderExtras('trainer', flagged);
      const session = TestBed.inject(SessionService);
      session.uid.set('coach1');
      session.displayName.set('Trainer Test');
      fixture.detectChanges();
      await settle(fixture);
      const item = () => qa(fixture, 'tk-profile-extras .items li').map(text).find((entry) => entry.includes('149 cm'))!;
      expect(item()).toContain('Messung prüfen');
      expect(item()).toContain('Prüfen:');
      button(fixture, 'Messung stimmt: 01.10.2026')!.click();
      await settle(fixture);
      typeInto(q<HTMLTextAreaElement>(fixture, 'tk-profile-extras textarea.tk-input[placeholder^="z. B. Spieler"]')!, 'Zweimal nachgemessen');
      await settle(fixture);
      clickByText(fixture, 'tk-profile-extras .confirm-actions button', 'Messung stimmt');
      await vi.waitFor(() => expect(firebase.records.playerRecords.get('p1/measurements')!.get('me2')).toMatchObject({ height: '149', review: { by: 'Trainer Test', byUid: 'coach1', reason: 'Zweimal nachgemessen' } }));
      await settle(fixture);
      expect(item()).toContain('Messung geprüft');
      expect(item()).not.toContain('Prüfen:');
      expect(item()).toMatch(/Geprüft am \d{2}\.\d{2}\.\d{4} von Trainer Test: Zweimal nachgemessen/);
      expect(button(fixture, 'Messung stimmt: 01.10.2026')).toBeUndefined();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(button(fixture, 'Bestätigung zurücknehmen: 01.10.2026')!.disabled).toBe(false);
      });
      button(fixture, 'Bestätigung zurücknehmen: 01.10.2026')!.click();
      await vi.waitFor(() => expect(firebase.records.playerRecords.get('p1/measurements')!.get('me2')).not.toHaveProperty('review'));
      await settle(fixture);
      expect(item()).toContain('Messung prüfen');
    });

    it('Medizin kann bestätigen; unmarkierte Messungen haben keinen Knopf', async () => {
      const fixture = await renderExtras('physio', flagged);
      TestBed.inject(SessionService).uid.set('medic1');
      fixture.detectChanges();
      await settle(fixture);
      expect(button(fixture, 'Messung stimmt: 01.10.2026')).toBeDefined();
      expect(button(fixture, 'Messung stimmt: 01.08.2026')).toBeUndefined();
      expect(button(fixture, 'Messung bearbeiten: 01.10.2026')).toBeUndefined();
    });
  });

  it('löscht erst nach Bestätigung', async () => {
    const fixture = await renderExtras();
    const button = qa<HTMLButtonElement>(fixture, 'tk-profile-extras button').find((entry) => entry.getAttribute('aria-label') === 'Messung löschen: 01.08.2026')!;
    button.click();
    await settle(fixture);
    expect(firebase.calls.some((call) => call.startsWith('deletePlayerRecord'))).toBe(false);
    expect(text(q(fixture, 'tk-profile-extras .confirm-actions')?.parentElement)).toContain('die Messung vom 01.08.2026');
    clickByText(fixture, 'tk-profile-extras .confirm-actions button', 'Endgültig löschen');
    await vi.waitFor(() => expect(firebase.calls).toContain('deletePlayerRecord:p1:measurements:me1'));
  });

  it('zeigt Ladefehler der Zusatzdaten mit „Erneut versuchen“', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    isMobile.set(false);
    firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit' });
    firebase.records.watchPlayerRecordsError = { code: 'permission-denied' };
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        { provide: LayoutService, useValue: { isMobile } },
        { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({})) } },
        { provide: Router, useValue: { navigate: vi.fn(), events: EMPTY } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(Profile);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '.notice'))).toContain('Zusatzdaten konnten nicht geladen werden');
    });
  });

  it('maskiert Texte der Zusatzdaten (keine unmaskierte HTML-Ausgabe)', async () => {
    const fixture = await renderExtras();
    firebase.records.playerRecords.get('p1/developmentPlans')!.set('dp2', { focus: '<img src=x onerror=alert(1)>', goal: '<b>fett</b>', status: 'Offen', createdAt: '2026-10-01' });
    firebase.records.playerRecords.get('p1/developmentPlans')!.set('dp1', { ...firebase.records.playerRecords.get('p1/developmentPlans')!.get('dp1') });
    // Echtzeit-Update über Speichern eines weiteren Eintrags
    await firebase.records.savePlayerRecord('p1', 'absences', 'ab3', { kind: 'absence', label: '<script>x</script>', from: '2026-10-01', to: '2026-10-02' });
    await firebase.records.savePlayerRecord('p1', 'developmentPlans', 'dp3', { focus: '<img src=x onerror=alert(1)>', goal: '<b>fett</b>', status: 'Offen', createdAt: '2026-10-02' });
    await settle(fixture);
    expect(root(fixture).querySelector('tk-profile-extras img')).toBeNull();
    expect(root(fixture).querySelector('tk-profile-extras b')).toBeNull();
    expect(root(fixture).querySelector('tk-profile-extras script')).toBeNull();
    expect(text(q(fixture, 'tk-profile-extras'))).toContain('<img src=x onerror=alert(1)>');
  });
});
