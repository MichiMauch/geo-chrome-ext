// The assistant behind `geo visibility`: Claude with web search, asked the
// way a person would ask it — the bare question, no system prompt, nothing
// that names the brand. Loaded only for that command, so the rest of the CLI
// runs without the SDK and without a key.
//
// The search tool is the basic web_search_20250305 on purpose. The newer
// variants filter results through code execution; their answers come back
// without per-sentence citations, and "which page was cited" is what this
// command measures.
import Anthropic from '@anthropic-ai/sdk';
import { SOURCE_KINDS, VisibilityAbort, type Ask, type BrandSuggestion, type Classify, type WriteQuestions, type Judge, type Judgement, type RawAnswer, type SourceKind, type SourceRef, type Suggest } from './visibility';

// The cheapest model while the tool itself is being built and tried out; for
// results that count, pass --model claude-opus-5-5.
export const DEFAULT_MODEL = 'claude-haiku-5-5';
/** What the run dialog offers. The app's standard model is the one people actually ask. */
export const MODELS = [
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5: günstig, zum Ausprobieren' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5: Standard in der App' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5: das stärkste Modell' },
];
export const SEARCH_TOOL = 'web_search_20250305';
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];

export interface AskOptions {
  model: string;
  effort: Effort;
  maxSearches: number;
  country?: string;
}

const MAX_RESUMES = 4;

/** Collects text, search queries, search results and citations from the content blocks of a turn. */
export function readContent(content: Anthropic.Beta.BetaContentBlock[]): Pick<RawAnswer, 'text' | 'queries' | 'results' | 'citations'> {
  const queries: string[] = [];
  const results: SourceRef[] = [];
  const citations: SourceRef[] = [];
  let text = '';
  for (const block of content) {
    if (block.type === 'text') {
      text += block.text;
      for (const citation of block.citations ?? []) {
        if (citation.type === 'web_search_result_location') citations.push({ url: citation.url, title: citation.title ?? '' });
      }
    } else if (block.type === 'server_tool_use' && block.name === 'web_search') {
      const query = (block.input as { query?: unknown }).query;
      if (typeof query === 'string') queries.push(query);
    } else if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
      // An error (max_uses_exceeded, …) arrives as an object, not a list.
      for (const result of block.content) results.push({ url: result.url, title: result.title ?? '' });
    }
  }
  return { text: text.trim(), queries, results, citations };
}

/** Turns an SDK error into a message; errors that would repeat on every request abort the run. */
function fail(err: unknown, model: string): never {
  if (err instanceof Anthropic.AuthenticationError) throw new VisibilityAbort('Anthropic: Schlüssel ungültig (ANTHROPIC_API_KEY)');
  if (err instanceof Anthropic.PermissionDeniedError) throw new VisibilityAbort(`Anthropic: kein Zugriff (${err.message})`);
  if (err instanceof Anthropic.NotFoundError) throw new VisibilityAbort(`Anthropic: Modell ${model} nicht gefunden`);
  if (err instanceof Anthropic.RateLimitError) throw new Error('Anthropic: Ratenlimit erreicht');
  if (err instanceof Anthropic.APIError) throw new Error(`Anthropic ${err.status ?? ''}: ${err.message}`.trim());
  throw err;
}

export function createAsk(options: AskOptions, client: Anthropic = new Anthropic()): Ask {
  return async (prompt, mode = 'search') => {
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: prompt }];
    const content: Anthropic.Beta.BetaContentBlock[] = [];
    let inputTokens = 0;
    let outputTokens = 0;
    let searches = 0;
    let model = options.model;

    for (let turn = 0; ; turn++) {
      let response: Anthropic.Beta.BetaMessage;
      try {
        response = await client.beta.messages.create({
          model: options.model,
          max_tokens: 8000,
          // A declined request is answered by another model; `model` in the
          // result says which one, so the report never mixes them unnoticed.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort: options.effort },
          // Without the tool the model answers from what it learned: the
          // other half of what people get in the app, where not every
          // question triggers a search.
          ...(mode === 'recall'
            ? {}
            : {
                tools: [
                  {
                    type: SEARCH_TOOL,
                    name: 'web_search' as const,
                    max_uses: options.maxSearches,
                    ...(options.country ? { user_location: { type: 'approximate' as const, country: options.country } } : {}),
                  },
                ],
              }),
          messages,
        });
      } catch (err) {
        fail(err, options.model);
      }
      content.push(...response.content);
      inputTokens += response.usage.input_tokens;
      outputTokens += response.usage.output_tokens;
      searches += response.usage.server_tool_use?.web_search_requests ?? 0;
      model = response.model;

      if (response.stop_reason === 'refusal') throw new Error(`Antwort abgelehnt${response.stop_details?.category ? ` (${response.stop_details.category})` : ''}`);
      if (response.stop_reason !== 'pause_turn') break;
      if (turn >= MAX_RESUMES) throw new Error('Antwort nicht abgeschlossen (pause_turn)');
      // A paused search turn resumes when its content is sent back unchanged.
      messages.push({ role: 'assistant', content: response.content as Anthropic.Beta.BetaContentBlockParam[] });
    }

    const read = readContent(content);
    if (!read.text) throw new Error('Leere Antwort');
    return { ...read, model, inputTokens, outputTokens, searches };
  };
}

