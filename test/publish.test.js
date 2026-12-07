// Tests for src/publish.js. Run with `npm test` (Node's own test runner; no dependencies).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { defineLocales } from '../src/i18n.js';
import { feedPath } from '../src/feed.js';
import { publishPost } from '../src/publish.js';

const i18n = defineLocales({ locales: ['en', 'ja'], defaultLocale: 'en' });
const SITE = 'https://example.com';
const TODAY = new Date('2026-06-15T08:00:00.000Z');
const DAY = '2026-06-15';

const pagePath = (lang) => (lang === 'en' ? '/posts/post-1/' : `/${lang}/posts/post-1/`);
const linkOf = (lang) => `<link>${new URL(pagePath(lang), SITE).href}</link>`;

function rootOf(t) {
  const root = mkdtempSync(join(tmpdir(), 'site-kit-publish-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function postPath(root, lang) {
  return join(root, 'src', 'content', 'posts', lang, 'post-1.md');
}

function writePost(root, lang, text) {
  const file = postPath(root, lang);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

// Writes the pages and feeds the check looks for, unless a language is left out.
function writeBuilt(root, langs, { skipPage = [], skipFeed = [], list = true } = {}) {
  for (const lang of langs) {
    if (!skipPage.includes(lang)) {
      const page = join(root, 'dist', pagePath(lang), 'index.html');
      mkdirSync(dirname(page), { recursive: true });
      writeFileSync(page, '<html>ok</html>');
    }
    if (!skipFeed.includes(lang)) {
      const feed = join(root, 'dist', feedPath(i18n, lang));
      mkdirSync(dirname(feed), { recursive: true });
      const href = list ? new URL(pagePath(lang), SITE).href : 'https://example.com/other/';
      writeFileSync(feed, `<rss><link>${href}</link></rss>`);
    }
  }
}

function options(root, build) {
  return { slug: 'post-1', root, i18n, site: SITE, today: TODAY, pagePath, build };
}

const enDraft = `---
title: One
publishDate: 2026-03-04
draft: true
cover: a.jpg
---
The body.
publishDate: 1999-01-01
`;
const enPublished = `---
title: One
publishDate: ${DAY}
cover: a.jpg
---
The body.
publishDate: 1999-01-01
`;
const jaDraft = `---
title: Title ja
publishDate: 2026-04-01
draft: true
---
Text
`;
const jaPublished = `---
title: Title ja
publishDate: ${DAY}
---
Text
`;

async function rejects(root, build, ...parts) {
  await assert.rejects(() => publishPost(options(root, build)), (error) => {
    for (const part of parts) assert.ok(error.message.includes(part), error.message);
    return true;
  });
}

test('a draft in two languages is published, and nothing else in the files changes', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const ja = writePost(root, 'ja', jaDraft);
  let ran = false;
  const result = await publishPost(options(root, () => {
    ran = true;
    writeBuilt(root, ['en', 'ja']);
  }));
  assert.equal(ran, true);
  assert.deepEqual(readFileSync(en), Buffer.from(enPublished));
  assert.deepEqual(readFileSync(ja), Buffer.from(jaPublished));
  assert.deepEqual(result, {
    slug: 'post-1',
    publishDate: DAY,
    files: [
      { lang: 'en', file: 'src/content/posts/en/post-1.md', page: 'dist/posts/post-1/index.html' },
      { lang: 'ja', file: 'src/content/posts/ja/post-1.md', page: 'dist/ja/posts/post-1/index.html' },
    ],
  });
});

test('a post with a later date and no draft mark is dated today', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', `---
title: One
publishDate: 2026-07-01
cover: a.jpg
---
The body.
`);
  await publishPost(options(root, () => writeBuilt(root, ['en'])));
  assert.deepEqual(readFileSync(en), Buffer.from(`---
title: One
publishDate: ${DAY}
cover: a.jpg
---
The body.
`));
});

test('an already published post is refused and left byte for byte', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', `---
title: One
publishDate: 2026-06-01
---
The body.
`);
  const ja = writePost(root, 'ja', jaDraft);
  const before = [readFileSync(en), readFileSync(ja)];
  let ran = false;
  await rejects(root, () => { ran = true; }, 'already published (en)', 'Nothing was changed.');
  assert.equal(ran, false);
  assert.deepEqual(readFileSync(en), before[0]);
  assert.deepEqual(readFileSync(ja), before[1]);
});

test('no language file is refused and nothing is created', async (t) => {
  const root = rootOf(t);
  let ran = false;
  await rejects(
    root,
    () => { ran = true; },
    'No post post-1: none of src/content/posts/en/post-1.md, src/content/posts/ja/post-1.md exists.',
    'Nothing was changed.',
  );
  assert.equal(ran, false);
  assert.equal(existsSync(join(root, 'src')), false);
});

test('a slug that is not a post file name is refused', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const before = readFileSync(en);
  // `post-1` matches; a capital, a doubled hyphen and a path do not.
  for (const slug of ['Post-1', 'post--1', '../post-1']) {
    await assert.rejects(() => publishPost({ ...options(root, () => {}), slug }), (error) => {
      assert.ok(error.message.includes('file name'), error.message);
      assert.ok(error.message.includes('Nothing was changed.'), error.message);
      return true;
    });
  }
  assert.deepEqual(readFileSync(en), before);
});

test('a file with no front matter is refused', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', 'title: One\n');
  const before = readFileSync(en);
  await rejects(root, () => {}, 'src/content/posts/en/post-1.md has no front matter', 'Nothing was changed.');
  assert.deepEqual(readFileSync(en), before);
});

test('more than one publishDate line is refused', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', `---
publishDate: 2026-03-04
publishDate: 2026-04-01
draft: true
---
`);
  const before = readFileSync(en);
  await rejects(root, () => {}, 'needs exactly one publishDate line', '(found 2)', 'Nothing was changed.');
  assert.deepEqual(readFileSync(en), before);
});

test('a publishDate that is not a date alone is refused', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', `---
publishDate: 2026-03-04T09:30:00Z
draft: true
---
`);
  const before = readFileSync(en);
  await rejects(
    root,
    () => {},
    'publishDate is "2026-03-04T09:30:00Z"',
    'write it as a date alone',
    'Nothing was changed.',
  );
  assert.deepEqual(readFileSync(en), before);
});

test("the second file's write failing puts the first file back byte for byte", async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const ja = writePost(root, 'ja', jaDraft);
  const before = [readFileSync(en), readFileSync(ja)];
  chmodSync(ja, 0o444);
  t.after(() => { if (existsSync(ja)) chmodSync(ja, 0o644); });
  let ran = false;
  await rejects(
    root,
    () => { ran = true; },
    'Could not write src/content/posts/ja/post-1.md',
    'EACCES',
    'Every changed file is back as it was: src/content/posts/en/post-1.md.',
  );
  assert.equal(ran, false);
  assert.deepEqual(readFileSync(en), before[0]);
  assert.deepEqual(readFileSync(ja), before[1]);
});

test('a failed build puts every file back', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const ja = writePost(root, 'ja', jaDraft);
  const before = [readFileSync(en), readFileSync(ja)];
  await rejects(
    root,
    () => ({ status: 1, signal: null }),
    'The build failed (exit 1).',
    'Every changed file is back as it was: src/content/posts/en/post-1.md, src/content/posts/ja/post-1.md.',
  );
  assert.deepEqual(readFileSync(en), before[0]);
  assert.deepEqual(readFileSync(ja), before[1]);
});

test('a build that throws puts every file back', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const before = readFileSync(en);
  await rejects(
    root,
    () => { throw new Error('compiler exploded'); },
    'The build failed: compiler exploded',
    'Every changed file is back as it was: src/content/posts/en/post-1.md.',
  );
  assert.deepEqual(readFileSync(en), before);
});

test('a page missing from dist/ puts every file back', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const ja = writePost(root, 'ja', jaDraft);
  const before = [readFileSync(en), readFileSync(ja)];
  await rejects(
    root,
    () => writeBuilt(root, ['en', 'ja'], { skipPage: ['ja'] }),
    'The build passed, but:',
    'dist/ja/posts/post-1/index.html (the ja page) is missing',
    'Every changed file is back as it was: src/content/posts/en/post-1.md, src/content/posts/ja/post-1.md.',
  );
  assert.deepEqual(readFileSync(en), before[0]);
  assert.deepEqual(readFileSync(ja), before[1]);
});

test('a feed that does not list the post puts the file back', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const before = readFileSync(en);
  await rejects(
    root,
    () => writeBuilt(root, ['en'], { list: false }),
    'The build passed, but:',
    `dist/rss.xml doesn't list ${linkOf('en')}`,
    'Every changed file is back as it was: src/content/posts/en/post-1.md.',
  );
  assert.deepEqual(readFileSync(en), before);
});

