import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { q, qa, renderProfile, text } from './testing/profile-fixture';

describe('Profil: Eventhistorie und Trainingspunkte', () => {
  let firebase: FakeFirebase;

  async function render(...args: Parameters<typeof renderProfile>) {
    const result = await renderProfile(...args);
    firebase = result.firebase;
    return result.fixture;
  }

  describe('Lange Listen', () => {
    it('Eventhistorie: die zehn neuesten sofort, ältere erst auf Tippen (SCRUM-226, SCRUM-326)', async () => {
      const fixture = await render({
        view: 'historie',
        setup: (fb) => {
          for (let day = 10; day < 20; day++) {
            fb.events.events.set(`x${day}`, { type: 'Training', title: `Training ${day}`, date: `2026-09-${day}`, intensity: 2 });
            fb.ratings.ratings.set(`x${day}`, new Map([['p1', { attendance: 'present', effort: 2, technique: 2, tactics: 2, comprehension: 2 }]]));
          }
        },
      });
      expect(text(q(fixture, '#event-history-title'))).toBe('Eventhistorie · 12');
      const [first, older] = qa(fixture, '.history');
      expect(first.children).toHaveLength(10);
      expect(older.children).toHaveLength(2);
      expect(older.closest('[hidden]')).not.toBeNull();
      q<HTMLButtonElement>(fixture, 'tk-event-history-card tk-disclosure > button')!.click();
      fixture.detectChanges();
      expect(older.closest('[hidden]')).toBeNull();
    });

    it('Trainingspunkte listen unbewertete Events nur, wenn dort Punkte stehen; die Gesamtsumme bleibt unverändert', async () => {
      const fixture = await render({ view: 'punkte' });
      firebase.events.events.set('e4', { type: 'Training', title: 'Training ohne Bewertung', date: '2026-09-15' });
      firebase.events.events.set('e5', { type: 'Training', title: 'Training nur Punkte', date: '2026-09-16' });
      firebase.events.emitEvents();
      await firebase.ratings.savePoints('e1', 'p1', 4);
      await firebase.ratings.savePoints('e5', 'p1', 3); // Punkte, aber keine Bewertung des Spielers
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(text(q(fixture, '.points-total'))).toContain('7 Punkte gesamt');
      });
      const rows = qa(fixture, '.points-history li').map(text);
      expect(rows).toHaveLength(3); // e1, e3 (Fehlt) und e5 (unbewertet, aber 3 Punkte); e4 (unbewertet, 0 Punkte) fehlt
      expect(rows.join()).not.toContain('ohne Bewertung');
      expect(rows[1]).toContain('nur Punkte');
      expect(rows[1]).toContain('Summe 7');
    });
  });

  describe('Trainingspunkte (SCRUM-104)', () => {
    it('zeigt Summe und Verlauf; ein Spiel ohne „Punkte vergeben“ zählt nicht, Punkte bleiben gespeichert', async () => {
      const fixture = await render({ view: 'punkte' });
      await firebase.ratings.savePoints('e1', 'p1', 4);
      await firebase.ratings.savePoints('e2', 'p1', 9); // Spiel ohne pointsEnabled
      await firebase.ratings.savePoints('e3', 'p1', 2);
      fixture.detectChanges();
      expect(text(q(fixture, '.points-total'))).toContain('6 Punkte gesamt');
      const rows = qa(fixture, '.points-history li').map(text);
      expect(rows).toHaveLength(2); // das Spiel taucht nicht auf
      expect(rows[0]).toContain('Training Zukunft');
      expect(rows[1]).toContain('Training Montag');
      expect(rows[1]).toContain('Summe 4');
      // Auf „ja“ gestellt, zählen die gespeicherten 9 Punkte wieder.
      firebase.events.events.set('e2', { ...firebase.events.events.get('e2'), pointsEnabled: true });
      firebase.events.emitEvents();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(text(q(fixture, '.points-total'))).toContain('15 Punkte gesamt');
      });
    });

    it('bleibt für Nicht-Trainer verborgen', async () => {
      const fixture = await render({ view: 'punkte' });
      expect(q(fixture, 'tk-training-points-card')).not.toBeNull();
      TestBed.inject(SessionService).role.set('physio');
      fixture.detectChanges();
      expect(q(fixture, 'tk-training-points-card')).toBeNull();
      expect(q(fixture, '#open-punkte')).toBeNull();
    });
  });
});
