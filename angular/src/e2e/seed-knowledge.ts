import type { FakeFirebase } from '../app/core/testing/fake-firebase';

/**
 * Wissen: Einträge „nur Trainer“ (SCRUM-106) und freigegebene für Spieler und Eltern (SCRUM-366); davon eines frisch
 * („Neu“) und eines nur für Eltern-Zugänge.
 */
export function seedKnowledge(fake: FakeFirebase): void {
  // Wissen (SCRUM-106): Links und Glossar im Trainer-Dokument; mit langen Titeln/Adressen für den Breitentest.
  fake.knowledge.doc = {
    knowledge: {
      k1: { type: 'link', title: 'Pressing im Mittelfeld: Auslöser, Staffelung und Absicherung bei Ballverlust', url: 'https://www.youtube.com/watch?v=abcdefghijk&list=PLabcdefghijklmnopqrstuvwxyz0123456789', description: 'Zwölf Minuten, die zeigen, wie wir gemeinsam anlaufen. Bitte bis zum Training am Dienstag ansehen.', category: 'Taktik' },
      k2: { type: 'link', title: 'Spielsystem 4-2-3-1 (PDF)', url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing', description: '', category: 'Taktik' },
      k3: { type: 'glossary', title: 'Abseitsfalle', url: null, description: 'Die Abwehrkette rückt gemeinsam nach vorn, sobald der Gegner den Pass spielt. Der Stürmer steht dadurch im Abseits.', category: 'Regeln' },
      k4: { type: 'glossary', title: 'Gegenpressing', url: 'https://de.wikipedia.org/wiki/Gegenpressing', description: 'Sofort nach dem Ballverlust den Ball zurückerobern, statt sich zurückfallen zu lassen.', category: 'Taktik' },
      k5: { type: 'link', title: 'Dehnübungen nach dem Spiel', url: 'https://www.dfb.de/trainer/', description: 'Kurzes Programm für zu Hause.', category: 'Fitness' },
    },
  };
  const released = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const share = (id: string, data: Record<string, unknown>) => fake.knowledge.shared.set(id, { url: null, description: '', category: '', audience: 'members', releasedOn: released(30), ...data });
  share('s1', { type: 'link', title: 'Trainingsplan für die Winterferien (drei Einheiten)', url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing', description: 'Dreimal in den Ferien, je 30 Minuten.', category: 'Fitness', releasedOn: released(2) });
  share('s2', { type: 'link', title: 'Technik-Video: Ballmitnahme mit dem ersten Kontakt', url: 'https://www.youtube.com/watch?v=abcdefghijk', category: 'Technik' });
  share('s3', { type: 'glossary', title: 'Schulterblick', description: 'Vor der Ballannahme kurz über die Schulter schauen: Wo ist Platz, wo steht der Gegner?', category: 'Technik' });
  share('s4', { type: 'link', title: 'Fahrdienst zum Hallenturnier', url: 'https://example.org/fahrdienst', category: 'Organisation', audience: 'parents' });
}
