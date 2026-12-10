// Text and HTML output of `geo visibility`.
import { bold, dim, green, red, yellow } from './format';
import { escapeHtml, formatDate, hero, page } from './html-base';
import { MARKDOWN_CSS, renderMarkdown } from './markdown';
import { EFFORT, measuresOf, OWNER } from './visibility-evidence';
import { audiencesOf, daysOf, duplicatePages, gapPages, intervalFor, ownPagesOf, percent, sourceGroupsOf, sourceKindLabel, sourceKindOf, type Metric, type PromptResult, type VisibilitySnapshot } from './visibility';

const pct = (n: number | null) => (n === null ? '–' : `${n} %`);
const of = (part: number, whole: number) => `${part}/${whole}`;
const rate = (part: number, whole: number) => (part === 0 ? red : part === whole ? green : yellow)(of(part, whole));

export function engineLine(s: VisibilitySnapshot): string {
  const where = s.engine.country ? `, Suche aus ${s.engine.country}` : '';
  const days = daysOf(s).length;
  return `${s.engine.model} mit Websuche${where}, ${s.runs}× pro Frage${s.recallRuns ? `, ${s.recallRuns}× ohne Suche` : ''}${days > 1 ? `, an ${days} Tagen` : ''}`;
}

export function formatVisibility(s: VisibilitySnapshot): string {
  const { summary } = s;
  const lines: string[] = [];
  lines.push(bold(`KI-Sichtbarkeit: ${s.brand.name}`));
  lines.push(dim(engineLine(s)));
  lines.push('');
  const range = (metric: Metric) => {
    const i = intervalFor(s, metric);
    return i ? dim(`  (Bandbreite ${i.low}–${i.high} %)`) : '';
  };
  lines.push(`  Genannt    ${bold(pct(summary.visibility))}  der Antworten nennen die Marke${range('mentioned')}`);
  lines.push(`  Zitiert    ${bold(pct(summary.cited))}  zitieren eine eigene Seite als Quelle${range('cited')}`);
  lines.push(`  Gefunden   ${bold(pct(summary.retrieved))}  hatten eine eigene Seite in den Suchergebnissen${range('retrieved')}`);
  if (summary.recall?.answers) lines.push(`  Ohne Suche ${bold(pct(summary.recall.visibility))}  nennen die Marke aus dem Wissen des Modells${range('recall')}`);
  if (summary.kinds) lines.push(`  Darstellung  ${summary.kinds.recommended} empfohlen, ${summary.kinds.mentioned} erwähnt, ${summary.kinds.negative} kritisch`);
  if (s.competitors.length) lines.push(`  Anteil     ${bold(pct(summary.shareOfVoice))}  der Nennungen aller beobachteten Marken`);
  lines.push('');

  lines.push(bold('Fragen'));
  for (const p of s.prompts) {
    if (p.answered === 0) {
      lines.push(`  ${red('Fehler')}  ${p.text}`);
      lines.push(dim(`          ${p.answers[0]?.error ?? ''}`));
      continue;
    }
    lines.push(`  genannt ${rate(p.mentioned, p.answered)}  zitiert ${rate(p.cited, p.answered)}  gefunden ${rate(p.retrieved, p.answered)}  ${p.text}`);
    const others = Object.entries(p.competitors).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    if (others.length) lines.push(dim(`          auch genannt: ${others.map(([name, n]) => `${name} ${of(n, p.answered)}`).join(', ')}`));
  }

  if (s.competitors.length) {
    lines.push('');
    lines.push(bold('Marken im Vergleich') + dim('  (Antworten, die sie nennen)'));
    for (const [name, n] of Object.entries(summary.mentions).sort((a, b) => b[1] - a[1])) {
      lines.push(`  ${String(percent(n, summary.answers) ?? 0).padStart(3)} %  ${name === s.brand.name ? bold(name) : name}`);
    }
  }

  if (summary.discovered?.length) {
    lines.push('');
    lines.push(bold('Nicht beobachtet, aber genannt') + dim('  (Antworten, die sie nennen)'));
    for (const d of summary.discovered.slice(0, 8)) lines.push(`  ${String(d.answers).padStart(3)}  ${d.name}`);
  }

  const cited = s.domains.filter((d) => d.cited > 0).slice(0, 10);
  if (cited.length) {
    lines.push('');
    lines.push(bold('Meistzitierte Quellen') + dim('  (Antworten, die sie zitieren)'));
    for (const d of cited) lines.push(`  ${String(d.cited).padStart(3)}  ${d.owner === s.brand.name ? green(d.domain) : d.domain}${d.owner && d.owner !== s.brand.name ? dim(`  ${d.owner}`) : ''}`);
  }

  const gaps = gapPages(s).filter((g) => g.pages.length);
  if (gaps.length) {
    lines.push('');
    lines.push(bold('Lücken') + dim('  (Marke nie genannt; diese Seiten wurden stattdessen zitiert)'));
    for (const gap of gaps) {
      lines.push(`  ${gap.prompt.text}`);
      for (const ref of gap.pages) lines.push(dim(`    ${ref.url}`));
    }
    lines.push(dim('  Mit `geo <adresse>` zeigt sich, welche Kriterien diese Seiten erfüllen.'));
  }

  lines.push('');
  const errors = summary.errors ? `, ${summary.errors} fehlgeschlagen` : '';
  lines.push(dim(`${summary.answers} Antworten${errors} · ${s.usage.searches} Suchen · ${s.usage.inputTokens.toLocaleString('de-CH')} Tokens Eingabe, ${s.usage.outputTokens.toLocaleString('de-CH')} Ausgabe`));
  return lines.join('\n');
}

