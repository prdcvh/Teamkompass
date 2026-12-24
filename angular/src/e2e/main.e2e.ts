import { inject, provideAppInitializer } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { App } from '../app/app';
import { appConfig } from '../app/app.config';
import { eventFromDoc } from '../app/core/events/event';
import { AppUpdateService } from '../app/core/device/app-update.service';
import { SyncService } from '../app/core/shell/sync.service';
import { AuthApi } from '../app/core/firebase/auth.api';
import { playerFromDoc } from '../app/core/player/player';
import { ratingFromDoc } from '../app/core/ratings/rating';
import { seasonStartIso } from '../app/core/shared/season';
import { addDays, daysBetween } from '../app/core/shared/dates';
import { buildScoutProfiles } from '../app/core/scout/scout-profile';
import { FakeFirebase, provideFakeFirebase } from '../app/core/testing/fake-firebase';
import { WeatherProvider } from '../app/core/weather/weather-provider';

/** Festes Beispielwetter (kalt, Regen), damit Wetter und Kleidungsgrafik mitgemessen werden. */
class SampleWeatherProvider extends WeatherProvider {
  async fetchDay(_coords: unknown, date: string): Promise<unknown> {
    const time = Array.from({ length: 24 }, (_, h) => `${date}T${String(h).padStart(2, '0')}:00`);
    const all = (value: number) => time.map(() => value);
    return { hourly: { time, temperature_2m: all(3), apparent_temperature: all(-1), precipitation_probability: all(80), precipitation: all(1.2), wind_speed_10m: all(25), weather_code: all(63) } };
  }
}

