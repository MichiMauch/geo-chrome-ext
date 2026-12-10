// geo visibility ui — the visibility runs in the browser, on this machine.
//
// A small server over a folder: one <brand>.json per brand (the config the
// command line reads too) and <brand>/<run>.json per run. Pages are rendered
// on the server from the same cards as the HTML report; the browser only
// submits the forms and follows a running job.
//
// It listens on 127.0.0.1 only and has no login. Starting a run spends money,
// so a page of another site must not be able to trigger one: requests are
// accepted only for the local host name (DNS rebinding) and every write needs
// a header a cross-site form cannot send.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { escapeHtml, formatDate, hero, page } from './html-base';
import {
  appAgreement,
  buildVisibilitySnapshot,
  claimsOf,
  cleanNamed,
  cleanQuestions,
  cleanSuggestion,
  normalizeDomain,
  configOfSnapshot,
  daysOf,
  DEFAULT_RECALL_RUNS,
  DEFAULT_RUNS,
  evaluateAppCheck,
  firstMention,
  intervalFor,
  labelQuestions,
  MENTION_KINDS,
  mergeWave,
  parseVisibilityConfig,
  parseVisibilitySnapshot,
  rebuildSnapshot,
  runVisibility,
  VisibilityConfigError,
  type AppCheck,
  type Ask,
  type ClaimReview,
  type Classify,
  type Judge,
  type MentionKind,
  type Suggest,
  type WriteQuestions,
  type VisibilityConfig,
  type VisibilitySnapshot,
} from './visibility';
import { collectEvidence, measuresCsv, type CheckPage } from './visibility-evidence';
import { generateClientReport } from './visibility-client-report';
import { stripMarkdown } from './markdown';
import { engineLine, VISIBILITY_CSS, visibilityFooter, visibilitySections } from './visibility-report';

export interface UiOptions {
  dir: string;
  /** Builds the assistant (and the judge for the second reading) for a run; throws when no key is set. */
  makeAsk: (config: VisibilityConfig, model?: string) => { ask: Ask; judge?: Judge; engine: VisibilitySnapshot['engine'] };
  /** Models the run dialog offers, and the one preselected. */
  models?: { id: string; label: string }[];
  defaultModel?: string;
  /** The page analysis behind "Seiten prüfen"; tests replace it. */
  checkPage?: CheckPage;
  /** Builds the assistant that sorts cited domains into kinds; undefined when no key is set. */
  makeClassify?: (model: string) => Classify | undefined;
  /** Builds the assistant that fills the form from a name or website; throws when no key is set. */
  makeSuggest?: () => Suggest;
  /** Builds the assistant that writes the questions once the interview settled audiences and topics. */
  makeQuestions?: () => WriteQuestions;
  analyzerVersion: string;
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;
const RUN_RE = /^[0-9A-Za-z-]{1,40}$/;
// An answer pasted from the app for the spot check can be long.
const MAX_BODY = 1_000_000;

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

interface StoredRun {
  id: string;
  snapshot: VisibilitySnapshot;
}

function readBrand(dir: string, slug: string): VisibilityConfig | null {
  try {
    return parseVisibilityConfig(readFileSync(join(dir, `${slug}.json`), 'utf8'), slug);
  } catch {
    return null;
  }
}

function listBrands(dir: string): { slug: string; config: VisibilityConfig }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json') && SLUG_RE.test(f.slice(0, -5)))
    .map((f) => ({ slug: f.slice(0, -5), config: readBrand(dir, f.slice(0, -5)) }))
    .filter((b): b is { slug: string; config: VisibilityConfig } => b.config !== null)
    .sort((a, b) => a.config.brand.name.localeCompare(b.config.brand.name));
}

/** Runs of a brand, oldest first. */
function listRuns(dir: string, slug: string): StoredRun[] {
  const folder = join(dir, slug);
  if (!existsSync(folder)) return [];
  // Labels of the questions (topic, origin, audience) follow the brand's current config.
  let config: VisibilityConfig | null = null;
  try {
    config = parseVisibilityConfig(readFileSync(join(dir, `${slug}.json`), 'utf8'), `${slug}.json`);
  } catch {
    config = null;
  }
  const runs: StoredRun[] = [];
  for (const file of readdirSync(folder)) {
    if (!file.endsWith('.json')) continue;
    try {
      const snapshot = parseVisibilitySnapshot(readFileSync(join(folder, file), 'utf8'), file);
      runs.push({ id: file.slice(0, -5), snapshot: config ? labelQuestions(snapshot, config) : snapshot });
    } catch {
      // Not a run; leave foreign files alone.
    }
  }
  return runs.sort((a, b) => a.snapshot.createdAt.localeCompare(b.snapshot.createdAt));
}

interface Job {
  id: string;
  slug: string;
  /** What is counted: Antworten for a run or wave, Seiten for the page analysis. */
  unit: string;
  total: number;
  done: number;
  last: string;
  status: 'running' | 'done' | 'error';
  error?: string;
  runId?: string;
  listeners: Set<ServerResponse>;
}

const CSS = `${VISIBILITY_CSS}
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; }
a.brand { display: block; text-decoration: none; color: inherit; transition: box-shadow .15s, transform .15s; }
a.brand:hover { box-shadow: 0 10px 24px rgba(15,23,42,0.10); transform: translateY(-1px); }
.brand .big { font-size: 34px; font-weight: 800; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.brand .meta { color: var(--muted); font-size: 13px; }
.toolbar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
.btn, button { display: inline-block; cursor: pointer; text-decoration: none; font: inherit; font-size: 13px; font-weight: 600; padding: 8px 14px; border-radius: 8px; border: 1px solid var(--accent-deep); background: var(--accent-deep); color: #fff; }
.btn:hover, button:hover { background: #0f766e; }
.btn.ghost, button.ghost { background: #fff; color: #0f766e; border-color: #cbd5e1; }
.btn.ghost:hover, button.ghost:hover { background: #f1f5f9; }
button:disabled { opacity: .55; cursor: not-allowed; }
form.edit { display: grid; gap: 16px; }
form.edit label { display: grid; gap: 5px; font-weight: 600; font-size: 13px; }
form.edit small { font-weight: 400; color: var(--muted); }
form.edit input, form.edit textarea { font: inherit; font-size: 14px; padding: 9px 11px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: var(--text); width: 100%; }
form.edit textarea { min-height: 130px; resize: vertical; line-height: 1.5; }
form.edit input:focus, form.edit textarea:focus, button:focus-visible, .btn:focus-visible { outline: 2px solid var(--accent-deep); outline-offset: 2px; }
.suggest { display: grid; grid-template-columns: 1fr auto; gap: 10px; align-items: end; }
.suggest label { display: grid; gap: 5px; font-weight: 600; font-size: 13px; }
.suggest input { font: inherit; font-size: 14px; padding: 9px 11px; border: 1px solid #cbd5e1; border-radius: 8px; width: 100%; }
.suggest input:focus { outline: 2px solid var(--accent-deep); outline-offset: 2px; }
.suggest button { height: 40px; white-space: nowrap; }
.spin { display: inline-block; width: 13px; height: 13px; border: 2px solid rgba(255,255,255,.5); border-top-color: #fff; border-radius: 50%; margin-right: 7px; vertical-align: -2px; animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation-duration: 3s; } }
@media (max-width: 720px) { .suggest { grid-template-columns: 1fr; } }
.row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: end; }
tr.current td { background: rgba(51,204,204,0.08); font-weight: 600; }
td a { text-decoration: none; font-weight: 600; color: #0f766e; white-space: nowrap; }
td a:hover { text-decoration: underline; }
dialog { margin: auto; border: 0; border-radius: 16px; padding: 24px; max-width: 440px; width: calc(100% - 32px); box-shadow: 0 24px 60px rgba(15,23,42,0.3); color: var(--text); }
dialog::backdrop { background: rgba(15,23,42,0.5); }
dialog h3 { font-size: 17px; margin-bottom: 8px; }
dialog p { color: #475569; font-size: 14px; margin-bottom: 14px; }
dialog .actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 18px; }
dialog label { display: flex; gap: 10px; align-items: center; font-weight: 600; font-size: 14px; }
dialog input { font: inherit; width: 80px; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 8px; }
.progress { display: none; gap: 8px; }
.progress.on { display: grid; }
.progress .track { height: 10px; }
.progress .fill { background: var(--accent-deep); transition: width .3s; }
#toast { position: fixed; left: 50%; bottom: 24px; transform: translate(-50%, 20px); background: #0f172a; color: #fff; padding: 11px 18px; border-radius: 10px; font-size: 14px; font-weight: 500; opacity: 0; pointer-events: none; transition: opacity .2s, transform .2s; max-width: calc(100% - 32px); z-index: 10; }
#toast.on { opacity: 1; transform: translate(-50%, 0); }
#toast.bad { background: #991b1b; }
.checks { list-style: none; display: grid; gap: 8px; margin-top: 12px; }
.checks li { display: grid; grid-template-columns: 22px 1fr auto; gap: 10px; align-items: center; font-size: 14px; }
.checks .mark { width: 18px; height: 18px; border-radius: 50%; border: 2px solid #cbd5e1; }
.checks .ok .mark { background: #0f766e; border-color: #0f766e; }
.checks small { display: block; color: var(--muted); font-size: 12.5px; }
.checks button, .checks .btn { padding: 5px 11px; font-size: 12.5px; white-space: nowrap; }
.found { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.found button { background: #fff; color: #0f766e; border-color: #cbd5e1; padding: 5px 11px; font-size: 12.5px; }
.found button:hover { background: #f1f5f9; }
form.review { display: grid; gap: 22px; }
form.review textarea, form.review input[type=text], form.review select { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: var(--text); width: 100%; }
form.review textarea { min-height: 150px; resize: vertical; line-height: 1.5; }
form.review textarea:focus, form.review input:focus, form.review select:focus { outline: 2px solid var(--accent-deep); outline-offset: 2px; }
.item { border-top: 1px solid var(--line); padding: 12px 0; display: grid; gap: 8px; }
.item .t { font-weight: 600; font-size: 14px; }
.item .ctx { font-size: 13px; color: #334155; background: #f8fafc; padding: 8px 10px; border-radius: 8px; white-space: pre-wrap; }
.item .opts { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; font-size: 13.5px; }
.item .opts label { display: inline-flex; gap: 6px; align-items: center; cursor: pointer; }
.item .opts select { width: auto; }
.sticky { position: sticky; bottom: 0; background: rgba(255,255,255,0.94); padding: 12px 0; display: flex; gap: 10px; justify-content: flex-end; border-top: 1px solid var(--line); }
dialog select { font: inherit; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 8px; max-width: 100%; }
dialog label.stack { display: grid; gap: 6px; margin-top: 12px; }
.suggest textarea { font: inherit; font-size: 13px; padding: 9px 11px; border: 1px solid #cbd5e1; border-radius: 8px; width: 100%; min-height: 70px; resize: vertical; }
.suggest .wide { grid-column: 1 / -1; }
#iv { margin-top: 20px; border-top: 1px solid var(--line); padding-top: 18px; display: grid; gap: 12px; }
#iv[hidden], #iv-done[hidden] { display: none; }
#iv-done { margin-top: 16px; border-top: 1px solid var(--line); padding-top: 14px; display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; }
#iv h3 { font-size: 15px; margin-top: 6px; }
#iv label { display: grid; gap: 5px; font-weight: 600; font-size: 13px; }
#iv textarea, #iv input[type=text] { font: inherit; font-size: 13.5px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; width: 100%; resize: vertical; }
#iv textarea:focus, #iv input:focus { outline: 2px solid var(--accent-deep); outline-offset: 2px; }
.pick { display: grid; grid-template-columns: 20px minmax(140px, 220px) 1fr; gap: 10px; align-items: start; }
.pick + .pick { margin-top: 8px; }
.pick input[type=checkbox] { width: 18px; height: 18px; margin-top: 9px; accent-color: var(--accent-deep); cursor: pointer; }
.pick:has(input[type=checkbox]:not(:checked)) .n, .pick:has(input[type=checkbox]:not(:checked)) .d { opacity: 0.45; }
#iv .foot { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; }
#iv button:disabled { opacity: 0.5; cursor: not-allowed; }
@media (max-width: 720px) { .pick { grid-template-columns: 20px 1fr; } .pick .d { grid-column: 2; } }
.empty { text-align: center; padding: 36px 22px; }
.empty p { color: var(--muted); margin: 6px 0 16px; }
@media (max-width: 720px) { .row2 { grid-template-columns: 1fr; } }
`;