const CSS = `
main.container > * { min-width: 0; }
.kpi .s { font-size: 12px; color: var(--muted); margin-top: 2px; }
.toolbar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
.toolbar > div:first-child { flex: 1 1 320px; min-width: 0; }
table.measures { min-width: 760px; }
table.measures td { vertical-align: top; }
table.measures td:nth-child(2) { width: 46%; }
table.measures td.path { width: 30%; overflow-wrap: anywhere; line-height: 1.7; }
.dots { display: inline-flex; gap: 4px; vertical-align: middle; }
.dot { width: 11px; height: 11px; border-radius: 50%; background: #e2e8f0; }
.dot.on { background: var(--accent-deep); }
.dot.err { background: var(--down); }
.q { font-weight: 600; }
.own { font-weight: 700; color: #0f766e; }
.answer { margin-top: 10px; border-top: 1px solid var(--line); padding-top: 10px; }
.answer summary { cursor: pointer; color: var(--accent-deep); font-weight: 600; font-size: 13px; }
${MARKDOWN_CSS}
.answer .text { font-size: 13px; margin: 8px 0; color: #334155; }
.answer pre { white-space: pre-wrap; font: inherit; font-size: 13px; margin: 8px 0; color: #334155; }
.answer ul { margin: 4px 0 0 18px; font-size: 12.5px; word-break: break-all; }
.bar { display: grid; grid-template-columns: 180px 1fr 48px; gap: 10px; align-items: center; font-size: 13px; }
.bar + .bar { margin-top: 8px; }
.bar .n { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
@media (max-width: 720px) { .bar { grid-template-columns: 110px 1fr 44px; } }
`;

const dots = (p: PromptResult, on: (i: number) => boolean) =>
  `<span class="dots">${p.answers.map((a, i) => `<span class="dot${a.error ? ' err' : on(i) ? ' on' : ''}"></span>`).join('')}</span>`;

function kpi(value: string, label: string, sub: string): string {
  return `<div class="kpi"><div class="v">${value}</div><div class="l">${label}</div><div class="s">${sub}</div></div>`;
}

function promptCard(p: PromptResult): string {
  const answers = p.answers
    .map((a) => {
      if (a.error) return `<details class="answer"><summary>Lauf ${a.run}: Fehler</summary><pre>${escapeHtml(a.error)}</pre></details>`;
      const kind = a.brandKind ? { recommended: 'empfohlen', mentioned: 'erwähnt', negative: 'kritisch' }[a.brandKind] : null;
      const state = [a.brandRank != null ? `genannt (Platz ${a.brandRank})` : 'nicht genannt', kind, a.brandCited ? 'zitiert' : null].filter(Boolean).join(', ');
      const sources = (a.cited ?? []).map((c) => `<li><a href="${escapeHtml(c.url)}" rel="noopener nofollow">${escapeHtml(c.url)}</a></li>`).join('');
      return `<details class="answer"><summary>Lauf ${a.run}: ${state}</summary>
<p class="muted">Suche: ${(a.queries ?? []).map(escapeHtml).join(' · ') || '–'}</p>
<div class="text">${renderMarkdown(a.text ?? '')}</div>${sources ? `<p class="muted">Zitierte Quellen</p><ul>${sources}</ul>` : ''}</details>`;
    })
    .join('');
  const others = Object.entries(p.competitors)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([name, n]) => `<span class="chip neutral">${escapeHtml(name)} ${n}/${p.answered}</span>`)
    .join('');
  return `<section class="card">
<p class="q">${escapeHtml(p.text)}</p>
<table><tr><th>Genannt</th><th>Zitiert</th><th>Gefunden</th></tr>
<tr><td>${dots(p, (i) => p.answers[i].brandRank != null)} ${p.mentioned}/${p.answered}</td>
<td>${dots(p, (i) => Boolean(p.answers[i].brandCited))} ${p.cited}/${p.answered}</td>
<td>${dots(p, (i) => Boolean(p.answers[i].brandRetrieved))} ${p.retrieved}/${p.answered}</td></tr></table>
${p.recall?.answered ? `<p class="muted" style="margin-top:8px">Ohne Websuche: in ${p.recall.mentioned} von ${p.recall.answered} Antworten genannt</p>` : ''}
${others ? `<p style="margin-top:8px"><span class="muted">Auch genannt: </span>${others}</p>` : ''}
${answers}
</section>`;
}

