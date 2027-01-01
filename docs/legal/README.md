# Rechtstexte TeamKompass (Entwurf)

> **Entwurf, keine Rechtsberatung. Vor jeder Nutzung anwaltlich prüfen.**
> Diese Texte wurden von einer KI (Ticket SCRUM-184) auf Grundlage des Quellcodes und der Repo-Konfiguration entworfen. Sie sind weder geprüft noch veröffentlicht noch in der App verlinkt. Alle Angaben in eckigen Klammern (`[PLATZHALTER]`) sind unbekannt und müssen vom Betreiber ergänzt werden. Nichts davon wurde erfunden oder geraten.

## Inhalt

| Datei | Zweck | Adressat |
|---|---|---|
| [`datenschutzerklaerung.md`](datenschutzerklaerung.md) | Datenschutzerklärung für App und Website (Art. 13/14 DSGVO) | Nutzer der App (Trainer, Spieler, Eltern, Medizin-/Scout-Zugänge, Vereinsadmins) |
| [`agb.md`](agb.md) | Nutzungsbedingungen / AGB | Vereine als Kunden (B2B) |
| [`avv.md`](avv.md) | Vorlage Auftragsverarbeitungsvertrag (Art. 28 DSGVO) mit Anlagen (Verarbeitung, TOM, Unterauftragsverarbeiter) | Vereine als Verantwortliche |
| [`einwilligung-eltern.md`](einwilligung-eltern.md) | Einwilligungsvorlage für Eltern/Sorgeberechtigte (Minderjährige, Gesundheitsdaten, Art. 6/7/8/9 DSGVO) | Vereine/Trainer, die sie von Eltern einholen |
| [`impressum.md`](impressum.md) | Impressum (§ 5 DDG) | Website/App |
| [`reife-kompass.md`](reife-kompass.md) | Datenblatt Reife-Kompass: Daten, Zweck, Zugriff, Widerruf, Löschen, Offline-Grenzen, offene Freigaben (SCRUM-252) | PO, Verein, Datenschutzbeauftragter |

## Rollenmodell (Grundannahme der Entwürfe)

- **Verein** = Verantwortlicher (Art. 4 Nr. 7 DSGVO) für die Daten seiner Mannschaft(en).
- **Betreiber von TeamKompass** `[BETREIBER]` = Auftragsverarbeiter (Art. 28 DSGVO) für diese Daten. Für Konto- und Betriebsdaten des Dienstes selbst (Login, Server-Logs, Abrechnung) ist der Betreiber eigener Verantwortlicher.
- **Google (Firebase)** = Unterauftragsverarbeiter.

Nutzt der Betreiber die App auch für ein eigenes Team (derzeit "1. FC Königstein U14", `teamId` `mein-team`), ist zu klären, wer dort Verantwortlicher ist.

## Was die App tatsächlich verarbeitet (aus dem Code abgeleitet)

Stand: 01.01.2027 (SCRUM-508). Wer welche Daten sieht, steht als Tabelle in der [Datenschutzerklärung](datenschutzerklaerung.md), Abschnitt 2.1.

Quellen: `angular/src/app/core/**`, `outputs/team-manager/app.js` (Alt-App, seit SCRUM-211 archiviert), `firestore.rules`, `firebase.json`, `FIREBASE_SETUP.md`, `angular/src/environments/firebase.ts`.

