# paul-geo-nextjs

Die GEO-Analyse des Paul AI GEO Analyzer als Button in der Redaktions-Toolbar eines Next.js-Frontends, zum Beispiel neben den NodeHive Smart Actions. Der Button zeigt mit einer Ampel, wie gut KI-Suchsysteme die aktuelle Seite lesen können. Ein Klick öffnet die Auswertung mit Kategorien, Empfehlungen und Markierungen auf der Seite.

Regeln und Oberfläche haben dieselbe Version wie die Extension. Ein Update der Regeln ist damit auch ein Update dieses Pakets.

## Einbinden

```bash
npm install paul-geo-nextjs
```

Voraussetzungen: Next.js ab 15 und React ab 19. Tailwind oder anderes CSS-Setup braucht es nicht. Die Styles sind vorgebaut und tragen das Präfix `geo:`.

### 1. Smart Action

```tsx
// smart-actions.tsx (Server-Komponente)
import { insertAfter, SmartActionsButton } from '@nodehive/nextjs/smart-actions/server';
import { geoSmartAction } from 'paul-geo-nextjs';

<SmartActionsButton
  actions={(defaults) =>
    insertAfter(
      defaults,
      'backend-edit',
      geoSmartAction({
        editorLocale, // de | fr | it | en
        contentVersion: entity?.data?.changed, // nach dem Speichern neu prüfen
        published: entity?.data?.status !== false, // Entwurf: öffentliche Checks auslassen
      })
    )
  }
/>
```

Ohne NodeHive lässt sich die Komponente direkt einsetzen: `import { GeoAction } from 'paul-geo-nextjs/client'`. Die Props sind dieselben.

### 2. Bot-Probe

Die Bot-Probe prüft, ob die Firewall bzw. das CDN KI-Crawler durchlässt. Ein Browser kann keinen Crawler-User-Agent senden, deshalb übernimmt das eine Route auf dem Server:

```ts
// app/api/geo/bot-probe/route.ts
import { createBotProbeHandler } from 'paul-geo-nextjs/server';
import { getUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export const GET = createBotProbeHandler({
  origin: () => process.env.NEXT_PUBLIC_FRONTEND_BASE_URL,
  isAuthorized: async () => Boolean(await getUser()),
});
```

Die Route ruft nur Pfade der eigenen Site ab und nur für eingeloggte Redaktoren. Die vier Crawler-Abrufe laufen parallel (Timeout 10 s). Pro Pfad gilt ein Ergebnis 60 s lang. «Neu analysieren» umgeht diesen Cache.

## Optionen

| Option | Standard | |
| --- | --- | --- |
| `editorLocale` | – | Sprache der Texte: `de`, `fr`, `it`, `en`, sonst `de` |
| `contentVersion` | – | Ändert sich der Wert, wird neu analysiert (z. B. Änderungsdatum) |
| `published` | `true` | `false` lässt Crawler-Ansicht, Bot-Probe, Sitemap und Indexierung aus |
| `probeEndpoint` | `/api/geo/bot-probe` | Route der Bot-Probe; `null` schaltet sie ab |
| `signedInView` | `true` | Robots-Angaben aus einem anonymen Abruf nehmen, weil Redaktoren oft eine `noindex`-Ansicht sehen |
| `ignoreSelector` | – | Weitere UI des Hosts, die nicht als Seiteninhalt zählt |
| `id`, `label` | `geo-analysis`, Titel | Nur `geoSmartAction` |

## Release

Im Extension-Repo:

```bash
npm version <patch|minor|major>   # Version der Extension = Version des Pakets
cd packages/nextjs
npm publish                        # prüft Typen, testet, baut und veröffentlicht
```

In den Kunden-Frontends dann `npm install paul-geo-nextjs@latest`, committen und deployen.