/** The cards of a run, without page frame and hero; the local UI embeds them too. */
export function visibilitySections(s: VisibilitySnapshot, ui: { editUrl?: string; csvUrl?: string; evidenceUrl?: string } = {}): string {
  const measures = measuresOf(s);
  const checked = s.evidence?.pages?.length ?? 0;
  // Pages on the brand's main domain are named by their path; another host (old., beta.) keeps its name.
  const short = (url: string) => {
    const bare = url.replace(/^https?:\/\/(www\.)?/, '');
    const main = (s.brand.domains ?? [])[0];
    return escapeHtml(main && bare.startsWith(`${main}/`) && bare.length > main.length + 1 ? bare.slice(main.length) : bare);
  };
  const measureRows = measures
    .map((m) => `<tr><td><span class="chip ${m.priority === 1 ? 'down' : 'neutral'}">P${m.priority}</span></td><td>${escapeHtml(m.text)}</td><td>${OWNER[m.owner]}</td><td>${EFFORT[m.effort]}</td><td class="path">${m.pages.length === checked && checked > 1 ? `alle ${checked} geprüften Seiten` : m.pages.map(short).join('<br>')}</td></tr>`)
    .join('');
  const evidenceButton = ui.evidenceUrl ? `<button type="button" class="ghost" data-evidence="${ui.evidenceUrl}">${checked ? 'Neu prüfen' : 'Seiten prüfen'}</button>` : '';
  const measureCard = measureRows
    ? `<section class="card"><div class="toolbar"><div><h2>Massnahmenkatalog</h2><p class="hint" style="margin:0">Was die Seitenanalyse auf ${checked} eigenen Seiten findet: der Startseite und den Seiten, die in den Antworten am häufigsten vorkommen. P1 wirkt am stärksten.</p></div><div style="display:flex;gap:10px;flex-wrap:wrap">${ui.csvUrl ? `<a class="btn ghost" href="${ui.csvUrl}">Als CSV</a>` : ''}${evidenceButton}</div></div><div class="scroll" style="margin-top:14px"><table class="measures"><tr><th>Priorität</th><th>Massnahme</th><th>Zuständig</th><th>Aufwand</th><th>Seiten</th></tr>${measureRows}</table></div></section>`
    : `<section class="card"><div class="toolbar"><div><h2>Massnahmenkatalog</h2><p class="hint" style="margin:0">${checked ? 'Die Seitenanalyse hat auf den eigenen Seiten nichts gefunden.' : 'Noch nicht erstellt. «Seiten prüfen» analysiert die Startseite und die meistverwendeten eigenen Seiten und ordnet die zitierten Quellen ein.'}</p></div>${evidenceButton}</div></section>`;
  const { summary } = s;
  const brand = escapeHtml(s.brand.name);
  const brands = Object.entries(summary.mentions).sort((a, b) => b[1] - a[1]);
  const brandBars = brands
    .map(([name, n]) => {
      const share = percent(n, summary.answers) ?? 0;
      const own = name === s.brand.name;
      return `<div class="bar"><span class="${own ? 'own' : ''}">${escapeHtml(name)}</span><div class="track"><div class="fill" style="width:${share}%;background:${own ? 'var(--accent-deep)' : '#cbd5e1'}"></div></div><span class="n">${share} %</span></div>`;
    })
    .join('');
  const domainRows = s.domains
    .filter((d) => d.cited > 0 || d.owner)
    .slice(0, 25)
    .map((d) => `<tr><td class="path${d.owner === s.brand.name ? ' own' : ''}">${escapeHtml(d.domain)}</td><td>${d.owner ? escapeHtml(d.owner) : `<span class="muted">${escapeHtml(sourceKindLabel(sourceKindOf(s, d.domain)))}</span>`}</td><td class="num">${d.cited}</td><td class="num">${d.retrieved}</td></tr>`)
    .join('');
  const gaps = gapPages(s).filter((g) => g.pages.length);
  const gapHtml = gaps
    .map((g) => `<div class="rec"><p class="rec-text">${escapeHtml(g.prompt.text)}</p><ul>${g.pages.map((r) => `<li><a href="${escapeHtml(r.url)}" rel="noopener nofollow">${escapeHtml(r.url)}</a></li>`).join('')}</ul></div>`)
    .join('');
  const share = (i: { share: number; low: number; high: number } | null) => (i ? `${i.share} % <span class="muted">(${i.low}–${i.high})</span>` : '–');
  const audienceRows = audiencesOf(s)
    .map((a) => `<tr><td>${escapeHtml(a.audience)}${s.audiences?.find((x) => x.name === a.audience)?.description ? `<div class="muted" style="font-size:12.5px">${escapeHtml(s.audiences.find((x) => x.name === a.audience)!.description)}</div>` : ''}</td><td class="num">${a.prompts.length}</td><td class="num">${a.answered}</td><td class="num">${share(a.mentioned)}</td><td class="num">${share(a.cited)}</td></tr>`)
    .join('');
  const groups = sourceGroupsOf(s);
  const groupBars = groups.length > 1 ? groups.map((g) => `<div class="bar"><span>${escapeHtml(sourceKindLabel(g.kind))}</span><div class="track"><div class="fill" style="width:${g.share}%;background:${g.kind === 'own' ? 'var(--accent-deep)' : '#cbd5e1'}"></div></div><span class="n">${g.share === 0 ? '&lt;1' : g.share} %</span></div>`).join('') : '';
  const ownPages = ownPagesOf(s);
  const scores = new Map((s.evidence?.pages ?? []).map((p) => [p.url, p.score]));
  const bare = (url: string) => escapeHtml(url.replace(/^https?:\/\/(www\.)?/, ''));
  const ownRows = ownPages
    .slice(0, 25)
    .map((p) => `<tr><td class="path"><a href="${escapeHtml(p.url)}" rel="noopener nofollow">${bare(p.url)}</a></td><td class="num">${p.cited}</td><td class="num">${p.retrieved}</td><td class="num">${p.prompts.length}</td><td class="num">${scores.get(p.url) === undefined ? '–' : Math.round(scores.get(p.url)!)}</td></tr>`)
    .join('');
  const duplicates = duplicatePages(ownPages);

  const range = (metric: Metric) => {
    const i = intervalFor(s, metric);
    return i ? ` · Bandbreite ${i.low}–${i.high} %` : '';
  };
  return `<section class="card"><div class="kpis">
${kpi(pct(summary.visibility), 'Genannt', `Antworten, die ${brand} nennen${range('mentioned')}`)}
${kpi(pct(summary.cited), 'Zitiert', `Antworten mit eigener Seite als Quelle${range('cited')}`)}
${kpi(pct(summary.retrieved), 'Gefunden', `eigene Seite in den Suchergebnissen${range('retrieved')}`)}
${summary.recall?.answers ? kpi(pct(summary.recall.visibility), 'Ohne Suche', `aus dem Wissen des Modells${range('recall')}`) : ''}
${s.competitors.length ? kpi(pct(summary.shareOfVoice), 'Anteil', 'an den Nennungen aller Marken') : ''}
</div>
<p class="hint" style="margin:14px 0 0">${summary.answers} Antworten auf ${s.prompts.length} Fragen${summary.errors ? `, ${summary.errors} fehlgeschlagen` : ''}. ${summary.kinds ? `Darstellung der Marke: ${summary.kinds.recommended} empfohlen, ${summary.kinds.mentioned} erwähnt, ${summary.kinds.negative} kritisch. ` : ''}Antworten schwanken von Lauf zu Lauf; die Bandbreite zeigt, wo der Wert mit 95 % Sicherheit liegt. Gefragt wurde über die Schnittstelle des Anbieters, die App kann anders antworten.</p>
</section>
${s.competitors.length ? `<section class="card"><h2>Marken im Vergleich</h2><p class="hint">Anteil der Antworten, die die Marke nennen.</p>${brandBars}</section>` : ''}
${audienceRows ? `<section class="card"><h2>Zielgruppen</h2><p class="hint">Anteil der Antworten pro Zielgruppe, in Klammern die Bandbreite.</p><div class="scroll"><table><tr><th>Zielgruppe</th><th class="num">Fragen</th><th class="num">Antworten</th><th class="num">Genannt</th><th class="num">Zitiert</th></tr>${audienceRows}</table></div></section>` : ui.editUrl ? `<section class="card"><div class="toolbar"><div><h2>Zielgruppen</h2><p class="hint" style="margin:0">Noch keine Frage hat eine Zielgruppe. Als viertes Feld pro Frage eingetragen (Frage | Thema | Herkunft | Zielgruppe), erscheint hier die Sichtbarkeit pro Zielgruppe, auch für bestehende Läufe.</p></div><a class="btn ghost" href="${ui.editUrl}">Zielgruppen eintragen</a></div></section>` : ''}
${ownRows ? `<section class="card"><h2>Eigene Seiten in den Antworten</h2><p class="hint">Zitiert: Antworten mit der Seite als Quelle. Gefunden: Antworten, bei denen sie in den Suchergebnissen stand. Fragen: mit mindestens einem Zitat. Punkte: Seitenanalyse, nach «Seiten prüfen».</p><div class="scroll"><table><tr><th>Seite</th><th class="num">Zitiert</th><th class="num">Gefunden</th><th class="num">Fragen</th><th class="num">Punkte</th></tr>${ownRows}</table></div>${duplicates.length ? `<p class="hint" style="margin:10px 0 0">Vermutlich dieselbe Seite unter mehreren Adressen: ${duplicates.map((g) => g.map(bare).join(' und ')).join('; ')}.</p>` : ''}</section>` : ''}
${groupBars ? `<section class="card"><h2>Art der Quellen</h2><p class="hint">Anteil der Zitate nach Art der Website.${s.evidence?.sourceKinds ? '' : ' Eingeordnet wird mit «Seiten prüfen»; bis dahin greifen nur die sicheren Regeln (eigene Seiten, Mitbewerber, Behörden, Wikipedia).'}</p>${groupBars}</section>` : ''}
${measureCard}
<section class="card"><h2>Fragen</h2><p class="hint">Ein Punkt pro Lauf. Gefunden: eine eigene Seite war in den Suchergebnissen. Zitiert: sie wurde als Quelle angegeben. Genannt: die Antwort nennt die Marke.</p></section>
${s.prompts.map((p) => promptCard(p)).join('\n')}
${gapHtml ? `<section class="card"><h2>Lücken</h2><p class="hint">Bei diesen Fragen wurde ${brand} nie genannt. Diese Seiten wurden stattdessen zitiert; eine Analyse mit <code>geo</code> zeigt, welche Kriterien sie erfüllen.</p>${gapHtml}</section>` : ''}
${domainRows ? `<section class="card"><h2>Quellen</h2><p class="hint">Wie viele Antworten eine Domain zitieren und wie oft sie in den Suchergebnissen stand.</p><div class="scroll"><table><tr><th>Domain</th><th>Marke oder Art</th><th class="num">Zitiert</th><th class="num">Gefunden</th></tr>${domainRows}</table></div></section>` : ''}`;
}

export const VISIBILITY_CSS = CSS;

export function visibilityFooter(s: VisibilitySnapshot): string {
  return `<p class="footer">Paul AI GEO Analyzer ${escapeHtml(s.analyzerVersion)} · ${s.usage.searches} Suchen · ${s.usage.inputTokens.toLocaleString('de-CH')} Tokens Eingabe, ${s.usage.outputTokens.toLocaleString('de-CH')} Ausgabe</p>`;
}

export function generateVisibilityHtml(s: VisibilitySnapshot): string {
  const body = `${hero({
    sub: 'KI-Sichtbarkeit',
    title: s.brand.name,
    lines: [escapeHtml(engineLine(s)), `${formatDate(s.createdAt)}${s.label ? ` · ${escapeHtml(s.label)}` : ''}`],
  })}
<main class="container">
${visibilitySections(s)}
${visibilityFooter(s)}
</main>`;
  return page({ lang: 'de', title: `KI-Sichtbarkeit: ${s.brand.name}`, body, extraCss: CSS });
}
