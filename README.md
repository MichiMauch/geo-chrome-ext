# Paul AI GEO Analyzer

A Chrome extension that analyzes web pages for Generative Engine Optimization (GEO) and classic on-page SEO — with scores, fix snippets, in-page issue highlighting, and a per-domain dashboard.

## What is GEO?

Generative Engine Optimization prepares your content for AI-powered search engines and assistants. As AI systems like ChatGPT, Perplexity, and Google AI Overviews become primary information sources, your content needs to be structured for machine understanding — while still nailing the classic on-page SEO fundamentals.

## Features

- **Instant Analysis** — One click on the toolbar icon opens the Chrome side panel and scores the active tab
- **6 Categories, Score 0–30** — Content clarity, answerability, trust signals, machine readability, AI citation readiness, on-page SEO
- **AI Crawler View** — Every analysis re-fetches the page without cookies and without JavaScript, the way GPTBot, ClaudeBot and PerplexityBot receive it, and shows the difference: text, headings and JSON-LD blocks side by side, plus the headings a crawler never sees
- **In-Page Issue Highlighting** — "Show on page" buttons outline affected elements right on the page, with plain-language badges ("This H4 follows an H2 and should be an H3", "Missing alt text", "Paragraph too long (873 chars)")
- **One-Click Fix Snippets** — Ready-to-paste JSON-LD schemas, semantic HTML, llms.txt templates, robots.txt directives, canonical tags
- **Domain Dashboard** — All analyzed pages of a domain on one page: scores, trends, last analysis, sorted worst-first; entries removable per row
- **Score Tracking** — Per-URL history (up to 50 analyses), trend indicator, sparkline chart, smart content-hash caching
- **HTML Report Export** — Standalone, client-ready report with explanations and fix snippets ("Save as PDF" included)
- **Online Check Handoff** — "Check online and share" opens the page on [geo.mauch.rocks/check](https://geo.mauch.rocks/check), which runs the same rules on the server and returns a shareable report link. Offered for public addresses only; query and fragment are never passed on. The extension stays the workbench for logins, staging and pages built by JavaScript
- **Privacy-First** — All analysis runs locally; `activeTab` model, no host permissions at install, no install warning, no tracking. Optional access per website (asked on the refresh button) lets the open panel analyze the next page of that site
- **6 Languages** — German, English, French, Spanish, Portuguese, Italian (auto-detected, manually switchable)

## Analysis Criteria

| Category | What's Checked |
|----------|----------------|
| Content Clarity | H1 presence & quality, heading hierarchy, scannability, readability (Flesch/LIX) |
| Answerability | Definitions, lists, structured sections |
| Trust & Sources | Author info, dates, external references |
| Machine Readability | Schema.org presence **and completeness**, entities, semantic HTML, llms.txt, AI crawler access in robots.txt (matched per URL path), content without JavaScript |
| AI Citation Readiness | Citable facts, FAQ/Q&A sections, sourced claims, key info upfront |
| On-Page SEO | Title & meta description quality, image alt coverage, indexability (`noindex`), mobile viewport, Open Graph/Twitter cards, canonical tag |

## Installation

### From Chrome Web Store
[Install Paul AI GEO Analyzer](https://chrome.google.com/webstore/detail/...)

### Manual Installation (Development)
1. Clone this repository
2. Run `npm install && npm run build`
3. Open `chrome://extensions`
4. Enable "Developer mode"
5. Click "Load unpacked" and select the `dist` folder

## Usage

1. Navigate to any webpage
2. Click the extension icon — the side panel opens and analyzes the active tab
3. Work through the prioritized recommendations: copy fix snippets, or click "Show on page" to see the affected elements highlighted on the page
4. Edit your page, click the icon again to re-analyze, and track progress via trend and history
5. Open the domain overview to compare all analyzed pages of the site

## Command line (`geo`)

The same analyzers run in the terminal, on the HTML the server sends — what a JavaScript-less AI crawler sees. Built for Claude Code, Kraftwerk workflows and CI.

```bash
npm run build:cli && npm link     # builds dist-cli/geo.mjs and puts `geo` on the PATH

geo example.com                   # one page, every criterion, findings with owner and effort
geo --sitemap 30 example.com --snapshot run.json --label release-5.2
geo localhost:3000/artikel        # a dev server before the deploy
geo --file page.html --url example.com/neu   # a local file under its future address
geo example.com --json            # raw GEOAnalysisResult
geo example.com --findings        # flat findings with fingerprint geo:<key>:<path>
geo example.com --min 18          # exit code 1 below the score

geo diff before.json after.json   # compare two runs (text, --md, --json, --html report.html)
geo --sitemap 30 staging.example.com --baseline prod.json --fail-on-regression

geo tickets run.json --baseline before.json   # ticket plan: one ticket per finding and site

geo --sitemap 30 example.com --snapshot h/example.com/run1/snapshot.json --results h/example.com/run1/results.json
geo report site h/example.com/run1/snapshot.json --out site.html   # site report in the extension's look
geo report page h/example.com/run1/results.json /artikel --out page.html   # the extension's page report
geo viewer h out                  # static HTML over all runs: sites, runs, pages, comparisons
```

- **Snapshot** (`geo-snapshot/1`): every page with scores per category, met criteria, findings and the analyzer version. `geo diff` and `geo tickets` only read snapshots.
- **Comparison** matches pages by path, so it covers both "last month against today" and "staging against production". New, removed and failed pages are listed apart and never move the average. A different analyzer version is flagged, so a stricter rule is not read as a worse site.
- **Ticket plan** (`geo-tickets/1`): per recommendation the affected pages, owner, effort, fix snippet and a marker `geo:<host>:<key>`. The plan states what the run found (`open` or `resolved`); whoever executes it looks the marker up in the tracker to decide between creating, commenting and reopening.
- **Reports and viewer:** `geo report site` renders a run as a site report in the extension's look (average, categories, findings per owner with their pages, history, change since the baseline, every page), `geo report page` the extension's own page report with its viewer behaviour inline. `geo viewer <history> <out>` turns a folder of runs (`<host>/<run>/snapshot.json` and `results.json`) into static pages linked relatively, which is what the Kraftwerk app `geo` shows.
- Unlike the extension the CLI cannot see content rendered by JavaScript; a client-rendered page scores what crawlers get. robots.txt, llms.txt and sitemaps are fetched once per origin, the firewall probe with AI-crawler User-Agents once per origin (`--no-bot-probe` to skip).

## AI visibility (`geo visibility`)

The page analysis says whether an AI could read and cite a page. `geo visibility` measures the other side: it puts buyer questions to an AI assistant with web search, several times each, and reads every answer for three things.

- **Retrieved** — a page of the brand was among the search results
- **Cited** — a page of the brand was given as a source
- **Mentioned** — the answer names the brand

```bash
export ANTHROPIC_API_KEY=…        # or: node --env-file=.env.local dist-cli/geo.mjs visibility …
geo visibility brand.json --snapshot run.json --html run.html
geo visibility report run.json --out run.html   # report from a stored run
geo visibility report run.json --client --previous last.json --out bericht.html   # the report for a customer
geo visibility ui                                # the same in the browser, http://localhost:4179
```

`--client` renders the report a customer receives, in the NETNODE corporate design and printable as a PDF: the run in a few sentences, the key figures, the tracked brands side by side, every question with its state, recommendations, the most cited sources and how it was measured. The recommendations follow from where the brand drops out on the way into an answer (not found by the search, found but not cited, cited but not named every time, named only on the strength of other sites). Every sentence is derived from the run by fixed rules; no model writes in it. With `--previous` the figures show the change since that run, if both asked the same questions with the same model. In the local interface the button “Kundenbericht” opens it for the selected run. What people add on the page “Prüfen” goes into it: an assessment written by us, which statements about the brand are wrong (with the correction), a hand check of the mention kinds, and a spot check against the assistant's own app. The appendix prints with the report: every question with topic and origin, every statement and every answer verbatim.

What makes a run hold up:

- **Range.** Every share comes with the 95 % range it could lie in. Answers to the same question resemble each other, so the range is computed from the questions (design effect) and more questions count for more than more repetitions. A difference to the last run is called a change only when it is larger than that range.
- **Waves.** `geo visibility wave run.json` asks the same questions again and adds the answers to the run. Answers of one afternoon share their search results; a wave on another day makes them closer to independent. Every answer keeps the time it was asked.
- **Without search.** Each question is also asked without web search (`--recall-runs`, default 3, `0` turns it off): what the model says from its own knowledge, reported separately.
- **Second reading.** Every answer is read once more by the model (`--no-judge` turns it off): is the name meant as the brand at all, is the brand recommended, merely mentioned or criticised, which comparable brands does the answer name that are not on the list, and which checkable statements does it make about the brand.
- **Topics and origin.** A question can carry a `topic` and a `source` (`{ "text": "…", "topic": "Drupal", "source": "Search Console" }`). Wordings of one topic are read together; the report says where the questions come from.
- **Pages.** `geo visibility evidence run.json` runs the page analysis on the brand's home page (are AI crawlers let in?) and, for the questions with a gap, on the brand's page the search found next to the pages cited instead. The customer report shows which criteria the cited page meets that the brand's page does not.
- **Interview.** In the UI a brand is set up in three steps: Claude researches the name or website and proposes audiences, topics and competitors; you tick, edit or add audiences and topics; Claude writes the questions for each chosen audience. Nothing is saved before “Speichern”.
- **Audiences.** A question can carry an audience (`"audience": "Medien"`, in the UI the fourth field of a line: `Frage | Thema | Herkunft | Zielgruppe`). The reports then show the share of answers naming and citing the brand per audience, each with its range.
- **Own pages and kinds of source.** The reports rank the brand's pages by how many answers cite them and how many searches found them, and point out one page reachable under two addresses. `evidence` also has Claude sort the cited third-party domains into kinds (authorities, science, media, encyclopedias, associations, companies, directories, communities); the customer report shows where the citations go. Without a key only the sure rules apply (own pages, competitors, `admin.ch`, Wikipedia).
- **Catalogue of measures.** `evidence` analyses the brand's ten most used pages. The customer report lists every recommendation with priority (P1 to P3), who does it, the effort and the pages it applies to; `geo visibility measures run.json --out massnahmen.csv` writes one row per page and measure for a spreadsheet (in the UI: “Massnahmen (CSV)”).

`geo visibility ui [folder]` serves a local interface over a folder (default `visibility-runs/`): create and edit brands with their questions and competitors (on a new brand, a name or website is enough: Claude researches it and fills in spellings, domains, questions and competitors for review), start a run (model, answers with and without search) and follow its progress, add a wave to a run, have the pages checked, and see every run with its answers and the share over time; a change of model is marked in the chart. A card per run lists what it still needs to hold up, and the names the answers brought up themselves can be put on the competitor list with a click. With a pasted Search Console export, Claude builds the questions on what people really searched for. A brand is `<folder>/<brand>.json` (the config above), its runs are `<folder>/<brand>/<run>.json`. The service listens on 127.0.0.1 only, has no login and is not meant to be exposed.

```json
{
  "brand": { "name": "Acme", "aliases": ["Acme AG"], "domains": ["acme.ch"] },
  "competitors": [{ "name": "Globex", "domains": ["globex.ch"] }, "Initech"],
  "country": "CH",
  "runs": 3,
  "prompts": ["Which agencies in Switzerland build websites with Drupal?", { "id": "support", "text": "…" }]
}
```

The output shows the shares per question and overall, the tracked brands side by side, the most cited domains, and for every question where the brand is never named the pages cited instead — candidates for a `geo <url>` analysis. The run is stored as `geo-visibility/1` with every answer, its search queries and sources.

What to keep in mind:

- **Answers vary.** The same question does not return the same answer twice; read the share over several runs (`--runs`), not a single answer.
- **API, not app.** The questions go to Claude through the API (`claude-haiku-5-5` by default, the cheapest model; `--model claude-opus-5-5` for results that count) with the web search tool. The Claude app can answer differently, and other assistants are not asked yet.
- **It costs money.** One answer is one request with up to three web searches, roughly 15,000 input tokens. Five questions with two runs used about 160,000 input tokens and ten searches.
- The question is sent as written, without a system prompt and without naming the brand.

## AI visibility app (`apps/visibility`)

The interface for the visibility runs as a Next.js app, meant for a server and for staff only: sign-in with a Google account of one domain (`AUTH_ALLOWED_DOMAIN`), customers get the finished report and no access. It uses the measurement from `cli/` directly, shows brands, runs, answers, sources and measures, sets up a brand in a short interview, starts runs and waves with a progress display, takes the hand checks and serves the customer report and the CSV of measures.

```bash
cd apps/visibility
npm install
cp .env.example .env.local   # ANTHROPIC_API_KEY, optionally the Google client
npm run dev                  # http://127.0.0.1:4180
npm run dev:demo             # http://127.0.0.1:4181, invented answers at no cost, data in visibility-demo/
```

Without a Google client the app answers on localhost only and refuses everything else. Runs are stored in the folder `visibility-runs/` (same layout as the command line) or, with `DATABASE_URL`, in Postgres. A run that a restart interrupts is saved with the answers it had. The page analysis runs in a child process (`dist-cli/geo.mjs`, so `npm run build:cli` first) and in production fetches through the SSRF guard of the check service. Container: `docker build -f Dockerfile.visibility .` from the repository root.

## Development

```bash
npm install
npm run build        # full build into dist/ (popup, content, background, report)
npm run type-check   # tsc --noEmit
npm test             # vitest
npm run package      # build + zip for the Chrome Web Store
npm run build:cli    # CLI bundle into dist-cli/geo.mjs (see above)
```

Local test pages with deliberately planted issues live in `testpage/` (serve with `python3 -m http.server 8765` from that folder): `index.html` triggers heading/alt/scanability findings, `extra.html` triggers H1-quality, readability, unsourced-claims and key-info findings, `spa.html` is an empty shell filled entirely by JavaScript and is disallowed for GPTBot only — it exercises the crawler-view check and the path-specific robots.txt evaluation.

Issue tracking uses [beads](https://github.com/steveyegge/beads) (`bd ready`, `bd show <id>`); issues are versioned in `.beads/issues.jsonl`.

## Tech Stack

- TypeScript
- Vite
- Chrome Extension Manifest V3 (side panel, `activeTab`, optional host permissions per site — none at install)
- Tailwind CSS (panel) / standalone CSS (report & dashboard)
- Vitest (110+ tests, jsdom for DOM utilities)

## License

MIT

## Credits

Developed by [geo.mauch.rocks](https://geo.mauch.rocks)
