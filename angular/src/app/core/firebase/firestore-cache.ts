import type { FirebaseApp } from 'firebase/app';
import type { Firestore } from 'firebase/firestore';

/** Der Teil des Firestore-SDK, den dieses Modul braucht (damit Tests ein Ersatz-SDK übergeben können). */
export type FirestoreSdk = Pick<
  typeof import('firebase/firestore'),
  | 'initializeFirestore'
  | 'getFirestore'
  | 'persistentLocalCache'
  | 'persistentMultipleTabManager'
  | 'terminate'
  | 'clearIndexedDbPersistence'
>;

/**
 * Startet Firestore mit lokalem Speicher im Browser (IndexedDB, auch mit mehreren Tabs): ein zweites Öffnen der App
 * liest unveränderte Daten aus dem Speicher statt erneut vom Server (SCRUM-199, weniger Lesezugriffe). Ist der
 * Browser-Speicher nicht nutzbar (z. B. privates Fenster, gesperrt), läuft die App wie bisher ohne ihn.
 */
export function openFirestore(app: FirebaseApp, sdk: FirestoreSdk): Firestore {
  try {
    return sdk.initializeFirestore(app, {
      localCache: sdk.persistentLocalCache({ tabManager: sdk.persistentMultipleTabManager() }),
    });
  } catch (error) {
    console.warn('Lokaler Speicher für Firestore nicht verfügbar, die App läuft ohne.', error);
    return sdk.getFirestore(app);
  }
}

/**
 * Hält ein anderer Tab den Speicher offen und reagiert nicht (z. B. vom Handy eingefroren), wartet der Browser mit dem Löschen
 * ohne Fehler und ohne Ende. Nach dieser Zeit gilt es als nicht gelungen (SCRUM-573).
 */
export const CLEAR_TIMEOUT_MS = 3000;

/**
 * Datenschutz: beendet Firestore und löscht den lokalen Speicher (Teamdaten, auch von Minderjährigen, dürfen nach dem
 * Abmelden nicht im Browser liegen bleiben). Danach muss {@link openFirestore} eine frische Instanz liefern.
 * Gibt zurück, ob der Speicher geleert werden konnte (false z. B. wenn ein anderer Tab ihn noch geöffnet hat).
 */
export async function wipeFirestore(db: Firestore, sdk: FirestoreSdk): Promise<boolean> {
  try {
    await sdk.terminate(db);
  } catch (error) {
    console.warn('Firestore konnte nicht beendet werden.', error);
  }
  try {
    if (await stillPendingAfter(sdk.clearIndexedDbPersistence(db), CLEAR_TIMEOUT_MS)) throw new Error('Löschen dauert zu lange, der Speicher ist noch in Benutzung.');
    return true;
  } catch (error) {
    console.warn('Lokaler Firestore-Speicher konnte nicht geleert werden.', error);
    return false;
  }
}

/**
 * Wartet höchstens `timeoutMs` auf `settled` (z. B. `waitForPendingWrites`, das ohne Netz nie fertig wird). Rückgabe:
 * true = nach Ablauf der Zeit steht noch etwas aus (SCRUM-220, Warnung vor dem Abmelden). Ein Fehler wird weitergereicht.
 */
export async function stillPendingAfter(settled: Promise<unknown>, timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(true), timeoutMs)));
  try {
    return await Promise.race([settled.then(() => false), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
