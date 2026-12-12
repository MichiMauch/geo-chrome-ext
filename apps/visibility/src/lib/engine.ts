// The assistants behind a run: the one that answers, the one that reads each
// answer a second time, and the ones that help set up a brand. The one that
// answers is Claude or, with OPENAI_API_KEY, a GPT model; everything else is
// Claude and needs ANTHROPIC_API_KEY, so that one reader judges all answers.
//
// VISIBILITY_ENGINE=fake swaps in a stand-in that answers at once and for
// free, to try the interface without spending money. Its runs are marked
// (provider "test") and it only works without a login, on this machine.
import 'server-only';
import pkg from '../../../../package.json';
import { loginConfigured } from '@/auth';
import { createAsk, createAssess, createJudge, createQuestions, createSuggest, DEFAULT_MODEL, MODELS, SEARCH_TOOL, type Assess } from '@core/visibility-ask';
import { createOpenAiAsk, OPENAI_MODELS, OPENAI_SEARCH_TOOL, providerOf } from '@core/visibility-ask-openai';
import type { Ask, Judge, Suggest, VisibilityConfig, VisibilitySnapshot, WriteQuestions } from '@core/visibility';

export const ANALYZER_VERSION: string = pkg.version;
export const fake = process.env.VISIBILITY_ENGINE === 'fake' && !loginConfigured;
export const models = fake ? [{ id: 'fake', label: 'Attrappe: antwortet sofort, kostet nichts' }] : [...MODELS, ...(process.env.OPENAI_API_KEY ? OPENAI_MODELS : [])];
export const defaultModel = fake ? 'fake' : (process.env.VISIBILITY_MODEL ?? DEFAULT_MODEL);
/** The Claude model that reads every answer a second time and helps set up a brand. */
const helperModel = providerOf(defaultModel) === 'anthropic' ? defaultModel : DEFAULT_MODEL;

export class EngineError extends Error {}

function needKey() {
  if (!process.env.ANTHROPIC_API_KEY) throw new EngineError('ANTHROPIC_API_KEY ist auf dem Server nicht gesetzt.');
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeAsk(config: VisibilityConfig): Ask {
  const rivals = config.competitors.map((c) => c.name);
  const domain = config.brand.domains?.[0];
  return async (prompt, mode) => {
    await wait(250 + Math.random() * 400);
    const named = Math.random() < 0.45;
    const names = [...(named ? [config.brand.name] : []), ...rivals.filter(() => Math.random() < 0.5)];
    const own = domain && mode !== 'recall' && Math.random() < 0.5 ? [{ url: `https://${domain}/`, title: config.brand.name }] : [];
    const other = mode === 'recall' ? [] : [{ url: 'https://de.wikipedia.org/wiki/Beispiel', title: 'Beispiel' }];
    return {
      text: `**Attrappe.** Zu «${prompt}» ${names.length ? `fallen diese Namen: ${names.join(', ')}.` : 'fällt kein beobachteter Name.'}${named ? ` ${config.brand.name} wurde 2001 gegründet.` : ''}`,
      queries: mode === 'recall' ? [] : [prompt.toLowerCase().slice(0, 60)],
      results: [...own, ...other],
      citations: [...(named ? own : []), ...other],
      model: 'fake',
      inputTokens: 0,
      outputTokens: 0,
      searches: mode === 'recall' ? 0 : 1,
    };
  };
}

const fakeJudge: Judge = async ({ found, brand, answer }) => ({
  brands: found.map((name) => ({ name, kind: Math.random() < 0.5 ? 'recommended' : 'mentioned' })),
  others: Math.random() < 0.3 ? ['Beispiel AG'] : [],
  claims: found.includes(brand.name) && answer.includes('gegründet') ? [`${brand.name} wurde 2001 gegründet.`] : [],
  inputTokens: 0,
  outputTokens: 0,
});

/** The assistant and the judge for a run with `model`. */
export function engineFor(config: VisibilityConfig, model = defaultModel): { ask: Ask; judge: Judge; engine: VisibilitySnapshot['engine'] } {
  if (!models.some((m) => m.id === model)) throw new EngineError('Unbekanntes Modell');
  const engine = { provider: fake ? 'test' : 'anthropic', model, tool: SEARCH_TOOL, effort: 'low', country: config.country };
  if (fake) return { ask: fakeAsk(config), judge: fakeJudge, engine };
  needKey();
  if (providerOf(model) === 'openai') {
    if (!process.env.OPENAI_API_KEY) throw new EngineError('OPENAI_API_KEY ist auf dem Server nicht gesetzt.');
    return { ask: createOpenAiAsk({ model, country: config.country }), judge: createJudge({ model: helperModel }), engine: { provider: 'openai', model, tool: OPENAI_SEARCH_TOOL, effort: 'default', country: config.country } };
  }
  return { ask: createAsk({ model, effort: 'low', maxSearches: 3, country: config.country }), judge: createJudge({ model }), engine };
}

export function researcher(): Suggest {
  if (fake) {
    return async (input) => {
      await wait(600);
      const name = input.replace(/^https?:\/\//, '').replace(/\..*$/, '');
      return {
        name: name.charAt(0).toUpperCase() + name.slice(1),
        aliases: [],
        domains: input.includes('.') ? [input] : [],
        country: 'CH',
        summary: `Attrappe: ${input} ist ein Unternehmen aus der Schweiz.`,
        audiences: [
          { name: 'Kundinnen und Kunden', description: 'Leute, die einen Anbieter suchen und vergleichen.' },
          { name: 'Medien', description: 'Journalistinnen, die belegbare Zahlen brauchen.' },
        ],
        topics: [
          { name: 'Angebot', description: 'Was das Unternehmen anbietet.' },
          { name: 'Preise', description: 'Was es kostet.' },
        ],
        prompts: [],
        competitors: [{ name: 'Beispiel AG', domains: ['example.com'], aliases: [] }],
      };
    };
  }
  needKey();
  return createSuggest({ model: helperModel, effort: 'low' });
}

export function questionWriter(): WriteQuestions {
  if (fake) {
    return async (brief) => {
      await wait(600);
      return brief.audiences.flatMap((a) => brief.topics.map((t) => ({ text: `Welche Anbieter empfehlen sich für ${t.name} (${a.name})?`, topic: t.name, source: 'Recherche', audience: a.name })));
    };
  }
  needKey();
  return createQuestions({ model: helperModel, effort: 'low' });
}

/** Drafts the assessment of a run for a person to adopt or rewrite. */
export function assessor(): Assess {
  if (fake) {
    return async () => {
      await wait(600);
      return {
        text: 'Attrappe: Die Marke wird in einem Teil der Antworten genannt, ihre eigenen Seiten dienen aber selten als Quelle.\n\nAls Erstes empfehlen wir, die wichtigsten Seiten so zu überarbeiten, dass sie die gestellten Fragen direkt beantworten. Das Ergebnis ist eine erste Messung.',
        model: 'fake',
      };
    };
  }
  needKey();
  return createAssess({ model: helperModel });
}
