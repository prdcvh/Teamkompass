import { describe, expect, it } from 'vitest';
import type { TeamEvent } from '../events/event';
import type { Player } from '../player/player';
import type { EventRating } from '../profile/profile';
import { type Attendance, BLANK_RATING } from '../ratings/rating';
import type { Absence } from '../records/absence';
import type { Measurement } from '../records/measurement';
import { addDays, formatDate } from '../shared/dates';
import { type LoadReportInput, buildLoadReport, canCreateLoadReport, loadReportRange } from './load-report';
import { injuryRisk } from './risk';
import { type SelfReport, withSelfExertion } from '../self-report/self-report';
import { LOAD_REPORT_CSS, loadReportHtml } from './load-report-html';

const TODAY = '2026-10-20';
const ago = (days: number) => addDays(TODAY, -days);

const player: Player = {
  id: 'p1',
  name: 'Max Muster',
  positions: ['ST'],
  number: 7,
  birthdate: '2012-02-05',
  status: 'Fit',
  injuryUntil: '',
  injuredSince: '',
  consentStatus: 'granted',
  consentDate: '',
};

function item(id: string, daysAgo: number, attendance: Attendance = 'present', change: Partial<TeamEvent> = {}, minutes: number | null = null): EventRating {
  const event = { id, title: `Training ${id}`, type: 'Training', date: ago(daysAgo), exertion: 5, intensity: 2, durationMinutes: 90, matchDuration: null, ...change } as TeamEvent;
  return { event, rating: { ...BLANK_RATING, attendance, minutes } };
}

function build(change: Partial<LoadReportInput> = {}, period: '4' | '8' | '12' | 'custom' = '4', from = '', to = '') {
  const range = loadReportRange(period, from, to, TODAY);
  if ('error' in range) throw new Error(range.error);
  return buildLoadReport({ teamName: 'Testteam', player, items: [], absences: [], measurements: [], includeHealth: true, from: range.from, to: range.to, today: TODAY, createdBy: 'Trainer', ...change });
}

describe('loadReportRange', () => {
  it('kennt 4/8/12 Wochen und den eigenen Zeitraum', () => {
    expect(loadReportRange('4', '', '', TODAY)).toEqual({ from: ago(27), to: TODAY });
    expect(loadReportRange('8', '', '', TODAY)).toEqual({ from: ago(55), to: TODAY });
    expect(loadReportRange('12', '', '', TODAY)).toEqual({ from: ago(83), to: TODAY });
    expect(loadReportRange('custom', '2026-10-01', '2026-12-01', TODAY)).toEqual({ from: '2026-10-01', to: TODAY });
    expect('error' in loadReportRange('custom', '', TODAY, TODAY)).toBe(true);
    expect('error' in loadReportRange('custom', '2026-10-10', '2026-10-01', TODAY)).toBe(true);
    expect('error' in loadReportRange('custom', '2024-01-01', TODAY, TODAY)).toBe(true);
  });
});