- **Spielerdaten** (`teams/{teamId}/players`): Name, Positionen, Rückennummer, Geburtsdatum, Status (Fit/Angeschlagen/Verletzt/Pause), "verletzt bis"/"verletzt seit", Einwilligungsstatus und Zusatz-Einwilligung mit Datum und Trainer-Konto (nur Vermerk, nicht der Einwilligungstext).
- **Gesundheitsdaten (Art. 9)**: Status "Verletzt/Angeschlagen", Verletzungen mit Verletzungsart (Freitext), Abwesenheiten mit Grund (Freitext möglich), Größe, Gewicht, Sitzhöhe und Feldtests (beides `measurements`).
- **Befinden und Beschwerden** (`players/{id}/wellness`): Müdigkeit, Schlaf, Muskelkater, Stress (1 bis 7), nur mit dokumentierter Einwilligung; Schmerzen/Krankheitsgefühl mit Körperstelle und Stärke (0 bis 10), nur mit Zusatz-Einwilligung.
- **Anstrengung nach Terminen** (`players/{id}/selfReports`): Zahl von 0 bis 10, auch ohne Einwilligung; liest auch der Vereinsadmin.
- **Einheiten außerhalb des Teams** (`players/{id}/extraSessions`): Datum, Art, Rahmen, Minuten, Anstrengung; in den Regeln wie Gesundheitsdaten behandelt.
- **Zu- und Absagen** (`events/{id}/responses`): Antwort, Zeitpunkt, wer, freiwilliger Grund (Freitext, kann Gesundheitsangaben enthalten). Der Grund landet auch im Kommentar der Bewertung und damit in der Datensicherung.
- **Prüfungen „Wachstum und Belastung“** (`players/{id}/growthReviews`): Notiz am Förderplan mit Datum, Maßnahme, Name und Konto des Trainers; nur Trainer.
- **Reife-Kompass** (`players/{id}/maturity/parents`): optional Größe von Mutter und Vater (Daten Dritter), Einverständnis-Vermerk der Eltern mit Tag und Trainer-Konto, Geschlecht für die Formel, Wachstumsspitze von Hand mit Begründung. Reifestand und Einordnung im Team werden nicht gespeichert; nur Trainer und Medizin. Details: [`reife-kompass.md`](reife-kompass.md).
- **Leistungsdaten**: Bewertungen je Spieler und Termin (Einsatz, Technik, Taktik, Auffassungsgabe, Minuten, Tore, Vorlagen, Freitext-Notiz), Entwicklungspläne, Scout-Profile, Spielerstatistiken, interne Trainernotizen und Trainingspunkte (`privateNotes`), Rangliste mit Namen und Punkten (`meta/ranking`, **für alle Spieler und Eltern der Mannschaft lesbar**), Einteilung in Trainingsteams im Live-Modus (`liveTeams`, `liveTeamPlayers`; nur Trainer).
- **Beobachtungen** (`behaviorObservations`, `competenceObservations`): Verhalten und Kompetenzen mit Stufe und kurzem Text; nur Trainer.
- **Selbsteinschätzung** (`selfAssessments`): vier Sätze, ab 12 Jahren, nur mit dokumentierter Einwilligung; nur Trainer und Spieler.
- **Lernen**: bestätigte Schritte in Lernpfaden (`learningProgress`), Antworten auf Situationsrätsel (`puzzleAnswers`), Taktikszenen (`tacticScenes`, nur Trainer). Freigegebenes Wissen (`sharedKnowledge`) enthält keine Spielerdaten.
- **Messplan** (`meta/measurementPlan`): Messrhythmus, Termin oder Pause je Spieler; nur Trainer.
- **Verein**: Kurzfassung des Kaders für den Vereinsadmin (`meta/clubOverview`); Vereinsvergleich (`clubs/{id}/comparison`, Standard: aus) mit Jahrgang, Notenschnitt, Zahl der Bewertungen und Teilnahmequote je Spieler, Namen nur bei bis zu drei Spielern je Team. Ohne Verletzungen, Messwerte, Befinden und Beschwerden; die durchschnittliche Anstrengung des Teams ist enthalten.
- **Team- und Termindaten**: Termine (Titel, Datum, Ort, Ergebnis, Notizen), Gegneranalysen, Aufstellungen, Planung.
- **Konten/Login**: Firebase Authentication. Trainer, Medizin, Scout und Vereinsadmin: E-Mail und Passwort. Spieler/Eltern: Einladungscode (6-stellig) mit anonymer Firebase-Anmeldung, an das Gerät gebunden, optional befristet, freiwillig mit E-Mail und Passwort verbindbar. Rollen: `trainer`, `player`, `parent`, `physio` (UI: Medizin-Zugang), `scout`; dazu der Vereinsadmin (`clubs/{id}/admins`), der in allen Teams seines Vereins mitliest, ohne Spielerdokumente und Gesundheitsdaten. Gespeichert: UID, Rolle, E-Mail (nicht bei Spielern/Eltern), ggf. Spieler-Zuordnung, Ablaufdatum.
- **E-Mail-Erinnerung (Angular-App)**: Schalter für Trainer (`notifications/{uid}`). Laut Hinweis in `settings.html` ist der Versand **noch nicht eingerichtet**, es wird nur die Wahl gespeichert. Wird ein Versanddienst angebunden, ist er als weiterer Unterauftragsverarbeiter aufzunehmen.
- **Persönliche Modulauswahl (Trainer)** (`modulePreferences/{uid}`, SCRUM-479): je Trainer und Team nur, welche optionalen App-Module ausgeblendet sind. Keine Spielerdaten; lesbar nur für das eigene Konto.
- **Wetter (nur Angular-App)**: Abfrage bei Open-Meteo mit Koordinaten des Termin-Orts bzw. Ortssuche; dabei wird die IP-Adresse des Geräts übertragen. Keine Spieler-/Teamdaten (so auch in `settings.html` beschrieben).
- **Lokal im Gerät**: `localStorage`/IndexedDB (Darstellung, zuletzt genutztes Team, Installationshinweis, Aktivitätsverlauf, nicht gesendete Live-Punkte, Firestore-Offline-Cache). Cache und Live-Punkte werden beim Abmelden gelöscht; zusätzlich „Daten auf diesem Gerät löschen“ (Umfang: SCRUM-573). Keine automatische Löschfrist.
- **Nicht gefunden**: Foto-/Dateiupload (kein Firebase Storage im Code; CSP erlaubt nur `img-src 'self' data:`), Analytics-SDK (aber eine `measurementId` in der Firebase-Konfiguration, siehe offene Punkte), Werbung, Tracking, Push-Mitteilungen, Standortabfrage des Geräts (`Permissions-Policy: geolocation=()`).
- **Hosting**: Firebase Hosting (Sites `teamkompass-b8aac`, `teamkompass-u17`, `teamkompass-u15`, `teamkompass-u14`, `teamkompass-u19`); Server-Logs mit IP-Adresse fallen bei Google an. Das ältere App-Bundle (`outputs/*`) lud das Firebase-SDK von `www.gstatic.com` (IP-Adresse an Google); seit SCRUM-211 ist es archiviert und wird nicht mehr ausgeliefert, die Angular-App bündelt das SDK selbst.

