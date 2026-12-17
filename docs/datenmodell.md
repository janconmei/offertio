# Offertio Core – Datenmodell

Stand: 21. Oktober 2026. Abweichungen, die beim Bauen entschieden wurden: [decisions.md](decisions.md).

## Ziel und Leitplanken

Offertio v2 ist der Neubau einer bestehenden, nicht öffentlichen App: gleicher Funktionsumfang auf einem sauberen Core.

- **Scope:** Feature-Parität mit dem Stand Oktober 2026. Einzige Ausnahme sind drei Strukturänderungen, die sich später nicht mehr billig nachrüsten lassen: Organisation statt User als Mandant, Zahlungen als eigene Entität, Gutschrift als Dokumenttyp.
- **Mandant:** Organisation mit Members. Beim Signup entsteht automatisch eine Organisation mit dem User als Owner. Einladungen und Rollen-UI kommen später, das Modell ist ab Tag 1 da.
- **Vertrieb:** Open Source unter AGPL-3.0, selbst hostbar, kein Abo (Entscheidung 49). Supabase bleibt, aber nur im Adapter.
- **MWST:** Die Organisation trägt `vat_method` (effektiv oder Saldosteuersatz) und `vat_accounting_basis` (vereinbart oder vereinnahmt). Dokumente und Rechnungen bleiben davon unberührt; Jahresabschluss und Treuhänder-Export rechnen danach.
- **Migration:** Alle bestehenden Nutzer und Daten werden vollständig übernommen. Dokumentnummern bleiben identisch, versendete Dokumente werden nicht neu nummeriert.
- **Design:** Eigene Komponenten auf shadcn-svelte und Tailwind v4. Light-first, Dark als gleichwertiger Modus. Ruhige, grosszügige Optik mit eigenen Werten (Flächen, Radien, Dichte, Typo, Bewegung). Flächen, Ränder und Hintergrund sind von Tag 1 Tokens, damit Wallpaper und Glas ein Theme sind, kein Umbau.
- **Geld:** Beträge liegen als Integer in Rappen, nie als Float oder JSONB-Money.

* **Clients:** Das Web-UI ist ein Client der API wie iOS, Android, Windows und MCP. Fachlogik liegt nur im Core, und der Core läuft nur auf dem Server. Offline ist nicht Teil von v1.

- **Offline-Vorbereitung:** Kein Offline in v1, aber vier billige Vorentscheide, damit eine spätere Stufe "offline erfassen, online finalisieren" günstig bleibt: IDs clientseitig erzeugbar (UUID v7), `updated_at` und `deleted_at` auf allen Tabellen, idempotente Schreib-Endpunkte mit Client-ID, Zeiteinträge, Spesen und Zahlungen als Append-only.

## Architektur

Fünf Pakete in einem Monorepo: `core`, `api`, `app`, `adapter-supabase`, `adapter-resend` (Stripe folgt). Nur `core` enthält Fachlogik, `core` importiert nichts aus den anderen, und kein Client erreicht `core` direkt.

> Kurzfassung: Clients (Web-App, iOS/iPadOS, Android, Windows/macOS, MCP-Server) sprechen nur HTTP mit `api`; `api` ruft Use-Cases in `core`; `core` definiert Ports, die `adapter-supabase`, `adapter-resend` und `adapter-stripe` implementieren. `core` importiert nichts.

Was den Core an jede Plattform anschliessbar macht, ist nicht das Package, sondern die API-Grenze. Ein TypeScript-Package kann nur ein TypeScript-Client importieren; eine Swift-, Kotlin- oder C#-App nicht. Darum ist `api` der einzige Eingang: versioniert (`/api/v1`), mit einer OpenAPI-Spezifikation, die aus den Zod-Schemas des Core generiert wird. Daraus entstehen typisierte Clients für TypeScript, Swift und Kotlin, ohne dass eine Regel je dupliziert wird. Das Web-UI ist ein Client wie jeder andere und darf keine Fachregel kennen, die nicht im Core steht.

