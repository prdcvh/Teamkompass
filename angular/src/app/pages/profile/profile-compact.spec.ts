import { TestBed } from '@angular/core/testing';
import { DEVELOPMENT_METHOD } from '../../core/profile/development';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { q, qa, renderProfile, settle, showView, text } from './testing/profile-fixture';

/**
 * Spielerprofil entschlackt (SCRUM-450, Teil 2 von SCRUM-426): Titel, Kennzahlen, Status und Aktionen stehen sofort da;
 * Methoden- und Erklärungstexte liegen hinter „?“ (Info-Knopf) oder einer Aufklappzeile – mit einem Tipp erreichbar und
 * weiterhin vollständig im Profil. Kurz-Warnungen, Sichtbarkeit und Einwilligung bleiben sichtbar.
 */
describe('Profil: kompakte Darstellung (SCRUM-450)', () => {
  /** Was ohne Tippen zu sehen ist: ohne geschlossene Info-Dialoge und ohne zugeklappte Bereiche (auch `<details>`). */
  const visible = (element: Element | null | undefined) => {
    if (!element) return '';
    const copy = element.cloneNode(true) as Element;
    copy.querySelectorAll('dialog:not([open]), [hidden], details:not([open]) > :not(summary)').forEach((node) => node.remove());
    return text(copy);
  };
  const infoButton = (host: Element | null | undefined, topic: string) => host?.querySelector<HTMLButtonElement>(`tk-info button[aria-label="Erklärung: ${topic}"]`) ?? null;
  const toggle = (host: Element | null | undefined, label: string) =>
    [...(host?.querySelectorAll<HTMLButtonElement>('tk-disclosure > button.toggle') ?? [])].find((button) => text(button).startsWith(label)) ?? null;

  it('Veröffentlichung der Noten: Status und Sichtbarkeitsregel sichtbar, die ausführliche Regel hinter „?“', async () => {
    const { fixture } = await renderProfile({ view: 'verwaltung', id: 'p1' });
    let panel: Element | null = null;
    await vi.waitFor(() => {
      fixture.detectChanges();
      panel = q(fixture, 'tk-grade-release-panel');
      expect(text(panel)).toContain('Noten sind nicht veröffentlicht.');
    });
    expect(visible(panel)).toContain('Nicht veröffentlicht');
    expect(visible(panel)).toContain('Werte sieht der Spieler immer, Kommentare nie.');
    expect(visible(panel)).toContain('Bewertung veröffentlichen');
    expect(visible(panel)).not.toContain('Spätere Noten erst nach der nächsten Veröffentlichung');
    expect(text(panel)).toContain('Spätere Noten erst nach der nächsten Veröffentlichung');
    expect(infoButton(panel, 'Was sehen Spieler und Eltern?')).not.toBeNull();
  });

  it('Notenverlauf: Zeitraum, Entwicklung und Hinweise sichtbar, die Berechnung hinter „?“ statt als Dauertext', async () => {
    const { fixture } = await renderProfile({ view: 'leistung', id: 'p1' });
    await settle(fixture);
    const card = q(fixture, 'tk-grade-trend-card')!;
    expect(visible(card.querySelector('[data-testid="trend-range"]'))).toMatch(/^Saison.*: \d{2}\.\d{2}\.\d{4} – /);
    expect(visible(card.querySelector('[data-testid="trend-development"]'))).toMatch(/^Entwicklung\s*zu wenig Daten/);
    expect(visible(card)).toContain('Für eine Aussage zur Entwicklung braucht es mindestens');
    expect(card.querySelector('details')).toBeNull();
    expect(visible(card)).not.toContain(DEVELOPMENT_METHOD.slice(0, 40));
    expect(text(card)).toContain(DEVELOPMENT_METHOD.slice(0, 40));
    expect(infoButton(card, 'Wie wird die Entwicklung berechnet?')).not.toBeNull();
  });

  it('Belastungsstufe: Grund, nächste Aktion und Kurz-Warnung sichtbar, alles Weitere in „Details zur Belastung“ (SCRUM-512, SCRUM-554)', async () => {
    const { fixture } = await renderProfile({ view: 'belastung', id: 'p1' });
    await settle(fixture);
    const risk = q(fixture, '.risk')!;
    expect(visible(risk.querySelector('[data-test="risk-disclaimer"]'))).toBe('Hinweis zur Trainingssteuerung – keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe.');
    expect(visible(risk)).toContain('Noch nicht beurteilbar');
    expect(visible(risk)).toContain('Keine erfassten Termine in den letzten 4 Wochen');
    expect(visible(risk)).toContain('Weiter Anwesenheit und Rückmeldungen erfassen.');
    for (const hidden of ['Regelwerk Version', 'Zu wenige, veraltete oder fehlende Angaben', 'Letzte 7 Tage', 'persönlicher Vergleich', 'Alter als Kontext']) {
      expect(visible(risk)).not.toContain(hidden);
      expect(text(risk)).toContain(hidden);
    }
    // Die Erklärung steht einmal, nicht zusätzlich zur Kurz-Warnung.
    expect(text(risk).split('Zu wenige, veraltete oder fehlende Angaben')).toHaveLength(2);
    expect(text(risk.querySelector('tk-disclosure > button'))).toBe('Details zur Belastung');
  });

  it('Entwicklungsraster: Einleitung hinter „?“, ein Kurzstatus ohne aktuelle Beobachtung, Kriterien in einer Aufklappzeile', async () => {
    const { fixture } = await renderProfile({ view: 'raster',
      setup: (firebase) =>
        firebase.competence.observations.set('p1', new Map([['alt', {
          playerId: 'p1', framework: 'raster-1', criterionId: 'technique.passing', value: 3, date: '2024-01-20', occasion: 'training', eventId: null,
          position: null, source: 'trainer', note: '', by: 'Trainer', byUid: 'uid-trainer', createdAt: '2024-01-20T18:00:00.000Z',
        }]])),
    });
    await settle(fixture);
    const card = q(fixture, '[data-testid="competence-card"]')!;
    // Es gibt nur eine Beobachtung von vor über einem Jahr; ganz ohne Beobachtung bleibt nur die Statuszeile (SCRUM-482).
    expect(visible(card)).toContain('Nur für Trainer sichtbar');
    expect(visible(card.querySelector('tk-empty[data-testid="competence-basis"]'))).toBe('Noch keine Beobachtung im letzten Jahr – jeder Bereich „nicht erhoben“');
    expect(visible(card)).not.toContain('Je Kriterium zählen die letzten drei');
    expect(text(card)).toContain('Je Kriterium zählen die letzten drei');
    expect(infoButton(card, 'Was zeigt das Entwicklungsraster?')).not.toBeNull();
    // Statt einer Aufklappzeile je Bereich eine für alle; zu Beginn zu.
    expect(card.querySelectorAll('details')).toHaveLength(0);
    const criteria = toggle(card, 'Kriterien je Bereich')!;
    expect(criteria.getAttribute('aria-expanded')).toBe('false');
    expect(visible(card)).not.toContain('Ballan');
    // „nicht erhoben“ einmal je Bereich statt je Kriterium – mit allen Kriterien.
    const missing = qa(fixture, '[data-testid="criteria-missing"]');
    expect(missing).toHaveLength(5);
    expect(text(missing[0])).toMatch(/^Nicht erhoben: .+, .+/);
    criteria.click();
    await settle(fixture);
    expect(criteria.getAttribute('aria-expanded')).toBe('true');
    expect(visible(card)).toContain('Nicht erhoben:');
  });

  it('Entwicklungsraster: beobachtete Kriterien mit Stufe, der Rest eines Bereichs als eine Zeile „Nicht erhoben“', async () => {
    const { fixture } = await renderProfile({ view: 'raster',
      setup: (firebase) =>
        firebase.competence.observations.set('p1', new Map([['o1', {
          playerId: 'p1', framework: 'raster-1', criterionId: 'technique.passing', value: 3, date: '2026-11-20', occasion: 'training', eventId: null,
          position: null, source: 'trainer', note: '', by: 'Trainer', byUid: 'uid-trainer', createdAt: '2026-11-20T18:00:00.000Z',
        }]])),
    });
    await settle(fixture);
    const technique = q(fixture, '[data-criteria-domain="technique"]')!;
    expect(technique.querySelectorAll('li')).toHaveLength(2);
    expect(text(technique.querySelector('li'))).toMatch(/:\s.+\(1×\)$/);
    expect(text(technique.querySelector('[data-testid="criteria-missing"]'))).toMatch(/^Nicht erhoben: /);
  });

  const scene = (id: string, change: Record<string, unknown> = {}) => [id, {
    playerId: 'p1', eventId: 'e2', eventDate: '2026-09-08', eventType: 'Spiel', eventTitle: 'Heimspiel', minute: 20, context: `Szene ${id}`,
    decision: 'good', execution: 'success', situations: [], videoUrl: '', by: 'Trainer', byUid: 'uid-trainer', createdAt: '2026-09-09T10:00:00.000Z', ...change,
  }] as const;
  const renderTactics = async (setup?: (firebase: FakeFirebase) => void) => {
    const result = await renderProfile({ view: 'taktik', id: 'p1', setup });
    await vi.waitFor(() => {
      TestBed.tick();
      result.fixture.detectChanges();
      expect(text(q(result.fixture, 'tk-tactic-diagnostics-card'))).not.toContain('werden geladen');
    });
    return q(result.fixture, 'tk-tactic-diagnostics-card')!;
  };

  it('Taktikdiagnostik: Kennzahlen und Mindestfallzahl-Hinweis sichtbar, Definitionen und Aufschlüsselung auf Abruf', async () => {
    const card = await renderTactics((firebase) => {
      for (const [id, data] of [scene('a'), scene('b', { execution: 'fail' })]) firebase.tacticScenes.scenes.set(id, { ...data });
    });
    const shown = visible(card);
    expect(shown).toContain('Entscheidungsqualität');
    expect(shown).toContain('Ausführungsquote');
    expect(shown).toContain('2 Szenen aus 1 Termin');
    expect(shown).toContain('Aus wenigen Szenen lässt sich keine taktische Stärke oder Schwäche ablesen');
    expect(shown).not.toContain('Sinnvolle Entscheidungen von allen beurteilbaren Entscheidungen');
    expect(shown).not.toContain('„2/3“ = 2 von 3');
    expect(shown).not.toContain('Szene a');
    expect(infoButton(card, 'Entscheidungsqualität')).not.toBeNull();
    expect(infoButton(card, 'Ausführungsquote')).not.toBeNull();
    expect(infoButton(card, 'Wie entsteht die Taktikdiagnostik?')).not.toBeNull();
    const breakdown = toggle(card, 'Nach Ereignistyp, Termin und Monat')!;
    expect(breakdown.getAttribute('aria-expanded')).toBe('false');
    expect(toggle(card, 'Alle Szenen')!.getAttribute('aria-expanded')).toBe('false');
    expect(card.querySelectorAll('details')).toHaveLength(0);
    // Die Tabellen bleiben vollständig im Profil, nur zugeklappt.
    expect(card.querySelectorAll('tbody tr').length).toBeGreaterThan(0);
  });

  it('Taktikdiagnostik ohne Szene: ein Kurzstatus mit Weg zu den Terminen, Erklärung hinter „?“', async () => {
    const card = await renderTactics();
    const empty = card.querySelector('tk-section-head')!;
    expect(visible(card)).toMatch(/^Taktikdiagnostik\s*\?\s*Noch keine Szene erfasst\s*Zu den Terminen$/);
    expect(card.querySelector('tk-card')).toBeNull();
    // Erfasst wird beim Termin: der Kurzstatus führt direkt dorthin (Link, kein Formular hier).
    expect(text(empty.querySelector('a'))).toBe('Zu den Terminen');
    expect(text(empty)).toContain('Szenen erfasst du auf der Seite eines Termins');
  });

  const seedObservations = (entries: Record<string, Record<string, unknown>>) => (firebase: FakeFirebase) =>
    firebase.records.playerRecords.set('p1/behaviorObservations', new Map(Object.entries(entries)));
  const behavior = async (fixture: Awaited<ReturnType<typeof renderProfile>>['fixture']) => {
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-testid="criterion-afterMistake"]')).not.toBeNull();
    });
    return q(fixture, '[data-testid="behavior-observations"]')!;
  };

  it('Beobachtungen: ohne Einschätzung im heutigen Modell ein kompakter Leerzustand statt eines Kastens je Kriterium', async () => {
    const { fixture } = await renderProfile({ view: 'beobachtungen', setup: seedObservations({ alt: { criterionId: 'learning', value: 2, date: '2025-04-01', by: 'Früherer Trainer' } }) });
    const panel = await behavior(fixture);
    expect(panel.querySelectorAll('tk-empty')).toHaveLength(1);
    expect(visible(panel.querySelector('tk-empty'))).toContain('Noch nicht beobachtet: alle 4 Kriterien');
    expect(panel.querySelectorAll('.criterion')).toHaveLength(0);
    const rows = qa(fixture, '[data-testid="behavior-unobserved"] [data-testid^="criterion-"]');
    expect(rows).toHaveLength(4);
    expect(rows.every((row) => row.getAttribute('data-quality') === 'none')).toBe(true);
    expect(rows.every((row) => row.querySelector('button')?.getAttribute('aria-label')?.startsWith('Einschätzung zu '))).toBe(true);
    // Der Leertext je Kriterium steht nur noch einmal, hinter „?“.
    expect(visible(panel)).not.toContain('Für dieses Kriterium gibt es noch keine Einschätzung');
    expect(text(panel).match(/Für dieses Kriterium gibt es noch keine Einschätzung/g)).toHaveLength(1);
    // Einleitung und Faustregel hinter „?“, Kurzfassung sichtbar.
    expect(visible(panel)).toContain('keine Diagnose, kein Mittelwert über Trainer. Nur für Trainer sichtbar.');
    expect(visible(panel)).not.toContain('keine feste Eigenschaft');
    expect(visible(panel)).not.toContain('Faustregel');
    expect(text(q(fixture, '[data-testid="legacy-grades-note"]'))).toContain('Faustregel');
    expect(infoButton(panel, 'Wie sind die Beobachtungen zu lesen?')).not.toBeNull();
  });

  it('Beobachtungen: beobachtete Kriterien als Karte, der Rest im Kurzstatus; Listen zugeklappt mit Anzahl', async () => {
    const { fixture } = await renderProfile({ view: 'beobachtungen',
      setup: seedObservations({
        a: { playerId: 'p1', framework: 'anker-1', criterionId: 'afterMistake', value: 4, date: '2026-11-20', periodFrom: '2026-10-24', periodTo: '2026-11-20', opportunities: 4, eventId: null, evidence: '', source: 'trainer', by: 'Trainer A', byUid: 'a', createdAt: '2026-11-20T19:00:00.000Z' },
        alt: { criterionId: 'learning', value: 2, date: '2025-04-01', by: 'Früherer Trainer' },
      }),
    });
    const panel = await behavior(fixture);
    expect(panel.querySelector('.criterion[data-testid="criterion-afterMistake"]')).not.toBeNull();
    expect(visible(panel.querySelector('tk-empty'))).toContain('Noch nicht beobachtet: 3 von 4 Kriterien');
    expect(qa(fixture, '[data-testid="behavior-unobserved"] [data-testid^="criterion-"]')).toHaveLength(3);
    for (const [label, count] of [['Alle Einträge', '1'], ['Historisch / unkalibriert', '1']]) {
      const button = toggle(panel, label)!;
      expect(text(button)).toBe(`${label} ${count}`);
      expect(button.getAttribute('aria-expanded')).toBe('false');
    }
    expect(visible(panel)).not.toContain('Früherer Trainer');
    expect(text(panel)).toContain('Früherer Trainer');
  });

  it('Beobachtungen bei widerrufener Einwilligung: Hinweis sichtbar, Kurzstatus ohne Erfassen-Knöpfe', async () => {
    const { fixture } = await renderProfile({ view: 'beobachtungen',
      id: 'p2', consent: 'revoked',
      setup: (firebase) => firebase.records.playerRecords.set('p2/behaviorObservations', new Map([['alt', { criterionId: 'learning', value: 2, date: '2025-04-01', by: 'Früherer Trainer' }]])),
    });
    const panel = await behavior(fixture);
    expect(visible(panel)).toContain('keine neuen Beobachtungen');
    expect(panel.querySelector('[data-testid="behavior-unobserved"] .unobserved-list button')).toBeNull();
    await showView(fixture, 'raster');
    const competence = q(fixture, '[data-testid="competence-card"]')!;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(visible(competence)).toContain('Nicht freigegeben: Einwilligung widerrufen');
    });
    expect(competence.querySelector('button:not(tk-info button)')).toBeNull();
  });
});
