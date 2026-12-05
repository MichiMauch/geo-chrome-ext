// Labels of the toolbar integration itself; everything about the analysis
// comes translated from geo-core.
const labels = {
  de: {
    title: 'KI-Sichtbarkeit',
    close: 'Schliessen',
    reanalyze: 'Neu analysieren',
    categories: 'Kategorien',
    analyzedAt: 'Analysiert am {date}',
    draftHint:
      'Diese Seite ist noch nicht veröffentlicht. Was die öffentliche Seite braucht, ist ausgelassen: KI-Crawler-Ansicht, Bot-Zugriff, Sitemap und Indexierung.',
    sinceLastChange: '{delta} seit der letzten Änderung',
    previousScore: 'Vorher {score} ({date})',
  },
  fr: {
    title: 'Visibilité IA',
    close: 'Fermer',
    reanalyze: 'Analyser à nouveau',
    categories: 'Catégories',
    analyzedAt: 'Analysé le {date}',
    draftHint:
      'Cette page n’est pas encore publiée. Ce qui nécessite la page publique est omis : vue des robots IA, accès des robots, sitemap et indexation.',
    sinceLastChange: '{delta} depuis la dernière modification',
    previousScore: 'Avant {score} ({date})',
  },
  it: {
    title: 'Visibilità IA',
    close: 'Chiudi',
    reanalyze: 'Analizza di nuovo',
    categories: 'Categorie',
    analyzedAt: 'Analizzato il {date}',
    draftHint:
      'Questa pagina non è ancora pubblicata. Ciò che richiede la pagina pubblica è omesso: vista dei crawler IA, accesso dei bot, sitemap e indicizzazione.',
    sinceLastChange: '{delta} dall’ultima modifica',
    previousScore: 'Prima {score} ({date})',
  },
  en: {
    title: 'AI visibility',
    close: 'Close',
    reanalyze: 'Analyze again',
    categories: 'Categories',
    analyzedAt: 'Analyzed on {date}',
    draftHint:
      'This page is not published yet. Checks that need the public page are left out: AI crawler view, bot access, sitemap and indexing.',
    sinceLastChange: '{delta} since the last change',
    previousScore: 'Before {score} ({date})',
  },
};

export type GeoLabels = (typeof labels)['de'];

export const geoLabels = (lang: string): GeoLabels =>
  labels[lang as keyof typeof labels] ?? labels.de;
