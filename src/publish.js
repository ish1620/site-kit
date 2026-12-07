// Publish a post: set publishDate to a date alone in every language version and take off
// `draft: true`, then run the build the site gives and check that dist/ has each version's page
// and that each language's feed lists the post. Nothing else in the files changes.
//
// It refuses, changing nothing, when no language has a file, when the post is already published
// in any language, when a file has no front matter, more than one publishDate line, or a
// publishDate that isn't a date alone, when `site` is no address, when `pagePath` throws or
// gives no path, or when the feed block refuses a language. A version with no publishDate gets
// the date on the line where `draft: true` stood; with neither line, it refuses.
//
// After the first file is written, every way out but success puts every changed file back byte
// for byte and says whether that worked. Ctrl-C during the build does not end the process before
// the files are back; the process's own handlers are put back afterwards.
// A refusal or a failure throws; the result is returned. This prints nothing and does not exit.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRONT_MATTER, isDateAlone, isoDate } from './content.js';
import { feedPath } from './feed.js';

const DATE_LINE = /^publishDate:[\t ]*(.*?)[\t ]*$/m;
const DRAFT_LINE = /^draft:[\t ]*true[\t ]*\r?\n?$/;
const DATE_ALONE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function refusal(message) {
  throw new Error(`${message}\nNothing was changed.`);
}

function cause(error) {
  return error instanceof Error ? error.message : String(error);
}

// The line's own break, so a replaced `draft: true` keeps the file's line endings.
function lineBreak(line) {
  if (line.endsWith('\r\n')) return '\r\n';
  if (line.endsWith('\n')) return '\n';
  if (line.endsWith('\r')) return '\r';
  return '';
}

// The file's text with the front matter rewritten. The front matter never ends with a line
// break (FRONT_MATTER stops before it), so neither does the new one when `draft: true` was its
// last line.
function rewritten(version, publishDate) {
  let frontMatter;
  if (version.date) {
    frontMatter = version.lines
      .filter((line) => !DRAFT_LINE.test(line))
      .join('')
      .replace(/\r?\n$/, '')
      .replace(DATE_LINE, `publishDate: ${publishDate}`);
  } else {
    let replaced = false;
    const kept = [];
    for (const line of version.lines) {
      if (!DRAFT_LINE.test(line)) {
        kept.push(line);
        continue;
      }
      if (!replaced) {
        kept.push(`publishDate: ${publishDate}${lineBreak(line)}`);
        replaced = true;
      }
    }
    frontMatter = kept.join('').replace(/\r?\n$/, '');
  }
  const rest = version.text.slice(version.bom.length);
  const start = version.match[0].indexOf('\n') + 1;
  return version.bom + rest.slice(0, start) + frontMatter + rest.slice(start + version.match[1].length);
}

// A build the site ran itself: a bare status other than 0, or a spawn result with an error, a
// signal, or a status other than 0. Null is not 0: a spawn killed before it could exit reports
// status null (`status !== 0` in the site script). Nothing returned here means the build passed.
function buildProblem(result) {
  if (result == null || result === 0) return null;
  if (typeof result === 'number') return `The build failed (exit ${result}).`;
  if (typeof result !== 'object') return 'The build failed.';
  if (result.error) return `The build failed: ${result.error.message ?? result.error}`;
  if (result.signal) return `The build failed (stopped by ${result.signal}).`;
  if (result.status !== 0) return `The build failed (exit ${result.status}).`;
  return null;
}