test('a missing feed puts the file back', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const before = readFileSync(en);
  await rejects(
    root,
    () => writeBuilt(root, ['en'], { skipFeed: ['en'] }),
    'dist/rss.xml (the en feed) is missing',
    'Every changed file is back as it was: src/content/posts/en/post-1.md.',
  );
  assert.deepEqual(readFileSync(en), before);
});

test('CRLF line endings stay, and the draft line is gone', async (t) => {
  const root = rootOf(t);
  const text = ['---', 'title: One', 'publishDate: 2026-03-04', 'draft: true', 'cover: a.jpg', '---', 'The body.', ''].join('\r\n');
  const expected = ['---', 'title: One', `publishDate: ${DAY}`, 'cover: a.jpg', '---', 'The body.', ''].join('\r\n');
  const en = writePost(root, 'en', text);
  await publishPost(options(root, () => writeBuilt(root, ['en'])));
  assert.deepEqual(readFileSync(en), Buffer.from(expected));
});

test('a byte order mark stays on the file', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', `\uFEFF${enDraft}`);
  await publishPost(options(root, () => writeBuilt(root, ['en'])));
  assert.deepEqual(readFileSync(en), Buffer.from(`\uFEFF${enPublished}`));
});

test('draft: true as the last line leaves no blank line', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', jaDraft);
  await publishPost(options(root, () => writeBuilt(root, ['en'])));
  assert.deepEqual(readFileSync(en), Buffer.from(jaPublished));
});

