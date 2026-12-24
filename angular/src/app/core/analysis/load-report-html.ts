/** Druckbarer Bericht zum Belastungsprotokoll (SCRUM-139). Jeder Nutzertext wird maskiert (SCRUM-13). */
import { EXERTION_ANCHOR_TEXT } from '../events/exertion';
import { numberLabel } from '../profile/profile';
import { escapeHtml } from '../profile/profile-report';
import { addDays, formatDate } from '../shared/dates';
import { loadSplitText, loadWeekLabel } from './extra-sessions';
import { type LoadReport, type LoadReportWeek, NO_MINUTES_NOTE, comma } from './load-report';
import { LOAD_STATUS_DISCLAIMER } from './load-status';
import { loadExplanationHtml, signalSourcesHtml } from './load-explanation-html';

function chartSvg(weeks: readonly LoadReportWeek[]): string {
  const width = 720;
  const height = 220;
  const left = 56;
  const bottom = 34;
  const top = 18;
  const max = Math.max(1, ...weeks.map((week) => week.load));
  const slot = (width - left - 12) / Math.max(1, weeks.length);
  const barWidth = Math.min(48, slot * 0.6);
  const y = (value: number) => top + (height - top - bottom) * (1 - value / max);
  const grid = [0, 0.5, 1]
    .map((share) => {
      const value = Math.round(max * share);
      return `<line x1="${left}" x2="${width - 12}" y1="${y(value)}" y2="${y(value)}" stroke="#e4dcde" /><text x="${left - 8}" y="${y(value) + 4}" text-anchor="end" font-size="11" fill="#70686b">${value}</text>`;
    })
    .join('');
  const bars = weeks
    .map((week, index) => {
      const x = left + slot * index + (slot - barWidth) / 2;
      const barTop = y(week.load);
      // Einheiten außerhalb des Teams (SCRUM-463) als eigener, oberer Teil des Balkens.
      const extraHeight = y(week.load - week.extraLoad) - barTop;
      return (
        `<rect x="${x}" y="${barTop}" width="${barWidth}" height="${Math.max(0, height - bottom - barTop)}" rx="3" fill="#d8072e"><title>${formatDate(week.from)}–${formatDate(week.to)}: ${week.load}${week.extraLoad ? ` (davon außerhalb des Teams ${week.extraLoad})` : ''}</title></rect>` +
        (week.extraLoad ? `<rect x="${x}" y="${barTop}" width="${barWidth}" height="${extraHeight}" rx="3" fill="#70686b" />` : '') +
        `<text x="${x + barWidth / 2}" y="${height - bottom + 14}" text-anchor="middle" font-size="10" fill="#70686b">${formatDate(week.from).slice(0, 6)}</text>` +
        (week.load ? `<text x="${x + barWidth / 2}" y="${barTop - 4}" text-anchor="middle" font-size="10" fill="#241d1f">${week.load}</text>` : '')
      );
    })
    .join('');
  return `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Belastung pro Woche">${grid}${bars}<text x="${left}" y="${height - 4}" font-size="10" fill="#70686b">Woche ab</text></svg>`;
}

/**
 * Gestaltung des Berichts. Steht nicht als Style-Element im HTML, sondern wird beim Drucken per CSSOM gesetzt
 * (`FileOutput.print`), damit die CSP ohne `style-src 'unsafe-inline'` auskommt (SCRUM-119/121).
 */
export const LOAD_REPORT_CSS = `
  body { margin: 28px; color: #241d1f; font-family: Arial, Helvetica, sans-serif; font-size: 13px; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 4px solid #d8072e; padding-bottom: 14px; }
  header img { width: 72px; height: 72px; object-fit: contain; }
  h1 { margin: 0 0 4px; font-size: 26px; }
  h2 { margin: 24px 0 8px; font-size: 16px; }
  h3 { margin: 14px 0 6px; font-size: 13px; }
  ul { margin: 4px 0; padding-left: 18px; }
  .muted { color: #70686b; }
  .meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 4px 16px; margin-top: 12px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-top: 10px; }
  .card { border: 1px solid #e4dcde; border-radius: 8px; padding: 10px; }
  .card span { display: block; color: #70686b; font-size: 11px; }
  .card strong { display: block; margin-top: 4px; color: #a90624; font-size: 19px; }
  .card small { display: block; margin-top: 4px; color: #70686b; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 12px; }
  th, td { border-bottom: 1px solid #e4dcde; padding: 6px; text-align: left; vertical-align: top; }
  th { color: #70686b; text-transform: uppercase; font-size: 10px; }
  tr { break-inside: avoid; }
  .chart { border: 1px solid #e4dcde; border-radius: 8px; padding: 6px; }
  footer { margin-top: 24px; padding: 10px 12px; border-radius: 8px; background: #fff7f9; color: #70686b; font-size: 11px; }
  .table-wrap { overflow-x: auto; }
  @media (max-width: 600px) { body { margin: 14px; } header img { width: 52px; height: 52px; } table { font-size: 11px; } th, td { padding: 4px 3px; } th { font-size: 9px; } }
  @media print { body { margin: 14mm; } h2 { break-after: avoid; } }
`;