Der Core läuft nur auf dem Server, weil PDF, QR, E-Mail und Nummernvergabe dorthin gehören. Nicht hinein gehören Event-Sourcing, CQRS oder ein Plugin-System. Offline ist nicht Teil davon: Nummernkreise und Unveränderbarkeit setzen eine Server-Wahrheit voraus; Offline wäre ein eigenes Projekt mit Sync und Konfliktregeln.

Der günstigste Weg zu iOS, iPadOS, Android und Windows ist, das Svelte-UI in Capacitor (Mobile) und Tauri (Desktop) zu verpacken: ein UI-Code, fünf Plattformen. Native Apps in Swift oder Kotlin bleiben später möglich, weil die API sie nicht von der Web-App unterscheidet.

## Entitäten-Übersicht

23 Tabellen statt heute 9 (die Karte zeigt die 20 fachlichen; Organisation, Member und Timer fehlen); die neuen sind entweder aus JSONB herausgelöst (Positionen, Zahlungen, Mahnungen) oder tragen, was heute nirgends liegt (Dateien, E-Mail-Log, API-Keys, Abo).

> Gruppen: Stammdaten (Kunde, Kontaktperson, Artikel); Dokumente (Vorgang, Dokument, Position, Zahlung, Mahnung); Zeit und Ausgaben (Projekt, Task, Zeiteintrag, Ausgabe); Querschnitt (Datei, E-Mail-Log, Aktivität, Follow-up, Textbaustein, API-Key, Abo, Nummernkreis). Dazu Organisation, Member, Timer.

Pfeile zeigen Besitz oder Herkunft: Kunde → Vorgang → Dokument; Artikel und Zeiteinträge werden in Positionen kopiert, nie live verlinkt. Dokument ist hervorgehoben, weil es die einzige Entität ist, die nach dem Finalisieren eingefroren wird. Querschnitt-Tabellen hängen lose an Kunde oder Dokument. Konventionen für alle Tabellen: `id` uuid, `organisation_id`, `created_at`, `updated_at`; Geld als Integer in Rappen, Kalenderdaten als `date`, Zeitstempel als `timestamptz`; diese Spalten sind in den Feldtabellen unten nicht wiederholt.

## Organisation, Members, Nummernkreise

Die Organisation ist der Mandant und Absender; jede fachliche Tabelle trägt `organisation_id`, ein User ist nur noch Member. Heute liegen diese Daten verteilt in `user_profiles` und `app_settings`, beide am User.

**organisations**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| name | Pflicht | text | Firmen- oder Künstlername, erscheint auf allen Dokumenten |
| address | Pflicht | street, postal\_code, city, country (CH) | Absender auf Dokument und QR-Rechnung; eigene Spalten statt JSONB |
| email | Pflicht | text | Reply-To beim Versand |
| phone | Optional | text |  |
| website | Optional | text |  |
| iban | Optional | text | Nötig zum Finalisieren einer Rechnung, nicht beim Signup |
| iban\_kind | System | iban, qr\_iban | Vom Core aus der IBAN abgeleitet (QR-IID 30000 bis 31999); bestimmt den Referenztyp der QR-Rechnung |
| logo\_file\_id | Optional | files.id |  |
| vat\_liable | Pflicht | bool, default false | Heute `app_settings.vat_liable` |
| vat\_number | Optional | CHE-123.456.789 MWST | Nötig wenn vat\_liable |
| vat\_method | Optional | effective, net\_tax\_rate | Nötig wenn vat\_liable; Saldosteuersatz ändert nie das Dokument, nur Jahresabschluss und Export |
| net\_tax\_rates | Optional | bis zu 2 Sätze in Prozent | Nur bei net\_tax\_rate; die ESTV erlaubt maximal zwei |
| vat\_accounting\_basis | Optional | agreed, received | Vereinbart oder vereinnahmt; entscheidet, ob Rechnungs- oder Zahlungsdatum in die Abrechnung zählt |
| default\_vat\_rate | Pflicht | 8.1 |  |
| default\_payment\_terms\_days | Pflicht | int, default 30 | Heute Enum 10/14/30/45/60; neu freie Tageszahl |
| round\_total\_to\_5 | Pflicht | bool, default true | Endbetrag auf 0.05 runden, Differenz als Rundungszeile |
| language | Pflicht | de | fr, it, en später; Spalte bleibt |
| currency | Pflicht | CHF | Einziger Wert in v1 |
| pdf\_sender\_name\_format | Pflicht | company, company\_and\_name, name | Wie heute |
| pdf\_qr\_creditor\_format | Pflicht | company, company\_and\_name, name | Wie heute |
| onboarding\_completed\_at | System | timestamptz | Gesetzt, sobald der Setup-Wizard abgeschlossen oder übersprungen ist; bleibt gesetzt (Entscheidung 43) |

