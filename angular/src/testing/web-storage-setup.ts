/**
 * SCRUM-420: Browser-Speicher in der Testumgebung (Vitest + jsdom).
 *
 * Ursache des Fehlers unter Node >= 25/26: Node bringt ein eigenes globales
 * `localStorage`/`sessionStorage` (Web Storage) mit. Ohne `--localstorage-file`
 * ist es ein Getter, der `undefined` liefert (Warnung "localStorage is not
 * available because --localstorage-file was not provided"). Vitests
 * jsdom-Umgebung kopiert Fenster-Eigenschaften nur dann auf `globalThis`, wenn
 * es dort noch keine gleichnamige gibt (oder der Name in ihrer festen Liste
 * steht – `Storage` steht drin, `localStorage`/`sessionStorage` nicht). Unter
 * Node 22/24 gibt es das Node-Objekt nicht, also wird die jsdom-Instanz
 * übernommen; unter Node 26 bleibt das kaputte Node-Objekt stehen.
 *
 * Lösung: Beide Namen werden ausdrücklich auf die Instanzen des jsdom-Fensters
 * gelegt (je Testdatei frisch, rein im Arbeitsspeicher, nie auf Platte und nie
 * mit echten Daten). Das gilt für jede Node-Version gleich.
 */
export interface WebStorageWindow {
  localStorage: Storage;
  sessionStorage: Storage;
}

const STORAGE_KEYS = ['localStorage', 'sessionStorage'] as const;

export function useJsdomWebStorage(target: object, jsdomWindow: WebStorageWindow | undefined): void {
  if (!jsdomWindow) {
    return;
  }
  for (const key of STORAGE_KEYS) {
    Object.defineProperty(target, key, {
      configurable: true,
      enumerable: false,
      get: () => jsdomWindow[key],
    });
  }
}

export function installJsdomWebStorage(): void {
  const jsdom = (globalThis as { jsdom?: { window: WebStorageWindow } }).jsdom;
  useJsdomWebStorage(globalThis, jsdom?.window);
}