/** Herkunft der Zusatzeinheiten (SCRUM-463): Anders als bei den Terminen dieses Teams tragen auch Spieler und Eltern sie ein. */
export const EXTRA_SOURCE_NOTE =
  'Einheiten außerhalb des Teams: Minuten und Anstrengung wie eingetragen – vom Trainerteam, vom Spieler oder von den Eltern, also nicht immer eine Einschätzung des Trainers.';

/**
 * Fußtext: von wem die Anstrengung der Termine stammt (SCRUM-499). `withExtras`: Es gibt den Abschnitt für Einheiten
 * außerhalb des Teams, deren Herkunft {@link EXTRA_SOURCE_NOTE} nennt – dann gilt der Satz nur für die Termine dieses Teams.
 */
export function exertionSourceNote(selfExertion: boolean, withExtras: boolean): string {
  if (!selfExertion) {
    return `${withExtras ? 'Bei den Terminen dieses Teams beruhen die Werte' : 'Die Werte beruhen'} auf Einschätzungen des Trainers und sind keine medizinische Diagnose.`;
  }
  return 'Anstrengung bei Terminen dieses Teams: Einschätzung des Trainers; haben der Spieler oder die Eltern nach dem Termin selbst einen Wert angegeben, zählt dieser („eigene Angabe“). Alle Werte sind Einschätzungen und keine medizinische Diagnose.';
}

