// The report a customer receives: one visibility run, read for them.
//
// The working report (visibility-report.ts) shows the data. This one explains
// it: what stands out, where the brand is missing, and what to do about it.
// Every sentence is derived from the run by fixed rules — no model writes
// here, so nothing in a report we sell is made up. The one free text is the
// assessment, and a person of ours writes it.
//
// Every share comes with the range it could lie in, and a change against the
// last run is called a change only when it is larger than that range.
//
// Look: NETNODE corporate design (Poppins, sky palette, square corners, no
// shadows, dark card heads, a full stop after eyebrows and headings). Small
// text in the accent colour uses sky-700 instead of the CI's sky-600, which
// falls short of the 4.5:1 contrast on white and sky-50.
import poppins from './assets/poppins-inline';
import { escapeHtml } from './html-base';
import { MARKDOWN_CSS, renderMarkdown } from './markdown';
import { translations } from '../src/utils/i18n';
import { EFFORT, measuresOf, OWNER } from './visibility-evidence';
import {
  appAgreement,
  audiencesOf,
  changeOf,
  claimsOf,
  daysOf,
  duplicatePages,
  hostOf,
  intervalFor,
  modelsOf,
  ownPagesOf,
  ownsHost,
  percent,
  sourceGroupsOf,
  sourceKindLabel,
  sourceKindOf,
  topicsOf,
  type Evidence,
  type Interval,
  type Metric,
  type PageCheck,
  type PromptResult,
  type SourceRef,
  type VisibilitySnapshot,
} from './visibility';

export interface ClientReportOptions {
  /** The run before this one; shown as change when questions and model match. */
  previous?: VisibilitySnapshot;
}

const SENDER = {
  name: 'NETNODE AG',
  lines: ['Hirschengraben 43', '6003 Luzern', '041 450 10 66', 'info@netnode.ch'],
};

const MODEL_NAMES: Record<string, string> = {
  'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-haiku-5-5': 'Claude Haiku 5.5',
  'claude-fable-5-2': 'Claude Fable 5.2',
  'gpt-6-luna': 'GPT-6 Luna (OpenAI)',
  'gpt-6.2-sol': 'GPT-6.2 Sol (OpenAI)',
  'gpt-6.3-astra': 'GPT-6.3 Astra (OpenAI)',
};
const modelName = (id: string) => MODEL_NAMES[id] ?? id;

const e = escapeHtml;
const pct = (n: number | null) => (n === null ? '–' : `${n} %`);
const date = (iso: string) => new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const quote = (s: string) => `«${e(s)}»`;

type Status = 'strong' | 'partial' | 'gap';
const statusOf = (p: { mentioned: number; answered: number }): Status => (p.mentioned === p.answered ? 'strong' : p.mentioned === 0 ? 'gap' : 'partial');
const STATUS_LABEL: Record<Status, string> = { strong: 'Immer genannt', partial: 'Teilweise genannt', gap: 'Nie genannt' };

const label = (id: string) => translations.de[id] ?? id;
const dayText = (day: string) => new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

export interface Recommendation {
  key: 'crawlers' | 'missing' | 'uncited' | 'unstable' | 'third-party' | 'negative' | 'facts' | 'recall' | 'sources' | 'hold';
  title: string;
  text: string;
  prompts: PromptResult[];
  links: SourceRef[];
  /** Page comparisons that back the recommendation. */
  evidence: Evidence['comparisons'];
  /** Further lines, e.g. the statements to correct. */
  items: string[];
}

function topRefs(prompts: PromptResult[], pick: (p: PromptResult) => SourceRef[], limit: number): SourceRef[] {
  const counts = new Map<string, { ref: SourceRef; n: number }>();
  for (const p of prompts) {
    for (const ref of pick(p)) {
      const hit = counts.get(ref.url) ?? { ref, n: 0 };
      hit.n++;
      counts.set(ref.url, hit);
    }
  }
  return [...counts.values()].sort((a, b) => b.n - a.n).slice(0, limit).map((c) => c.ref);
}

/**
 * What to do, from where the brand drops out on the way into an answer:
 * shut out as a crawler, not found by the search, found but not cited, cited
 * but not named every time, or named only on the strength of other people's
 * pages. Where pages were analysed, the comparison stands next to the advice.
 */
