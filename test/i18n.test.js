// Tests for src/i18n.js: the address helpers and the kit's words. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGES, defineLocales } from '../src/i18n.js';

const i18n = defineLocales({ locales: ['en', 'es', 'ja', 'zh'], defaultLocale: 'en' });

test('staticPaths gives one page per language, the default language without a prefix', () => {
  assert.deepEqual(i18n.staticPaths(), [
    { params: { lang: undefined }, props: { lang: 'en' } },
    { params: { lang: 'es' }, props: { lang: 'es' } },
    { params: { lang: 'ja' }, props: { lang: 'ja' } },
    { params: { lang: 'zh' }, props: { lang: 'zh' } },
  ]);
  assert.deepEqual(i18n.staticPaths(['ja']), [{ params: { lang: 'ja' }, props: { lang: 'ja' } }]);
});

test('every kit language is there, the site\'s or not, for words in one the site has no pages in', () => {
  const one = defineLocales({ locales: ['en'], defaultLocale: 'en' });
  assert.deepEqual(Object.keys(one.KIT_UI), ['en']);
  assert.equal(one.LANGUAGES, LANGUAGES);
  assert.equal(one.LANGUAGES.es.ui.notFound, 'Página no encontrada');
});

test('alternatesOf gives the same page in each language', () => {
  assert.deepEqual(i18n.alternatesOf(), { en: '/', es: '/es/', ja: '/ja/', zh: '/zh/' });
  assert.deepEqual(i18n.alternatesOf('/archive/', ['en', 'zh']), { en: '/archive/', zh: '/zh/archive/' });
  assert.deepEqual(i18n.alternatesOf('post-1', []), {});
});

test('another default language has no prefix of its own', () => {
  const ja = defineLocales({ locales: ['ja', 'en'], defaultLocale: 'ja' });
  assert.deepEqual(ja.staticPaths(), [
    { params: { lang: undefined }, props: { lang: 'ja' } },
    { params: { lang: 'en' }, props: { lang: 'en' } },
  ]);
  assert.deepEqual(ja.alternatesOf('about'), { ja: '/about/', en: '/en/about/' });
});

test("every language has every one of the kit's words, none empty", () => {
  const keys = Object.keys(LANGUAGES.en.ui).sort();
  assert.ok(keys.includes('lanesNav'));
  for (const [code, language] of Object.entries(LANGUAGES)) {
    assert.deepEqual(Object.keys(language.ui).sort(), keys, code);
    for (const key of keys) assert.ok(language.ui[key].trim(), `${code} ${key}`);
  }
});

test('each language is named in itself, Chinese as 中文', () => {
  assert.deepEqual(i18n.LANG_NAME, { en: 'English', es: 'Español', ja: '日本語', zh: '中文' });
});

test('the not-found page has its message and its link home in every language, word for word', () => {
  assert.deepEqual(
    Object.fromEntries(i18n.LOCALES.map((l) => [l, [i18n.KIT_UI[l].notFound, i18n.KIT_UI[l].home]])),
    {
      en: ['Page not found', '← Home'],
      es: ['Página no encontrada', '← Inicio'],
      ja: ['ページが見つかりません', '← ホーム'],
      zh: ['页面未找到', '← 首页'],
    },
  );
});