## Offene Punkte / Entscheidungen für den Product Owner

1. **Anwaltsprüfung: ja/nein?** Empfehlung: ja, vor dem ersten fremden Verein. Besonders AVV, Haftungsklauseln der AGB und Einwilligungsvorlage (Minderjährige, Art. 8/9 DSGVO).
2. **Platzhalter**: Betreiber (Name/Rechtsform, Anschrift, E-Mail, Telefon, Register, USt-ID, Vertretungsberechtigte, ggf. Datenschutzbeauftragter, Aufsichtsbehörde), Gerichtsstand, Preise/Laufzeiten (Epic SCRUM-168), Haftungsgrenzen, Kontakt für Datenschutzanfragen.
3. **Standort der Firestore-Datenbank: nicht aus dem Repo ableitbar.** Weder `firebase.json`, `.firebaserc`, `firestore.rules`, `FIREBASE_SETUP.md` noch der Code legen eine Region fest (sie wird beim Anlegen der Datenbank in der Firebase-Konsole gewählt und ist nachträglich nicht änderbar). **In der Konsole prüfen:** Firestore Database, Datenbankinformationen/Standort. Ob der Standort in der EU liegt, ist offen. Liegt er nicht in der EU, wäre vor dem Start fremder Vereine eine Migration in eine EU-Datenbank (neues Projekt) nötig. Der Standort von Authentication-Daten und Hosting-Logs ist offen (nicht regional wählbar, Verarbeitung durch Google ggf. auch außerhalb der EU; dann Standardvertragsklauseln bzw. Data Privacy Framework von Google prüfen).
4. **Google-AV-Bedingungen prüfen und annehmen**: Die Datenverarbeitungsbedingungen für Firebase/Google Cloud müssen für die Projekte vom Betreiber akzeptiert sein. Stand und Fassung wurden **nicht** geprüft (kein Zugriff). Ebenso die Unterauftragsverarbeiter-Liste und Drittlandübermittlung von Google.
5. **Analytics**: `angular/src/environments/firebase.ts` enthält eine `measurementId`. Im Code wurde kein Analytics-SDK gefunden. In der Konsole prüfen, ob Google Analytics aktiviert ist. Falls ja, ist es in der Datenschutzerklärung (und ggf. Einwilligung nach § 25 TDDDG) zu behandeln, sonst deaktivieren.
6. **Hosting-Ort der Texte und Verlinkung (nicht gebaut)**: Das Akzeptanzkriterium "in der App verlinkt (Anmeldung, Einstellungen)" ist **nicht umgesetzt**. Entscheidung nötig: statische Seiten auf den Hosting-Seiten (`angular/`), nur in der Angular-App (`teamkompass-u14`) oder auf einer eigenen Website des Betreibers? `firebase.json` ignoriert `**/*.md`, d. h. Markdown würde nicht mitdeployt, die Texte müssten in HTML überführt werden. Die Angular-App hat bereits den Menüpunkt "Einstellungen & Datenschutz"; die Anmeldeseite hat bisher keinen Link. Gemäß CLAUDE.md müsste jede App-Kopie angepasst werden.
7. **AVV je Verein**: Annahmeverfahren klären (Unterschrift, digitale Annahme bei Registrierung).
8. **Einwilligung Eltern**: In der App wird nur ein Vermerk (Status + Datum) gespeichert, nicht die Einwilligung selbst. Klären, ob eine App-Funktion dafür entstehen soll (eigenes Ticket), Rechtsgrundlage für Leistungsdaten (Vertrag/berechtigtes Interesse vs. Einwilligung) und Umgang mit Einwilligungsfähigkeit älterer Jugendlicher (Anwalt).
9. **Löschung, Auskunft, Export** (geprüft mit SCRUM-508):
   - **Löschen:** Löscht ein Trainer einen Spieler, werden dessen Daten in der Datenbank mitgelöscht. Übrig bleiben nach dem Code der Eintrag im Messplan und das Anmeldekonto bei Firebase Authentication. Automatisch wird nichts gelöscht; die Fristen sind Platzhalter.
   - **Auskunft:** Die Datensicherung enthält **nicht**: Beschwerden und Selbsteinschätzung (beides Absicht), interne Notizen und Trainingspunkte, Zu-/Absagen, Lernschritte, Rätselantworten, Taktikszenen, Messplan. **Zu entscheiden:** Wer stellt diese Angaben auf Anfrage zusammen, in welcher Form und bis wann?
