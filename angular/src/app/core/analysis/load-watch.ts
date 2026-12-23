import type { Player } from '../player/player';
import { loadExplanation, loadExplanationLine } from './load-explanation';
import { type InjuryRisk, LOAD_STATUS_RANK } from './risk';

export interface LoadWatchEntry {
  readonly player: Player;
  readonly risk: InjuryRisk;
  /** Wichtigste Gründe und empfohlene nächste Prüfung, gleicher Wortlaut wie im Profil (SCRUM-276). */
  readonly line: string;
}

/** „Belastung im Blick“: höchstens drei Spieler mit dem dringendsten Belastungshinweis (Teamanalyse, ersatzweise Start). */
export function loadWatchList(entries: readonly { readonly player: Player; readonly risk: InjuryRisk }[]): LoadWatchEntry[] {
  return entries
    .filter((entry) => entry.risk.status === 'review' || entry.risk.status === 'watch')
    .sort((a, b) => LOAD_STATUS_RANK[b.risk.status] - LOAD_STATUS_RANK[a.risk.status] || b.risk.load - a.risk.load)
    .slice(0, 3)
    .map((entry) => ({ ...entry, line: loadExplanationLine(loadExplanation(entry.risk)) }));
}
