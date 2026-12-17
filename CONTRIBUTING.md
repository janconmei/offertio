# Mitmachen

Danke für dein Interesse. Kleine Korrekturen kannst du direkt als Pull Request schicken. Für alles Grössere eröffne bitte
zuerst ein Issue, damit niemand umsonst arbeitet. Nicht jede Idee passt ins Projekt: Offertio soll klein und auf
Selbständige in der Schweiz zugeschnitten bleiben.

## Entwickeln

Du brauchst Node ab Version 22 und pnpm (`corepack enable`).

```bash
pnpm install
OFFERTIO_DEV_INMEMORY=1 pnpm --filter web dev
```

Vor dem Pull Request müssen diese drei Befehle durchlaufen:

```bash
pnpm test
```

```bash
pnpm typecheck
```

```bash
pnpm format:check
```

## Aufbau

| Ordner                | Inhalt                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `packages/core`       | Fachlogik, Berechnung, PDF. Importiert nichts aus anderen Paketen.                       |
| `packages/api`        | HTTP-API, ordnet Anfragen der Fachlogik zu                                               |
| `packages/adapter-*`  | Datenbank und Mailversand                                                                |
| `apps/web`            | Oberfläche, spricht nur mit der API                                                      |
| `supabase/migrations` | Datenbank. Veröffentlichte Dateien werden nie geändert, Korrekturen kommen in eine neue. |

Was gilt: [docs/datenmodell.md](docs/datenmodell.md). Warum etwas so ist: [docs/decisions.md](docs/decisions.md).

## Regeln

- Geld ist immer eine ganze Zahl in Rappen.
- Jede Änderung kommt mit einem Test.
- Texte in der App auf Deutsch (Schweiz, ss statt ß), Code und Commits auf Englisch.
- Keine echten Rechnungen, Kundendaten oder Zugangsdaten in Code, Tests, Issues oder Bildschirmfotos.
- Commits mit `git commit --signoff`. Damit bestätigst du, dass du den Beitrag unter der [AGPL-3.0](LICENSE) einbringen darfst
  ([Developer Certificate of Origin](https://developercertificate.org/)).
