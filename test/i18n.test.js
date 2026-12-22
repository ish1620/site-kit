// i18n.js: the addresses built from a site's languages, and the kit's words in every language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANGUAGES, defineLocales } from '../src/i18n.js';

test('the default language has no prefix, wherever it stands in the list; every address ends in a slash; the sitemap tags each version', () => {
  const i18n = defineLocales({ locales: ['en', 'ja', 'zh'], defaultLocale: 'ja' });
  assert.deepEqual(i18n.staticPaths(), [
    { params: { lang: 'en' }, props: { lang: 'en' } },
    { params: { lang: undefined }, props: { lang: 'ja' } },
    { params: { lang: 'zh' }, props: { lang: 'zh' } },
  ]);
  assert.deepEqual(i18n.staticPaths(['zh']), [{ params: { lang: 'zh' }, props: { lang: 'zh' } }]);
  assert.deepEqual(i18n.alternatesOf(), { en: '/en/', ja: '/', zh: '/zh/' });
  assert.deepEqual(i18n.alternatesOf('/archive/', ['ja', 'zh']), { ja: '/archive/', zh: '/zh/archive/' });
  assert.deepEqual(i18n.sitemap, { defaultLocale: 'ja', locales: { en: 'en', ja: 'ja', zh: 'zh-Hans' } });
});

test('a language the kit lacks, or a default not in the list, stops the build', () => {
  assert.throws(() => defineLocales({ locales: ['en', 'xx'], defaultLocale: 'en' }),
    { message: 'site-kit: unknown language "xx". Add it to LANGUAGES in site-kit/src/i18n.js.' });
  assert.throws(() => defineLocales({ locales: ['en', 'es'], defaultLocale: 'ja' }), { message: 'site-kit: the default language "ja" isn\'t in the list.' });
});

test("every kit language is there for any site, each with every one of the kit's words", () => {
  const one = defineLocales({ locales: ['en'], defaultLocale: 'en' });
  assert.deepEqual(Object.keys(one.KIT_UI), ['en']);
  assert.equal(one.LANGUAGES, LANGUAGES);
  // The words the KitUI type in i18n.d.ts promises the sites.
  const kitUI = readFileSync(new URL('../src/i18n.d.ts', import.meta.url), 'utf8').match(/^export interface KitUI \{\n([\s\S]*?)\n\}/m)[1];
  const keys = [...kitUI.matchAll(/^ {2}(\w+): string;$/gm)].map(([, key]) => key).sort();
  for (const [code, { ui }] of Object.entries(LANGUAGES)) {
    assert.deepEqual(Object.keys(ui).sort(), keys, code);
    for (const key of keys) assert.ok(ui[key].trim(), `${code} ${key}`);
  }
});

test("each language's tag, og:locale and own name, and its not-found page's words, as pages write them", () => {
  const i18n = defineLocales({ locales: ['en', 'es', 'ja', 'zh'], defaultLocale: 'en' });
  const { LANG_TAG, OG_LOCALE, LANG_NAME, KIT_UI } = i18n;
  assert.deepEqual(Object.fromEntries(i18n.LOCALES.map((l) => [l, [LANG_TAG[l], OG_LOCALE[l], LANG_NAME[l], KIT_UI[l].notFound, KIT_UI[l].home]])), {
    en: ['en', 'en_US', 'English', 'Page not found', '← Home'],
    es: ['es', 'es_ES', 'Español', 'Página no encontrada', '← Inicio'],
    ja: ['ja', 'ja_JP', '日本語', 'ページが見つかりません', '← ホーム'],
    zh: ['zh-Hans', 'zh_CN', '中文', '页面未找到', '← 首页'],
  });
});
