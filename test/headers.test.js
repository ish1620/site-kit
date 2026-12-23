// headers.js: the shared rules written ahead of the site's own in dist/_headers, and the site rules
// that stop the build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { securityHeaders } from '../src/headers.js';

async function runHook(siteRules) {
  const dir = mkdtempSync(join(tmpdir(), 'site-kit-headers-'));
  try {
    if (siteRules !== undefined) writeFileSync(join(dir, '_headers'), siteRules);
    await securityHeaders().hooks['astro:build:done']({ dir: pathToFileURL(`${dir}/`) });
    return readFileSync(join(dir, '_headers'), 'utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const CHARSET = 'Content-Type: text/html; charset=utf-8';

test('the block: the security headers on every address, and the charset on every page and nowhere else', async () => {
  const block = await runHook();
  assert.ok(block.startsWith("# Written by site-kit's securityHeaders()"));
  assert.ok(block.endsWith(`\n/*/\n  ${CHARSET}\n`));
  const rules = [];
  for (const line of block.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (line.startsWith(' ')) rules.at(-1).push(line.trim());
    else rules.push([line]);
  }
  assert.deepEqual(rules, [
    [
      '/*',
      "Content-Security-Policy: default-src 'none'; script-src 'self' https://static.cloudflareinsights.com/beacon.min.js/; connect-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests",
      'X-Content-Type-Options: nosniff',
      'X-Frame-Options: DENY',
      'Referrer-Policy: strict-origin-when-cross-origin',
      'Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      'Cross-Origin-Opener-Policy: same-origin',
      'Cross-Origin-Resource-Policy: same-origin',
      'Strict-Transport-Security: max-age=31536000; includeSubDomains',
    ],
    ['/', CHARSET],
    ['/*/', CHARSET],
  ]);
});

test('site rules that set nothing the block sets there follow it, unchanged and in order', async () => {
  const block = await runHook();
  for (const siteRules of [
    '# Caching\n/_astro/*\n  Cache-Control: public, max-age=31536000, immutable\n/images/*\n  Cache-Control: public, max-age=86400\n',
    '/_astro/*\r\n  Cache-Control: public, max-age=31536000, immutable\r\n',
    [
      '/rss.xml', '  Content-Type: application/rss+xml; charset=utf-8', '/feeds/*.xml', '  Content-Type: application/atom+xml',
      '/notes/:name', '  Content-Type: text/plain; charset=utf-8', '/atom.xml', '#https://example.com/blog/', '  Content-Type: application/atom+xml',
      '/', '  Cache-Control: no-cache', '/*/', '  Content-Type-Hint: keep', '/plain/', '  ! Content-Type', '',
    ].join('\n'),
    '/photos/:post/og.jpg\n  ! Cross-Origin-Resource-Policy\n',
    '/api/*\n  X-Frame-Options-Extra: keep\n  Content-Security-Policy-Report-Only: default-src *\n',
    '# X-Frame-Options: DENY\n/assets/*\n  # Content-Security-Policy: none\n  Cache-Control: public, max-age=3600\n',
    '/blog/\n  Cache-Control: no-cache\n  /rss.xml\n  Content-Type: application/rss+xml\n',
  ]) {
    assert.equal(await runHook(siteRules), `${block}\n${siteRules}`, JSON.stringify(siteRules));
  }
});

test('a site rule setting a header the block sets there stops the build, naming the header as written and the address', async () => {
  for (const [siteRules, name, address] of [
    ['/special/*\n  X-Frame-Options: SAMEORIGIN\n', 'X-Frame-Options', '/special/*'],
    ['/special/*\nX-Frame-Options: SAMEORIGIN\n', 'X-Frame-Options', '/special/*'],
    ['/blog/\n  content-security-policy: default-src *\n', 'content-security-policy', '/blog/'],
    ['/crlf/*\r\n  Referrer-Policy: no-referrer\r\n', 'Referrer-Policy', '/crlf/*'],
    ...['/', '/blog/', 'https://example.com/', '/*', '/en*', 'https://example.com/*'].map((address) => [`${address}\n  Content-Type: text/html\n`, 'Content-Type', address]),
    ['/blog/\r\n  CONTENT-TYPE: text/html\r\n', 'CONTENT-TYPE', '/blog/'],
    ['/blog/\n  Content-Type : text/html\n', 'Content-Type', '/blog/'],
    ['/rss.xml\n  Cache-Control: no-cache\n  /blog/\n  Content-Type: text/html\n', 'Content-Type', '/blog/'],
    ['\uFEFF/blog/\n  Content-Type: text/html\n', 'Content-Type', '/blog/'],
  ]) {
    await assert.rejects(runHook(siteRules), (error) => error.message.includes(`"${name}" on "${address}"`), JSON.stringify(siteRules));
  }
});
