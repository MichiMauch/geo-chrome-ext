/// <reference types="node" />
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { sitePattern, siteHost } from '../site-access';

describe('sitePattern', () => {
  it('covers http and https of exactly this host', () => {
    expect(sitePattern('https://www.example.com/path?q=1#x')).toBe('*://www.example.com/*');
    expect(sitePattern('http://example.com:8080/')).toBe('*://example.com/*');
  });

  it('refuses pages the extension cannot analyze', () => {
    expect(sitePattern('chrome://extensions')).toBeNull();
    expect(sitePattern('file:///Users/me/page.html')).toBeNull();
    expect(sitePattern('about:blank')).toBeNull();
    expect(sitePattern('not a url')).toBeNull();
    expect(sitePattern(undefined)).toBeNull();
  });

  it('stays inside the optional host permissions of the manifest', () => {
    const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
    expect(manifest.optional_host_permissions).toEqual(['*://*/*']);
    // No permanent host access: the install dialog shows no warning
    expect(manifest.host_permissions).toBeUndefined();
  });
});

describe('siteHost', () => {
  it('returns the host name only', () => {
    expect(siteHost('https://www.example.com/a/b')).toBe('www.example.com');
    expect(siteHost('garbage')).toBe('');
  });
});