**members**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| organisation\_id | Pflicht | organisations.id |  |
| user\_id | Pflicht | auth.users.id |  |
| role | Pflicht | owner, admin, member | v1: jeder ist owner; Rechte prüft der Core, nicht das UI |
| first\_name | Optional | text | Für pdf\_sender\_name\_format name und Zeiterfassung |
| last\_name | Optional | text |  |
| invited\_at, accepted\_at | System | timestamptz | Einladungen später; Spalten jetzt |

Ein separates Profil braucht es nicht: Auth-Daten liegen in `auth.users`, alles Fachliche am Member oder an der Organisation.

**number\_sequences**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| organisation\_id | Pflicht | organisations.id |  |
| document\_type | Pflicht | offer, invoice, delivery\_note, credit\_note | Ein Kreis pro Typ |
| prefix | Pflicht | text | OFF-, INV-, DN-, CN-; wie heute |
| pattern | Pflicht | {prefix}{year}-{n:3} | Jahr im Muster optional |
| year | Optional | int | Gesetzt: Zähler startet pro Jahr neu; leer: fortlaufend |
| next\_value | System | int | Vergabe nur über DB-Funktion mit Row-Lock, nur beim Finalisieren |

Die heutigen `offer_number_counter` und Co. in `app_settings` vergeben Nummern bereits beim Entwurf und ohne Lock; beides erzeugt Lücken und Dubletten, sobald zwei Tabs offen sind.

## Kunden

Ein Kunde braucht nur Typ, Name und Ort; alles andere ist optional und wird erst beim Versand oder auf der QR-Rechnung verlangt. KPIs wie letzter Kontakt, Umsatz und offener Betrag werden berechnet, nie gespeichert.

**clients**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| type | Pflicht | individual, company | Wie heute |
| name | Pflicht | text | Anzeigename; bei company = Firma, bei individual = Vor- und Nachname |
| company\_name | Optional | text |  |
| first\_name, last\_name | Optional | text | Bei individual vom Core aus name abgeleitet, falls leer |
| street | Optional | text | Fehlt bei manchen Privatkunden; QR-Rechnung kommt ohne aus |
| postal\_code | Pflicht | text |  |
| city | Pflicht | text |  |
| country | Pflicht | ISO-2, default CH |  |
| email | Optional | text | Nötig zum Versand per E-Mail |
| phone | Optional | text |  |
| website | Optional | text |  |
| vat\_number | Optional | text |  |
| notes | Optional | text |  |
| tags | Optional | text\[\] | Wie heute; Autocomplete aus bestehenden Tags der Organisation |
| language | Optional | de, fr, it, en | Dokumentsprache für diesen Kunden; leer = Organisation. Vorbereitung für FR |
| default\_hourly\_rate | Optional | int Rappen | Vorbelegung für Projekte und Positionen |
| default\_payment\_terms\_days | Optional | int | Vorbelegung für Rechnungen |
| default\_discount\_pct | Optional | numeric | Vorbelegung für Dokumente |
| default\_discount\_name | Optional | text |  |