const SUGGEST_SYSTEM = `You prepare a measurement of how visible a brand or organisation is in the answers of AI assistants. This is the first step: research the brand and propose who should be asked about and on what. A person then confirms or changes your proposals, and the questions are written afterwards from what they chose.

Given a name or a website, research it with web search: what it is, what it offers, for whom, in which country and language it mainly operates, and who else is named alongside it. Then call submit_brand once with your result. Write summary, audiences and topics in the main language of the brand's audience.

Summary: two or three plain sentences on what the brand is and does, the way its own site puts it, without praise.

Audiences are the groups of people the brand wants to reach and who would put questions to an AI assistant in its field: customers of different kinds, members, journalists, job seekers, authorities, whoever really matters for this brand. Propose three to five that differ in what they want to know, not in age or gender. Give each a name of one to three words and a description of two sentences: who they are, and what they want to find out or decide when they ask an assistant. Base them on what the site shows (the offers, the navigation, who is addressed), not on a generic list.

Topics are the things the brand is known for or wants to be found for, from the general to the specific. Propose six to eight, each with a name of one to three words and one sentence on what a question on this topic is about. When the user message lists search queries, these are what people really typed into a search engine to reach this brand's site: let them shape the topics.

Competitors are the other brands or organisations an assistant would plausibly name in answers on these topics: direct competitors, or for associations, public bodies and non-profits the comparable, neighbouring or opposing organisations that speak on the same topics. Every brand has them, so the list is never empty: give five to eight, each with its main domain. If your research so far has not shown them, search for them specifically before you call submit_brand. Give only domains you found in your research, never guessed ones; a competitor without a confirmed domain gets an empty domain list.

Aliases are other spellings under which the brand is actually written (legal form, abbreviation, former name); leave the list empty when there are none.`;

const NAMED = (what: string) => ({
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'description'],
    properties: { name: { type: 'string', description: `Short name of the ${what}.` }, description: { type: 'string' } },
  },
});

const SUGGEST_TOOL = {
  name: 'submit_brand',
  description: 'Hands over the researched brand with the proposed audiences, topics and competitors. Call it exactly once, after the research.',
  strict: true,
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['name', 'aliases', 'domains', 'country', 'summary', 'audiences', 'topics', 'competitors'],
    properties: {
      name: { type: 'string', description: 'The brand as it is usually written.' },
      aliases: { type: 'array', items: { type: 'string' } },
      domains: { type: 'array', items: { type: 'string' }, description: 'Domains of the brand without scheme or path, e.g. example.ch.' },
      country: { type: 'string', description: 'ISO 3166-1 alpha-2 code of the main market, e.g. CH.' },
      summary: { type: 'string' },
      audiences: NAMED('audience'),
      topics: NAMED('topic'),
      competitors: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'domains', 'aliases'],
          properties: {
            name: { type: 'string' },
            domains: { type: 'array', items: { type: 'string' } },
            aliases: { type: 'array', items: { type: 'string' } },
          },
        },
      },
    },
  },
};