test('a draft with no date gets the date on that line', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', `---
title: One
draft: true
cover: a.jpg
---
The body.
`);
  await publishPost(options(root, () => writeBuilt(root, ['en'])));
  assert.deepEqual(readFileSync(en), Buffer.from(`---
title: One
publishDate: ${DAY}
cover: a.jpg
---
The body.
`));
});

test('a file with neither a date nor a draft line is refused', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', `---
title: One
cover: a.jpg
---
The body.
`);
  const before = readFileSync(en);
  await rejects(
    root,
    () => {},
    'src/content/posts/en/post-1.md needs a publishDate line or a draft: true line',
    'Nothing was changed.',
  );
  assert.deepEqual(readFileSync(en), before);
});

// A refusal known before the first write: the build does not run, and the message says nothing changed.
async function refusedUntouched(root, en, before, extra, ...parts) {
  let ran = false;
  await assert.rejects(
    () => publishPost({ ...options(root, () => { ran = true; }), ...extra }),
    (error) => {
      for (const part of parts) assert.ok(error.message.includes(part), error.message);
      return true;
    },
  );
  assert.equal(ran, false);
  assert.deepEqual(readFileSync(en), before);
}

test('a site that is no address is refused and nothing is written', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const before = readFileSync(en);
  await refusedUntouched(root, en, before, { site: 'not a url' }, 'not a url', 'Nothing was changed.');
  await refusedUntouched(root, en, before, { site: 'example.com' }, 'example.com', 'Nothing was changed.');
});

test('a pagePath that throws is refused and nothing is written', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const before = readFileSync(en);
  const pagePath = () => { throw new Error('no such language'); };
  await refusedUntouched(root, en, before, { pagePath }, 'no such language', 'Nothing was changed.');
});

test('a pagePath that gives no path is refused and nothing is written', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const before = readFileSync(en);
  // Empty and blank are no path. A path of only spaces is the near miss of a real address.
  for (const page of ['', '   ', null]) {
    await refusedUntouched(root, en, before, { pagePath: () => page }, 'no path', 'Nothing was changed.');
  }
});

test('a language the feed block refuses is refused and nothing is written', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const before = readFileSync(en);
  const bad = {
    LOCALES: i18n.LOCALES,
    localePath() { throw new Error('unknown language "en"'); },
  };
  await refusedUntouched(root, en, before, { i18n: bad }, 'unknown language "en"', 'Nothing was changed.');
});

test('a feed that cannot be read puts every file back', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const before = readFileSync(en);
  const feed = join(root, 'dist', feedPath(i18n, 'en'));
  t.after(() => { if (existsSync(feed)) chmodSync(feed, 0o644); });
  await rejects(
    root,
    () => {
      writeBuilt(root, ['en']);
      chmodSync(feed, 0o000);
    },
    'EACCES',
    'Every changed file is back as it was: src/content/posts/en/post-1.md.',
  );
  assert.deepEqual(readFileSync(en), before);
});

test('a restore that fails names the file that could not be put back', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  t.after(() => { if (existsSync(en)) chmodSync(en, 0o644); });
  await rejects(
    root,
    () => {
      chmodSync(en, 0o444);
      return { status: 1 };
    },
    'Could NOT restore: src/content/posts/en/post-1.md',
    'EACCES',
  );
});

test('a spawn status other than 0 is a failed build, and null is not 0', async (t) => {
  const root = rootOf(t);
  const en = writePost(root, 'en', enDraft);
  const before = readFileSync(en);
  await rejects(
    root,
    () => ({ status: null, signal: 'SIGINT' }),
    'The build failed (stopped by SIGINT).',
    'Every changed file is back as it was: src/content/posts/en/post-1.md.',
  );
  assert.deepEqual(readFileSync(en), before);
  await rejects(
    root,
    () => {
      writeBuilt(root, ['en']);
      return { status: null, signal: null };
    },
    'The build failed (exit null).',
    'Every changed file is back as it was: src/content/posts/en/post-1.md.',
  );
  assert.deepEqual(readFileSync(en), before);
  await publishPost(options(root, () => {
    writeBuilt(root, ['en']);
    return { status: 0, signal: null };
  }));
  assert.ok(readFileSync(en, 'utf8').includes(`publishDate: ${DAY}`));
});

test('an interrupt handler is in place only while the build runs', async (t) => {
  const root = rootOf(t);
  writePost(root, 'en', enDraft);
  const before = process.listeners('SIGINT');
  const added = (during) => during.filter((fn) => !before.includes(fn));

  let duringFail;
  await assert.rejects(() => publishPost(options(root, () => {
    duringFail = process.listeners('SIGINT');
    return { status: 1 };
  })), (error) => {
    assert.ok(error.message.includes('The build failed (exit 1).'), error.message);
    return true;
  });
  const failAdded = added(duringFail);
  assert.equal(failAdded.length, 1, `SIGINT handler missing during build (${duringFail.length} listeners, ${before.length} before)`);
  assert.equal(failAdded[0](), undefined);
  assert.deepEqual(process.listeners('SIGINT'), before);

  let duringOk;
  await publishPost(options(root, () => {
    duringOk = process.listeners('SIGINT');
    writeBuilt(root, ['en']);
  }));
  const okAdded = added(duringOk);
  assert.equal(okAdded.length, 1, `SIGINT handler missing during build (${duringOk.length} listeners, ${before.length} before)`);
  assert.equal(okAdded[0](), undefined);
  assert.deepEqual(process.listeners('SIGINT'), before);
});
