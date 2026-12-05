# paul-geo-nextjs

A button for the editor toolbar of a Next.js site that checks how well AI search systems (ChatGPT, Perplexity, Google AI Overviews, Claude) can read and cite the current page. A traffic light on the button shows the result at a glance. A click opens the full analysis: six categories, the criteria behind each score, recommendations, and markers on the page itself.

The rules are the same as in the [Paul AI GEO Analyzer](https://geo.mauch.rocks) browser extension, and the package carries the extension's version number. A rule update is a package update.

- No Tailwind or other CSS setup needed: the styles are prebuilt, scoped and prefixed with `geo:`.
- No external service: the analysis runs in the browser on the rendered page. Apart from the page itself, it only requests files of your own site (`robots.txt`, sitemap, `llms.txt`) and, if you set it up, your own bot probe route.
- Texts in German, French, Italian and English.

## Install

```bash
npm install paul-geo-nextjs
```

Requires Next.js 15 or later and React 19.

## Usage

### Add the button

`GeoAction` is a client component. Render it wherever your editors see their tools, and only for signed-in editors:

```tsx
// components/editor-toolbar.tsx
import { GeoAction } from 'paul-geo-nextjs/client';

export function EditorToolbar({ locale, changed, published }) {
  return (
    <div className="toolbar">
      {/* … your other editor tools … */}
      <GeoAction
        editorLocale={locale} // de | fr | it | en
        contentVersion={changed} // analyze again after a save
        published={published} // false: skip checks that need the public page
      />
    </div>
  );
}
```

### With NodeHive Smart Actions

For the NodeHive editor toolbar, `geoSmartAction()` returns the button as a smart action. It is safe to call in a server component:

```tsx
// smart-actions.tsx (server component)
import { insertAfter, SmartActionsButton } from '@nodehive/nextjs/smart-actions/server';
import { geoSmartAction } from 'paul-geo-nextjs';

<SmartActionsButton
  actions={(defaults) =>
    insertAfter(
      defaults,
      'backend-edit',
      geoSmartAction({
        editorLocale,
        contentVersion: entity?.data?.changed,
        published: entity?.data?.status !== false,
      })
    )
  }
/>
```

The package does not depend on NodeHive. `geoSmartAction()` only builds an object of the shape `{ id, label, Component, props }`, so it fits any toolbar that takes actions in that form.

### Bot probe (optional)

The bot probe checks whether your firewall or CDN lets AI crawlers through. A browser cannot send a crawler user agent, so a route on your server does it:

```ts
// app/api/geo/bot-probe/route.ts
import { createBotProbeHandler } from 'paul-geo-nextjs/server';
import { getUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export const GET = createBotProbeHandler({
  origin: () => process.env.NEXT_PUBLIC_SITE_URL,
  isAuthorized: async () => Boolean(await getUser()),
});
```

The route only fetches paths of your own site and only for authorized users. The four crawler requests run in parallel with a 10 s timeout. A result is reused for 60 s per path; "Analyze again" bypasses this cache.

Without the route, set `probeEndpoint={null}` and the firewall check is left out.

## Options

| Option | Default | |
| --- | --- | --- |
| `editorLocale` | – | Language of the texts: `de`, `fr`, `it`, `en`; anything else falls back to `de` |
| `contentVersion` | – | When the value changes, the page is analyzed again (e.g. the last-changed date) |
| `published` | `true` | `false` skips the crawler view, bot probe, sitemap and indexing checks |
| `probeEndpoint` | `/api/geo/bot-probe` | Route of the bot probe; `null` turns it off |
| `signedInView` | `true` | Read the robots directives from an anonymous request, because editors often see a `noindex` view |
| `ignoreSelector` | – | CSS selector for more of your own UI that is not page content |
| `id`, `label` | `geo-analysis`, localized title | `geoSmartAction()` only |

`createBotProbeHandler()` also takes `timeoutMs` (default 10 000) and `cacheTtlMs` (default 60 000).

## Versioning

The package version is the extension's version. Scores can change between versions when a rule is added or corrected, so pin the version if you compare results over time.

## Release

From the root of the extension repository:

```bash
npm version <patch|minor|major>   # extension version = package version
cd packages/nextjs
npm publish                        # type-checks, tests, builds and publishes
```

## License

MIT
