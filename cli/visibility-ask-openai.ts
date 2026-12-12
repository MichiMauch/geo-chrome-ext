// A second assistant for `geo visibility`: a GPT model through OpenAI's
// Responses API with its web search tool. Asked like Claude in
// visibility-ask.ts: the bare question, no instructions, nothing that names
// the brand. Plain fetch, so the CLI needs no further SDK.
//
// The reasoning effort is left at the model's default, which is what a
// request without settings gets.
import { VisibilityAbort, type Ask, type RawAnswer, type SourceRef } from './visibility';

export const OPENAI_DEFAULT_MODEL = 'gpt-6-luna';
export const OPENAI_MODELS = [
  { id: 'gpt-6-luna', label: 'GPT-6 Luna: günstig, zum Ausprobieren' },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol: das Modell für den Alltag' },
  { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra: das stärkste Modell' },
];
export const OPENAI_SEARCH_TOOL = 'web_search';

/** Which API answers for a model id. */
export function providerOf(model: string): 'openai' | 'anthropic' {
  return /^(gpt-|o\d|chatgpt-)/.test(model) ? 'openai' : 'anthropic';
}

export interface OpenAiAskOptions {
  model: string;
  country?: string;
  apiKey?: string;
}

interface OutputItem {
  type: string;
  action?: { type?: string; query?: unknown; queries?: unknown; sources?: unknown };
  content?: Array<{ type: string; text?: string; refusal?: string; annotations?: Array<{ type: string; url?: string; title?: string }> }>;
}
interface ResponseBody {
  model?: string;
  status?: string;
  incomplete_details?: { reason?: string } | null;
  output?: OutputItem[];
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { message?: string; type?: string; code?: string } | null;
}

/** OpenAI marks the links it hands out; without the mark, one page is one address. */
export function cleanUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.searchParams.get('utm_source') !== 'openai') return url;
    parsed.searchParams.delete('utm_source');
    return parsed.toString();
  } catch {
    return url;
  }
}

/** Collects text, search queries, retrieved pages and citations from the output items of a response. */
export function readOutput(output: OutputItem[]): Pick<RawAnswer, 'text' | 'queries' | 'results' | 'citations' | 'searches'> {
  const queries: string[] = [];
  const results = new Map<string, SourceRef>();
  const citations: SourceRef[] = [];
  let text = '';
  let searches = 0;
  for (const item of output) {
    if (item.type === 'web_search_call') {
      searches++;
      const action = item.action ?? {};
      // The guide shows `query`, its text speaks of `queries`; both are read.
      for (const query of [action.query, ...(Array.isArray(action.queries) ? action.queries : [])]) {
        if (typeof query === 'string' && query && !queries.includes(query)) queries.push(query);
      }
      for (const source of Array.isArray(action.sources) ? action.sources : []) {
        const url = (source as { url?: unknown }).url;
        if (typeof url !== 'string') continue;
        const title = (source as { title?: unknown }).title;
        const clean = cleanUrl(url);
        if (!results.has(clean)) results.set(clean, { url: clean, title: typeof title === 'string' ? title : '' });
      }
    } else if (item.type === 'message') {
      for (const part of item.content ?? []) {
        if (part.type === 'refusal') throw new Error(`Antwort abgelehnt${part.refusal ? ` (${part.refusal.slice(0, 120)})` : ''}`);
        if (part.type !== 'output_text') continue;
        text += part.text ?? '';
        for (const annotation of part.annotations ?? []) {
          if (annotation.type === 'url_citation' && annotation.url) citations.push({ url: cleanUrl(annotation.url), title: annotation.title ?? '' });
        }
      }
    }
  }
  // A cited page was retrieved, whether or not the list of sources names it.
  for (const citation of citations) if (!results.has(citation.url)) results.set(citation.url, citation);
  return { text: text.trim(), queries, results: [...results.values()], citations, searches };
}

/** Turns an error response into a message; errors that would repeat on every request abort the run. */
function fail(status: number, body: ResponseBody, model: string): never {
  const error = body.error ?? {};
  const message = error.message ?? `HTTP ${status}`;
  if (status === 401) throw new VisibilityAbort('OpenAI: Schlüssel ungültig (OPENAI_API_KEY)');
  if (error.type === 'insufficient_quota' || error.code === 'insufficient_quota' || error.code === 'credit_balance_exhausted') throw new VisibilityAbort('OpenAI: kein Guthaben auf dem Konto');
  if (status === 403) throw new VisibilityAbort(`OpenAI: kein Zugriff (${message})`);
  if (status === 404 || error.code === 'model_not_found') throw new VisibilityAbort(`OpenAI: Modell ${model} nicht gefunden`);
  if (status === 429) throw new Error('OpenAI: Ratenlimit erreicht');
  throw new Error(`OpenAI ${status}: ${message}`);
}

export function createOpenAiAsk(options: OpenAiAskOptions, fetchImpl: typeof fetch = fetch): Ask {
  return async (prompt, mode = 'search') => {
    const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
    if (!apiKey) throw new VisibilityAbort('OPENAI_API_KEY ist nicht gesetzt');
    const response = await fetchImpl('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: options.model,
        input: prompt,
        max_output_tokens: 8000,
        store: false,
        // Without the tool the model answers from what it learned.
        ...(mode === 'recall'
          ? {}
          : {
              tools: [{ type: OPENAI_SEARCH_TOOL, ...(options.country ? { user_location: { type: 'approximate', country: options.country } } : {}) }],
              // The full list of pages the search returned, not only the cited ones.
              include: ['web_search_call.action.sources'],
            }),
      }),
      signal: AbortSignal.timeout(300_000),
    });
    let body: ResponseBody;
    try {
      body = (await response.json()) as ResponseBody;
    } catch {
      throw new Error(`OpenAI ${response.status}: Antwort nicht lesbar`);
    }
    if (!response.ok || body.error) fail(response.status, body, options.model);

    const read = readOutput(body.output ?? []);
    if (!read.text) throw new Error(body.status === 'incomplete' ? `Antwort nicht abgeschlossen (${body.incomplete_details?.reason ?? 'unbekannt'})` : 'Leere Antwort');
    return { ...read, model: body.model ?? options.model, inputTokens: body.usage?.input_tokens ?? 0, outputTokens: body.usage?.output_tokens ?? 0 };
  };
}