/** Researches a brand from its name or website and proposes audiences, topics and competitors for the interview. */
export function createSuggest(options: Pick<AskOptions, 'model' | 'effort'>, client: Anthropic = new Anthropic()): Suggest {
  return async (input, queries = []) => {
    const listed = queries.length ? `\n\nSearch queries that led people to this site:\n${queries.map((q) => `- ${q}`).join('\n')}` : '';
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: `Brand or website: ${input}${listed}` }];
    for (let turn = 0; ; turn++) {
      let response: Anthropic.Beta.BetaMessage;
      try {
        response = await client.beta.messages.create({
          model: options.model,
          max_tokens: 8000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          // One request per brand, and the whole measurement rests on it:
          // worth more thought than a single answer of a run.
          output_config: { effort: options.effort === 'low' ? 'medium' : options.effort },
          system: SUGGEST_SYSTEM,
          tools: [{ type: SEARCH_TOOL, name: 'web_search', max_uses: 6 }, SUGGEST_TOOL],
          messages,
        });
      } catch (err) {
        if (err instanceof Anthropic.AuthenticationError) throw new Error('Anthropic: Schlüssel ungültig (ANTHROPIC_API_KEY)');
        if (err instanceof Anthropic.RateLimitError) throw new Error('Anthropic: Ratenlimit erreicht');
        if (err instanceof Anthropic.APIError) throw new Error(`Anthropic ${err.status ?? ''}: ${err.message}`.trim());
        throw err;
      }
      if (response.stop_reason === 'refusal') throw new Error('Anfrage abgelehnt');
      const call = response.content.find((block) => block.type === 'tool_use' && block.name === SUGGEST_TOOL.name);
      if (call && call.type === 'tool_use') {
        return { ...(call.input as Omit<BrandSuggestion, 'prompts'>), prompts: [] };
      }
      if (response.stop_reason === 'max_tokens') throw new Error('Vorschlag abgeschnitten, bitte erneut versuchen');
      if (response.stop_reason !== 'pause_turn' || turn >= MAX_RESUMES) throw new Error('Claude hat keinen Vorschlag geliefert, bitte erneut versuchen');
      messages.push({ role: 'assistant', content: response.content as Anthropic.Beta.BetaContentBlockParam[] });
    }
  };
}

const JUDGE_SYSTEM = `You read one answer an AI assistant gave to a question, for a measurement of how visible a brand is in such answers. A text search has already found names in the answer; you judge what the text search cannot. Call submit_reading once.

brands: one entry for every name in the list "Names found", spelled exactly as listed. kind says how the answer speaks of it:
- recommended: the answer names it as a fitting choice for what was asked, lists it among its suggestions, or describes it favourably.
- mentioned: it appears without being suggested: as an example, a source, in passing, or in a neutral description.
- negative: the answer advises against it, says it does not fit what was asked, or reports mainly problems.
- other: the word is there but does not mean this brand (an ordinary word, another company or product of the same name).

others: further companies, organisations or products of the same kind as the brand that the answer names as possible answers to the question and that are not in "Names found". Spell them as the answer does. Only names that could stand in the brand's place in this answer: leave out the software, platforms and technologies they work with, the sources quoted, clients, and places. Empty when there are none.

claims: when the brand is in "Names found" and is not kind other, the concrete, checkable statements the answer makes about it (what it offers, where it is, its size, age, clients, prices, people): the three or four that matter most, never more than four. Write each as one short, complete sentence that names the brand as its subject, so that it can be understood and checked without the answer, and write it in the language the answer is written in. No opinions, nothing about other brands. Empty when the answer states no facts about the brand.`;

const JUDGE_TOOL = {
  name: 'submit_reading',
  description: 'Hands over the reading of the answer. Call it exactly once.',
  strict: true,
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['brands', 'others', 'claims'],
    properties: {
      brands: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'kind'],
          properties: { name: { type: 'string' }, kind: { type: 'string', enum: ['recommended', 'mentioned', 'negative', 'other'] } },
        },
      },
      others: { type: 'array', items: { type: 'string' } },
      claims: { type: 'array', items: { type: 'string' } },
    },
  },
};