10. **TOM (AVV Anlage 2)** stützt sich auf `firestore.rules`, Auth und CSP-Header. Organisatorische Maßnahmen des Betreibers (Zugriffskonzept, Backup, Incident-Prozess, Vertraulichkeitsverpflichtung) sind unbekannt und als Platzhalter markiert.
11. **DSFA/Verzeichnis**: Gesundheitsdaten Minderjähriger können eine Datenschutz-Folgenabschätzung (Art. 35) und ein Verzeichnis der Verarbeitungstätigkeiten (Art. 30) erfordern. Anwalt/DSB klären.
12. **Open-Meteo** (nur Angular): in der Datenschutzerklärung als Empfänger genannt; juristisch bewerten (nur IP-Adresse und Koordinaten).
13. **Kinder als Nutzer**: Spieler nutzen die App per Einladungscode. Prüfen, ob eine kindgerechte Kurzfassung der Datenschutzerklärung nötig ist (Art. 12 Abs. 1 DSGVO).
14. **Gesundheitsdaten bei Status „offen“**: In den fünf eigenen Teams lassen sich Gesundheitsdaten (außer Befinden und Beschwerden) auch ohne dokumentierte Einwilligung eintragen, bei fremden Vereinen nicht. **Zu entscheiden:** ebenso sperren oder Rechtsgrundlage anwaltlich klären?
15. **Alter für die Einwilligung**: Der Text in der App sagt „unter 16 die Eltern, ab 16 Spieler und Eltern gemeinsam“, die Vorlage hat den Platzhalter [ALTER]. **Zu entscheiden:** Welche Grenze gilt? Danach beide Texte gleich halten.
16. **Reife-Kompass**: Eigenes Kreuz und eigene Unterschrift der Eltern für ihre Körpergröße sind in der Vorlage nur vorgeschlagen. **Zu entscheiden:** so übernehmen? Siehe [`reife-kompass.md`](reife-kompass.md), Abschnitt 7.
17. **Einwilligungstext in der App**: Er nennt Vereinsadmin, Vereinsvergleich, Rangliste, Beobachtungen und Reife-Kompass nicht. Nach der Prüfung an die Vorlage angleichen (eigenes Ticket, App-Code).

## Nicht Teil dieses Tickets

Keine Änderung an App-Code, `firestore.rules`, Auth, Hosting oder am README im Repo-Root. Keine Veröffentlichung.
