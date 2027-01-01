/**
 * Anstrengung, Befinden, Reife-Angaben, Wachstums-Prüfungen und Beobachtungen je Spieler, einmalig beim Export gelesen
 * (SCRUM-280, SCRUM-411). Schlägt das Lesen fehl, bricht der Export ab.
 */
import type { MaturityApi } from '../firebase/maturity.api';
import type { PlayerRecordsApi } from '../firebase/player-records.api';
import type { SelfReportsApi } from '../firebase/self-reports.api';
import type { Player } from '../player/player';
import { type MaturityInputs, maturityInputsFromDoc } from '../records/maturity';
import { observationMaps, readObservationDocs } from './observation-restore';

export async function readExportReports(
  apis: {
    readonly selfReports: Pick<SelfReportsApi, 'readSelfReports'>;
    readonly maturity: Pick<MaturityApi, 'readMaturity'>;
    readonly records: Pick<PlayerRecordsApi, 'readPlayerRecords'>;
  },
  players: readonly Player[],
) {
  const rows = await Promise.all(
    players.map(async (player) => {
      const read = (kind: 'selfReports' | 'wellness') => apis.selfReports.readSelfReports(player.id, kind);
      const [selfReports, wellness, maturity, observations] = await Promise.all([read('selfReports'), read('wellness'), apis.maturity.readMaturity(player.id), readObservationDocs(apis.records, player.id)]);
      return { id: player.id, selfReports, wellness, observations, maturity: maturity ? maturityInputsFromDoc(maturity) : null };
    }),
  );
  return {
    selfReports: new Map(rows.map((row) => [row.id, row.selfReports] as const)),
    wellness: new Map(rows.map((row) => [row.id, row.wellness] as const)),
    ...observationMaps(rows.map((row) => [row.id, row.observations] as const)),
    maturity: new Map<string, MaturityInputs>(rows.flatMap((row) => (row.maturity ? [[row.id, row.maturity] as const] : []))),
  };
}