const SCRIPT = `
const toastEl = document.getElementById('toast');
let toastTimer;
function toast(text, bad) {
  toastEl.textContent = text;
  toastEl.className = 'on' + (bad ? ' bad' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.className = ''), bad ? 7000 : 3500);
}
async function send(method, url, body) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-geo-ui': '1' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Fehler ' + res.status);
  return data;
}
const lines = (v) => v.split('\\n').map((x) => x.trim()).filter(Boolean);
const list = (v) => v.split(',').map((x) => x.trim()).filter(Boolean);

const edit = document.querySelector('form.edit');
if (edit) {
  edit.addEventListener('submit', async (event) => {
    event.preventDefault();
    const f = new FormData(edit);
    const button = edit.querySelector('button[type=submit]');
    button.disabled = true;
    try {
      const data = await send('POST', edit.dataset.action, {
        name: f.get('name'),
        aliases: list(f.get('aliases')),
        domains: list(f.get('domains')),
        country: f.get('country'),
        runs: Number(f.get('runs')),
        recallRuns: Number(f.get('recallRuns')),
        audiences: lines(f.get('audiences')).map((line) => {
          const [name, ...rest] = line.split('|').map((x) => x.trim());
          return { name, description: rest.join(' ') };
        }),
        prompts: lines(f.get('prompts')).map((line) => {
          const [text, topic = '', source = '', audience = ''] = line.split('|').map((x) => x.trim());
          return { text, topic, source, audience };
        }),
        competitors: lines(f.get('competitors')).map((line) => {
          const [name, domains = '', aliases = ''] = line.split('|').map((x) => x.trim());
          return { name, domains: list(domains), aliases: list(aliases) };
        }),
      });
      location.href = '/b/' + data.slug;
    } catch (err) {
      toast(err.message, true);
      button.disabled = false;
    }
  });
}

const suggest = document.getElementById('suggest');
const iv = document.getElementById('iv');
if (suggest && edit && iv) {
  // The interview: research, then confirm audiences and topics, then the questions are written.
  const busy = async (button, text, work) => {
    const label = button.textContent;
    button.disabled = true;
    button.innerHTML = '<span class="spin"></span>' + text;
    try {
      await work();
    } catch (err) {
      toast(err.message, true);
    }
    button.disabled = false;
    button.textContent = label;
  };
  const done = document.getElementById('iv-done');
  const set = (name, value) => (edit.elements[name].value = value);
  const grow = (names) => names.forEach((name) => (edit.elements[name].style.height = Math.min(420, edit.elements[name].scrollHeight + 4) + 'px'));
  const addPick = (kind, item, checked) => {
    const row = document.createElement('div');
    row.className = 'pick';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = checked;
    box.setAttribute('aria-label', 'Verwenden');
    const name = document.createElement('input');
    name.type = 'text';
    name.className = 'n';
    name.maxLength = 60;
    name.placeholder = kind === 'audiences' ? 'Zielgruppe' : 'Thema';
    name.value = item.name || '';
    const text = document.createElement('textarea');
    text.className = 'd';
    text.rows = 2;
    text.maxLength = 400;
    text.placeholder = kind === 'audiences' ? 'Wer das ist und was diese Leute wissen oder entscheiden wollen' : 'Worum es bei Fragen zu diesem Thema geht';
    text.value = item.description || '';
    row.append(box, name, text);
    iv.querySelector('[data-picks="' + kind + '"]').append(row);
    return name;
  };
  const picked = (kind) =>
    [...iv.querySelectorAll('[data-picks="' + kind + '"] .pick')]
      .filter((row) => row.querySelector('input[type=checkbox]').checked && row.querySelector('.n').value.trim())
      .map((row) => ({ name: row.querySelector('.n').value.trim(), description: row.querySelector('.d').value.trim() }));
  const count = () => {
    const a = picked('audiences').length;
    const t = picked('topics').length;
    iv.querySelector('.count').textContent = a && t ? a + (a === 1 ? ' Zielgruppe' : ' Zielgruppen') + ', ' + t + (t === 1 ? ' Thema' : ' Themen') + ': ergibt rund ' + a * 4 + ' bis ' + a * 6 + ' Fragen.' : 'Mindestens eine Zielgruppe und ein Thema wählen.';
    iv.querySelector('#iv-write').disabled = !(a && t);
  };
  iv.addEventListener('input', count);
  iv.querySelectorAll('[data-add]').forEach((b) =>
    b.addEventListener('click', () => {
      addPick(b.dataset.add, {}, true).focus();
      count();
    })
  );
  suggest.addEventListener('submit', (event) => {
    event.preventDefault();
    busy(suggest.querySelector('button'), 'Claude recherchiert …', async () => {
      const s = await send('POST', '/api/suggest', { input: suggest.querySelector('input').value, queries: suggest.querySelector('textarea').value });
      set('name', s.name);
      set('aliases', s.aliases.join(', '));
      set('domains', s.domains.join(', '));
      set('country', s.country);
      set('competitors', s.competitors.map((c) => [c.name, c.domains.join(', '), c.aliases.join(', ')].join(' | ').replace(/( \\\\| )+$/, '')).join('\\\\n'));
      grow(['competitors']);
      iv.querySelector('[name=summary]').value = s.summary;
      iv.querySelectorAll('[data-picks]').forEach((box) => box.replaceChildren());
      s.audiences.forEach((a) => addPick('audiences', a, true));
      s.topics.forEach((t) => addPick('topics', t, true));
      iv.hidden = false;
      done.hidden = true;
      count();
      iv.scrollIntoView({ behavior: 'smooth', block: 'start' });
      toast('Recherche fertig. Jetzt Zielgruppen und Themen prüfen.');
    });
  });
  iv.querySelector('#iv-write').addEventListener('click', (event) => {
    busy(event.currentTarget, 'Claude schreibt die Fragen …', async () => {
      const f = new FormData(edit);
      const audiences = picked('audiences');
      const r = await send('POST', '/api/questions', {
        name: f.get('name'),
        aliases: list(f.get('aliases')),
        domains: list(f.get('domains')),
        country: f.get('country'),
        summary: iv.querySelector('[name=summary]').value,
        audiences,
        topics: picked('topics'),
        queries: suggest.querySelector('textarea').value,
      });
      set('prompts', r.prompts.map((q) => [q.text, q.topic, q.source, q.audience].join(' | ').replace(/( \\\\| )+$/, '')).join('\\\\n'));
      set('audiences', r.audiences.map((a) => [a.name, a.description].join(' | ').replace(/( \\\\| )+$/, '')).join('\\\\n'));
      grow(['prompts', 'audiences']);
      toast(r.prompts.length + ' Fragen für ' + r.audiences.length + (r.audiences.length === 1 ? ' Zielgruppe' : ' Zielgruppen') + ' eingefüllt. Bitte prüfen, dann speichern.');
      // The choice now stands in the form below; shown once, not twice.
      iv.hidden = true;
      done.hidden = false;
      done.querySelector('span').textContent = 'Auswahl übernommen: ' + r.audiences.map((a) => a.name).join(', ') + '. Zielgruppen und Fragen stehen jetzt unten im Formular.';
      edit.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
  done.querySelector('button').addEventListener('click', () => {
    done.hidden = true;
    iv.hidden = false;
  });
}

const dialog = document.getElementById('run-dialog');
const progress = document.getElementById('progress');
function follow(jobId) {
  progress.classList.add('on');
  document.querySelectorAll('[data-open-run]').forEach((b) => (b.disabled = true));
  const source = new EventSource('/api/jobs/' + jobId);
  source.onmessage = (event) => {
    const job = JSON.parse(event.data);
    progress.querySelector('.fill').style.width = (job.total ? (job.done / job.total) * 100 : 0) + '%';
    progress.querySelector('.state').textContent = job.done + ' von ' + job.total + ' ' + job.unit + (job.last ? ' · ' + job.last : '');
    if (job.status === 'done') {
      source.close();
      location.href = '/b/' + job.slug + '?run=' + encodeURIComponent(job.runId);
    } else if (job.status === 'error') {
      source.close();
      progress.classList.remove('on');
      document.querySelectorAll('[data-open-run]').forEach((b) => (b.disabled = false));
      toast(job.error, true);
    }
  };
  source.onerror = () => { source.close(); toast('Verbindung zum lokalen Dienst verloren', true); };
}
if (dialog) {
  const field = (name) => dialog.querySelector('[name=' + name + ']');
  const count = dialog.querySelector('.count');
  const prompts = Number(dialog.dataset.prompts);
  const update = () => (count.textContent = String(prompts * ((Number(field('runs').value) || 0) + (Number(field('recallRuns').value) || 0))));
  field('runs').addEventListener('input', update);
  field('recallRuns').addEventListener('input', update);
  let target = '';
  document.querySelectorAll('[data-open-run]').forEach((b) =>
    b.addEventListener('click', () => {
      target = b.dataset.openRun;
      dialog.querySelector('h3').textContent = target ? 'Welle hinzufügen' : 'Lauf starten';
      dialog.querySelector('.model').hidden = Boolean(target);
      dialog.querySelector('.wave-hint').hidden = !target;
      update();
      dialog.showModal();
    })
  );
  dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-confirm]').addEventListener('click', async () => {
    dialog.close();
    try {
      const body = { runs: Number(field('runs').value), recallRuns: Number(field('recallRuns').value), model: field('model').value };
      const job = await send('POST', '/api/brands/' + dialog.dataset.slug + '/runs' + (target ? '/' + target + '/wave' : ''), body);
      follow(job.id);
    } catch (err) {
      toast(err.message, true);
    }
  });
  if (dialog.dataset.job) follow(dialog.dataset.job);
}

document.querySelectorAll('[data-evidence]').forEach((b) =>
  b.addEventListener('click', async () => {
    try {
      const job = await send('POST', b.dataset.evidence, {});
      follow(job.id);
    } catch (err) {
      toast(err.message, true);
    }
  })
);

document.querySelectorAll('[data-track]').forEach((b) =>
  b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await send('POST', b.dataset.url, { name: b.dataset.track });
      b.textContent = b.dataset.track + ' wird beobachtet';
      toast(b.dataset.track + ' steht jetzt auf der Liste. Die Domain kannst du unter Bearbeiten ergänzen.');
    } catch (err) {
      toast(err.message, true);
      b.disabled = false;
    }
  })
);

const review = document.querySelector('form.review');
if (review) {
  review.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = review.querySelector('button[type=submit]');
    button.disabled = true;
    const f = new FormData(review);
    try {
      await send('POST', review.dataset.action, {
        assessment: f.get('assessment'),
        author: f.get('author'),
        app: f.get('app'),
        claims: [...review.querySelectorAll('[data-claim]')].map((el) => ({ id: el.dataset.claim, verdict: (el.querySelector('input:checked') || {}).value || 'open', note: el.querySelector('input[type=text]').value })),
        kinds: [...review.querySelectorAll('[data-kind]')].map((el) => ({ promptId: el.dataset.prompt, run: Number(el.dataset.kind), kind: el.querySelector('select').value, reviewed: el.querySelector('input[type=checkbox]').checked })),
        appChecks: [...review.querySelectorAll('[data-app]')].map((el) => ({ promptId: el.dataset.app, text: el.querySelector('textarea').value })),
      });
      toast('Gespeichert. Der Kundenbericht zeigt den neuen Stand.');
      setTimeout(() => location.reload(), 900);
    } catch (err) {
      toast(err.message, true);
      button.disabled = false;
    }
  });
}
`;

