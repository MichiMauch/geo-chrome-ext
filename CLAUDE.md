# Project Instructions for AI Agents

This file provides instructions and context for AI coding agents working on this project.

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:ca08a54f -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

## Session Completion

**When ending a work session**, you MUST complete ALL steps below. Work is NOT complete until `git push` succeeds.

**MANDATORY WORKFLOW:**

1. **File issues for remaining work** - Create issues for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **PUSH TO REMOTE** - This is MANDATORY:
   ```bash
   git pull --rebase
   bd dolt push
   git push
   git status  # MUST show "up to date with origin"
   ```
5. **Clean up** - Clear stashes, prune remote branches
6. **Verify** - All changes committed AND pushed
7. **Hand off** - Provide context for next session

**CRITICAL RULES:**
- Work is NOT complete until `git push` succeeds
- NEVER stop before pushing - that leaves work stranded locally
- NEVER say "ready to push when you are" - YOU must push
- If push fails, resolve and retry until it succeeds
<!-- END BEADS INTEGRATION -->


## Build & Test

```bash
npx vitest run          # alle Tests: Extension, Korpus, packages/nextjs (eigene Konfiguration)
npx tsc --noEmit        # Typecheck
npm run build           # Extension nach dist/
npm run package         # Extension bauen und frisches ZIP für den Chrome Web Store
UPDATE_CORPUS=1 npx vitest run src/__corpus__/corpus.test.ts   # Korpus neu schreiben, Diff in corpus/expected/ prüfen
cd packages/nextjs && npm run build   # npm-Paket paul-geo-analyzer
npm run build:server && PORT=3917 npm run server   # Prüfdienst für geo.mauch.rocks/check lokal
npm run criteria:export -- ../website-paul-geo-chrome-ext/src/criteria/criteria.generated.json   # Daten der Kriterienseiten
```

## Architecture Overview

- `src/` ist die Chrome-Extension. Die Analyseregeln (`src/analyzers`, `src/utils`, `src/config`) arbeiten nur auf einem `PageData`-Objekt, ohne `chrome.*`.
- `lib/` macht dieselben Regeln im Browser einer beliebigen Website nutzbar.
- `packages/nextjs/` ist das npm-Paket **`paul-geo-analyzer`** (früher `paul-geo-nextjs`, auf npm als veraltet markiert): Button und Panel für Next.js (`/client`, `geoSmartAction()`), jede React-App (`/react`), jede Website (`/mount` mit `mountGeo()` und `loadGeoWhen()`) und die Bot-Probe (`/server`). Die Regeln aus `lib/` sind eingebaut, die Paketversion folgt der Extension (`scripts/sync-version.mjs`).
- `cli/` ist die Kommandozeile `geo` (Node, jsdom).
- `server/` ist der Prüfdienst hinter dem Eingabefeld auf geo.mauch.rocks/check (Node, nutzt `cli/analyze.ts`, SSRF-Schutz in `server/safe-fetch.ts`, Container `Dockerfile.server`). Die Seite selbst liegt im Repo `website-paul-geo-chrome-ext` (`src/v2/Check.jsx`, Dev-Proxy `/api` auf Port 3917). Ändern sich die Regeln, muss auch der Dienst neu deployt werden. Coolify-App `geo-check-service` (UUID `d4zqapbyv2eikysd7itaqw17`, Projekt Paul GEO), Domain `https://geo.mauch.rocks/api` mit Strip-Prefix; öffentliches Repo, darum kein Auto-Deploy über die GitHub-App: Deploy mit dem Skill `coolify-deploy`. Env `DATABASE_URL` zeigt auf die Postgres der Analytics-API; jeder Check landet in `online_checks` (12 Monate, `server/db.ts`), das Dashboard der Analytics-API liest die Tabelle.

Wer das Paket nutzt: das Frontend von economiesuisse (Bitbucket `NETNODEAG/frontend.economiesuisse.ch`, NodeHive-Toolbar) und kokomo.house (`~/Documents/Development/kokomo-relaunch`, Astro, Floating-Button nur für den Admin).

## Release

