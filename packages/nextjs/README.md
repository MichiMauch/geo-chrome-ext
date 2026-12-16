# paul-geo-analyzer

> Formerly `paul-geo-nextjs`. Same API and subpaths; replace the package name in your imports.

A button for the editors of a website that checks how well AI search systems (ChatGPT, Perplexity, Google AI Overviews, Claude) can read and cite the current page. A traffic light on the button shows the result at a glance. A click opens the full analysis: six categories, the criteria behind each score, recommendations, and markers on the page itself.

The rules are the same as in the [Paul AI GEO Analyzer](https://geo.mauch.rocks) browser extension, and the package carries the extension's version number. A rule update is a package update.

- No Tailwind or other CSS setup needed: the styles are prebuilt, scoped and prefixed with `geo:`.
- No external service: the analysis runs in the browser on the rendered page. Apart from the page itself, it only requests files of your own site (`robots.txt`, sitemap, `llms.txt`) and, if you set it up, your own bot probe route.
- Texts in German, French, Italian and English.

## Install

```bash
npm install paul-geo-analyzer
```

Requires React 19. Next.js (15 or later) is optional: the package also runs in any other React app (Astro, Vite, Remix …) and, through `mountGeo()`, on any website that can load React.

| Import | For |
| --- | --- |
| `paul-geo-analyzer/client` | Next.js: button and panel, page path from the App Router |
| `paul-geo-analyzer` | Next.js: `geoSmartAction()` for the NodeHive toolbar |
| `paul-geo-analyzer/react` | Any React app: the same button, page path from `window.location` |
| `paul-geo-analyzer/mount` | Any website: `mountGeo()` and `loadGeoWhen()`, tiny until mounted |
| `paul-geo-analyzer/server` | Bot probe route handler (standard `Request`/`Response`) |

## Usage

### Add the button (Next.js)

`GeoAction` is a client component. Render it wherever your editors see their tools, and only for signed-in editors (see [Only for owners and editors](#only-for-owners-and-editors)):

```tsx
// components/editor-toolbar.tsx
import { GeoAction } from 'paul-geo-analyzer/client';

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
import { geoSmartAction } from 'paul-geo-analyzer';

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

### Without Next.js

In any React app, import the button from `paul-geo-analyzer/react`. Without a toolbar to sit in, use `variant="floating"`: a labelled button at the bottom right with score and traffic light.

```tsx
import { GeoAction } from 'paul-geo-analyzer/react';

<GeoAction editorLocale="de" variant="floating" />;
```

The page path comes from `window.location` and follows client-side navigation (back/forward, Astro view transitions, the Navigation API). A host with its own router can pass `path`.

On any other site, `paul-geo-analyzer/mount` adds the button to the page (floating by default) and returns a function that removes it:

```ts
import { mountGeo } from 'paul-geo-analyzer/mount';

const unmount = await mountGeo({ editorLocale: 'de' });
```

### Only for owners and editors

The package does not know your login, so your site decides who gets the button. Visitors should download none of it and the analysis should never be part of the public HTML (crawlers would read the button's text as page content).

- **Pages rendered per request** (Next.js with a session): render the button only for signed-in users, e.g. `{user && <GeoAction … />}`.
- **Pre-rendered or cached pages** (static HTML is the same for everyone): decide in the browser with `loadGeoWhen()`. It loads the button, React rendering and the analyzer only when your check resolves to `true`:

  ```ts
  import { loadGeoWhen } from 'paul-geo-analyzer/mount';

  // Ask the server only when a readable hint cookie says "probably an admin"
  if (document.cookie.includes('admin_hint=1')) {
    loadGeoWhen(() => fetch('/api/admin/me').then((r) => r.ok), { editorLocale: 'de' });
  }
  ```

  Set the hint cookie at login next to your `HttpOnly` session cookie, so ordinary visitors don't even send the check request.

Hiding the button is convenience, not protection: anyone could show it and would see an analysis of your public page, which is no secret. What needs protecting is the bot probe, because it makes your server request pages. It refuses every request your `isAuthorized` does not allow.

### Bot probe (optional)

The bot probe checks whether your firewall or CDN lets AI crawlers through. A browser cannot send a crawler user agent, so a route on your server does it:

```ts
// app/api/geo/bot-probe/route.ts
import { createBotProbeHandler } from 'paul-geo-analyzer/server';
import { getUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export const GET = createBotProbeHandler({
  origin: () => process.env.NEXT_PUBLIC_SITE_URL,
  isAuthorized: async () => Boolean(await getUser()),
});
```

`isAuthorized` receives the request, so a site that keeps its session in a cookie can check it there. Only `true` lets the probe run; anything else answers 401. In Astro, for example:

```ts
// src/pages/api/geo/bot-probe.ts
import type { APIRoute } from 'astro';
import { createBotProbeHandler } from 'paul-geo-analyzer/server';
import { isAuthenticated } from '../../../lib/admin-auth';

export const prerender = false;

const handler = createBotProbeHandler({
  origin: () => 'https://www.example.com',
  isAuthorized: (request) => isAuthenticated(request),
});

export const GET: APIRoute = ({ request }) => handler(request);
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
| `variant` | `toolbar` (`floating` with `mountGeo`) | `toolbar`: round icon button for a dark toolbar; `floating`: labelled button fixed at the bottom right |
| `path` | from the router or `window.location` | Path of the current page, for hosts with their own router |
| `target` | new element in `<body>` | `mountGeo()` / `loadGeoWhen()` only: element to render into |
| `id`, `label` | `geo-analysis`, localized title | `geoSmartAction()` only |

`createBotProbeHandler()` also takes `timeoutMs` (default 10 000) and `cacheTtlMs` (default 60 000).

## Versioning

The package version is the extension's version. Scores can change between versions when a rule is added or corrected, so pin the version if you compare results over time.

## Release

A release tag `vX.Y.Z` on GitHub publishes the package: `.github/workflows/publish-npm.yml` checks that the tag matches the versions in `package.json`, `manifest.json` and `packages/nextjs/package.json`, builds, tests and publishes with npm Trusted Publishing (no token).

## License

MIT