export function recommendationsOf(s: VisibilitySnapshot): Recommendation[] {
  const brand = s.brand.name;
  const answered = s.prompts.filter((p) => p.answered > 0);
  const hasDomains = (s.brand.domains ?? []).length > 0;
  const own = (ref: SourceRef) => ownsHost(s.brand, hostOf(ref.url));
  const recs: Recommendation[] = [];
  const add = (rec: Pick<Recommendation, 'key' | 'title' | 'text'> & Partial<Recommendation>) => {
    const prompts = rec.prompts ?? [];
    const ids = new Set(prompts.map((p) => p.id));
    recs.push({ prompts, links: [], items: [], evidence: (s.evidence?.comparisons ?? []).filter((c) => ids.has(c.promptId) && (c.own || c.others.length)), ...rec });
  };

  if (s.evidence?.crawlers?.status === 'blocked') {
    add({
      key: 'crawlers',
      title: 'KI-Crawler zulassen',
      text: `Die Website von ${brand} weist Crawler von KI-Assistenten ab. Solange das so ist, können ihre Seiten nicht als Quelle dienen, und alle weiteren Massnahmen greifen nicht. Das ist der erste Schritt.`,
      items: s.evidence.crawlers.findings.map((key) => translations.de[`rec_${key}`] ?? key),
    });
  }

  if (hasDomains) {
    const missing = answered.filter((p) => statusOf(p) !== 'strong' && p.retrieved === 0);
    if (missing.length) {
      add({
        key: 'missing',
        title: 'Inhalte zu diesen Fragen aufbauen',
        text: `Bei ${missing.length === 1 ? 'dieser Frage' : 'diesen Fragen'} stand keine Seite von ${brand} in den Suchergebnissen des Assistenten. Entweder gibt es zum Thema keine eigene Seite, oder sie wird für diese Formulierung nicht gefunden. Wir empfehlen pro Frage eine Seite, die das Thema im Titel aufnimmt und die Frage in den ersten Sätzen beantwortet. Die folgenden Seiten wurden stattdessen zitiert und zeigen, was der Assistent als Quelle akzeptiert.`,
        prompts: missing,
        links: topRefs(missing, (p) => p.answers.flatMap((a) => (a.cited ?? []).filter((c) => !own(c))), 5),
      });
    }
    const uncited = answered.filter((p) => statusOf(p) !== 'strong' && p.retrieved > 0 && p.cited === 0);
    if (uncited.length) {
      add({
        key: 'uncited',
        title: 'Gefundene Seiten zitierfähig machen',
        text: `Hier hat der Assistent eine Seite von ${brand} gefunden, sie aber nicht als Quelle verwendet. Meist fehlen Aussagen, die für sich allein stehen können: eine kurze Antwort am Anfang, Zahlen mit Quelle, eine klare Definition.`,
        prompts: uncited,
        links: topRefs(uncited, (p) => p.answers.flatMap((a) => (a.retrieved ?? []).filter(own)), 5),
      });
    }
    const unstable = answered.filter((p) => statusOf(p) === 'partial' && p.cited > 0);
    if (unstable.length) {
      add({
        key: 'unstable',
        title: 'Nennung festigen',
        text: `${brand} wird hier zitiert, aber nicht in jeder Antwort genannt. Die Seite trägt zur Antwort bei, ohne dass die Marke als Absender hängen bleibt. Es hilft, wenn der Name im Titel, in der ersten Aussage und bei den wichtigsten Zahlen steht, statt nur im Seitenkopf.`,
        prompts: unstable,
        links: topRefs(unstable, (p) => p.answers.flatMap((a) => (a.cited ?? []).filter(own)), 5),
      });
    }
    const thirdParty = answered.filter((p) => p.mentioned > 0 && p.cited === 0);
    if (thirdParty.length) {
      add({
        key: 'third-party',
        title: 'Eigene Quellen stärken',
        text: `${brand} wird hier genannt, aber die Antwort stützt sich auf Seiten von Dritten. Was der Assistent über die Marke sagt, bestimmen damit andere. Eine eigene Seite zum Thema, die gefunden und zitiert wird, gibt die Darstellung zurück in die eigene Hand.`,
        prompts: thirdParty,
      });
    }
  }

  const negative = answered.filter((p) => (p.kinds?.negative ?? 0) > 0);
  if (negative.length) {
    add({
      key: 'negative',
      title: 'Kritische Darstellung prüfen',
      text: `In ${negative.length === 1 ? 'dieser Frage' : 'diesen Fragen'} stellt mindestens eine Antwort ${brand} kritisch dar oder rät ab. Die Antworten im Anhang zeigen, worauf sich das stützt. Trifft die Kritik nicht zu, gehört die Richtigstellung auf die eigene Seite und an die zitierte Quelle; trifft sie zu, ist sie ein Hinweis für das Angebot selbst.`,
      prompts: negative,
    });
  }

  const wrong = claimsOf(s).filter((c) => c.review.verdict === 'false');
  if (wrong.length) {
    add({
      key: 'facts',
      title: 'Falsche Aussagen richtigstellen',
      text: `Die Antworten enthalten Aussagen über ${brand}, die nicht stimmen. Ein Assistent übernimmt, was er auf den zitierten Seiten liest. Die richtigen Angaben sollten deshalb auf der eigenen Website klar und an einer Stelle stehen, und veraltete Einträge bei Dritten sollten korrigiert werden.`,
      items: wrong.map((c) => `${c.text}${c.review.note ? ` (${c.review.note})` : ''}`),
    });
  }

  const search = intervalFor(s, 'mentioned');
  const recall = intervalFor(s, 'recall');
  if (search && recall && changeOf(search, recall).clear && search.share > recall.share) {
    add({
      key: 'recall',
      title: 'Bekanntheit jenseits der Suche aufbauen',
      text: `Mit Websuche nennen ${search.share} % der Antworten ${brand}, ohne Suche nur ${recall.share} %. Die Sichtbarkeit hängt damit an den Suchergebnissen des Tages. Was ein Modell von sich aus weiss, stammt aus vielen unabhängigen Erwähnungen: Fachmedien, Verzeichnisse, Wikipedia, Beiträge Dritter. Dort lohnt sich Präsenz, auch wenn sie erst mit einer nächsten Modellgeneration wirkt.`,
    });
  }

  const others = s.domains.filter((d) => d.owner !== brand && d.cited > 0).slice(0, 5);
  if (others.length && s.summary.answers > 0) {
    add({
      key: 'sources',
      title: 'Präsenz in den meistzitierten Quellen prüfen',
      text: `Diese Seiten prägen die Antworten am stärksten: ${others.map((d) => `${d.domain} (${d.cited} von ${s.summary.answers} Antworten${d.owner ? `, ${d.owner}` : ''})`).join(', ')}. Wo ${brand} dort fehlt oder nur am Rand vorkommt, lohnt sich ein Eintrag, ein Fachbeitrag oder eine Richtigstellung.`,
    });
  }

  if (!recs.some((r) => r.key !== 'sources')) {
    recs.unshift({
      key: 'hold',
      title: 'Stand halten',
      text: `${brand} wird bei allen Fragen genannt${hasDomains ? ' und zitiert' : ''}. Wir empfehlen, die Messung regelmässig zu wiederholen, damit ein Rückgang früh auffällt, und die Fragen schrittweise auf weitere Themen auszuweiten.`,
      prompts: [],
      links: [],
      evidence: [],
      items: [],
    });
  }
  return recs;
}

/** Why two runs cannot be compared, or null when they can: same questions, same model. */
export function comparability(a: VisibilitySnapshot, b: VisibilitySnapshot): 'model' | 'questions' | null {
  const ids = (s: VisibilitySnapshot) => s.prompts.map((p) => `${p.id}:${p.text}`).sort().join('|');
  return a.engine.model !== b.engine.model ? 'model' : ids(a) !== ids(b) ? 'questions' : null;
}
export const comparable = (a: VisibilitySnapshot, b: VisibilitySnapshot): boolean => comparability(a, b) === null;

/** The run in a few sentences, most important first. */
export function summaryOf(s: VisibilitySnapshot, previous?: VisibilitySnapshot): string[] {
  const brand = s.brand.name;
  const { summary } = s;
  const lines: string[] = [];
  const answered = s.prompts.filter((p) => p.answered > 0);
  const now = intervalFor(s, 'mentioned');
  if (summary.answers === 0 || summary.visibility === null || !now) return ['Dieser Lauf hat keine auswertbare Antwort geliefert.'];

  lines.push(`${brand} wird in ${summary.visibility} % der Antworten genannt (${summary.mentions[brand]} von ${summary.answers}). Weil Antworten schwanken, liegt der wahre Wert mit hoher Sicherheit zwischen ${now.low} und ${now.high} %.`);

  if (previous) {
    const why = comparability(s, previous);
    const before = intervalFor(previous, 'mentioned');
    if (why === 'model') {
      lines.push(`Die letzte Messung vom ${date(previous.createdAt)} lief mit einem anderen Modell (${modelName(previous.engine.model)}). Die Werte sind deshalb nicht vergleichbar.`);
    } else if (why === 'questions') {
      lines.push(`Seit der letzten Messung vom ${date(previous.createdAt)} haben sich die Fragen geändert. Die Werte sind deshalb nicht vergleichbar.`);
    } else if (before) {
      const change = changeOf(now, before);
      lines.push(
        change.delta === 0
          ? `Das ist gleich viel wie bei der letzten Messung vom ${date(previous.createdAt)}.`
          : change.clear
            ? `Das sind ${Math.abs(change.delta)} Prozentpunkte ${change.delta > 0 ? 'mehr' : 'weniger'} als bei der letzten Messung vom ${date(previous.createdAt)} (${before.share} %). Der Unterschied ist grösser als die Schwankung der Antworten.`
            : `Bei der letzten Messung vom ${date(previous.createdAt)} waren es ${before.share} %. Der Unterschied von ${Math.abs(change.delta)} Prozentpunkten liegt innerhalb der Schwankung der Antworten und ist noch keine Veränderung.`
      );
    }
  }

  if (s.competitors.length) {
    const ranking = Object.entries(summary.mentions).sort((a, b) => b[1] - a[1]);
    const ownCount = summary.mentions[brand];
    const ahead = ranking.filter(([name, n]) => name !== brand && n > ownCount);
    const [topName, topCount] = ranking.find(([name]) => name !== brand) ?? ['', 0];
    if (ahead.length === 0) {
      lines.push(topCount > 0 ? `Damit liegt die Marke vor allen beobachteten Mitbewerbern; am nächsten kommt ${topName} mit ${percent(topCount, summary.answers)} %.` : 'Keiner der beobachteten Mitbewerber wurde in den Antworten genannt.');
    } else {
      lines.push(`Häufiger genannt ${ahead.length === 1 ? 'wird' : 'werden'} ${ahead.map(([name, n]) => `${name} (${percent(n, summary.answers)} %)`).join(', ')}.`);
    }
  }

  const strong = answered.filter((p) => statusOf(p) === 'strong').length;
  const gaps = answered.filter((p) => statusOf(p) === 'gap');
  if (answered.length > 1) {
    lines.push(`Bei ${strong} von ${plural(answered.length, 'Frage', 'Fragen')} nennt jede Antwort die Marke${gaps.length ? `, bei ${gaps.length} keine einzige` : ''}.`);
  }
  if (summary.kinds) {
    const named = summary.kinds.recommended + summary.kinds.mentioned + summary.kinds.negative;
    lines.push(`Wo ${brand} genannt wird, ist es in ${summary.kinds.recommended} von ${plural(named, 'Antwort', 'Antworten')} eine Empfehlung${summary.kinds.negative ? ` und in ${summary.kinds.negative} eine kritische Darstellung` : ''}.`);
  }
  if ((s.brand.domains ?? []).length) {
    lines.push(
      summary.cited === 0
        ? `Keine Antwort verwendet eine Seite von ${brand} als Quelle.`
        : `In ${summary.cited} % der Antworten dient eine Seite von ${brand} als Quelle; in ${summary.retrieved} % stand eine in den Suchergebnissen.`
    );
  }
  if (summary.recall && summary.recall.visibility !== null) {
    lines.push(`Ohne Websuche, also aus dem, was das Modell von sich aus weiss, nennen ${summary.recall.visibility} % der Antworten die Marke.`);
  }
  return lines;
}

