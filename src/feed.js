// RSS feed address and @astrojs/rss options, per language. A site keeps a page file at
// src/pages/[...lang]/rss.xml.ts that calls rss(feedOptions({ ... })) with @astrojs/rss (which
// the site installs).

import { statSync } from 'node:fs';
import path from 'node:path';

const ENCLOSURE_TYPES = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

// The feed's address in a language: "/rss.xml" in the default language, "/es/rss.xml" in Spanish.
// Not localePath(lang, 'rss.xml'), which adds a trailing slash.
export function feedPath(i18n, lang) {
  return `${i18n.localePath(lang)}rss.xml`;
}

function enclosureOf(image, site) {
  const filePath = path.join('public', image);
  let stat;
  try {
    stat = statSync(filePath);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') {
      throw new Error(`feedOptions: enclosure image "${image}" not found at ${filePath}`);
    }
    throw err;
  }
  if (!stat.isFile()) {
    throw new Error(`feedOptions: enclosure image "${image}" is not a file (${filePath})`);
  }
  const ext = path.extname(image).toLowerCase();
  if (!Object.hasOwn(ENCLOSURE_TYPES, ext)) {
    throw new Error(`feedOptions: unsupported enclosure image type for "${image}"`);
  }
  return {
    url: new URL(image, site).href,
    length: stat.size,
    type: ENCLOSURE_TYPES[ext],
  };
}

// Options for @astrojs/rss (v4). Nothing depends on the build clock: no build date is set.
export function feedOptions({ i18n, lang, site, title, description, items }) {
  // Astro passes the `site` of astro.config.mjs; without one, new URL() would only say "Invalid URL".
  if (!site) throw new Error('feedOptions: no site address; set `site` in astro.config.mjs');
  const homeHref = new URL(i18n.localePath(lang), site).href;
  const selfHref = new URL(feedPath(i18n, lang), site).href;
  return {
    title,
    description,
    site: homeHref,
    items: items.map((item) => {
      const entry = {
        title: item.title,
        link: new URL(item.link, site).href,
      };
      if (item.pubDate != null) entry.pubDate = item.pubDate;
      if (item.description != null) entry.description = item.description;
      if (item.image != null) entry.enclosure = enclosureOf(item.image, site);
      return entry;
    }),
    xmlns: { atom: 'http://www.w3.org/2005/Atom' },
    customData: `<language>${i18n.LANG_TAG[lang]}</language><atom:link href="${selfHref}" rel="self" type="application/rss+xml"/>`,
  };
}
