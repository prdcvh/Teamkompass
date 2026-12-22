import { firebaseConfig } from './firebase';

// Live-Team U19 (echte Daten teams/U19): seit SCRUM-503 auf Hosting-Ziel u19 (teamkompass-u19.web.app).
export const environment = {
  teamId: 'U19',
  clubName: '1. FC Königstein',
  teamLabel: 'U19',
  teamName: '1. FC Königstein U19',
  firebase: firebaseConfig,
} as const;