function frame(input: { title: string; sub: string; lines?: string[]; nav?: string; main: string }): string {
  const body = `${hero({ sub: input.sub, title: input.title, lines: input.lines ?? [], nav: input.nav })}
<main class="container">
${input.main}
</main>
<div id="toast" role="status" aria-live="polite"></div>
<script>${SCRIPT}</script>`;
  return page({ lang: 'de', title: `${input.title} · KI-Sichtbarkeit`, body, extraCss: CSS });
}

const pct = (n: number | null) => (n === null ? '–' : `${n} %`);
const HOME = '<a href="/">KI-Sichtbarkeit</a>';

/** Share of answers naming the brand, run by run. */
function trendChart(runs: StoredRun[], currentId: string): string {
  const points = runs.slice(-12);
  if (points.length < 2) return '';
  const w = 960;
  const h = 200;
  const left = 40;
  const right = 24;
  const top = 26;
  const bottom = 34;
  const x = (i: number) => left + (i * (w - left - right)) / (points.length - 1);
  const y = (v: number) => top + ((100 - v) * (h - top - bottom)) / 100;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.snapshot.summary.visibility ?? 0).toFixed(1)}`).join(' ');
  const grid = [0, 50, 100].map((v) => `<line class="axis" x1="${left}" x2="${w - right}" y1="${y(v)}" y2="${y(v)}"/><text class="lbl" x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
  const dots = points
    .map((p, i) => {
      const v = p.snapshot.summary.visibility ?? 0;
      const current = p.id === currentId;
      const date = new Intl.DateTimeFormat('de-CH', { day: '2-digit', month: '2-digit' }).format(new Date(p.snapshot.createdAt));
      // A new model moves the values without anything having changed for the brand.
      const switched = i > 0 && points[i - 1].snapshot.engine.model !== p.snapshot.engine.model;
      const mark = switched ? `<line x1="${x(i) - 14}" x2="${x(i) - 14}" y1="${top - 8}" y2="${h - bottom}" stroke="#b45309" stroke-width="1.5" stroke-dasharray="4 4"/><text class="lbl" x="${x(i) - 18}" y="${top - 12}" text-anchor="end" fill="#b45309">Modellwechsel</text>` : '';
      return `${mark}<circle cx="${x(i)}" cy="${y(v)}" r="${current ? 6 : 4}" fill="${current ? '#0f766e' : '#fff'}" stroke="#0f766e" stroke-width="2"/>
<text class="val" x="${x(i)}" y="${y(v) - 11}" text-anchor="middle">${v} %</text>
<text class="lbl" x="${x(i)}" y="${h - 10}" text-anchor="middle">${date}</text>`;
    })
    .join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Verlauf: Anteil der Antworten, die die Marke nennen">${grid}<path d="${path}" fill="none" stroke="#0f766e" stroke-width="2.5" stroke-linejoin="round"/>${dots}</svg>`;
}

