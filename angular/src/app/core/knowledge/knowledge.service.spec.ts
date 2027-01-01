import { TestBed } from '@angular/core/testing';
import { SessionService } from '../auth/session.service';
import { SyncService } from '../shell/sync.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import { draftFromEntry, emptyKnowledgeDraft } from './knowledge';
import { KnowledgeService } from './knowledge.service';

describe('KnowledgeService (SCRUM-106)', () => {
  let firebase: FakeFirebase;

  async function setup(role: 'trainer' | 'player' | 'parent' | 'scout' | 'physio' | null = 'trainer', doc: Record<string, unknown> | null = null) {
    firebase = new FakeFirebase();
    firebase.knowledge.doc = doc;
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set(role);
    const service = TestBed.inject(KnowledgeService);
    service.start();
    if (role === 'trainer') await vi.waitFor(() => expect(service.load()).toBe('ready'));
    return service;
  }

  const link = { ...emptyKnowledgeDraft(), title: 'Pressing', url: 'https://example.com/v', category: 'Taktik' };

  it('legt Einträge an, ändert und löscht sie', async () => {
    const service = await setup();
    expect(service.entries()).toEqual([]);
    expect(service.saveEntry(link)).toEqual({});
    await vi.waitFor(() => expect(service.entries()).toHaveLength(1));
    const [entry] = service.entries();
    expect(entry).toMatchObject({ type: 'link', title: 'Pressing', url: 'https://example.com/v', category: 'Taktik' });
    expect(service.categories()).toEqual(['Taktik']);

    expect(service.saveEntry({ ...link, id: entry.id, title: 'Pressing 2', url: 'https://example.com/w' })).toEqual({});
    await vi.waitFor(() => expect(service.entries()[0].title).toBe('Pressing 2'));
    expect(service.entries()).toHaveLength(1);

    expect(service.deleteEntry(entry.id)).toBe(true);
    await vi.waitFor(() => expect(service.entries()).toEqual([]));
  });

  it('speichert nichts bei ungültigen Eingaben, auch nicht bei javascript:/http:', async () => {
    const service = await setup();
    expect(service.saveEntry({ ...link, url: 'javascript:alert(1)' }).url).toBeDefined();
    expect(service.saveEntry({ ...link, url: 'http://example.com' }).url).toBeDefined();
    expect(service.saveEntry({ ...link, title: '' }).title).toBeDefined();
    expect(firebase.calls).not.toContain('saveEntry');
  });

  it('Glossar ohne Link ist möglich', async () => {
    const service = await setup();
    expect(service.saveEntry({ ...emptyKnowledgeDraft(), type: 'glossary', title: 'Abseits', description: 'Regel 11' })).toEqual({});
    await vi.waitFor(() => expect(service.entries()[0]).toMatchObject({ type: 'glossary', url: null }));
  });

  it.each(['player', 'parent', 'scout', 'physio', null] as const)('liest nie das Trainer-Dokument und schreibt nicht als %s', async (role) => {
    const service = await setup(role);
    expect(firebase.knowledge.watchers).toBe(0);
    expect(service.saveEntry(link).title).toBeDefined();
    expect(service.deleteEntry('x')).toBe(false);
    expect(firebase.calls).not.toContain('saveEntry');
    expect(firebase.calls).not.toContain('watchKnowledge');
  });

  it('zeigt eine Meldung, wenn Speichern fehlschlägt', async () => {
    const service = await setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    firebase.knowledge.saveError = Object.assign(new Error('x'), { code: 'permission-denied' });
    service.saveEntry(link);
    await vi.waitFor(() => expect(TestBed.inject(SyncService).state()).toBe('error'));
    expect(TestBed.inject(SyncService).detail()).toContain('Der Eintrag konnte nicht gespeichert werden.');
  });

  it('zeigt dem Trainer bei fehlendem Zugriff den technischen Hinweis (SCRUM-238)', async () => {
    const service = await setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    firebase.knowledge.saveError = Object.assign(new Error('x'), { code: 'permission-denied' });
    service.saveEntry(link);
    await vi.waitFor(() => expect(TestBed.inject(SyncService).state()).toBe('error'));
    expect(TestBed.inject(SyncService).detail()).toContain('Fehlercode: permission-denied');
    expect(TestBed.inject(SyncService).detail()).not.toContain('Bitte melde dich bei deinem Trainer');
  });

  it('verwirft die Daten beim Abmelden', async () => {
    const service = await setup('trainer', { knowledge: { a: { type: 'link', title: 'A', url: 'https://example.com/a' } } });
    expect(service.entries()).toHaveLength(1);
    TestBed.inject(SessionService).role.set(null);
    TestBed.tick();
    expect(service.entries()).toEqual([]);
    expect(firebase.knowledge.watchers).toBe(0);
  });

  it('meldet einen Ladefehler und versucht es erneut', async () => {
    firebase = new FakeFirebase();
    firebase.knowledge.watchError = new Error('x');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set('trainer');
    const service = TestBed.inject(KnowledgeService);
    service.start();
    await vi.waitFor(() => expect(service.load()).toBe('error'));
    firebase.knowledge.watchError = null;
    service.retry();
    await vi.waitFor(() => expect(service.load()).toBe('ready'));
  });

  describe('Freigabe (SCRUM-366)', () => {
    const released = (title: string, audience = 'members') => ({
      type: 'link', title, url: 'https://example.com/v', description: '', category: '', audience, releasedOn: '2026-12-01',
    });
    const byTitle = (service: KnowledgeService, title: string) => service.entries().find((entry) => entry.title === title)!;

    it('vorhandene und neue Einträge sind „nur Trainer“ und bleiben im Trainer-Dokument', async () => {
      const service = await setup('trainer', { knowledge: { alt: { type: 'link', title: 'Alt', url: 'https://example.com/a', audience: 'members' } } });
      expect(byTitle(service, 'Alt')).toMatchObject({ audience: 'trainer', releasedOn: null });
      service.saveEntry(link);
      await vi.waitFor(() => expect(service.entries()).toHaveLength(2));
      expect(firebase.calls).toContain('saveEntry');
      expect(firebase.calls).not.toContain('release');
      expect(firebase.knowledge.shared.size).toBe(0);
    });

    it('Freigeben verschiebt, Ändern behält den Freigabetag, Zurücknehmen holt zurück, Löschen entfernt', async () => {
      const service = await setup('trainer', { knowledge: { a: { type: 'link', title: 'Plan', url: 'https://example.com/a' } } });
      const draft = () => draftFromEntry(service.entries()[0]);

      expect(service.saveEntry({ ...draft(), audience: 'members' }, '2026-12-01')).toEqual({});
      await vi.waitFor(() => expect(service.entries()[0]).toMatchObject({ audience: 'members', releasedOn: '2026-12-01' }));
      expect(firebase.knowledge.knowledge['a']).toBeUndefined();
      expect(Object.keys(firebase.knowledge.shared.get('a')!).sort()).toEqual(['audience', 'category', 'description', 'releasedOn', 'title', 'type', 'url']);

      service.saveEntry({ ...draft(), title: 'Plan neu' }, '2026-12-20');
      await vi.waitFor(() => expect(service.entries()[0]).toMatchObject({ title: 'Plan neu', releasedOn: '2026-12-01' }));

      service.saveEntry({ ...draft(), audience: 'trainer' });
      await vi.waitFor(() => expect(service.entries()[0]).toMatchObject({ audience: 'trainer', releasedOn: null }));
      expect(firebase.knowledge.shared.size).toBe(0);
      expect(firebase.knowledge.knowledge['a']).toBeDefined();
      expect(service.entries()).toHaveLength(1);

      service.saveEntry({ ...draft(), audience: 'members' }, '2026-12-22');
      await vi.waitFor(() => expect(firebase.knowledge.shared.get('a')).toMatchObject({ audience: 'members', releasedOn: '2026-12-22' }));
      expect(service.deleteEntry('a')).toBe(true);
      await vi.waitFor(() => expect(service.entries()).toEqual([]));
      expect(firebase.knowledge.shared.size).toBe(0);
      expect(firebase.calls).toContain('deleteShared');
    });

    it('steht ein Eintrag an beiden Stellen, gilt die freigegebene Fassung', async () => {
      firebase = new FakeFirebase();
      firebase.knowledge.doc = { knowledge: { a: { type: 'link', title: 'Offline geändert', url: 'https://example.com/a' } } };
      firebase.knowledge.shared.set('a', released('Freigegeben'));
      TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
      TestBed.inject(SessionService).role.set('trainer');
      const service = TestBed.inject(KnowledgeService);
      service.start();
      await vi.waitFor(() => expect(service.entries().map((entry) => entry.title)).toEqual(['Freigegeben']));
    });

    it('solange die Regeln fehlen, geht alles wie bisher – nur Freigeben nicht', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      firebase = new FakeFirebase();
      firebase.knowledge.sharedError = { code: 'permission-denied' };
      firebase.knowledge.doc = { knowledge: { a: { type: 'link', title: 'Plan', url: 'https://example.com/a' } } };
      TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
      TestBed.inject(SessionService).role.set('trainer');
      const service = TestBed.inject(KnowledgeService);
      service.start();
      await vi.waitFor(() => expect(service.load()).toBe('ready'));
      expect(service.sharedLoad()).toBe('denied');
      expect(service.canRelease()).toBe(false);
      expect(service.saveEntry({ ...draftFromEntry(service.entries()[0]), audience: 'members' }).audience).toBeDefined();
      expect(firebase.calls).not.toContain('release');
      expect(service.saveEntry({ ...draftFromEntry(service.entries()[0]), title: 'Neu' })).toEqual({});
      await vi.waitFor(() => expect(service.entries()[0].title).toBe('Neu'));
      expect(service.deleteEntry('a')).toBe(true);
      expect(firebase.calls).not.toContain('deleteShared');

      // Regeln sind da: Der nächste Aufruf der Seite holt das Fehlende nach.
      firebase.knowledge.sharedError = null;
      service.start();
      await vi.waitFor(() => expect(service.canRelease()).toBe(true));
    });

    it.each(['player', 'parent'] as const)('%s lädt nur Freigegebenes; Zurücknehmen wirkt sofort', async (role) => {
      const service = await setup(role);
      firebase.knowledge.shared.set('a', released('Freigegeben'));
      firebase.knowledge.shared.set('b', released('Unbekannte Zielgruppe', 'parents'));
      firebase.knowledge.emitShared();
      await vi.waitFor(() => expect(service.entries().map((entry) => entry.title)).toEqual(['Freigegeben']));
      expect(firebase.calls).toContain('watchShared:members');
      expect(service.load()).toBe('ready');
      firebase.knowledge.shared.clear();
      firebase.knowledge.emitShared();
      expect(service.entries()).toEqual([]);
    });

    it.each(['scout', 'physio'] as const)('%s liest nichts Freigegebenes', async (role) => {
      await setup(role);
      expect(firebase.knowledge.sharedWatchers).toBe(0);
    });

    it('ein anderes Konto auf demselben Gerät übernimmt nichts aus dem Trainer-Stand', async () => {
      const service = await setup('trainer', { knowledge: { a: { type: 'link', title: 'Nur Trainer', url: 'https://example.com/a' } } });
      TestBed.inject(SessionService).role.set('player');
      TestBed.tick();
      expect(service.entries()).toEqual([]);
      expect(firebase.knowledge.watchers).toBe(0);
      expect(firebase.knowledge.sharedWatchers).toBe(0);
    });
  });
});
