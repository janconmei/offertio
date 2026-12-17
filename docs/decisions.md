# Entscheidungen

Abweichungen und Präzisierungen gegenüber docs/datenmodell.md, die beim Bauen des Cores
nötig wurden. «Alte App» meint den nicht öffentlichen Vorgänger, aus dem Offertio v2 entstanden ist.

## 2026-11-08

1. **Zahlungen sind Append-only mit Papierkorb.** `payments` bekommt `deleted_at`. Eine falsch
   erfasste Zahlung wird nie überschrieben, sondern soft-gelöscht; der Rechnungsstatus wird aus
   den lebenden Zahlungen neu abgeleitet (Invariante 8). Negative Korrekturzahlungen gibt es nicht.
   Grund: Nachvollziehbarkeit plus die Offline-Vorentscheidung "Append-only" bleiben erfüllt,
   und der Nutzer kann einen Tippfehler rückgängig machen wie heute.

2. **Invariante 4 gilt für Dokumente, die der neue Core finalisiert.** Die alte App rechnet in
   Float ohne Rundung; migrierte Dokumente behalten ihre alten Totals (Paritätstest) und können
   um Rappen von der Neuberechnung abweichen. Der Core prüft `totalsMatch` deshalb nur in seinen
   eigenen Use-Cases und der DB-Trigger nur für Zeilen mit `finalized_at` nach dem Cutover.
   Das Migrations-Tool protokolliert Abweichungen, bricht aber nicht ab.

3. **`vat_accounting_basis` bleibt optional.** Die alte App kennt das Feld nicht. Die Migration
   setzt für MWST-pflichtige Organisationen `agreed` (vereinbart, der Normalfall in der Schweiz);
   der Nutzer kann es in den Einstellungen ändern.

4. **Wiederkehrende Ausgaben: `is_paused` kommt dazu, `due_day` und `last_processed_date` nicht.**
   Die Wiederholung läuft am Tag des Ausgabedatums (Monatsende wird abgeschnitten) und ist über die
   bereits erzeugten Kopien idempotent. Pausieren bleibt, weil es die alte App kann (Parität).

5. **Finalisieren = erster Statuswechsel.** Offerte und Rechnung werden mit dem Finalisieren
   `sent`, Lieferschein `delivered`, Gutschrift `issued`. Der E-Mail-Versand ist ein eigener
   Schritt, der ein `email_log` schreibt. `sent_at` ist der Zeitpunkt des Finalisierens.

6. **Zahlungsreferenz aus Jahr und Zähler.** QRR und SCOR verwenden beide `JJJJ` + zehnstelliger
   Zähler des Rechnungs-Nummernkreises, nicht die formatierte Nummer. So bleibt die Referenz
   eindeutig pro Organisation, unabhängig vom Präfix.

7. **Nummernkreise laufen nur vorwärts.** Ein Dokument, dessen Ausstellungsjahr vor dem aktuellen
   Jahr eines jährlichen Kreises liegt, kann nicht finalisiert werden (Invariante 2).

## 2026-11-08, zweiter Teil

8. **QR-Referenz für Mahnungen auf migrierten Rechnungen.** Migrierte Rechnungen tragen
   `qr_reference_type NON` mit dem alten Zufallsstring. Eine QR-IBAN verlangt aber zwingend
   eine QRR. Mahnungen (und ein allfälliges Neu-Rendern) leiten darum eine QRR aus
   Ausstellungsjahr und den Ziffern der Rechnungsnummer ab; bei normaler IBAN wird ohne
   Referenz gedruckt. Die alten PDFs bleiben unverändert (eingefroren).

9. **AGB auch auf finalisierten Rechnungen.** Die alte App druckte die AGB nur in der
   Vorschau, nicht auf der versendeten Rechnung mit QR-Teil. Das war ein Fehler, kein
   Feature; v2 druckt die AGB auf einer eigenen Seite nach dem Zahlteil.

10. **Seitenzahlen "Seite x von y"**, ausser auf der Seite mit dem QR-Zahlteil (SIX-Vorgabe:
    kein weiterer Druck im Zahlteil). Die Kontaktperson erscheint nicht im Adressblock
    (wie bisher); sie steht im Snapshot für E-Mail-Anreden bereit.