const CSS = `
${poppins}
* { margin: 0; padding: 0; box-sizing: border-box; }
:root { --ground: #f0f9ff; --card: #ffffff; --soft: #e0f2fe; --text: #1e293b; --dark: #082f49; --light: #38bdf8; --accent: #0284c7; --accent-text: #0369a1; --quiet: #475569; color-scheme: light; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: 'Poppins', system-ui, sans-serif; font-size: 15px; line-height: 1.6; color: var(--text); background: var(--ground); -webkit-font-smoothing: antialiased; }
a { color: var(--accent-text); text-decoration: none; word-break: break-word; }
a:hover { text-decoration: underline; }
.wrap { max-width: 980px; margin: 0 auto; padding: 0 28px; }
.cover { background: var(--dark); color: #fff; padding: 44px 0 64px; }
.cover .top { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 72px; }
.mark { font-weight: 600; font-size: 20px; letter-spacing: 0.04em; }
.mark span { color: var(--light); }
.eyebrow { font-size: 13px; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase; color: var(--accent-text); margin-bottom: 8px; }
.cover .eyebrow { color: var(--light); }
.cover h1 { font-size: 56px; font-weight: 600; line-height: 1.08; letter-spacing: -0.02em; margin-bottom: 20px; overflow-wrap: anywhere; }
.cover .meta { font-size: 15px; color: #bae6fd; }
button.print { font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; color: var(--dark); background: var(--light); border: 0; border-radius: 0; padding: 9px 16px; }
button.print:hover { background: #7dd3fc; }
button.print:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
section { padding: 56px 0 0; }
section:last-of-type { padding-bottom: 64px; }
h2 { font-size: 30px; font-weight: 600; line-height: 1.2; letter-spacing: -0.01em; margin-bottom: 18px; }
.lead { font-size: 17px; max-width: 760px; }
.lead p + p { margin-top: 10px; }
.note { margin-top: 18px; padding: 14px 18px; background: var(--soft); font-size: 14px; max-width: 760px; }
.gapgrid { display: grid; gap: 1px; background: var(--soft); }
.kpis { grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); }
.kpi { background: var(--card); padding: 24px; }
.kpi .v { font-size: 44px; font-weight: 600; line-height: 1.1; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.kpi .l { font-weight: 600; margin-top: 6px; }
.kpi .d { font-size: 13px; color: var(--quiet); margin-top: 2px; }
.kpi .range { font-size: 13px; font-weight: 500; margin-top: 8px; }
.kpi .delta { font-size: 13px; font-weight: 500; color: var(--accent-text); margin-top: 4px; }
.kpi .delta.calm { color: var(--quiet); }
.prose { background: var(--card); padding: 24px; max-width: 760px; }
.prose p + p { margin-top: 10px; }
.prose .by { font-size: 13px; color: var(--quiet); margin-top: 14px; }
h3.sub2 { font-size: 17px; font-weight: 600; margin: 26px 0 10px; }
tr.topic td { background: var(--soft); font-weight: 600; font-size: 13px; padding: 8px 16px; border-top: 0; }
.bar .fill.found { background: repeating-linear-gradient(135deg, rgba(30,41,59,0.28) 0 4px, rgba(30,41,59,0.12) 4px 8px); }
.evi { margin-top: 14px; border-top: 1px solid var(--soft); padding-top: 12px; font-size: 14px; }
.evi + .evi { margin-top: 12px; }
.evi .q { font-weight: 600; }
.evi table { margin-top: 8px; font-size: 13px; table-layout: fixed; }
.evi th:first-child { width: 36%; }
.evi th:nth-child(2) { width: 13%; }
.evi th:nth-child(3) { width: 17%; }
.evi td, .evi th { padding: 7px 10px; }
.evi th { background: var(--soft); color: var(--text); }
.toggle { font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; color: #fff; background: var(--dark); border: 0; border-radius: 0; padding: 9px 16px; margin-bottom: 14px; }
.toggle:hover { background: #0c4a6e; }
.toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.small { font-size: 13px; color: var(--quiet); }
.card { background: var(--card); }
.card > header { background: var(--dark); color: #fff; padding: 14px 24px; font-weight: 500; }
.card > .body { padding: 22px 24px; }
.bar { display: grid; grid-template-columns: minmax(120px, 220px) 1fr 56px; gap: 14px; align-items: center; }
.bar + .bar { margin-top: 12px; }
.bar .own { font-weight: 600; }
.bar .track { height: 12px; background: var(--ground); }
.bar .fill { height: 100%; background: rgba(30,41,59,0.28); }
.bar .fill.own { background: var(--accent); }
.bar .n { text-align: right; font-weight: 500; font-variant-numeric: tabular-nums; }
table { width: 100%; border-collapse: collapse; background: var(--card); }
th { background: var(--dark); color: #fff; text-align: left; font-weight: 500; font-size: 13px; padding: 12px 16px; }
td { padding: 14px 16px; border-top: 1px solid var(--soft); vertical-align: top; }
th.num, td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
td .also { font-size: 13px; color: var(--quiet); margin-top: 4px; }
td .quiet { color: var(--quiet); font-weight: 400; }
table.own td:first-child, table.measures td:last-child { overflow-wrap: anywhere; }
table.measures { table-layout: fixed; }
table.measures th:nth-child(1) { width: 90px; }
table.measures th:nth-child(3), table.measures th:nth-child(4) { width: 100px; }
table.measures th:nth-child(5) { width: 30%; }
@media (max-width: 720px) { table.measures { min-width: 640px; } }
table.measures td { font-size: 14px; }
.prio { display: inline-block; padding: 2px 8px; font-size: 12px; font-weight: 600; background: var(--soft); color: var(--text); }
.prio.p1 { background: var(--dark); color: #fff; }
.bar.kind { grid-template-columns: minmax(160px, 300px) 1fr 56px; }
.bar.kind small { display: block; font-size: 12px; color: var(--quiet); font-weight: 400; overflow-wrap: anywhere; }
.tag { display: inline-block; font-size: 12px; font-weight: 600; padding: 3px 10px; white-space: nowrap; }
.tag.strong { background: var(--accent-text); color: #fff; }
.tag.partial { background: var(--soft); color: var(--dark); }
.tag.gap { background: var(--dark); color: #fff; }
.scroll { overflow-x: auto; }
.recs { counter-reset: rec; }
.rec { background: var(--card); padding: 24px; display: grid; grid-template-columns: 56px 1fr; gap: 0 12px; }
.rec::before { counter-increment: rec; content: counter(rec); font-size: 36px; font-weight: 600; line-height: 1; color: var(--accent); }
.rec h3 { font-size: 19px; font-weight: 600; margin-bottom: 8px; }
.rec ul { margin: 12px 0 0; padding-left: 18px; font-size: 14px; }
.rec li + li { margin-top: 4px; }
.rec .sub { font-size: 13px; font-weight: 600; margin-top: 14px; }
.method { columns: 2; column-gap: 40px; font-size: 14px; }
.method p { break-inside: avoid; margin-bottom: 12px; }
.method strong { font-weight: 600; }
details { background: var(--card); padding: 16px 24px; }
details summary { cursor: pointer; font-weight: 500; }
details summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
details .answer { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--soft); font-size: 14px; }
details .answer .head { font-weight: 600; margin-bottom: 6px; }
${MARKDOWN_CSS}
.md th { background: var(--soft); color: var(--text); }
.md td { border-top: 1px solid var(--soft); }
footer { background: var(--dark); color: #bae6fd; font-size: 13px; padding: 28px 0; }
footer .wrap { display: flex; flex-wrap: wrap; gap: 6px 22px; justify-content: space-between; }
footer strong { color: #fff; font-weight: 600; }
@media (max-width: 720px) {
  .cover h1 { font-size: 38px; }
  .cover .top { margin-bottom: 44px; }
  h2 { font-size: 24px; }
  .method { columns: 1; }
  .rec { grid-template-columns: 1fr; }
  .rec::before { margin-bottom: 8px; }
  .bar, .bar.kind { grid-template-columns: 110px 1fr 48px; gap: 10px; }
}
@page { size: A4; margin: 16mm 14mm; }
@media print {
  body { font-size: 11pt; background: #fff; }
  .wrap { max-width: none; padding: 0; }
  .noprint { display: none !important; }
  .cover { padding: 14mm 12mm 18mm; margin-bottom: 4mm; }
  .cover .top { margin-bottom: 60mm; }
  section { padding-top: 10mm; }
  .head { break-inside: avoid; break-after: avoid; }
  /* A grid's backdrop shows as a coloured block where a row moves to the next page: separate the cells with space instead. */
  .gapgrid { background: none; gap: 3mm; }
  .kpis { grid-template-columns: repeat(var(--n, 4), 1fr); }
  .kpi { padding: 5mm 4mm; border: 1px solid var(--soft); }
  .kpi .v { font-size: 26pt; }
  .rec, .card { border: 1px solid var(--soft); }
  .kpis[style*="--n:5"] .v { font-size: 19pt; }
  .kpi, tr, .bar, .card, .note, .evi, .prose { break-inside: avoid; }
  .prose { border: 1px solid var(--soft); max-width: none; }
  details { border: 1px solid var(--soft); padding: 4mm; }
  details .answer { font-size: 8.5pt; line-height: 1.45; }
  details summary { list-style: none; }
  .scroll { overflow: visible; }
  tr.topic { break-after: avoid; }
  /* Fixed widths: left to itself the browser gives the question a fifth of the line. */
  table.questions { table-layout: fixed; }
  table.questions th:first-child { width: 38%; }
  table.questions th:nth-child(2) { width: 20%; }
  table.questions th.num { padding-left: 4px; padding-right: 8px; white-space: normal; }
  table.measures, table.own { table-layout: fixed; }
  table.measures th:nth-child(1), table.measures th:nth-child(3), table.measures th:nth-child(4) { width: 11%; }
  table.measures th:nth-child(5) { width: 30%; }
  table.own th:first-child { width: 42%; }
  table.own th.num, table.measures th { padding-left: 8px; padding-right: 8px; white-space: normal; }
  table.measures td, table.own td { padding-left: 8px; padding-right: 8px; }
  .method { columns: 1; }
  footer { margin-top: 12mm; padding: 6mm 12mm; }
}
`;

