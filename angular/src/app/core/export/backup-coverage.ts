/**
 * Was die Datensicherung abdeckt (SCRUM-576): jede Sammlung bzw. jedes feste Dokument aus firestore.rules steht hier
 * genau einmal. Neue Sammlung in den Regeln → hier eintragen und entscheiden, sonst schlägt
 * tests/backup-coverage.test.mjs fehl.
 *
 * Schlüssel: Pfad unterhalb von `teams/{teamId}` (Sammlungen ohne Dokument-Kennung, `*` = beliebige Kennung); mit `/`
 * am Anfang außerhalb eines Teams. Status:
 * - `gesichert`: steht in der Datei und lässt sich wieder einspielen;
 * - `teilweise`: nur ein Teil steht in der Datei (siehe `reason`);
 * - `nur-datei`: steht zum Nachlesen in der Datei, wird nicht eingespielt;
 * - `ausgenommen`: bewusst nicht dabei;
 * - `offen`: noch nicht dabei, ohne dass das so entschieden wäre. Nur Altbestand – der Test hält diese Liste fest, eine
 *   neue Sammlung darf nicht hier landen.
 * `sections`: Abschnitte der Datei (ExportData), in denen die Daten stehen.
 */
export type BackupStatus = 'gesichert' | 'teilweise' | 'nur-datei' | 'ausgenommen' | 'offen';

export interface BackupCoverage {
  readonly status: BackupStatus;
  readonly sections?: readonly string[];
  readonly reason?: string;
}