/** The second reading of an answer: meant as the brand, in which light, who else is named. */
export function createJudge(options: Pick<AskOptions, 'model'>, client: Anthropic = new Anthropic()): Judge {
  return async ({ question, answer, brand, found }) => {
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await client.beta.messages.create({
        model: options.model,
        max_tokens: 4000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        system: JUDGE_SYSTEM,
        tools: [JUDGE_TOOL],
        tool_choice: { type: 'tool', name: JUDGE_TOOL.name },
        messages: [
          {
            role: 'user',
            content: `Brand: ${brand.name}${brand.domains?.length ? ` (${brand.domains.join(', ')})` : ''}\nNames found: ${found.length ? found.join(', ') : 'none'}\n\nQuestion:\n${question}\n\nAnswer:\n${answer}`,
          },
        ],
      });
    } catch (err) {
      fail(err, options.model);
    }
    const call = response.content.find((block) => block.type === 'tool_use' && block.name === JUDGE_TOOL.name);
    if (!call || call.type !== 'tool_use') throw new Error(response.stop_reason === 'refusal' ? 'Einstufung abgelehnt' : 'Einstufung nicht geliefert');
    const input = call.input as Partial<Pick<Judgement, 'brands' | 'others' | 'claims'>>;
    return {
      brands: Array.isArray(input.brands) ? input.brands : [],
      others: Array.isArray(input.others) ? input.others.filter((x) => typeof x === 'string') : [],
      claims: Array.isArray(input.claims) ? input.claims.filter((x) => typeof x === 'string') : [],
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };
  };
}

const CLASSIFY_SYSTEM = `You sort websites that an AI assistant cited into kinds of source. For every domain choose the one kind that fits best:
- authority: government, public administration, courts, public agencies, international bodies.
- science: universities, research institutes, journals, study databases.
- media: newspapers, broadcasters, news sites, trade press, magazines.
- encyclopedia: encyclopedias and reference works.
- association: trade associations, professional bodies, NGOs, foundations, interest groups.
- company: a company presenting itself or its products, including agencies, shops and manufacturers.
- directory: listings, comparison sites, rating portals, marketplaces, job boards.
- community: forums, social networks, video platforms, Q&A sites, personal blogs.
- other: nothing above fits, or you cannot tell.
Judge from the domain and the page title given. Do not guess from a name alone when it tells nothing: use other. Call submit_sources once with every domain you were given.`;

const CLASSIFY_TOOL = {
  name: 'submit_sources',
  description: 'Hands over the kind of every domain.',
  strict: true,
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['sources'],
    properties: {
      sources: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['domain', 'kind'],
          properties: { domain: { type: 'string' }, kind: { type: 'string', enum: [...SOURCE_KINDS] } },
        },
      },
    },
  },
};

/** Sorts cited domains into kinds of source, all in one request. */
export function createClassify(options: Pick<AskOptions, 'model'>, client: Anthropic = new Anthropic()): Classify {
  return async (domains) => {
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await client.beta.messages.create({
        model: options.model,
        max_tokens: 8000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        system: CLASSIFY_SYSTEM,
        tools: [CLASSIFY_TOOL],
        tool_choice: { type: 'tool', name: CLASSIFY_TOOL.name },
        messages: [{ role: 'user', content: domains.map((d) => `${d.domain}${d.title ? ` | ${d.title.replace(/\s+/g, ' ').slice(0, 120)}` : ''}`).join('\n') }],
      });
    } catch (err) {
      fail(err, options.model);
    }
    const call = response.content.find((block) => block.type === 'tool_use' && block.name === CLASSIFY_TOOL.name);
    if (!call || call.type !== 'tool_use') throw new Error('Einordnung der Quellen nicht geliefert');
    const sources = (call.input as { sources?: { domain?: unknown; kind?: unknown }[] }).sources ?? [];
    return Object.fromEntries(sources.filter((x) => typeof x.domain === 'string' && typeof x.kind === 'string').map((x) => [x.domain, x.kind])) as Record<string, SourceKind>;
  };
}

const QUESTIONS_SYSTEM = `You write the questions for a measurement of how visible a brand or organisation is in the answers of AI assistants. The brand has been researched and a person has settled the audiences and topics; you get all of that in the user message.

Write the questions the way a person from the given audience would put them to an AI assistant when they do not know this brand yet, so that the brand is one plausible answer among several. Rules:
- For every audience pick the two or three topics that matter most to it and write two questions per topic that ask for the same thing in clearly different words, the way two different people would put it. The wording of a question moves the answer, and two wordings show whether a result holds. That makes four to six questions per audience.
- Every topic given should be used by at least one audience. A topic may serve several audiences; then the questions differ, because the audiences want to know different things about it.
- Let the description of the audience shape the question: what this person wants to find out or decide, in their own words and with their own level of knowledge.
- Never name the brand, its products or its domain in a question, and do not describe it so narrowly that only it fits.
- Write in the language of the audience descriptions, in natural everyday wording, and mention the country or region where a real person would.
- Use the audience and topic names exactly as given.
- When search queries are listed, these are what people really typed into a search engine to reach this brand's site. Where one fits a topic and audience, turn it into the question a person would ask an assistant and set basis to "query". Drop queries that name the brand. Every other question gets basis "research".
Call submit_questions once with all questions.`;

