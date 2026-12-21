// content.js: an entry's language and slug, the publish dates, and the check that every language
// version's front matter matches the original's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { langOf, slugOf, isScheduled, languagesOf, isDateAlone, isoDate, checkTranslations } from '../src/content.js';

test('langOf and slugOf split the id at the first slash', () => {
  const entry = { id: 'en/notes/post-2' };
  assert.deepEqual([langOf(entry), slugOf(entry)], ['en', 'notes/post-2']);
});

test('languagesOf: the languages with that slug among the entries passed in, in the site order', () => {
  const entries = ['ja/post-1', 'zh/post-2', 'en/post-1'].map((id) => ({ id }));
  assert.deepEqual(languagesOf(entries, 'post-1', ['en', 'es', 'ja', 'zh']), ['en', 'ja']);
});

test('isScheduled: the build decides once, the dev server reads the clock', async () => {
  const soon = new Date(Date.now() + 10);
  assert.equal(isScheduled(new Date(Date.now() - 60_000)), false);
  await new Promise((done) => setTimeout(done, 30));
  assert.equal(isScheduled(soon), true);
  assert.equal(isScheduled(soon, true), false);
});

test('isDateAlone is true only for a whole day in UTC, and isoDate writes the UTC day', () => {
  for (const [iso, alone] of [['2026-12-01T00:00:00.000Z', true], ['2026-12-01T23:59:59.999Z', false], ['2026-12-01T10:00:00+09:00', false], ['2026-12-01T09:30:00+09:00', false]]) {
    assert.equal(isDateAlone(new Date(iso)), alone, iso);
  }
  assert.equal(isDateAlone(new Date(NaN)), false);
  assert.deepEqual(['2026-12-01T00:00:00.000Z', '2026-12-01T23:59:59.999Z'].map((iso) => isoDate(new Date(iso))), ['2026-12-01', '2026-12-01']);
});

const post = (lang, data = {}) => ({
  id: `${lang}/post-1`,
  filePath: `${lang}.md`,
  data: { title: `Title ${lang}`, cover: '/1.avif', publishDate: new Date('2026-01-15T09:30:00Z'), original: 'ja', ...data },
});
const RULE = 'Every field but title must be the same in every language.';
const LINK_RULE = 'link must be the same in every language.';

test('checkTranslations stops on the first field that differs from the original, naming both files', () => {
  const title = { except: ['title'] };
  for (const [entries, options, message] of [
    [[post('en'), post('ja'), post('es'), { id: 'en/post-2', data: { cover: '/2.avif' } }], title],
    [[post('en', { cover: '/2.avif' }), post('ja'), post('es')], title, `en.md: cover is "/2.avif", but in ja.md (the original) it is "/1.avif". ${RULE}`],
    [[post('en', { publishDate: new Date('2026-01-15T18:31:00+09:00') }), post('ja')], title,
      `en.md: publishDate is "2026-01-15T09:31:00.000Z", but in ja.md (the original) it is "2026-01-15T09:30:00.000Z". ${RULE}`],
    [[post('en', { extra: 1 }), post('ja')], title, `en.md: extra is 1, but in ja.md (the original) it is (not set). ${RULE}`],
    [[post('en'), post('ja', { extra: 1 })], title, `en.md: extra is (not set), but in ja.md (the original) it is 1. ${RULE}`],
    [[post('en'), post('ja')], undefined,
      'en.md: title is "Title en", but in ja.md (the original) it is "Title ja". The front matter must be the same in every language.'],
    [[post('en', { cover: '/2.avif', link: 'a' }), post('ja', { link: 'a' })], { only: ['link'] }],
    [[post('en', { link: 'b' }), post('ja', { link: 'a' })], { only: ['link'] }, `en.md: link is "b", but in ja.md (the original) it is "a". ${LINK_RULE}`],
    [[post('en', { links: [{ label: 'One', url: '/1/' }] }), post('ja', { links: [{ url: '/1/', label: 'One' }] })], title],
    [[post('en', { pair: ['a', 'b'] }), post('ja', { pair: ['b', 'a'] })], title, `en.md: pair is ["a","b"], but in ja.md (the original) it is ["b","a"]. ${RULE}`],
    [[post('es', { cover: '/2.avif' }), post('en'), post('ja')], title, `es.md: cover is "/2.avif", but in ja.md (the original) it is "/1.avif". ${RULE}`],
    [[post('en', { cover: '/2.avif' }), post('es')], title, `es.md: cover is "/1.avif", but in en.md it is "/2.avif". ${RULE}`],
    [[post('es', { link: 'es' }), post('en', { link: 'en' })], { only: ['link'], originalLang: () => 'en' },
      `es.md: link is "es", but in en.md (the original) it is "en". ${LINK_RULE}`],
  ]) {
    if (message) assert.throws(() => checkTranslations(entries, options), { message });
    else assert.doesNotThrow(() => checkTranslations(entries, options));
  }
});
