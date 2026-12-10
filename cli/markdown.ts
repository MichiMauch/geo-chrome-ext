// Answers of an assistant come as Markdown. This renders the small part of
// it that answers use (headings, lists, tables, bold, italic, code, links)
// and nothing else: the text is escaped first, so no HTML of the answer
// survives, and links are kept only for http(s).
import { escapeHtml } from './html-base';

function inline(escaped: string): string {
  return escaped
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" rel="noopener nofollow">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\s][^_]*)_(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/** Markdown of an answer as HTML, wrapped in <div class="md">. */
export function renderMarkdown(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let para: string[] = [];
  let list: { tag: 'ul' | 'ol'; items: string[] } | null = null;
  const flush = () => {
    if (para.length) out.push(`<p>${para.map((l) => inline(escapeHtml(l))).join('<br>')}</p>`);
    if (list) out.push(`<${list.tag}>${list.items.map((item) => `<li>${item}</li>`).join('')}</${list.tag}>`);
    para = [];
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (!line.trim()) flush();
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      out.push('<hr>');
    } else if (heading) {
      flush();
      out.push(`<h4>${inline(escapeHtml(heading[2].replace(/\s+#+\s*$/, '')))}</h4>`);
    } else if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) {
      flush();
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && /^\s*\|.*\|\s*$/.test(lines[j])) rows.push(cells(lines[j++]));
      out.push(`<table><tr>${cells(line).map((c) => `<th>${inline(escapeHtml(c))}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(escapeHtml(c))}</td>`).join('')}</tr>`).join('')}</table>`);
      i = j - 1;
    } else if (bullet || numbered) {
      const tag = bullet ? 'ul' : 'ol';
      if (para.length || (list && list.tag !== tag)) flush();
      list ??= { tag, items: [] };
      list.items.push(inline(escapeHtml((bullet ?? numbered)![1])));
    } else if (list && /^\s{2,}\S/.test(line)) {
      // An indented line continues the list item above it.
      list.items[list.items.length - 1] += ` ${inline(escapeHtml(line.trim()))}`;
    } else {
      if (list) flush();
      para.push(line.trim());
    }
  }
  flush();
  return `<div class="md">${out.join('')}</div>`;
}

/** The answer as plain text, for an excerpt: Markdown marks removed. */
export function stripMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '· ');
}

export const MARKDOWN_CSS = `
.md > * + * { margin-top: 8px; }
.md h4 { font-size: 1em; font-weight: 600; margin-top: 14px; }
/* div.md: stronger than a page's own list rule, which may break source URLs anywhere. */
div.md ul, div.md ol { padding-left: 20px; margin: 8px 0 0; word-break: normal; overflow-wrap: break-word; font-size: inherit; }
.md li + li { margin-top: 4px; }
.md code { font-size: 0.92em; background: rgba(15,23,42,0.06); padding: 1px 4px; }
.md table { width: auto; font-size: 0.95em; margin-top: 8px; }
.md th, .md td { padding: 5px 9px; text-align: left; vertical-align: top; }
.md hr { border: 0; border-top: 1px solid rgba(15,23,42,0.12); }
`;
