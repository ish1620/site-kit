import type { LanguageCode, Locales } from './i18n.js';

/** What a site's build returns. A status other than 0 (null included), a signal or an error is a failed build. */
export interface BuildResult {
  status: number | null;
  signal?: string | null;
  error?: { message: string } | null;
}

export interface PublishOptions<L extends LanguageCode = LanguageCode> {
  /** The post's file name, like `post-1`. */
  slug: string;
  /** The site's folder. Versions are `src/content/posts/<lang>/<slug>.md` inside it. */
  root: string;
  /** The site's languages (`defineLocales()`): which versions exist, and each feed's address. */
  i18n: Pick<Locales<L>, 'LOCALES' | 'localePath'>;
  /** The site's address, for the link a feed must list. */
  site: string | URL;
  /** The instant the date is taken from. The written date is that UTC day. */
  today: Date;
  /** The post's address in a language, as the site's own `postPath` returns it. */
  pagePath: (lang: L) => string;
  /** The site's own build. Throw, or return a status other than 0 (null included), a signal or an error, to fail. */
  build: () => void | number | BuildResult | Promise<void | number | BuildResult>;
}

export interface PublishedFile {
  lang: string;
  /** The version's path, relative to `root`. */
  file: string;
  /** The built page's path, relative to `root`. */
  page: string;
}

export interface PublishedPost {
  slug: string;
  /** The date written into every version, `2026-12-01`. */
  publishDate: string;
  files: PublishedFile[];
}

/**
 * Dates every language version of a post today and takes off `draft: true`, then runs `build`
 * and checks each version's page and each language's feed. A refusal throws before anything is
 * written. After the first write, every way out but success throws once every changed file is
 * put back, and the message says whether that happened.
 */
export declare function publishPost<L extends LanguageCode>(options: PublishOptions<L>): Promise<PublishedPost>;
