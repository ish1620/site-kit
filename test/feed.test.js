// Tests for src/feed.js. Run with `npm test`.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { defineLocales } from '../src/i18n.js';
import { feedPath, feedOptions } from '../src/feed.js';

const ORIGIN = 'https://example.com';
// The default language isn't the first one: its feed is "/rss.xml", the others' "/ja/rss.xml", etc.
const i18n = defineLocales({ locales: ['ja', 'en', 'es', 'zh'], defaultLocale: 'en' });

test('feedPath gives /rss.xml for the default language and /<lang>/rss.xml for others, with no trailing slash', () => {
  assert.equal(feedPath(i18n, 'en'), '/rss.xml');
  assert.equal(feedPath(i18n, 'ja'), '/ja/rss.xml');
  assert.equal(feedPath(i18n, 'es'), '/es/rss.xml');
  assert.equal(feedPath(i18n, 'zh'), '/zh/rss.xml');
});

test('feedOptions sets the channel link to the language home, its language tag, and its Atom self link', () => {
  const cases = [
    { lang: 'en', home: `${ORIGIN}/`, tag: 'en', self: `${ORIGIN}/rss.xml` },
    { lang: 'es', home: `${ORIGIN}/es/`, tag: 'es', self: `${ORIGIN}/es/rss.xml` },
    { lang: 'zh', home: `${ORIGIN}/zh/`, tag: 'zh-Hans', self: `${ORIGIN}/zh/rss.xml` },
  ];

  for (const site of [new URL(`${ORIGIN}/`), ORIGIN]) {
    for (const { lang, home, tag, self } of cases) {
      const options = feedOptions({
        i18n,
        lang,
        site,
        title: 'Example Notes',
        description: 'Short notes from example.com.',
        items: [],
      });
      assert.deepEqual(options, {
        title: 'Example Notes',
        description: 'Short notes from example.com.',
        site: home,
        items: [],
        xmlns: { atom: 'http://www.w3.org/2005/Atom' },
        customData: `<language>${tag}</language><atom:link href="${self}" rel="self" type="application/rss+xml"/>`,
      });
    }
  }
});

test('feedOptions turns item links into full addresses and keeps already full addresses as they are', () => {
  const date = new Date('2026-03-14T12:00:00Z');
  const options = feedOptions({
    i18n,
    lang: 'es',
    site: new URL(`${ORIGIN}/`),
    title: 'Notas',
    description: 'Notas breves.',
    items: [
      { title: 'Primera', link: '/es/001/', pubDate: date, description: 'Una nota.' },
      { title: 'Segunda', link: 'https://example.com/es/002/', pubDate: date, description: 'Otra nota.' },
      { title: 'Externa', link: 'https://other.example/003/', pubDate: date, description: 'Fuera.' },
    ],
  });
  assert.deepEqual(options.items, [
    { title: 'Primera', link: 'https://example.com/es/001/', pubDate: date, description: 'Una nota.' },
    { title: 'Segunda', link: 'https://example.com/es/002/', pubDate: date, description: 'Otra nota.' },
    { title: 'Externa', link: 'https://other.example/003/', pubDate: date, description: 'Fuera.' },
  ]);
});

test('feedOptions omits pubDate, description and enclosure keys when absent', () => {
  const options = feedOptions({
    i18n,
    lang: 'en',
    site: ORIGIN,
    title: 'Example Notes',
    description: 'Short notes.',
    items: [
      { title: 'Draft', link: '/draft/' },
      { title: 'Explicitly empty', link: '/draft-2/', pubDate: undefined, description: undefined, image: undefined },
    ],
  });
  assert.deepEqual(options.items, [
    { title: 'Draft', link: 'https://example.com/draft/' },
    { title: 'Explicitly empty', link: 'https://example.com/draft-2/' },
  ]);
  for (const item of options.items) {
    assert.deepEqual(Object.keys(item), ['title', 'link']);
    assert.equal(Object.hasOwn(item, 'pubDate'), false);
    assert.equal(Object.hasOwn(item, 'description'), false);
    assert.equal(Object.hasOwn(item, 'enclosure'), false);
  }
});

