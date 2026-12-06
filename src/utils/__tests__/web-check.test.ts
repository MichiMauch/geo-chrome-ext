import { describe, expect, it } from 'vitest';
import { webCheckUrl } from '../web-check';

const target = (url: string | null) => (url ? new URL(url).searchParams.get('url') : null);

describe('webCheckUrl', () => {
  it('links a public page to /check', () => {
    const url = webCheckUrl('https://www.example.com/blog/post');
    expect(url).toMatch(/^https:\/\/geo\.mauch\.rocks\/check\?/);
    expect(target(url)).toBe('https://www.example.com/blog/post');
    expect(new URL(url!).searchParams.get('utm_source')).toBe('extension');
  });

  it('drops query and fragment, which may carry tokens', () => {
    expect(target(webCheckUrl('https://example.com/a?session=secret&x=1#part'))).toBe('https://example.com/a');
  });

  it('offers nothing for pages the server cannot reach', () => {
    for (const url of [
      'http://localhost:3000/',
      'http://app.localhost/',
      'https://site.test/',
      'http://printer.local/',
      'http://192.168.1.20/',
      'http://10.0.0.5/page',
      'http://127.0.0.1/',
      'http://[::1]/',
      'https://example.com:8443/',
      'https://user:pw@example.com/',
      'http://intranet/',
      'chrome://extensions/',
      'file:///Users/me/page.html',
      '',
      null,
      'not a url',
    ]) {
      expect(webCheckUrl(url), String(url)).toBeNull();
    }
  });
});
