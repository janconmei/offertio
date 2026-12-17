# Offertio

Offerten, Rechnungen mit Swiss QR, Lieferscheine, Mahnungen, Ausgaben und Zeiterfassung für Selbständige in der
Schweiz. Läuft auf deinem eigenen Server oder Rechner.

**Offertio gibt es nur auf Deutsch und nur in Schweizer Franken.**

> **In English:** Offertio is an invoicing tool for Swiss freelancers: offers, QR-bill invoices, reminders, expenses and
> time tracking. The interface is German only and CHF only. Self-host it with Docker (`./setup.sh`, then
> `docker compose up -d`, then `./admin.sh add-user you@example.ch`). Licensed under AGPL-3.0.

## Bevor du anfängst

- **Du betreibst es selbst.** Updates, Backups und die Aufbewahrung deiner Geschäftsunterlagen (in der Schweiz
  in der Regel zehn Jahre) liegen bei dir.
- **Prüfe Dokumente, bevor du sie verschickst.** Offertio ersetzt keine Buchhaltung und keine Steuerberatung. Eine
  Gewähr gibt es nicht, siehe [Lizenz](LICENSE).
- **Eine Person entwickelt das Projekt.** Fehlermeldungen sind willkommen, eine Antwortfrist gibt es nicht.

## Installieren mit Docker

Du brauchst Docker mit Compose, Git und `openssl`.

```bash
git clone https://github.com/janconmei/offertio.git
cd offertio
./setup.sh
docker compose up -d
./admin.sh add-user du@example.ch
```

Der letzte Befehl zeigt dein Passwort an. Öffne <http://localhost:3000> und melde dich an. Beim ersten Start baut Docker
die App, das dauert ein paar Minuten.

Soll Offertio unter einer eigenen Adresse laufen, gib sie beim Einrichten mit: `./setup.sh https://rechnungen.example.ch`.
HTTPS, Mailversand, weitere Konten, Updates und Backups stehen in [Selbst hosten](docs/selbst-hosten.md), ebenso der Weg
mit einem Projekt in der Supabase Cloud.

## Nur ausprobieren

Ohne Docker und ohne Datenbank, mit Node ab Version 22 und pnpm. Nach einem Neustart sind die Eingaben weg.

```bash
pnpm install
OFFERTIO_DEV_INMEMORY=1 pnpm --filter web dev
```

## Mitmachen

Fehler und Ideen gehören in die [Issues](https://github.com/janconmei/offertio/issues). **Hänge dort nie echte Rechnungen oder
Kundendaten an**, alle können mitlesen. Wie du am Code arbeitest, steht in [CONTRIBUTING.md](CONTRIBUTING.md). Sicherheitslücken
meldest du bitte vertraulich, siehe [SECURITY.md](SECURITY.md).

## Lizenz

[AGPL-3.0](LICENSE). Du darfst Offertio gratis nutzen, auch geschäftlich, und verändern. Wenn du eine veränderte Version
anderen als Dienst anbietest, musst du ihnen deren Quellcode zugänglich machen.

Die Lizenz umfasst den Code, nicht den Namen und das Logo. Wer eine eigene Version öffentlich anbietet, gibt ihr bitte
einen anderen Namen und ein anderes Logo.
