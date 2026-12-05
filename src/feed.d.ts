import type { Locales } from './i18n.js';

export interface FeedItemInput {
  title: string;
  link: string;
  pubDate?: Date;
  description?: string;
  /** Site path of a file in public/ (e.g. "/photos/001/og.jpg"). */
  image?: string;
}

export interface FeedEnclosure {
  url: string;
  length: number;
  type: string;
}

export interface FeedItem {
  title: string;
  link: string;
  pubDate?: Date;
  description?: string;
  enclosure?: FeedEnclosure;
}

export interface FeedOptions {
  title: string;
  description: string;
  site: string;
  items: FeedItem[];
  xmlns: Record<string, string>;
  customData: string;
}

/** The feed's address in a language: "/rss.xml" in the default language, "/es/rss.xml" in Spanish. */
export declare function feedPath(i18n: Pick<Locales<any>, 'localePath'>, lang: string): string;

/** Options for @astrojs/rss's rss() (v4). */
export declare function feedOptions(options: {
  i18n: Pick<Locales<any>, 'LANG_TAG' | 'localePath'>;
  lang: string;
  site: URL | string | undefined;
  title: string;
  description: string;
  items: readonly FeedItemInput[];
}): FeedOptions;