**contact\_persons**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| client\_id | Pflicht | clients.id |  |
| first\_name | Pflicht | text |  |
| last\_name | Pflicht | text |  |
| role | Optional | text | Funktion in der Firma |
| email | Optional | text | Beim Versand als Empfänger wählbar |
| phone | Optional | text |  |
| is\_primary | Pflicht | bool, default false | Genau einer pro Kunde darf true sein; erzwingt der Core |

Heute liegen Adresse und Kontakt als JSONB auf `clients`; neu sind es Spalten, damit Suche, Filter und der Treuhänder-Export ohne JSON-Pfade auskommen.

## Dokumente

Ein Vorgang bündelt beliebig viele Dokumente; jedes Dokument ist ein eigener Datensatz mit eigenem Typ, eigenen Positionen und eigener Nummer, und ab dem Finalisieren unveränderlich. Das ist die grösste Änderung gegenüber heute, wo eine `documents`-Zeile drei Stages als JSONB trägt.

Für den Nutzer ändert sich nichts: Die Pipeline Offerte → Rechnung → Lieferschein bleibt die Ansicht eines Vorgangs. Möglich wird damit, was das JSONB-Modell blockiert: zwei Rechnungen aus einer Offerte (Akonto, Teilrechnung), Gutschriften, Positionen die zwischen Offerte und Rechnung abweichen, und eine DB-seitig erzwingbare Unveränderbarkeit.

**pipelines (Vorgang)**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| client\_id | Pflicht | clients.id |  |
| title | Pflicht | text | Heute `documents.title` |
| project\_id | Optional | projects.id | Verknüpfung zur Zeiterfassung |
| status | System | draft, in\_progress, completed, needs\_attention | Abgeleitet aus den Dokumenten, wie heute `getOverallProgress` |
| archived\_at | Optional | timestamptz | Ersetzt den Papierkorb für Vorgänge mit finalisierten Dokumenten |

**documents**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| pipeline\_id | Pflicht | pipelines.id |  |
| type | Pflicht | offer, invoice, delivery\_note, credit\_note |  |
| status | Pflicht | je Typ, siehe unten |  |
| number | System | text | Leer im Entwurf, vergeben beim Finalisieren aus number\_sequences |
| issue\_date | Pflicht | date | Default heute |
| language | Pflicht | de, fr, it, en | Kunde, sonst Organisation |
| currency | Pflicht | CHF |  |
| intro | Optional | text | Vorbelegt aus Textbaustein |
| notes | Optional | text |  |
| terms | Optional | text | Vorbelegt aus Textbaustein |
| discount\_pct | Optional | numeric | Dokumentrabatt, wie heute |
| discount\_name | Optional | text |  |
| vat\_enabled | System | bool | Snapshot von organisations.vat\_liable beim Erstellen |
| subtotal, discount\_amount, vat\_total, rounding\_amount, total | System | int Rappen | Vom Core berechnet und gespeichert; Invariante: gespeichert = neu berechnet |
| vat\_breakdown | System | JSON pro Satz: rate, base, amount |  |
| valid\_until | Pflicht | date | Nur offer |
| due\_date | Pflicht | date | Nur invoice; issue\_date + payment\_terms\_days |
| payment\_terms\_days | Pflicht | int | Nur invoice; Kunde, sonst Organisation |
| qr\_reference\_type | System | QRR, SCOR, NON | Nur invoice; aus organisations.iban\_kind |
| qr\_reference | System | text | QRR: 27 Ziffern mit Prüfziffer; SCOR: RF-Referenz; NON: leer |
| source\_document\_id | Optional | documents.id | Offerte, aus der Rechnung oder Lieferschein entstand |
| delivery\_date | Pflicht | date | Nur delivery\_note |
| delivery\_address | Optional | JSON Snapshot | Nur delivery\_note; leer = Kundenadresse |
| corrects\_document\_id | Pflicht | documents.id | Nur credit\_note; die korrigierte Rechnung |
| sender\_snapshot | System | JSON | Name, Adresse, IBAN, MWST-Nr. der Organisation beim Finalisieren |
| client\_snapshot | System | JSON | Name, Adresse des Kunden beim Finalisieren |
| finalized\_at, sent\_at, accepted\_at, rejected\_at, delivered\_at | System | timestamptz | Zeitstempel der Statuswechsel |
| pdf\_file\_id | System | files.id | Beim Finalisieren einmal gerendert, danach eingefroren |
| created\_by | System | members.id |  |