function kpi(value: string, name: string, text: string, range: string, delta: { text: string; clear: boolean } | null): string {
  return `<div class="kpi"><div class="v">${value}</div><div class="l">${name}</div><div class="d">${text}</div>${range ? `<div class="range">${range}</div>` : ''}${delta ? `<div class="delta${delta.clear ? '' : ' calm'}">${delta.text}</div>` : ''}</div>`;
}

const pageLink = (page: PageCheck) => `<a href="${e(page.url)}" rel="noopener nofollow">${e(hostOf(page.url) ?? page.url)}${e(new URL(page.url).pathname.replace(/\/$/, '').slice(0, 48))}</a>`;

/** The page comparison behind a recommendation: what the cited page meets and the own one does not. */
function evidenceBlock(s: VisibilitySnapshot, comparison: Evidence['comparisons'][number]): string {
  const prompt = s.prompts.find((p) => p.id === comparison.promptId);
  const { own, others } = comparison;
  const score = (page: PageCheck) => (page.status === 'ok' ? `${Math.round(page.score ?? 0)} von 100` : 'nicht abrufbar');
  const rows = [
    own ? `<tr><td>${pageLink(own)}</td><td>${e(s.brand.name)}</td><td class="num">${score(own)}</td><td>–</td></tr>` : `<tr><td colspan="4">Der Assistent hat zu dieser Frage keine Seite von ${e(s.brand.name)} gefunden.</td></tr>`,
    ...others.map((other) => {
      const gaps = own?.status === 'ok' && other.status === 'ok' ? Object.entries(other.checks ?? {}).filter(([id, met]) => met && own.checks?.[id] === false).map(([id]) => label(id)) : [];
      return `<tr><td>${pageLink(other)}</td><td>zitiert</td><td class="num">${score(other)}</td><td>${gaps.length ? e(gaps.slice(0, 6).join(', ')) : own ? 'kein Kriterium, das der eigenen Seite fehlt' : '–'}</td></tr>`;
    }),
  ].join('');
  return `<div class="evi"><p class="q">${e(prompt?.text ?? '')}</p><table><tr><th>Seite</th><th></th><th class="num">Seitenanalyse</th><th>Erfüllt, was der eigenen Seite fehlt</th></tr>${rows}</table></div>`;
}