11. **PDF beim Finalisieren.** `finalizeDocument` rendert das PDF sofort und hängt es an
    (`pdf_file_id`). Vorgangstitel und verknüpfte Nummern sind damit zum Zeitpunkt des
    Finalisierens eingefroren. Entwürfe bekommen eine Vorschau aus den Live-Daten.

12. **Logo-Formate.** PDFKit kann nur PNG und JPEG einbetten; der Logo-Upload akzeptiert
    deshalb nur diese beiden Formate. Ein unlesbares Logo bricht ein Dokument nie ab.

## 2026-11-08, dritter Teil (nach Review von Adapter, API und Use-Cases)

13. **Stornierte Entwürfe bleiben unfinalisiert.** Das Datenmodell erlaubt `cancelled` aus
    `draft` (Offerte und Rechnung). Ein stornierter Entwurf hat weder Nummer noch
    `finalized_at`; der DB-Check lautet darum: finalisiert ⇒ nicht draft, und
    unfinalisiert ⇒ draft oder cancelled. Migrierte stornierte Rechnungen aus der alten
    App sind finalisiert und tragen ihre Nummer.

14. **Positionen behalten ihre ID.** Beim Bearbeiten eines Entwurfs schickt die UI die
    bestehende Positions-ID mit; der Core übernimmt nur IDs, die zum selben Dokument
    gehören. So bleiben verrechnete Zeiteinträge (`document_line_id`, on delete set null)
    beim Bearbeiten angehängt (Invariante 10). Der Adapter ersetzt Positionen per Upsert
    plus Löschen der weggefallenen, nie per Löschen und Neuanlegen.

15. **Papierkorb ohne endgültiges Löschen.** Der Papierkorb listet Zeilen mit `deleted_at`
    (Kunden, Artikel, Projekte, Aufgaben, Vorgänge, Entwürfe, Ausgaben, Zeiteinträge) und stellt
    sie wieder her; ein Projekt bringt die mit ihm gelöschten Aufgaben und Zeiteinträge zurück, eine
    Aufgabe die mit ihr gelöschten Zeiteinträge.
    Endgültiges Löschen gibt es in v2 nicht: finalisierte Dokumente verweisen auf Artikel
    und Projekte (Invariante 12), und eine gelöschte Zeile kostet nichts. Ein späterer
    Lösch-Lauf (z. B. Datenschutzanfrage) ist nicht gebaut.

16. **Organisation beim ersten Login nachziehen.** Nutzer aus der alten App haben den
    Signup-Trigger nie durchlaufen. Findet der Host beim Anmelden keine Mitgliedschaft, ruft er
    `v2.ensure_own_organisation()` auf (security definer, idempotent, Nutzer-ID aus dem JWT).
    Die Altdaten-Migration muss eine so entstandene, leere Organisation desselben Nutzers
    entfernen oder in die importierte überführen, sonst hätte der Nutzer zwei Organisationen
    und die leere gewänne (erste nach `created_at`).