**document\_lines**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| document\_id | Pflicht | documents.id |  |
| position | Pflicht | int |  |
| name | Pflicht | text |  |
| description | Optional | text |  |
| quantity | Pflicht | numeric(10,2) |  |
| unit | Pflicht | piece, hour, day, flat, km, m2, m3, kg | Wie heute |
| unit\_price | Pflicht | int Rappen | Leer nur auf delivery\_note |
| discount\_pct | Optional | numeric | Zeilenrabatt |
| vat\_rate | Pflicht | 8.1, 3.8, 2.6, 0 | 0 wenn vat\_enabled false |
| line\_total | System | int Rappen |  |
| catalog\_item\_id | Optional | catalog\_items.id | Nur Herkunft; Preis und Name sind kopiert, nie live |
| project\_id | Optional | projects.id | Herkunft Zeiterfassung; die Zeiteinträge zeigen auf diese Zeile |

**payments**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| document\_id | Pflicht | documents.id | Nur invoice |
| amount | Pflicht | int Rappen | Teil- und Überzahlung erlaubt |
| paid\_on | Pflicht | date |  |
| method | Optional | bank, cash, twint, other |  |
| reference | Optional | text | Bank-Referenz, später camt.054 |
| note | Optional | text |  |
| receipt\_file\_id | System | files.id | Die Quittung ist das PDF einer Zahlung, keine eigene Entität |

**reminders**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| document\_id | Pflicht | documents.id | Nur invoice |
| level | Pflicht | 1, 2, 3 | Zahlungserinnerung, 1. Mahnung, 2. Mahnung; Reihenfolge erzwingt der Core |
| issued\_on | Pflicht | date |  |
| due\_on | Pflicht | date |  |
| fee | Optional | int Rappen | Mahngebühr |
| text | System | text | Snapshot aus dem Textbaustein |
| pdf\_file\_id | System | files.id |  |
| sent\_at | System | timestamptz |  |

**Status je Typ**

1. Offerte: draft → sent → accepted, rejected oder expired. expired setzt der Core, sobald valid\_until überschritten ist. cancelled nur aus draft oder sent.
2. Rechnung: draft → sent → partially\_paid → paid. overdue wird nie gespeichert, sondern berechnet (sent oder partially\_paid und due\_date vor heute). cancelled nur aus draft; nach sent gibt es nur noch die Gutschrift.
3. Lieferschein: draft → delivered.
4. Gutschrift: draft → issued.

## Zeit

Projekte, Tasks und Zeiteinträge bleiben wie heute; neu sind der Member am Eintrag und der Timer als Datensatz statt als Browser-State.

**projects**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| client\_id | Optional | clients.id |  |
| name | Pflicht | text |  |
| description | Optional | text |  |
| hourly\_rate | Pflicht | int Rappen | Vorbelegt aus Kunde, sonst Organisation |
| budget\_hours | Optional | numeric |  |
| is\_active | Pflicht | bool |  |
| color | Optional | text |  |

**tasks**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| project\_id | Pflicht | projects.id |  |
| name | Pflicht | text |  |
| description | Optional | text |  |
| is\_completed | Pflicht | bool |  |

**time\_entries**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| project\_id | Pflicht | projects.id |  |
| task\_id | Optional | tasks.id |  |
| member\_id | Pflicht | members.id | Wer gearbeitet hat; Migration setzt den Owner |
| date | Pflicht | date |  |
| start\_time, end\_time | Optional | time |  |
| duration\_minutes | Pflicht | int |  |
| description | Optional | text |  |
| is\_billable | Pflicht | bool, default true |  |
| document\_line\_id | System | document\_lines.id | Gesetzt beim Verrechnen; ersetzt heutiges `invoice_id` und `source.timeEntryIds` |

