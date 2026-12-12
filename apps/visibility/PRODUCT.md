# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The whole NETNODE team, sales included (confirmed 2026-12-10). Consultants and project leads set up a customer's brand, have it measured, check what the answers claim and write the assessment for the report. Sales people run a quick measurement before a first meeting. Many of them use the app only now and then and know nothing about how the measurement works, so every screen has to explain itself.

Customers never log in. They receive the finished report.

## Product Purpose

The app measures whether AI assistants name and cite a brand, and turns the measurement into a report NETNODE hands to the customer. Buyer questions are put to an assistant with web search, several times each; every answer is read for three things: was a page of the brand found, was it cited, is the brand named.

Success is a NETNODE employee who gets from a customer's name to a report that holds up, without help from the person who built the tool.

## Positioning

- The measurement states its own uncertainty: every share has a 95 % range, and a difference to the last run counts as a change only when it exceeds that range.
- The report's sentences are derived from the run by fixed rules. No model writes in it; what people add (assessment, verdicts on statements) is marked as theirs.
- Recommendations rest on the page analysis of Paul AI GEO Analyzer: the brand's page next to the page that was cited instead.

## Operating Context

- Desktop browser at work, signed in with the NETNODE Google account.
- A brand is set up once in an interview (Claude researches it, a person settles audiences and topics, Claude writes the questions), then measured repeatedly, ideally in waves on different days.
- A run takes minutes to half an hour and costs money per answer. People start it and come back.
- The outputs leave the app: the customer report (HTML, printed to PDF) and the catalogue of measures (CSV).

## Capabilities and Constraints

- Brands with questions, competitors and audiences; runs, waves, page evidence, review (assessment, statements, kinds of mention, spot check against the app), customer report, measures as CSV.
- Only Claude is asked so far, through the API. The app can answer differently from the API.
- The measurement, the page analysis and the customer report live in `cli/` and are shared with the command `geo visibility`; the app adds storage, login and the interface.
- Interface language is German (Swiss spelling, no ß).
- The repository is public: no customer data and no keys in it.
- Undecided: the domain the app runs under.

## Brand Commitments

- The app is part of **Paul AI GEO Analyzer** (confirmed 2026-12-10) and wears the look of the extension and its reports: light ground, Paul teal `#33CCCC`.
- The customer report keeps the NETNODE corporate design; it is NETNODE's document, not the app's.
- Voice: direct, concrete, unhyped. Say what was measured and how sure it is.

## Evidence on Hand

- Real runs from 2026-12-09 in `visibility-runs/` (ignored by git): NETNODE, kokomo.house, economiesuisse.
- No customer has received a report yet; nothing about results for customers may be claimed.

## Product Principles

1. **Say how sure it is.** A number without its range does not appear.
2. **One step at a time.** Every brand follows the same three steps (Einrichten, Messen, Ergebnis); the review of the answers is voluntary, and Claude proposes the assessment, which a person adopts. A page shows one thing to do and its button; the result opens when the steps before it are done. No lists of open points (user, 2026-12-12).
3. **Spending money is a decision.** Whatever starts paid requests says so and how many.
4. **Explain in place.** No screen assumes the reader knows what "zitiert" or "Welle" means.
5. **Nothing invented.** People's judgement and the model's reading are kept apart and labelled.