describe('buildLoadReport', () => {
  const items = [
    item('e1', 1),
    item('e2', 3, 'limited'),
    item('e3', 5, 'present', { type: 'Spiel', title: 'Spiel gegen A', matchDuration: 70, durationMinutes: null, exertion: 8 }, 50),
    item('e4', 10, 'absent'),
    item('e5', 40),
    item('e6', -2),
    item('e7', 2, 'open'),
  ];

  it('stellt Termine, Wochen und Summen je Zeitraum zusammen', () => {
    const four = build({ items });
    expect(four.rows.map((row) => row.date)).toEqual([ago(10), ago(5), ago(3), ago(1)]);
    expect(four.rows[0]).toMatchObject({ attendance: 'gefehlt', load: null });
    expect(four.rows[1]).toMatchObject({ type: 'Spiel', minutes: 50, load: 400 });
    expect(four.rows[2]).toMatchObject({ attendance: 'eingeschränkt', load: 270 });
    expect(four.totals).toMatchObject({ sessions: 3, load: 1120, missed: 1 });
    expect(four.weeks).toHaveLength(4);
    expect(four.weeks.at(-1)).toMatchObject({ to: TODAY, load: 1120 });
    expect(four.assessment.load).toBe(1120);

    const eight = build({ items }, '8');
    expect(eight.rows).toHaveLength(5);
    expect(eight.weeks).toHaveLength(8);
    expect(eight.totals.load).toBe(1570);

    const custom = build({ items }, 'custom', ago(45), ago(30));
    expect(custom.rows.map((row) => row.date)).toEqual([ago(40)]);
    expect(custom.to).toBe(ago(30));
    expect(custom.weeks[0].from).toBe(ago(45));
  });

  it('liefert für einen leeren Zeitraum einen Bericht ohne Fehler', () => {
    const report = build();
    expect(report.rows).toEqual([]);
    expect(report.weeks.every((week) => week.load === 0)).toBe(true);
    // SCRUM-269: ohne Angaben keine Entwarnung, sondern „Noch nicht beurteilbar“ mit „Angaben ergänzen“.
    expect(report.assessment.level).toBe('Noch nicht beurteilbar');
    expect(report.assessment.status).toBe('insufficient');
    const html = loadReportHtml(report);
    // SCRUM-276: Kurzfassung wie im Profil – fehlende Angaben als Grund, zuerst „Angaben ergänzen“, kein Normalbereich.
    expect(html).toContain('<h3>Was ist aufgefallen?</h3>\n<ul class="lx-noticed"><li>Noch keine erfassten Termine.</li>');
    expect(html).toContain('<ol class="lx-checks"><li>Angaben ergänzen');
    expect(html).toContain('Noch kein persönlicher Vergleich möglich');
    expect(html).toContain('Datengrundlage (letzte 4 Wochen): 0 Termine erfasst');
    expect(html).toContain('keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe');
    expect(html).not.toContain('Weiter wie geplant');
    expect(html).not.toContain('Keine auffälligen');
    expect(html).toContain('Keine Termine im Zeitraum.');
    expect(html).toContain('Keine Belastung im Zeitraum eingetragen.');
    expect(html).not.toMatch(/undefined|NaN/);
  });

  it('enthält keine Inline-Styles; die Gestaltung kommt getrennt per CSSOM (SCRUM-119/121)', () => {
    const html = loadReportHtml(build({ items: [item('e1', 3)] }));
    expect(html).not.toMatch(/<style|style=/i);
    expect(LOAD_REPORT_CSS).toContain('body {');
  });

  it('nennt die Verfügbarkeit von heute, auch wenn der Zeitraum früher endet (SCRUM-540)', () => {
    const absences: Absence[] = [{ id: 'a1', kind: 'absence', label: 'Sperre', detail: '', from: TODAY, to: TODAY }];
    const report = build({ absences }, 'custom', ago(30), ago(10));
    expect(report.assessment.availability?.label).toBe('Gesperrt');
    expect(loadReportHtml(report)).toContain(`Verfügbarkeit am ${formatDate(TODAY)}</span><strong>Gesperrt</strong>`);
    expect(loadReportHtml(build({ absences }))).toContain('Verfügbarkeit</span><strong>Gesperrt</strong>');
    expect(build({ absences, includeHealth: false }).assessment.availability).toBeNull();
  });

  it('lässt ohne Häkchen Verletzungen, Abwesenheitsgründe und Verfügbarkeit weg', () => {
    const injured: Player = { ...player, status: 'Verletzt', injuryUntil: ago(-5) };
    const absences: Absence[] = [
      { id: 'a1', kind: 'injury', label: 'Verletzung', detail: 'Bänderriss Sprunggelenk', from: ago(20), to: ago(8) },
      { id: 'a2', kind: 'absence', label: 'Klassenfahrt', detail: '', from: ago(4), to: ago(2) },
    ];
    const list = [item('e1', 12, 'absent'), item('e2', 3, 'absent'), item('e3', 1)];
    const withHealth = build({ player: injured, items: list, absences });
    const withHtml = loadReportHtml(withHealth);
    expect(withHtml).toContain('Bänderriss Sprunggelenk');
    expect(withHtml).toContain('Klassenfahrt');
    expect(withHealth.assessment.availability?.label).toBe('Verletzt');
    // Rückkehr nach einer beendeten Verletzung (ohne laufenden Status) fließt in die Stufe ein.
    expect(build({ items: list, absences }).assessment.reasons).toContain('Rückkehr nach Verletzung');
    expect(build({ items: list, absences, includeHealth: false }).assessment.reasons).not.toContain('Rückkehr nach Verletzung');

    const without = build({ player: injured, items: list, absences, includeHealth: false });
    const html = loadReportHtml(without);
    for (const forbidden of ['Bänderriss', 'Klassenfahrt', 'Verletzt', 'Verletzung:', 'Rückkehr nach Verletzung', 'Verfügbarkeit</span>', 'Gesundheitsdaten eines']) {
      expect(html).not.toContain(forbidden);
    }
    expect(without.assessment.availability).toBeNull();
    expect(without.markers.returns).toEqual([]);
    expect(without.rows.filter((row) => row.attendance === 'gefehlt')).toHaveLength(2);
    expect(without.rows.every((row) => row.reason === '')).toBe(true);
  });

  it('zeigt Wachstum und Erholungs-Hinweise', () => {
    const measurements: Measurement[] = [
      { id: 'm1', date: ago(100), height: 160, weight: null },
      { id: 'm2', date: ago(10), height: 164, weight: null },
    ];
    const report = build({ measurements, items: [item('h1', 6, 'present', { exertion: 8 }), item('h2', 5, 'present', { exertion: 8 })] });
    expect(report.markers.growth).toHaveLength(1);
    expect(report.markers.growth[0]).toMatchObject({ from: ago(100), to: ago(10), perMonth: 1.4, level: 'strong' });
    // Ohne Uhrzeit (SCRUM-275): nur Kalendertage bekannt, keine 48-Stunden-Behauptung.
    expect(report.markers.recovery[0]).toContain('höchstens zwei Kalendertagen Abstand');
    expect(report.markers.recovery[0]).not.toContain('innerhalb von 48 Stunden');
    expect(loadReportHtml(report)).toContain('starker Wachstumsschub');
  });

  it('Erholungs-Hinweis mit Uhrzeit: in Stunden gemessen (SCRUM-275)', () => {
    const timed = (id: string, daysAgo: number, startTime: string) => item(id, daysAgo, 'present', { exertion: 8, startTime });
    // Mo 08:00 bis Mi 20:00 (Abstand über 48 Stunden): kein Hinweis; Di 18:00 bis Do 17:00: Hinweis mit „48 Stunden“.
    expect(build({ items: [timed('a', 6, '08:00'), timed('b', 4, '20:00')] }).markers.recovery).toEqual([]);
    const report = build({ items: [timed('c', 5, '18:00'), timed('d', 3, '17:00')] });
    expect(report.markers.recovery[0]).toContain('innerhalb von 48 Stunden');
  });

  // SCRUM-249: Wochenmarkierung „Belastungsspitze“ = dieselbe Rechnung wie die Ampel (Müdigkeit / Fitness mit Schutzregeln).
  // 12 normale Wochen mit je zwei Trainings à 90 Minuten × 5 (900 pro Woche), die letzten 4 Berichtswochen enden heute.
  const normalWeeks = () => Array.from({ length: 12 }, (_, week) => [7, 9].map((day) => item(`n${week}-${day}`, day + 7 * week))).flat();
  const spikes = (report: ReturnType<typeof build>) => report.markers.recovery.filter((text) => text.startsWith('Belastungsspitze'));

  it('Belastungsspitze: 1,5-fache Woche nach der alten Regel ist für die Ampel keine Spitze und wird nicht markiert', () => {
    // Letzte Woche 1350 = genau das 1,5-fache des Schnitts der 3 Wochen davor (alte Regel: Spitze), Müdigkeit/Fitness bleibt unter 1,5.
    const items = [...normalWeeks(), item('a1', 0), item('a2', 2), item('a3', 4)];
    const report = build({ items });
    expect(report.weeks.map((week) => week.load)).toEqual([900, 900, 900, 1350]);
    expect(spikes(report)).toEqual([]);
    expect(injuryRisk(player, items, [], [], new Date(`${TODAY}T12:00:00`)).reasons).toEqual([]);
  });

  it('Belastungsspitze: markiert eine Woche, die nach der alten Regel keine Spitze war, und nennt dieselbe Zahl wie die Ampel', () => {
    // Vier harte Einheiten (Anstrengung 6) über den Wochenwechsel: letzte Woche nur 1080 (alt: unter dem 1,5-fachen des Schnitts), die Kurve steigt aber stark.
    const items = [...normalWeeks(), item('d1', 5, 'present', { exertion: 6 }), item('d2', 6, 'present', { exertion: 6 }), item('d3', 7, 'present', { exertion: 6 }), item('d4', 8, 'present', { exertion: 6 })];
    const report = build({ items });
    expect(report.weeks.map((week) => week.load)).toEqual([900, 900, 1980, 1080]);
    expect(spikes(report)).toEqual([
      'Belastungsspitze in der Woche 07.10.2026–13.10.2026 (Müdigkeit 2,0-fach der Fitness, am 13.10.2026)',
      'Belastungsspitze in der Woche 14.10.2026–20.10.2026 (Müdigkeit 1,9-fach der Fitness, am 14.10.2026)',
    ]);
    // Dieselbe Rechnung wie die Ampel am Tag der Spitze.
    expect(injuryRisk(player, items, [], [], new Date('2026-10-13T12:00:00')).reasons[0]).toBe('Belastungsspitze (Müdigkeit 2,0-fach der Fitness)');
    expect(injuryRisk(player, items, [], [], new Date('2026-10-14T12:00:00')).reasons[0]).toBe('Belastungsspitze (Müdigkeit 1,9-fach der Fitness)');
    expect(loadReportHtml(report)).toContain('Belastungsspitze in der Woche 14.10.2026');
  });

  it('Belastungsspitze: Schutzregel Wiedereinstieg – nach einer Pause keine Markierung', () => {
    // Nur zwei Wochen Belastung (alte Regel würde 2000 gegen 3 Wochen davor mit nur 2 belasteten Wochen vergleichen), neue: weniger als 3 von 4 Wochen.
    const items = [item('p1', 20), item('p2', 18), item('r1', 2, 'present', { exertion: 9 }), item('r2', 1, 'present', { exertion: 9 }), item('r3', 0, 'present', { exertion: 9 })];
    expect(spikes(build({ items }))).toEqual([]);
  });

  it('Wachstum rechnet wie die Belastungsampel: Mindestabstand 90 Tage, keine Hochrechnung kurzer Abstände (SCRUM-305)', () => {
    // Das Beispiel aus dem Ticket: 0,5 cm an zwei aufeinanderfolgenden Tagen (vorher „15 cm/Monat“).
    const short = build({ measurements: [{ id: 'm1', date: ago(2), height: 150, weight: null }, { id: 'm2', date: ago(1), height: 150.5, weight: null }] });
    expect(short.markers.growth.map((row) => row.perMonth)).toEqual([null, null]);
    expect(short.assessment.reasons.some((reason) => reason.includes('Wachstumsschub'))).toBe(false);
    const shortHtml = loadReportHtml(short);
    expect(shortHtml).not.toContain('Wachstumsschub');
    expect(shortHtml).not.toContain('cm/Monat');
    expect(shortHtml).toContain('keine Rate');
    expect(short.markers.growth.map((row) => row.note)).toEqual(['erste Messung, Ausgangswert', 'zu kurz für eine Rate (keine ältere Messung mit 90 bis 365 Tagen Abstand)']);

    // Messung kurz vor der jüngsten wird übersprungen: Vergleich mit der Messung 90 Tage davor – wie die Ampel.
    const measurements: Measurement[] = [
      { id: 'm1', date: ago(100), height: 160, weight: null },
      { id: 'm2', date: ago(12), height: 163.5, weight: null },
      { id: 'm3', date: ago(10), height: 164, weight: null },
    ];
    const report = build({ measurements });
    expect(report.markers.growth.map((row) => [row.to, row.from, row.perMonth])).toEqual([
      [ago(12), null, null], // 88 Tage nach m1: zu kurz
      [ago(10), ago(100), 1.4],
    ]);
    expect(report.assessment.reasons).toContain(`Starker Wachstumsschub (1,4 cm/Monat, Messungen ${formatDate(ago(100))} bis ${formatDate(ago(10))}, 90 Tage)`);
  });

  it('maskiert alle Nutzertexte', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const report = build({
      player: { ...player, name: evil },
      teamName: evil,
      createdBy: evil,
      items: [item('e1', 2, 'absent', { title: evil })],
      absences: [{ id: 'a1', kind: 'injury', label: evil, detail: evil, from: ago(3), to: ago(1) }],
    });
    const html = loadReportHtml(report, 'https://example.org/logo.png"><script>x</script>');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});

describe('canCreateLoadReport', () => {
  it('Trainer für jeden Spieler, Spieler nur für sich selbst, sonst niemand', () => {
    expect(canCreateLoadReport('trainer', null, 'p1')).toBe(true);
    expect(canCreateLoadReport('player', 'p1', 'p1')).toBe(true);
    expect(canCreateLoadReport('player', 'p1', 'p2')).toBe(false);
    expect(canCreateLoadReport('player', null, 'p1')).toBe(false);
    for (const role of ['parent', 'medical', 'scout', 'physio', null]) expect(canCreateLoadReport(role, 'p1', 'p1')).toBe(false);
  });
});

describe('Minuten im Belastungsprotokoll: eingetragen oder geschätzt (SCRUM-271)', () => {
  const items = [
    item('t1', 1, 'limited', { exertion: 6 }, 25),
    item('t2', 3, 'limited', { exertion: 6 }),
    item('g1', 5, 'present', { type: 'Spiel', matchDuration: 70, durationMinutes: null, exertion: 7 }, 30),
    item('t3', 6, 'present', { durationMinutes: 60 }, 250),
    item('t4', 8, 'present', { durationMinutes: null }),
    item('t5', 9, 'absent', {}, 90),
  ];

  it('nimmt eingetragene Minuten (auch beim Training) und kennzeichnet Schätzungen mit Grund', () => {
    const report = build({ items });
    const byTitle = (title: string) => report.rows.find((row) => row.title === title)!;
    expect(byTitle('Training t1')).toMatchObject({ minutes: 25, load: 150, minutesEstimated: false, minutesNote: '' });
    expect(byTitle('Training t2')).toMatchObject({ minutes: 54, load: 324, minutesEstimated: true, minutesNote: 'keine Minuten eingetragen' });
    expect(byTitle('Training g1')).toMatchObject({ minutes: 30, load: 210, minutesEstimated: false });
    expect(byTitle('Training t3')).toMatchObject({ minutes: 60, load: 300, minutesEstimated: true, minutesNote: 'eingetragene Minuten unplausibel' });
    expect(byTitle('Training t4')).toMatchObject({ minutes: 90, minutesEstimated: true, minutesNote: 'keine Minuten eingetragen; Dauer des Termins fehlt, 90 Minuten angenommen' });
    expect(byTitle('Training t5')).toMatchObject({ attendance: 'gefehlt', minutes: null, load: null, minutesEstimated: false });
    expect(report.totals).toMatchObject({ sessions: 5, estimated: 3, minutes: 25 + 54 + 30 + 60 + 90 });
  });

  it('Bericht, Ampel und Wochenverlauf rechnen mit denselben Werten', () => {
    const report = build({ items });
    const rowsLast7 = report.rows.filter((row) => row.load !== null && row.date >= ago(6)).reduce((sum, row) => sum + (row.load ?? 0), 0);
    expect(report.assessment.load).toBe(rowsLast7);
    expect(injuryRisk(player, items, [], [], new Date(`${TODAY}T12:00:00`)).load).toBe(rowsLast7);
    expect(report.weeks.reduce((sum, week) => sum + week.load, 0)).toBe(report.totals.load);
  });

  it('zeigt „geschätzt“ im druckbaren Bericht, den Grund nur, wenn er vom Normalfall abweicht', () => {
    const html = loadReportHtml(build({ items }));
    expect(html).toContain('54<br><span class="muted">geschätzt</span>');
    expect(html).toContain('60<br><span class="muted">geschätzt (eingetragene Minuten unplausibel)</span>');
    expect(html).toContain('<td>25</td>');
    expect(html).toContain('(bei 3 Einheiten geschätzt)');
    expect(html).toContain('Minuten „geschätzt“');
  });
});

describe('Herkunft der Anstrengung im Belastungsprotokoll (SCRUM-499)', () => {
  const own = (id: string, exertion: number): [string, SelfReport] => [id, { eventId: id, date: '', exertion, updatedAt: null }];
  const trainerFooter = 'Die Werte beruhen auf Einschätzungen des Trainers und sind keine medizinische Diagnose.';
  const ownFooter = 'haben der Spieler oder die Eltern nach dem Termin selbst einen Wert angegeben, zählt dieser („eigene Angabe“)';
  const list = () => [item('e1', 1), item('e2', 3), item('e3', 5, 'absent'), item('alt', 40)];
  const merged = (...reports: [string, SelfReport][]) => withSelfExertion(list(), new Map(reports));
  const header = (html: string) => /<th>(Anstrengung[^]*?)<\/th><th>Belastung/.exec(html.slice(html.indexOf('Termine im Zeitraum</h2>')))![1];

  it('ohne eigene Angabe: Trainer in Spaltenkopf und Fußtext', () => {
    const html = loadReportHtml(build({ items: merged() }));
    expect(header(html)).toBe('Anstrengung<br>(Trainer)');
    expect(html).toContain(trainerFooter);
    expect(html).not.toContain('eigene Angabe');
  });

  it('mit eigener Angabe: die Zeile ist gekennzeichnet, Kopf und Fußtext nennen nicht nur den Trainer', () => {
    const report = build({ items: merged(own('e1', 8), own('e3', 9)) });
    // Nur e1: bei „gefehlt“ zählt keine Angabe.
    expect(report.rows.filter((row) => row.selfExertion).map((row) => row.title)).toEqual(['Training e1']);
    const html = loadReportHtml(report);
    expect(html).toContain('<td>8<br><span class="muted">eigene Angabe</span></td>');
    expect(html).toContain('<td>5</td>');
    expect(header(html)).toBe('Anstrengung');
    expect(html).toContain(ownFooter);
    expect(html).not.toContain(trainerFooter);
  });

  it('gleicher Wert wie der Trainer: trotzdem die eigene Angabe, die Zahlen bleiben gleich', () => {
    const plain = build({ items: list() });
    const same = build({ items: merged(own('e1', 5), own('e2', 5)) });
    expect(same.rows.map((row) => row.selfExertion)).toEqual([false, true, true]);
    const numbers = (report: ReturnType<typeof build>) => ({ totals: report.totals, weeks: report.weeks, rows: report.rows.map((row) => [row.exertion, row.load]), assessment: report.assessment });
    expect(numbers(same)).toEqual(numbers(plain));
  });

  it('eigene Angabe nur vor dem Zeitraum: Tabelle bleibt „Trainer“, der Fußtext nennt sie, weil sie in die Stufe eingeht', () => {
    const report = build({ items: merged(own('alt', 8)) });
    expect(report.selfExertion).toBe(true);
    const html = loadReportHtml(report);
    expect(header(html)).toBe('Anstrengung<br>(Trainer)');
    expect(html).not.toContain(trainerFooter);
    expect(html).toContain(ownFooter);
  });

  it('mit Einheiten außerhalb des Teams gilt der Trainer-Satz nur für die Termine dieses Teams', () => {
    const html = loadReportHtml(build({ items: list(), extraSessions: [] }));
    expect(html).toContain('Bei den Terminen dieses Teams beruhen die Werte auf Einschätzungen des Trainers');
    expect(html).not.toContain(trainerFooter);
  });
});