**timers**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| member\_id | Pflicht | members.id | Unique: ein laufender Timer pro Member |
| project\_id | Pflicht | projects.id |  |
| task\_id | Optional | tasks.id |  |
| description | Optional | text |  |
| started\_at | Pflicht | timestamptz | Stop erzeugt den Zeiteintrag und löscht die Zeile |

Der Timer als Zeile läuft auf Handy, Desktop und über MCP gleich; heute geht er beim Tab-Wechsel verloren.

## Ausgaben und Artikel

Beide Tabellen bleiben strukturell wie heute; nur Geld wird zu Rappen, der Beleg zur Datei und die Ausgabe bekommt optional ein Projekt.

**expenses**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| category | Pflicht | office, travel, equipment, software, marketing, insurance, tax, other | Wie heute |
| vendor | Pflicht | text |  |
| description | Pflicht | text |  |
| amount | Pflicht | int Rappen, brutto |  |
| vat\_amount | Optional | int Rappen | Für Vorsteuer bei effektiver Methode; bei Saldosteuersatz ignoriert |
| date | Pflicht | date |  |
| receipt\_file\_id | Optional | files.id | Ersetzt `receipt_url` |
| project\_id | Optional | projects.id | Zuordnung für die Projektauswertung; keine Weiterverrechnung in v1 |
| is\_recurring | Pflicht | bool |  |
| recurrence\_interval | Optional | weekly, monthly, quarterly, yearly | Nötig wenn is\_recurring |
| recurrence\_end\_date | Optional | date |  |
| parent\_expense\_id | System | expenses.id | Gesetzt auf erzeugten Wiederholungen |

**catalog\_items**

| Feld | Pflicht | Typ | Bemerkung |
| --- | --- | --- | --- |
| name | Pflicht | text |  |
| description | Optional | text |  |
| type | Pflicht | product, service |  |
| unit | Pflicht | piece, hour, day, flat, km, m2, m3, kg |  |
| unit\_price | Pflicht | int Rappen |  |
| vat\_rate | Pflicht | 8.1, 3.8, 2.6, 0 |  |
| sku | Optional | text |  |
| is\_active | Pflicht | bool | Artikel mit Positionen in finalisierten Dokumenten werden nie gelöscht, nur deaktiviert |

## Querschnitt

Acht kleine Tabellen tragen, was heute in Spalten, JSONB oder gar nicht gespeichert ist. Der Papierkorb bleibt ein `deleted_at`, kein eigener Datenträger.

| Tabelle | Pflichtfelder | Optionale Felder | Regel |
| --- | --- | --- | --- |
| files | kind (logo, receipt, document\_pdf, reminder\_pdf, receipt\_pdf), storage\_path, mime, size\_bytes | sha256 | Finalisierte PDFs werden gespeichert und nie neu gerendert: der Kunde hat genau diese Datei bekommen |
| email\_log | kind (document, reminder, receipt), to, subject, sent\_at, sent\_by | document\_id, reminder\_id, provider\_message\_id, status (sent, delivered, bounced) | Eine Zeile pro Versand; Status kommt per Resend-Webhook |
| activities | client\_id, type (system, note, call, meeting), content, occurred\_at | document\_id, created\_by | System-Events schreibt der Core im Use-Case, nie das UI |
| follow\_ups | client\_id, due\_on, description, status (pending, done, skipped) | document\_id | overdue wird berechnet, nicht gespeichert |
| text\_templates | kind (intro, terms, reminder\_1, reminder\_2, reminder\_3, email\_document, email\_reminder, email\_receipt), language, body | name | Ersetzt default\_terms und default\_introduction in app\_settings; Platzhalter {{client.name}}, {{document.number}}, {{document.total}}, {{document.due\_date}} |
| api\_keys | member\_id, name, key\_hash, prefix | scopes, last\_used\_at, revoked\_at | Klartext nur einmal beim Erzeugen sichtbar; Grundlage für den MCP-Server |
| subscriptions | tier (free, pro), status | stripe\_customer\_id, stripe\_subscription\_id, current\_period\_end | Limits (Dokumente pro Monat, Versand, Export) prüft der Core gegen diese Zeile |
| Papierkorb | deleted\_at auf clients, catalog\_items, projects, tasks, time\_entries, expenses, pipelines, documents |  | Kaskade wie heute (Projekt → Tasks → Zeiteinträge); Dokumente nur als Entwurf, finalisierte Vorgänge werden archiviert |

