// feed.js: a language's feed address, and the options its rss.xml page passes to @astrojs/rss,
// with each item's image read from public/ as an enclosure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineLocales } from '../src/i18n.js';
import { feedOptions, feedPath } from '../src/feed.js';

const ORIGIN = 'https://example.com';
const i18n = defineLocales({ locales: ['ja', 'en', 'zh'], defaultLocale: 'en' });
const options = (lang, more) => feedOptions({ i18n, lang, site: ORIGIN, title: 'Notes', description: 'Short notes.', items: [], ...more });

test('feedPath: /rss.xml in the default language, /<lang>/rss.xml in the others', () => {
  assert.deepEqual([feedPath(i18n, 'en'), feedPath(i18n, 'ja')], ['/rss.xml', '/ja/rss.xml']);
});

test("the channel links the language's home and names its language tag and its own address", () => {
  for (const site of [new URL(`${ORIGIN}/`), ORIGIN]) {
    for (const [lang, home, tag, self] of [['en', '/', 'en', '/rss.xml'], ['zh', '/zh/', 'zh-Hans', '/zh/rss.xml']]) {
      assert.deepEqual(options(lang, { site }), {
        title: 'Notes',
        description: 'Short notes.',
        site: `${ORIGIN}${home}`,
        items: [],
        xmlns: { atom: 'http://www.w3.org/2005/Atom' },
        customData: `<language>${tag}</language><atom:link href="${ORIGIN}${self}" rel="self" type="application/rss+xml"/>`,
      });
    }
  }
});

test('an item: its link made a full address, its date and description kept, a field it lacks left out', () => {
  const date = new Date('2026-03-14T12:00:00Z');
  const items = [
    { title: 'A', link: '/ja/001/', pubDate: date, description: 'One.' },
    { title: 'B', link: 'https://other.example/002/' },
    { title: 'C', link: '/003/', pubDate: undefined, description: undefined, image: undefined },
  ];
  assert.deepEqual(options('ja', { items }).items, [
    { title: 'A', link: `${ORIGIN}/ja/001/`, pubDate: date, description: 'One.' },
    { title: 'B', link: 'https://other.example/002/' },
    { title: 'C', link: `${ORIGIN}/003/` },
  ]);
});

test('without the site address it says to set site in astro.config.mjs', () => {
  assert.throws(() => options('en', { site: undefined }), /set `site` in astro\.config\.mjs/);
});

test('an image becomes an enclosure read from public/; a missing file, a folder or another type stops the build', (t) => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'site-kit-feed-'));
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });
  for (const folder of ['folder.jpg', 'folder']) mkdirSync(join(dir, 'public', folder), { recursive: true });
  for (const [name, size] of [['a.jpg', 1], ['b.jpeg', 2], ['c.png', 3], ['d.JPG', 4], ['e.webp', 5]]) writeFileSync(join(dir, 'public', name), Buffer.alloc(size));
  process.chdir(dir);
  const enclosures = (...images) => options('en', { items: images.map((image) => ({ title: 'A', link: '/a/', image })) }).items.map((item) => item.enclosure);
  assert.deepEqual(enclosures('/a.jpg', '/b.jpeg', '/c.png', '/d.JPG'), [
    { url: `${ORIGIN}/a.jpg`, length: 1, type: 'image/jpeg' },
    { url: `${ORIGIN}/b.jpeg`, length: 2, type: 'image/jpeg' },
    { url: `${ORIGIN}/c.png`, length: 3, type: 'image/png' },
    { url: `${ORIGIN}/d.JPG`, length: 4, type: 'image/jpeg' },
  ]);
  for (const [image, why] of [['/missing/a.jpg', 'not found'], ['/folder.jpg', 'not a file'], ['/folder', 'not a file'], ['/e.webp', 'unsupported']]) {
    assert.throws(() => enclosures(image), (error) => error.message.includes(`"${image}"`) && error.message.includes(why), image);
  }
});