function overviewPage(dir: string): string {
  const brands = listBrands(dir);
  const cards = brands
    .map(({ slug, config }) => {
      const runs = listRuns(dir, slug);
      const last = runs.at(-1)?.snapshot;
      const before = runs.at(-2)?.snapshot;
      const delta = last && before && last.summary.visibility !== null && before.summary.visibility !== null ? last.summary.visibility - before.summary.visibility : null;
      return `<a class="card brand" href="/b/${slug}">
<h2>${escapeHtml(config.brand.name)}</h2>
<p class="big">${last ? pct(last.summary.visibility) : '–'}${delta ? ` <span class="chip ${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '+' : ''}${delta}</span>` : ''}</p>
<p class="meta">${last ? `der Antworten nennen die Marke · ${formatDate(last.createdAt, false)}` : 'noch kein Lauf'}</p>
<p class="meta">${config.prompts.length} Fragen · ${config.competitors.length} Mitbewerber · ${runs.length} ${runs.length === 1 ? 'Lauf' : 'Läufe'}</p>
</a>`;
    })
    .join('\n');
  const main = brands.length
    ? `<section class="card toolbar"><div><h2>Marken</h2><p class="hint" style="margin:0">Pro Marke eine Liste von Fragen, die regelmässig einem KI-Assistenten gestellt werden.</p></div><a class="btn" href="/new">Neue Marke</a></section>
<div class="grid">${cards}</div>`
    : `<section class="card empty"><h2 style="justify-content:center">Noch keine Marke</h2><p>Lege eine Marke mit ihren Fragen an, dann lässt sich der erste Lauf starten.</p><a class="btn" href="/new">Neue Marke</a></section>`;
  return frame({ title: 'KI-Sichtbarkeit', sub: 'Paul AI GEO Analyzer', lines: ['Wird eine Marke von KI-Assistenten genannt und zitiert?'], main });
}

function brandPage(options: UiOptions, slug: string, config: VisibilityConfig, runId: string | null, job: Job | null): string {
  const { dir } = options;
  const runs = listRuns(dir, slug);
  const current = (runId ? runs.find((r) => r.id === runId) : undefined) ?? runs.at(-1);
  const running = job && job.slug === slug && job.status === 'running' ? job : null;
  const nav = `${HOME}<span>/</span><strong>${escapeHtml(config.brand.name)}</strong>`;
  const models = options.models ?? [];
  const dialog = `<dialog id="run-dialog" data-slug="${slug}" data-prompts="${config.prompts.length}"${running ? ` data-job="${running.id}"` : ''}>
<h3>Lauf starten</h3>
<p>Jede Frage wird mehrmals an Claude gestellt, mit und ohne Websuche. Jede Anfrage kostet Geld und dauert rund eine halbe Minute.</p>
<p class="wave-hint" hidden>Die Welle stellt dieselben Fragen noch einmal und fügt die Antworten dem gewählten Lauf an, mit demselben Modell. Am meisten bringt sie an einem anderen Tag.</p>
<label>Antworten pro Frage mit Websuche <input type="number" name="runs" min="1" max="20" value="${config.runs}"></label>
<label style="margin-top:10px">Antworten pro Frage ohne Websuche <input type="number" name="recallRuns" min="0" max="20" value="${config.recallRuns}"></label>
<label class="stack model">Modell <select name="model">${models.map((m) => `<option value="${escapeHtml(m.id)}"${m.id === options.defaultModel ? ' selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}</select></label>
<p style="margin:12px 0 0">${config.prompts.length} Fragen, das sind <strong class="count"></strong> Anfragen, dazu je eine kurze für die Einstufung.</p>
<div class="actions"><button type="button" class="ghost" data-cancel>Abbrechen</button><button type="button" data-confirm>Starten</button></div>
</dialog>`;
  const runUrl = current ? `/api/brands/${slug}/runs/${encodeURIComponent(current.id)}` : '';
  const toolbar = `<section class="card">
<div class="toolbar"><div><h2>${runs.length ? 'Läufe' : 'Noch kein Lauf'}</h2><p class="hint" style="margin:0">${config.prompts.length} Fragen · ${config.competitors.length} Mitbewerber${config.country ? ` · Suche aus ${escapeHtml(config.country)}` : ''}</p></div>
<div style="display:flex;gap:10px;flex-wrap:wrap">${current ? `<a class="btn ghost" href="/b/${slug}/report?run=${encodeURIComponent(current.id)}" target="_blank" rel="noopener">Kundenbericht</a>` : ''}<a class="btn ghost" href="/b/${slug}/edit">Bearbeiten</a><button type="button" data-open-run="">Lauf starten</button></div></div>
<div class="progress" id="progress" style="margin-top:16px"><div class="track"><div class="fill" style="width:0"></div></div><p class="muted state">Wird gestartet …</p></div>
${runs.length > 1 ? `<div style="margin-top:18px">${trendChart(runs, current!.id)}</div>` : ''}
${
  runs.length
    ? `<div class="scroll" style="margin-top:14px"><table><tr><th>Lauf</th><th class="num">Genannt</th><th class="num">Bandbreite</th><th class="num">Zitiert</th><th class="num">Ohne Suche</th><th class="num">Antworten</th><th class="num">Tage</th><th>Modell</th></tr>${[...runs]
        .reverse()
        .map((r) => {
          const range = intervalFor(r.snapshot, 'mentioned');
          return `<tr class="${r.id === current!.id ? 'current' : ''}"><td><a href="/b/${slug}?run=${encodeURIComponent(r.id)}">${formatDate(r.snapshot.createdAt)}</a>${r.snapshot.label ? ` <span class="muted">${escapeHtml(r.snapshot.label)}</span>` : ''}</td>
<td class="num">${pct(r.snapshot.summary.visibility)}</td><td class="num muted">${range ? `${range.low}–${range.high} %` : '–'}</td><td class="num">${pct(r.snapshot.summary.cited)}</td><td class="num">${pct(r.snapshot.summary.recall?.visibility ?? null)}</td>
<td class="num">${r.snapshot.summary.answers} <span class="muted">(${r.snapshot.prompts.length} × ${r.snapshot.runs})</span></td><td class="num">${daysOf(r.snapshot).length}</td><td class="muted">${escapeHtml(r.snapshot.engine.model)}</td></tr>`;
        })
        .join('')}</table></div>
<p class="hint" style="margin:10px 0 0">Läufe sind nur vergleichbar, wenn Fragen und Modell gleich geblieben sind. Die Bandbreite zeigt, wo der Wert mit 95 % Sicherheit liegt.</p>`
    : ''
}
</section>`;

  // What stands between this run and a report that holds up.
  let quality = '';
  if (current) {
    const cs = current.snapshot;
    const days = daysOf(cs).length;
    const claims = claimsOf(cs);
    const open = claims.filter((c) => c.review.verdict === 'open').length;
    const agreement = appAgreement(cs);
    const review = `/b/${slug}/review?run=${encodeURIComponent(current.id)}`;
    const item = (ok: boolean, title: string, text: string, action = '') => `<li class="${ok ? 'ok' : ''}"><span class="mark"></span><span>${title}<small>${text}</small></span>${action}</li>`;
    quality = `<section class="card"><h2>Belastbarkeit dieses Laufs</h2><p class="hint">Was der Lauf braucht, damit der Kundenbericht hält, was er sagt.</p><ul class="checks">
${item(cs.prompts.length >= 10, `${cs.prompts.length} Fragen`, 'Ab zehn Fragen trägt das Ergebnis; mehr Fragen zählen stärker als mehr Wiederholungen.', `<a class="btn ghost" href="/b/${slug}/edit">Fragen bearbeiten</a>`)}
${item(cs.summary.answers >= 50, `${cs.summary.answers} Antworten`, 'Ab fünfzig Antworten wird die Bandbreite eng genug für einen Vergleich über die Zeit.', `<button type="button" class="ghost" data-open-run="${escapeHtml(current.id)}">Welle hinzufügen</button>`)}
${item(days >= 2, days === 1 ? 'An einem Tag erhoben' : `An ${days} Tagen erhoben`, 'Antworten eines Tages stützen sich auf dieselben Suchergebnisse. Eine Welle an einem anderen Tag macht sie unabhängiger.')}
${item(Boolean(cs.summary.recall?.answers), cs.summary.recall?.answers ? `Ohne Websuche: ${pct(cs.summary.recall.visibility)}` : 'Ohne Websuche nicht gemessen', 'Was das Modell von sich aus über die Marke weiss.')}
${item(Boolean(cs.summary.kinds) && open === 0, cs.summary.kinds ? `${claims.length} Aussagen über die Marke, ${open} ungeprüft` : 'Keine Einstufung', 'Empfohlen, erwähnt oder kritisch, und ob stimmt, was die Antworten behaupten.', `<a class="btn ghost" href="${review}">Prüfen</a>`)}
${item(agreement.checked > 0, agreement.checked ? `App-Stichprobe: ${agreement.agree} von ${agreement.checked} stimmen überein` : 'Kein Abgleich mit der App', 'Einige Fragen von Hand in der App stellen und die Antwort einfügen.', `<a class="btn ghost" href="${review}#app">Stichprobe</a>`)}
${item(Boolean(cs.evidence?.pages), cs.evidence ? `Seiten geprüft${cs.evidence.crawlers ? `, KI-Crawler ${{ open: 'zugelassen', blocked: 'eingeschränkt', unknown: 'nicht feststellbar' }[cs.evidence.crawlers.status]}` : ''}` : 'Seiten nicht geprüft', 'Seitenanalyse der eigenen und der stattdessen zitierten Seiten: der Beleg hinter den Empfehlungen, der Massnahmenkatalog und die Einordnung der zitierten Quellen.', `${cs.evidence?.pages ? `<a class="btn ghost" href="/b/${slug}/measures.csv?run=${encodeURIComponent(current.id)}">Massnahmen (CSV)</a>` : ''}<button type="button" class="ghost" data-evidence="${runUrl}/evidence">${cs.evidence?.pages ? 'Neu prüfen' : 'Seiten prüfen'}</button>`)}
${item(Boolean(cs.assessment?.text), cs.assessment?.text ? 'Einschätzung geschrieben' : 'Keine Einschätzung', 'Was die Zahlen für diesen Kunden heissen und was zuerst zu tun ist: der Teil, den nur wir schreiben können.', `<a class="btn ghost" href="${review}">Schreiben</a>`)}
</ul>
${
  cs.summary.discovered?.length
    ? `<h2 style="margin-top:22px">In den Antworten genannt, aber nicht beobachtet</h2><p class="hint">Wen der Assistent von sich aus ins Spiel bringt. Ein Klick setzt den Namen auf die Liste der Mitbewerber; er zählt ab dem nächsten Lauf.</p><div class="found">${cs.summary.discovered
        .filter((d) => !config.competitors.some((c) => c.name.toLowerCase() === d.name.toLowerCase()))
        .slice(0, 12)
        .map((d) => `<button type="button" data-track="${escapeHtml(d.name)}" data-url="/api/brands/${slug}/competitors">${escapeHtml(d.name)} · ${d.answers}</button>`)
        .join('')}</div>`
    : ''
}
</section>`;
  }
  const sections = current
    ? `${visibilitySections(current.snapshot, { editUrl: `/b/${slug}/edit`, csvUrl: `/b/${slug}/measures.csv?run=${encodeURIComponent(current.id)}`, evidenceUrl: `${runUrl}/evidence` })}\n${visibilityFooter(current.snapshot)}`
    : '';
  return frame({
    title: config.brand.name,
    sub: 'KI-Sichtbarkeit',
    lines: current ? [escapeHtml(engineLine(current.snapshot)), formatDate(current.snapshot.createdAt)] : [],
    nav,
    main: `${toolbar}\n${quality}\n${sections}\n${dialog}`,
  });
}

function editPage(slug: string | null, config: VisibilityConfig | null): string {
  const v = (s: string | undefined) => escapeHtml(s ?? '');
  const competitors = (config?.competitors ?? []).map((c) => [c.name, (c.domains ?? []).join(', '), (c.aliases ?? []).join(', ')].join(' | ').replace(/( \| )+$/, '')).join('\n');
  const title = config ? `${config.brand.name} bearbeiten` : 'Neue Marke';
  const nav = config ? `${HOME}<span>/</span><a href="/b/${slug}">${escapeHtml(config.brand.name)}</a><span>/</span><strong>Bearbeiten</strong>` : `${HOME}<span>/</span><strong>Neue Marke</strong>`;
  const suggest = `<section class="card"><h2>${config ? 'Fragen im Interview neu erarbeiten' : 'Interview: Marke, Zielgruppen, Fragen'}</h2><p class="hint">In drei Schritten. 1. Claude recherchiert die Marke (rund eine Minute). 2. Du bestätigst oder änderst die vorgeschlagenen Zielgruppen und Themen. 3. Claude schreibt die Fragen gezielt pro Zielgruppe und füllt das Formular unten; gespeichert wird erst mit «Speichern».${config ? ' Die bestehenden Fragen werden im Formular ersetzt; ein neuer Lauf ist dann nicht mehr mit den bisherigen vergleichbar.' : ''}</p>
<form class="suggest" id="suggest"><label>Marke oder Website<input type="text" name="input" required maxlength="200" placeholder="economiesuisse.ch" autocomplete="off" value="${v(config?.brand.domains?.[0] ?? config?.brand.name)}"></label><button type="submit">Recherchieren</button>
<label class="wide">Suchanfragen aus der Search Console <small style="font-weight:400;color:var(--muted)">freiwillig; eine pro Zeile oder der Export eingefügt. Die Fragen stützen sich dann auf das, was Leute wirklich suchen, und sind im Bericht so ausgewiesen.</small><textarea name="queries" placeholder="drupal agentur schweiz&#10;headless cms kosten"></textarea></label></form>
<div id="iv" hidden>
<label>So versteht Claude die Marke <small style="font-weight:400;color:var(--muted)">Stimmt etwas nicht, hier korrigieren: die Fragen stützen sich darauf.</small><textarea name="summary" rows="3" maxlength="800"></textarea></label>
<h3>Wen will die Marke erreichen?</h3><p class="hint" style="margin:0">Vorschläge aus der Recherche. Abwählen, was nicht passt, Namen und Beschreibung anpassen, eigene ergänzen. Zwei bis vier Zielgruppen sind ein guter Umfang.</p>
<div data-picks="audiences"></div><div><button type="button" class="ghost" data-add="audiences">Zielgruppe hinzufügen</button></div>
<h3>Wofür soll sie gefunden werden?</h3><p class="hint" style="margin:0">Pro Zielgruppe wählt Claude die zwei bis drei Themen, die für sie am meisten zählen.</p>
<div data-picks="topics"></div><div><button type="button" class="ghost" data-add="topics">Thema hinzufügen</button></div>
<div class="foot"><span class="hint count" style="margin:0"></span><button type="button" id="iv-write">Fragen schreiben</button></div>
</div>
<div id="iv-done" class="foot" hidden><span class="hint" style="margin:0"></span><button type="button" class="ghost">Auswahl ändern</button></div></section>\n`;
  const main = `${suggest}<section class="card"><form class="edit" data-action="${slug ? `/api/brands/${slug}` : '/api/brands'}">
<div class="row2">
<label>Marke <input name="name" required value="${v(config?.brand.name)}" placeholder="Acme"></label>
<label>Weitere Schreibweisen <small>mit Komma getrennt; zählen ebenfalls als Nennung</small><input name="aliases" value="${v(config?.brand.aliases?.join(', '))}" placeholder="Acme AG, Acme Schweiz"></label>
</div>
<label>Domains der Marke <small>mit Komma getrennt, ohne https://; Subdomains zählen mit</small><input name="domains" type="text" value="${v(config?.brand.domains?.join(', '))}" placeholder="acme.ch, acme-shop.ch"></label>
<label>Zielgruppen <small>eine pro Zeile: Name | Beschreibung. Wen die Marke erreichen will; das Interview oben füllt sie. Die Beschreibung steht im Bericht.</small><textarea name="audiences" placeholder="Medien | Journalistinnen, die unter Zeitdruck belegbare Zahlen suchen" style="min-height:70px">${v((config?.audiences ?? []).map((a) => [a.name, a.description].join(' | ').replace(/( \| )+$/, '')).join('\n'))}</textarea></label>
<label>Fragen <small>eine pro Zeile: Frage | Thema | Herkunft | Zielgruppe. So wie ein Kunde sie einem KI-Assistenten stellen würde, ohne die Marke zu nennen. Zwei bis drei Formulierungen pro Thema zeigen, ob ein Ergebnis hält; die Herkunft (Search Console, Kundenanfrage, Site-Suche, Recherche) steht im Bericht. Mit einer Zielgruppe (Medien, Kundinnen, Mitglieder) zeigt der Bericht die Sichtbarkeit auch pro Zielgruppe.</small><textarea name="prompts" required placeholder="Welche Agenturen in der Schweiz bauen Websites mit Drupal? | Drupal | Search Console | Marketing">${v(config?.prompts.map((p) => [p.text, p.topic ?? '', p.source ?? '', p.audience ?? ''].join(' | ').replace(/( \| )+$/, '')).join('\n'))}</textarea></label>
<label>Mitbewerber <small>einer pro Zeile: Name | Domains | weitere Schreibweisen</small><textarea name="competitors" placeholder="Globex | globex.ch, globex.com | Globex AG">${v(competitors)}</textarea></label>
<div class="row2">
<label>Land der Suche <small>ISO-Code mit zwei Buchstaben, leer für keinen Standort</small><input name="country" maxlength="2" value="${v(config?.country ?? (config ? '' : 'CH'))}" placeholder="CH"></label>
<label>Antworten pro Frage mit Websuche <small>Antworten schwanken; fünf pro Welle sind ein guter Wert</small><input name="runs" type="number" min="1" max="20" value="${config?.runs ?? DEFAULT_RUNS}"></label>
</div>
<label>Antworten pro Frage ohne Websuche <small>zeigt, was das Modell von sich aus über die Marke weiss; 0 schaltet es aus</small><input name="recallRuns" type="number" min="0" max="20" value="${config?.recallRuns ?? DEFAULT_RECALL_RUNS}" style="max-width:160px"></label>
<div style="display:flex;gap:10px;justify-content:flex-end"><a class="btn ghost" href="${slug ? `/b/${slug}` : '/'}">Abbrechen</a><button type="submit">Speichern</button></div>
</form></section>`;
  return frame({ title, sub: 'KI-Sichtbarkeit', nav, main });
}

const KIND_LABEL: Record<MentionKind, string> = { recommended: 'empfohlen', mentioned: 'erwähnt', negative: 'kritisch' };

/** Up to five questions for the spot check in the app, spread over the list. */
function samplePrompts(s: VisibilitySnapshot): VisibilitySnapshot['prompts'] {
  const answered = s.prompts.filter((p) => p.answered > 0);
  const step = Math.max(1, Math.ceil(answered.length / 5));
  const picked = answered.filter((_, i) => i % step === 0).slice(0, 5);
  // A question already checked stays on the page, wherever it sits in the list.
  for (const check of s.appChecks ?? []) {
    const prompt = answered.find((p) => p.id === check.promptId);
    if (prompt && !picked.includes(prompt)) picked.push(prompt);
  }
  return picked;
}

/** Where a person adds what no measurement can: the assessment, whether claims are true, a look into the app. */
function reviewPage(slug: string, config: VisibilityConfig, run: StoredRun): string {
  const s = run.snapshot;
  const brand = escapeHtml(s.brand.name);
  const v = (text: string | undefined) => escapeHtml(text ?? '');
  const claims = claimsOf(s);
  const claimItems = claims
    .map(
      (c) => `<div class="item" data-claim="${escapeHtml(c.id)}"><p class="t">${escapeHtml(c.text)}</p><p class="muted" style="font-size:12.5px">${escapeHtml(c.question)}</p>
<div class="opts">${(['open', 'true', 'false'] as const).map((verdict) => `<label><input type="radio" name="claim-${escapeHtml(c.id)}" value="${verdict}"${c.review.verdict === verdict ? ' checked' : ''}> ${{ open: 'nicht geprüft', true: 'stimmt', false: 'stimmt nicht' }[verdict]}</label>`).join('')}</div>
<input type="text" value="${v(c.review.note)}" placeholder="Richtig ist … (steht im Bericht neben der falschen Aussage)" aria-label="Anmerkung zur Aussage"></div>`
    )
    .join('');
  const kindItems = s.prompts
    .flatMap((p) => p.answers.filter((a) => !a.error && a.brandRank != null && a.kinds).map((a) => ({ p, a })))
    .map(({ p, a }) => {
      const text = stripMarkdown(a.text ?? '');
      const at = Math.max(0, firstMention(text, s.brand));
      const context = `${at > 160 ? '… ' : ''}${text.slice(Math.max(0, at - 160), at + 320)}${at + 320 < text.length ? ' …' : ''}`;
      return `<div class="item" data-kind="${a.run}" data-prompt="${escapeHtml(p.id)}"><p class="t">${escapeHtml(p.text)} <span class="muted" style="font-weight:400">· Antwort ${a.run}</span></p><p class="ctx">${escapeHtml(context)}</p>
<div class="opts"><select aria-label="Art der Nennung">${[...MENTION_KINDS.map((k) => [k, KIND_LABEL[k]]), ['none', 'nicht die Marke gemeint']].map(([value, text]) => `<option value="${value}"${a.brandKind === value ? ' selected' : ''}>${text}</option>`).join('')}</select>
<label><input type="checkbox"${a.kindReviewed ? ' checked' : ''}> von Hand geprüft</label></div></div>`;
    })
    .join('');
  const checks = new Map((s.appChecks ?? []).map((c) => [c.promptId, c]));
  const appItems = samplePrompts(s)
    .map((p) => {
      const check = checks.get(p.id);
      const mostly = p.mentioned * 2 >= p.answered;
      const result = check ? `In der App ${check.brandMentioned ? 'genannt' : 'nicht genannt'}; die Messung sagt ${p.mentioned} von ${p.answered}: ${check.brandMentioned === mostly ? 'stimmt überein' : 'weicht ab'}.` : `Messung: ${brand} in ${p.mentioned} von ${p.answered} Antworten genannt.`;
      return `<div class="item" data-app="${escapeHtml(p.id)}"><p class="t">${escapeHtml(p.text)}</p><p class="muted" style="font-size:12.5px">${result}</p>
<textarea aria-label="Antwort aus der App" placeholder="Die Frage in der App in einem neuen Chat stellen und die ganze Antwort hier einfügen." style="min-height:90px">${v(check?.text)}</textarea></div>`;
    })
    .join('');
  const nav = `${HOME}<span>/</span><a href="/b/${slug}?run=${encodeURIComponent(run.id)}">${escapeHtml(config.brand.name)}</a><span>/</span><strong>Prüfen</strong>`;
  const main = `<form class="review" data-action="/api/brands/${slug}/runs/${encodeURIComponent(run.id)}/review">
<section class="card"><h2>Einschätzung</h2><p class="hint">Steht im Kundenbericht direkt nach der Zusammenfassung, unter «Was das für ${brand} heisst». Was bedeuten die Zahlen für diesen Kunden, und was ist zuerst zu tun? Absätze mit einer Leerzeile trennen.</p>
<textarea name="assessment" maxlength="6000" aria-label="Einschätzung">${v(s.assessment?.text)}</textarea>
<label style="display:grid;gap:5px;font-weight:600;font-size:13px;margin-top:12px;max-width:320px">Geschrieben von <input type="text" name="author" maxlength="80" value="${v(s.assessment?.author)}" placeholder="Vorname Name"></label></section>
<section class="card"><h2>Aussagen über ${brand}</h2><p class="hint">Was die Antworten als Tatsache über die Marke sagen. Falsche Aussagen kommen mit der Richtigstellung in den Bericht und werden zu einer Empfehlung.</p>${claimItems || '<p class="muted">Dieser Lauf enthält keine Aussagen über die Marke. Sie entstehen im zweiten Durchgang, wenn die Marke genannt wird.</p>'}</section>
<section class="card"><h2>Art der Nennung</h2><p class="hint">Die Einstufung stammt von einem zweiten Durchgang durch das Modell. Eine Stichprobe von Hand zeigt, ob sie stimmt; der Bericht nennt, wie viele geprüft sind.</p>${kindItems || '<p class="muted">Keine eingestufte Nennung in diesem Lauf.</p>'}</section>
<section class="card" id="app"><h2>Abgleich mit der App</h2><p class="hint">Gemessen wird über die Schnittstelle. Diese Stichprobe zeigt, ob die App dasselbe sagt: Frage in der App stellen, Antwort einfügen. Der Bericht nennt, wie oft App und Messung übereinstimmen.</p>
<label style="display:grid;gap:5px;font-weight:600;font-size:13px;max-width:320px">App <input type="text" name="app" maxlength="60" value="${v(s.appChecks?.[0]?.app ?? 'Claude-App')}"></label>${appItems}</section>
<div class="sticky"><a class="btn ghost" href="/b/${slug}?run=${encodeURIComponent(run.id)}">Zurück</a><a class="btn ghost" href="/b/${slug}/report?run=${encodeURIComponent(run.id)}" target="_blank" rel="noopener">Kundenbericht</a><button type="submit">Speichern</button></div>
</form>`;
  return frame({ title: `${config.brand.name} prüfen`, sub: 'KI-Sichtbarkeit', lines: [formatDate(s.createdAt)], nav, main });
}

class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (req.headers['x-geo-ui'] !== '1' || !String(req.headers['content-type'] ?? '').startsWith('application/json')) throw new HttpError(403, 'Anfrage nicht von dieser Oberfläche');
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'Eingabe zu gross');
    chunks.push(chunk as Buffer);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, 'Kein gültiges JSON');
  }
}