/** Heute (lokal) als `YYYY-MM-DD`: ein Training „heute“ zeigt auf der Startseite den Knopf „Live-Modus: …“ (SCRUM-308). */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Morgen (lokal) als `YYYY-MM-DD`: ein kommendes Training innerhalb des Vorhersagehorizonts. */
function tomorrow(): string {
  const d = new Date(Date.now() + 24 * 3600 * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Nur für den Build `-c e2e` (Playwright-Test der Bildschirmbreite, SCRUM-134): dieselbe App, aber mit
 * Firebase-Attrappen und Beispieldaten statt echter Verbindung. Wird nie veröffentlicht (nicht in build:teams).
 */
const names = [
  'Jonas Keller', 'Elias Wagner', 'Maximilian Alexander von Hohenzollern-Sigmaringen', 'Jan Braun', 'Noah Becker', 'Luca Schneider',
  'Finn Hoffmann', 'Ben Schäfer', 'Paul Koch', 'Leon Bauer', 'Felix Richter', 'Tim Klein', 'Moritz Wolf', 'David Neumann',
];
// Großer Kader (SCRUM-480): ?kader=25 ergänzt erfundene Spieler bis 25, z. B. für die Bewertungstabelle am Desktop.
if (new URLSearchParams(location.search).get('kader') === '25') {
  while (names.length < 25) names.push(`Testspieler ${names.length + 1}`);
}

function seed(): FakeFirebase {
  const fake = new FakeFirebase();
  fake.access.members.set('e2e-uid', { role: 'trainer', playerId: null });
  fake.access.members.set('e2e-player', { role: 'player', playerId: 'p1' });
  // Medizin-Zugang und Scout-Zugang (SCRUM-170).
  fake.access.members.set('e2e-physio', { role: 'physio', playerId: null });
  fake.access.members.set('e2e-scout', { role: 'scout', playerId: null });
  names.forEach((name, i) => {
    fake.players.players.set(`p${i + 1}`, {
      name, positions: [['TW', 'IV', 'ZM', 'ST', 'LA'][i % 5]], number: i + 1, birthdate: '2012-05-05',
      status: ['Fit', 'Angeschlagen', 'Verletzt', 'Pause'][i % 4], consentStatus: i === 4 ? 'revoked' : 'pending',
    });
  });
  fake.events.events.set('e1', { type: 'Training', title: 'Spiel in die Tiefe', date: '2026-10-13', intensity: 3, location: 'Sportplatz am Hang 1, Königstein im Taunus', startTime: '18:00', durationMinutes: 90 });
  fake.events.events.set('e2', { type: 'Spiel', title: 'Heimspiel gegen die SG Eintracht Oberursel-Steinbach', date: '2026-10-10', opponent: 'SG Oberursel', goalsFor: 3, goalsAgainst: 1, intensity: 3, location: 'Platz 1', matchDuration: 70 });
  fake.events.events.set('e3', { type: 'Training', title: 'Training', date: '2026-11-20', intensity: 2 });
  // Ohne gewählten Ort: Wetter für den Standardort Königstein (SCRUM-153).
  fake.events.events.set('e4', { type: 'Training', title: 'Abschlusstraining vor dem Derby', date: tomorrow(), intensity: 2, location: 'Kunstrasen - heim', startTime: '17:30', durationMinutes: 90 });
  // Training heute mit langem Titel (SCRUM-308), unabhängig vom Tagesdatum: der Live-Knopf auf der Startseite darf nicht über den Rand laufen.
  fake.events.events.set('e5', { type: 'Training', title: 'Torwart- und Athletiktraining im Wechsel', date: today(), intensity: 2, location: 'Kunstrasen - heim', startTime: '18:00', durationMinutes: 75 });
  // Künftige Termine der Serie s1 (SCRUM-147): einer bewertet, einer von Hand geändert.
  for (const date of ['2026-10-20', '2026-10-27', '2026-11-03']) {
    fake.events.events.set(`serie-s1-${date}`, { type: 'Training', title: 'Training', date, intensity: 2, location: 'Kunstrasen - heim', trainingFocus: 'Eigener Ballbesitz', startTime: '17:30', durationMinutes: 90, ...(date === '2026-11-03' ? { seriesEdited: true } : {}) });
  }
  // Pausen (SCRUM-148): ein unbewertetes Training der Serie s2 am 12.11. (fällt weg, wenn dort eine Pause angelegt wird).
  fake.events.events.set('serie-s2-2026-11-12', { type: 'Training', title: 'Torwart- und Athletiktraining im Wechsel', date: '2026-11-12', intensity: 3, location: 'Sporthalle am Hang mit sehr langem Namen', trainingFocus: 'Umschalten', startTime: '18:00', durationMinutes: 75 });
  fake.ratings.ratings.set('serie-s1-2026-10-27', new Map([['p1', { attendance: 'present', playerId: 'p1' }]]));
  // Zu-/Absagen (SCRUM-205) zum Training morgen: eine Absage der Eltern mit langem Grund, eine Zusage.
  fake.rsvp.set('e4', 'p2', { playerId: 'p2', status: 'no', reason: 'Familienfeier bei den Großeltern in Norddeutschland, wir sind erst Sonntag zurück', by: 'parent' });
  fake.rsvp.set('e4', 'p3', { playerId: 'p3', status: 'yes', reason: '', by: 'player' });
  // Anstrengung und Befinden (SCRUM-138): Spieler p1 (Einwilligung dokumentiert) war gestern beim Training – die Frage ist
  // offen; zu drei früheren Terminen gibt es schon Angaben (eine deutlich härter als der Trainerwert).
  fake.players.players.set('p1', { ...fake.players.players.get('p1'), consentStatus: 'granted' });
  const yesterday = new Date(Date.now() - 24 * 3600 * 1000);
  const yesterdayIso = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
  fake.events.events.set('gestern', { type: 'Training', title: 'Training gestern', date: yesterdayIso, exertion: 4, location: 'Kunstrasen - heim', startTime: '17:30', durationMinutes: 90 });
  fake.ratings.ratings.set('gestern', new Map([['p1', { attendance: 'present', playerId: 'p1' }]]));
  for (const [eventId, date, exertion, wellness] of [['e1', '2026-10-13', 7, [4, 3, 3, 4]], ['e2', '2026-10-10', 9, [5, 5, 3, 4]], ['serie-s1-2026-10-27', '2026-10-27', 6, [6, 5, 6, 5]]] as const) {
    fake.selfReports.set('p1', 'selfReports', eventId, { playerId: 'p1', eventId, date, exertion, by: 'player', updatedAt: null });
    fake.selfReports.set('p1', 'wellness', eventId, { playerId: 'p1', eventId, date, fatigue: wellness[0], sleep: wellness[1], soreness: wellness[2], stress: wellness[3], by: 'player', updatedAt: null });
  }
  // Nachvollziehbarkeit (SCRUM-494): e1 vom vorhandenen Spieler-Zugang; e2 mit einem gelöschten Zugang für ein anderes Datum.
  fake.access.memberDocs.set('e2e-player', { role: 'player', playerId: 'p1', createdAt: { toDate: () => new Date('2026-10-01T18:04:00') } });
  for (const [eventId, byUid, date] of [['e1', 'e2e-player', '2026-10-13'], ['e2', 'e2e-geloescht', '2026-10-29']] as const) {
    for (const kind of ['selfReports', 'wellness'] as const) {
      const saved = fake.selfReports.docs.get(`p1/${kind}`)?.get(eventId);
      fake.selfReports.set('p1', kind, eventId, { ...saved, byUid, date, updatedAt: new Date(`${date}T20:00:00`) });
    }
  }
  // Wenn-dann-Regeln (SCRUM-195): p3 meldet in den letzten Tagen zweimal starke Schmerzen (SCRUM-296) → Hinweis „Schmerz wiederholt“.
  fake.players.players.set('p3', { ...fake.players.players.get('p3'), consentStatus: 'granted' });
  for (const daysAgo of [4, 1]) {
    const day = new Date(Date.now() - daysAgo * 24 * 3600 * 1000);
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    fake.selfReports.set('p3', 'wellness', `schmerz-${daysAgo}`, { playerId: 'p3', eventId: `schmerz-${daysAgo}`, date, fatigue: 3, sleep: 4, soreness: 2, stress: 4, complaint: 'pain', painArea: 'knee', painLevel: 7, by: 'player', updatedAt: null });
  }
  const ratings = new Map<string, Record<string, unknown>>();
  const attendances = ['present', 'absent', 'excused', 'late'];
  names.forEach((_, i) => ratings.set(`p${i + 1}`, { attendance: attendances[i % 4], effort: 2, technique: 3, tactics: 2, comprehension: 4, grade: 2.8, note: 'Gute Einstellung im Training, weiter so', playerId: `p${i + 1}` }));
  fake.ratings.ratings.set('e1', ratings);
  fake.ratings.ratings.set('e2', new Map(ratings));
  fake.ratings.privateNotes.set('e1', new Map([['p1', { playerId: 'p1', note: 'Vertraulich' }]]));
  fake.opponents.opponents.set('o1', {
    name: 'SG Eintracht Oberursel-Steinbach', formation: '4-2-3-1', style: 'Pressing', strengths: 'Sehr schnelle Außenspieler und viel Tempo über außen',
    weaknesses: 'Anfällig bei hohen Bällen hinter die Kette', keyPlayers: 'Nr. 10 Linksfuß', setPieces: 'Kurze Ecken', gamePlan: 'Tief stehen und umschalten', notes: 'Trainer wechselt oft', updatedAt: '2026-10-01',
  });
  fake.lineup.lineup = { assignments: { TW: ['p1'], IV: ['p2', 'p3'] }, byEvent: { e2: { assignments: { TW: ['p1'], IV: ['p2', 'p3'] }, savedAt: '2026-10-09T10:00:00.000Z' } } };
  fake.records.playerRecords.set('p1/developmentPlans', new Map([['dp1', { focus: 'Orientierung und Blickverhalten vor der Ballannahme', goal: 'Blick', status: 'In Arbeit', createdAt: '2026-09-01', selfReflection: '' }]]));
  fake.records.playerRecords.set('p1/absences', new Map([['ab1', { kind: 'absence', label: 'Schule', from: '2026-09-01', to: '2026-09-02' }]]));
  // Laufende Abwesenheiten (SCRUM-164): der Kader zeigt dafür „Gesperrt“ / „Abwesend“ samt eigener Zähler.
  // ?abwesend=aus (SCRUM-533) lässt sie weg, dann gibt es nur die vier festen Zähler.
  if (new URLSearchParams(location.search).get('abwesend') !== 'aus') {
    fake.records.playerRecords.set('p2/absences', new Map([['ab2', { kind: 'absence', label: 'Sperre', from: '2026-01-01', to: '2099-12-31' }]]));
    fake.records.playerRecords.set('p6/absences', new Map([['ab3', { kind: 'absence', label: 'Klassenfahrt', from: '2026-01-01', to: '2099-12-31' }]]));
  }
  fake.records.playerRecords.set('p1/measurements', new Map([['me1', { date: '2026-07-01', height: '150', weight: '40' }], ['me2', { date: '2026-09-01', height: '152', weight: '41' }], ['me3', { date: '2026-09-10', height: '152.3', weight: '41' }], ['me0', { date: '2025-12-01', height: '147', weight: '38' }],
    // Feldtests (SCRUM-263) in derselben Sammlung: zweimal 10-m-Sprint mit unterschiedlicher Methode (Warnung im Profil).
    ['ft1', { kind: 'fieldTest', date: '2026-09-01', sessionId: 's1', protocolId: 'sprint-10', protocolVersion: '1.0', unit: 's', method: 'stopwatch', tester: 'Trainer', surface: 'grass', conditions: '', attempts: [{ n: 1, value: 1.95, valid: true }, { n: 2, value: 1.91, valid: true }], recordedAt: '2026-09-01T18:00:00.000Z', playerId: 'p1' }],
    ['ft2', { kind: 'fieldTest', date: '2026-11-20', sessionId: 's2', protocolId: 'sprint-10', protocolVersion: '1.0', unit: 's', method: 'light-gate', tester: 'Maximilian Alexander von Hohenzollern-Sigmaringen', surface: 'artificial', conditions: 'trocken, 8 °C, leichter Gegenwind auf der Zielgeraden', attempts: [{ n: 1, value: 1.92, valid: true }, { n: 2, value: 1.85, valid: true }, { n: 3, value: null, valid: false }], recordedAt: '2026-11-20T18:00:00.000Z', playerId: 'p1' }],
    ['ft3', { kind: 'fieldTest', date: '2026-11-20', sessionId: 's2', protocolId: 'cmj', protocolVersion: '1.0', unit: 'cm', method: 'contact-mat', tester: 'Trainer', surface: 'indoor', conditions: '', attempts: [{ n: 1, value: 31.2, valid: true }, { n: 2, value: 30.4, valid: true }, { n: 3, value: 35, valid: false }], recordedAt: '2026-11-20T18:10:00.000Z', playerId: 'p1' }]]));
  // Vergleich im Team (SCRUM-264): 10-m-Sprint mit Lichtschranke für weitere Spieler, damit Index und Perzentilrang erscheinen.
  [1.98, 2.04, 1.88, 2.1, 1.95, 2.01, 2.12, 1.93, 2.06, 1.99, 2.2].forEach((value, i) => {
    const id = `p${i + 2}`;
    fake.records.playerRecords.set(`${id}/measurements`, new Map([[`ftr${i}`, { kind: 'fieldTest', date: '2026-11-20', sessionId: 's2', protocolId: 'sprint-10', protocolVersion: '1.0', unit: 's', method: 'light-gate', tester: 'Trainer', surface: 'artificial', conditions: '', attempts: [{ n: 1, value, valid: true }], recordedAt: '2026-11-20T18:00:00.000Z', playerId: id }]]));
  });
  // Beobachtungen mit Verhaltensankern (SCRUM-268): zwei Trainer uneinig, eine knappe Einschätzung, ein Alteintrag ohne Beleg.
  const obsDay = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const obs = (criterionId: string, value: number, by: string, byUid: string, opportunities: number, extra: Record<string, unknown> = {}) => ({
    playerId: 'p1', framework: 'anker-1', criterionId, value, date: obsDay(2), periodFrom: obsDay(30), periodTo: obsDay(2), opportunities, eventId: null,
    evidence: '', source: 'trainer', by, byUid, createdAt: `${obsDay(2)}T18:00:00.000Z`, ...extra,
  });
  fake.records.playerRecords.set('p1/behaviorObservations', new Map<string, Record<string, unknown>>([
    ['bo1', obs('afterMistake', 2, 'Trainer Demo', 'e2e-uid', 4, { evidence: 'Nach dem Ballverlust stehen geblieben' })],
    ['bo2', obs('afterMistake', 4, 'Co-Trainerin Demo', 'e2e-co', 5)],
    ['bo3', obs('communication', 3, 'Trainer Demo', 'e2e-uid', 2)],
    ['bo4', obs('learning', 4, 'Trainer Demo', 'e2e-uid', 8)],
    ['bo5', { playerId: 'p1', criterionId: 'learning', value: 2, date: '2025-04-01', by: 'Früherer Trainer' }],
  ]));
  // Selbsteinschätzung (SCRUM-406): p1 mit dokumentierter Einwilligung, zwei von vier Sätzen beantwortet.
  fake.players.players.set('p1', { ...fake.players.players.get('p1'), consentStatus: 'granted' });
  fake.selfAssessments.docs.set('p1', new Map<string, Record<string, unknown>>([
    ['afterMistake', { playerId: 'p1', framework: 'selbst-1', answer: 'often', byUid: 'e2e-player', updatedAt: new Date(`${obsDay(3)}T17:00:00`) }],
    ['communication', { playerId: 'p1', framework: 'selbst-1', answer: 'sometimes', byUid: 'e2e-player', updatedAt: new Date(`${obsDay(3)}T17:00:00`) }],
  ]));
  fake.planning.doc = {
    series: {
      s1: { weekday: 2, startTime: '17:30', durationMinutes: 90, location: 'Kunstrasen - heim', locationCoords: null, title: '', trainingFocus: 'Eigener Ballbesitz', intensity: 2, startDate: '2026-10-20', endDate: '2027-03-30' },
      s2: { weekday: 4, startTime: '18:00', durationMinutes: 75, location: 'Sporthalle am Hang mit sehr langem Namen', locationCoords: null, title: 'Torwart- und Athletiktraining im Wechsel', trainingFocus: 'Umschalten', intensity: 3, startDate: '2026-10-22', endDate: '2027-03-25' },
    },
  };
  // Pausen liegen im eigenen, für alle Teammitglieder lesbaren Dokument meta/breaks (SCRUM-150).
  fake.planning.breaksDoc = {
    breaks: {
      b1: { name: 'Herbstferien', startDate: '2026-10-26', endDate: '2026-11-08' },
      b2: { name: 'Winterpause mit einem ziemlich langen Namen für die Listenansicht', startDate: '2026-12-21', endDate: '2027-01-09' },
    },
  };
  // Wissen (SCRUM-106): Links und Glossar im Trainer-Dokument; mit langen Titeln/Adressen für den Breitentest.
  fake.knowledge.doc = {
    knowledge: {
      k1: { type: 'link', title: 'Pressing im Mittelfeld: Auslöser, Staffelung und Absicherung bei Ballverlust', url: 'https://www.youtube.com/watch?v=abcdefghijk&list=PLabcdefghijklmnopqrstuvwxyz0123456789', description: 'Zwölf Minuten, die zeigen, wie wir gemeinsam anlaufen. Bitte bis zum Training am Dienstag ansehen.', category: 'Taktik' },
      k2: { type: 'link', title: 'Spielsystem 4-2-3-1 (PDF)', url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing', description: '', category: 'Taktik' },
      k3: { type: 'glossary', title: 'Abseitsfalle', url: null, description: 'Die Abwehrkette rückt gemeinsam nach vorn, sobald der Gegner den Pass spielt. Der Stürmer steht dadurch im Abseits.', category: 'Regeln' },
      k4: { type: 'glossary', title: 'Gegenpressing', url: 'https://de.wikipedia.org/wiki/Gegenpressing', description: 'Sofort nach dem Ballverlust den Ball zurückerobern, statt sich zurückfallen zu lassen.', category: 'Taktik' },
      k5: { type: 'link', title: 'Dehnübungen nach dem Spiel', url: 'https://www.dfb.de/trainer/', description: 'Kurzes Programm für zu Hause.', category: 'Fitness' },
    },
  };
  // Lernpfade (SCRUM-192): ein Torwart-Pfad (p1 ist Torwart, zwei Stufen bestätigt) und ein Pfad für alle Positionen.
  fake.learning.paths.set('lp1', {
    title: 'Torwart: sicher fangen und abwerfen', position: 'TW', ageGroup: 'U14',
    levels: [
      { id: 'l1', title: 'Grundstellung und Fangen in Brusthöhe', unit: 'Partner wirft 20 Bälle in Brusthöhe, Hände bilden ein W.', minutes: 3, url: null, homeTask: 'Ball 50-mal gegen die Wand werfen und fangen.' },
      { id: 'l2', title: 'Flache Bälle aufnehmen', unit: 'Flache Bälle seitlich, Knie ab, Ball an den Körper ziehen.', minutes: 4, url: 'https://www.dfb.de/trainer/', homeTask: '' },
      { id: 'l3', title: 'Hohe Bälle fangen mit einer sehr langen Beschreibung, damit die Ansicht auch am Handy umbricht', unit: 'Flanken von beiden Seiten, im höchsten Punkt fangen, Knie hoch.', minutes: 5, url: 'https://www.youtube.com/watch?v=abcdefghijk&list=PLabcdefghijklmnopqrstuvwxyz0123456789', homeTask: 'Zehn Minuten Sprungkraft: Hocksprünge und Seilspringen.' },
      { id: 'l4', title: 'Abwurf und Abschlag', unit: 'Abwurf flach auf den Außenverteidiger, dann Abschlag auf Zonen.', minutes: 5, url: null, homeTask: 'Video zum Abschlag ansehen.' },
    ],
  });
  fake.learning.paths.set('lp2', {
    title: 'Erster Kontakt', position: '', ageGroup: '',
    levels: [
      { id: 'm1', title: 'Ball mit der Innenseite annehmen', unit: 'Zu zweit passen, Ball mit dem ersten Kontakt in den Lauf mitnehmen.', minutes: 3, url: null, homeTask: 'Jeden Tag 5 Minuten gegen die Wand passen.' },
      { id: 'm2', title: 'Schulterblick vor der Annahme', unit: 'Vor jedem Pass über die Schulter schauen und ansagen, was frei ist.', minutes: 4, url: null, homeTask: '' },
    ],
  });
  fake.learning.progress.set('p1', { playerId: 'p1', paths: { lp1: { l1: '2026-10-13', l2: '2026-10-20' }, lp2: { m1: '2026-10-27' } } });
  fake.learning.progress.set('p2', { playerId: 'p2', paths: { lp2: { m1: '2026-10-27', m2: '2026-11-03' } } });
  // Entwicklungsraster (SCRUM-266): Beobachtungen für p1 an zwei Tagen (relativ zu heute, damit sie im Profilzeitraum
  // bleiben) und eine Team-Konfiguration mit eingeschaltetem Index. p2 hat keine Beobachtung („nicht erhoben“).
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const competenceSample: [string, number, number][] = [
    ['technique.firstTouch', 3, 20], ['technique.passing', 4, 6], ['tactics.scanning', 2, 20], ['tactics.decision', 3, 6],
    ['physical.speed', 3, 20], ['physical.endurance', 2, 6], ['psychological.afterMistake', 3, 20], ['psychological.feedback', 4, 6],
    ['social.communication', 2, 20], ['social.support', 3, 6],
  ];
  fake.competence.observations.set('p1', new Map(competenceSample.map(([criterionId, value, ago], index) => [`co${index}`, {
    playerId: 'p1', framework: 'raster-1', criterionId, value, date: daysAgo(ago), occasion: ago === 6 ? 'match' : 'training', eventId: null,
    position: ago === 6 ? 'ZM' : null, source: 'trainer', note: '', by: 'Trainer Demo', byUid: 'e2e-trainer', createdAt: `${daysAgo(ago)}T18:00:00.000Z`,
  }])));
  fake.competence.configs.set('v1', {
    version: 1, framework: 'raster-1', domains: ['technique', 'tactics', 'physical', 'psychological', 'social'], weightProfile: 'buildup',
    weights: { technique: 25, tactics: 25, physical: 15, psychological: 20, social: 15 }, indexEnabled: true,
    createdAt: `${daysAgo(30)}T10:00:00.000Z`, by: 'Trainer Demo', byUid: 'e2e-trainer',
  });
  // Scout-Sicht (SCRUM-170) so, wie sie der Trainer-Client aus diesen Daten schreiben würde.
  const players = [...fake.players.players].map(([id, data]) => playerFromDoc(id, data));
  const events = [...fake.events.events].map(([id, data]) => eventFromDoc(id, data));
  const ratingsByEvent = new Map([...fake.ratings.ratings].map(([eventId, byPlayer]) => [eventId, new Map([...byPlayer].map(([playerId, data]) => [playerId, ratingFromDoc(data)]))]));
  for (const [id, doc] of buildScoutProfiles(players, events, ratingsByEvent)) fake.scout.profiles.set(id, JSON.parse(JSON.stringify(doc)) as Record<string, unknown>);
  // Einheiten außerhalb des Teams (SCRUM-274) für p1: Auswahlspiel vom Spieler, dasselbe noch einmal vom Trainer
  // (Doppelerfassung, zählt einmal), ein Schultraining und eine aus dem zweiten Team übernommene Einheit.
  const extraDay = (days: number) => {
    const d = new Date(Date.now() - days * 24 * 3600 * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const extra = (date: string, more: Record<string, unknown>) => ({ playerId: 'p1', date, kind: 'match', minutes: 60, exertion: 8, setting: 'selection', originTeamId: null, originEventId: null, by: 'player', byUid: 'e2e-player', createdAt: new Date(), updatedAt: new Date(), ...more });
  fake.extraSessions.set('p1', 'x1', extra(extraDay(2), {}));
  fake.extraSessions.set('p1', 'x2', extra(extraDay(2), { by: 'trainer', byUid: 'e2e-uid', updatedAt: new Date(Date.now() - 3600 * 1000) }));
  fake.extraSessions.set('p1', 'x3', extra(extraDay(4), { kind: 'training', setting: 'school', minutes: 45, exertion: 5 }));
  fake.extraSessions.set('p1', 'U19__g7', extra(extraDay(6), { setting: 'second-team', minutes: 75, exertion: 7, originTeamId: 'U19', originEventId: 'g7' }));
  return fake;
}

const fake = seed();
// Registrierung und Teamauswahl (SCRUM-181): ein gültiger Vereinscode, E-Mail gilt als bestätigt; ein Konto mit zwei Teams.
fake.registration.invites.set('ABCDEFGHJKLMNPQR', {
  code: 'ABCDEFGHJKLMNPQR', kind: 'club', clubId: 'Club0000000000000001', teamId: 'Team0000000000000001', expiresAt: new Date(Date.now() + 7 * 86_400_000), email: null,
});
fake.registration.verified = true;
fake.teams.memberships.set('new-coach', [{ teamId: 'Team0000000000000001', role: 'trainer', playerId: null, expiresAt: null }]);
fake.teams.metas.set('Team0000000000000001', { name: 'SV Musterstadt U11', label: 'U11', clubId: 'Club0000000000000001', clubName: 'SV Musterstadt', logoUrl: null });
fake.teams.memberships.set('e2e-multi', [
  { teamId: 'U14', role: 'trainer', playerId: null, expiresAt: null },
  { teamId: 'Team0000000000000001', role: 'trainer', playerId: null, expiresAt: null },
  { teamId: 'Team0000000000000002', role: 'parent', playerId: 'p1', expiresAt: null },
]);
fake.teams.metas.set('U14', { name: 'Test-Team U14 (Angular)', label: 'U14 Test', clubId: 'test-verein', clubName: 'Test-Verein (Angular-Test)', logoUrl: null });
// Vereinsvergleich (SCRUM-197): eingeschaltet, zwei weitere Teams des Test-Vereins mit Spielern des Jahrgangs 2012.
fake.comparison.enabled.add('test-verein');
const comparisonTeam = (teamName: string, prefix: string, averages: readonly (number | null)[], extra: Record<string, unknown>) => ({
  version: 1,
  teamName,
  team: { playerCount: averages.length, attendanceRate: 84, avgExertion: 6.2, avgGrade: 2.6, trainings: 31, games: 9, focus: { 'Eigener Ballbesitz': 12, 'Gegnerischer Ballbesitz': 14, Umschalten: 5 }, ...extra },
  players: averages.map((average, i) => ({ id: `${prefix}${i}`, name: `${['Mia', 'Lena', 'Tom', 'Emil', 'Ida', 'Ole'][i % 6]} ${teamName}`, birthYear: i % 2 ? 2012 : 2011, average, rated: average === null ? 0 : 6, attendanceRate: 70 + i * 4 })),
  updatedAt: { toDate: () => new Date('2026-11-05T18:00:00') },
});
fake.comparison.docs.set('test-verein', new Map([
  ['U15x', comparisonTeam('U15', 'a', [2.1, 2.4, 1.8, 3.1, 2.9, null], {})],
  ['U13x', comparisonTeam('U13 Jugendförderverein Taunus', 'b', [2.6, 2.2, 3.4, 2.8], { attendanceRate: 91, avgExertion: 5.1, avgGrade: 2.8, focus: { 'Eigener Ballbesitz': 20, 'Gegnerischer Ballbesitz': 4, Umschalten: 6 } })],
]));
// Vereinslogo aus der Datenbank (SCRUM-182): ein kleines Beispiel-PNG als data:-URL.
const SAMPLE_LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAwklEQVR42u3a0Q2AIAwEUBZxJednG12AhJb2gF6uid/e06jQ2pqKqJ63f5ajZOjrMNHgxyDZwbdC0OFhiF3BIZBT4VMQKyec1VZEVugoBn710QA3who6C2DFpAFGAaIACyI1PAKQgigN8D6sCEAI4X3ToAAzBCdg5V1/CjBErHyokAD3XRBAAAEEEAAGKPEh01rodkCJ5bR2ZDcAym/qKdoq5RtbFK1FiuZu+fY6xYCDYsREM+SjGLPSDLppfjVQBesHTJGigAIPEM8AAAAASUVORK5CYII=';
fake.teams.metas.set('Team0000000000000002', { name: 'FC Beispiel U15', label: 'U15', clubId: 'c2', clubName: 'FC Beispiel', logoUrl: SAMPLE_LOGO });
// Vereinsadmin (SCRUM-181/182): Einstellungen zeigen „Name und Logo“ und die Trainer-Einladung.
fake.registration.adminClubs = [{ clubId: 'c2', name: 'FC Beispiel', logoUrl: SAMPLE_LOGO }];
// Spieler-Konto mit Einladungscode + E-Mail (SCRUM-114): ein offener Code für Spieler p1; ?as=player-email ist ein
// schon mit E-Mail verbundener Spieler-Zugang.
fake.access.invites.set('e2e-einladung', { role: 'player', playerId: 'p1', expiresAt: null, expiresAtRaw: null });
fake.access.members.set('e2e-player-email', { role: 'player', playerId: 'p1' });
// Funkloch (SCRUM-216): Browser „offline“ (DevTools bzw. Playwright `setOffline`) hält Live-Punkte wie Firestore ohne
// Netz zurück, bis der Browser wieder online ist.
window.addEventListener('offline', () => fake.ratings.goOffline());
window.addEventListener('online', () => fake.ratings.goOnline());
// Bewertungsskala (SCRUM-188): ?skala=stufen stellt das Team auf Kompetenzstufen; p1 hat dann zusätzlich eine mit Stufen
// vergebene Bewertung (gespeichert als 4,5 / 3 / 1,5 mit scale: 'levels'), die ältere Schulnote bleibt daneben stehen.
if (new URLSearchParams(location.search).get('skala') === 'stufen') {
  fake.settings.settings = { ratingScale: 'levels' };
  fake.ratings.ratings.set('serie-s1-2026-10-20', new Map([
    ['p1', { attendance: 'present', effort: 3, technique: 1.5, tactics: 3, comprehension: 1.5, grade: 2.4, scale: 'levels', note: 'Super mitgemacht', playerId: 'p1' }],
  ]));
}
// Notenverlauf (SCRUM-477): ?verlauf=sicher,note,kann ersetzt die Bewertungen von p1 durch genau diese Folge, gleichmäßig
// vom Saisonbeginn bis gestern verteilt (lernt/kann/sicher = Kompetenzstufe, note = Schulnote davor oder danach).
const verlauf = new URLSearchParams(location.search).get('verlauf')?.split(',');
if (verlauf) {
  for (const byPlayer of fake.ratings.ratings.values()) byPlayer.delete('p1');
  const start = seasonStartIso(new Date());
  const step = Math.max(daysBetween(start, today()) - 1, 0) / Math.max(verlauf.length - 1, 1);
  verlauf.forEach((token, index) => {
    const value = { lernt: 4.5, kann: 3, sicher: 1.5 }[token] ?? 2;
    const id = `verlauf-${index}`;
    fake.events.events.set(id, { type: 'Training', title: `Verlauf ${index + 1}`, date: addDays(start, Math.round(index * step)), intensity: 2 });
    fake.ratings.ratings.set(id, new Map([['p1', { attendance: 'present', effort: 3, technique: value, tactics: value, comprehension: value, grade: value, ...(token === 'note' ? {} : { scale: 'levels' }), playerId: 'p1' }]]));
  });
}
// Noten veröffentlicht (SCRUM-115): ?noten=frei gibt die Noten von p1 bis jetzt frei (unbefristet). Ohne den Parameter
// sieht der Spieler nur seine Werte.
if (new URLSearchParams(location.search).get('noten') === 'frei') {
  fake.gradeReleases.releases.set('p1', { playerId: 'p1', publishedUntil: new Date(), expiresAt: null, createdBy: 'e2e-uid' });
}
// Situationsrätsel (SCRUM-193): drei Szenen; p1 hat eine beantwortet, p2–p4 alle (der Konter ist „noch nicht verstanden“).
fake.puzzles.puzzles.set('r1', { title: 'Konter nach Ballgewinn im Mittelfeld – wer ist frei?', question: 'Wohin passt du?', media: 'image', mediaUrl: 'https://example.org/teamkompass-szene.svg', videoStart: null, answers: ['Kurz zurück zum Sechser', 'Lang auf die offene rechte Seite', 'Ball halten und auf Hilfe warten'], level: 2 });
fake.puzzles.solutions.set('r1', { correct: 1, explanation: 'Der Gegner steht ballnah eng. Rechts ist viel Platz und unser Flügelspieler startet schon.' });
fake.puzzles.puzzles.set('r2', { title: 'Abstoß gegen hohes Pressing', question: 'Wohin spielst du den Ball?', media: 'video', mediaUrl: 'https://www.youtube.com/watch?v=abcdefghijk', videoStart: 83, answers: ['Kurz zum Innenverteidiger', 'Hoch auf den Stürmer'], level: 3 });
fake.puzzles.solutions.set('r2', { correct: 1, explanation: 'Alle Gegner stehen vorne – der lange Ball überspielt das Pressing.' });
fake.puzzles.puzzles.set('r3', { title: 'Einwurf an der Mittellinie', question: 'Wer ist frei?', media: 'image', mediaUrl: 'https://example.org/teamkompass-szene.svg', videoStart: null, answers: ['Links', 'Rechts', 'Zurück'], level: 1 });
fake.puzzles.solutions.set('r3', { correct: 2, explanation: 'Zurück ist frei, vorne wird gedoppelt.' });
fake.puzzles.answers.set('r3_p1', { puzzleId: 'r3', playerId: 'p1', choice: 2, by: 'player', answeredAt: Date.parse('2026-11-01T17:00:00Z') });
for (const [index, playerId] of ['p2', 'p3', 'p4'].entries()) {
  fake.puzzles.answers.set(`r1_${playerId}`, { puzzleId: 'r1', playerId, choice: index === 0 ? 1 : 0, by: 'player', answeredAt: Date.parse('2026-11-02T17:00:00Z') + index });
  fake.puzzles.answers.set(`r2_${playerId}`, { puzzleId: 'r2', playerId, choice: 1, by: 'player', answeredAt: Date.parse('2026-11-03T17:00:00Z') + index });
}
// Taktikdiagnostik (SCRUM-267): Szenen von p1 aus Spiel e2 und Training e1 (eine unklar, eine mit langem Kontext und Videolink).
const sceneBase = { playerId: 'p1', by: 'Trainer', byUid: 'e2e-uid', createdAt: '2026-10-11T10:00:00.000Z', videoUrl: '' };
const e2 = { eventId: 'e2', eventDate: '2026-10-10', eventType: 'Spiel', eventTitle: 'Heimspiel gegen die SG Eintracht Oberursel-Steinbach' };
const e1 = { eventId: 'e1', eventDate: '2026-10-13', eventType: 'Training', eventTitle: 'Spiel in die Tiefe' };
[
  { ...e2, minute: 12, context: 'Aufbau gegen hohes Pressing, Stand 0:0', decision: 'good', execution: 'fail', situations: ['pass', 'scanning'] },
  { ...e2, minute: 34, context: 'Ballgewinn im Mittelfeld, Umschalten auf rechts', decision: 'good', execution: 'success', situations: ['transition'], videoUrl: 'https://video.example.org/intern/heimspiel-oberursel/szene-34-mit-sehr-langem-dateinamen' },
  { ...e2, minute: 51, context: 'Sehr langer Kontext ohne Leerzeichen Gegenpressingsituationnachballverlustimzentrum', decision: 'poor', execution: null, situations: ['pressing', 'cover'] },
  { ...e2, minute: 66, context: 'Kamera verdeckt', decision: 'unclear', execution: null, situations: [] },
  { ...e1, minute: 20, context: 'Spielform 4 gegen 4, Raum hinter der Kette', decision: 'good', execution: 'success', situations: ['space'] },
  { ...e1, minute: 41, context: 'Spielform 4 gegen 4, Abschluss', decision: 'good', execution: 'unclear', situations: [] },
].forEach((scene, index) => fake.tacticScenes.scenes.set(`ts${index + 1}`, { ...sceneBase, ...scene }));
// Leere Unterabschnitte (SCRUM-482): ?leer=1 ergänzt einen neuen Spieler (p15) ohne jede Angabe, ?verein=aus schaltet den Vereinsvergleich ab.
if (new URLSearchParams(location.search).get('leer') === '1') {
  fake.players.players.set('p15', { name: 'Nico Neu', positions: ['ZM'], number: 15, birthdate: '2013-02-05', status: 'Fit', consentStatus: 'granted' });
}
if (new URLSearchParams(location.search).get('verein') === 'aus') fake.comparison.enabled.clear();
// Seite „Heute“ (SCRUM-319): ?heute=spiel macht aus dem Training heute ein Spiel, ?termine=keine lässt alles ab heute weg.
if (new URLSearchParams(location.search).get('heute') === 'spiel') {
  fake.events.events.set('e5', { type: 'Spiel', title: 'Auswärtsspiel beim Tabellenführer', date: today(), intensity: 3, opponent: 'SG Oberursel', location: 'Platz 1', startTime: '18:00', matchDuration: 70 });
}
if (new URLSearchParams(location.search).get('termine') === 'keine') {
  for (const [id, event] of fake.events.events) if (String(event['date']) >= today()) fake.events.events.delete(id);
}
if (new URLSearchParams(location.search).get('as') === 'fresh') {
  fake.players.players.clear();
  fake.events.events.clear();
}

bootstrapApplication(App, {
  providers: [
    ...appConfig.providers,
    ...provideFakeFirebase(fake),
    { provide: WeatherProvider, useClass: SampleWeatherProvider },
    // Meldet nach dem Start der Anmeldeprüfung einen angemeldeten Trainer.
    provideAppInitializer(() => {
      inject(AuthApi);
      // Einen fertig geladenen Versionshinweis für Layouttests simulieren.
      if (new URLSearchParams(location.search).get('update') === 'ready') inject(AppUpdateService).ready.set(true);
      // ?sync=syncing | offline | error | load hält die Speicher-Anzeige in diesem Zustand fest (SCRUM-317).
      const shown = new URLSearchParams(location.search).get('sync');
      if (shown) {
        const sync = inject(SyncService);
        if (shown === 'error') sync.fail('Testspieler konnte nicht gespeichert werden.');
        else if (shown === 'load') sync.fail('Der Kader konnte nicht geladen werden.', 'load');
        else sync.applySnapshot({ fromCache: shown === 'offline', hasPendingWrites: true });
        sync.applySnapshot = sync.reset = sync.clearError = () => undefined;
      }
      // ?as=player | player-email | physio | scout | none wählt eine andere Rolle bzw. „nicht angemeldet“ (Anmeldeseite).
      const as = new URLSearchParams(location.search).get('as');
      const user =
        as === 'none' ? null
        : as === 'player' ? { uid: 'e2e-player', isAnonymous: true, email: null }
        : as === 'player-email' ? { uid: 'e2e-player-email', isAnonymous: false, email: 'kind@example.org' }
        : as === 'physio' ? { uid: 'e2e-physio', isAnonymous: false, email: 'physio@example.org' }
        : as === 'scout' ? { uid: 'e2e-scout', isAnonymous: false, email: 'scout@example.org' }
        : as === 'multi' ? { uid: 'e2e-multi', isAnonymous: false, email: 'multi@example.org' }
        : { uid: 'e2e-uid', isAnonymous: false, email: 'trainer@example.org' };
      setTimeout(() => fake.auth.emit(user), 0);
    }),
  ],
}).catch((err) => console.error(err));
