// Tests for src/headers.js. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { securityHeaders } from '../src/headers.js';

async function runHook(initialHeaders) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'site-kit-headers-'));
  try {
    if (initialHeaders !== null) {
      await writeFile(path.join(dir, '_headers'), initialHeaders, 'utf8');
    }
    const integration = securityHeaders();
    await integration.hooks['astro:build:done']({ dir: pathToFileURL(`${dir}/`) });
    return await readFile(path.join(dir, '_headers'), 'utf8');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('writes the block alone when the site has no _headers', async () => {
  const out = await runHook(null);
  assert.match(out, /^# Written by site-kit's securityHeaders\(\)/);
  assert.match(out, /\n\/\*\n/);
  assert.match(out, /Content-Security-Policy: default-src 'none'/);
  assert.match(out, /Strict-Transport-Security: max-age=31536000; includeSubDomains\n/);
  assert.match(out, /\n\/\*\/\n  Content-Type: text\/html; charset=utf-8\n$/);
});

// The rules of a _headers text: each address with the header lines under it, comments left out.
function rulesOf(text) {
  const rules = new Map();
  let address;
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (/^\s/.test(line)) rules.get(address).push(line.trim());
    else rules.set((address = line), []);
  }
  return rules;
}

test('names the charset on the two page rules, / and /*/, and on no other rule', async () => {
  const rules = rulesOf(await runHook(null));
  const charset = 'Content-Type: text/html; charset=utf-8';
  assert.deepEqual([...rules.keys()], ['/*', '/', '/*/']);
  assert.deepEqual(rules.get('/'), [charset]);
  assert.deepEqual(rules.get('/*/'), [charset]);
  assert.deepEqual(rules.get('/*').filter((line) => /^content-type:/i.test(line)), []);
});

test('sends a same-site referrer whole, which Random and the language memory read', async () => {
  const out = await runHook(null);
  const policies = out.split('\n').filter((line) => line.trim().startsWith('Referrer-Policy:'));
  assert.deepEqual(policies, ['  Referrer-Policy: strict-origin-when-cross-origin']);
});

test('puts the block first and keeps the site rules unchanged and in order', async () => {
  const siteRules = [
    '# Site caching rules',
    '/_astro/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '/images/*',
    '  Cache-Control: public, max-age=86400',
    '',
  ].join('\n');
  const out = await runHook(siteRules);
  assert.ok(out.startsWith("# Written by site-kit's securityHeaders()"));
  assert.ok(out.endsWith(`\n\n${siteRules}`));
  assert.ok(out.indexOf('/*') < out.indexOf('/_astro/*'));
  assert.ok(out.indexOf('/_astro/*') < out.indexOf('/images/*'));
});

test('throws, naming the header and rule address, when a site rule sets a block header', async () => {
  const siteRules = '/special/*\n  X-Frame-Options: SAMEORIGIN\n';
  await assert.rejects(
    () => runHook(siteRules),
    (err) => err instanceof Error && err.message.includes('X-Frame-Options') && err.message.includes('/special/*'),
  );
});

test('throws when a site rule sets a block header in another letter case', async () => {
  const siteRules = '/other/*\n  content-security-policy: default-src *\n';
  await assert.rejects(
    () => runHook(siteRules),
    (err) => err instanceof Error && err.message.includes('content-security-policy') && err.message.includes('/other/*'),
  );
});

// A site rule the build must refuse: the error names the header as written and the address.
const refuses = (siteRules, name, address) =>
  assert.rejects(
    () => runHook(siteRules),
    (err) => err instanceof Error && err.message.includes(`"${name}"`) && err.message.includes(`"${address}"`),
    JSON.stringify(siteRules),
  );

test('throws when a site rule sets the charset header on an address that reaches pages', async () => {
  const slash = ['/', '/*/', '/blog/', '/:lang/about/', 'https://example.com/'];
  const splat = ['/*', '/blog/*', '/en*', 'https://example.com/*'];
  for (const address of [...slash, ...splat]) {
    for (const ending of ['\n', '\r\n']) {
      await refuses(`${address}${ending}  Content-Type: text/html${ending}`, 'Content-Type', address);
    }
  }
  for (const name of ['content-type', 'CONTENT-TYPE']) {
    await refuses(`/blog/\n  ${name}: text/html\n`, name, '/blog/');
  }
  await refuses('/blog/\n  Content-Type : text/html\n', 'Content-Type', '/blog/');
});

test('allows the charset header on an address that reaches no page, and other headers and a removal on a page', async () => {
  const siteRules = [
    '/rss.xml',
    '  Content-Type: application/rss+xml; charset=utf-8',
    '/feeds/*.xml',
    '  Content-Type: application/atom+xml',
    '/notes/:name',
    '  Content-Type: text/plain; charset=utf-8',
    '/atom.xml',
    '#https://example.com/blog/',
    '  Content-Type: application/atom+xml',
    '/',
    '  Cache-Control: no-cache',
    '/*/',
    '  Content-Type-Hint: keep',
    '/plain/',
    '  ! Content-Type',
    '',
  ].join('\n');
  const out = await runHook(siteRules);
  assert.ok(out.endsWith(`\n\n${siteRules}`));
});

test('throws when a site rule sets a security header on a page address', async () => {
  await refuses('/\n  X-Frame-Options: SAMEORIGIN\n', 'X-Frame-Options', '/');
  await refuses('/blog/\n  content-security-policy: default-src *\n', 'content-security-policy', '/blog/');
});

test('reads a site rule as Cloudflare does, whatever its indentation', async () => {
  // A header line at the start of a line is still a header of the rule above it.
  await refuses('/special/*\nX-Frame-Options: SAMEORIGIN\n', 'X-Frame-Options', '/special/*');
  // An indented address is still an address: what follows belongs to it, not to the rule above.
  await refuses('/rss.xml\n  Cache-Control: no-cache\n  /blog/\n  Content-Type: text/html\n', 'Content-Type', '/blog/');
  const feedAfterPage = '/blog/\n  Cache-Control: no-cache\n  /rss.xml\n  Content-Type: application/rss+xml\n';
  assert.ok((await runHook(feedAfterPage)).endsWith(`\n\n${feedAfterPage}`));
  // A byte order mark before the first address does not hide it.
  await refuses('\uFEFF/blog/\n  Content-Type: text/html\n', 'Content-Type', '/blog/');
});

test('allows a removal (!) of a block header', async () => {
  const siteRules = '/photos/:post/og.jpg\n  ! Cross-Origin-Resource-Policy\n';
  const out = await runHook(siteRules);
  assert.ok(out.endsWith(`\n\n${siteRules}`));
});

test('allows a near-miss header whose name only starts like one in the block', async () => {
  const siteRules = '/api/*\n  X-Frame-Options-Extra: keep\n  Content-Security-Policy-Report-Only: default-src *\n';
  const out = await runHook(siteRules);
  assert.ok(out.endsWith(`\n\n${siteRules}`));
});

test('ignores comments even when they mention block header names', async () => {
  const siteRules = '# X-Frame-Options: DENY\n/assets/*\n  # Content-Security-Policy: none\n  Cache-Control: public, max-age=3600\n';
  const out = await runHook(siteRules);
  assert.ok(out.endsWith(`\n\n${siteRules}`));
});

test('handles CRLF line endings for both valid rules and overrides', async () => {
  const validCrlf = '/_astro/*\r\n  Cache-Control: public, max-age=31536000, immutable\r\n';
  const out = await runHook(validCrlf);
  assert.ok(out.endsWith(`\n\n${validCrlf}`));

  const invalidCrlf = '/crlf/*\r\n  Referrer-Policy: no-referrer\r\n';
  await assert.rejects(
    () => runHook(invalidCrlf),
    (err) => err instanceof Error && err.message.includes('Referrer-Policy') && err.message.includes('/crlf/*'),
  );
});