export async function publishPost({ slug, root, i18n, site, today, pagePath, build }) {
  if (typeof slug !== 'string' || !SLUG.test(slug)) {
    refusal(`The slug must be the post's file name, like "post-1"${slug ? ` (got "${slug}")` : ''}.`);
  }
  if (!(today instanceof Date) || Number.isNaN(today.getTime())) refusal('today must be a Date.');

  const versions = [];
  for (const lang of i18n.LOCALES) {
    const rel = `src/content/posts/${lang}/${slug}.md`;
    const file = join(root, 'src', 'content', 'posts', lang, `${slug}.md`);
    if (!existsSync(file)) continue;
    const original = readFileSync(file);
    const text = original.toString('utf8');
    const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
    const match = text.slice(bom.length).match(FRONT_MATTER);
    if (!match) refusal(`${rel} has no front matter (--- lines at the top).`);
    const frontMatter = match[1];
    const dateLines = frontMatter.match(/^publishDate:/gm)?.length ?? 0;
    if (dateLines > 1) refusal(`${rel} needs exactly one publishDate line in its front matter (found ${dateLines}).`);
    const lines = frontMatter.split(/(?<=\n)/);
    const draft = lines.some((line) => DRAFT_LINE.test(line));
    let date = null;
    if (dateLines === 1) {
      const value = frontMatter.match(DATE_LINE)[1].replace(/^(['"])(.*)\1$/, '$2');
      date = new Date(value);
      if (!DATE_ALONE.test(value) || !isDateAlone(date)) {
        refusal(`${rel}: publishDate is "${value}"; write it as a date alone, e.g. 2026-12-01.`);
      }
    } else if (!draft) {
      refusal(`${rel} needs a publishDate line or a draft: true line in its front matter.`);
    }
    versions.push({ lang, rel, file, original, text, bom, match, lines, draft, date });
  }

  if (versions.length === 0) {
    const looked = [...i18n.LOCALES].map((lang) => `src/content/posts/${lang}/${slug}.md`);
    refusal(`No post ${slug}: none of ${looked.join(', ')} exists.`);
  }
  const live = versions.filter((version) => !version.draft && version.date.getTime() <= today.getTime());
  if (live.length) {
    const langs = live.map((version) => version.lang).join(', ');
    refusal(`Post ${slug} is already published (${langs}): a version that isn't a draft has a publishDate no later than today.`);
  }

  // Known before any write, so a bad call refuses with nothing changed. A throw from the
  // dist/ checks below cannot be known yet: that path restores.
  try {
    new URL('/', site);
  } catch {
    const got = typeof site === 'string' ? ` (got "${site}")` : '';
    refusal(`site must be an address, such as https://example.com${got}.`);
  }
  for (const version of versions) {
    let page;
    try {
      page = pagePath(version.lang);
    } catch (error) {
      refusal(`pagePath failed for ${version.lang}: ${cause(error)}`);
    }
    if (typeof page !== 'string' || page.trim() === '') refusal(`pagePath gave no path for ${version.lang}.`);
    let feed;
    try {
      feed = feedPath(i18n, version.lang);
    } catch (error) {
      refusal(`The feed block refuses ${version.lang}: ${cause(error)}`);
    }
    try {
      version.link = `<link>${new URL(page, site).href}</link>`;
    } catch (error) {
      refusal(`pagePath gave no path for ${version.lang}: ${cause(error)}`);
    }
    version.page = page;
    version.feed = feed;
  }

  const publishDate = isoDate(today);
  for (const version of versions) version.updated = rewritten(version, publishDate);

  const written = [];
  let restored = false;
  // After the first write, every throw comes through here and says whether the restore worked.
  const fail = (message) => {
    restored = true;
    const notRestored = [];
    for (const version of written) {
      try {
        writeFileSync(version.file, version.original);
      } catch (error) {
        notRestored.push(`${version.rel} (${error.message})`);
      }
    }
    const ending = notRestored.length
      ? `Could NOT restore: ${notRestored.join(', ')}. Restore them with git checkout -- <file>.`
      : written.length
        ? `Every changed file is back as it was: ${written.map((version) => version.rel).join(', ')}.`
        : 'Nothing was changed.';
    throw new Error(`${message}\n${ending}`);
  };

  // Ctrl-C during the build stops the build; the restore still runs. Removed in finally, so the
  // process's own handlers are as they were once this returns, on success and on failure.
  const ignoreInterrupt = () => {};
  process.on('SIGINT', ignoreInterrupt);
  try {
    for (const version of versions) {
      try {
        writeFileSync(version.file, version.updated);
        written.push(version);
      } catch (error) {
        fail(`Could not write ${version.rel}: ${error.message}`);
      }
    }

    let result;
    try {
      result = await build();
    } catch (error) {
      fail(`The build failed: ${cause(error)}`);
    }
    const problem = buildProblem(result);
    if (problem) fail(problem);

    const missing = [];
    for (const version of versions) {
      const pageRel = join('dist', version.page, 'index.html');
      if (!existsSync(join(root, pageRel))) missing.push(`${pageRel} (the ${version.lang} page) is missing`);
      const feedRel = join('dist', version.feed);
      const feedFile = join(root, feedRel);
      if (!existsSync(feedFile)) missing.push(`${feedRel} (the ${version.lang} feed) is missing`);
      else if (!readFileSync(feedFile, 'utf8').includes(version.link)) missing.push(`${feedRel} doesn't list ${version.link}`);
    }
    if (missing.length) fail(`The build passed, but:\n  ${missing.join('\n  ')}`);

    return {
      slug,
      publishDate,
      files: versions.map((version) => ({
        lang: version.lang,
        file: version.rel,
        page: join('dist', version.page, 'index.html'),
      })),
    };
  } catch (error) {
    if (restored) throw error;
    fail(cause(error));
  } finally {
    process.off('SIGINT', ignoreInterrupt);
  }
}
