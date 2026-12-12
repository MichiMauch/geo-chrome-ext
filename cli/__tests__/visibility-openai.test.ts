import { describe, expect, it } from 'vitest';
import { VisibilityAbort } from '../visibility';
import { cleanUrl, createOpenAiAsk, providerOf, readOutput } from '../visibility-ask-openai';

const output = [
  { type: 'reasoning' },
  {
    type: 'web_search_call',
    status: 'completed',
    action: { type: 'search', query: 'drupal agentur schweiz', queries: ['drupal agentur schweiz', 'drupal agency switzerland'], sources: [{ type: 'url', url: 'https://acme.ch/drupal?utm_source=openai' }, { type: 'url', url: 'https://globex.ch/' }] },
  },
  { type: 'web_search_call', status: 'completed', action: { type: 'open_page', url: 'https://acme.ch/drupal' } },
  {
    type: 'message',
    content: [
      {
        type: 'output_text',
        text: ' Acme baut Websites mit Drupal. ',
        annotations: [
          { type: 'url_citation', start_index: 1, end_index: 5, url: 'https://acme.ch/drupal?utm_source=openai', title: 'Acme' },
          { type: 'url_citation', start_index: 6, end_index: 9, url: 'https://example.org/liste?page=2&utm_source=openai', title: 'Liste' },
        ],
      },
    ],
  },
];

const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('OpenAI as the assistant', () => {
  it('tells the providers apart by the model id', () => {
    expect(providerOf('gpt-6.2-sol')).toBe('openai');
    expect(providerOf('claude-sonnet-5-5')).toBe('anthropic');
  });

  it('removes only the mark OpenAI adds to a link', () => {
    expect(cleanUrl('https://acme.ch/a?utm_source=openai')).toBe('https://acme.ch/a');
    expect(cleanUrl('https://acme.ch/a?page=2&utm_source=openai')).toBe('https://acme.ch/a?page=2');
    expect(cleanUrl('https://acme.ch/a?utm_source=newsletter')).toBe('https://acme.ch/a?utm_source=newsletter');
  });

  it('reads text, queries, retrieved pages and citations', () => {
    const read = readOutput(output);
    expect(read.text).toBe('Acme baut Websites mit Drupal.');
    expect(read.queries).toEqual(['drupal agentur schweiz', 'drupal agency switzerland']);
    expect(read.citations.map((c) => c.url)).toEqual(['https://acme.ch/drupal', 'https://example.org/liste?page=2']);
    // Retrieved: the sources of the search, plus a cited page the list left out.
    expect(read.results.map((r) => r.url)).toEqual(['https://acme.ch/drupal', 'https://globex.ch/', 'https://example.org/liste?page=2']);
    expect(read.searches).toBe(2);
  });

  it('asks with the search tool and the country, and without the tool for recall', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (_url: unknown, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ model: 'gpt-6-luna-2026', output, usage: { input_tokens: 10, output_tokens: 20 } }));
    }) as unknown as typeof fetch;
    const ask = createOpenAiAsk({ model: 'gpt-6-luna', country: 'CH', apiKey: 'k' }, fetchImpl);
    const answer = await ask('Wer baut Websites mit Drupal?');
    expect(answer).toMatchObject({ model: 'gpt-6-luna-2026', inputTokens: 10, outputTokens: 20, searches: 2 });
    expect(bodies[0]).toMatchObject({ model: 'gpt-6-luna', input: 'Wer baut Websites mit Drupal?', tools: [{ type: 'web_search', user_location: { type: 'approximate', country: 'CH' } }], include: ['web_search_call.action.sources'] });
    await ask('Wer baut Websites mit Drupal?', 'recall');
    expect(bodies[1].tools).toBeUndefined();
    expect(bodies[1].include).toBeUndefined();
  });

  it('aborts the run on a wrong key or an empty account, but not on a rate limit', async () => {
    const ask = (status: number, body: unknown) => createOpenAiAsk({ model: 'gpt-6-luna', apiKey: 'k' }, reply(status, body))('Frage');
    await expect(ask(401, { error: { message: 'bad key' } })).rejects.toBeInstanceOf(VisibilityAbort);
    await expect(ask(429, { error: { type: 'insufficient_quota', code: 'credit_balance_exhausted' } })).rejects.toThrow('kein Guthaben');
    await expect(ask(404, { error: { code: 'model_not_found' } })).rejects.toBeInstanceOf(VisibilityAbort);
    const limit = ask(429, { error: { type: 'rate_limit_exceeded', message: 'slow down' } });
    await expect(limit).rejects.toThrow('Ratenlimit');
    await expect(limit).rejects.not.toBeInstanceOf(VisibilityAbort);
    await expect(ask(200, { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] })).rejects.toThrow('nicht abgeschlossen');
  });
});
