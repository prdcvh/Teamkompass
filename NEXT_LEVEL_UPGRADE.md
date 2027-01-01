# TeamKompass Next-Level Upgrade

> Historische Release-Notiz der Alt-App (seit SCRUM-211 archiviert, siehe `FIREBASE_SETUP.md` §11). Die
> Rollen und das Sicherheitsmodell unten gelten in der Angular-App unverändert weiter; verbindlich sind
> `firestore.rules` und `docs/architektur-verein-teams.md`.

## Sicherer Rollout

Firestore-Regeln und Hosting müssen im selben Release ausgerollt werden. Alte
sechsstellige, mehrfach nutzbare Einladungscodes sind absichtlich nicht mehr
gültig. Nach dem Deployment erstellt der Trainer für Spieler und Eltern neue
48-stellige Einmal-Tokens.

1. `npm run verify`
2. Firestore-Regeln deployen.
3. Alle drei Hosting-Ziele deployen.
4. Alte Invite-Dokumente löschen und benötigte Zugänge neu ausstellen.
5. Login mit einem Test-Spieler, einem Elternzugang und einem medizinischen
   Lesezugang prüfen.

## Rollen

- `trainer`: vollständige Verwaltung.
- `player`: ausschließlich eigenes Profil, Bewertungen und Entwicklungsdaten.
- `parent`: ausschließlich das verknüpfte Spielerprofil.
- `physio` (UI „Medizin-Zugang“, SCRUM-170): read-only auf Kader, Status,
  Abwesenheiten/Verletzungen und Messhistorie; keine Leistungsbewertungen oder
  Entwicklungspläne.
- `scout` (UI „Scout-Zugang“, SCRUM-170): read-only nur auf die bereinigte
  Scout-Sicht `scoutProfiles` (Kompetenzprofil, Notenverlauf, Statistik), die der
  Trainer-Client schreibt; keine Gesundheitsdaten, Rückmeldungen oder Notizen.
- `medical`: alte Kennung des bisherigen Scout-Zugangs; gilt seit SCRUM-170 als
  `scout` (Regeln und Apps), neue Konten werden damit nicht mehr angelegt.

Eine Co-Trainer-Rolle wurde bewusst nicht eingeführt.

## Neue Produktfunktionen

- Coach Cockpit mit Wochenfokus und priorisiertem Handlungsbedarf
- Matchday-Cockpit mit Aufstellungs- und Vorbereitungsstatus
- globale Suche über `Strg/⌘ + K`
- lokaler und synchronisierter Aktivitätsverlauf
- dokumentierter Einwilligungsstatus pro Spieler
- Löschen der Daten auf dem Gerät (die einstellbare Aufbewahrungsdauer war ohne Wirkung und entfiel mit SCRUM-573)
- PWA-App-Shell für instabile Verbindungen
- zugängliche Textzusammenfassung aller Canvas-Diagramme
- eindeutige Formationsnamen und nachvollziehbare Empfehlungen

## Sicherheitsmodell

Einladungen bestehen aus 192 Bit kryptografischem Zufall und werden beim ersten
erfolgreichen Einlösen atomar gelöscht. Nutzerinhalte werden vor HTML-Ausgabe
maskiert. Firebase Hosting setzt CSP, MIME-Schutz, Referrer- und
Permissions-Policy. Cloud-Schreibvorgänge zeigen einen sichtbaren
Pending-/Fehlerstatus; kaskadierende Löschungen lesen Unterkollektionen aus der
Cloud und löschen sie in Batches.