export function generateClientReport(s: VisibilitySnapshot, options: ClientReportOptions = {}): string {
  const brand = e(s.brand.name);
  const { summary } = s;
  const previous = options.previous && comparable(s, options.previous) ? options.previous : undefined;
  const hasDomains = (s.brand.domains ?? []).length > 0;
  const answered = s.prompts.filter((p) => p.answered > 0);
  const days = daysOf(s);
  const hasRecall = Boolean(summary.recall?.answers);

  const range = (i: Interval | null) => (i ? `Bandbreite ${i.low}–${i.high} %` : '');
  const delta = (metric: Metric): { text: string; clear: boolean } | null => {
    const now = intervalFor(s, metric);
    const before = previous ? intervalFor(previous, metric) : null;
    if (!now || !before) return null;
    const change = changeOf(now, before);
    if (change.delta === 0) return { text: 'unverändert seit der letzten Messung', clear: false };
    const points = `${change.delta > 0 ? '+' : '−'}${Math.abs(change.delta)} Punkte`;
    return change.clear ? { text: `${points} seit der letzten Messung`, clear: true } : { text: `${points}, innerhalb der Schwankung`, clear: false };
  };
  const shareDelta = (): { text: string; clear: boolean } | null => {
    if (!previous || summary.shareOfVoice === null || previous.summary.shareOfVoice === null) return null;
    const d = summary.shareOfVoice - previous.summary.shareOfVoice;
    return { text: d === 0 ? 'unverändert seit der letzten Messung' : `${d > 0 ? '+' : '−'}${Math.abs(d)} Punkte seit der letzten Messung`, clear: false };
  };

  const kpiList = [
    kpi(pct(summary.visibility), 'Genannt', `Antworten, die ${brand} nennen`, range(intervalFor(s, 'mentioned')), delta('mentioned')),
    hasDomains ? kpi(pct(summary.cited), 'Zitiert', 'Antworten mit einer eigenen Seite als Quelle', range(intervalFor(s, 'cited')), delta('cited')) : '',
    hasDomains ? kpi(pct(summary.retrieved), 'Gefunden', 'Antworten, bei denen eine eigene Seite in den Suchergebnissen stand', range(intervalFor(s, 'retrieved')), delta('retrieved')) : '',
    hasRecall ? kpi(pct(summary.recall!.visibility), 'Ohne Suche', `Antworten aus dem Wissen des Modells, die ${brand} nennen`, range(intervalFor(s, 'recall')), delta('recall')) : '',
    s.competitors.length ? kpi(pct(summary.shareOfVoice), 'Anteil', 'an allen Nennungen der beobachteten Marken', '', shareDelta()) : '',
  ].filter(Boolean);

  const bar = (name: string, n: number, kind: 'own' | 'tracked' | 'found') => {
    const share = percent(n, summary.answers) ?? 0;
    return `<div class="bar"><span class="${kind === 'own' ? 'own' : ''}">${e(name)}</span><div class="track"><div class="fill${kind === 'own' ? ' own' : kind === 'found' ? ' found' : ''}" style="width:${share}%"></div></div><span class="n">${share} %</span></div>`;
  };
  const bars = Object.entries(summary.mentions)
    .sort((a, b) => b[1] - a[1])
    .map(([name, n]) => bar(name, n, name === s.brand.name ? 'own' : 'tracked'))
    .join('');
  // A name in a single answer may be chance or a misreading; twice is a pattern worth showing a customer.
  const found = (summary.discovered ?? []).filter((d) => d.answers >= 2).slice(0, 6);
  const foundBars = found.map((d) => bar(d.name, d.answers, 'found')).join('');

  const order: Record<Status, number> = { gap: 0, partial: 1, strong: 2 };
  const columns = 3 + (hasDomains ? 2 : 0) + (hasRecall ? 1 : 0);
  const promptRow = (p: PromptResult) => {
    const status = statusOf(p);
    const also = Object.entries(p.competitors)
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([name, n]) => `${e(name)} ${n}/${p.answered}`)
      .join(', ');
    const parts = p.kinds && p.mentioned > 0 ? [p.kinds.recommended ? `empfohlen in ${p.kinds.recommended}` : '', p.kinds.mentioned ? `erwähnt in ${p.kinds.mentioned}` : '', p.kinds.negative ? `kritisch in ${p.kinds.negative}` : ''].filter(Boolean).join(', ') : '';
    const tone = parts ? parts[0].toUpperCase() + parts.slice(1) : '';
    return `<tr><td>${e(p.text)}${tone ? `<div class="also">${tone}</div>` : ''}${also ? `<div class="also">Auch genannt: ${also}</div>` : ''}</td>
<td><span class="tag ${status}">${STATUS_LABEL[status]}</span></td>
<td class="num">${p.mentioned}/${p.answered}</td>${hasDomains ? `<td class="num">${p.cited}/${p.answered}</td><td class="num">${p.retrieved}/${p.answered}</td>` : ''}${hasRecall ? `<td class="num">${p.recall?.answered ? `${p.recall.mentioned}/${p.recall.answered}` : '–'}</td>` : ''}</tr>`;
  };
  const topics = topicsOf(s);
  const grouped = topics.some((topic) => topic.topic);
  const rows = grouped
    ? [...topics]
        .sort((a, b) => a.mentioned / a.answered - b.mentioned / b.answered)
        .map((topic) => `${topic.topic ? `<tr class="topic"><td colspan="${columns}">${e(topic.topic)}: genannt in ${topic.mentioned} von ${topic.answered} Antworten</td></tr>` : ''}${topic.prompts.map(promptRow).join('')}`)
        .join('')
    : [...answered].sort((a, b) => order[statusOf(a)] - order[statusOf(b)]).map(promptRow).join('');

  const recs = recommendationsOf(s)
    .map(
      (r) => `<div class="rec"><div><h3>${e(r.title)}.</h3><p>${e(r.text)}</p>
${r.items.length ? `<ul>${r.items.map((item) => `<li>${e(item)}</li>`).join('')}</ul>` : ''}
${r.prompts.length ? `<p class="sub">Betroffene ${r.prompts.length === 1 ? 'Frage' : 'Fragen'}</p><ul>${r.prompts.map((p) => `<li>${e(p.text)}</li>`).join('')}</ul>` : ''}
${r.links.length ? `<p class="sub">${r.key === 'missing' ? 'Stattdessen zitiert' : 'Seiten von ' + brand}</p><ul>${r.links.map((l) => `<li><a href="${e(l.url)}" rel="noopener nofollow">${e(hostOf(l.url) ?? l.url)}</a>${l.title ? `: ${e(l.title)}` : ''}</li>`).join('')}</ul>` : ''}
${r.evidence.length ? `<p class="sub">Befund auf den Seiten</p>${r.evidence.map((c) => evidenceBlock(s, c)).join('')}` : ''}
</div></div>`
    )
    .join('');

  const sourceRows = s.domains
    .filter((d) => d.cited > 0)
    .slice(0, 15)
    .map((d) => `<tr><td>${d.owner === s.brand.name ? `<strong>${e(d.domain)}</strong>` : e(d.domain)}</td><td>${d.owner && d.owner !== s.brand.name ? `Mitbewerber: ${e(d.owner)}` : e(sourceKindLabel(sourceKindOf(s, d.domain)))}</td><td class="num">${d.cited} von ${summary.answers}</td></tr>`)
    .join('');
  // Where the citations go, by kind of site. Shown once most of them are sorted.
  const groups = sourceGroupsOf(s);
  const unsorted = groups.find((g) => g.kind === null)?.share ?? 0;
  const groupBars =
    groups.length > 1 && unsorted <= 40
      ? groups
          .map(
            (g) =>
              `<div class="bar kind"><span class="${g.kind === 'own' ? 'own' : ''}">${e(sourceKindLabel(g.kind))}<small>${e(g.domains.slice(0, 4).map((d) => d.domain).join(', '))}${g.domains.length > 4 ? ` und ${g.domains.length - 4} weitere` : ''}</small></span><div class="track"><div class="fill${g.kind === 'own' ? ' own' : ''}" style="width:${g.share}%"></div></div><span class="n">${g.share === 0 ? '&lt;1' : g.share} %</span></div>`
          )
          .join('')
      : '';

  // The brand's own pages in the answers.
  const ownPages = ownPagesOf(s);
  const checked = new Map((s.evidence?.pages ?? []).map((p) => [p.url, p]));
  const pathText = (url: string) => {
    try {
      const u = new URL(url);
      // A page on another host of the brand (old., beta.) is named with it: that it is cited there is a finding.
      const host = u.hostname.replace(/^www\./, '');
      const main = host === (s.brand.domains ?? [])[0];
      return (u.pathname === '/' ? host : (main ? '' : host) + u.pathname.replace(/\/$/, '')) + u.search;
    } catch {
      return url;
    }
  };
  const ownRows = ownPages
    .slice(0, 15)
    .map((p) => {
      const score = checked.get(p.url)?.score;
      return `<tr><td><a href="${e(p.url)}" rel="noopener nofollow">${e(pathText(p.url))}</a>${p.title ? `<div class="also">${e(p.title)}</div>` : ''}</td><td class="num">${p.cited}</td><td class="num">${p.retrieved}</td><td class="num">${p.prompts.length}</td>${checked.size ? `<td class="num">${score === undefined ? '–' : `${Math.round(score)} von 100`}</td>` : ''}</tr>`;
    })
    .join('');
  const duplicates = duplicatePages(ownPages);
  const citedOwn = ownPages.filter((p) => p.cited > 0);
  const top = citedOwn[0];
  const ownTotal = citedOwn.reduce((a, p) => a + p.cited, 0);

  const audiences = audiencesOf(s);
  const describe = (name: string) => s.audiences?.find((a) => a.name === name)?.description ?? '';
  const rangeText = (i: { share: number; low: number; high: number } | null) => (i ? `${i.share} % <span class="quiet">(${i.low}–${i.high})</span>` : '–');
  const audienceRows = audiences
    .map((a) => `<tr><td>${e(a.audience)}${describe(a.audience) ? `<div class="also">${e(describe(a.audience))}</div>` : ''}</td><td class="num">${a.prompts.length}</td><td class="num">${a.answered}</td><td class="num">${rangeText(a.mentioned)}</td>${hasDomains ? `<td class="num">${rangeText(a.cited)}</td>` : ''}</tr>`)
    .join('');

  // The catalogue of measures from the page analysis of the brand's pages.
  const measures = measuresOf(s);
  const measureRows = measures
    .map(
      (m) =>
        `<tr><td><span class="prio p${m.priority}">P${m.priority}</span></td><td>${e(m.text)}</td><td>${OWNER[m.owner]}</td><td>${EFFORT[m.effort]}</td><td>${m.pages.length === checked.size && checked.size > 1 ? `alle ${checked.size} geprüften Seiten` : `${m.pages.slice(0, 4).map((url) => e(pathText(url))).join('<br>')}${m.pages.length > 4 ? `<br>und ${m.pages.length - 4} weitere` : ''}`}</td></tr>`
    )
    .join('');

  // Tone and facts: how the answers speak of the brand, and what they claim.
  const claims = claimsOf(s);
  const reviewed = claims.filter((c) => c.review.verdict !== 'open');
  const wrong = claims.filter((c) => c.review.verdict === 'false');
  const kindsReviewed = s.prompts.flatMap((p) => p.answers).filter((a) => a.kindReviewed).length;
  const named = summary.kinds ? summary.kinds.recommended + summary.kinds.mentioned + summary.kinds.negative : 0;
  const tone = summary.kinds
    ? `<section><div class="wrap"><div class="head"><p class="eyebrow">Darstellung.</p><h2>Wie über ${brand} gesprochen wird.</h2></div>
<div class="gapgrid kpis" style="--n:3">
${kpi(String(summary.kinds.recommended), 'Empfohlen', 'Antworten, die die Marke als passende Wahl nennen', '', null)}
${kpi(String(summary.kinds.mentioned), 'Erwähnt', 'Antworten, die sie nennen, ohne sie zu empfehlen', '', null)}
${kpi(String(summary.kinds.negative), 'Kritisch', 'Antworten, die abraten oder vor allem Probleme nennen', '', null)}
</div>
<p class="note">Jede der ${plural(named, 'Antwort', 'Antworten')}, die ${brand} nennen, wurde ein zweites Mal gelesen und eingestuft${kindsReviewed ? `; ${plural(kindsReviewed, 'Einstufung haben', 'Einstufungen haben')} wir von Hand geprüft` : ''}.${
        claims.length
          ? ` Die Antworten enthalten ${plural(claims.length, 'Aussage', 'Aussagen')} über ${brand}. ${reviewed.length ? `Davon haben wir ${reviewed.length} geprüft: ${reviewed.length - wrong.length} stimmen, ${wrong.length} ${wrong.length === 1 ? 'stimmt' : 'stimmen'} nicht.` : 'Sie sind im Anhang aufgeführt und noch nicht geprüft.'}`
          : ''
      }</p>
${wrong.length ? `<h3 class="sub2">Aussagen, die nicht stimmen.</h3><div class="scroll"><table><tr><th>Aussage in einer Antwort</th><th>Richtig ist</th></tr>${wrong.map((c) => `<tr><td>${e(c.text)}</td><td>${e(c.review.note ?? '–')}</td></tr>`).join('')}</table></div>` : ''}
</div></section>`
    : '';

  const sources = new Map<string, number>();
  for (const p of s.prompts) sources.set(p.source ?? '', (sources.get(p.source ?? '') ?? 0) + 1);
  const origin = [...sources].filter(([name]) => name).map(([name, n]) => `${n} aus ${name}`);
  const unnamed = sources.get('') ?? 0;
  const models = modelsOf(s);
  const agreement = appAgreement(s);
  const apps = [...new Set((s.appChecks ?? []).map((c) => c.app).filter(Boolean))];

  const answerBlock = (a: PromptResult['answers'][number]) => `<div class="answer"><p class="head">${a.recall ? 'Ohne Websuche, ' : ''}Antwort ${a.run}${a.askedAt ? ` vom ${dayText(a.askedAt.slice(0, 10))}` : ''}: ${a.brandRank != null ? `${brand} genannt${a.brandKind ? ` (${{ recommended: 'empfohlen', mentioned: 'erwähnt', negative: 'kritisch' }[a.brandKind]})` : ''}` : `${brand} nicht genannt`}</p>${renderMarkdown(a.text ?? '')}
${(a.cited ?? []).length ? `<p class="sub" style="margin-top:10px;font-weight:600">Quellen</p><ul style="padding-left:18px">${(a.cited ?? []).map((c) => `<li><a href="${e(c.url)}" rel="noopener nofollow">${e(c.url)}</a></li>`).join('')}</ul>` : ''}</div>`;
  const appendix = answered
    .map((p) => `<details><summary>${e(p.text)}</summary>${[...p.answers, ...(p.recall?.answers ?? [])].filter((a) => !a.error).map(answerBlock).join('')}</details>`)
    .join('');
  const questionRows = s.prompts.map((p, i) => `<tr><td class="num">${i + 1}</td><td>${e(p.text)}</td><td>${e(p.topic ?? '–')}</td>${audiences.length ? `<td>${e(p.audience ?? '–')}</td>` : ''}<td>${e(p.source ?? '–')}</td></tr>`).join('');
  const claimRows = claims
    .map((c) => `<tr><td>${e(c.text)}</td><td>${{ true: 'stimmt', false: 'stimmt nicht', open: 'nicht geprüft' }[c.review.verdict]}${c.review.note ? `: ${e(c.review.note)}` : ''}</td></tr>`)
    .join('');

  // What this run still lacks to hold up, named one by one.
  const lacks = [
    s.prompts.length < 10 ? 'mindestens zehn Fragen' : '',
    summary.answers < 50 ? 'mindestens fünfzig Antworten' : '',
    days.length < 2 ? 'Antworten von mehreren Tagen' : '',
  ].filter(Boolean);
  const thin = lacks.length > 0;
  const body = `<div class="cover"><div class="wrap">
<div class="top"><div class="mark">NETNODE<span>.</span></div><button type="button" class="print noprint" data-print>Als PDF speichern</button></div>
<p class="eyebrow">KI-Sichtbarkeit.</p>
<h1>${brand}.</h1>
<p class="meta">Standortbestimmung vom ${date(s.createdAt)}</p>
</div></div>

<main>
<section><div class="wrap"><div class="head"><p class="eyebrow">Zusammenfassung.</p><h2>Das Wichtigste.</h2></div>
<div class="lead">${summaryOf(s, options.previous).map((line) => `<p>${e(line)}</p>`).join('')}</div>
${thin ? `<p class="note">Diese Auswertung beruht auf ${plural(summary.answers, 'Antwort', 'Antworten')} zu ${plural(s.prompts.length, 'Frage', 'Fragen')}, erhoben an ${days.length === 1 ? 'einem Tag' : `${days.length} Tagen`}. Für eine belastbare Messung fehlen noch: ${lacks.join(', ')}. Die Bandbreite bei jeder Kennzahl zeigt, wie genau der Wert heute ist.</p>` : ''}
</div></section>

${
  s.assessment?.text.trim()
    ? `<section><div class="wrap"><div class="head"><p class="eyebrow">Einschätzung.</p><h2>Was das für ${brand} heisst.</h2></div>
