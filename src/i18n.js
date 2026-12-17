// Languages and the addresses built from them. A site picks its languages, in the order its
// language links show them, with defineLocales() in its src/config.ts. Plain JavaScript (types in
// i18n.d.ts) because astro.config.mjs loads it too, before any build tool runs.

// Every language a site can pick. Each one has:
// - tag: for lang="" and hreflang (BCP 47). zh-Hans makes browsers draw Simplified Chinese, not the
//   Japanese or Traditional forms of the same characters. The short code (zh) stays for addresses,
//   folders and the remembered choice.
// - og: its name in link previews (Open Graph).
// - name: the language in itself ("Español"): the language links' tooltip and the drop-down's
//   list (LanguageMenu). Chinese is 中文: the tag already says Simplified.
// - nameEn: in English ("Spanish"): the "originally written in" line, English on every page.
// - ui: the kit's own interface text in that language: what screen readers call the language
//   links, the pager and the lane row (lanesNav, which a site passes as LaneRow's label), the
//   pager's arrows, the skip link, and the not-found page's message and its link home (NotFound).
// A new language goes here once; then any site can add it to its list.
export const LANGUAGES = {
  en: { tag: 'en', og: 'en_US', name: 'English', nameEn: 'English', ui: { langNav: 'Language', skip: 'Skip to content', pages: 'Pages', previousPage: 'Previous page', nextPage: 'Next page', lanesNav: 'Categories', notFound: 'Page not found', home: '← Home' } },
  es: { tag: 'es', og: 'es_ES', name: 'Español', nameEn: 'Spanish', ui: { langNav: 'Idioma', skip: 'Saltar al contenido', pages: 'Páginas', previousPage: 'Página anterior', nextPage: 'Página siguiente', lanesNav: 'Categorías', notFound: 'Página no encontrada', home: '← Inicio' } },
  ja: { tag: 'ja', og: 'ja_JP', name: '日本語', nameEn: 'Japanese', ui: { langNav: '言語', skip: '本文へ移動', pages: 'ページ', previousPage: '前のページ', nextPage: '次のページ', lanesNav: 'カテゴリー', notFound: 'ページが見つかりません', home: '← ホーム' } },
  zh: { tag: 'zh-Hans', og: 'zh_CN', name: '中文', nameEn: 'Chinese', ui: { langNav: '语言', skip: '跳到正文', pages: '分页', previousPage: '上一页', nextPage: '下一页', lanesNav: '分类', notFound: '页面未找到', home: '← 首页' } },
};

export function defineLocales({ locales, defaultLocale }) {
  for (const l of locales) {
    if (!Object.hasOwn(LANGUAGES, l)) throw new Error(`site-kit: unknown language "${l}". Add it to LANGUAGES in site-kit/src/i18n.js.`);
  }
  if (!locales.includes(defaultLocale)) throw new Error(`site-kit: the default language "${defaultLocale}" isn't in the list.`);
  const pick = (key) => Object.fromEntries(locales.map((l) => [l, LANGUAGES[l][key]]));
  const LANG_TAG = pick('tag');

  // "/" + path for the default language, "/es/", "/ja/" or "/zh/" + path for the others.
  // Addresses always end with "/".
  function localePath(lang, path = '') {
    const clean = path.replace(/^\/+|\/+$/g, '');
    const base = lang === defaultLocale ? '/' : `/${lang}/`;
    return clean ? `${base}${clean}/` : base;
  }

  // The language part of an address, for page files in src/pages/[...lang]/: nothing for the
  // default language, the code for the others.
  const langParam = (lang) => (lang === defaultLocale ? undefined : lang);

  return {
    LOCALES: locales,
    DEFAULT_LOCALE: defaultLocale,
    LANG_TAG,
    OG_LOCALE: pick('og'),
    LANG_NAME: pick('name'),
    LANG_NAME_EN: pick('nameEn'),
    KIT_UI: pick('ui'),
    // Every language the kit has, for words in one the site has no pages in (SkipLink's and
    // NotFound's uiLang).
    LANGUAGES,
    localePath,
    langParam,
    // One page per language (every language by default), for a page file in src/pages/[...lang]/:
    // export function getStaticPaths() { return staticPaths(); }
    staticPaths: (langs = locales) => langs.map((lang) => ({ params: { lang: langParam(lang) }, props: { lang } })),
    // The same page's address in each language (every language by default), for the alternates
    // SiteHead and SiteHeader take: alternatesOf('archive') gives { en: '/archive/', es: '/es/archive/', ... }.
    alternatesOf: (path = '', langs = locales) => Object.fromEntries(langs.map((lang) => [lang, localePath(lang, path)])),
    // For @astrojs/sitemap: sitemap({ i18n: i18n.sitemap }) links the language versions.
    sitemap: { defaultLocale, locales: LANG_TAG },
  };
}
