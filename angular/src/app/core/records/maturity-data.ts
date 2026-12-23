import type { MaturityApi } from '../firebase/maturity.api';
import type { PlayerRecordsApi } from '../firebase/player-records.api';
import type { BioBandingData } from './bio-banding';
import { maturityInputsFromDoc, midParentHeight } from './maturity';
import { growthMeasurementsFromDocs } from './measurement';

/**
 * Liest einmalig (kein Abo) die Angaben des Reife-Kompasses und die Messwerte EINES Spielers – für Bio-Banding,
 * Entwicklungsansicht und Team-Vergleich. Ohne Geschlecht oder Elterngrößen gibt es ohnehin keinen Wert; dann werden
 * die Messwerte gar nicht erst gelesen.
 */
export async function readMaturityData(
  maturityApi: Pick<MaturityApi, 'readMaturity'>,
  recordsApi: Pick<PlayerRecordsApi, 'readPlayerRecords'>,
  playerId: string,
  today: string,
): Promise<BioBandingData> {
  const inputs = maturityInputsFromDoc(await maturityApi.readMaturity(playerId));
  if (!inputs.sex || midParentHeight(inputs) === null) return { inputs, measurements: [] };
  return { inputs, measurements: growthMeasurementsFromDocs(await recordsApi.readPlayerRecords(playerId, 'measurements'), today) };
}