<div class="prose">${s.assessment.text.trim().split(/\n\s*\n/).map((par) => `<p>${e(par.trim()).replace(/\n/g, '<br>')}</p>`).join('')}${s.assessment.author ? `<p class="by">${e(s.assessment.author)}, ${e(SENDER.name)}</p>` : ''}</div></div></section>`
    : ''
}

<section><div class="wrap"><div class="head"><p class="eyebrow">Kennzahlen.</p><h2>Wie sichtbar ist ${brand}?</h2></div>
<div class="gapgrid kpis" style="--n:${kpiList.length}">${kpiList.join('')}</div>
<p class="note">Wir haben einem KI-Assistenten ${plural(s.prompts.length, 'Frage', 'Fragen')} gestellt, jede ${s.runs === 1 ? 'einmal' : `${s.runs}-mal`}, und ${plural(summary.answers, 'Antwort', 'Antworten')} ausgewertet. Die Fragen nennen ${brand} nicht; sie entsprechen dem, was jemand fragt, der die Marke noch nicht kennt. Die Bandbreite gibt an, in welchem Bereich der Wert mit 95 % Sicherheit liegt.</p>
</div></section>

${
  s.competitors.length || found.length
    ? `<section><div class="wrap"><div class="head"><p class="eyebrow">Vergleich.</p><h2>Wer wird genannt?</h2></div>
