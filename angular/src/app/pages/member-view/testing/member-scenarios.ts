import type { Role } from '../../../core/auth/role';
import { eventFromDoc } from '../../../core/events/event';
import { playerFromDoc } from '../../../core/player/player';
import { monthPeriod, weekPeriod } from '../../../core/points/ranking';
import { ratingFromDoc } from '../../../core/ratings/rating';
import { buildScoutProfiles } from '../../../core/scout/scout-profile';
import type { FakeFirebase } from '../../../core/testing/fake-firebase';

/**
 * Beispieldaten für den Vergleich „vorher und nachher“ (SCRUM-328): Alles, was die Spieleransicht zeigen kann, ist
 * mindestens einmal gefüllt, dazu Dinge, die Spieler nie sehen dürfen (Trainernotiz, fremder Spieler, Absagegrund anderer).
 * Der Tag steht fest, damit die Texte mit Datum gleich bleiben: Mittwoch, 16.12.2026, 12 Uhr.
 */
export const NOW = new Date(2026, 11, 16, 12, 0, 0);
const TODAY = '2026-12-16';

export interface MemberScenario {
  readonly role: Role;
  /** Noten freigegeben? */
  readonly released?: boolean;
  readonly consent?: 'granted' | 'pending' | 'revoked';
  readonly email?: string;
  /** Zugang ohne verknüpftes Spielerprofil. */
  readonly unlinked?: boolean;
}

export const SCENARIOS = {
  'Spieler mit Freigabe': { role: 'player', released: true },
  'Spieler ohne Freigabe': { role: 'player' },
  'Spieler ohne Einwilligung': { role: 'player', released: true, consent: 'pending' },
  'Spieler mit widerrufener Einwilligung': { role: 'player', released: true, consent: 'revoked' },
  'Eltern mit Freigabe': { role: 'parent', released: true, email: 'eltern@example.org' },
  'Eltern ohne Freigabe': { role: 'parent' },
  'Eltern mit widerrufener Einwilligung': { role: 'parent', consent: 'revoked' },
  'Spieler ohne Profil': { role: 'player', unlinked: true },
  Medizin: { role: 'physio', released: true },
  Scout: { role: 'scout', released: true },
} as const satisfies Record<string, MemberScenario>;
export type ScenarioName = keyof typeof SCENARIOS;

const marks = (grade: number, extra: Record<string, unknown> = {}) => ({ attendance: 'present', effort: grade, technique: grade, tactics: grade, comprehension: grade, ...extra });

export function seedScenario(fake: FakeFirebase, scenario: MemberScenario): void {
  const consent = scenario.consent ?? 'granted';
  seedPlayers(fake, consent, scenario.role === 'player' || scenario.role === 'parent');
  seedEvents(fake);
  seedRecords(fake, consent);
  seedExtras(fake);
  if (scenario.released) fake.gradeReleases.releases.set('p1', { playerId: 'p1', publishedUntil: NOW, expiresAt: null, createdBy: 'coach' });
  const players = [...fake.players.players].map(([id, data]) => playerFromDoc(id, data));
  const events = [...fake.events.events].map(([id, data]) => eventFromDoc(id, data));
  const ratings = new Map([...fake.ratings.ratings].map(([eventId, own]) => [eventId, new Map([...own].map(([id, data]) => [id, ratingFromDoc(data)]))]));
  for (const [id, doc] of buildScoutProfiles(players, events, ratings)) fake.scout.profiles.set(id, JSON.parse(JSON.stringify(doc)) as Record<string, unknown>);
}

