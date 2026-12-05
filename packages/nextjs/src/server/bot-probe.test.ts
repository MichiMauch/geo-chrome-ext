import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { PROBE_BOTS } from '../core';
import { createBotProbeHandler } from './bot-probe';

const fetchMock = vi.fn();
const BOTS = Object.keys(PROBE_BOTS);

function handler(authorized = true) {
  return createBotProbeHandler({
    origin: () => 'https://www.example.ch',
    isAuthorized: async () => authorized,
  });
}

const call = (GET: ReturnType<typeof handler>, query: string) =>
  GET(new Request(`https://www.example.ch/api/geo/bot-probe?${query}`));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it('checks every crawler and reports the blocked ones in crawler order', async () => {
  fetchMock.mockImplementation(async (_url, init) =>
    String(init.headers['user-agent']).includes('GPTBot')
      ? new Response('', { status: 403 })
      : new Response('ok')
  );
  const res = await call(handler(), 'path=/de/artikel');
  expect(await res.json()).toEqual({
    checked: BOTS,
    blocked: [{ bot: 'GPTBot', status: 403 }],
  });
  expect(fetchMock).toHaveBeenCalledTimes(BOTS.length);
  const url = new URL(fetchMock.mock.calls[0][0]);
  expect(url.origin + url.pathname).toBe('https://www.example.ch/de/artikel');
  expect(url.searchParams.get('_geo')).toBeTruthy();
});

it('leaves out crawlers whose request failed', async () => {
  fetchMock.mockImplementation(async (_url, init) => {
    if (String(init.headers['user-agent']).includes('ClaudeBot')) {
      throw new Error('timeout');
    }
    return new Response('ok');
  });
  const res = await call(handler(), 'path=/de');
  expect((await res.json()).checked).toEqual(
    BOTS.filter((b) => b !== 'ClaudeBot')
  );
});

it('runs the crawler requests in parallel', async () => {
  let open = 0;
  let maxOpen = 0;
  fetchMock.mockImplementation(async () => {
    maxOpen = Math.max(maxOpen, ++open);
    await new Promise((r) => setTimeout(r, 10));
    open--;
    return new Response('ok');
  });
  await call(handler(), 'path=/de');
  expect(maxOpen).toBe(BOTS.length);
});

it('reuses a probe per path, shares a running one, and re-checks on fresh=1', async () => {
  fetchMock.mockImplementation(async () => new Response('ok'));
  const GET = handler();
  await Promise.all([call(GET, 'path=/de'), call(GET, 'path=/de')]);
  expect(fetchMock).toHaveBeenCalledTimes(BOTS.length);
  await call(GET, 'path=/de');
  expect(fetchMock).toHaveBeenCalledTimes(BOTS.length);
  await call(GET, 'path=/de&fresh=1');
  expect(fetchMock).toHaveBeenCalledTimes(BOTS.length * 2);
  await call(GET, 'path=/fr');
  expect(fetchMock).toHaveBeenCalledTimes(BOTS.length * 3);
});

it('does not keep a probe that reached no crawler', async () => {
  fetchMock.mockRejectedValue(new Error('down'));
  const GET = handler();
  expect(await (await call(GET, 'path=/de')).json()).toBeNull();
  await call(GET, 'path=/de');
  expect(fetchMock).toHaveBeenCalledTimes(BOTS.length * 2);
});

it('rejects anonymous users and foreign or invalid paths', async () => {
  expect((await call(handler(false), 'path=/de')).status).toBe(401);
  for (const path of ['//evil.com/x', 'https://evil.com', '', 'de']) {
    const res = await call(handler(), `path=${encodeURIComponent(path)}`);
    expect(res.status).toBe(400);
  }
  expect(fetchMock).not.toHaveBeenCalled();
});

it('passes the request to isAuthorized and refuses without a session', async () => {
  const isAuthorized = vi.fn(async (request: Request) => request.headers.get('cookie') === 'admin_session=ok');
  const GET = createBotProbeHandler({ origin: () => 'https://www.example.ch', isAuthorized });
  fetchMock.mockResolvedValue(new Response('ok'));

  const anonymous = await GET(new Request('https://www.example.ch/api/geo/bot-probe?path=/a'));
  expect(anonymous.status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();

  const signedIn = await GET(
    new Request('https://www.example.ch/api/geo/bot-probe?path=/a', { headers: { cookie: 'admin_session=ok' } })
  );
  expect(signedIn.status).toBe(200);
  expect(isAuthorized.mock.calls[1][0]).toBeInstanceOf(Request);
});