<div class="card"><header>Anteil der Antworten, die eine Marke nennen</header><div class="body">${bars}</div></div>
${found.length ? `<h3 class="sub2">Nicht auf der Beobachtungsliste, aber in den Antworten.</h3><div class="card"><div class="body">${foundBars}</div></div><p class="small" style="margin-top:8px">Diese Namen haben die Antworten selbst ins Spiel gebracht. Sie zeigen, gegen wen ${brand} aus Sicht des Assistenten antritt.</p>` : ''}
</div></section>`
    : ''
}

${tone}

${
  audienceRows
    ? `<section><div class="wrap"><div class="head"><p class="eyebrow">Zielgruppen.</p><h2>Für wen ${brand} sichtbar ist.</h2></div>
<div class="scroll"><table><tr><th>Zielgruppe</th><th class="num">Fragen</th><th class="num">Antworten</th><th class="num">Genannt</th>${hasDomains ? '<th class="num">Zitiert</th>' : ''}</tr>${audienceRows}</table></div>
<p class="small" style="margin-top:10px">${s.audiences?.length ? 'Die Zielgruppen haben wir vor der Messung festgelegt und die Fragen für jede einzeln geschrieben. ' : ''}In Klammern die Bandbreite. Zwei Zielgruppen unterscheiden sich erst dann sicher, wenn sich ihre Bandbreiten nicht überschneiden.</p>
</div></section>`
    : ''
}

<section><div class="wrap"><div class="head"><p class="eyebrow">Fragen.</p><h2>Wo ${brand} vorkommt und wo nicht.</h2></div>
<div class="scroll"><table class="questions"><tr><th>Frage</th><th>Stand</th><th class="num">Genannt</th>${hasDomains ? '<th class="num">Zitiert</th><th class="num">Gefunden</th>' : ''}${hasRecall ? '<th class="num">Ohne Suche</th>' : ''}</tr>${rows}</table></div>
</div></section>

<section><div class="wrap"><div class="head"><p class="eyebrow">Empfehlungen.</p><h2>Was wir empfehlen.</h2></div>
<div class="gapgrid recs">${recs}</div></div></section>

${
  measureRows
    ? `<section><div class="wrap"><div class="head"><p class="eyebrow">Massnahmen.</p><h2>Was auf den Seiten zu tun ist.</h2></div>
<div class="scroll"><table class="measures"><tr><th>Priorität</th><th>Massnahme</th><th>Zuständig</th><th>Aufwand</th><th>Seiten</th></tr>${measureRows}</table></div>
<p class="small" style="margin-top:10px">Geprüft haben wir ${plural(checked.size, 'Seite', 'Seiten')} von ${brand}: die Startseite und die Seiten, die in den Antworten am häufigsten vorkommen. P1 wirkt am stärksten darauf, ob ein Assistent eine Seite lesen und zitieren kann, P3 am wenigsten. Den Katalog mit einer Zeile pro Seite liefern wir als Tabelle mit.</p>
</div></section>`
    : ''
}

${
  sourceRows
    ? `<section><div class="wrap"><div class="head"><p class="eyebrow">Quellen.</p><h2>Worauf sich die Antworten stützen.</h2></div>