### Was eine Änderung betrifft

| Änderung | Chrome Web Store | npm-Paket | economiesuisse und kokomo |
| --- | :---: | :---: | :---: |
| Nur Oberfläche der Extension (Popup, Panel, Report) | ✓ | – | – |
| Analyseregeln (`src/analyzers`, `src/utils`, `src/config`) | ✓ | ✓ | ✓ |
| Nur npm-Paket (`packages/nextjs`) | – | ✓ | ✓ |

Ändern sich die Regeln, braucht auch der Prüfdienst hinter geo.mauch.rocks/check (`server/`) einen neuen Deploy. Ändern sich Kriterien, Gewichte oder die Texte `why_*`/`fix_*`, die Kriteriendaten neu exportieren (`npm run criteria:export`, Liste in `scripts/criteria-data.ts`) und die Website deployen; ein neues Kriterium lässt den Test `scripts/__tests__/criteria-data.test.ts` scheitern, bis es in der Liste steht.

Ändern sich die Regeln, ziehen alle nach. Sonst bewerten Extension und Button dieselbe Seite unterschiedlich.

### Ablauf

1. **Entwickeln:** Änderung mit Tests, `npx vitest run` und `npx tsc --noEmit` grün. Ändert sich eine Bewertung, Korpus neu schreiben und den Diff ansehen. Eintrag im `CHANGELOG.md` unter `[Unreleased]`, **auf Englisch**. Committen, pushen.
2. **Release:** Version in `package.json`, `manifest.json`, `package-lock.json` (Zeilen 3 und 9) und `packages/nextjs/package.json` erhöhen, im CHANGELOG `[Unreleased]` durch `[X.Y.Z] - Datum` ersetzen, Commit `chore(release): X.Y.Z`, Tag `vX.Y.Z`, main und Tag pushen. Der Nutzer will kleine Schritte: im Zweifel Patch-Version, Version vor dem Release mit ihm klären.
3. **Chrome Web Store** (wenn die Extension betroffen ist): Skill `/chrome-store-release`. Er baut, lädt per API hoch und fragt vor dem Einreichen. Konfiguration in `.chrome-webstore.json`, Zugangsdaten im macOS-Schlüsselbund (`chrome-webstore-api`). Eine Version, an der sich nur die Nummer geändert hat, muss nicht in den Store.
4. **npm** (wenn Regeln oder Paket betroffen sind): läuft von selbst. Der Tag `vX.Y.Z` startet `.github/workflows/publish-npm.yml`, das per npm Trusted Publishing veröffentlicht (kein Token; auf npmjs.com beim Paket eingetragen: Repo `MichiMauch/geo-chrome-ext`, Workflow `publish-npm.yml`). Der Tag muss zur Version in `package.json`, `manifest.json` und `packages/nextjs/package.json` passen, sonst bricht der Lauf ab. Verfolgen mit `gh run watch`, wiederholen mit `gh workflow run publish-npm.yml -f tag=vX.Y.Z`. Danach dauert es einige Minuten, bis npm die Version zeigt. Prüfen mit `npm view paul-geo-analyzer@X.Y.Z version dist.shasum`.
5. **Websites nachziehen** (wenn npm aktualisiert wurde), jeweils `npm install paul-geo-analyzer@X.Y.Z --save-exact`, Typecheck und Build prüfen:
   - **kokomo:** in einem Worktree auf einem Branch arbeiten, weil im Hauptordner oft fremde Änderungen (neue Beiträge) liegen. Laut deren CLAUDE.md nach dem Build den Server starten und Routen abfragen. Ein Push auf `main` ist der Deploy: nur mit OK des Nutzers.
   - **economiesuisse:** Branch, Push, Pull Request nach `develop` über Bitbucket (legt der Nutzer an, kein API-Zugang).

## Conventions & Patterns

- `CHANGELOG.md` auf Englisch.
- Commits im Stil Conventional Commits (`feat(...)`, `fix(...)`, `chore(release): X.Y.Z`).
- Die Paketversion von `paul-geo-analyzer` ist immer die Version der Extension.