function seedPlayers(fake: FakeFirebase, consentStatus: string, ownOnly: boolean): void {
  const own = { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Angeschlagen', consentStatus, complaintConsent: consentStatus === 'granted' };
  fake.players.players.set('p1', own);
  fake.players.players.set('p2', { name: 'Fremder Fritz', positions: ['RV'], number: 2, birthdate: '2012-06-06', status: 'Verletzt', injuryUntil: '2026-12-30', consentStatus: 'pending' });
  if (ownOnly) fake.players.readablePlayerDocs = new Set(consentStatus === 'revoked' ? [] : ['p1']);
  if (consentStatus === 'revoked') fake.players.cards.set('p1', { playerId: 'p1', name: 'Jonas Keller', number: 1, positions: ['TW'], birthdate: '2012-05-05', consentStatus });
}

function seedEvents(fake: FakeFirebase): void {
  const training = (title: string, date: string, extra: Record<string, unknown> = {}) => ({ type: 'Training', title, date, intensity: 2, exertion: 4, startTime: '17:30', durationMinutes: 90, location: 'Kunstrasen', notes: 'Interne Planung', ...extra });
  const game = (title: string, date: string, extra: Record<string, unknown> = {}) => ({ type: 'Spiel', title, date, opponent: 'SG Oberursel', goalsFor: 3, goalsAgainst: 1, matchDuration: 70, location: 'Platz 1', startTime: '11:00', ...extra });
  // Kommend: zwei in dieser Woche, zwei später („Weitere Termine“); einer zugesagt, einer abgesagt.
  fake.events.events.set('n1', training('Training morgen', '2026-12-17'));
  fake.events.events.set('n2', game('Testspiel', '2026-12-19', { goalsFor: null, goalsAgainst: null }));
  fake.events.events.set('n3', training('Training nächste Woche', '2026-12-22'));
  fake.events.events.set('n4', training('Hallentraining im Januar', '2027-01-12'));
  fake.rsvp.set('n1', 'p1', { playerId: 'p1', status: 'yes', reason: '', by: 'player' });
  fake.rsvp.set('n2', 'p1', { playerId: 'p1', status: 'no', reason: 'Familienfeier', by: 'player' });
  fake.rsvp.set('n1', 'p2', { playerId: 'p2', status: 'no', reason: 'GEHEIMER Absagegrund', by: 'player' });
  // Vergangen: gestern (Check-in offen) und sieben ältere mit Werten – mehr als die ersten fünf.
  fake.events.events.set('gestern', training('Training gestern', '2026-12-15'));
  fake.events.events.set('a1', game('Heimspiel', '2026-12-12'));
  fake.events.events.set('a2', training('Torwarttraining', '2026-12-08'));
  fake.events.events.set('a3', training('Passen', '2026-12-01'));
  fake.events.events.set('a4', game('Auswärtsspiel', '2026-11-21'));
  fake.events.events.set('a5', training('Zweikampf', '2026-11-17'));
  fake.events.events.set('a6', training('Umschalten', '2026-11-10'));
  fake.events.events.set('a7', training('Abschluss', '2026-11-03'));
  const rate = (id: string, own: Record<string, unknown>) =>
    fake.ratings.ratings.set(id, new Map<string, Record<string, unknown>>([['p1', { playerId: 'p1', ...own }], ['p2', { playerId: 'p2', ...marks(5, { note: 'Nur für Fritz' }) }]]));
  rate('gestern', { attendance: 'present' });
  rate('a1', marks(1, { minutes: 70, goals: 2, assists: 1, note: 'GEHEIMER Kommentar' }));
  rate('a2', marks(2));
  rate('a3', { attendance: 'absent' });
  rate('a4', marks(3, { attendance: 'late', minutes: 35 }));
  rate('a5', marks(2));
  rate('a6', { attendance: 'excused' });
  rate('a7', marks(4));
  fake.ratings.privateNotes.set('a1', new Map([['p1', { playerId: 'p1', note: 'GEHEIME Trainernotiz' }]]));
  const answered = (eventId: string, date: string, exertion: number, wellness: readonly number[]) => {
    fake.selfReports.set('p1', 'selfReports', eventId, { playerId: 'p1', eventId, date, exertion, by: 'player', updatedAt: null });
    fake.selfReports.set('p1', 'wellness', eventId, { playerId: 'p1', eventId, date, fatigue: wellness[0], sleep: wellness[1], soreness: wellness[2], stress: wellness[3], by: 'player', updatedAt: null });
  };
  answered('a1', '2026-12-12', 8, [4, 3, 3, 4]);
  answered('a2', '2026-12-08', 6, [6, 5, 6, 5]);
}

function seedRecords(fake: FakeFirebase, consent: string): void {
  const records = fake.records.playerRecords;
  records.set('p1/developmentPlans', new Map([['dp1', { focus: 'Orientierung', goal: 'Blick heben', status: 'In Arbeit', createdAt: '2026-09-01', selfReflection: 'Klappt schon öfter', actions: 'Schulterblick üben', playerId: 'p1' }]]));
  records.set('p1/absences', new Map<string, Record<string, unknown>>([
    ['ab1', { kind: 'absence', label: 'Schule', from: '2026-10-01', to: '2026-10-02', playerId: 'p1' }],
    ['ab2', { kind: 'injury', label: 'Zerrung', from: '2026-10-05', to: '2026-10-12', playerId: 'p1' }],
  ]));
  records.set('p1/measurements', new Map([
    ['me1', { date: '2026-07-02', height: '150', weight: '40', playerId: 'p1' }],
    ['me2', { date: '2026-11-02', height: '153', weight: '42', playerId: 'p1' }],
  ]));
  records.set('p2/absences', new Map([['ab3', { kind: 'injury', label: 'Bänderriss', from: '2026-12-01', to: '2026-12-30', playerId: 'p2' }]]));
  const session = (date: string, more: Record<string, unknown> = {}) => ({ playerId: 'p1', date, kind: 'training', minutes: 45, exertion: 5, setting: 'school', originTeamId: null, originEventId: null, by: 'player', byUid: 'uid-1', createdAt: NOW, updatedAt: NOW, ...more });
  fake.extraSessions.set('p1', 'x1', session('2026-12-14'));
  fake.extraSessions.set('p1', 'x2', session('2026-12-10', { kind: 'match', setting: 'selection', minutes: 60, exertion: 8 }));
  if (consent !== 'granted') return;
  fake.selfAssessments.docs.set('p1', new Map([['afterMistake', { playerId: 'p1', framework: 'selbst-1', answer: 'often', byUid: 'uid-1', updatedAt: NOW }]]));
}

function seedExtras(fake: FakeFirebase): void {
  fake.planning.breaksDoc = { breaks: { b1: { name: 'Winterpause', startDate: '2026-12-14', endDate: '2027-01-09' } } };
  fake.learning.paths.set('lp1', {
    title: 'Sicher fangen', position: 'TW', ageGroup: '',
    levels: [
      { id: 'l1', title: 'Grundstellung', unit: 'Partner wirft 20 Bälle.', minutes: 3, url: null, homeTask: 'Gegen die Wand werfen.' },
      { id: 'l2', title: 'Flache Bälle', unit: 'Knie ab, Ball an den Körper.', minutes: 4, url: 'https://example.org/video', homeTask: 'Video ansehen.' },
      { id: 'l3', title: 'Hohe Bälle', unit: 'Im höchsten Punkt fangen.', minutes: 5, url: null, homeTask: '' },
    ],
  });
  fake.learning.progress.set('p1', { playerId: 'p1', paths: { lp1: { l1: '2026-12-08' } } });
  fake.puzzles.puzzles.set('r1', { title: 'Konter nach Ballgewinn', question: 'Wohin passt du?', media: 'image', mediaUrl: 'https://example.org/szene.svg', videoStart: null, answers: ['Kurz', 'Lang'], level: 2 });
  fake.puzzles.puzzles.set('r2', { title: 'Einwurf', question: 'Wer ist frei?', media: 'image', mediaUrl: 'https://example.org/szene.svg', videoStart: null, answers: ['Links', 'Rechts'], level: 1 });
  fake.puzzles.solutions.set('r1', { correct: 1, explanation: 'GEHEIME Lösung vor der Antwort' });
  fake.puzzles.solutions.set('r2', { correct: 1, explanation: 'Rechts ist frei.' });
  fake.puzzles.solutionReader = 'p1';
  fake.puzzles.answers.set('r2_p1', { puzzleId: 'r2', playerId: 'p1', choice: 1, by: 'player', answeredAt: Date.parse('2026-12-01T17:00:00Z') });
  fake.ranking.doc = {
    week: { ...weekPeriod(TODAY), entries: [{ rank: 1, name: 'Elias Wagner', points: 9 }, { rank: 2, name: 'Jonas Keller', points: 4 }], complete: true },
    month: { ...monthPeriod(TODAY), entries: [{ rank: 1, name: 'Jonas Keller', points: 21 }, { rank: 2, name: 'Noah Becker', points: 12 }], complete: true },
    updatedAt: '',
  };
}