${groupBars ? `<div class="card"><header>Anteil der Zitate nach Art der Quelle</header><div class="body">${groupBars}</div></div><h3 class="sub2">Die meistzitierten Websites.</h3>` : ''}
<div class="scroll"><table><tr><th>Website</th><th>Art</th><th class="num">Zitiert in</th></tr>${sourceRows}</table></div>
${
  ownRows
    ? `<h3 class="sub2">Seiten von ${brand} in den Antworten.</h3>
<div class="scroll"><table class="own"><tr><th>Seite</th><th class="num">Zitiert in</th><th class="num">Gefunden in</th><th class="num">Fragen</th>${checked.size ? '<th class="num">Punkte</th>' : ''}</tr>${ownRows}</table></div>
<p class="small" style="margin-top:10px">Zitiert in: Antworten, die die Seite als Quelle angeben. Gefunden in: Antworten, bei denen sie in den Suchergebnissen stand. Fragen: Zahl der Fragen mit mindestens einem Zitat.${checked.size ? ' Punkte: Ergebnis unserer Seitenanalyse.' : ''}${top && citedOwn.length > 1 && top.cited / ownTotal >= 0.4 ? ` ${Math.round((top.cited / ownTotal) * 100)} % der Zitate entfallen auf eine einzige Seite. Die Sichtbarkeit hängt damit stark an ihr.` : ''}</p>
${duplicates.length ? `<div class="note" style="margin-top:14px">Diese Adressen sehen nach derselben Seite aus und teilen sich die Zitate: ${duplicates.map((g) => g.map((url) => e(pathText(url))).join(' und ')).join('; ')}. Eine Weiterleitung auf eine Adresse bündelt sie.</div>` : ''}`
    : ''
}
</div></section>`
    : ''
}

<section><div class="wrap"><div class="head"><p class="eyebrow">Methodik.</p><h2>So haben wir gemessen.</h2></div>
<div class="method">
<p><strong>Assistent.</strong> ${e(modelName(s.engine.model))} mit Websuche${s.engine.country ? `, Suchstandort ${e(s.engine.country)}` : ''}.${models.length > 1 ? ` Geantwortet haben ${e(models.map((m) => `${modelName(m.model)} (${m.answers})`).join(', '))}.` : ''}</p>
<p><strong>Zeitraum.</strong> Die Antworten stammen ${days.length === 1 ? `vom ${dayText(days[0])}` : `von ${days.length} Tagen zwischen dem ${dayText(days[0])} und dem ${dayText(days[days.length - 1])}`}. ${days.length === 1 ? 'Antworten eines Tages stützen sich auf dieselben Suchergebnisse und ähneln sich stärker als Antworten über mehrere Tage.' : 'Über mehrere Tage verteilt hängen sie weniger an den Suchergebnissen eines einzelnen Tages.'}</p>
<p><strong>Fragen.</strong> ${plural(s.prompts.length, 'Frage', 'Fragen')}${grouped ? ` zu ${plural(topics.filter((topic) => topic.topic).length, 'Thema', 'Themen')}, pro Thema in mehreren Formulierungen` : ''}, jede ohne Vorgaben und ohne Hinweis auf ${brand} gestellt, ${s.runs === 1 ? 'einmal' : `${s.runs}-mal`}. ${origin.length ? `Herkunft: ${e(origin.join(', '))}${unnamed ? `, ${unnamed} von uns ergänzt` : ''}.` : 'Die Fragen haben wir zusammengestellt.'} Alle Fragen stehen im Anhang.</p>
<p><strong>Genannt.</strong> Der Name${(s.brand.aliases ?? []).length ? ' oder eine seiner Schreibweisen' : ''} kommt in der Antwort vor.${summary.kinds ? ' Ein zweiter Durchgang prüft bei jeder Antwort, ob wirklich die Marke gemeint ist und ob sie empfohlen, erwähnt oder kritisch dargestellt wird.' : ''}</p>
${hasDomains ? `<p><strong>Zitiert und gefunden.</strong> Zitiert heisst: Die Antwort gibt eine Seite von ${e((s.brand.domains ?? []).join(', '))} als Quelle an. Gefunden heisst: Eine solche Seite stand in den Suchergebnissen, die der Assistent gelesen hat.</p>` : ''}
${hasRecall ? `<p><strong>Ohne Suche.</strong> Jede Frage wurde zusätzlich ${s.recallRuns === 1 ? 'einmal' : `${s.recallRuns}-mal`} ohne Websuche gestellt. Das zeigt, was das Modell von sich aus über die Marke weiss; in der App löst nicht jede Frage eine Suche aus.</p>` : ''}
<p><strong>Bandbreite.</strong> Dieselbe Frage ergibt nicht jedes Mal dieselbe Antwort. Zu jedem Anteil geben wir den Bereich an, in dem er mit 95 % Sicherheit liegt. Antworten auf dieselbe Frage ähneln sich; das ist eingerechnet, deshalb zählen mehr Fragen stärker als mehr Wiederholungen. Eine Veränderung nennen wir erst so, wenn sie grösser ist als diese Schwankung.</p>
<p><strong>Vergleichbarkeit.</strong> Zwei Messungen vergleichen wir nur, wenn Fragen und Modell gleich geblieben sind. Ein Modellwechsel verschiebt die Werte, ohne dass sich an der Marke etwas geändert hat.</p>
${agreement.checked ? `<p><strong>Abgleich mit der App.</strong> ${plural(agreement.checked, 'Frage haben', 'Fragen haben')} wir von Hand in ${apps.length ? e(apps.join(', ')) : 'der App'} gestellt. In ${agreement.agree} von ${agreement.checked} Fällen stimmte das Ergebnis mit der Messung überein: ${brand} genannt oder nicht genannt.</p>` : ''}
${s.evidence?.sourceKinds ? '<p><strong>Art der Quelle.</strong> Die zitierten Websites hat der Assistent in einem eigenen Durchgang nach ihrer Art eingeordnet (Behörden, Wissenschaft, Medien und weitere). Eigene Seiten und Mitbewerber folgen aus der Beobachtungsliste.</p>' : ''}
${s.evidence ? `<p><strong>Seitenanalyse.</strong> Für die Fragen mit Lücken haben wir die eigene und die stattdessen zitierten Seiten mit unserer Seitenanalyse geprüft${s.evidence.crawlers ? `, dazu den Zugang für KI-Crawler: ${{ open: 'offen', blocked: 'eingeschränkt', unknown: 'nicht feststellbar' }[s.evidence.crawlers.status]}` : ''}.</p>` : ''}
<p><strong>Grenzen.</strong> Gemessen wurde ein Assistent über seine Programmierschnittstelle. Die App desselben Anbieters und andere Assistenten können anders antworten, weil dort Standort, Verlauf und eine andere Suche mitspielen.${agreement.checked ? '' : ' Einen Abgleich mit der App haben wir für diesen Bericht nicht gemacht.'}</p>
</div></div></section>

<section><div class="wrap"><div class="head"><p class="eyebrow">Anhang.</p><h2>Fragen, Aussagen und Antworten im Wortlaut.</h2></div>
<h3 class="sub2" style="margin-top:0">Alle Fragen.</h3>
<div class="scroll"><table><tr><th class="num">Nr.</th><th>Frage</th><th>Thema</th>${audiences.length ? '<th>Zielgruppe</th>' : ''}<th>Herkunft</th></tr>${questionRows}</table></div>
${claimRows ? `<h3 class="sub2">Aussagen über ${brand} in den Antworten.</h3><div class="scroll"><table><tr><th>Aussage</th><th>Prüfung</th></tr>${claimRows}</table></div>` : ''}
<h3 class="sub2">Die Antworten.</h3>
<button type="button" class="toggle noprint" data-open-all>Alle Antworten aufklappen</button>
<div class="gapgrid answers">${appendix}</div></div></section>
</main>

<footer><div class="wrap"><span><strong>${e(SENDER.name)}</strong></span>${SENDER.lines.map((line) => `<span>${e(line)}</span>`).join('')}</div></footer>
<script>
// A closed <details> does not print: open them all for the PDF.
const openAll = () => document.querySelectorAll('details').forEach((d) => (d.open = true));
window.addEventListener('beforeprint', openAll);
document.querySelector('[data-open-all]').addEventListener('click', openAll);
document.querySelector('[data-print]').addEventListener('click', () => { openAll(); window.print(); });
</script>`;

  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex">
<title>KI-Sichtbarkeit ${brand} · NETNODE</title>
<style>${CSS}</style>
</head>
<body>
${body}
</body>
</html>
`;
}