export const BACKUP_COVERAGE: Readonly<Record<string, BackupCoverage>> = {
  // Spieler und ihre Unterdaten
  players: { status: 'gesichert', sections: ['players'] },
  'players/*/developmentPlans': { status: 'gesichert', sections: ['developmentPlans'] },
  'players/*/absences': { status: 'gesichert', sections: ['absences'] },
  'players/*/measurements': { status: 'gesichert', sections: ['measurements'] },
  'players/*/growthReviews': { status: 'gesichert', sections: ['growthReviews'] },
  'players/*/behaviorObservations': { status: 'gesichert', sections: ['behaviorObservations'] },
  'players/*/competenceObservations': { status: 'gesichert', sections: ['competenceObservations'] },
  'players/*/maturity': { status: 'gesichert', sections: ['maturity'], reason: 'Von Hand eingeordnete Wachstumsspitzen stehen nur zum Nachlesen in der Datei.' },
  'players/*/extraSessions': { status: 'gesichert', sections: ['extraSessions'] },
  'players/*/selfReports': { status: 'nur-datei', sections: ['selfReports'], reason: 'Anlegen dürfen nur Spieler und Eltern (SCRUM-417).' },
  'players/*/wellness': { status: 'nur-datei', sections: ['wellness'], reason: 'Anlegen dürfen nur Spieler und Eltern (SCRUM-417); ohne gemeldete Beschwerden (SCRUM-495).' },
  'players/*/selfAssessments': { status: 'ausgenommen', reason: 'Nur für den Spieler und seine Trainer in der App; anlegen darf nur der Spieler (SCRUM-406).' },

  // Termine
  events: { status: 'gesichert', sections: ['events'] },
  'events/*/ratings': { status: 'gesichert', sections: ['events'] },
  'events/*/ratingValues': { status: 'ausgenommen', reason: 'Kopie der Bewertung für die Spieleransicht; entsteht beim Einspielen neu.' },
  'events/*/ratingGrades': { status: 'ausgenommen', reason: 'Kopie der Bewertung für die Spieleransicht; entsteht beim Einspielen neu.' },
  'events/*/privateNotes': { status: 'ausgenommen', reason: 'Interne Notizen kommen bewusst in keine neue Datei. Aus älteren Sicherungen werden sie weiter eingespielt.' },
  'events/*/responses': { status: 'ausgenommen', reason: 'Zu-/Absagen samt Grund (ggf. Gesundheit); anlegen dürfen nur Spieler und Eltern.' },
  'events/*/liveTeams': { status: 'ausgenommen', reason: 'Leibchen-Teams eines Trainings, nur für den Moment.' },
  'events/*/liveTeamPlayers': { status: 'ausgenommen', reason: 'Leibchen-Teams eines Trainings, nur für den Moment.' },

  // Inhalte des Teams
  opponents: { status: 'gesichert', sections: ['opponents'] },
  sharedKnowledge: { status: 'gesichert', sections: ['knowledge'] },
  'meta/settings': { status: 'teilweise', sections: ['knowledge'], reason: 'Dabei sind die Wissen-Einträge für Trainer; die übrigen Teameinstellungen (z. B. Standardort) fehlen noch.' },
  learningPaths: { status: 'gesichert', sections: ['learningPaths'] },
  learningProgress: { status: 'gesichert', sections: ['learningProgress'] },
  puzzles: { status: 'gesichert', sections: ['puzzles'] },
  puzzleSolutions: { status: 'gesichert', sections: ['puzzles'] },
  puzzleAnswers: { status: 'ausgenommen', reason: 'Anlegen darf die Antwort nur der Spieler selbst; sie ließe sich nicht einspielen.' },
  'meta/lineup': { status: 'offen', reason: 'Einspielen liest eine Startelf (Dateien der früheren App), der Export schreibt sie nicht.' },
  'meta/planning': { status: 'offen', reason: 'Trainingsserien.' },
  'meta/breaks': { status: 'offen', reason: 'Ferien und Pausen.' },
  'meta/measurementPlan': { status: 'offen', reason: 'Messplan.' },
  tacticScenes: { status: 'offen', reason: 'Kodierte Spielszenen der Taktikdiagnostik.' },
  competenceConfigs: { status: 'offen', reason: 'Einstellungen des Entwicklungsrasters.' },

  // Zugänge, Codes und Konten: gehören nie in eine Datei
  members: { status: 'ausgenommen', reason: 'Zugänge mit Konto und E-Mail-Adresse.' },
  invites: { status: 'ausgenommen', reason: 'Einladungscodes.' },
  notifications: { status: 'ausgenommen', reason: 'Persönliche Einstellung je Konto.' },
  modulePreferences: { status: 'ausgenommen', reason: 'Persönliche Einstellung je Konto.' },
  gradeReleases: { status: 'ausgenommen', reason: 'Freigabe der Noten ist eine bewusste Handlung (Zeitpunkt vom Server).' },

  // Berechnet oder technisch
  scoutProfiles: { status: 'ausgenommen', reason: 'Aus den Bewertungen berechnete Scout-Sicht.' },
  playerCards: { status: 'ausgenommen', reason: 'Aus dem Spielerdokument erzeugt (widerrufene Einwilligung).' },
  playerStats: { status: 'ausgenommen', reason: 'Aus den Bewertungen berechnet.' },
  'meta/playerStats': { status: 'ausgenommen', reason: 'Technisches Kennzeichen.' },
  'meta/playerView': { status: 'ausgenommen', reason: 'Technisches Kennzeichen.' },
  'meta/operations': { status: 'ausgenommen', reason: 'Technisches Kennzeichen.' },
  'meta/ranking': { status: 'ausgenommen', reason: 'Berechnete MVP-Rangliste (ihre Punkte liegen in den internen Notizen).' },
  'meta/clubOverview': { status: 'ausgenommen', reason: 'Aus dem Kader berechnete Kurzfassung für den Verein.' },
  'appState/current': { status: 'ausgenommen', reason: 'Altes Dokument, die App nutzt es nicht mehr.' },

  // Außerhalb eines Teams: Verein und Verwaltung, nicht Teil der Teamsicherung
  '/teams': { status: 'ausgenommen', reason: 'Name und Verein des Teams (Verwaltung).' },
  '/clubs': { status: 'ausgenommen', reason: 'Verein, nicht Teil des Teams.' },
  '/clubs/*/admins': { status: 'ausgenommen', reason: 'Zugänge.' },
  '/clubs/*/comparison': { status: 'ausgenommen', reason: 'Berechnete Kurzfassung für den Vereinsvergleich.' },
  '/clubs/*/comparisonReaders': { status: 'ausgenommen', reason: 'Technischer Verweis auf Konten.' },
  '/clubInvites': { status: 'ausgenommen', reason: 'Einladungscodes.' },
};
