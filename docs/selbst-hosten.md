# Selbst hosten

Zwei Wege: [mit Docker](#mit-docker) läuft alles auf deinem Server, [mit Supabase Cloud](#mit-supabase-cloud) liegen Datenbank,
Anmeldung und Dateien bei Supabase.

## Mit Docker

Installation in Kurzform steht im [README](../README.md). Alle Einstellungen liegen in der Datei `.env`, die `./setup.sh` anlegt.
Nach jeder Änderung daran:

```bash
docker compose up -d
```

**Bewahre eine Kopie von `.env` getrennt vom Server auf.** Sie enthält die Schlüssel zu deinen Daten. Ohne sie ist ein Backup
wertlos, und wer sie hat, kommt an alles heran.

### Adresse und HTTPS

Ohne weitere Angaben ist Offertio nur auf dem Rechner selbst erreichbar, unter `http://localhost:3000`. `OFFERTIO_URL` in `.env` muss
genau die Adresse sein, die du im Browser eintippst.

**Nur im Heimnetz:** `OFFERTIO_URL=http://192.168.1.20:3000` (Adresse deines Servers) und `OFFERTIO_BIND=0.0.0.0`.
Ein anderer Port steht an zwei Stellen: in der Adresse und in `OFFERTIO_PORT`. `./setup.sh` trägt beide ein.
Die Verbindung ist dann nicht verschlüsselt.

**Im Internet, du hast schon einen Reverse-Proxy:** `OFFERTIO_URL=https://rechnungen.example.ch` setzen und den Proxy auf
`http://127.0.0.1:3000` zeigen lassen. Er muss Uploads bis 12 MB durchlassen.

**Im Internet, ohne eigenen Proxy:** Die Domain zeigt auf den Server, die Ports 80 und 443 sind frei. In `.env`:

```
OFFERTIO_URL=https://rechnungen.example.ch
OFFERTIO_DOMAIN=rechnungen.example.ch
COMPOSE_FILE=compose.yaml:compose.https.yaml
```

Das Zertifikat holt sich Offertio selbst. Stelle es nie ohne HTTPS ins Internet.

### Konten

Neue Konten legst du selbst an, die Registrierung ist geschlossen:

```bash
./admin.sh add-user mama@example.ch
```

Der Befehl zeigt das Passwort einmal an. Jedes Konto hat seine eigene Firma und sieht nichts von den anderen. Passwort
vergessen: `./admin.sh set-password mama@example.ch`.

Mit `OFFERTIO_REGISTRATION=open` kann sich jede Person, die die Seite findet, ein Konto anlegen und über deinen Mailserver bis zu 100
Mails pro Tag verschicken. Das ist selten, was du willst. Verlinke in diesem Fall auch eigene Nutzungsbedingungen und eine
Datenschutzerklärung (`OFFERTIO_TERMS_URL`, `OFFERTIO_PRIVACY_URL`, `OFFERTIO_IMPRINT_URL`).

### Mailversand

Ohne Mailserver kannst du alles tun, ausser Dokumente aus der App zu verschicken und dich per Link anzumelden. Die PDF
lädst du dann herunter. Mit einem bestehenden Postfach trägst du in `.env` ein, was dein Anbieter unter «SMTP» nennt:

```
SMTP_HOST=mail.example.ch
SMTP_PORT=587
SMTP_USER=rechnungen@example.ch
SMTP_PASSWORD=...
MAIL_FROM=rechnungen@example.ch
```

Enthält das Passwort ein `$` oder `#`, setze es in einfache Anführungszeichen. Antworten deiner Kunden gehen an die
E-Mail-Adresse aus den Einstellungen deiner Firma. Schick die erste Rechnung zur Probe an dich selbst.

### Anmelden mit Google

In der Google Cloud Console eine OAuth-Client-ID (Typ «Webanwendung») anlegen, mit der Weiterleitungs-URI
`<deine Adresse>/auth/v1/callback`. Danach in `.env`: `OFFERTIO_GOOGLE_LOGIN=on`, `GOOGLE_CLIENT_ID`, `GOOGLE_SECRET`. Bei geschlossener
Registrierung brauchen auch diese Personen zuerst ein Konto.

### Backup

```bash
./admin.sh backup
```

Das hält Offertio kurz an und legt Datenbank und Dateien (Belege, Logos, eingefrorene PDF) zusammen unter `backups/` ab. Kopiere das
Backup auf ein anderes Gerät, zusammen mit `.env`. Ein täglicher Cronjob:

```
0 3 * * * cd /pfad/zu/offertio && ./admin.sh backup
```

Alte Backups löscht niemand für dich. Auf einem neuen Server: Repo in derselben Version klonen, `.env` hineinkopieren, dann

```bash
./admin.sh restore backups/offertio-20260101-030000.tar.gz
```

Das ersetzt alle Daten. Probiere die Wiederherstellung einmal aus, bevor du sie brauchst.

### Update

Zuerst ein Backup, dann [CHANGELOG.md](../CHANGELOG.md) lesen, dann:

```bash
git pull
```

```bash
docker compose up -d --build
```

Änderungen an der Datenbank laufen dabei von selbst. Ein Weg zurück zur alten Version führt nur über das Backup. Ändere die
Version des Images `supabase/postgres` nie von Hand.

### Wenn etwas nicht geht

```bash
docker compose ps -a
```

`migrate` muss mit «Exited (0)» enden, alles andere läuft. Meldungen zeigt `docker compose logs --tail 50 <name>`, meistens `web`,
`auth` oder `migrate`.

| Was du siehst | Woran es liegt |
|---|---|
| Anmelden klappt nicht, obwohl das Passwort stimmt | `OFFERTIO_URL` ist nicht genau die Adresse im Browser |
| Anmeldelink kommt nicht an | `docker compose logs auth`, meist stimmen die SMTP-Angaben nicht |
| `web` startet nicht | Tippfehler in `.env`, die Meldung nennt die Einstellung |

## Mit Supabase Cloud

Du brauchst ein eigenes Projekt bei [Supabase](https://supabase.com), die [Supabase CLI](https://supabase.com/docs/guides/cli) und
einen Ort für die App: einen Server mit Node 24 oder Docker, oder Vercel. Prüfe vorher die Bedingungen des Anbieters, der
Gratis-Plan von Vercel ist nur für nichtkommerzielle Nutzung. Gratis-Projekte bei Supabase können pausieren, wenn sie
niemand benutzt.

1. **Datenbank:** `supabase link`, danach `supabase db push`. Nie `supabase config push`, das überschreibt die
   Einstellungen deines Projekts.
2. **Schema freigeben:** Im Dashboard unter *Settings, API, Exposed schemas* `v2` ergänzen. Sonst bleibt die App leer.
3. **Anmeldung:** Unter *Authentication, URL Configuration* die Adresse der App als *Site URL* eintragen und
   `<Adresse>/auth/callback*` als *Redirect URL*.
4. **Mail:** Unter *Authentication* einen eigenen SMTP-Server eintragen. Der eingebaute ist nur zum Testen gedacht und
   beliefert Aussenstehende nicht. Die Vorlagen für die Mails spielt `node supabase/templates/apply.mjs` ein.
5. **App starten:** `pnpm install`, `pnpm --filter web build`, dann `node apps/web/build` mit diesen Variablen:

   ```
   ORIGIN=https://rechnungen.example.ch
   BODY_SIZE_LIMIT=12M
   PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   PUBLIC_SUPABASE_ANON_KEY=...
   OFFERTIO_REGISTRATION=closed
   ```

   Auf Vercel übernimmt `vercel.json` den Build. Die Region stellst du mit `OFFERTIO_VERCEL_REGION` ein, am besten
   dieselbe wie bei Supabase.
6. **Konten:** Unter *Authentication, Users* mit «Add user» anlegen. Danach unter *Sign In / Providers* neue Registrierungen
   **in Supabase** abschalten. `OFFERTIO_REGISTRATION=closed` blendet nur die Seite aus.

## Alle Einstellungen der App

| Variable | Standard | Bedeutung |
|---|---|---|
| `OFFERTIO_REGISTRATION` | `open` (Docker: `closed`) | Registrierungsseite zeigen |
| `OFFERTIO_GOOGLE_LOGIN` | `off` | Knopf «Mit Google anmelden» |
| `OFFERTIO_LOGIN_LINK` | `on` (Docker: `auto`) | Anmeldung per Link; `auto` heisst: nur mit Mailserver |
| `OFFERTIO_SUPPORT_EMAIL` | leer | Kontakt auf der Hilfeseite |
| `OFFERTIO_TERMS_URL`, `OFFERTIO_PRIVACY_URL`, `OFFERTIO_IMPRINT_URL` | leer | Links bei Anmeldung und Hilfe |
| `OFFERTIO_SWEEP` | `on` | täglicher Lauf: wiederkehrende Ausgaben, abgelaufene Offerten |
| `OFFERTIO_ANALYTICS` | `off` | Statistik von Vercel, nur auf Vercel sinnvoll |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | leer | Versand über SMTP |
| `RESEND_API_KEY`, `FEEDBACK_TO` | leer | Versand über Resend; Empfänger des Feedback-Formulars |
| `MAIL_FROM` | leer | Absender |
