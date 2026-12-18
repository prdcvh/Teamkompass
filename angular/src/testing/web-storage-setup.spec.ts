import { useJsdomWebStorage, type WebStorageWindow } from './web-storage-setup';

/** Nachbau von Node >= 25/26 ohne `--localstorage-file`: Getter liefert undefined. */
function nodeLikeGlobal(): Record<string, unknown> {
  const target: Record<string, unknown> = {};
  for (const key of ['localStorage', 'sessionStorage']) {
    Object.defineProperty(target, key, { configurable: true, get: () => undefined });
  }
  return target;
}

describe('useJsdomWebStorage (SCRUM-420)', () => {
  it('ersetzt das unbenutzbare Node-Web-Storage durch die jsdom-Instanzen', () => {
    const target = nodeLikeGlobal();
    expect(target['localStorage']).toBeUndefined();
    const win = { localStorage: {} as Storage, sessionStorage: {} as Storage } satisfies WebStorageWindow;
    useJsdomWebStorage(target, win);
    expect(target['localStorage']).toBe(win.localStorage);
    expect(target['sessionStorage']).toBe(win.sessionStorage);
  });

  it('ersetzt auch ein Web-Storage, das beim Zugriff wirft', () => {
    const target: Record<string, unknown> = {};
    Object.defineProperty(target, 'localStorage', {
      configurable: true,
      get: () => {
        throw new Error('--localstorage-file fehlt');
      },
    });
    const win = { localStorage: {} as Storage, sessionStorage: {} as Storage };
    useJsdomWebStorage(target, win);
    expect(target['localStorage']).toBe(win.localStorage);
  });

  it('lässt das Ziel unverändert, wenn es kein jsdom-Fenster gibt', () => {
    const target = nodeLikeGlobal();
    useJsdomWebStorage(target, undefined);
    expect(target['localStorage']).toBeUndefined();
  });
});

describe('Web Storage in der Testumgebung (SCRUM-420)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('localStorage und sessionStorage sind benutzbar und getrennt', () => {
    localStorage.setItem('a', '1');
    sessionStorage.setItem('a', '2');
    expect(localStorage.getItem('a')).toBe('1');
    expect(sessionStorage.getItem('a')).toBe('2');
    localStorage.removeItem('a');
    expect(localStorage.getItem('a')).toBeNull();
    expect(sessionStorage.getItem('a')).toBe('2');
  });

  it('ist die jsdom-Implementierung (Storage.prototype) und liegt nicht auf Platte', () => {
    expect(localStorage).toBeInstanceOf(Storage);
    expect(sessionStorage).toBeInstanceOf(Storage);
  });

  it('beginnt jeden Test leer (Isolation, keine Reste aus dem vorigen)', () => {
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    localStorage.setItem('rest', 'x');
  });

  it('beginnt auch nach einem Test mit Schreibzugriff leer', () => {
    expect(localStorage.getItem('rest')).toBeNull();
  });
});