## Invarianten

Diese zwölf Regeln setzt der Core in den Use-Cases durch, die ersten drei zusätzlich per DB-Trigger. Das UI kennt keine Statuswerte, nur Aktionen (senden, annehmen, Zahlung erfassen).

1. **Unveränderbarkeit:** Ab `finalized_at` sind number, lines, totals, snapshots und pdf\_file\_id eingefroren. Änderbar bleiben status, sent\_at, Zahlungen und Mahnungen.
2. **Nummern:** Vergabe nur beim Finalisieren, atomar aus number\_sequences (SELECT FOR UPDATE), nie wiederverwendet. Entwürfe haben keine Nummer, also keine Lücken.
3. **Mandant:** Jede Zeile trägt organisation\_id; RLS prüft is\_member(organisation\_id). Kein Query ohne diesen Filter.
4. **Geld:** Integer in Rappen. Zeilen auf Rappen, Endbetrag bei round\_total\_to\_5 auf 0.05 mit ausgewiesener Rundungsdifferenz. Gespeicherte Totals müssen der Neuberechnung aus den Zeilen entsprechen.
5. **MWST:** Zeilensatz nur 8.1, 3.8, 2.6 oder 0. Dokumentrabatt wird proportional auf alle Sätze verteilt, Breakdown pro Satz. vat\_enabled ist Snapshot beim Erstellen, nicht beim Rendern.
6. **Saldosteuersatz:** Ändert nie den Dokumentinhalt. Jahresabschluss und Treuhänder-Export rechnen Umsatz × Saldosteuersatz statt Breakdown, und vat\_accounting\_basis entscheidet, ob Rechnungs- oder Zahlungsdatum zählt. Vorsteuer aus Ausgaben entfällt bei dieser Methode.
7. **QR-Rechnung:** QR-IBAN verlangt Referenztyp QRR mit 27 Ziffern inklusive Prüfziffer (Modulo 10 rekursiv). Normale IBAN verlangt SCOR (RF-Referenz) oder NON. Heute setzt `documents/new` einen zufälligen 27-Zeichen-String als qrReference; das ist in keinem der drei Fälle gültig und muss der Core übernehmen.
8. **Rechnungsstatus ist abgeleitet:** paid wenn Σ Zahlungen ≥ total, partially\_paid wenn 0 < Σ < total, overdue wenn offen und due\_date vor heute. overdue wird nie gespeichert.
9. **Korrektur nur via Gutschrift:** Eine gesendete Rechnung wird nie editiert oder storniert. credit\_note referenziert sie über corrects\_document\_id; Saldo des Vorgangs = Rechnungen − Gutschriften − Zahlungen.
10. **Zeit einmal verrechnen:** Ein time\_entry mit document\_line\_id ist gesperrt. Wird der Rechnungsentwurf gelöscht, löst der Core den Link.
11. **Snapshot statt Join:** Absender- und Kundendaten werden beim Finalisieren ins Dokument kopiert. Das PDF rendert ausschliesslich aus dem Dokument, nie aus der aktuellen Organisation oder dem aktuellen Kunden.
12. **Löschen:** Kunden und Artikel mit Positionen in finalisierten Dokumenten werden nie hart gelöscht, nur deaktiviert. Soft-Delete-Kaskade wie heute.
