// routes.js: /robots.txt, and /lang-redirect.js, which opens the home page in the language the
// visitor last chose (its script runs in node:vm with stubs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { defineLocales } from '../src/i18n.js';
import { langRedirect, robotsTxt } from '../src/routes.js';

const ORIGIN = 'https://example.com';
const i18n = defineLocales({ locales: ['ja', 'en', 'es'], defaultLocale: 'en' });

test("robotsTxt allows everything and gives the sitemap's full address, as plain text; it needs the site's address", async () => {
  for (const site of [new URL(`${ORIGIN}/`), ORIGIN]) {
    const response = robotsTxt(site);
    assert.equal(response.headers.get('Content-Type'), 'text/plain; charset=utf-8');
    assert.equal(await response.text(), `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap-index.xml\n`);
  }
  assert.throws(() => robotsTxt(undefined), /set `site` in astro\.config\.mjs/);
});

// `storage` is how the page reads localStorage: it throws where storage is blocked.
async function visit({ referrer = '', saved = null, storage = () => ({ getItem: (key) => (key === 'lang' ? saved : null) }) } = {}) {
  const jumps = [];
  const timers = [];
  const style = { visibility: '' };
  vm.runInNewContext(await langRedirect(i18n).text(), Object.defineProperty({
    URL,
    document: { referrer, documentElement: { style } },
    location: { origin: ORIGIN, search: '?from=mail', hash: '#top', replace: (address) => jumps.push(address) },
    setTimeout: (callback, delay) => timers.push({ callback, delay }),
  }, 'localStorage', { get: storage }));
  return { jumps, timers, style };
}
const NOTHING = { jumps: [], timers: [], style: { visibility: '' } };

test("the redirect jumps to the saved language's home with the search and hash, the page hidden until a timer shows it", async () => {
  assert.equal(langRedirect(i18n).headers.get('Content-Type'), 'text/javascript; charset=utf-8');
  const { jumps, timers, style } = await visit({ saved: 'ja' });
  assert.deepEqual(jumps, ['/ja/?from=mail#top']);
  assert.equal(style.visibility, 'hidden');
  assert.deepEqual(timers.map(({ delay }) => delay), [3000]);
  timers[0].callback();
  assert.equal(style.visibility, '');
});

test("the redirect does nothing after a page of this site; it does after another site's, even one that starts like it", async () => {
  assert.deepEqual(await visit({ saved: 'ja', referrer: `${ORIGIN}/ja/about/` }), NOTHING);
  assert.deepEqual((await visit({ saved: 'es', referrer: `${ORIGIN}.other.example/` })).jumps, ['/es/?from=mail#top']);
});

test('the redirect does nothing when no other language of the site is saved, or when storage throws', async () => {
  for (const saved of [null, '', 'en', 'zh', 'JA', 'ja ', '/ja/', 'toString', '__proto__']) {
    assert.deepEqual(await visit({ saved }), NOTHING, String(saved));
  }
  const blocked = () => { throw new Error('blocked'); };
  for (const storage of [() => ({ getItem: blocked }), blocked]) assert.deepEqual(await visit({ storage }), NOTHING);
});