test('feedOptions without the site address says to set site in astro.config.mjs', () => {
  assert.throws(
    () => feedOptions({ i18n, lang: 'en', site: undefined, title: 'T', description: 'D', items: [] }),
    /set `site` in astro\.config\.mjs/,
  );
});

describe('feedOptions enclosures', () => {
  let prevCwd;
  let dir;

  before(async () => {
    prevCwd = process.cwd();
    dir = await mkdtemp(path.join(os.tmpdir(), 'site-kit-feed-'));
    await mkdir(path.join(dir, 'public', 'photos', '001'), { recursive: true });
    await mkdir(path.join(dir, 'public', 'photos', 'dir.jpg'), { recursive: true });
    await mkdir(path.join(dir, 'public', 'photos', 'dir'), { recursive: true });
    await mkdir(path.join(dir, 'public', 'og'), { recursive: true });
    await writeFile(path.join(dir, 'public', 'photos', '001', 'og.jpg'), Buffer.alloc(1234, 1));
    await writeFile(path.join(dir, 'public', 'photos', '001', 'alt.jpeg'), Buffer.alloc(567, 2));
    await writeFile(path.join(dir, 'public', 'og', '001.png'), Buffer.alloc(89, 3));
    await writeFile(path.join(dir, 'public', 'og', '002.JPG'), Buffer.alloc(42, 4));
    await writeFile(path.join(dir, 'public', 'og', '003.webp'), Buffer.alloc(100, 5));
    process.chdir(dir);
  });

  after(async () => {
    if (prevCwd) process.chdir(prevCwd);
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  test('reads enclosure url, MIME type and byte length from public/', () => {
    const options = feedOptions({
      i18n,
      lang: 'en',
      site: ORIGIN,
      title: 'Photos',
      description: 'Recent photos.',
      items: [
        { title: 'One', link: '/001/', image: '/photos/001/og.jpg' },
        { title: 'Two', link: '/002/', image: '/photos/001/alt.jpeg' },
        { title: 'Three', link: '/003/', image: '/og/001.png' },
        { title: 'Four', link: '/004/', image: '/og/002.JPG' },
      ],
    });
    assert.deepEqual(
      options.items.map((item) => item.enclosure),
      [
        { url: 'https://example.com/photos/001/og.jpg', length: 1234, type: 'image/jpeg' },
        { url: 'https://example.com/photos/001/alt.jpeg', length: 567, type: 'image/jpeg' },
        { url: 'https://example.com/og/001.png', length: 89, type: 'image/png' },
        { url: 'https://example.com/og/002.JPG', length: 42, type: 'image/jpeg' },
      ],
    );
  });

  test('stops, naming the image, when the image file is missing', () => {
    assert.throws(
      () => feedOptions({
        i18n,
        lang: 'en',
        site: ORIGIN,
        title: 'Photos',
        description: 'Recent photos.',
        items: [{ title: 'Missing', link: '/001/', image: '/photos/missing/og.jpg' }],
      }),
      /\/photos\/missing\/og\.jpg/,
    );
  });

  test('stops, naming the image, when a folder sits at the image path', () => {
    for (const image of ['/photos/dir.jpg', '/photos/dir']) {
      assert.throws(
        () => feedOptions({
          i18n,
          lang: 'en',
          site: ORIGIN,
          title: 'Photos',
          description: 'Recent photos.',
          items: [{ title: 'Folder', link: '/001/', image }],
        }),
        (err) => err instanceof Error && err.message.includes(image) && err.message.includes('not a file'),
      );
    }
  });

  test('stops, naming the image, when the image extension is unknown', () => {
    assert.throws(
      () => feedOptions({
        i18n,
        lang: 'en',
        site: ORIGIN,
        title: 'Photos',
        description: 'Recent photos.',
        items: [{ title: 'WebP', link: '/001/', image: '/og/003.webp' }],
      }),
      (err) => err instanceof Error && err.message.includes('/og/003.webp') && err.message.includes('unsupported'),
    );
  });
});