/** Builds a config from the form; prompts keep their id when the text is unchanged. */
export function configFromForm(body: Record<string, unknown>, previous: VisibilityConfig | null): VisibilityConfig {
  const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const items = (Array.isArray(body.prompts) ? body.prompts : [])
    .map((p) => {
      const o = (typeof p === 'string' ? { text: p } : p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
      return { text: str(o.text), topic: str(o.topic), source: str(o.source), audience: str(o.audience) };
    })
    .filter((p) => p.text);
  const used = new Set<string>();
  const known = new Map((previous?.prompts ?? []).map((p) => [p.text, p.id]));
  const taken = new Set((previous?.prompts ?? []).map((p) => p.id));
  let counter = 0;
  const seenText = new Set<string>();
  const prompts = items
    .filter((p) => !seenText.has(p.text) && Boolean(seenText.add(p.text)))
    .map(({ text, topic, source, audience }) => {
      let id = known.get(text);
      if (!id || used.has(id)) {
        do id = `p${++counter}`;
        while (taken.has(id) || used.has(id));
      }
      used.add(id);
      return { id, text, ...(topic ? { topic } : {}), ...(source ? { source } : {}), ...(audience ? { audience } : {}) };
    });
  const country = typeof body.country === 'string' && body.country.trim() ? body.country.trim() : undefined;
  return parseVisibilityConfig(
    JSON.stringify({
      brand: { name: body.name, aliases: body.aliases, domains: body.domains },
      competitors: body.competitors ?? [],
      prompts,
      audiences: body.audiences ?? [],
      runs: body.runs,
      ...(body.recallRuns === undefined ? {} : { recallRuns: body.recallRuns }),
      ...(country ? { country } : {}),
    }),
    'Eingabe'
  );
}

/** Search queries from a pasted list or a Search Console export: header and numbers go. */
function queriesOf(value: unknown): string[] {
  return [
    ...new Set(
      (typeof value === 'string' ? value : '')
        .split('\n')
        .map((line) => line.split(/\t|,(?=\s*\d)|;/)[0].replace(/^"|"$/g, '').trim())
        .filter((q) => q.length > 2 && q.length <= 120 && !/^(top queries|query|suchanfrage|häufigste suchanfragen)/i.test(q) && /\p{L}/u.test(q))
    ),
  ].slice(0, 60);
}

export function createUiServer(options: UiOptions): Server {
  const { dir } = options;
  let job: Job | null = null;
  let suggesting = false;

  const publish = () => {
    if (!job) return;
    const { listeners, ...state } = job;
    for (const res of listeners) {
      res.write(`data: ${JSON.stringify(state)}\n\n`);
      if (state.status !== 'running') res.end();
    }
    if (state.status !== 'running') listeners.clear();
  };

  const begin = (slug: string, unit: string, total: number): Job => {
    if (job?.status === 'running') throw new HttpError(409, 'Es läuft bereits ein Lauf');
    const started: Job = { id: Date.now().toString(36), slug, unit, total, done: 0, last: '', status: 'running', listeners: new Set() };
    job = started;
    return started;
  };
  const settle = (started: Job, work: Promise<string>) => {
    work
      .then((runId) => {
        started.runId = runId;
        started.status = 'done';
      })
      .catch((err) => {
        started.status = 'error';
        started.error = err instanceof Error ? err.message : String(err);
      })
      .finally(publish);
    return started;
  };
  const saveRun = (slug: string, runId: string, snapshot: VisibilitySnapshot) => {
    mkdirSync(join(dir, slug), { recursive: true });
    writeFileSync(join(dir, slug, `${runId}.json`), JSON.stringify(snapshot, null, 2));
  };

  /** A new run, or with `into` a wave: the same questions again, added to that run. */
  const startJob = (slug: string, config: VisibilityConfig, model?: string, into?: StoredRun): Job => {
    if (job?.status === 'running') throw new HttpError(409, 'Es läuft bereits ein Lauf');
    let made: ReturnType<UiOptions['makeAsk']>;
    try {
      made = options.makeAsk(config, model);
    } catch (err) {
      throw new HttpError(400, err instanceof Error ? err.message : String(err));
    }
    const started = begin(slug, 'Antworten', config.prompts.length * (config.runs + config.recallRuns));
    return settle(
      started,
      runVisibility({
        config,
        ask: made.ask,
        judge: made.judge,
        existing: into
          ? (id, mode) => {
              const prompt = into.snapshot.prompts.find((p) => p.id === id);
              return (mode === 'recall' ? prompt?.recall?.answers.length : prompt?.answers.length) ?? 0;
            }
          : undefined,
        onAnswer: (prompt, answer, done) => {
          started.done = done;
          started.last = `${prompt.text.slice(0, 60)}${prompt.text.length > 60 ? '…' : ''}: ${answer.error ? 'Fehler' : answer.brandRank != null ? 'genannt' : 'nicht genannt'}`;
          publish();
        },
      }).then((wave) => {
        if (into) {
          saveRun(slug, into.id, mergeWave(into.snapshot, wave));
          return into.id;
        }
        const snapshot = buildVisibilitySnapshot({ config, answers: wave.answers, recall: wave.recall, usage: wave.usage, engine: made.engine, analyzerVersion: options.analyzerVersion });
        if (snapshot.summary.answers === 0) throw new Error(snapshot.prompts[0]?.answers[0]?.error ?? 'Keine Antwort erhalten');
        const runId = snapshot.createdAt.replace(/[:.]/g, '-');
        saveRun(slug, runId, snapshot);
        return runId;
      })
    );
  };

  /** The page analysis for a run: the brand's pages next to the pages cited instead. */
  const startEvidence = (slug: string, run: StoredRun): Job => {
    const started = begin(slug, 'Seiten', 0);
    return settle(
      started,
      collectEvidence(run.snapshot, {
        check: options.checkPage,
        classify: options.makeClassify?.(run.snapshot.engine.model),
        onPage: (pageUrl, done, total) => {
          started.done = done;
          started.total = total;
          started.last = pageUrl.replace(/^https?:\/\//, '').slice(0, 70);
          publish();
        },
      }).then((evidence) => {
        saveRun(slug, run.id, { ...run.snapshot, evidence });
        return run.id;
      })
    );
  };

  /** What a person entered on the review page, folded into the run. */
  const applyReview = (run: StoredRun, body: Record<string, unknown>): VisibilitySnapshot => {
    const str = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
    const list = (value: unknown) => (Array.isArray(value) ? value.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object') : []);
    const s: VisibilitySnapshot = structuredClone(run.snapshot);
    const now = new Date().toISOString();

    const text = str(body.assessment, 6000);
    if (text) s.assessment = { text, ...(str(body.author, 80) ? { author: str(body.author, 80) } : {}), updatedAt: text === run.snapshot.assessment?.text ? run.snapshot.assessment.updatedAt : now };
    else delete s.assessment;

    const known = new Set(claimsOf(s).map((c) => c.id));
    const reviews: Record<string, ClaimReview> = {};
    for (const item of list(body.claims)) {
      const id = str(item.id, 120);
      const verdict = item.verdict === 'true' || item.verdict === 'false' ? item.verdict : 'open';
      const note = str(item.note, 400);
      if (known.has(id) && (verdict !== 'open' || note)) reviews[id] = { verdict, ...(note ? { note } : {}) };
    }
    s.claimReviews = reviews;

    for (const item of list(body.kinds)) {
      const answer = s.prompts.find((p) => p.id === item.promptId)?.answers.find((a) => a.run === item.run);
      if (!answer || answer.error || answer.brandRank == null) continue;
      if (item.kind === 'none') {
        // Not the brand after all: the answer no longer counts as a mention.
        answer.mentioned = (answer.mentioned ?? []).filter((name) => name !== s.brand.name);
        answer.brandRank = null;
        answer.brandKind = null;
        delete answer.kinds?.[s.brand.name];
        answer.claims = [];
        answer.kindReviewed = true;
      } else if (MENTION_KINDS.includes(item.kind as MentionKind)) {
        const kind = item.kind as MentionKind;
        if (kind !== answer.brandKind || item.reviewed === true) answer.kindReviewed = true;
        else delete answer.kindReviewed;
        answer.brandKind = kind;
        answer.kinds = { ...answer.kinds, [s.brand.name]: kind };
      }
    }

    const app = str(body.app, 60) || 'App';
    const listed = list(body.appChecks);
    const touched = new Set(listed.map((item) => item.promptId));
    const checks: AppCheck[] = (s.appChecks ?? []).filter((c) => !touched.has(c.promptId));
    for (const item of listed) {
      const answer = str(item.text, 40_000);
      const prompt = s.prompts.find((p) => p.id === item.promptId);
      if (!answer || !prompt) continue;
      const before = run.snapshot.appChecks?.find((c) => c.promptId === prompt.id);
      checks.push(evaluateAppCheck(s, { promptId: prompt.id, app, text: answer, checkedAt: before?.text === answer ? before.checkedAt : now }));
    }
    if (checks.length) s.appChecks = checks;
    else delete s.appChecks;
    return rebuildSnapshot(s);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
    if (host !== 'localhost' && host !== '127.0.0.1') throw new HttpError(403, 'Nur lokal erreichbar');
    const url = new URL(req.url ?? '/', 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    const html = (body: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(body);
    const json = (body: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const brandOf = (slug: string | undefined): VisibilityConfig => {
      const config = slug && SLUG_RE.test(slug) ? readBrand(dir, slug) : null;
      if (!config) throw new HttpError(404, 'Marke nicht gefunden');
      return config;
    };

    const runOf = (slug: string, id: string | null | undefined): StoredRun => {
      const run = id && RUN_RE.test(id) ? listRuns(dir, slug).find((r) => r.id === id) : undefined;
      if (!run) throw new HttpError(404, 'Lauf nicht gefunden');
      return run;
    };

    if (req.method === 'GET') {
      if (parts.length === 0) return void html(overviewPage(dir));
      if (parts[0] === 'new' && parts.length === 1) return void html(editPage(null, null));
      if (parts[0] === 'b' && parts.length === 2) return void html(brandPage(options, parts[1], brandOf(parts[1]), url.searchParams.get('run'), job));
      if (parts[0] === 'b' && parts.length === 3 && parts[2] === 'edit') return void html(editPage(parts[1], brandOf(parts[1])));
      if (parts[0] === 'b' && parts.length === 3 && parts[2] === 'review') {
        const config = brandOf(parts[1]);
        return void html(reviewPage(parts[1], config, runOf(parts[1], url.searchParams.get('run') ?? listRuns(dir, parts[1]).at(-1)?.id)));
      }
      if (parts[0] === 'b' && parts.length === 3 && parts[2] === 'report') {
        brandOf(parts[1]);
        const runs = listRuns(dir, parts[1]);
        const index = url.searchParams.get('run') ? runs.findIndex((r) => r.id === url.searchParams.get('run')) : runs.length - 1;
        if (index < 0) throw new HttpError(404, 'Lauf nicht gefunden');
        return void html(generateClientReport(runs[index].snapshot, { previous: runs[index - 1]?.snapshot }));
      }
      if (parts[0] === 'b' && parts.length === 3 && parts[2] === 'measures.csv') {
        brandOf(parts[1]);
        const run = runOf(parts[1], url.searchParams.get('run') ?? listRuns(dir, parts[1]).at(-1)?.id);
        // The BOM lets Excel read the umlauts.
        return void res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="massnahmen-${parts[1]}.csv"`, 'cache-control': 'no-store' }).end(`\uFEFF${measuresCsv(run.snapshot)}`);
      }
      if (parts[0] === 'api' && parts[1] === 'jobs' && parts.length === 3) {
        if (!job || job.id !== parts[2]) throw new HttpError(404, 'Lauf nicht gefunden');
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        job.listeners.add(res);
        req.on('close', () => job?.listeners.delete(res));
        return publish();
      }
      throw new HttpError(404, 'Nicht gefunden');
    }

    if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'suggest' && parts.length === 2) {
      const body = await readJson(req);
      const input = typeof body.input === 'string' ? body.input.trim().slice(0, 200) : '';
      if (!input) throw new HttpError(400, 'Marke oder Website fehlt');
      // A pasted Search Console export has the query in the first column; a header line and numbers are dropped.
      const queries = queriesOf(body.queries);
      if (!options.makeSuggest) throw new HttpError(400, 'Vorschläge sind nicht eingerichtet');
      if (suggesting) throw new HttpError(409, 'Es läuft bereits eine Recherche');
      suggesting = true;
      try {
        let suggestFn: Suggest;
        try {
          suggestFn = options.makeSuggest();
        } catch (err) {
          throw new HttpError(400, err instanceof Error ? err.message : String(err));
        }
        let raw: unknown;
        try {
          raw = await suggestFn(input, queries);
        } catch (err) {
          throw new HttpError(502, err instanceof Error ? err.message : String(err));
        }
        return void json(cleanSuggestion(raw));
      } finally {
        suggesting = false;
      }
    }

    // Step three of the interview: the questions, written for the audiences and topics a person settled.
    if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'questions' && parts.length === 2) {
      const body = await readJson(req);
      const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
      const strings = (value: unknown) => (Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean).slice(0, 20) : []);
      const name = text(body.name, 120);
      if (!name) throw new HttpError(400, 'Der Name der Marke fehlt');
      const audiences = cleanNamed(body.audiences, 6);
      const topics = cleanNamed(body.topics, 10);
      if (!audiences.length || !topics.length) throw new HttpError(400, 'Mindestens eine Zielgruppe und ein Thema wählen');
      const domains = strings(body.domains).flatMap((d) => {
        try {
          return [normalizeDomain(d)];
        } catch {
          return [];
        }
      });
      const aliases = strings(body.aliases);
      const country = /^[a-z]{2}$/i.test(text(body.country, 2)) ? text(body.country, 2).toUpperCase() : '';
      if (!options.makeQuestions) throw new HttpError(400, 'Das Interview ist nicht eingerichtet');
      if (suggesting) throw new HttpError(409, 'Es läuft bereits eine Anfrage');
      suggesting = true;
      try {
        let write: WriteQuestions;
        try {
          write = options.makeQuestions();
        } catch (err) {
          throw new HttpError(400, err instanceof Error ? err.message : String(err));
        }
        let raw: unknown;
        try {
          raw = await write({ name, aliases, domains, country, summary: text(body.summary, 800), audiences, topics, queries: queriesOf(body.queries) });
        } catch (err) {
          throw new HttpError(502, err instanceof Error ? err.message : String(err));
        }
        const prompts = cleanQuestions(raw, { name, aliases, domains }, audiences);
        if (!prompts.length) throw new HttpError(502, 'Claude hat keine brauchbaren Fragen geliefert, bitte erneut versuchen');
        // Only audiences that got a question are kept.
        return void json({ prompts, audiences: audiences.filter((a) => prompts.some((p) => p.audience === a.name)) });
      } finally {
        suggesting = false;
      }
    }

    if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'brands') {
      const body = await readJson(req);
      if (parts.length === 2) {
        const config = configFromForm(body, null);
        const slug = slugify(config.brand.name);
        if (!SLUG_RE.test(slug)) throw new HttpError(400, 'Der Name braucht mindestens einen Buchstaben oder eine Ziffer');
        if (existsSync(join(dir, `${slug}.json`))) throw new HttpError(409, `Die Marke ${config.brand.name} gibt es schon`);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, `${slug}.json`), JSON.stringify(config, null, 2));
        return void json({ slug }, 201);
      }
      if (parts.length === 3) {
        const config = configFromForm(body, brandOf(parts[2]));
        writeFileSync(join(dir, `${parts[2]}.json`), JSON.stringify(config, null, 2));
        return void json({ slug: parts[2] });
      }
      const count = (value: unknown, fallback: number, min: number, name: string): number => {
        const n = value === undefined ? fallback : value;
        if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > 20) throw new HttpError(400, `${name}: ganze Zahl von ${min} bis 20`);
        return n;
      };
      if (parts.length === 4 && parts[3] === 'runs') {
        const config = brandOf(parts[2]);
        const model = typeof body.model === 'string' && body.model ? body.model : undefined;
        if (model && options.models && !options.models.some((m) => m.id === model)) throw new HttpError(400, 'Unbekanntes Modell');
        const started = startJob(parts[2], { ...config, runs: count(body.runs, config.runs, 1, 'Antworten mit Websuche'), recallRuns: count(body.recallRuns, config.recallRuns, 0, 'Antworten ohne Websuche') }, model);
        return void json({ id: started.id }, 202);
      }
      if (parts.length === 4 && parts[3] === 'competitors') {
        const config = brandOf(parts[2]);
        const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
        if (!name) throw new HttpError(400, 'Name fehlt');
        if ([config.brand, ...config.competitors].some((b) => b.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, `${name} steht schon auf der Liste`);
        const next = parseVisibilityConfig(JSON.stringify({ ...config, competitors: [...config.competitors, { name }] }), 'Eingabe');
        writeFileSync(join(dir, `${parts[2]}.json`), JSON.stringify(next, null, 2));
        return void json({ slug: parts[2] });
      }
      if (parts.length === 6 && parts[3] === 'runs') {
        brandOf(parts[2]);
        const run = runOf(parts[2], parts[4]);
        if (parts[5] === 'wave') {
          const base = configOfSnapshot(run.snapshot);
          const config = { ...base, runs: count(body.runs, DEFAULT_RUNS, 1, 'Antworten mit Websuche'), recallRuns: count(body.recallRuns, base.recallRuns ? DEFAULT_RECALL_RUNS : 0, 0, 'Antworten ohne Websuche') };
          // A wave belongs to its run: same questions, same model, whatever the brand's list says today.
          return void json({ id: startJob(parts[2], config, run.snapshot.engine.model, run).id }, 202);
        }
        if (parts[5] === 'evidence') return void json({ id: startEvidence(parts[2], run).id }, 202);
        if (parts[5] === 'review') {
          if (job?.status === 'running' && job.slug === parts[2]) throw new HttpError(409, 'Es läuft gerade ein Lauf; bitte danach speichern');
          saveRun(parts[2], run.id, applyReview(run, body));
          return void json({ slug: parts[2] });
        }
      }
    }
    throw new HttpError(404, 'Nicht gefunden');
  };

  return createServer((req, res) => {
    handle(req, res).catch((err) => {
      const status = err instanceof HttpError ? err.status : err instanceof VisibilityConfigError ? 400 : 500;
      if (status === 500) console.error(err);
      if (res.headersSent) return void res.end();
      const message = status === 500 ? 'Interner Fehler' : (err as Error).message;
      const wantsJson = (req.url ?? '').startsWith('/api/');
      res.writeHead(status, { 'content-type': wantsJson ? 'application/json' : 'text/html; charset=utf-8' });
      res.end(wantsJson ? JSON.stringify({ error: message }) : frame({ title: message, sub: 'KI-Sichtbarkeit', nav: HOME, main: `<section class="card empty"><p>${escapeHtml(message)}</p><a class="btn" href="/">Zur Übersicht</a></section>` }));
    });
  });
}