17. **Design-Grundlage.** Offertio-Blau (#013364) als Primärfarbe in OKLCH, kühle Neutraltöne,
    Radius 14 px für Flächen und Pillenform für Buttons, Inter selbst gehostet
    (`@fontsource-variable/inter`, kein externer Font-Request), Light und Dark als gleichwertige
    Token-Sätze mit Umschalter in der Sidebar (`mode-watcher`). Statusfarben sind semantische
    Tokens (success, warning, info, destructive); Sidebar und mobile Leiste liegen als
    "frosted" Chrome auf dem Canvas, damit Wallpaper und Glas später ein Theme sind.

18. **Drei Darstellungen: Hell, Dunkel, Glas.** "Glas" ist eine
    weichgezeichnete Wallpaper-Ebene (`--wallpaper`, heute ein Verlauf, später ein Bild),
    darauf durchscheinende dunkle Materialien (Tönung 38 %, Blur 20 px, Haarlinie 10 % Weiss,
    Glanzkante oben), Dialoge mit stärkerer Tönung und Blur 40 px, Radius 18 px. Die Wahl liegt im Browser (localStorage) und wird
    vor dem ersten Paint gesetzt; `prefers-reduced-transparency` schaltet auf fast deckend.

19. **Mail-Tageslimit und Datei-Typen.** Pro Organisation gehen höchstens 100 E-Mails in 24
    Stunden (Schutz gegen Missbrauch eines registrierten Kontos als Relay); die Zählung läuft
    über `email_log`. Dateien werden beim Ausliefern nach ihren Bytes typisiert, nie nach dem
    gespeicherten `mime`; Unbekanntes wird als Anhang ohne Typ geliefert. Die Tabelle `files`
    und der Bucket erlauben nur PDF, PNG und JPEG. Mitglieder dürfen andere Nutzer nur als
    offene Einladung (`accepted_at` leer) eintragen; beim Login zählt nur eine angenommene
    Mitgliedschaft.

20. **Entfällt.** Betraf nur den Betrieb einer einzelnen Instanz.

21. **UI-Muster nach dem Seiten-Durchgang.** Native Selects laufen über `NativeSelect`, Kennzahlen über
    `StatCard`, ganze Zeilen über `rowLink`. Statustext in Kleinschrift und auf getönten Flächen nutzt
    eigene Tokens (`--*-ink`), damit er AA erreicht. Filter und Ansicht der Dokumentenliste und der
    Kundenliste stehen in der URL. Tabellen tragen `surface-card`, damit sie in Glas Material sind.

22. **Umsatz: nur vollständig bezahlte Rechnungen abzüglich ihrer Gutschriften**, auf allen Seiten
    gleich (`lib/revenue.ts`), wie die alte App und der Paritätstest («Umsatz pro Jahr und pro Kunde
    identisch»). Eine Rechnung zählt am Datum ihrer letzten Zahlung, eine Gutschrift an ihrem
    Ausstellungsdatum; archivierte Vorgänge zählen mit. Die alte Jahressumme filterte nach dem
    Erstellungsdatum, die Monatskurve nach dem Zahlungsdatum. v2 rechnet einheitlich nach dem
    Zahlungsdatum, damit Summe und Kurve übereinstimmen; Unterschiede zur alten Jahreszahl entstehen
    nur bei Rechnungen, die über den Jahreswechsel bezahlt wurden. Offene Beträge zeigt das Dashboard
    getrennt.

23. **Anmeldung wie in der alten App: Magic Link, Passwort und Google**, dazu ein eigener Screen
    `/auth/registrieren` mit E-Mail und Passwort (mindestens 8 Zeichen) oder Google. Das Datenmodell nennt
    nur Magic-Link- und Google-Identitäten; Passwort-Konten kommen dazu. Ein Link
    bleibt der Weg bei vergessenem Passwort. Eine Registrierung mit bekannter Adresse verrät nicht, dass
    es das Konto gibt.

24. **Lesen schreibt nie.** `GET /expenses`, `/pipelines` und `/documents` lösten früher die zeitgesteuerten
    Schreibvorgänge aus, durch die Hover-Vorladung schon beim Überfahren eines Links. Sie laufen jetzt in
    `POST /maintenance/sweep`, den die Oberfläche nach einer echten Navigation einmal pro Tag und Tab
    aufruft, dazu direkt nach dem Speichern einer wiederkehrenden Vorlage und beim Fortsetzen. `expired`
    setzt weiterhin der Core (Datenmodell). Teilen sich zwei Server eine Datenbank, schaltet `OFFERTIO_SWEEP=off` den Lauf auf
    einem davon ab.

25. **Wiederkehrende Ausgaben füllen nichts vor der letzten Buchung auf.** Fällig ist ein Termin nur, wenn
    er mehr als einen Tag nach der letzten Buchung liegt; pausierte Perioden werden beim Fortsetzen wie in
    der alten App nachgebucht. Die alte App speicherte Kopien über `toISOString()`, sie
    können deshalb einen Tag früher liegen als ihr Termin; ein Vergleich aufs genaue Datum hätte sie alle nochmals
    gebucht. `due_day` und `last_processed_date` braucht es dafür weiterhin nicht (Entscheidung 4).

26. **PDF einfrieren nur beim Finalisieren, Mahnen, Versenden und in der Migration.** Das Herunterladen
    speichert nichts mehr. Fehlt das eingefrorene PDF, wird es aus den Snapshots gerendert und nur
    ausgeliefert. Der Migrationsschritt `render-pdfs` friert alle offenen Dokumente und Mahnungen einmal
    ein, wie es das Datenmodell vorsieht; er läuft nach `load`, weil die Nachmigration `pdf_file_id` zurücksetzt.
    Eine Mahnung zählt Zahlungen bis zu ihrem Datum, damit ihr Betrag nicht vom Zeitpunkt des Renderns abhängt.

27. **Listen laden alle Seiten.** `rows()` im Supabase-Adapter holt seitenweise (1000 Zeilen, `id` als
    eindeutiger Zweitschlüssel), ein Fehler auf einer späteren Seite liefert keine Teilliste.

28. **Standardtexte beim Anlegen.** Einleitung und Bedingungen kommen aus den Textvorlagen in der Sprache
    des Dokuments und werden mit dem Dokument gespeichert wie in der alten App. Abgeleitete Dokumente
    übernehmen die Texte ihrer Quelle, ein ausdrücklich mitgegebener Wert (auch leer) gewinnt.

29. **Abgelaufene Offerten dürfen noch angenommen werden.** Abweichung vom Datenmodell:
    `expired` wird weiterhin automatisch gesetzt, ist aber kein Endzustand mehr, sondern
    erlaubt `accepted`. Sonst nichts. Grund: In der alten App ging eine verspätete Zusage, und beim Cutover
    laufen alle migrierten Offerten mit überschrittener Frist auf einmal um. Eine Absage ändert am
    Handlungsbedarf nichts, darum bleibt sie aus.

30. **Neues Dokument als Assistent in vier Schritten.** Grundlagen, Positionen, Details, Vorschau. Die
    alte Reihenfolge (zuerst Positionen) geht in v2 nicht: Ein Entwurf braucht einen Vorgang und der
    einen Kunden und Titel, und erst der Entwurf speichert laufend. Darum legt der erste Schritt
    Vorgang und Entwurf an; Typ, Kunde und Titel stehen danach fest (es gibt kein Ändern eines Vorgangs),
    und der Schritt zeigt sie beim Zurückgehen nur noch an. Der alte Schritt «Dokumente» (welche
    Pipeline-Stufen) entfällt: Ein Vorgang startet mit einem Dokument, Rechnung und Lieferschein entstehen
    wie bisher aus der finalisierten Offerte. Der aktuelle Schritt steht in der URL (`?schritt=`), Zurück
    im Browser geht also einen Schritt zurück. Finalisiert wird nur auf ausdrücklichen Klick im letzten
    Schritt. Bestehende Entwürfe öffnen weiter im direkten Editor; beide teilen `DraftForm`.

31. **Timer ohne Schemaänderung.** `timers` hat keine Spalte für «verrechenbar» und keinen Verweis auf einen
    Zeiteintrag. Darum: «Verrechenbar» bleibt bis zum Stoppen im Browser (`localStorage`, wie in der alten
    App) und geht mit `POST /timer/stop` an den Core; ein auf einem anderen Gerät gestarteter Timer gilt als
    verrechenbar. «Fortsetzen» startet einen neuen Timer mit Projekt, Aufgabe, Beschreibung und Verrechenbar
    des Eintrags und ergibt beim Stoppen einen eigenen Eintrag von heute. Die alte App zählte die Zeit auf den
    bestehenden Eintrag; das bräuchte eine Spalte auf `timers`, und Von/Bis passten dann nicht mehr zur Dauer.

32. **CSV-Import: Vorschau im Core, Schreiben über die normalen Create-Endpunkte.** `POST /imports/preview`
    liest die Datei gegen dieselben Input-Schemas wie die manuelle Eingabe und schreibt nichts. Die
    Oberfläche schickt danach Zeile für Zeile an die bestehenden Endpunkte, gedrosselt auf 40 sofort und
    dann eine pro 1.1 Sekunden (Limite: 60, plus 1 pro Sekunde), bei 429 mit Wartezeit und neuem Versuch.
    Ein eigener Bulk-Endpunkt lohnt sich nicht: 1000 Zeilen dauern rund 17 Minuten, und üblich sind wenige
    hundert. Abweichungen von der alten App: Einträge, die es schon gibt (gleiche Schlüssel wie
    alt), werden übersprungen statt überschrieben, damit ein wiederholter Import nichts doppelt und
    nichts verändert. Beim Zeit-Import gilt das auch für Einträge, und alle Projekte der Datei werden
    übernommen statt nur das erste. Dateien bis 1 MB statt 5 MB, weil die Vorschau jede Zeile als JSON
    zurückgibt und Vercel Antworten über 4.5 MB ablehnt. Führende `+ - = @` bleiben erhalten (alt
    wurden sie entfernt, auch das `+` von Telefonnummern); gegen Formeln schützt der Export.

33. **Jahresabschluss rechnet Umsatz nach Entscheidung 22, die MWST nach Datenmodell.** PDF auf Abruf
    (`GET /reports/financial-statement/{year}/pdf`), nichts wird gespeichert. Gutschriften mindern auch
    die Aufschlüsselung nach Kunde und Artikel und die eingenommene MWST. `vat_accounting_basis` bestimmt
    für die MWST den Stichtag: vereinnahmt zählt wie der Umsatz (leer heisst ebenfalls vereinnahmt, wie
    die alte App), vereinbart zählt jede finalisierte Rechnung am Rechnungsdatum. Beim Saldosteuersatz
    gilt Umsatz × Satz ohne Vorsteuer. Mit **zwei** Saldosteuersätzen sagt das Datenmodell nicht, welcher
    Umsatz unter welchen Satz fällt; das PDF nennt dann Umsatz und Sätze und rechnet keine Schuld aus,
    bis das geklärt ist. Ohne MWST-Pflicht entfällt die MWST-Seite (alt erschien sie mit Nullen und einem
    Guthaben aus der Vorsteuer). `lib/revenue.ts` und `reports/revenue.ts` im Core müssen gleich bleiben.

34. **Feedback per Mail, ohne Tabelle.** Das Formular in der Navigation schickt Nachricht, Screenshots, Name,
    E-Mail, Firma, Zeit und Seite über den bestehenden Mailer an die Adresse aus `FEEDBACK_TO`. Ohne Resend oder
    ohne diese Adresse meldet das Formular, dass es noch nicht aktiv ist. Screenshots werden im Browser
    verkleinert, damit die Anfrage unter dem Body-Limit von Vercel bleibt. Geht über die Parität hinaus.

35. **Vorgang ändern und löschen.** Der Titel lässt sich jederzeit ändern, finalisierte PDF behalten ihren
    eingefrorenen Titel. Der Kunde lässt sich ändern, solange kein Dokument finalisiert ist und keine Position Zeit
    aus einem Projekt eines anderen Kunden enthält. Löschen legt Vorgang und Entwürfe mit demselben Zeitstempel in
    den Papierkorb. Ein Vorgang mit finalisierten Dokumenten lässt sich nicht löschen. Ersetzt in Entscheidung 30
    den Satz, dass Kunde und Titel feststehen; der Typ steht weiterhin fest.

36. **Formatierter Text.** Einleitung, Bemerkungen, Bedingungen und die Standardtexte nutzen Tiptap mit fett, kursiv
    und Listen. Text ohne Formatierung bleibt Klartext, nur Formatiertes wird als Tiptap-JSON gespeichert (bis
    50 000 Zeichen). Das PDF zeichnet Formatierung innerhalb eines Absatzes.

37. **Dokument mit gleichen Positionen.** Eine Rechnung kann auch aus einer Offerte im Entwurf entstehen, eine Offerte
    aus einer Rechnung. `source_document_id` wird nur bei einer finalisierten Offerte gesetzt.

38. **Analysen als Core-Report.** `GET /reports/analytics` rechnet alles im Core; Umsatz nach Entscheidung 22. Die
    Kennzahlen folgen dem Zeitraum, die Filter Kunde, Kategorie und Projekt gelten je für ihren Abschnitt. Reihenfolge
    und Klappzustand der Abschnitte liegen im Browser. Keine Heatmap und vorerst kein Sankey.

39. **Jahresstatistik der Zeiterfassung.** `GET /time-statistics/{year}` liefert Minuten, Wert und Anzahl je Projekt
    und Monat. Der Aufgaben-Import auf der Projektseite nutzt die Vorschau aus Entscheidung 32 mit `projectId`.

40. **Ausgaben-Übersicht.** `GET /expenses/overview` liefert die Monatssummen eines Jahres und je Vorlage die nächste
    Fälligkeit und den Monatswert, nur lesend. «Pro Monat» und «aktiv» zählen nur laufende Vorlagen.

41. **Export in Teilen.** `GET /exports/sections/{master,time,expenses}` und `GET /exports/documents` lesen nur, der
    Browser fügt die Teile zusammen, weil Vercel Antworten über 4.5 MB ablehnt. Der Zeit-Import liest auch das alte
    JSON-Format `groups/tasks/nodes`.

42. **Konto löschen vertagt.** Braucht den Service-Role-Key oder eine Security-Definer-Funktion samt Migration, weil
    Dokumente, Zahlungen, Mahnungen, Zeiteinträge und E-Mail-Log per `restrict` auf `members` zeigen und finalisierte
    Dokumente nicht gelöscht werden dürfen. Offen: Aufbewahrung finalisierter Dokumente.

43. **Setup-Wizard.** Neue Konten sehen `/einrichten` einmal automatisch nach dem ersten Login, überspringbar und
    jederzeit aus den Einstellungen wieder offen; migrierte Konten nie (Backfill der Spalte `organisations.onboarding_completed_at`
    in der Migration). `(app)/+layout.server.ts` entscheidet mit einem Cookie pro
    Benutzer und einem Cache im Server, kostet also nach dem ersten Mal keine Anfrage mehr und läuft nie beim Überfahren
    eines Links; `GET /organisation/setup` schreibt nie. Nur `POST /organisation/setup/complete` setzt die Spalte. Ein
    Cookie (gesetzt erst, wenn die Seite wirklich sichtbar ist) verhindert das wiederholte Abfangen im selben Browser, auf
    einem zweiten Gerät erscheint der Wizard noch einmal. Der Baustein `setupProgress` im Core ist die einzige Quelle
    dafür, was fehlt: Wizard, Dashboard-Checkliste und der Hinweis beim Finalisieren verwenden ihn, nur Pflichtangaben
    sind Checklistenpunkte. Die Vorschau ist das echte PDF aus dem Core über `GET /organisation/sample-pdf`, gegen das
    PDF-Limit gezählt, ohne etwas zu speichern, mit Wasserzeichen. Fehlende Angaben erscheinen als Lücke im Dokument.
    Das letzte Stück ist ein echter erster Kunde und der bestehende Assistent, kein Beispielkunde.

44. **Entwürfe mit verrechneten Stunden lassen sich nicht löschen.** Gilt für einen einzelnen Entwurf und für einen
    Vorgang mit solchen Entwürfen. Grund: Der Papierkorb stellt die Positionen wieder her, nicht aber die
    Verknüpfung zu den Zeiteinträgen; die Stunden würden doppelt verrechenbar. Wer löschen will, entfernt zuerst
    die Zeitpositionen im Editor, das gibt die Einträge frei.

45. **Auth-E-Mails im Offertio-Design.** Die sechs Supabase-Vorlagen (Anmeldelink, Bestätigung, Wieder anmelden,
    neue Adresse, Einladung, Code) entstehen aus `supabase/templates/build.mjs`: ein Titel, ein Satz, ein Knopf,
    dazu der Link als Text und ein Hinweis, was zu tun ist, wenn man nichts angefordert hat. Per Du, wie die App.
    Eingespielt wird mit `supabase/templates/apply.mjs`, das nur diese zwölf Felder schreibt und vorher sichert;
    `supabase config push` bleibt verboten. Das Logo kommt als PNG von der Instanz selbst (`/favicon-192.png`).

46. **Glas: eigene Farben für Bubbles, keine eigenen Scrollbalken.** Der Seitenhintergrund ist in Glas durchsichtig,
    darf also nie Text- oder Füllfarbe sein. Diagramm-Tipps, Tooltips und ähnliche Bubbles nutzen das Paar
    `inverse` / `inverse-foreground`. Scrollbalken bekommen in Glas nur Farben (`scrollbar-color`); eigene
    `::-webkit-scrollbar`-Regeln machten sie dauerhaft sichtbar und verschoben die Seite beim Wechsel der
    Darstellung. Hover-Flächen auf Basis von `muted` sind in Glas verstärkt.

47. **Entfällt.** Die Kontaktadresse ist eine Einstellung pro Instanz (Entscheidung 50).

48. **Die App enthält keine Rechtstexte, sie verlinkt nur.** Nutzungsbedingungen, Datenschutzerklärung und Impressum gehören dem
    Betreiber der jeweiligen Instanz; die Adressen sind Einstellungen (Entscheidung 50). So gibt es keine zweite Fassung, die
    veralten kann. Sind sie gesetzt, gelten die Bedingungen mit einem Satz neben dem Knopf bei Registrierung und Anmeldung, ohne
    Häkchen und ohne gespeicherten Zeitpunkt (das bräuchte eine Spalte, die das Datenmodell nicht hat). Die Statistik erhält
    Seitenadressen ohne Query und Fragment (`withoutQuery` in `apps/web/src/lib/usage-stats.ts`), weil Filter wie `/kunden?tag=…` Text
    des Nutzers tragen.

49. **Offertio ist Open Source unter AGPL-3.0**, seit dem 16. Dezember 2026. Ersetzt im Datenmodell «Kein Open Source, kein
    Self-Hosting» und das geplante Abo. AGPL statt MIT: Nutzung und Selbsthosten sind frei, auch geschäftlich, aber wer Offertio
    verändert und als Dienst anbietet, legt seine Änderungen offen. Die Historie vor der Veröffentlichung ist nicht Teil des Repos.

50. **Eine Codebasis, Unterschiede nur in Umgebungsvariablen.** `apps/web/src/lib/server/instance.ts` liest und prüft sie beim
    Start; ein Tippfehler verhindert den Start statt still etwas anderes zu tun. Die Standards passen für fremde Instanzen: keine
    Rechtstexte, keine Statistik, kein Google, täglicher Lauf an. Keine Adresse einer bestimmten Instanz steht im Code. Bei geschlossener Registrierung antwortet der Anmeldelink für bekannte und unbekannte Adressen gleich
    (Entscheidung 23). Einladungsmails führen über `/auth/confirm` mit einmaligem Token, weil der PKCE-Weg nur im
    Browser funktioniert, der den Link selbst angefordert hat.

51. **Regeln aus der Sicherheitsprüfung stehen in der Datenbank** (`20261216090000_v2_security.sql`). Wer angemeldet ist, kann die
    Daten-API auch ohne App ansprechen. Darum dort: Einladungen gelten erst nach Annahme durch die eingeladene Person,
    Einstellungen ändern nur Inhaber und Admins, das Mail-Protokoll ist nicht veränderbar (es zählt das Tageslimit),
    finalisierte Dokumente und eingefrorene PDF lassen sich nicht löschen, Nummernkreise gehen nie ein Jahr zurück, und jeder
    Verweis bleibt in seiner Organisation (Fremdschlüssel auf `organisation_id` und `id`). Offen bleibt: Wer Mitglied
    ist, kann beim Finalisieren über die Daten-API eine eigene Nummer setzen. Das betrifft nur die eigene Buchhaltung.

52. **Versand über SMTP** (`packages/adapter-smtp`, nodemailer), damit jedes bestehende Postfach genügt. Nur verschlüsselt, ausser
    `SMTP_PLAINTEXT=on` für einen Mailfänger im lokalen Netz. Resend bleibt und hat Vorrang, wenn sein Schlüssel gesetzt ist.

53. **Docker: Supabase ohne die Teile, die Offertio nicht braucht.** Postgres, Auth, PostgREST und Storage in den Versionen von
    Supabase, davor ein Proxy. Von aussen erreichbar sind nur die App und `/auth/v1` ohne die Verwaltungsaufrufe; Daten-API und
    Dateiablage bleiben im internen Netz. Die Registrierung ist geschlossen, Konten legt `./admin.sh` an. `setup.sh` erzeugt
    alle Schlüssel, Beispielschlüssel gibt es keine. Das Image wird aus dem Checkout gebaut, damit App und Migrationen
    zusammenpassen. Das Backup ist eine Kopie der Datenträger bei angehaltener Installation, weil nur so Datenbank und Dateien
    vom selben Moment stammen.
