// The way from a brand to a report, in four steps, and what each step still
// lacks. One list for the navigation, the overview and the step pages, so
// that every screen names the same next thing.
import { appAgreement, claimsOf, daysOf, type VisibilityConfig, type VisibilitySnapshot } from '@core/visibility';
import { plural } from './format';

export type StepId = 'setup' | 'measure' | 'review' | 'report';
export type ActionId = 'questions' | 'run' | 'wave' | 'evidence' | 'claims' | 'app' | 'assessment';

export const STEPS: { id: StepId; path: string; label: string; what: string }[] = [
  { id: 'setup', path: '/einstellungen', label: 'Einrichten', what: 'Marke, Zielgruppen, Fragen und Mitbewerber festlegen.' },
  { id: 'measure', path: '/messen', label: 'Messen', what: 'Die Fragen einem KI-Assistenten stellen und die Seiten analysieren.' },
  { id: 'review', path: '/pruefen', label: 'Kontrollieren', what: 'Gegenlesen, was die Antworten behaupten, und die Einschätzung schreiben.' },
  { id: 'report', path: '/abgeben', label: 'Bericht', what: 'Den Kundenbericht öffnen und abgeben.' },
];

export interface Item {
  id: string;
  step: StepId;
  done: boolean;
  title: string;
  text: string;
  action?: ActionId;
  /** Open, but nothing to do about it today. */
  later?: boolean;
}

/** Everything the steps ask for, with its state for this run (or for a brand without one). */
export function itemsOf(config: VisibilityConfig, s: VisibilitySnapshot | null): Item[] {
  const questions = config.prompts.length;
  const items: Item[] = [
    {
      id: 'questions',
      step: 'setup',
      done: questions >= 10,
      title: !questions ? 'Noch keine Fragen' : questions < 10 ? `Erst ${plural(questions, 'Frage', 'Fragen')}` : plural(questions, 'Frage', 'Fragen'),
      text: 'Ab zehn Fragen trägt das Ergebnis. Mehr Fragen zählen stärker als mehr Wiederholungen.',
      action: 'questions',
    },
  ];
  if (!s) {
    items.push({ id: 'run', step: 'measure', done: false, title: 'Noch kein Lauf', text: 'Ein Lauf stellt jede Frage mehrmals, mit Websuche und ohne. Er dauert einige Minuten und kostet pro Antwort.', action: questions ? 'run' : undefined });
    return items;
  }
  const dayList = daysOf(s);
  const days = dayList.length;
  // A wave on the day of the run adds answers, but not a second day.
  const today = days === 1 && dayList[0] === new Date().toISOString().slice(0, 10);
  const claims = claimsOf(s);
  const openClaims = claims.filter((c) => c.review.verdict === 'open').length;
  const agreement = appAgreement(s);
  const crawler = s.evidence?.crawlers ? { open: 'KI-Crawler zugelassen', blocked: 'KI-Crawler eingeschränkt', unknown: 'Zugang für KI-Crawler nicht feststellbar' }[s.evidence.crawlers.status] : null;
  items.push(
    {
      id: 'pages',
      step: 'measure',
      done: Boolean(s.evidence?.pages),
      title: s.evidence?.pages ? `Seiten analysiert${crawler ? `, ${crawler}` : ''}` : 'Seiten noch nicht analysiert',
      text: 'Die Seitenanalyse der eigenen und der stattdessen zitierten Seiten: der Beleg hinter den Empfehlungen und die Grundlage des Massnahmenkatalogs. Kostet fast nichts.',
      action: 'evidence',
    },
    { id: 'answers', step: 'measure', done: s.summary.answers >= 50, title: plural(s.summary.answers, 'Antwort', 'Antworten'), text: 'Ab fünfzig Antworten wird die Bandbreite eng genug für einen Vergleich über die Zeit. Eine Welle fügt dem Lauf weitere Antworten an.', action: 'wave' },
    { id: 'days', step: 'measure', done: days >= 2, title: days === 1 ? 'An einem Tag erhoben' : `An ${days} Tagen erhoben`, text: today ? 'Antworten eines Tages stützen sich auf dieselben Suchergebnisse. Frühestens morgen eine Welle hinzufügen; heute bringt sie dafür nichts.' : 'Antworten eines Tages stützen sich auf dieselben Suchergebnisse. Eine Welle an einem anderen Tag macht sie unabhängiger.', action: today ? undefined : 'wave', later: today },
    {
      id: 'claims',
      step: 'review',
      done: Boolean(s.summary.kinds) && openClaims === 0,
      title: s.summary.kinds ? `${plural(claims.length, 'Aussage', 'Aussagen')} über die Marke, ${openClaims} nicht kontrolliert` : 'Antworten nicht eingestuft',
      text: 'Stimmt, was die Antworten über die Marke behaupten? Falsche Aussagen kommen mit der Richtigstellung in den Bericht.',
      action: 'claims',
    },
    {
      id: 'app',
      step: 'review',
      done: agreement.checked > 0,
      title: agreement.checked ? `Abgleich mit der App: ${agreement.agree} von ${agreement.checked} stimmen überein` : 'Kein Abgleich mit der App',
      text: 'Gemessen wird über die Schnittstelle. Einige Fragen von Hand in der App zu stellen zeigt, ob sie dasselbe sagt.',
      action: 'app',
    },
    { id: 'assessment', step: 'review', done: Boolean(s.assessment?.text), title: s.assessment?.text ? 'Einschätzung geschrieben' : 'Einschätzung fehlt', text: 'Was die Zahlen für diesen Kunden heissen und was zuerst zu tun ist. Steht im Bericht direkt nach der Zusammenfassung.', action: 'assessment' }
  );
  return items;
}

export interface StepState {
  id: StepId;
  /** `locked`: an earlier step has to come first. */
  state: 'done' | 'open' | 'locked';
  open: number;
}

/** The state of the four steps, for the navigation. */
export function stepsOf(config: VisibilityConfig, s: VisibilitySnapshot | null): StepState[] {
  const items = itemsOf(config, s);
  const openIn = (step: StepId) => items.filter((i) => i.step === step && !i.done).length;
  const hasQuestions = config.prompts.length > 0;
  const rest = openIn('setup') + openIn('measure') + openIn('review');
  return [
    { id: 'setup', state: openIn('setup') ? 'open' : 'done', open: openIn('setup') },
    { id: 'measure', state: !hasQuestions ? 'locked' : openIn('measure') ? 'open' : 'done', open: openIn('measure') },
    { id: 'review', state: !s ? 'locked' : openIn('review') ? 'open' : 'done', open: openIn('review') },
    { id: 'report', state: !s ? 'locked' : rest ? 'open' : 'done', open: rest },
  ];
}

/** The first thing still open, in the order of the steps. */
export function nextOf(config: VisibilityConfig, s: VisibilitySnapshot | null): { item: Item; step: number } | null {
  // With a run in hand, more questions are advice for the next run, not the next thing to do.
  const item = itemsOf(config, s).find((i) => !i.done && !i.later && !(s && i.id === 'questions'));
  return item ? { item, step: STEPS.findIndex((x) => x.id === item.step) + 1 } : null;
}