const QUESTIONS_TOOL = {
  name: 'submit_questions',
  description: 'Hands over the questions.',
  strict: true,
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['questions'],
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'topic', 'audience', 'basis'],
          properties: {
            text: { type: 'string', description: 'The question.' },
            topic: { type: 'string', description: 'One of the given topic names.' },
            audience: { type: 'string', description: 'One of the given audience names.' },
            basis: { type: 'string', enum: ['query', 'research'] },
          },
        },
      },
    },
  },
};

/** Writes the questions from what the interview settled: per audience, on the chosen topics. */
export function createQuestions(options: Pick<AskOptions, 'model' | 'effort'>, client: Anthropic = new Anthropic()): WriteQuestions {
  return async (brief) => {
    const named = (items: { name: string; description: string }[]) => items.map((x) => `- ${x.name}${x.description ? `: ${x.description}` : ''}`).join('\n');
    const content = [
      `Brand: ${brief.name}${brief.domains.length ? ` (${brief.domains.join(', ')})` : ''}${brief.aliases.length ? `, also written ${brief.aliases.join(', ')}` : ''}`,
      brief.country ? `Main market: ${brief.country}` : '',
      brief.summary ? `What it is: ${brief.summary}` : '',
      `Audiences:\n${named(brief.audiences)}`,
      `Topics:\n${named(brief.topics)}`,
      brief.queries.length ? `Search queries that led people to this site:\n${brief.queries.map((q) => `- ${q}`).join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await client.beta.messages.create({
        model: options.model,
        max_tokens: 8000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        // The whole measurement rests on these questions: worth more thought than one answer of a run.
        output_config: { effort: options.effort === 'low' ? 'medium' : options.effort },
        system: QUESTIONS_SYSTEM,
        tools: [QUESTIONS_TOOL],
        tool_choice: { type: 'tool', name: QUESTIONS_TOOL.name },
        messages: [{ role: 'user', content }],
      });
    } catch (err) {
      fail(err, options.model);
    }
    const call = response.content.find((block) => block.type === 'tool_use' && block.name === QUESTIONS_TOOL.name);
    if (!call || call.type !== 'tool_use') throw new Error(response.stop_reason === 'max_tokens' ? 'Fragen abgeschnitten, bitte erneut versuchen' : 'Claude hat keine Fragen geliefert, bitte erneut versuchen');
    const questions = (call.input as { questions?: { text: string; topic: string; audience: string; basis: string }[] }).questions ?? [];
    return questions.map((q) => ({ text: q.text, topic: q.topic, audience: q.audience, source: q.basis === 'query' ? 'Suchanfragen' : 'Recherche' }));
  };
}

const ASSESS_SYSTEM = `You draft the assessment in a report that a web agency writes for its customer. The report says how visible the customer's brand is in the answers of AI assistants. A person at the agency reads your draft, corrects it and puts their name under it.

Write in German with Swiss spelling (ss, never ß). Two or three short paragraphs of plain text: no headings, no lists, no markdown, no dashes as punctuation. At most 160 words. Address the customer as "Sie".

Say what the figures mean for this customer, where the brand drops out on the way into an answer, and what to do first. Use only the facts given. Invent no numbers, names, causes or promises. If the facts speak of few answers or of a single day, say that the result is a first reading. No advertising language, no superlatives.`;

/** Writes a proposal for the assessment from the facts of a run. */
export type Assess = (facts: string) => Promise<{ text: string; model: string }>;

export function createAssess(options: Pick<AskOptions, 'model'>, client: Anthropic = new Anthropic()): Assess {
  return async (facts) => {
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await client.beta.messages.create({
        model: options.model,
        max_tokens: 2000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium' },
        system: ASSESS_SYSTEM,
        messages: [{ role: 'user', content: facts }],
      });
    } catch (err) {
      fail(err, options.model);
    }
    const text = response.content
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('')
      .trim();
    if (!text) throw new Error('Claude hat keine Einschätzung geliefert, bitte erneut versuchen');
    return { text: text.replace(/ß/g, 'ss'), model: response.model };
  };
}
