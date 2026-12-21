// publish.js: publishing a post changes only its date and draft lines; a refusal changes nothing;
// a failure after the first write puts every changed file back, byte for byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { defineLocales } from '../src/i18n.js';
import { publishPost } from '../src/publish.js';

const i18n = defineLocales({ locales: ['en', 'ja'], defaultLocale: 'en' });
const DAY = '2026-06-15';
const fileOf = (lang) => `src/content/posts/${lang}/post-1.md`;
const pagePath = (lang) => (lang === 'en' ? '/posts/post-1/' : `/${lang}/posts/post-1/`);
// A post: its front matter, then a body line that looks like a line of it.
const post = (...lines) => ['---', ...lines, '---', 'publishDate: 1999-01-01', ''].join('\n');
const draft = post('title: One', 'publishDate: 2026-03-04', 'draft: true', 'cover: a.jpg');
const published = post('title: One', `publishDate: ${DAY}`, 'cover: a.jpg');
const jaDraft = post('title: Title ja', 'publishDate: 2026-04-01', 'draft: true');

function siteWith(t, posts) {
  const root = mkdtempSync(join(tmpdir(), 'site-kit-publish-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [lang, text] of Object.entries(posts)) {
    mkdirSync(dirname(join(root, fileOf(lang))), { recursive: true });
    writeFileSync(join(root, fileOf(lang)), text);
  }
  return root;
}
const filesIn = (dir) => Object.fromEntries(readdirSync(dir, { recursive: true })
  .filter((file) => statSync(join(dir, file)).isFile()).map((file) => [file, readFileSync(join(dir, file))]));
const read = (root, lang) => readFileSync(join(root, fileOf(lang)), 'utf8');

function built(root, langs, { skip = '', listed = true } = {}) {
  for (const lang of langs) {
    const files = {
      [`${lang} page`]: [join(pagePath(lang), 'index.html'), '<html></html>'],
      [`${lang} feed`]: [join(lang === 'en' ? '' : lang, 'rss.xml'), `<rss><link>https://example.com${listed ? pagePath(lang) : '/other/'}</link></rss>`],
    };
    for (const [what, [file, text]] of Object.entries(files)) {
      if (what === skip) continue;
      mkdirSync(dirname(join(root, 'dist', file)), { recursive: true });
      writeFileSync(join(root, 'dist', file), text);
    }
  }
}
const publish = (root, build, more) => publishPost({
  slug: 'post-1', root, i18n, site: 'https://example.com', today: new Date(`${DAY}T08:00:00Z`), pagePath, build, ...more,
});

test('a draft is published in every language: dated today, its draft line gone, nothing else changed', async (t) => {
  const root = siteWith(t, { en: draft, ja: jaDraft });
  const result = await publish(root, () => {
    built(root, ['en', 'ja']);
    return { status: 0, signal: null };
  });
  assert.deepEqual(result, {
    slug: 'post-1',
    publishDate: DAY,
    files: [
      { lang: 'en', file: fileOf('en'), page: 'dist/posts/post-1/index.html' },
      { lang: 'ja', file: fileOf('ja'), page: 'dist/ja/posts/post-1/index.html' },
    ],
  });
  assert.deepEqual([read(root, 'en'), read(root, 'ja')], [published, post('title: Title ja', `publishDate: ${DAY}`)]);
});

test("a later date is moved to today, a draft without one dated on its draft line; the file's line endings and BOM stay", async (t) => {
  const crlf = (text) => text.replaceAll('\n', '\r\n');
  for (const [before, after] of [
    [post('title: One', 'publishDate: 2026-07-01', 'cover: a.jpg'), published],
    [post('title: One', 'draft: true', 'cover: a.jpg'), published],
    [crlf(draft), crlf(published)],
    [crlf(post('title: One', 'draft: true', 'cover: a.jpg')), crlf(published)],
    [`\uFEFF${post('title: One', 'cover: a.jpg', 'draft: true')}`, `\uFEFF${post('title: One', 'cover: a.jpg', `publishDate: ${DAY}`)}`],
  ]) {
    const root = siteWith(t, { en: before });
    await publish(root, () => built(root, ['en']));
    assert.equal(read(root, 'en'), after, JSON.stringify(before));
  }
});

test('a refusal changes nothing, creates nothing and runs no build', async (t) => {
  const en = fileOf('en');
  for (const [posts, more, message] of [
    [{ en: post('publishDate: 2026-06-01'), ja: jaDraft }, {}, "Post post-1 is already published (en): a version that isn't a draft has a publishDate no later than today."],
    [{}, {}, `No post post-1: none of ${en}, ${fileOf('ja')} exists.`],
    ...['Post-1', 'post--1', '../post-1'].map((slug) => [{ en: draft }, { slug }, `The slug must be the post's file name, like "post-1" (got "${slug}").`]),
    [{ en: 'title: One\n' }, {}, `${en} has no front matter (--- lines at the top).`],
    [{ en: post('publishDate: 2026-03-04', 'publishDate: 2026-04-01', 'draft: true') }, {}, `${en} needs exactly one publishDate line in its front matter (found 2).`],
    [{ en: post('publishDate: 2026-03-04T00:00:00Z', 'draft: true') }, {}, `${en}: publishDate is "2026-03-04T00:00:00Z"; write it as a date alone, e.g. 2026-12-01.`],
    [{ en: post('title: One') }, {}, `${en} needs a publishDate line or a draft: true line in its front matter.`],
    [{ en: draft }, { site: 'example.com' }, 'site must be an address, such as https://example.com (got "example.com").'],
    [{ en: draft }, { pagePath: () => { throw new Error('no such language'); } }, 'pagePath failed for en: no such language'],
    ...['   ', null].map((page) => [{ en: draft }, { pagePath: () => page }, 'pagePath gave no path for en.']),
    [{ en: draft }, { i18n: { LOCALES: ['en'], localePath() { throw new Error('unknown language "en"'); } } }, 'The feed block refuses en: unknown language "en"'],
  ]) {
    const root = siteWith(t, posts);
    const before = filesIn(root);
    await assert.rejects(publish(root, () => assert.fail('the build ran'), more), { message: `${message}\nNothing was changed.` });
    assert.deepEqual(filesIn(root), before, message);
  }
});

test('a failure after the first write puts every changed file back, byte for byte', async (t) => {
  const back = (...langs) => `Every changed file is back as it was: ${langs.map(fileOf).join(', ')}.`;
  for (const [posts, build, message] of [
    [{ en: draft, ja: jaDraft }, () => 1, `The build failed (exit 1).\n${back('en', 'ja')}`],
    [{ en: draft }, () => { throw new Error('compiler exploded'); }, `The build failed: compiler exploded\n${back('en')}`],
    [{ en: draft }, () => ({ status: null, signal: 'SIGINT' }), `The build failed (stopped by SIGINT).\n${back('en')}`],
    [{ en: draft }, (root) => { built(root, ['en']); return { status: null, signal: null }; }, `The build failed (exit null).\n${back('en')}`],
    [{ en: draft, ja: jaDraft }, (root) => built(root, ['en', 'ja'], { skip: 'ja page' }),
      `The build passed, but:\n  dist/ja/posts/post-1/index.html (the ja page) is missing\n${back('en', 'ja')}`],
    [{ en: draft }, (root) => built(root, ['en'], { skip: 'en feed' }), `The build passed, but:\n  dist/rss.xml (the en feed) is missing\n${back('en')}`],
    [{ en: draft }, (root) => built(root, ['en'], { listed: false }),
      `The build passed, but:\n  dist/rss.xml doesn't list <link>https://example.com/posts/post-1/</link>\n${back('en')}`],
    [{ en: draft }, (root) => { built(root, ['en']); chmodSync(join(root, 'dist', 'rss.xml'), 0o000); },
      /^EACCES: [^\n]*\nEvery changed file is back as it was: src\/content\/posts\/en\/post-1\.md\.$/],
  ]) {
    const root = siteWith(t, posts);
    const before = filesIn(join(root, 'src'));
    await assert.rejects(publish(root, () => build(root)), { message });
    assert.deepEqual(filesIn(join(root, 'src')), before, String(message));
  }
});

test('a file that cannot be written: the files written before it are put back, or named when they cannot be', async (t) => {
  const root = siteWith(t, { en: draft, ja: jaDraft });
  chmodSync(join(root, fileOf('ja')), 0o444);
  const before = filesIn(root);
  await assert.rejects(publish(root, () => assert.fail('the build ran')), {
    message: /^Could not write src\/content\/posts\/ja\/post-1\.md: EACCES: [^\n]*\nEvery changed file is back as it was: src\/content\/posts\/en\/post-1\.md\.$/,
  });
  assert.deepEqual(filesIn(root), before);

  const stuck = siteWith(t, { en: draft });
  await assert.rejects(publish(stuck, () => {
    chmodSync(join(stuck, fileOf('en')), 0o444);
    return { status: 1 };
  }), {
    message: /^The build failed \(exit 1\)\.\nCould NOT restore: src\/content\/posts\/en\/post-1\.md \(EACCES: [^\n]*\)\. Restore them with git checkout -- <file>\.$/,
  });
});

test('Ctrl-C is ignored while the build runs, and the handler is gone after it, on failure as on success', async (t) => {
  const before = process.listeners('SIGINT');
  for (const status of [1, 0]) {
    const root = siteWith(t, { en: draft });
    let added;
    const publishing = publish(root, () => {
      added = process.listeners('SIGINT').filter((fn) => !before.includes(fn));
      built(root, ['en']);
      return { status, signal: null };
    });
    if (status) await assert.rejects(publishing);
    else await publishing;
    assert.equal(added.length, 1);
    assert.equal(added[0](), undefined);
    assert.deepEqual(process.listeners('SIGINT'), before);
  }
});