export function loadReportHtml(report: LoadReport, logoUrl = ''): string {
  const e = escapeHtml;
  const a = report.assessment;
  const coverageGaps = !a.coverage.sufficient && a.status !== 'insufficient' ? ` – lückenhaft: ${e(a.coverage.issueText)}` : '';
  const rows = report.rows
    .map(
      (row) =>
        `<tr><td>${formatDate(row.date)}</td><td>${e(row.type)}${row.title ? `<br><span class="muted">${e(row.title)}</span>` : ''}</td><td>${e(row.attendance)}${row.reason ? `<br><span class="muted">${e(row.reason)}</span>` : ''}</td><td>${row.minutes ?? '–'}${row.minutesEstimated ? `<br><span class="muted">geschätzt${row.minutesNote && row.minutesNote !== NO_MINUTES_NOTE ? ` (${e(row.minutesNote)})` : ''}</span>` : ''}</td><td>${row.exertion ?? '–'}${row.selfExertion ? '<br><span class="muted">eigene Angabe</span>' : ''}</td><td>${row.load ?? '–'}${row.duplicate ? '<br><span class="muted">doppelt, zählt nicht</span>' : ''}</td></tr>`,
    )
    .join('');
  const trainerOnly = !report.rows.some((row) => row.selfExertion);
  const growth = report.markers.growth.length
    ? report.markers.growth
        .map(
          (item) => {
            const span = item.from !== null && item.fromHeight !== null
              ? `${formatDate(item.from)} → ${formatDate(item.to)}: ${comma(item.fromHeight, 1)} → ${comma(item.toHeight, 1)} cm`
              : `${formatDate(item.to)}: ${comma(item.toHeight, 1)} cm`;
            if (item.perMonth === null) return `<li>${span} – keine Rate: ${e(item.note)}</li>`;
            const level = item.level === 'strong' ? ' – starker Wachstumsschub' : item.level === 'hint' ? ' – Wachstumsschub' : '';
            return `<li>${span} (${comma(item.perMonth, 1)} cm/Monat)${level}</li>`;
          },
        )
        .join('')
    : '<li>Keine Messungen im Zeitraum.</li>';
  const returns = report.includeHealth
    ? `<h3>Verletzungen und Abwesenheiten</h3><ul>${
        report.markers.returns.length
          ? report.markers.returns
              .map(
                (item) =>
                  `<li><strong>${e(item.kind)}:</strong> ${e(item.text)} (${item.from ? formatDate(item.from) : '?'} – ${item.to ? formatDate(item.to) : 'offen'})${item.returned ? ` · Rückkehr ab ${formatDate(addDays(item.to, 1))}` : ''}</li>`,
              )
              .join('')
          : '<li>Keine Einträge im Zeitraum.</li>'
      }</ul>`
    : '';
  const recovery = report.markers.recovery.length ? report.markers.recovery.map((text) => `<li>${e(text)}</li>`).join('') : '<li>Keine Hinweise im Zeitraum.</li>';
  const split = loadSplitText(a);
  const extraTotals = {
    sessions: report.extras.length,
    minutes: report.extras.reduce((sum, item) => sum + item.minutes, 0),
    load: report.extras.reduce((sum, item) => sum + item.load, 0),
  };
  const extraRows = report.extras
    .map((item) => `<tr><td>${formatDate(item.date)}</td><td>${e(item.kind)}<br><span class="muted">${e(item.setting)}</span></td><td>${item.minutes}</td><td>${item.exertion}</td><td>${item.load}</td></tr>`)
    .join('');
  const extras =
    a.loadScope === 'known-total'
      ? `<h2>Einheiten außerhalb des Teams</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Datum</th><th>Art</th><th>Minuten</th><th>Anstrengung</th><th>Belastung</th></tr></thead>
  <tbody>${extraRows || '<tr><td colspan="5">Keine Einheit außerhalb des Teams im Zeitraum eingetragen.</td></tr>'}</tbody>
</table>
</div>`
      : '';
  const availability = a.availability
    ? `<div class="card"><span>${report.to < report.created ? `Verfügbarkeit am ${e(formatDate(report.created))}` : 'Verfügbarkeit'}</span><strong>${e(a.availability.label)}</strong>${a.availability.action ? `<small>${e(a.availability.action)}</small>` : ''}</div>`
    : '';
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Belastungsprotokoll ${e(report.playerName)}</title>
</head>
<body>
<header>
  <div>
    <p class="muted">${e(report.teamName)} · Belastungsprotokoll</p>
    <h1>${e(report.playerName)}</h1>
    <div class="meta">
      <span><span class="muted">Rückennummer:</span> ${e(report.playerNumber)}</span>
      <span><span class="muted">Zeitraum:</span> ${formatDate(report.from)} – ${formatDate(report.to)}</span>
      <span><span class="muted">Erstellt am:</span> ${formatDate(report.created)}</span>
      <span><span class="muted">Erstellt von:</span> ${e(report.createdBy || '–')}</span>
    </div>
  </div>
  ${logoUrl ? `<img src="${e(logoUrl)}" alt="Vereinslogo" />` : ''}
</header>
<h2>Zusammenfassung (Stand ${formatDate(report.to)})</h2>
<section class="cards">
  <div class="card" data-status="${a.status}"><span>Stufe</span><strong>${e(a.level)}</strong><small>${e(a.meaning)}</small></div>
  ${availability}
  <div class="card"><span>${e(loadWeekLabel(a.loadScope))}</span><strong>${numberLabel(a.load)}</strong>${split ? `<small>Davon: ${e(split)}</small>` : ''}<small>Schnitt der 3 Wochen davor: ${a.baseline}</small></div>
  <div class="card"><span>Müdigkeit / Fitness</span><strong>${a.fatigue} / ${a.fitness}</strong><small>Abklingende Mittel über 7 bzw. 28 Tage (pro Woche), Form ${a.form > 0 ? '+' : ''}${a.form}</small></div>
  <div class="card"><span>Im Zeitraum</span><strong>${report.totals.sessions + extraTotals.sessions} Einheiten</strong><small>${report.totals.minutes + extraTotals.minutes} Minuten${report.totals.estimated ? ` (bei ${report.totals.estimated} ${report.totals.estimated === 1 ? 'Einheit' : 'Einheiten'} geschätzt)` : ''} · Belastung ${report.totals.load + extraTotals.load}${extraTotals.sessions ? ` (davon außerhalb des Teams ${extraTotals.sessions} ${extraTotals.sessions === 1 ? 'Einheit' : 'Einheiten'}, Belastung ${extraTotals.load})` : ''}${report.totals.missed ? ` · ${report.totals.missed}× gefehlt` : ''}</small></div>
</section>
<p class="muted">${e(a.loadScopeText)}</p>
${loadExplanationHtml(a.explanation, e)}
<h3>Technische Details</h3>
${a.trigger ? `<p class="muted"><strong>Ausgelöst durch:</strong> ${e(a.trigger.text)}</p>` : ''}
${signalSourcesHtml(a.signals, e)}
<p class="muted">Datengrundlage (letzte 4 Wochen): ${e(a.coverage.summary)}${coverageGaps}</p>
${a.dataNotes.length ? `<p class="muted">Nicht beurteilbar: ${a.dataNotes.map(e).join(' · ')}</p>` : ''}
<p class="muted">Regelwerk Version ${e(a.rulesVersion)}.</p>
<p class="muted">${e(LOAD_STATUS_DISCLAIMER)} Die Stufe zeigt, ob die Belastung deutlich über dem Gewohnten liegt und ob weitere Hinweise vorliegen.</p>
${report.includeHealth ? '' : '<p class="muted">Ohne Verletzungs- und Befindensdaten erstellt: Stufe ohne Verletzungen und Abwesenheiten gerechnet, Verfügbarkeit und Einheiten außerhalb des Teams nicht angegeben.</p>'}
<h2>Wochenverlauf</h2>
<div class="chart">${report.weeks.some((week) => week.load > 0) ? chartSvg(report.weeks) : '<p class="muted">Keine Belastung im Zeitraum eingetragen.</p>'}</div>
${extraTotals.sessions ? '<p class="muted">Rot: Termine dieses Teams · Grau: Einheiten außerhalb des Teams.</p>' : ''}
<h2>Termine im Zeitraum</h2>
<div class="table-wrap">
<table>
  <thead><tr><th>Datum</th><th>Art</th><th>Teilnahme</th><th>Minuten</th><th>Anstrengung${trainerOnly ? '<br>(Trainer)' : ''}</th><th>Belastung</th></tr></thead>
  <tbody>${rows || '<tr><td colspan="6">Keine Termine im Zeitraum.</td></tr>'}</tbody>
</table>
</div>
${extras}
<h2>Risikomarker im Zeitraum</h2>
<h3>Wachstum</h3>
<ul>${growth}</ul>
${returns}
<h3>Erholungs-Hinweise</h3>
<ul>${recovery}</ul>
<footer>
  <p>Belastung je Termin = Minuten × Anstrengung (0–10, angelehnt an die Borg-CR10-Skala: ${EXERTION_ANCHOR_TEXT}). ${exertionSourceNote(report.selfExertion, a.loadScope === 'known-total')}</p>
  ${report.rows.some((row) => row.duplicate) ? '<p>„Doppelt, zählt nicht“: Mehrere Termine derselben Art mit gleichem Datum und gleicher Uhrzeit (bei Spielen: nicht gegen verschiedene Gegner) zählen nur einmal, und zwar mit der höchsten Belastung.</p>' : ''}
  <p>Minuten „geschätzt“: Für den Spieler wurden keine (oder keine plausiblen) Minuten eingetragen. Angenommen wird die geplante Dauer, bei eingeschränkter Teilnahme 60 % davon; fehlt die Dauer des Termins, 90 Minuten.</p>
  ${a.loadScope === 'known-total' ? `<p>${EXTRA_SOURCE_NOTE}</p>` : ''}
  ${
    report.includeHealth
      ? '<p><strong>Vertraulich:</strong> Dieses Protokoll enthält Gesundheitsdaten eines Minderjährigen. Nur an die vorgesehene Stelle weitergeben, nicht öffentlich teilen und nach Gebrauch löschen.</p>'
      : '<p><strong>Vertraulich:</strong> Personenbezogene Daten eines Minderjährigen. Nur an die vorgesehene Stelle weitergeben.</p>'
  }
</footer>
</body>
</html>`;
}
