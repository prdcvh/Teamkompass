import { describe, expect, it } from 'vitest';
import { type TeamEvent } from '../events/event';
import type { Player } from '../player/player';
import { PROFILE_REPORT_CSS, escapeHtml, profileReportHtml } from './profile-report';
import { BLANK_RATING } from '../ratings/rating';

const player: Player = {
  id: 'p1',
  name: '<img src=x onerror=alert(1)>',
  positions: ['ST'],
  number: 9,
  birthdate: '2012-02-05',
  status: 'Fit',
  injuryUntil: '',
  injuredSince: '',
  consentStatus: 'granted',
  consentDate: '',
};
const event = { id: 'e1', title: '<b>Spiel</b> & Co', type: 'Spiel', date: '2026-10-01', intensity: 2, location: '', trainingFocus: '', opponent: '', goalsFor: 2, goalsAgainst: 1, matchDuration: 90, notes: '' } as TeamEvent;
const rating = { ...BLANK_RATING, attendance: 'present' as const, effort: 2, technique: 2, tactics: 2, comprehension: 2, minutes: 90, goals: 1, assists: 0 };

describe('escapeHtml', () => {
  it('maskiert alle Sonderzeichen', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#039;&amp;&#039;&lt;/a&gt;');
    expect(escapeHtml(null)).toBe('');
  });
});

describe('profileReportHtml', () => {
  const html = profileReportHtml({ teamName: 'Team <X>', player, items: [{ event, rating }], absences: [], today: '2026-10-12' });

  it('gibt Spielername, Eventtitel und Teamname nie als HTML aus', () => {
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>Spiel');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;b&gt;Spiel&lt;/b&gt; &amp; Co');
    expect(html).toContain('Team &lt;X&gt;');
  });

  it('zeigt Kennzahlen, Kompetenzprofil und Bestleistungen', () => {
    expect(html).toContain('<span>Ø Note</span><strong>gut (2,0)</strong>');
    expect(html).toContain('<span>Tore + Vorlagen</span><strong>1 + 0</strong>');
    expect(html).toContain('Einsatz');
    expect(html).toContain('01.10.2026');
  });

  it('Teilnahmen im Bericht zählen nur vergangene Termine (SCRUM-262)', () => {
    const future = { ...event, id: 'e2', date: '2026-10-20' } as TeamEvent;
    const report = profileReportHtml({ teamName: 'T', player, items: [{ event, rating }, { event: future, rating }], absences: [], today: '2026-10-12' });
    expect(report).toContain('<span>Teilnahmen</span><strong>1</strong>');
  });

  it('Belastung im Bericht: Datenstatus, nächster Schritt und Datengrundlage, keine Prozentzahl (SCRUM-269)', () => {
    // Nur ein erfasster Termin, kein Vergleich: „Noch nicht beurteilbar“ statt Entwarnung.
    const load = html.slice(html.indexOf('<h2>Belastung</h2>'), html.indexOf('</section>', html.indexOf('<h2>Belastung</h2>')));
    expect(load).toContain('<strong>Noch nicht beurteilbar</strong>');
    // SCRUM-276: gleiche Kurzfassung wie im Profil – Grund, zuerst „Angaben ergänzen“, kein falscher Normalbereich.
    expect(load).toContain('<li>Zu wenig Vergleich');
    expect(load).toContain('<ol class="lx-checks"><li>Angaben ergänzen');
    expect(load).toContain('Noch kein persönlicher Vergleich möglich');
    expect(load).toContain('Technische Details');
    expect(load).toContain('Datengrundlage (letzte 4 Wochen): 1 Termin erfasst');
    expect(load).toContain('keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe');
    expect(load).not.toContain('Weiter wie geplant');
    expect(load).not.toContain('%');
  });

  it('enthält keine Inline-Styles; die Gestaltung kommt getrennt per CSSOM (SCRUM-119/121)', () => {
    expect(html).not.toMatch(/<style|style=/i);
    expect(PROFILE_REPORT_CSS).toContain('body {');
  });

  it('meldet fehlende Bewertungen', () => {
    const empty = profileReportHtml({ teamName: 'T', player, items: [], absences: [], today: '2026-10-12' });
    expect(empty).toContain('Keine Bewertungen vorhanden.');
    expect(empty).toContain('<span>Ø Note</span><strong>–</strong>');
  });
});
